// ==================== INDEXEDDB PERSISTENCE, IMPORT UX & LOCAL BRIDGE ====================
const IDB_NAME = 'chaldea_terminal_db';
const IDB_VERSION = 1;
const IDB_STORE = 'snapshots';

function openSnapshotDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return reject(new Error('IndexedDB unavailable'));
    const req = indexedDB.open(IDB_NAME, IDB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbPutSnapshot(record) {
  try {
    const db = await openSnapshotDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(record);
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
    return true;
  } catch { return false; }
}

async function idbListSnapshots() {
  try {
    const db = await openSnapshotDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).getAll();
      req.onsuccess = () => resolve((req.result || []).sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0)));
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

function getDictBundle() {
  return {
    svtDict: SVT_DICT,
    itemDict: ITEM_DICT,
    ccDict: CC_DICT,
    equipDict: EQUIP_DICT,
    mysticDict: MYSTIC_DICT,
  };
}

async function ingestToploginInput(rawOrText, sourceLabel = '导入快照', activate = true) {
  const rawObj = desensitizeToplogin(rawOrText);
  const snap = parseToploginRaw(rawObj, getDictBundle());
  // Check only rendered fields. Unrelated news and mailbox text may contain markup.
  if (JSON.stringify(snap).includes('<')) throw new Error('资料含不支持的标记，请检查游戏导出文件');
  if (!snap.master.name && !snap.master.friendCode) throw new Error('档案缺少御主信息');
  const id = `${snap.master.friendCode || snap.master.name}_${snap.master.capturedAt}`;
  const label = `${snap.master.name} · ${snap.master.capturedAt || sourceLabel}`;
  // Keep only tables used by the planner. No HAR, headers or login envelope.
  const cache = rawObj.data?.cache || rawObj.cache || rawObj;
  const tables = new Set(('eventRaid tblUserGame totalEventRaid userClassBoardSquare userCommandCode userCommandCodeCollection userEquip userEventRaid userGame userItem userLogin userPresentBox userQuest userSupportDeck userSvt userSvtAppendPassiveSkill userSvtAppendPassiveSkillLv userSvtCoin userSvtCollection userSvtCommandCard userSvtCommandCode userSvtGrand userSvtLeader userSvtStorage').split(' '));
  const project = obj => Object.fromEntries(Object.entries(obj || {}).filter(([key])=>tables.has(key)));
  const planning = {captured_at:snap.master.capturedAt,data:{cache:{replaced:project(cache.replaced),updated:project(cache.updated)}}};
  const record = {
    planning,
    id,
    label,
    sourceLabel,
    capturedAt: snap.master.capturedAt || '',
    masterName: snap.master.name,
    savedAt: Date.now(),
    snapshot: snap,
  };
  const persisted = await idbPutSnapshot(record);
  const idx = SNAPSHOT_HISTORY.findIndex(x => x.id === id);
  if (idx >= 0) SNAPSHOT_HISTORY.splice(idx, 1);
  SNAPSHOT_HISTORY.unshift(record);
  refreshHistoryDropdowns();

  if (activate) {
    CURRENT_RAW_TOPLOGIN = planning;
    SNAPSHOT = snap;
    onSnapshotChanged();
  }
  if (activate) document.getElementById('historySelect').value=id;
  return {record,persisted};
}

function refreshHistoryDropdowns() {
  const histSel = document.getElementById('historySelect');
  const diffOld = document.getElementById('diffOldSelect');
  const diffNew = document.getElementById('diffNewSelect');
  const tbDiff = document.getElementById('tbDiff');
  if (tbDiff) tbDiff.textContent = SNAPSHOT_HISTORY.length;

  const options = () => SNAPSHOT_HISTORY.length
    ? SNAPSHOT_HISTORY.map(h=>new Option(h.label,h.id))
    : [new Option('演示档案','')];
  function fill(el) {
    el.textContent='';
    for (const option of options()) el.add(option);
  }

  if (histSel) {
    histSel.disabled = !SNAPSHOT_HISTORY.length;
    const cur = histSel.value;
    fill(histSel);
    if (cur && SNAPSHOT_HISTORY.some(x => x.id === cur)) histSel.value = cur;
    else if (SNAPSHOT_HISTORY.length) histSel.value = SNAPSHOT_HISTORY[0].id;
  }
  if (diffOld && diffNew) {
    const prevOld = diffOld.value;
    const prevNew = diffNew.value;
    fill(diffOld);
    fill(diffNew);
    if (SNAPSHOT_HISTORY.length >= 2) {
      diffOld.value = prevOld && SNAPSHOT_HISTORY.some(x => x.id === prevOld)
        ? prevOld
        : SNAPSHOT_HISTORY[SNAPSHOT_HISTORY.length - 1].id;
      diffNew.value = prevNew && SNAPSHOT_HISTORY.some(x => x.id === prevNew)
        ? prevNew
        : SNAPSHOT_HISTORY[0].id;
    }
  }
}

async function handleImportedFiles(fileList) {
  const files = Array.from(fileList || []);
  if (!files.length) return;
  closeModal('importModal');
  await historyReady;
  const loaded = new Set();
  let failed = 0, persisted = true, reason = '';
  for (const file of files) {
    try {
      if (file.size > 48 * 1024 * 1024) throw new Error('文件超过 48 MB，请只导出响应正文');
      const result = await ingestToploginInput(await file.text(), '本机文件');
      loaded.add(result.record.id);
      persisted = persisted && result.persisted;
    } catch (err) {
      failed++;
      reason = err.message;
    }
  }
  if (loaded.size >= 2) {
    const ids = Array.from(loaded);
    document.getElementById('diffOldSelect').value = ids[0];
    document.getElementById('diffNewSelect').value = ids[ids.length-1];
    switchTab('diff');
    renderDiffView();
  }
  showToast((loaded.size ? '已导入 '+loaded.size+' 份档案' : '导入失败')
    + (failed ? '，跳过 '+failed+' 份。'+reason : '')
    + (persisted ? '' : '。存储不可用，未保存的资料仅本次有效'), 5000);
}

async function clearHistory() {
  if (!window.confirm('清除本机的全部快照并返回演示档案？规划清单会保留。')) return;
  try {
    const db = await openSnapshotDb();
    await new Promise((resolve,reject)=>{
      const tx=db.transaction(IDB_STORE,'readwrite');
      tx.objectStore(IDB_STORE).clear();
      tx.oncomplete=resolve;
      tx.onabort=reject;
      tx.onerror=reject;
    });
    // A clear should survive reload even when the bridge still has the same file.
    if (bridgeTag) {
      try { localStorage.setItem(BRIDGE_TAG_KEY, bridgeTag); } catch {}
    }
    if (window.ArchiveFiles) ArchiveFiles.restart();
    else location.reload();
  } catch { showToast('清除失败，请检查本机存储权限'); }
}

function openPasteModal() {
  const ta = document.getElementById('pasteInputArea');
  if (ta) ta.value = '';
  openModal('pasteModal');
}

async function submitPasteImport() {
  const ta = document.getElementById('pasteInputArea');
  const text = (ta?.value || '').trim();
  if (!text) return showToast('请先粘贴 JSON 或 Base64 文本');
  try {
    await historyReady;
    const result = await ingestToploginInput(text, '粘贴导入', true);
    ta.value='';
    closeModal('pasteModal');
    showToast(result.persisted?'档案已保存到本机':'存储不可用，仅本次有效');
  } catch (err) {
    showToast('解析失败: ' + err.message, 4500);
  }
}

function triggerJsonDownload(obj, filename) {
  if (window.ArchiveFiles) return ArchiveFiles.save(filename,JSON.stringify(obj));
  const blob = new Blob([JSON.stringify(obj, null, 2)], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function exportDesensitizedJson() {
  if (!CURRENT_RAW_TOPLOGIN && SNAPSHOT.master.host !== 'demo.chaldea.local') {
    return showToast('旧快照缺少原始规划表，请重新导入后再导出');
  }
  const src = CURRENT_RAW_TOPLOGIN || {
    note: 'Desensitized snapshot export',
    data: { cache: { replaced: { userGame: [{ name: SNAPSHOT.master.name, friendCode: SNAPSHOT.master.friendCode || SNAPSHOT.master.uid, lv: SNAPSHOT.master.lv, qp: SNAPSHOT.master.qp, stone: SNAPSHOT.master.stone }] } } },
    snapshot: SNAPSHOT,
  };
  const clean = desensitizeToplogin(src);
  const ts = new Date().toISOString().slice(0, 10);
  triggerJsonDownload(clean, `fgo_desensitized_${SNAPSHOT.master.uid || 'master'}_${ts}.json`);
  showToast('请妥善保管导出文件，仍含好友码');
}

function exportChaldeaJson() {
  const out = exportChaldeaFormat(SNAPSHOT);
  const ts = new Date().toISOString().slice(0, 10);
  triggerJsonDownload(out, `fgo_chaldea_export_${SNAPSHOT.master.uid || 'master'}_${ts}.json`);
  showToast('已准备好 Chaldea 格式 JSON');
}

async function restorePersistedSnapshots() {
  SNAPSHOT_HISTORY = await idbListSnapshots();
  refreshHistoryDropdowns();
  if (SNAPSHOT_HISTORY.length > 0 && SNAPSHOT.master.host === 'demo.chaldea.local') {
    CURRENT_RAW_TOPLOGIN = SNAPSHOT_HISTORY[0].planning || null;
    SNAPSHOT = SNAPSHOT_HISTORY[0].snapshot;
    onSnapshotChanged();
    showToast(`✦ 已恢复档案 · ${SNAPSHOT_HISTORY[0].masterName}`);
  }
}

const BRIDGE_TAG_KEY = 'chaldea_last_bridge_version';
let bridgeTag = '';

function initLocalBridgeSync() {
  if (location.protocol !== 'http:' || !['localhost','127.0.0.1'].includes(location.hostname)) return;
  try { bridgeTag = localStorage.getItem(BRIDGE_TAG_KEY) || ''; } catch {}
  let errors = 0;
  async function syncLatest() {
    try {
      const headers = bridgeTag ? {'If-None-Match':bridgeTag} : {};
      const res = await fetch('/api/latest', { cache:'no-store', headers });
      if (res.status === 200 && res.headers.has('X-Capture-File')) {
        const data = await res.json();
        const {persisted} = await ingestToploginInput(data, '本机抓包');
        bridgeTag = res.headers.get('ETag') || '';
        if (persisted && bridgeTag) {
          try { localStorage.setItem(BRIDGE_TAG_KEY, bridgeTag); } catch {}
        }
        showToast(persisted ? '已同步本机新档案' : '存储不可用，新档案仅本次有效');
      }
      errors = 0;
    } catch {
      // A suspended laptop or temporary loss of connectivity must not disable sync.
      errors++;
      if (errors === 3) showToast('本机档案暂时无法同步，将自动重试');
    } finally {
      setTimeout(syncLatest, errors >= 3 ? 15000 : 2500);
    }
  }
  syncLatest();
}

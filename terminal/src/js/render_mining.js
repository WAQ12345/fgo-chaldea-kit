// ==================== DEEP TOPLOGIN MINING PANEL ====================
function renderMining() {
  const m = SNAPSHOT.mining || {
    questTotal: 0, questCleared: 0, unplayedOpenCount: 0, unplayedSvtQuestCount: 0,
    ceMap: {}, bondCeCollected: 0, ccReverse: [], presentBox: [], mysticCodes: [], supportDecks: []
  };

  // 1. Mine Radar
  const estSq = m.unplayedSvtQuestCount * 2 + Math.max(0, m.unplayedOpenCount - m.unplayedSvtQuestCount);
  document.getElementById('mineRadarTag').textContent = `估产 ~${fmt(estSq)} 石`;
  document.getElementById('mineRadarKpis').innerHTML = `
    <div class="kpi-box"><div class="k">已通关副本总数</div><div class="v">${fmt(m.questCleared)}</div><div class="s">总记录 ${fmt(m.questTotal)}</div></div>
    <div class="kpi-box"><div class="k">未通关开放副本</div><div class="v">${fmt(m.unplayedOpenCount)}</div><div class="s">含幕间/强化本 ${fmt(m.unplayedSvtQuestCount)}</div></div>
    <div class="kpi-box"><div class="k">潜在可挖圣晶石</div><div class="v" style="color:var(--gold-bright)">~${fmt(estSq)}</div><div class="s">按幕间/强化 2石 + 自由本 1石估算</div></div>
  `;
  document.getElementById('mineRadarNote').textContent = m.questTotal > 0
    ? '提示：上述估算基于 toplogin 中的 userQuest 未通关开放副本记录，不含尚未达到羁绊/灵基解锁条件的幕间物语。'
    : '当前快照为 Demo 数据或未包含 userQuest 明细，导入真实 toplogin 后自动开启矿脉扫描。';

  // 2. Present Box SQ & Expiry Alert
  const nowSec = Math.floor(Date.now() / 1000);
  const pb = m.presentBox || [];
  const pbSq = pb.filter(p => p.giftType === 4 || p.objectId === 2).reduce((s, p) => s + (p.num || 0), 0);
  const expiringSoon = pb.filter(p => p.expireAt > 0 && (p.expireAt - nowSec) < 7 * 86400);
  document.getElementById('presentBoxTag').textContent = `${pb.length} 件 · 临期 ${expiringSoon.length}`;
  document.getElementById('presentBoxKpis').innerHTML = `
    <div class="kpi-box"><div class="k">礼物箱条目</div><div class="v">${pb.length}</div><div class="s">防爆仓监测</div></div>
    <div class="kpi-box"><div class="k">未领圣晶石</div><div class="v">${fmt(pbSq)}</div><div class="s">囤石统计</div></div>
    <div class="kpi-box"><div class="k">7天内临期提醒</div><div class="v" style="color:${expiringSoon.length ? 'var(--red)' : 'var(--green)'}">${expiringSoon.length}</div><div class="s">${expiringSoon.length ? '请尽快领取！' : '暂无临期风险'}</div></div>
  `;
  document.getElementById('presentBoxList').innerHTML = pb.length ? `
    <table class="chaldea-table"><thead><tr><th>内容</th><th>数量</th><th>过期时间</th></tr></thead><tbody>
      ${pb.slice(0, 20).map(p => {
        const soon = p.expireAt > 0 && (p.expireAt - nowSec) < 7 * 86400;
        const expStr = p.expireAt ? new Date(p.expireAt * 1000).toLocaleDateString('zh-CN') : '无期限';
        return `<tr><td>${p.message || '道具 #' + p.objectId}</td><td style="font-family:var(--font-mono)">×${fmt(p.num)}</td><td style="color:${soon ? 'var(--red)' : 'var(--text-sub)'}">${expStr}</td></tr>`;
      }).join('')}
    </tbody></table>
  ` : '<div style="font-size:12px;color:var(--text-muted);padding:8px">当前 toplogin 报文未附带礼物箱明细或礼物箱已清空。</div>';

  // 3. MLB Craft Essences (All user's actual MLB CEs, clean names without suffix tags)
  const ceMap = m.ceMap || {};
  const allMlbCes = Object.values(ceMap)
    .filter(rec => rec && rec.mlbCount > 0)
    .map(rec => {
      const info = getEquipInfo(rec.id);
      return { ...rec, info };
    })
    .filter(x => x.info && x.info.name && !x.info.name.startsWith('礼装#') && !/概念礼装经验卡/.test(x.info.name))
    .sort((a, b) =>
      (b.maxLv - a.maxLv) ||
      (b.info.rarity - a.info.rarity) ||
      (b.mlbCount - a.mlbCount) ||
      (Number(b.id) - Number(a.id))
    );

  const nonBondMlb = allMlbCes.filter(x => !x.info.isBond);
  const lv100Cnt = nonBondMlb.filter(x => x.maxLv >= 100).length;
  document.getElementById('coreCeTag').textContent = `满破 ${nonBondMlb.length} 种 · Lv.100 ${lv100Cnt} 种 · 羁绊礼装 ${m.bondCeCollected || 0} 张`;

  let ceFilterMode = 'all';
  let ceLimit = 36;
  const ceSearchEl = document.getElementById('ceSearch');
  const ceFilterGroup = document.getElementById('ceFilterGroup');

  const renderCeList = () => {
    const q = (ceSearchEl?.value || '').trim().toLowerCase();
    const list = allMlbCes.filter(x => {
      if (ceFilterMode === 'bond') {
        if (!x.info.isBond) return false;
      } else {
        if (x.info.isBond) return false;
        if (ceFilterMode === '5' && x.info.rarity !== 5) return false;
        if (ceFilterMode === 'lv100' && x.maxLv < 100) return false;
      }
      if (q && !x.info.name.toLowerCase().includes(q) && !String(x.id).includes(q)) return false;
      return true;
    });

    const gridEl = document.getElementById('coreCeGrid');
    const moreEl = document.getElementById('ceMoreWrap');
    if (!list.length) {
      gridEl.innerHTML = '<div style="font-size:12px;color:var(--text-muted);padding:12px">当前筛选条件下暂无满破礼装。</div>';
      if (moreEl) moreEl.innerHTML = '';
      return;
    }

    const slice = list.slice(0, ceLimit);
    gridEl.innerHTML = slice.map(x => {
      const escName = String(x.info.name).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
      return `
        <div class="ce-card mlb">
          <img class="svt-avatar" crossorigin="anonymous" style="width:46px;height:46px" src="${x.info.face || classCrestDataUri('caster')}" alt="${escName}" loading="lazy" decoding="async" />
          <div style="min-width:0;flex:1">
            <div style="font-weight:700;font-size:12.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis" title="${escName}">${escName}</div>
            <div class="mini-badges" style="margin-top:6px">
              ${x.info.rarity ? `<span class="mbadge">★${x.info.rarity}</span>` : ''}
              <span class="mbadge gold">${x.mlbCount > 1 ? `满破 ×${x.mlbCount}` : '满破'}</span>
              ${x.maxLv ? `<span class="mbadge ${x.maxLv >= 100 ? 'gold' : ''}">Lv.${x.maxLv}</span>` : ''}
              ${x.count > x.mlbCount ? `<span class="mbadge">共 ${x.count} 张</span>` : ''}
            </div>
          </div>
        </div>
      `;
    }).join('');

    if (moreEl) {
      if (list.length > ceLimit) {
        moreEl.innerHTML = `<button class="btn-chaldea btn-ghost btn-sm" id="btnCeMore" type="button">展开更多满破礼装（已显示 ${slice.length} / ${list.length}）</button>`;
        document.getElementById('btnCeMore').onclick = () => { ceLimit += 36; renderCeList(); };
      } else {
        moreEl.innerHTML = '';
      }
    }
  };

  if (ceSearchEl) {
    ceSearchEl.oninput = debounce(() => { ceLimit = 36; renderCeList(); }, 180);
  }
  if (ceFilterGroup) {
    ceFilterGroup.querySelectorAll('.chip').forEach(ch => {
      ch.onclick = () => {
        ceFilterGroup.querySelectorAll('.chip').forEach(c => c.classList.remove('active'));
        ch.classList.add('active');
        ceFilterMode = ch.dataset.ceFilter || 'all';
        ceLimit = 36;
        renderCeList();
      };
    });
  }
  renderCeList();

  // 4. Command Code Reverse-Lookup
  const q = (document.getElementById('ccLookupSearch')?.value || '').trim().toLowerCase();
  const rows = (m.ccReverse || []).map(item => {
    const cc = CC_DICT[item.ccId] || ['纹章#' + item.ccId, 0, ''];
    const svt = SVT_INDEX.find(s => s.id === item.svtId);
    const info = svt ? svt.info : getSvtInfo(item.svtId);
    return { ...item, ccName: cc[0], ccFace: cc[2], svtName: info.name, svtLv: svt?.lv || 0 };
  }).filter(r => !q || r.ccName.toLowerCase().includes(q) || r.svtName.toLowerCase().includes(q));

  document.getElementById('ccLookupBody').innerHTML = rows.slice(0, 60).map(r => `
    <tr>
      <td style="display:flex;align-items:center;gap:8px">${r.ccFace ? `<img crossorigin="anonymous" src="${r.ccFace}" style="width:26px;height:26px;border-radius:4px" loading="lazy" />` : ''}<b>${r.ccName}</b></td>
      <td>${r.svtName}</td>
      <td style="font-family:var(--font-mono)">第 ${r.slotIdx + 1} 张指令卡</td>
      <td style="font-family:var(--font-mono)">Lv.${r.svtLv}</td>
    </tr>
  `).join('') || '<tr><td colspan="4" style="color:var(--text-muted);text-align:center">暂无匹配的已刻印指令纹章</td></tr>';

  // 5. Mystic Codes
  const mcs = m.mysticCodes || [];
  const maxedMc = mcs.filter(x => x.lv >= 10).length;
  document.getElementById('mysticCodeTag').textContent = `满级 ${maxedMc} / ${mcs.length}`;
  document.getElementById('mysticCodeGrid').innerHTML = mcs.map(mc => `
    <div class="ce-card ${mc.lv >= 10 ? 'mlb' : ''}">
      ${mc.icon ? `<img class="mat-icon" crossorigin="anonymous" src="${mc.icon}" alt="${mc.name}" loading="lazy" decoding="async" />` : ''}
      <div style="min-width:0;flex:1">
        <div style="font-weight:700;font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${mc.name}</div>
        <div style="font-family:var(--font-mono);font-size:11.5px;color:${mc.lv >= 10 ? 'var(--gold-bright)' : 'var(--text-sub)'}">Lv.${mc.lv} / 10 ${mc.lv >= 10 ? '✦ MAX' : ''}</div>
      </div>
    </div>
  `).join('') || '<div style="color:var(--text-muted);font-size:12.5px">暂无魔术礼装数据</div>';

  // 6. Support Setup Preview
  const decks = m.supportDecks || [];
  const deckSel = document.getElementById('supportDeckSelect');
  if (deckSel) {
    const prev = deckSel.value;
    deckSel.innerHTML = decks.length
      ? decks.map(d => `<option value="${d.deckId}">${d.name} (${d.slots.length}位)</option>`).join('')
      : '<option value="">无助战数据</option>';
    if (prev && decks.some(d => d.deckId === prev)) deckSel.value = prev;
  }
  const activeDeck = decks.find(d => d.deckId === (deckSel?.value || '')) || decks[0];
  document.getElementById('supportSetupGrid').innerHTML = activeDeck ? activeDeck.slots.map(sl => {
    const sInfo = getSvtInfo(sl.svtId);
    const cInfo = sl.ceId ? getEquipInfo(sl.ceId) : null;
    return `
      <div class="support-slot">
        <div style="display:flex;justify-content:space-between;font-size:11px;color:var(--gold-bright);font-weight:700">
          <span>${SUPPORT_CLASS_NAMES[sl.classId] || ('职阶' + sl.classId)}</span>
          <span style="font-family:var(--font-mono)">Lv.${sl.lv} · NP${sl.np}</span>
        </div>
        <div style="display:flex;align-items:center;gap:8px">
          <img class="svt-avatar" crossorigin="anonymous" style="width:38px;height:38px" src="${sInfo.face || classCrestDataUri(sInfo.cls)}" alt="${sInfo.name}" loading="lazy" decoding="async" />
          <div style="min-width:0;flex:1">
            <div style="font-weight:700;font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${sInfo.name}</div>
            <div style="font-size:10.5px;color:var(--text-sub);font-family:var(--font-mono)">技能 ${sl.s1}/${sl.s2}/${sl.s3}</div>
          </div>
        </div>
        ${cInfo ? `<div style="font-size:11px;color:var(--text-sub);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">🃏 ${cInfo.name}${sl.ceMlb ? ' [满破]' : ''}</div>` : ''}
      </div>
    `;
  }).join('') : '<div style="color:var(--text-muted);font-size:12.5px">暂无助战编成记录</div>';
}

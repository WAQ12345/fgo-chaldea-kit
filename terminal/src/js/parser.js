// ==================== PURE TOPLOGIN PARSER, DESENSITIZER, DIFF & CLASS SCORE ANALYZER ====================
const SENSITIVE_KEYS = new Set([
  'authKey', 'secretKey', 'sign', 'userId', 'session', 'sessionId',
  'token', 'accessToken', 'cookie', 'usk', 'md5str', 'md5key',
  'deviceinfo', 'appuid', 'rksdkid', 'rkchannel', 'authorization',
  'authCode', 'rgUserId', 'pwd', 'password', 'accesskey', 'refreshtoken', 'ticket',
  'setcookie', 'uid', 'rkuid', 'rawtext', 'headers', 'request', 'prototype', 'constructor', 'proto'
].map(k=>k.toLowerCase()));

const BASE_BOARD_META = [
  { id: 1, name: '剑士', signMax: 62, lockMax: 10 },
  { id: 2, name: '弓兵', signMax: 62, lockMax: 10 },
  { id: 3, name: '枪兵', signMax: 62, lockMax: 10 },
  { id: 4, name: '骑兵', signMax: 62, lockMax: 10 },
  { id: 5, name: '魔术师', signMax: 62, lockMax: 10 },
  { id: 6, name: '暗匿者', signMax: 62, lockMax: 10 },
  { id: 7, name: '狂战士', signMax: 62, lockMax: 10 },
  { id: 8, name: '额外职阶Ⅰ', signMax: 62, lockMax: 10 },
  { id: 9, name: '额外职阶Ⅱ', signMax: 62, lockMax: 10 },
];

// An exported archive can contain unrelated private traffic. Never import the
// archive itself, request headers, cookies or URLs into history or an export.
export function decodeToploginInput(input) {
  const raw = decodeDocument(input);
  const entries = raw?.log?.entries;
  if (!Array.isArray(entries)) return raw;
  for (let i = entries.length - 1; i >= 0; i--) {
    const res = entries[i]?.response;
    const text = res?.content?.text;
    if (Number(res?.status) !== 200 || typeof text !== 'string' || !text) continue;
    try {
      const candidate = decodeDocument(text);
      const data = candidate?.data || candidate;
      const replaced = data?.cache?.replaced || data?.replaced;
      const master = replaced?.userGame?.[0];
      if (master && (master.name || master.friendCode)) {
        return {data:{cache:{replaced,updated:data?.cache?.updated || {}}}, captured_at:entries[i].startedDateTime || candidate.captured_at};
      }
    } catch { /* A non-JSON response is not a snapshot. */ }
  }
  throw new Error('HAR 中没有可用的御主资料，请确认导出文件包含响应正文。');
}

function decodeDocument(input) {
  if (input && typeof input === 'object') return input;
  if (typeof input !== 'string') throw new Error('无效的输入内容');
  const trimmed = input.trim();
  if (!trimmed) throw new Error('输入内容为空');

  // 1. Direct JSON
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    return JSON.parse(trimmed);
  }
  // 2. URL-encoded JSON or Base64
  try {
    const dec = decodeURIComponent(trimmed);
    if (dec.trim().startsWith('{')) return JSON.parse(dec);
    if (/^[A-Za-z0-9+/=\s_-]+$/.test(dec.trim())) {
      const b64 = dec.trim().replace(/-/g, '+').replace(/_/g, '/');
      const bin = typeof atob === 'function'
        ? atob(b64)
        : Buffer.from(b64, 'base64').toString('binary');
      const bytes = Uint8Array.from(bin, c => c.charCodeAt(0));
      const text = new TextDecoder('utf-8').decode(bytes);
      return JSON.parse(text);
    }
  } catch {}

  // 3. Raw Base64
  try {
    const b64 = trimmed.replace(/\s+/g, '').replace(/-/g, '+').replace(/_/g, '/');
    const bin = typeof atob === 'function'
      ? atob(b64)
      : Buffer.from(b64, 'base64').toString('binary');
    const bytes = Uint8Array.from(bin, c => c.charCodeAt(0));
    const text = new TextDecoder('utf-8').decode(bytes);
    return JSON.parse(text);
  } catch {
    throw new Error('无法识别为 JSON 或 Base64 格式的 toplogin 报文');
  }
}

export function parseToploginRaw(rawInput, dicts = {}) {
  const raw = decodeToploginInput(rawInput);
  const svtDict = dicts.svtDict || {};
  const itemDict = dicts.itemDict || {};
  const ccDict = dicts.ccDict || {};
  const equipDict = dicts.equipDict || {};
  const mysticDict = dicts.mysticDict || {};

  const r = raw?.data?.cache?.replaced || raw?.cache?.replaced || raw?.replaced || {};
  const u = raw?.data?.cache?.updated || raw?.cache?.updated || raw?.updated || {};
  const ug = (r.userGame && r.userGame[0]) || {};
  const ul = (u.userLogin && u.userLogin[0]) || (r.userLogin && r.userLogin[0]) || {};
  const tbl = (r.tblUserGame && r.tblUserGame[0]) || {};
  if (!ug.userId && !ug.name && !ug.friendCode) {
    throw new Error('未在报文中找到 userGame 字段，请确认是 FGO toplogin 响应');
  }

  const colMap = new Map((r.userSvtCollection || []).map(c => [String(c.svtId), c]));
  const coinMap = new Map((r.userSvtCoin || []).map(c => [String(c.svtId), Number(c.num || 0)]));
  const appendUnlockMap = new Map((r.userSvtAppendPassiveSkill || []).map(a => [String(a.svtId), (a.unlockNums || []).map(Number)]));
  const appendLvMap = new Map();
  for (const a of (r.userSvtAppendPassiveSkillLv || [])) {
    const m = {};
    (a.appendPassiveSkillNums || []).forEach((n, i) => {
      m[Number(n)] = Number((a.appendPassiveSkillLvs || [])[i] || 1);
    });
    appendLvMap.set(String(a.userSvtId), m);
  }
  const pawMap = new Map((r.userSvtCommandCard || []).map(p => [String(p.svtId), (p.commandCardParam || [0, 0, 0, 0, 0]).map(Number)]));

  const userCcIdToCodeId = new Map((r.userCommandCode || []).map(uc => [String(uc.id), String(uc.commandCodeId)]));
  const codeMap = new Map();
  const ccReverse = [];
  for (const sc of (r.userSvtCommandCode || [])) {
    const sid = String(sc.svtId);
    const slots = (sc.userCommandCodeIds || [0, 0, 0, 0, 0]).map((id, idx) => {
      const n = Number(id);
      if (n <= 0) return n;
      const cid = userCcIdToCodeId.get(String(n)) || 0;
      if (cid) ccReverse.push({ ccId: String(cid), svtId: sid, slotIdx: idx });
      return cid;
    });
    codeMap.set(sid, slots);
  }

  const grandSet = new Set((r.userSvtGrand || []).map(g => String(g.svtId)));

  // Deduplicate servants & collect Craft Essences
  const bestSvt = new Map();
  const ceStats = new Map(); // ceId -> { count, mlbCount, maxLv }
  const scanBox = (arr, inStorage) => {
    for (const s of (arr || [])) {
      const sid = String(s.svtId);
      if (svtDict[sid]) {
        const sc = Number(s.lv || 0) * 1000 + Number(s.treasureDeviceLv1 || 1) * 100 +
          Number(s.skillLv1 || 1) + Number(s.skillLv2 || 1) + Number(s.skillLv3 || 1);
        const prev = bestSvt.get(sid);
        if (!prev || sc > prev._sc) bestSvt.set(sid, { ...s, _sc: sc, _st: inStorage ? 1 : 0 });
      } else if (Number(sid) >= 9000000 || equipDict[sid]) {
        const rec = ceStats.get(sid) || { id: sid, count: 0, mlbCount: 0, maxLv: 0 };
        rec.count += 1;
        if (Number(s.limitCount || 0) >= 4) rec.mlbCount += 1;
        if (Number(s.lv || 0) > rec.maxLv) rec.maxLv = Number(s.lv || 0);
        ceStats.set(sid, rec);
      }
    }
  };
  scanBox(r.userSvt, false);
  scanBox(r.userSvtStorage, true);

  const servants = [...bestSvt.entries()].map(([sid, s]) => {
    const col = colMap.get(sid) || {};
    const unlocked = appendUnlockMap.get(sid) || [];
    const lvsObj = appendLvMap.get(String(s.id)) || {};
    const appends = [100, 101, 102, 103, 104].map(num => lvsObj[num] || (unlocked.includes(num) ? 1 : 0));
    const paws = pawMap.get(sid) || [0, 0, 0, 0, 0];
    const pawSum = paws.reduce((a, b) => a + b, 0);
    const codes = codeMap.get(sid) || [0, 0, 0, 0, 0];
    const codeCount = codes.filter(c => typeof c === 'string' && c.length > 0).length;
    return {
      id: sid, uid: String(s.id), lv: Number(s.lv || 1), np: Number(s.treasureDeviceLv1 || 1),
      s1: Number(s.skillLv1 || 1), s2: Number(s.skillLv2 || 1), s3: Number(s.skillLv3 || 1),
      fHp: Number(s.adjustHp || 0) * 10, fAtk: Number(s.adjustAtk || 0) * 10, exc: Number(s.exceedCount || 0),
      atk: Number(s.atk || col.maxAtk || 0), hp: Number(s.hp || col.maxHp || 0),
      bond: Number(col.friendshipRank || 0), bondExp: Number(col.friendship || 0),
      bondExc: Number(col.friendshipExceedCount || 0), coins: coinMap.get(sid) || 0,
      appends, paws, pawSum, codes, codeCount,
      isGrand: grandSet.has(sid) ? 1 : 0, storage: s._st,
      createdAt: Number(s.createdAt || 0)
    };
  });

  const grands = (r.userSvtGrand || []).map(g => ({
    graphId: Number(g.grandGraphId), id: String(g.svtId), lv: Number(g.lv || 100),
    np: Number(g.treasureDeviceLv || 1), s1: Number(g.skillLv1 || 10), s2: Number(g.skillLv2 || 10), s3: Number(g.skillLv3 || 10),
    fHp: Number(g.adjustHp || 0) * 10, fAtk: Number(g.adjustAtk || 0) * 10, atk: Number(g.atk || 0), hp: Number(g.hp || 0),
    bond: Number((colMap.get(String(g.svtId)) || {}).friendshipRank || 0),
    appends: (g.appendPassiveSkill || []).map(a => Number(a.skillLv || 1)),
    paws: (g.commandCardParam || []).map(Number)
  })).sort((a, b) => a.graphId - b.graphId);

  // Preserve FULL square IDs and unlock square IDs for Class Score pinpoint diff!
  const classBoards = (r.userClassBoardSquare || []).map(b => {
    const sqIds = (b.classBoardSquareIds || []).map(Number);
    const lkIds = (b.classBoardUnlockSquareIds || []).map(Number);
    return {
      id: Number(b.classBoardBaseId),
      sq: sqIds.length,
      lk: lkIds.length,
      sqIds,
      lkIds,
    };
  });

  const items = (r.userItem || [])
    .filter(it => Object.keys(itemDict).length === 0 || itemDict[String(it.itemId)])
    .map(it => ({ id: String(it.itemId), num: Number(it.num || 0) }));

  // Raid telemetry: group by eventId, map each (eventId, day) to its real Pillar name from eventRaid
  const rawUserRaids = r.userEventRaid || u.userEventRaid || [];
  const rawTotalRaids = r.totalEventRaid || u.totalEventRaid || [];
  const rawEventRaids = r.eventRaid || u.eventRaid || [];
  const nowSec = Math.floor(Date.now() / 1000);

  const eventRaidMeta = new Map();
  rawEventRaids.forEach(er => {
    const key = `${er.eventId}_${er.day}`;
    eventRaidMeta.set(key, {
      eventId: String(er.eventId),
      pillarId: Number(er.day || 0),
      name: String(er.name || '').trim(),
      shortName: String(er.shortName || '').replace(/\u3000/g, ' ').trim(),
      maxHp: Number(er.maxHp || 0),
      startedAt: Number(er.startedAt || 0),
      endedAt: Number(er.endedAt || 0),
    });
  });

  const totalRaidMap = new Map();
  rawTotalRaids.forEach(tr => {
    const key = `${tr.eventId}_${tr.day}`;
    totalRaidMap.set(key, {
      eventId: String(tr.eventId),
      pillarId: Number(tr.day || 0),
      totalDamage: Number(tr.totalDamage || 0),
      maxHp: Number(tr.maxHp || 0),
    });
  });

  const raidEventsMap = new Map();
  const ensureEvent = (eid) => {
    const id = String(eid);
    if (!raidEventsMap.has(id)) {
      raidEventsMap.set(id, { eventId: id, pillarsMap: new Map(), latestUpd: 0, endedAt: 0 });
    }
    return raidEventsMap.get(id);
  };

  rawUserRaids.forEach(ur => {
    const ev = ensureEvent(ur.eventId);
    const pid = Number(ur.day || 0);
    const key = `${ur.eventId}_${pid}`;
    const meta = eventRaidMeta.get(key);
    const tot = totalRaidMap.get(key);
    const upd = Number(ur.updatedAt || 0);
    if (upd > ev.latestUpd) ev.latestUpd = upd;
    if (meta && meta.endedAt > ev.endedAt) ev.endedAt = meta.endedAt;
    const maxHp = Number((tot && tot.maxHp) || (meta && meta.maxHp) || 0);
    const totalDamage = Number((tot && tot.totalDamage) || 0);
    const remainHp = tot && maxHp > 0 ? Math.max(0, maxHp - totalDamage) : 0;
    ev.pillarsMap.set(pid, {
      pillarId: pid,
      name: (meta && (meta.name || meta.shortName)) || `柱子 #${pid}`,
      shortName: (meta && meta.shortName) || '',
      kills: Number(ur.damage || 0),
      maxHp,
      totalDamage,
      remainHp,
      hasLiveHp: Boolean(tot && maxHp > 0 && totalDamage < maxHp),
    });
  });

  // Also include any live totalEventRaid pillars even if user hasn't hit them yet
  rawTotalRaids.forEach(tr => {
    const ev = ensureEvent(tr.eventId);
    const pid = Number(tr.day || 0);
    if (ev.pillarsMap.has(pid)) return;
    const key = `${tr.eventId}_${pid}`;
    const meta = eventRaidMeta.get(key);
    if (meta && meta.endedAt > ev.endedAt) ev.endedAt = meta.endedAt;
    const maxHp = Number(tr.maxHp || (meta && meta.maxHp) || 0);
    const totalDamage = Number(tr.totalDamage || 0);
    const remainHp = maxHp > 0 ? Math.max(0, maxHp - totalDamage) : 0;
    ev.pillarsMap.set(pid, {
      pillarId: pid,
      name: (meta && (meta.name || meta.shortName)) || `柱子 #${pid}`,
      shortName: (meta && meta.shortName) || '',
      kills: 0,
      maxHp,
      totalDamage,
      remainHp,
      hasLiveHp: maxHp > 0 && totalDamage < maxHp,
    });
  });

  const raidEvents = [...raidEventsMap.values()]
    .map(ev => {
      const pillars = [...ev.pillarsMap.values()].sort((a, b) => a.pillarId - b.pillarId);
      const totalKills = pillars.reduce((s, p) => s + p.kills, 0);
      const totalRemainHp = pillars.reduce((s, p) => s + p.remainHp, 0);
      const liveCount = pillars.filter(p => p.hasLiveHp).length;
      const withinTime = ev.endedAt === 0 || nowSec <= ev.endedAt;
      const isLive = liveCount > 0 && withinTime;
      return {
        eventId: ev.eventId,
        isLive,
        liveCount,
        totalKills,
        totalRemainHp,
        latestUpd: ev.latestUpd,
        endedAt: ev.endedAt,
        pillars,
      };
    })
    .filter(ev => ev.pillars.length > 0)
    .sort((a, b) => (b.latestUpd - a.latestUpd) || (Number(b.eventId) - Number(a.eventId)));

  const latestRaid = raidEvents[0] || null;
  const raid = {
    hasRecords: raidEvents.length > 0,
    active: Boolean(latestRaid && latestRaid.isLive),
    events: raidEvents,
    totalUserKills: latestRaid ? latestRaid.totalKills : 0,
  };

  // Deep Mining: Quests, Core CEs, Bond CEs, Present Box, Mystic Codes, Support Setup
  const userQuests = r.userQuest || [];
  const clearedQuests = userQuests.filter(q => Number(q.clearNum || 0) > 0);
  const unplayedOpenQuests = userQuests.filter(q => Number(q.clearNum || 0) === 0 && Number(q.isHide || 0) === 0);
  // Estimate Interlude/Rank-up quest IDs (91xxxxxx = interlude/rank-up in FGO)
  const unplayedSvtQuests = unplayedOpenQuests.filter(q => {
    const qid = Number(q.questId || 0);
    return qid >= 91000000 && qid < 95000000;
  });

  // Bond CE collection count
  let bondCeCollected = 0;
  for (const c of (r.userSvtCollection || [])) {
    const info = equipDict[String(c.svtId)];
    if (info && info[3] === 1 && Number(c.status || 0) >= 2) bondCeCollected += 1;
  }

  // Present Box
  const rawPresents = r.userPresentBox || u.userPresentBox || [];
  const presentBox = rawPresents.map(p => ({
    id: String(p.presentId || p.id || ''),
    giftType: Number(p.giftType || 0),
    objectId: Number(p.objectId || 0),
    num: Number(p.num || 0),
    message: String(p.message || ''),
    expireAt: Number(p.expireAt || 0),
  }));

  // Mystic Codes
  const mysticCodes = (r.userEquip || []).map(eq => {
    const eid = String(eq.equipId);
    const info = mysticDict[eid];
    return {
      id: eid,
      name: info ? info[0] : `魔术礼装 #${eid}`,
      icon: info ? info[1] : '',
      lv: Number(eq.lv || 1),
      exp: Number(eq.exp || 0),
    };
  }).sort((a, b) => b.lv - a.lv || Number(a.id) - Number(b.id));

  // Support Decks
  const deckNames = new Map((r.userSupportDeck || []).map(d => [String(d.supportDeckId), String(d.name || '助战 ' + d.supportDeckId)]));
  const supportDecksMap = new Map();
  for (const ld of (r.userSvtLeader || [])) {
    const did = String(ld.supportDeckId || '1');
    if (!supportDecksMap.has(did)) {
      supportDecksMap.set(did, { deckId: did, name: deckNames.get(did) || ('助战 ' + did), slots: [] });
    }
    supportDecksMap.get(did).slots.push({
      classId: Number(ld.classId || 0),
      svtId: String(ld.svtId || ''),
      lv: Number(ld.lv || 1),
      np: Number(ld.treasureDeviceLv || 1),
      s1: Number(ld.skillLv1 || 1),
      s2: Number(ld.skillLv2 || 1),
      s3: Number(ld.skillLv3 || 1),
      ceId: ld.equipTarget1 ? String(ld.equipTarget1.svtId || '') : '',
      ceLv: ld.equipTarget1 ? Number(ld.equipTarget1.lv || 0) : 0,
      ceMlb: ld.equipTarget1 ? Number(ld.equipTarget1.limitCount || 0) >= 4 : false,
    });
  }
  const supportDecks = [...supportDecksMap.values()].map(d => ({
    ...d,
    slots: d.slots.sort((a, b) => a.classId - b.classId)
  }));

  const friendCode = String(ug.friendCode || '');
  const master = {
    name: String(ug.name || 'Master').replace(/^\[[0-9a-fA-F]{6}\]/, ''),
    uid: friendCode || '000000000',
    friendCode,
    lv: Number(ug.lv || 0),
    exp: Number(ug.exp || 0),
    qp: Number(ug.qp || 0),
    freeStone: Number(ug.freeStone || 0),
    chargeStone: Number(ug.chargeStone || 0),
    stone: Number(ug.stone ?? (Number(ug.freeStone || 0) + Number(ug.chargeStone || 0))),
    mana: Number(ug.mana || 0),
    rarePri: Number(ug.rarePri || 0),
    friendPoint: Number(tbl.friendPoint || 0),
    actMax: Number(ug.actMax || 142),
    totalLogin: Number(ul.totalLoginCount || 0),
    seqLogin: Number(ul.seqLoginCount || 0),
    appVer: String(ug.appVer || ''),
    capturedAt: String(raw.captured_at || new Date().toISOString().slice(0, 19)),
    host: String(raw.host || ''),
    regTime: Number(ug.regtime || 0),
    svtKeep: Number(ug.svtKeep || 0),
    equipCount: (r.userEquip || []).length,
    ccCount: (r.userCommandCodeCollection || []).length,
    questCleared: clearedQuests.length,
  };

  return {
    master,
    servants,
    grands,
    classBoards,
    items,
    raid,
    mining: {
      questTotal: userQuests.length,
      questCleared: clearedQuests.length,
      unplayedOpenCount: unplayedOpenQuests.length,
      unplayedSvtQuestCount: unplayedSvtQuests.length,
      ceMap: Object.fromEntries(ceStats.entries()),
      bondCeCollected,
      ccReverse,
      presentBox,
      mysticCodes,
      supportDecks,
    }
  };
}

export function desensitizeToplogin(rawInput) {
  const raw = decodeToploginInput(rawInput);
  function clean(val) {
    if (Array.isArray(val)) return val.map(clean);
    if (val && typeof val === 'object') {
      const out = {};
      for (const [k, v] of Object.entries(val)) {
        if (SENSITIVE_KEYS.has(k.toLowerCase().replace(/[-_]/g,''))) continue;
        // Preserve friendCode explicitly
        out[k] = clean(v);
      }
      return out;
    }
    return val;
  }
  return clean(raw);
}

export function exportChaldeaFormat(snapshot) {
  const servants = {};
  for (const s of (snapshot.servants || [])) {
    servants[s.id] = {
      svtId: Number(s.id),
      lv: s.lv,
      np: s.np,
      skills: [s.s1, s.s2, s.s3],
      appendSkills: s.appends || [0, 0, 0, 0, 0],
      fouHp: s.fHp,
      fouAtk: s.fAtk,
      bond: s.bond,
      coins: s.coins,
      paws: s.paws || [0, 0, 0, 0, 0],
    };
  }
  const items = {};
  for (const it of (snapshot.items || [])) {
    items[it.id] = it.num;
  }
  const classScore = {};
  for (const b of (snapshot.classBoards || [])) {
    classScore[b.id] = {
      squares: b.sqIds || [],
      locks: b.lkIds || [],
    };
  }
  return {
    format: 'chaldea-kit-compatible-v1',
    exportedAt: new Date().toISOString(),
    master: {
      name: snapshot.master?.name || 'Master',
      friendCode: snapshot.master?.friendCode || snapshot.master?.uid || '',
      lv: snapshot.master?.lv || 0,
      qp: snapshot.master?.qp || 0,
      stone: snapshot.master?.stone || 0,
    },
    servants,
    items,
    classScore,
  };
}

export function analyzeClassBoardMissing(boardId, userBoard, classBoardDict = {}) {
  const bid = String(boardId);
  const meta = classBoardDict[bid];
  const unlockedSq = new Set((userBoard?.sqIds || []).map(Number));
  const unlockedLk = new Set((userBoard?.lkIds || []).map(Number));
  const missingNodes = [];
  const totalCost = {}; // itemId -> num

  if (meta && meta.sq) {
    for (const [sqIdStr, arr] of Object.entries(meta.sq)) {
      const sqId = Number(sqIdStr);
      const [name, detail, x, y, type, itemsCompact] = arr;
      if (type === 2) continue; // waypoint spacer
      const isUnlocked = type === 1 ? unlockedLk.has(sqId) : unlockedSq.has(sqId);
      if (!isUnlocked) {
        missingNodes.push({ id: sqId, name, detail, x, y, type, items: itemsCompact || [] });
        for (const [itemId, num] of (itemsCompact || [])) {
          totalCost[String(itemId)] = (totalCost[String(itemId)] || 0) + Number(num || 0);
        }
      }
    }
    missingNodes.sort((a, b) => a.type - b.type || a.id - b.id);
    const totalCount = Object.values(meta.sq).filter(a => a[4] !== 2).length;
    return {
      boardId: Number(boardId),
      name: meta.n || `星图 #${boardId}`,
      totalCount,
      unlockedCount: totalCount - missingNodes.length,
      missingNodes,
      totalCost,
      hasCoords: true,
    };
  }

  // Offline fallback without classBoardDict: diff against 1..62 signs & 63..72 locks (or 1..16 grand)
  const isGrand = Number(boardId) >= 10000;
  const maxSq = isGrand ? 16 : 62;
  const maxLk = isGrand ? 0 : 10;
  for (let i = 1; i <= maxSq; i++) {
    if (!unlockedSq.has(i)) missingNodes.push({ id: i, name: `星迹 #${i}`, detail: '', x: 0, y: 0, type: 0, items: [] });
  }
  for (let i = 63; i < 63 + maxLk; i++) {
    if (!unlockedLk.has(i)) missingNodes.push({ id: i, name: `星锁 #${i}`, detail: '', x: 0, y: 0, type: 1, items: [] });
  }
  const totalCount = maxSq + maxLk;
  return {
    boardId: Number(boardId),
    name: BASE_BOARD_META.find(b => b.id === Number(boardId))?.name || `星图 #${boardId}`,
    totalCount,
    unlockedCount: totalCount - missingNodes.length,
    missingNodes,
    totalCost,
    hasCoords: false,
  };
}

export function computeSnapshotDiff(oldSnap, newSnap, dicts = {}) {
  const svtDict = dicts.svtDict || {};
  const itemDict = dicts.itemDict || {};
  const getItem = (snap, id) => {
    const f = (snap?.items || []).find(x => x.id === String(id));
    return f ? f.num : 0;
  };
  const oldM = oldSnap?.master || {};
  const newM = newSnap?.master || {};

  const kpiDeltas = {
    stone: (newM.stone || 0) - (oldM.stone || 0),
    tickets: getItem(newSnap, 4001) - getItem(oldSnap, 4001),
    qp: (newM.qp || 0) - (oldM.qp || 0),
    grails: getItem(newSnap, 7999) - getItem(oldSnap, 7999),
    lores: getItem(newSnap, 6999) - getItem(oldSnap, 6999),
    goldApples: getItem(newSnap, 100) - getItem(oldSnap, 100),
    mana: (newM.mana || 0) - (oldM.mana || 0),
    totalLogin: (newM.totalLogin || 0) - (oldM.totalLogin || 0),
  };

  const oldSvtMap = new Map((oldSnap?.servants || []).map(s => [String(s.id), s]));
  const newSvtMap = new Map((newSnap?.servants || []).map(s => [String(s.id), s]));

  const newServants = [];
  const npUpgrades = [];
  const lvMilestones = [];
  const bondUpgrades = [];
  const skillUpgrades = [];

  for (const [id, ns] of newSvtMap.entries()) {
    const name = svtDict[id]?.[0] || `从者#${id}`;
    const rarity = svtDict[id]?.[1] ?? 0;
    const os = oldSvtMap.get(id);
    if (!os) {
      newServants.push({ id, name, rarity, lv: ns.lv, np: ns.np });
      continue;
    }
    if (ns.np > os.np) npUpgrades.push({ id, name, rarity, from: os.np, to: ns.np });
    if (ns.lv > os.lv && (ns.lv >= 100 || ns.lv - os.lv >= 10)) {
      lvMilestones.push({ id, name, rarity, from: os.lv, to: ns.lv });
    }
    if (ns.bond > os.bond) bondUpgrades.push({ id, name, rarity, from: os.bond, to: ns.bond });
    const oldSum = os.s1 + os.s2 + os.s3;
    const newSum = ns.s1 + ns.s2 + ns.s3;
    if (newSum > oldSum) skillUpgrades.push({ id, name, from: `${os.s1}/${os.s2}/${os.s3}`, to: `${ns.s1}/${ns.s2}/${ns.s3}`, delta: newSum - oldSum });
  }

  // Class Score delta
  const oldCb = new Map((oldSnap?.classBoards || []).map(b => [b.id, (b.sq || 0) + (b.lk || 0)]));
  const newCb = new Map((newSnap?.classBoards || []).map(b => [b.id, (b.sq || 0) + (b.lk || 0)]));
  const classScoreDeltas = [];
  for (const [bid, nCnt] of newCb.entries()) {
    const oCnt = oldCb.get(bid) || 0;
    if (nCnt !== oCnt) {
      const bName = BASE_BOARD_META.find(b => b.id === bid)?.name || `星图#${bid}`;
      classScoreDeltas.push({ boardId: bid, name: bName, from: oCnt, to: nCnt, delta: nCnt - oCnt });
    }
  }

  // Key Materials delta
  const allItemIds = new Set([
    ...(oldSnap?.items || []).map(x => x.id),
    ...(newSnap?.items || []).map(x => x.id),
  ]);
  const materialDeltas = [];
  for (const id of allItemIds) {
    const oNum = getItem(oldSnap, id);
    const nNum = getItem(newSnap, id);
    if (nNum !== oNum) {
      const name = itemDict[id]?.[0] || `道具#${id}`;
      materialDeltas.push({ id, name, from: oNum, to: nNum, delta: nNum - oNum });
    }
  }
  materialDeltas.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));

  return {
    oldCapturedAt: oldM.capturedAt || '',
    newCapturedAt: newM.capturedAt || '',
    kpiDeltas,
    newServants,
    npUpgrades,
    lvMilestones,
    bondUpgrades,
    skillUpgrades,
    classScoreDeltas,
    materialDeltas,
  };
}

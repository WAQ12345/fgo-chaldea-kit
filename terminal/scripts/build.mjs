import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_HTML = path.resolve(__dirname, '../index.html');

function parseInputArg() {
  const idx = process.argv.indexOf('--input');
  return (idx !== -1 && process.argv[idx + 1]) ? path.resolve(process.argv[idx + 1]) : null;
}

const DEMO_TOPLOGIN = {
  captured_at: '2026-12-25T12:00:00',
  host: 'demo.chaldea.local',
  data: {
    cache: {
      replaced: {
        userGame: [{ name: 'Demo Master', friendCode: '000000000', lv: 150, qp: 500000000, freeStone: 300, chargeStone: 0, stone: 300, mana: 5000, rarePri: 10, actMax: 142, appVer: 'Demo', svtKeep: 500 }],
        userLogin: [{ totalLoginCount: 365, seqLoginCount: 30 }],
        tblUserGame: [{ friendPoint: 200000 }],
        userSvt: [
          { id: 1, svtId: 100100, lv: 90, limitCount: 4, skillLv1: 10, skillLv2: 10, skillLv3: 10, treasureDeviceLv1: 1, adjustAtk: 1000, adjustHp: 1000 },
          { id: 2, svtId: 504500, lv: 90, limitCount: 4, skillLv1: 10, skillLv2: 10, skillLv3: 10, treasureDeviceLv1: 1, adjustAtk: 1000, adjustHp: 1000 },
          { id: 3, svtId: 800100, lv: 80, limitCount: 4, skillLv1: 10, skillLv2: 10, skillLv3: 10, treasureDeviceLv1: 3, adjustAtk: 1000, adjustHp: 1000 }
        ],
        userItem: [{ itemId: 100, num: 50 }, { itemId: 101, num: 30 }, { itemId: 4001, num: 10 }, { itemId: 7999, num: 5 }]
      },
      updated: {}
    }
  }
};

async function main() {
  console.log('Fetching Atlas Academy CN metadata...');
  const [svts, items, ccs] = await Promise.all([
    fetch('https://api.atlasacademy.io/export/CN/basic_servant.json').then(r => r.json()),
    fetch('https://api.atlasacademy.io/export/CN/nice_item.json').then(r => r.json()),
    fetch('https://api.atlasacademy.io/export/CN/basic_command_code.json').then(r => r.json()),
  ]);

  // Compact metadata dictionaries for offline & future JSON drop support
  // svtDict[id] = [name, rarity, className, faceUrl, collectionNo]
  const svtDict = {};
  for (const s of svts) {
    svtDict[String(s.id)] = [s.name, s.rarity, s.className, s.face, s.collectionNo];
  }

  // ccDict[id] = [name, rarity, faceUrl]
  const ccDict = {};
  for (const c of ccs) {
    ccDict[String(c.id)] = [c.name, c.rarity, c.face];
  }

  // itemDict[id] = [name, icon, type]
  const itemDict = {};
  for (const it of items) {
    const idNum = Number(it.id);
    if (
      (idNum >= 6500 && idNum < 6600) || // ascension/skill mats
      (idNum >= 6001 && idNum <= 6207) || // gems/pieces/monuments
      (idNum >= 50 && idNum <= 75) || // class score mats
      (idNum >= 100 && idNum <= 105) || // apples
      (idNum >= 2000 && idNum <= 2110) || // fou paws
      [16, 46, 48, 1000, 4001, 5000, 5001, 5002, 5003, 6999, 7998, 7999, 94137703].includes(idNum) ||
      /圣杯|传承结晶|梦火|果实|呼符|纯净棱镜|巡灵之叶|星光之砂|火炬|星冠结晶|兽之足迹|纹章/.test(it.name)
    ) {
      itemDict[String(it.id)] = [it.name, it.icon, it.type];
    }
  }

  console.log('Parsing user toplogin JSON...');
  const inputPath = parseInputArg();
  const raw = inputPath ? JSON.parse(fs.readFileSync(inputPath, 'utf8')) : DEMO_TOPLOGIN;
  const snapshot = extractSnapshot(raw, svtDict, itemDict);

  // Fetch exact 5-card decks (Q/A/B) for servants with paws, engraved codes, or grand status
  const cardTargetIds = [...new Set(
    snapshot.servants
      .filter(s => s.isGrand || s.pawSum > 0 || s.codeCount > 0)
      .map(s => s.id)
  )];
  const cardDict = {};
  await Promise.all(cardTargetIds.map(async sid => {
    try {
      const res = await fetch(`https://api.atlasacademy.io/nice/CN/servant/${sid}?lore=false`);
      if (res.ok) {
        const d = await res.json();
        if (Array.isArray(d.cards) && d.cards.length === 5) cardDict[sid] = d.cards;
      }
    } catch {}
  }));

  console.log(`Extracted: ${snapshot.servants.length} unique servants, ${snapshot.items.length} tracked items, ${snapshot.grands.length} grands, ${Object.keys(cardDict).length} card decks`);

  const html = buildHtml(snapshot, svtDict, itemDict, ccDict, cardDict);
  fs.mkdirSync(path.dirname(OUT_HTML), { recursive: true });
  fs.writeFileSync(OUT_HTML, html, 'utf8');
  console.log(`Wrote ${OUT_HTML} (${(Buffer.byteLength(html, 'utf8') / 1024).toFixed(1)} KB)`);
}

function extractSnapshot(raw, svtDict, itemDict) {
  const r = raw?.data?.cache?.replaced || {};
  const u = raw?.data?.cache?.updated || {};
  const ug = (r.userGame && r.userGame[0]) || {};
  const ul = (u.userLogin && u.userLogin[0]) || (r.userLogin && r.userLogin[0]) || {};
  const tbl = (r.tblUserGame && r.tblUserGame[0]) || {};

  const cleanName = String(ug.name || 'Master').replace(/^\[[0-9a-fA-F]{6}\]/, '');

  const master = {
    name: cleanName,
    uid: String(ug.friendCode || ug.userId || ''),
    lv: Number(ug.lv || 0),
    exp: Number(ug.exp || 0),
    qp: Number(ug.qp || 0),
    freeStone: Number(ug.freeStone || 0),
    chargeStone: Number(ug.chargeStone || 0),
    stone: Number(ug.stone ?? (Number(ug.freeStone || 0) + Number(ug.chargeStone || 0))),
    mana: Number(ug.mana || 0),
    rarePri: Number(ug.rarePri || 0),
    friendPoint: Number(tbl.friendPoint || 0),
    actMax: Number(ug.actMax || 0),
    totalLogin: Number(ul.totalLoginCount || 0),
    seqLogin: Number(ul.seqLoginCount || 0),
    appVer: String(ug.appVer || ''),
    capturedAt: String(raw.captured_at || ''),
    host: String(raw.host || ''),
    regTime: Number(ug.regtime || 0),
    svtKeep: Number(ug.svtKeep || 0),
    equipCount: (r.userEquip || []).length,
    ccCount: (r.userCommandCodeCollection || []).length,
    questCleared: (r.userQuest || []).filter(q => Number(q.clearNum) > 0).length,
  };

  // Maps
  const colMap = new Map();
  for (const c of (r.userSvtCollection || [])) {
    colMap.set(String(c.svtId), c);
  }
  const coinMap = new Map();
  for (const c of (r.userSvtCoin || [])) {
    coinMap.set(String(c.svtId), Number(c.num || 0));
  }
  const appendUnlockMap = new Map();
  for (const a of (r.userSvtAppendPassiveSkill || [])) {
    appendUnlockMap.set(String(a.svtId), (a.unlockNums || []).map(Number));
  }
  const appendLvMap = new Map();
  for (const a of (r.userSvtAppendPassiveSkillLv || [])) {
    const nums = (a.appendPassiveSkillNums || []).map(Number);
    const lvs = (a.appendPassiveSkillLvs || []).map(Number);
    const m = {};
    nums.forEach((n, i) => { m[n] = lvs[i] || 1; });
    appendLvMap.set(String(a.userSvtId), m);
  }
  const pawMap = new Map();
  for (const p of (r.userSvtCommandCard || [])) {
    pawMap.set(String(p.svtId), (p.commandCardParam || [0,0,0,0,0]).map(Number));
  }
  const userCcIdToCodeId = new Map();
  for (const uc of (r.userCommandCode || [])) {
    userCcIdToCodeId.set(String(uc.id), String(uc.commandCodeId));
  }
  const codeMap = new Map();
  for (const sc of (r.userSvtCommandCode || [])) {
    const slots = (sc.userCommandCodeIds || [0,0,0,0,0]).map(id => {
      const n = Number(id);
      if (n <= 0) return n; // 0 = locked, -1 = unlocked empty
      return userCcIdToCodeId.get(String(n)) || 0;
    });
    codeMap.set(String(sc.svtId), slots);
  }
  const grandSet = new Set((r.userSvtGrand || []).map(g => String(g.svtId)));

  // Deduplicate owned servants (keep highest lv / np / skill copy per svtId)
  const bestSvt = new Map();
  const markStorage = (arr, inStorage) => {
    for (const s of (arr || [])) {
      const sid = String(s.svtId);
      if (!svtDict[sid]) continue;
      const score = Number(s.lv || 0) * 1000 + Number(s.treasureDeviceLv1 || 1) * 100 + Number(s.skillLv1 || 1) + Number(s.skillLv2 || 1) + Number(s.skillLv3 || 1);
      const prev = bestSvt.get(sid);
      if (!prev || score > prev._score) {
        bestSvt.set(sid, { ...s, _score: score, _storage: inStorage });
      }
    }
  };
  markStorage(r.userSvt, false);
  markStorage(r.userSvtStorage, true);

  const servants = [];
  for (const [sid, s] of bestSvt.entries()) {
    const col = colMap.get(sid) || {};
    const unlocked = appendUnlockMap.get(sid) || [];
    const lvsObj = appendLvMap.get(String(s.id)) || {};
    // 5-slot append array: index 0..4 corresponds to 100..104; 0 = locked, 1..10 = unlocked lv
    const appends = [100, 101, 102, 103, 104].map(num => {
      if (lvsObj[num]) return lvsObj[num];
      return unlocked.includes(num) ? 1 : 0;
    });
    const paws = pawMap.get(sid) || [0, 0, 0, 0, 0];
    const pawSum = paws.reduce((a, b) => a + b, 0);
    const codes = codeMap.get(sid) || [0, 0, 0, 0, 0];
    const codeCount = codes.filter(c => typeof c === 'string' && c.length > 0).length;
    servants.push({
      id: sid,
      uid: String(s.id),
      lv: Number(s.lv || 1),
      np: Number(s.treasureDeviceLv1 || 1),
      s1: Number(s.skillLv1 || 1),
      s2: Number(s.skillLv2 || 1),
      s3: Number(s.skillLv3 || 1),
      fHp: Number(s.adjustHp || 0) * 10,
      fAtk: Number(s.adjustAtk || 0) * 10,
      exc: Number(s.exceedCount || 0),
      atk: Number(s.atk || col.maxAtk || 0),
      hp: Number(s.hp || col.maxHp || 0),
      bond: Number(col.friendshipRank || 0),
      bondExp: Number(col.friendship || 0),
      bondExc: Number(col.friendshipExceedCount || 0),
      coins: coinMap.get(sid) || 0,
      appends,
      paws,
      pawSum,
      codes,
      codeCount,
      isGrand: grandSet.has(sid) ? 1 : 0,
      storage: s._storage ? 1 : 0,
      createdAt: Number(s.createdAt || 0),
    });
  }

  // Grand Servants
  const grands = (r.userSvtGrand || []).map(g => {
    const sid = String(g.svtId);
    const col = colMap.get(sid) || {};
    return {
      graphId: Number(g.grandGraphId),
      id: sid,
      lv: Number(g.lv || 100),
      np: Number(g.treasureDeviceLv || 1),
      s1: Number(g.skillLv1 || 10),
      s2: Number(g.skillLv2 || 10),
      s3: Number(g.skillLv3 || 10),
      fHp: Number(g.adjustHp || 0) * 10,
      fAtk: Number(g.adjustAtk || 0) * 10,
      atk: Number(g.atk || 0),
      hp: Number(g.hp || 0),
      bond: Number(col.friendshipRank || 0),
      appends: (g.appendPassiveSkill || []).map(a => Number(a.skillLv || 1)),
      paws: (g.commandCardParam || []).map(Number),
    };
  }).sort((a, b) => a.graphId - b.graphId);

  // Class boards
  const classBoards = (r.userClassBoardSquare || []).map(b => ({
    id: Number(b.classBoardBaseId),
    sq: (b.classBoardSquareIds || []).length,
    lk: (b.classBoardUnlockSquareIds || []).length,
  }));

  // Items
  const items = [];
  for (const it of (r.userItem || [])) {
    const id = String(it.itemId);
    if (itemDict[id]) {
      items.push({ id, num: Number(it.num || 0) });
    }
  }

  return { master, servants, grands, classBoards, items };
}

function buildHtml(snapshot, svtDict, itemDict, ccDict, cardDict) {
  const safeJson = obj => JSON.stringify(obj).replace(/<\//g, '<\\/');

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>CHALDEAS — 迦勒底灵基解析与战术规划终端 | FGO</title>
<link rel="icon" type="image/svg+xml" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'%3E%3Crect x='2' y='2' width='60' height='60' rx='14' fill='%2308152c' stroke='%23e8c468' stroke-width='2.5'/%3E%3Ccircle cx='32' cy='32' r='22' fill='none' stroke='%23e8c468' stroke-width='2'/%3E%3Cellipse cx='32' cy='32' rx='23' ry='8' transform='rotate(-28 32 32)' fill='none' stroke='%23e8c468' stroke-width='1.5'/%3E%3Cellipse cx='32' cy='32' rx='21' ry='7' transform='rotate(32 32 32)' fill='none' stroke='%235ce1ff' stroke-width='1.3'/%3E%3Ccircle cx='32' cy='32' r='11' fill='%231a90e2' stroke='%23d2f7ff' stroke-width='1.2'/%3E%3Cpath d='M32 14 L34.5 29.5 L50 32 L34.5 34.5 L32 50 L29.5 34.5 L14 32 L29.5 29.5 Z' fill='%23ffffff'/%3E%3C/svg%3E" />
<style>
  :root {
    --bg-void: #050b18;
    --bg-deep: #091428;
    --bg-panel: rgba(13, 27, 54, 0.78);
    --bg-panel-solid: #0d1b36;
    --bg-card: rgba(17, 34, 68, 0.65);
    --cyan-bright: #5ce1ff;
    --cyan-mid: #22b8e6;
    --cyan-dim: rgba(92, 225, 255, 0.16);
    --gold-bright: #f5da8c;
    --gold-mid: #d4af37;
    --gold-dark: #8c6b1f;
    --crimson: #ef4444;
    --amber: #f59e0b;
    --emerald: #34d399;
    --violet: #a78bfa;
    --text-main: #eaf2ff;
    --text-sub: #9cb3d9;
    --text-muted: #647da8;
    --border-cyan: rgba(92, 225, 255, 0.28);
    --border-gold: rgba(212, 175, 55, 0.42);
    --font-display: 'Cinzel', 'Noto Serif SC', 'Songti SC', 'SimSun', Georgia, serif;
    --font-serif: 'Noto Serif SC', 'Songti SC', 'SimSun', Georgia, serif;
    --font-sans: 'Noto Sans SC', 'Microsoft YaHei UI', 'PingFang SC', 'Segoe UI', -apple-system, BlinkMacSystemFont, sans-serif;
    --font-mono: 'JetBrains Mono', 'Cascadia Code', Consolas, 'Courier New', monospace;
  }

  * { box-sizing: border-box; margin: 0; padding: 0; }
  html { scroll-behavior: smooth; }
  body {
    background: var(--bg-void);
    color: var(--text-main);
    font-family: var(--font-sans);
    min-height: 100vh;
    overflow-x: hidden;
    line-height: 1.55;
    background-image:
      radial-gradient(ellipse 80% 50% at 50% -10%, rgba(34, 184, 230, 0.18), transparent 65%),
      radial-gradient(ellipse 60% 45% at 88% 12%, rgba(212, 175, 55, 0.12), transparent 60%),
      radial-gradient(ellipse 50% 40% at 10% 85%, rgba(56, 189, 248, 0.09), transparent 60%);
  }

  /* Chaldea Celestial Grid & Starfield Overlay */
  .chaldea-bg {
    position: fixed;
    inset: 0;
    pointer-events: none;
    z-index: 0;
    overflow: hidden;
  }
  .chaldea-grid {
    position: absolute;
    inset: 0;
    background-image:
      linear-gradient(rgba(92, 225, 255, 0.035) 1px, transparent 1px),
      linear-gradient(90deg, rgba(92, 225, 255, 0.035) 1px, transparent 1px);
    background-size: 56px 56px;
    mask-image: radial-gradient(circle at 50% 25%, rgba(0,0,0,0.8), transparent 82%);
  }
  .astrolabe {
    position: absolute;
    top: -180px;
    right: -180px;
    width: 720px;
    height: 720px;
    opacity: 0.14;
    animation: spinSlow 110s linear infinite;
  }
  .astrolabe-2 {
    position: absolute;
    bottom: -240px;
    left: -200px;
    width: 620px;
    height: 620px;
    opacity: 0.08;
    animation: spinReverse 140s linear infinite;
  }
  @keyframes spinSlow { to { transform: rotate(360deg); } }
  @keyframes spinReverse { to { transform: rotate(-360deg); } }
  @keyframes fadeSlideUp {
    from { opacity: 0; transform: translateY(14px); }
    to { opacity: 1; transform: translateY(0); }
  }
  @keyframes pulseGlow {
    0%, 100% { box-shadow: 0 0 12px rgba(92, 225, 255, 0.2); }
    50% { box-shadow: 0 0 24px rgba(92, 225, 255, 0.45); }
  }

  /* Layout Shell */
  .app-shell {
    position: relative;
    z-index: 1;
    max-width: 1440px;
    margin: 0 auto;
    padding: 20px 24px 64px;
  }

  /* Top Chaldea Header */
  .hero-header {
    position: relative;
    background: linear-gradient(135deg, rgba(13, 29, 60, 0.92), rgba(7, 17, 36, 0.95));
    border: 1px solid var(--border-gold);
    border-radius: 4px;
    padding: 22px 28px;
    margin-bottom: 18px;
    box-shadow: 0 18px 50px rgba(0, 0, 0, 0.55), inset 0 1px 0 rgba(245, 218, 140, 0.25);
    overflow: hidden;
    animation: fadeSlideUp 0.55s ease-out both;
  }
  .hero-header::before, .hero-header::after {
    content: '';
    position: absolute;
    width: 18px;
    height: 18px;
    border-color: var(--gold-bright);
    border-style: solid;
    pointer-events: none;
  }
  .hero-header::before { top: 6px; left: 6px; border-width: 2px 0 0 2px; }
  .hero-header::after { bottom: 6px; right: 6px; border-width: 0 2px 2px 0; }

  .hero-top {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 18px;
  }
  .brand-block {
    display: flex;
    align-items: center;
    gap: 16px;
  }
  .chaldea-emblem {
    width: 58px;
    height: 58px;
    flex-shrink: 0;
    filter: drop-shadow(0 0 12px rgba(92, 225, 255, 0.45));
  }
  .brand-eyebrow {
    font-family: var(--font-display);
    font-size: 11px;
    letter-spacing: 0.28em;
    color: var(--cyan-bright);
    text-transform: uppercase;
  }
  .master-title {
    display: flex;
    align-items: baseline;
    gap: 12px;
    flex-wrap: wrap;
  }
  .master-name {
    font-family: var(--font-serif);
    font-size: 28px;
    font-weight: 900;
    background: linear-gradient(180deg, #fff8dc 0%, #f5da8c 55%, #c99d2e 100%);
    -webkit-background-clip: text;
    -webkit-text-fill-color: transparent;
    letter-spacing: 0.04em;
  }
  .master-lv-pill {
    font-family: var(--font-mono);
    font-size: 12px;
    font-weight: 700;
    padding: 3px 10px;
    border-radius: 2px;
    background: linear-gradient(90deg, rgba(212, 175, 55, 0.25), rgba(212, 175, 55, 0.08));
    border: 1px solid var(--gold-mid);
    color: var(--gold-bright);
  }
  .master-meta {
    display: flex;
    flex-wrap: wrap;
    gap: 14px;
    margin-top: 4px;
    font-size: 12px;
    color: var(--text-sub);
    font-family: var(--font-mono);
  }
  .master-meta span b { color: var(--text-main); font-weight: 600; }

  .hero-actions {
    display: flex;
    align-items: center;
    gap: 10px;
    flex-wrap: wrap;
  }
  .btn-chaldea {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    padding: 9px 16px;
    font-size: 13px;
    font-weight: 600;
    font-family: var(--font-sans);
    color: var(--gold-bright);
    background: linear-gradient(180deg, rgba(212, 175, 55, 0.2), rgba(140, 107, 31, 0.14));
    border: 1px solid var(--border-gold);
    border-radius: 3px;
    cursor: pointer;
    transition: all 0.2s ease;
  }
  .btn-chaldea:hover {
    background: linear-gradient(180deg, rgba(212, 175, 55, 0.34), rgba(140, 107, 31, 0.26));
    box-shadow: 0 0 18px rgba(212, 175, 55, 0.3);
    transform: translateY(-1px);
  }
  .btn-cyan {
    color: var(--cyan-bright);
    background: linear-gradient(180deg, rgba(34, 184, 230, 0.2), rgba(14, 70, 115, 0.2));
    border-color: var(--border-cyan);
  }
  .btn-cyan:hover {
    background: linear-gradient(180deg, rgba(34, 184, 230, 0.34), rgba(14, 70, 115, 0.34));
    box-shadow: 0 0 18px rgba(92, 225, 255, 0.3);
  }

  /* Resource Telemetry Strip */
  .telemetry-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(175px, 1fr));
    gap: 10px;
    margin-top: 18px;
    padding-top: 16px;
    border-top: 1px solid rgba(92, 225, 255, 0.14);
  }
  .tele-card {
    background: rgba(8, 18, 38, 0.72);
    border: 1px solid rgba(92, 225, 255, 0.18);
    border-left: 3px solid var(--cyan-mid);
    padding: 10px 13px;
    border-radius: 3px;
    transition: border-color 0.2s, transform 0.2s;
  }
  .tele-card:hover { border-color: var(--cyan-bright); transform: translateY(-1px); }
  .tele-card.gold { border-left-color: var(--gold-mid); }
  .tele-card.warn { border-left-color: var(--crimson); background: rgba(55, 14, 24, 0.45); }
  .tele-label {
    font-size: 11px;
    color: var(--text-sub);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
  }
  .tele-val {
    font-family: var(--font-mono);
    font-size: 20px;
    font-weight: 700;
    color: var(--text-main);
    margin-top: 3px;
    letter-spacing: -0.02em;
  }
  .tele-card.gold .tele-val { color: var(--gold-bright); }
  .tele-card.warn .tele-val { color: #fca5a5; }
  .tele-sub {
    font-size: 11px;
    color: var(--text-muted);
    margin-top: 2px;
    font-family: var(--font-mono);
  }
  .pill-tag {
    font-size: 10px;
    padding: 1px 6px;
    border-radius: 2px;
    font-weight: 700;
  }
  .pill-red { background: rgba(239, 68, 68, 0.22); color: #fca5a5; border: 1px solid rgba(239, 68, 68, 0.45); }
  .pill-gold { background: rgba(212, 175, 55, 0.2); color: var(--gold-bright); border: 1px solid rgba(212, 175, 55, 0.4); }
  .pill-cyan { background: rgba(34, 184, 230, 0.2); color: var(--cyan-bright); border: 1px solid rgba(92, 225, 255, 0.4); }
  .pill-green { background: rgba(52, 211, 153, 0.18); color: #6ee7b7; border: 1px solid rgba(52, 211, 153, 0.4); }

  /* Primary Navigation Tabs */
  .nav-tabs {
    display: grid;
    grid-template-columns: repeat(6, minmax(0, 1fr));
    gap: 6px;
    margin-bottom: 20px;
    padding: 6px;
    background: linear-gradient(180deg, rgba(10, 22, 46, 0.92), rgba(7, 15, 32, 0.95));
    border: 1px solid var(--border-cyan);
    border-top-color: var(--border-gold);
    border-radius: 5px;
    position: sticky;
    top: 10px;
    z-index: 30;
    backdrop-filter: blur(14px);
    box-shadow: 0 10px 30px rgba(0, 0, 0, 0.45);
  }
  @media (max-width: 980px) {
    .nav-tabs { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  }
  @media (max-width: 560px) {
    .nav-tabs { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  }
  .nav-tab {
    position: relative;
    padding: 9px 10px 10px;
    border: 1px solid transparent;
    background: rgba(14, 30, 62, 0.25);
    color: var(--text-sub);
    font-family: var(--font-sans);
    cursor: pointer;
    border-radius: 4px;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 2px;
    transition: all 0.2s ease;
    overflow: hidden;
  }
  .nav-tab::after {
    content: '';
    position: absolute;
    left: 16%;
    right: 16%;
    bottom: 0;
    height: 2px;
    background: linear-gradient(90deg, transparent, var(--gold-bright), var(--cyan-bright), transparent);
    opacity: 0;
    transform: scaleX(0.4);
    transition: opacity 0.22s ease, transform 0.22s ease;
  }
  .nav-tab:hover {
    color: var(--text-main);
    background: rgba(92, 225, 255, 0.1);
    border-color: rgba(92, 225, 255, 0.25);
  }
  .nav-tab.active {
    color: var(--gold-bright);
    background: linear-gradient(180deg, rgba(212, 175, 55, 0.2), rgba(34, 184, 230, 0.14));
    border-color: rgba(212, 175, 55, 0.55);
    box-shadow: inset 0 1px 0 rgba(245, 218, 140, 0.25), 0 0 16px rgba(92, 225, 255, 0.12);
  }
  .nav-tab.active::after {
    opacity: 1;
    transform: scaleX(1);
  }
  .nav-tab .tab-zh {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    font-size: 13px;
    font-weight: 700;
    white-space: nowrap;
  }
  .nav-tab .tab-badge {
    font-family: var(--font-mono);
    font-size: 10px;
    font-weight: 700;
    padding: 0 5px;
    border-radius: 99px;
    background: rgba(92, 225, 255, 0.16);
    color: var(--cyan-bright);
    border: 1px solid rgba(92, 225, 255, 0.3);
    line-height: 1.5;
  }
  .nav-tab.active .tab-badge {
    background: rgba(212, 175, 55, 0.24);
    color: var(--gold-bright);
    border-color: rgba(212, 175, 55, 0.5);
  }
  .nav-tab .tab-en {
    font-family: var(--font-display);
    font-size: 9.5px;
    letter-spacing: 0.16em;
    opacity: 0.62;
    white-space: nowrap;
  }
  .nav-tab.active .tab-en { opacity: 0.9; color: var(--cyan-bright); }

  .tab-panel { display: none; animation: fadeSlideUp 0.35s ease-out both; }
  .tab-panel.active { display: block; }

  /* Section Panels */
  .panel {
    background: var(--bg-panel);
    border: 1px solid var(--border-cyan);
    border-radius: 4px;
    padding: 20px 22px;
    margin-bottom: 18px;
    backdrop-filter: blur(8px);
    position: relative;
  }
  .panel.gold-frame {
    border-color: var(--border-gold);
    background: linear-gradient(160deg, rgba(24, 34, 62, 0.85), rgba(10, 19, 40, 0.9));
  }
  .panel-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    margin-bottom: 16px;
    padding-bottom: 10px;
    border-bottom: 1px solid rgba(92, 225, 255, 0.16);
  }
  .panel-title {
    display: flex;
    align-items: baseline;
    gap: 10px;
  }
  .panel-title h2 {
    font-family: var(--font-serif);
    font-size: 18px;
    font-weight: 700;
    color: var(--gold-bright);
    letter-spacing: 0.04em;
  }
  .panel-title .en {
    font-family: var(--font-display);
    font-size: 11px;
    letter-spacing: 0.2em;
    color: var(--cyan-bright);
    text-transform: uppercase;
  }

  /* Two/Three column grids */
  .grid-2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 18px; }
  .grid-3 { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 16px; }
  @media (max-width: 1024px) {
    .grid-2, .grid-3 { grid-template-columns: 1fr; }
  }

  /* Diagnostic Insight Cards */
  .insights-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 14px;
  }
  @media (max-width: 900px) {
    .insights-grid { grid-template-columns: 1fr; }
  }
  .insight-card {
    padding: 16px 18px;
    border-radius: 4px;
    background: rgba(8, 17, 36, 0.82);
    border: 1px solid rgba(92, 225, 255, 0.2);
    border-left-width: 4px;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .insight-card.crit { border-left-color: var(--crimson); background: rgba(48, 14, 24, 0.45); }
  .insight-card.warn { border-left-color: var(--amber); background: rgba(48, 32, 12, 0.35); }
  .insight-card.good { border-left-color: var(--emerald); background: rgba(10, 38, 32, 0.35); }
  .insight-card.info { border-left-color: var(--cyan-bright); }
  .insight-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 12px;
    font-size: 14px;
    font-weight: 700;
    line-height: 1.45;
    color: var(--text-main);
  }
  .insight-head .pill-tag {
    flex-shrink: 0;
    white-space: nowrap;
    margin-top: 2px;
  }
  .insight-body {
    font-size: 13px;
    color: #b7c9e6;
    line-height: 1.75;
    letter-spacing: 0.01em;
  }
  .insight-body b { color: var(--gold-bright); font-weight: 600; }

  /* Grand Servants Hall */
  .grand-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(310px, 1fr));
    gap: 18px;
  }
  .grand-card {
    position: relative;
    display: flex;
    gap: 14px;
    padding: 16px;
    background: linear-gradient(135deg, rgba(28, 42, 76, 0.82), rgba(11, 20, 42, 0.94));
    border: 1px solid var(--border-gold);
    border-radius: 8px;
    overflow: hidden;
    transition: transform 0.2s, box-shadow 0.2s;
  }
  .grand-card:hover {
    transform: translateY(-2px);
    box-shadow: 0 10px 26px rgba(212, 175, 55, 0.24);
  }
  .grand-card::after {
    content: 'GRAND';
    position: absolute;
    top: 7px;
    right: -18px;
    transform: rotate(35deg);
    background: linear-gradient(90deg, var(--gold-dark), var(--gold-bright));
    color: #0b1428;
    font-family: var(--font-display);
    font-size: 9px;
    font-weight: 800;
    padding: 1px 22px;
    letter-spacing: 0.1em;
  }
  .svt-avatar {
    width: 72px;
    height: 72px;
    border-radius: 6px;
    border: 2px solid var(--gold-mid);
    object-fit: cover;
    background: #0a1630;
    flex-shrink: 0;
  }
  .svt-avatar.r4 { border-color: #d4af37; }
  .svt-avatar.r3 { border-color: #cbd5e1; }
  .svt-avatar.r2, .svt-avatar.r1 { border-color: #b45309; }
  .svt-avatar.r0 { border-color: #a78bfa; }

  .grand-info { min-width: 0; flex: 1; }
  .grand-slot {
    font-size: 10px;
    color: var(--cyan-bright);
    font-family: var(--font-mono);
    text-transform: uppercase;
    letter-spacing: 0.08em;
  }
  .grand-name {
    font-family: var(--font-serif);
    font-size: 14px;
    font-weight: 700;
    color: var(--gold-bright);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    margin: 2px 0 4px;
  }
  .mini-badges {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
  }
  .mbadge {
    font-family: var(--font-mono);
    font-size: 10px;
    padding: 1px 5px;
    border-radius: 2px;
    background: rgba(92, 225, 255, 0.12);
    border: 1px solid rgba(92, 225, 255, 0.25);
    color: var(--text-main);
  }
  .mbadge.gold { background: rgba(212, 175, 55, 0.2); border-color: rgba(212, 175, 55, 0.5); color: var(--gold-bright); }
  .mbadge.pink { background: rgba(244, 114, 182, 0.16); border-color: rgba(244, 114, 182, 0.45); color: #f9a8d4; }
  .mbadge.green { background: rgba(52, 211, 153, 0.16); border-color: rgba(52, 211, 153, 0.45); color: #6ee7b7; }

  /* Charts */
  .bar-chart { display: flex; flex-direction: column; gap: 8px; }
  .bar-row { display: grid; grid-template-columns: 92px 1fr 56px; align-items: center; gap: 10px; font-size: 12px; }
  .bar-label { color: var(--text-sub); text-align: right; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .bar-track {
    height: 16px;
    background: rgba(6, 14, 30, 0.85);
    border: 1px solid rgba(92, 225, 255, 0.16);
    border-radius: 2px;
    overflow: hidden;
    position: relative;
  }
  .bar-fill {
    height: 100%;
    background: linear-gradient(90deg, #1d70b8, var(--cyan-bright));
    transition: width 0.6s ease;
  }
  .bar-fill.gold { background: linear-gradient(90deg, var(--gold-dark), var(--gold-bright)); }
  .bar-fill.purple { background: linear-gradient(90deg, #6d28d9, #c084fc); }
  .bar-val { font-family: var(--font-mono); font-size: 12px; color: var(--text-main); text-align: right; }

  /* Servant Box Controls & Grid */
  .filter-bar {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
    margin-bottom: 14px;
    align-items: center;
  }
  .input-chaldea, .select-chaldea {
    background: rgba(6, 15, 32, 0.9);
    border: 1px solid var(--border-cyan);
    color: var(--text-main);
    padding: 8px 12px;
    border-radius: 3px;
    font-size: 13px;
    font-family: var(--font-sans);
    outline: none;
  }
  .input-chaldea:focus, .select-chaldea:focus {
    border-color: var(--gold-bright);
    box-shadow: 0 0 10px rgba(212, 175, 55, 0.22);
  }
  .chip-group { display: flex; flex-wrap: wrap; gap: 6px; }
  .chip {
    padding: 5px 11px;
    font-size: 12px;
    border-radius: 3px;
    border: 1px solid rgba(92, 225, 255, 0.25);
    background: rgba(9, 20, 42, 0.7);
    color: var(--text-sub);
    cursor: pointer;
    transition: all 0.15s;
  }
  .chip:hover { color: #fff; border-color: var(--cyan-bright); }
  .chip.active {
    background: rgba(212, 175, 55, 0.24);
    border-color: var(--gold-bright);
    color: var(--gold-bright);
    font-weight: 600;
  }

  .svt-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(345px, 1fr));
    gap: 18px;
  }
  .svt-grid.compact {
    grid-template-columns: repeat(auto-fill, minmax(290px, 1fr));
    gap: 14px;
  }
  .svt-card {
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding: 16px 18px;
    background: linear-gradient(160deg, rgba(14, 29, 58, 0.88), rgba(8, 18, 38, 0.94));
    border: 1px solid rgba(92, 225, 255, 0.2);
    border-radius: 8px;
    box-shadow: 0 4px 16px rgba(2, 8, 22, 0.42);
    transition: border-color 0.2s, transform 0.18s, box-shadow 0.2s;
  }
  .svt-card:hover {
    border-color: var(--gold-mid);
    transform: translateY(-2px);
    box-shadow: 0 10px 24px rgba(8, 26, 62, 0.6);
  }
  .svt-card.ssr { border-left: 4px solid var(--gold-bright); }
  .svt-card.sr { border-left: 4px solid #d4af37; }
  .svt-card.r { border-left: 4px solid #94a3b8; }
  .svt-card-head {
    display: flex;
    gap: 14px;
    align-items: center;
  }
  .svt-card-body { min-width: 0; flex: 1; }
  .svt-card-top {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 8px;
    margin-bottom: 4px;
  }
  .svt-name {
    font-family: var(--font-serif);
    font-size: 15.5px;
    font-weight: 700;
    color: var(--text-main);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .svt-lv { font-family: var(--font-mono); font-size: 14px; font-weight: 700; color: var(--gold-bright); flex-shrink: 0; }
  .svt-meta-line {
    font-size: 12px;
    color: var(--text-sub);
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: 6px;
    font-family: var(--font-mono);
  }
  .svt-stats-row {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 8px;
  }
  .svt-stat-cell {
    background: rgba(5, 13, 28, 0.72);
    border: 1px solid rgba(92, 225, 255, 0.14);
    border-radius: 5px;
    padding: 6px 8px;
    text-align: center;
  }
  .svt-stat-cell .k {
    font-size: 10.5px;
    color: var(--text-sub);
    margin-bottom: 2px;
  }
  .svt-stat-cell .v {
    font-family: var(--font-mono);
    font-size: 12.5px;
    font-weight: 700;
    color: var(--text-main);
  }
  .svt-stat-cell.gold { border-color: rgba(212, 175, 55, 0.45); background: rgba(212, 175, 55, 0.12); }
  .svt-stat-cell.gold .v { color: var(--gold-bright); }
  .svt-stat-cell.green { border-color: rgba(52, 211, 153, 0.42); background: rgba(52, 211, 153, 0.1); }
  .svt-stat-cell.green .v { color: #6ee7b7; }
  .svt-stat-cell.pink { border-color: rgba(244, 114, 182, 0.42); background: rgba(244, 114, 182, 0.1); }
  .svt-stat-cell.pink .v { color: #f9a8d4; }
  .svt-extra-row {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    padding-top: 10px;
    border-top: 1px dashed rgba(92, 225, 255, 0.16);
  }
  .svt-extra-row .mbadge {
    font-size: 11px;
    padding: 3px 8px;
    border-radius: 4px;
  }
  .svt-grid.compact .svt-card { padding: 12px 14px; gap: 9px; }
  .svt-grid.compact .svt-avatar { width: 60px; height: 60px; }
  .svt-grid.compact .svt-name { font-size: 14px; }

  /* Class Score Constellation Cards */
  .cs-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
    gap: 12px;
  }
  .cs-card {
    background: rgba(8, 18, 38, 0.82);
    border: 1px solid rgba(92, 225, 255, 0.22);
    border-radius: 4px;
    padding: 14px;
  }
  .cs-card.complete { border-color: rgba(52, 211, 153, 0.45); }
  .cs-card.unstarted { border-color: rgba(239, 68, 68, 0.45); }
  .cs-head {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-bottom: 8px;
  }
  .cs-name { font-family: var(--font-serif); font-size: 15px; font-weight: 700; color: var(--gold-bright); }
  .cs-pct { font-family: var(--font-mono); font-size: 13px; font-weight: 700; }
  .progress-bar {
    height: 8px;
    background: rgba(5, 11, 24, 0.9);
    border-radius: 99px;
    overflow: hidden;
    border: 1px solid rgba(92, 225, 255, 0.2);
    margin-bottom: 8px;
  }
  .progress-fill {
    height: 100%;
    background: linear-gradient(90deg, var(--cyan-mid), var(--gold-bright));
  }
  .progress-fill.done { background: linear-gradient(90deg, #10b981, #6ee7b7); }
  .cs-stats {
    display: flex;
    justify-content: space-between;
    font-size: 11.5px;
    color: var(--text-sub);
    font-family: var(--font-mono);
  }

  /* Materials Grid & Planner */
  .mat-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(235px, 1fr));
    gap: 15px;
  }
  .mat-card {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 14px 16px;
    background: linear-gradient(155deg, rgba(13, 27, 54, 0.86), rgba(8, 17, 36, 0.94));
    border: 1px solid rgba(92, 225, 255, 0.2);
    border-radius: 8px;
    transition: border-color 0.2s, transform 0.16s;
  }
  .mat-card:hover { border-color: var(--cyan-bright); transform: translateY(-2px); }
  .mat-card.low { border-color: rgba(239, 68, 68, 0.65); background: linear-gradient(155deg, rgba(64, 16, 28, 0.56), rgba(28, 10, 18, 0.84)); }
  .mat-card.mid { border-color: rgba(245, 158, 11, 0.55); background: linear-gradient(155deg, rgba(54, 36, 12, 0.44), rgba(24, 18, 10, 0.8)); }
  .mat-card.planned { box-shadow: 0 0 0 1px rgba(212, 175, 55, 0.55) inset; }
  .mat-card-top {
    display: flex;
    align-items: center;
    gap: 12px;
  }
  .mat-icon { width: 48px; height: 48px; object-fit: contain; flex-shrink: 0; }
  .mat-info { min-width: 0; flex: 1; }
  .mat-name { font-size: 13.5px; font-weight: 600; color: var(--text-main); line-height: 1.35; }
  .mat-num-row { display: flex; align-items: baseline; justify-content: space-between; gap: 6px; margin-top: 3px; }
  .mat-num { font-family: var(--font-mono); font-size: 18px; font-weight: 700; color: var(--gold-bright); }
  .mat-card.low .mat-num { color: #fca5a5; }
  .mat-badge {
    font-size: 10.5px;
    font-family: var(--font-mono);
    padding: 2px 6px;
    border-radius: 3px;
    background: rgba(52, 211, 153, 0.16);
    color: #6ee7b7;
  }
  .mat-card.low .mat-badge { background: rgba(239, 68, 68, 0.24); color: #fca5a5; }
  .mat-card.mid .mat-badge { background: rgba(245, 158, 11, 0.22); color: #fcd34d; }
  .mat-bar-track {
    height: 6px;
    background: rgba(4, 10, 22, 0.85);
    border-radius: 99px;
    overflow: hidden;
    border: 1px solid rgba(92, 225, 255, 0.14);
  }
  .mat-bar-fill {
    height: 100%;
    border-radius: 99px;
    background: linear-gradient(90deg, #10b981, #6ee7b7);
  }
  .mat-card.low .mat-bar-fill { background: linear-gradient(90deg, #dc2626, #f87171); }
  .mat-card.mid .mat-bar-fill { background: linear-gradient(90deg, #d97706, #fbbf24); }
  .mat-actions {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    padding-top: 6px;
    border-top: 1px dashed rgba(92, 225, 255, 0.14);
    font-size: 11.5px;
    color: var(--text-sub);
  }
  .mat-mini-btn {
    background: rgba(92, 225, 255, 0.12);
    border: 1px solid rgba(92, 225, 255, 0.3);
    color: var(--cyan-bright);
    padding: 3px 9px;
    border-radius: 4px;
    font-size: 11.5px;
    cursor: pointer;
    transition: all 0.15s;
  }
  .mat-mini-btn:hover { background: rgba(92, 225, 255, 0.25); color: #fff; }
  .mat-mini-btn.gold { background: rgba(212, 175, 55, 0.18); border-color: rgba(212, 175, 55, 0.45); color: var(--gold-bright); }
  .mat-mini-btn.danger { background: rgba(239, 68, 68, 0.15); border-color: rgba(239, 68, 68, 0.4); color: #fca5a5; }
  .mat-plan-list {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(330px, 1fr));
    gap: 14px;
    margin-top: 14px;
  }
  .mat-plan-item {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 14px 16px;
    background: rgba(8, 18, 38, 0.86);
    border: 1px solid rgba(212, 175, 55, 0.35);
    border-radius: 8px;
  }
  .mat-plan-item.done { border-color: rgba(52, 211, 153, 0.5); }
  .mat-plan-controls {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
    align-items: center;
    margin-top: 12px;
  }
  .lotto-sim-bar {
    display: flex;
    flex-wrap: wrap;
    gap: 12px;
    align-items: center;
    margin-top: 14px;
    padding: 12px 14px;
    background: rgba(6, 15, 32, 0.72);
    border: 1px solid rgba(92, 225, 255, 0.2);
    border-radius: 6px;
    font-size: 13px;
  }

  /* Planner Forms & Tables */
  .planner-box {
    display: grid;
    grid-template-columns: 360px 1fr;
    gap: 20px;
  }
  @media (max-width: 960px) { .planner-box { grid-template-columns: 1fr; } }
  .form-group { margin-bottom: 12px; }
  .form-group label {
    display: flex;
    justify-content: space-between;
    font-size: 12px;
    color: var(--text-sub);
    margin-bottom: 5px;
  }
  .form-group label b { color: var(--gold-bright); font-family: var(--font-mono); }
  .form-group input[type="range"] { width: 100%; accent-color: var(--gold-mid); }
  .form-group input[type="number"], .form-group input[type="text"], .form-group select { width: 100%; }

  .chaldea-table {
    width: 100%;
    border-collapse: collapse;
    font-size: 12.5px;
  }
  .chaldea-table th {
    text-align: left;
    padding: 9px 10px;
    background: rgba(14, 30, 62, 0.85);
    color: var(--cyan-bright);
    font-family: var(--font-mono);
    font-size: 11px;
    border-bottom: 1px solid var(--border-gold);
  }
  .chaldea-table td {
    padding: 8px 10px;
    border-bottom: 1px solid rgba(92, 225, 255, 0.12);
    vertical-align: middle;
  }
  .chaldea-table tr:hover td { background: rgba(92, 225, 255, 0.06); }

  .kpi-row {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
    gap: 10px;
    margin-bottom: 14px;
  }
  .kpi-box {
    background: rgba(6, 15, 32, 0.82);
    border: 1px solid rgba(212, 175, 55, 0.3);
    border-radius: 3px;
    padding: 11px 13px;
  }
  .kpi-box .k { font-size: 11px; color: var(--text-sub); }
  .kpi-box .v { font-family: var(--font-mono); font-size: 20px; font-weight: 700; color: var(--gold-bright); margin-top: 2px; }
  .kpi-box .s { font-size: 11px; color: var(--text-muted); margin-top: 2px; }

  /* Dropzone Modal Overlay */
  .drop-overlay {
    position: fixed;
    inset: 0;
    background: rgba(4, 10, 24, 0.88);
    backdrop-filter: blur(8px);
    z-index: 999;
    display: none;
    align-items: center;
    justify-content: center;
  }
  .drop-overlay.show { display: flex; }
  .drop-box {
    border: 2px dashed var(--gold-bright);
    background: rgba(12, 26, 54, 0.92);
    padding: 46px 64px;
    text-align: center;
    border-radius: 6px;
    box-shadow: 0 0 50px rgba(92, 225, 255, 0.25);
  }
  .drop-box h3 { font-family: var(--font-serif); font-size: 22px; color: var(--gold-bright); margin-bottom: 8px; }
  .drop-box p { font-size: 13px; color: var(--text-sub); }

  .footer-note {
    text-align: center;
    margin-top: 32px;
    font-size: 11.5px;
    color: var(--text-muted);
    font-family: var(--font-mono);
  }
  .btn-del {
    background: rgba(239, 68, 68, 0.16);
    border: 1px solid rgba(239, 68, 68, 0.4);
    color: #fca5a5;
    padding: 2px 7px;
    border-radius: 2px;
    cursor: pointer;
    font-size: 11px;
  }
  .btn-del:hover { background: rgba(239, 68, 68, 0.35); }
  .prob-grid {
    display: grid;
    grid-template-columns: repeat(6, minmax(0, 1fr));
    gap: 10px;
    margin-top: 12px;
  }
  @media (max-width: 900px) { .prob-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); } }
  .prob-col {
    background: rgba(6, 15, 32, 0.85);
    border: 1px solid rgba(92, 225, 255, 0.22);
    border-radius: 4px;
    padding: 10px 8px;
    text-align: center;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
  }
  .prob-col.hi { border-color: var(--gold-mid); background: rgba(24, 34, 62, 0.72); }
  .prob-bar-wrap {
    width: 28px;
    height: 86px;
    background: rgba(5, 11, 24, 0.92);
    border: 1px solid rgba(92, 225, 255, 0.18);
    border-radius: 2px;
    display: flex;
    align-items: flex-end;
    overflow: hidden;
  }
  .prob-bar-fill {
    width: 100%;
    background: linear-gradient(180deg, var(--gold-bright), var(--cyan-mid));
    transition: height 0.4s ease;
  }
  .prob-pct { font-family: var(--font-mono); font-size: 14px; font-weight: 700; color: var(--gold-bright); }
  .prob-lbl { font-size: 11.5px; color: var(--text-sub); font-weight: 600; }
  .prob-sub { font-family: var(--font-mono); font-size: 10px; color: var(--text-muted); }
  .toggle-row { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; margin-bottom: 12px; }
  .toggle-pill {
    display: inline-flex; align-items: center; gap: 6px;
    padding: 5px 10px; border-radius: 3px; font-size: 12px;
    background: rgba(8, 18, 38, 0.85); border: 1px solid var(--border-cyan);
    color: var(--text-sub); cursor: pointer; user-select: none;
  }
  .toggle-pill input { accent-color: var(--gold-mid); }
  .inline-num {
    width: 72px; padding: 3px 6px; font-family: var(--font-mono); font-size: 12px;
    background: rgba(6, 15, 32, 0.9); border: 1px solid rgba(92, 225, 255, 0.3);
    color: var(--text-main); border-radius: 2px;
  }
  .preset-row { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 10px; }
  .preset-btn {
    font-size: 11px; padding: 4px 8px; border-radius: 2px; cursor: pointer;
    background: rgba(34, 184, 230, 0.12); border: 1px solid rgba(92, 225, 255, 0.3);
    color: var(--cyan-bright);
  }
  .preset-btn:hover { background: rgba(34, 184, 230, 0.28); }
  .checklist-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(235px, 1fr)); gap: 10px; }
  .chk-card {
    display: flex; align-items: center; gap: 10px; padding: 9px 11px;
    background: rgba(8, 18, 38, 0.8); border: 1px solid rgba(92, 225, 255, 0.2);
    border-radius: 4px;
  }
  .chk-card img { width: 42px; height: 42px; border-radius: 3px; border: 1px solid var(--gold-mid); flex-shrink: 0; }

  /* Command Cards (Q/A/B), Fou Paws & Command Codes */
  .enh-svt-list { display: flex; flex-direction: column; gap: 12px; }
  .enh-row {
    background: rgba(8, 18, 38, 0.84);
    border: 1px solid rgba(92, 225, 255, 0.22);
    border-radius: 4px;
    padding: 13px 15px;
    display: grid;
    grid-template-columns: 230px 1fr;
    gap: 16px;
    align-items: center;
  }
  @media (max-width: 960px) { .enh-row { grid-template-columns: 1fr; } }
  .enh-svt-head { display: flex; align-items: center; gap: 11px; min-width: 0; }
  .cc-5grid {
    display: grid;
    grid-template-columns: repeat(5, minmax(0, 1fr));
    gap: 8px;
  }
  @media (max-width: 720px) { .cc-5grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
  .cmd-slot {
    border-radius: 4px;
    padding: 8px 8px 9px;
    border: 1px solid rgba(255, 255, 255, 0.14);
    background: rgba(6, 14, 30, 0.88);
    display: flex;
    flex-direction: column;
    gap: 6px;
    position: relative;
    overflow: hidden;
  }
  .cmd-slot.quick { border-top: 3px solid #34d399; background: linear-gradient(180deg, rgba(16, 185, 129, 0.14), rgba(6, 14, 30, 0.92)); }
  .cmd-slot.arts { border-top: 3px solid #38bdf8; background: linear-gradient(180deg, rgba(14, 165, 233, 0.16), rgba(6, 14, 30, 0.92)); }
  .cmd-slot.buster { border-top: 3px solid #f87171; background: linear-gradient(180deg, rgba(239, 68, 68, 0.16), rgba(6, 14, 30, 0.92)); }
  .cmd-top {
    display: flex;
    justify-content: space-between;
    align-items: center;
    font-family: var(--font-mono);
    font-size: 10.5px;
    font-weight: 700;
  }
  .cmd-slot.quick .cmd-type { color: #6ee7b7; }
  .cmd-slot.arts .cmd-type { color: #7dd3fc; }
  .cmd-slot.buster .cmd-type { color: #fca5a5; }
  .paw-badge {
    padding: 1px 5px;
    border-radius: 2px;
    font-size: 10px;
    background: rgba(148, 163, 184, 0.14);
    color: var(--text-muted);
  }
  .paw-badge.mid { background: rgba(56, 189, 248, 0.2); color: var(--cyan-bright); }
  .paw-badge.max { background: rgba(212, 175, 55, 0.26); color: var(--gold-bright); border: 1px solid rgba(212, 175, 55, 0.5); }
  .cc-box {
    display: flex;
    align-items: center;
    gap: 6px;
    min-height: 34px;
  }
  .cc-box img {
    width: 32px;
    height: 32px;
    border-radius: 3px;
    border: 1px solid var(--gold-mid);
    object-fit: cover;
    flex-shrink: 0;
  }
  .cc-name {
    font-size: 11px;
    line-height: 1.3;
    color: var(--text-main);
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }
  .cc-empty { font-size: 11px; color: var(--text-muted); font-style: italic; }

  /* Append 5-slot Matrix */
  .append-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(310px, 1fr));
    gap: 11px;
  }
  .append-card {
    background: rgba(8, 18, 38, 0.84);
    border: 1px solid rgba(92, 225, 255, 0.2);
    border-radius: 4px;
    padding: 11px 12px;
    display: flex;
    flex-direction: column;
    gap: 9px;
  }
  .append-slots {
    display: grid;
    grid-template-columns: repeat(5, minmax(0, 1fr));
    gap: 5px;
  }
  .ap-slot {
    text-align: center;
    padding: 5px 3px;
    border-radius: 3px;
    background: rgba(5, 11, 24, 0.72);
    border: 1px solid rgba(100, 125, 168, 0.2);
    font-family: var(--font-mono);
  }
  .ap-slot.on {
    background: rgba(34, 184, 230, 0.16);
    border-color: rgba(92, 225, 255, 0.45);
  }
  .ap-slot.max {
    background: rgba(212, 175, 55, 0.2);
    border-color: var(--gold-mid);
  }
  .ap-slot .ap-k { font-size: 9.5px; color: var(--text-sub); }
  .ap-slot .ap-v { font-size: 11.5px; font-weight: 700; color: var(--text-muted); margin-top: 1px; }
  .ap-slot.on .ap-v { color: var(--cyan-bright); }
  .ap-slot.max .ap-v { color: var(--gold-bright); }
</style>
</head>
<body>

<div class="chaldea-bg">
  <div class="chaldea-grid"></div>
  <!-- CHALDEAS Astrolabe SVG -->
  <svg class="astrolabe" viewBox="0 0 400 400" fill="none">
    <circle cx="200" cy="200" r="190" stroke="#5ce1ff" stroke-width="1" stroke-dasharray="6 4"/>
    <circle cx="200" cy="200" r="165" stroke="#d4af37" stroke-width="1.2"/>
    <circle cx="200" cy="200" r="135" stroke="#5ce1ff" stroke-width="0.8" stroke-dasharray="2 6"/>
    <circle cx="200" cy="200" r="95" stroke="#d4af37" stroke-width="1"/>
    <polygon points="200,15 360,292 40,292" stroke="#5ce1ff" stroke-width="0.9" opacity="0.7"/>
    <polygon points="200,385 40,108 360,108" stroke="#d4af37" stroke-width="0.9" opacity="0.7"/>
    <line x1="200" y1="5" x2="200" y2="395" stroke="#5ce1ff" stroke-width="0.6"/>
    <line x1="5" y1="200" x2="395" y2="200" stroke="#5ce1ff" stroke-width="0.6"/>
  </svg>
  <svg class="astrolabe-2" viewBox="0 0 400 400" fill="none">
    <circle cx="200" cy="200" r="180" stroke="#d4af37" stroke-width="1" stroke-dasharray="10 6"/>
    <circle cx="200" cy="200" r="120" stroke="#5ce1ff" stroke-width="1"/>
    <rect x="80" y="80" width="240" height="240" transform="rotate(45 200 200)" stroke="#d4af37" stroke-width="0.8"/>
  </svg>
</div>

<div class="drop-overlay" id="dropOverlay">
  <div class="drop-box">
    <h3>松开鼠标以载入新的迦勒底登录报文</h3>
    <p>支持直接拖入任意 FGO toplogin_*.json 文件，所有图表与规划器将实时刷新</p>
  </div>
</div>

<div class="app-shell">
  <!-- HERO HEADER -->
  <header class="hero-header">
    <div class="hero-top">
      <div class="brand-block">
        <svg class="chaldea-emblem" viewBox="0 0 64 64" fill="none">
          <circle cx="32" cy="32" r="29" stroke="#d4af37" stroke-width="1.5"/>
          <circle cx="32" cy="32" r="23" stroke="#5ce1ff" stroke-width="1" stroke-dasharray="3 3"/>
          <circle cx="32" cy="32" r="11" fill="rgba(92,225,255,0.18)" stroke="#5ce1ff" stroke-width="1.5"/>
          <path d="M32 3 L36 16 L32 13 L28 16 Z M32 61 L36 48 L32 51 L28 48 Z M3 32 L16 28 L13 32 L16 36 Z M61 32 L48 28 L51 32 L48 36 Z" fill="#f5da8c"/>
          <ellipse cx="32" cy="32" rx="22" ry="9" transform="rotate(-28 32 32)" stroke="#f5da8c" stroke-width="1" opacity="0.75"/>
        </svg>
        <div>
          <div class="brand-eyebrow">CHALDEA SECURITY ORGANIZATION // SPIRIT ORIGIN ANALYZER</div>
          <div class="master-title">
            <span class="master-name" id="mName">—</span>
            <span class="master-lv-pill" id="mLv">Lv.—</span>
            <span class="pill-tag pill-cyan" id="mServer">Bilibili CN</span>
          </div>
          <div class="master-meta" id="mMeta"></div>
        </div>
      </div>

      <div class="hero-actions">
        <input type="file" id="jsonFileInput" accept=".json" style="display:none" />
        <button class="btn-chaldea btn-cyan" onclick="document.getElementById('jsonFileInput').click()">
          <span>📂 导入新 toplogin JSON</span>
        </button>
        <button class="btn-chaldea" onclick="switchTab('planners')">
          <span>🧭 立即进入战术规划</span>
        </button>
      </div>
    </div>

    <!-- Resource Telemetry -->
    <div class="telemetry-grid" id="telemetryGrid"></div>
  </header>

  <!-- NAVIGATION TABS -->
  <nav class="nav-tabs" id="navTabs" role="tablist">
    <button class="nav-tab active" data-tab="overview" role="tab">
      <span class="tab-zh">✦ 总览与诊断</span>
      <span class="tab-en">OVERVIEW</span>
    </button>
    <button class="nav-tab" data-tab="servants" role="tab">
      <span class="tab-zh">⚔ 从者灵基库 <span class="tab-badge" id="tbServants">—</span></span>
      <span class="tab-en">SERVANTS</span>
    </button>
    <button class="nav-tab" data-tab="enhancement" role="tab">
      <span class="tab-zh">✧ 追加与指令卡 <span class="tab-badge" id="tbEnh">—</span></span>
      <span class="tab-en">ENHANCEMENT</span>
    </button>
    <button class="nav-tab" data-tab="classboard" role="tab">
      <span class="tab-zh">✶ 职阶星图 <span class="tab-badge" id="tbBoards">—</span></span>
      <span class="tab-en">CLASS SCORE</span>
    </button>
    <button class="nav-tab" data-tab="materials" role="tab">
      <span class="tab-zh">◈ 素材与体力</span>
      <span class="tab-en">VAULT</span>
    </button>
    <button class="nav-tab" data-tab="planners" role="tab">
      <span class="tab-zh">🧭 战术规划</span>
      <span class="tab-en">PLANNERS</span>
    </button>
  </nav>

  <!-- TAB 1: OVERVIEW -->
  <section class="tab-panel active" id="tab-overview">
    <div class="panel gold-frame">
      <div class="panel-head">
        <div class="panel-title">
          <h2>迦勒底智能诊断与优先行动建议</h2>
          <span class="en">TACTICAL DIAGNOSIS</span>
        </div>
        <span class="pill-tag pill-gold" id="diagCount">分析完成</span>
      </div>
      <div class="insights-grid" id="insightsGrid"></div>
    </div>

    <div class="panel gold-frame">
      <div class="panel-head">
        <div class="panel-title">
          <h2>冠位戴冠殿堂</h2>
          <span class="en">GRAND SERVANTS (9/9)</span>
        </div>
        <span class="pill-tag pill-green" id="grandStatusTag">冠位星图全满</span>
      </div>
      <div class="grand-grid" id="grandGrid"></div>
    </div>

    <div class="grid-2">
      <div class="panel">
        <div class="panel-head">
          <div class="panel-title">
            <h2>职阶灵基分布</h2>
            <span class="en">CLASS DISTRIBUTION</span>
          </div>
          <span class="pill-tag pill-cyan" id="dexProgressTag">—</span>
        </div>
        <div class="bar-chart" id="classChart"></div>
      </div>

      <div class="panel">
        <div class="panel-head">
          <div class="panel-title">
            <h2>羁绊阶梯与练度概览</h2>
            <span class="en">BOND &amp; MASTERY</span>
          </div>
          <span class="pill-tag pill-gold" id="bond10Tag">—</span>
        </div>
        <div class="kpi-row" id="masteryKpis"></div>
        <div class="bar-chart" id="bondChart"></div>
      </div>
    </div>
  </section>

  <!-- TAB 2: SERVANTS -->
  <section class="tab-panel" id="tab-servants">
    <div class="panel">
      <div class="panel-head">
        <div class="panel-title">
          <h2>从者灵基检索与筛选</h2>
          <span class="en">SPIRIT ORIGIN MATRIX</span>
        </div>
        <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap">
          <div class="chip-group" id="svtDensityGroup">
            <button class="chip active" data-density="spacious">舒展大卡</button>
            <button class="chip" data-density="compact">紧凑视图</button>
          </div>
          <span class="pill-tag pill-cyan" id="svtCountTag">0 位</span>
        </div>
      </div>

      <div class="filter-bar">
        <input type="text" class="input-chaldea" id="svtSearch" placeholder="搜索从者中文名 / ID..." style="min-width:210px;flex:1" />
        <select class="select-chaldea" id="svtRarity">
          <option value="all">全部星级</option>
          <option value="5">★★★★★ (SSR)</option>
          <option value="4">★★★★ (SR)</option>
          <option value="3">★★★ (R)</option>
          <option value="2">★★ (UC)</option>
          <option value="1">★ (C)</option>
          <option value="0">★0 (特殊)</option>
        </select>
        <select class="select-chaldea" id="svtClass">
          <option value="all">全部职阶</option>
        </select>
        <select class="select-chaldea" id="svtSort">
          <option value="lv">按等级降序</option>
          <option value="bond">按羁绊降序</option>
          <option value="rarity">按星级降序</option>
          <option value="np">按宝具等级降序</option>
          <option value="coins">按持有硬币降序</option>
          <option value="atk">按 ATK 降序</option>
        </select>
      </div>

      <div class="chip-group" id="svtQuickChips" style="margin-bottom:14px">
        <button class="chip active" data-q="all">全部</button>
        <button class="chip" data-q="grand">冠位从者</button>
        <button class="chip" data-q="grailed">已喂圣杯</button>
        <button class="chip" data-q="s310">已 310</button>
        <button class="chip" data-q="ssrNot310">未 310 五星</button>
        <button class="chip" data-q="fou2000">2000 芙芙</button>
        <button class="chip" data-q="bond10">羁绊 10+</button>
        <button class="chip" data-q="bondFarm">羁绊 6~9 (待冲10)</button>
        <button class="chip" data-q="coin300">硬币 ≥ 300 (可冲120)</button>
        <button class="chip" data-q="hasAppend">已开追加技能</button>
        <button class="chip" data-q="hasPaw">指令卡强化</button>
        <button class="chip" data-q="hasCode">已刻印纹章</button>
      </div>

      <div class="svt-grid" id="svtGrid"></div>
    </div>
  </section>

  <!-- TAB 2.5: APPEND SKILLS, FOU PAWS & COMMAND CODES -->
  <section class="tab-panel" id="tab-enhancement">
    <div class="panel gold-frame">
      <div class="panel-head">
        <div class="panel-title">
          <h2>深度强化总览：追加技能 · 兽之足迹 · 指令纹章</h2>
          <span class="en">APPEND / FOU PAW / COMMAND CODE</span>
        </div>
        <span class="pill-tag pill-gold" id="enhSummaryTag">—</span>
      </div>
      <div class="kpi-row" id="enhKpis"></div>
    </div>

    <div class="panel">
      <div class="panel-head">
        <div class="panel-title">
          <h2>指令卡强化 (兽之足迹) 与 刻印指令纹章</h2>
          <span class="en">COMMAND CARDS &amp; ENGRAVED CODES</span>
        </div>
        <div class="chip-group" id="cmdCardFilter">
          <button class="chip active" data-cf="all">全部已强化/刻印</button>
          <button class="chip" data-cf="paw">仅指令卡强化</button>
          <button class="chip" data-cf="code">仅已刻印纹章</button>
        </div>
      </div>
      <div class="enh-svt-list" id="cmdCardList"></div>
    </div>

    <div class="panel">
      <div class="panel-head">
        <div class="panel-title">
          <h2>追加技能 (Append Skills) 全览矩阵</h2>
          <span class="en">APPEND PASSIVE MATRIX</span>
        </div>
        <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
          <input type="text" class="input-chaldea" id="appendSearch" placeholder="搜索已开追加技能从者..." style="width:190px;padding:5px 10px" oninput="renderEnhancement()" />
          <select class="select-chaldea" id="appendSlotFilter" style="padding:5px 10px" onchange="renderEnhancement()">
            <option value="all">全部槽位</option>
            <option value="0">含 追1 (追击技巧)</option>
            <option value="1">含 追2 (魔力装填)</option>
            <option value="2">含 追3 (职阶适性)</option>
            <option value="3">含 追4 (特击技巧)</option>
            <option value="4">含 追5 (技能再装填)</option>
          </select>
        </div>
      </div>
      <div class="append-grid" id="appendGrid"></div>
    </div>
  </section>

  <!-- TAB 3: CLASS SCORE -->
  <section class="tab-panel" id="tab-classboard">
    <div class="panel gold-frame">
      <div class="panel-head">
        <div class="panel-title">
          <h2>星图核心资源储备</h2>
          <span class="en">STAR SCORE RESOURCES</span>
        </div>
      </div>
      <div class="kpi-row" id="csResourceKpis"></div>
    </div>

    <div class="panel">
      <div class="panel-head">
        <div class="panel-title">
          <h2>九大基础职阶星图进度</h2>
          <span class="en">CLASS SCORE PROGRESS</span>
        </div>
        <span class="pill-tag pill-cyan" id="csTotalTag">—</span>
      </div>
      <div class="cs-grid" id="baseCsGrid"></div>
    </div>

    <div class="panel">
      <div class="panel-head">
        <div class="panel-title">
          <h2>九大冠位星图进度</h2>
          <span class="en">GRAND SCORE PROGRESS</span>
        </div>
        <span class="pill-tag pill-green" id="gsTotalTag">—</span>
      </div>
      <div class="cs-grid" id="grandCsGrid"></div>
    </div>
  </section>

  <!-- TAB 4: MATERIALS -->
  <section class="tab-panel" id="tab-materials">
    <div class="panel gold-frame">
      <div class="panel-head">
        <div class="panel-title">
          <h2>体力果实储备与无限池战力估算</h2>
          <span class="en">AP &amp; LOTTERY CAPACITY</span>
        </div>
      </div>
      <div class="kpi-row" id="apKpis"></div>
      <div class="lotto-sim-bar">
        <span style="color:var(--gold-bright);font-weight:600">🎯 无限池刷池试算</span>
        <label style="display:flex;align-items:center;gap:6px;color:var(--text-sub)">
          目标池数
          <input type="number" class="input-chaldea" id="lottoTargetBoxes" value="100" min="1" max="2000" style="width:88px;padding:5px 8px" oninput="renderMaterials()" />
        </label>
        <label style="display:flex;align-items:center;gap:6px;color:var(--text-sub)">
          单池耗 AP
          <input type="number" class="input-chaldea" id="lottoApPerBox" value="128" min="60" max="300" style="width:76px;padding:5px 8px" oninput="renderMaterials()" />
        </label>
        <span id="lottoSimResult" style="font-family:var(--font-mono);color:var(--text-main)"></span>
      </div>
    </div>

    <div class="panel gold-frame">
      <div class="panel-head">
        <div class="panel-title">
          <h2>自定义素材缺口规划台</h2>
          <span class="en">MATERIAL TARGET PLANNER</span>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button class="mat-mini-btn gold" type="button" onclick="importLowMatsToPlan()">一键导入告急素材（补至安全线）</button>
          <button class="mat-mini-btn danger" type="button" onclick="clearMatPlan()">清空规划</button>
        </div>
      </div>
      <div class="kpi-row" id="matPlanKpis"></div>
      <div class="mat-plan-controls">
        <select class="select-chaldea" id="matPlanSelect" style="min-width:220px;flex:1"></select>
        <input type="number" class="input-chaldea" id="matPlanQty" value="72" min="1" max="9999" style="width:100px" placeholder="需求数" />
        <div class="chip-group" id="matPlanPresets">
          <button class="chip" type="button" onclick="setMatPlanPreset(18, this)">18</button>
          <button class="chip" type="button" onclick="setMatPlanPreset(36, this)">36</button>
          <button class="chip active" type="button" onclick="setMatPlanPreset(72, this)">72</button>
          <button class="chip" type="button" onclick="setMatPlanPreset(144, this)">144</button>
          <button class="chip" type="button" onclick="setMatPlanPreset(216, this)">216</button>
        </div>
        <button class="btn-chaldea" type="button" onclick="addSelectedMatToPlan()" style="padding:7px 14px">+ 加入规划</button>
      </div>
      <div class="mat-plan-list" id="matPlanList"></div>
    </div>

    <div class="panel">
      <div class="panel-head">
        <div class="panel-title">
          <h2>稀有养成道具库存</h2>
          <span class="en">RARE ASSETS</span>
        </div>
      </div>
      <div class="mat-grid" id="rareMatGrid"></div>
    </div>

    <div class="panel">
      <div class="panel-head">
        <div class="panel-title">
          <h2>常规素材库存雷达 (铜/银/金)</h2>
          <span class="en">MATERIAL SHORTAGE RADAR</span>
        </div>
        <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
          <label style="display:flex;align-items:center;gap:5px;font-size:12px;color:var(--text-sub)">
            安全线
            <input type="number" class="input-chaldea" id="matSafeLine" value="200" min="20" max="2000" step="20" style="width:78px;padding:5px 8px" />
          </label>
          <input type="text" class="input-chaldea" id="matSearch" placeholder="搜索素材名..." style="width:170px;padding:5px 10px" />
          <select class="select-chaldea" id="matSort" style="padding:5px 10px">
            <option value="asc">按库存从低到高 (缺口优先)</option>
            <option value="desc">按库存从高到低</option>
          </select>
        </div>
      </div>
      <div class="chip-group" id="matFilterChips" style="margin-bottom:14px">
        <button class="chip active" data-mf="all">全部素材</button>
        <button class="chip" data-mf="low">🔴 告急 (&lt;50%安全线)</button>
        <button class="chip" data-mf="mid">🟠 偏低 (&lt;安全线)</button>
        <button class="chip" data-mf="ok">🟢 充裕 (≥安全线)</button>
        <button class="chip" data-mf="planned">⭐ 已加入规划</button>
      </div>
      <div class="mat-grid" id="normalMatGrid"></div>
    </div>
  </section>

  <!-- TAB 5: PLANNERS -->
  <section class="tab-panel" id="tab-planners">
    <!-- Planner 0: Current Stockpile Gacha Probability Analyzer -->
    <div class="panel gold-frame">
      <div class="panel-head">
        <div class="panel-title">
          <h2>当前抽卡概率精确分析仪</h2>
          <span class="en">EXACT 330-PITY GACHA PROBABILITY</span>
        </div>
        <span class="pill-tag pill-gold" id="probModeTag">精确马尔可夫 DP · 单UP 0.8%</span>
      </div>
      <div class="toggle-row">
        <label class="toggle-pill"><input type="checkbox" id="use11Bonus" checked onchange="syncCurrentPulls();renderProbAnalyzer()" /> 启用 FGO 11连赠送折算 (每30石/10符送1抽)</label>
        <label class="toggle-pill"><input type="checkbox" id="repeatPity" checked onchange="renderProbAnalyzer()" /> 9周年规则：每330抽可重复触发保底</label>
        <button class="preset-btn" onclick="resetSimPullsToStock()">↺ 重置为当前真实库存</button>
      </div>
      <div class="form-group" style="margin-bottom:14px">
        <label>模拟投入抽数 (默认读取当前圣晶石+呼符) <b id="simPullsLabel">—</b></label>
        <input type="range" id="simPullsRange" min="11" max="1500" step="1" value="645" oninput="renderProbAnalyzer()" />
      </div>
      <div class="kpi-row" id="probSummaryKpis"></div>
      <div class="prob-grid" id="probBarsGrid"></div>
    </div>

    <!-- Planner 2: Multi-Servant Grail & Lv.120 Queue -->
    <div class="panel">
      <div class="panel-head">
        <div class="panel-title">
          <h2>圣杯 / Lv.120 多从者养成队列规划</h2>
          <span class="en">GRAIL &amp; LV.120 QUEUE PLANNER</span>
        </div>
        <span class="pill-tag pill-cyan" id="grailStockTag">—</span>
      </div>
      <div class="planner-box">
        <div>
          <div class="form-group">
            <label>选择从者 (含真实持有硬币与当前等级)</label>
            <select class="select-chaldea" id="grailSvtSelect" onchange="renderGrailPlanner()"></select>
          </div>
          <div class="form-group">
            <label>目标等级</label>
            <select class="select-chaldea" id="grailTargetLv" onchange="renderGrailPlanner()">
              <option value="100">Lv. 100 (常规爱用)</option>
              <option value="110">Lv. 110 (半满爱)</option>
              <option value="120" selected>Lv. 120 (完全体真爱)</option>
            </select>
          </div>
          <div class="form-group">
            <label>计划额外开启被动技能数 (120硬币/个) <b id="gAppendVal">1 个</b></label>
            <input type="range" id="gAppendCount" min="0" max="5" step="1" value="1" oninput="renderGrailPlanner()" />
          </div>
          <button class="btn-chaldea btn-cyan" style="width:100%;justify-content:center" onclick="addGrailQueue()">+ 加入多从者 120 级队列</button>
        </div>
        <div>
          <div id="grailResultArea"></div>
          <div id="grailQueueArea" style="margin-top:14px"></div>
        </div>
      </div>
    </div>

    <!-- Planner 3: 310 & Class Score Action Plan -->
    <div class="panel">
      <div class="panel-head">
        <div class="panel-title">
          <h2>溢流 QP 消化：未 310 五星 &amp; 星图补全路线</h2>
          <span class="en">310 &amp; CLASS SCORE ACTION PLAN</span>
        </div>
        <span class="pill-tag pill-green" id="loreActionTag">—</span>
      </div>
      <div class="grid-2">
        <div>
          <div style="font-size:12.5px;color:var(--gold-bright);font-weight:700;margin-bottom:8px">待补 310 的五星从者 (优先消耗结晶与溢出 QP)</div>
          <div class="checklist-grid" id="ssrNot310Grid"></div>
        </div>
        <div>
          <div style="font-size:12.5px;color:var(--cyan-bright);font-weight:700;margin-bottom:8px">职阶星图收尾与补全优先级</div>
          <table class="chaldea-table">
            <thead>
              <tr><th>职阶星图</th><th>剩余节点</th><th>星冠结晶</th><th>推荐优先级</th></tr>
            </thead>
            <tbody id="csRoadmapBody"></tbody>
          </table>
        </div>
      </div>
    </div>

    <!-- Planner 4: Bond SQ Mining -->
    <div class="panel">
      <div class="panel-head">
        <div class="panel-title">
          <h2>羁绊挖石与梦火规划队列</h2>
          <span class="en">BOND SQ MINING QUEUE</span>
        </div>
        <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
          <div class="chip-group" id="bondQueueFilter">
            <button class="chip active" data-bf="high">羁绊 10~14 (冲30石)</button>
            <button class="chip" data-bf="mid">羁绊 6~9 (冲10绊)</button>
          </div>
          <span class="pill-tag pill-gold" id="bondSyncTag">已勾选 0 项</span>
        </div>
      </div>
      <div style="overflow-x:auto">
        <table class="chaldea-table">
          <thead>
            <tr>
              <th style="width:42px">规划</th>
              <th>从者</th>
              <th>星级 / 职阶</th>
              <th>当前羁绊</th>
              <th>累计羁绊点数</th>
              <th>阶段收益与规划建议</th>
            </tr>
          </thead>
          <tbody id="bondMiningBody"></tbody>
        </table>
      </div>
    </div>
  </section>

  <footer class="footer-note">
    CHALDEAS SPIRIT ORIGIN TERMINAL // 非官方开源工具（MIT）· 纯本地离线运行，不上传任何账号数据 · 游戏角色与素材版权归原官方所有，仅引用 Atlas Academy 公开 API // 支持随时拖入新 toplogin_*.json 实时更新
  </footer>
</div>

<script>
const SVT_DICT = ${safeJson(svtDict)};
const ITEM_DICT = ${safeJson(itemDict)};
const CC_DICT = ${safeJson(ccDict)};
const CARD_DICT = ${safeJson(cardDict)};
let SNAPSHOT = ${safeJson(snapshot)};

const APPEND_SHORT = ['追1·追击', '追2·装填', '追3·适性', '追4·特击', '追5·减CD'];
const CARD_META = {
  '3': { cls: 'quick', label: 'QUICK' },
  '1': { cls: 'arts', label: 'ARTS' },
  '2': { cls: 'buster', label: 'BUSTER' },
};
let cmdCardFilterMode = 'all';

const CLASS_CN = {
  saber: '剑士', archer: '弓兵', lancer: '枪兵', rider: '骑兵',
  caster: '魔术师', assassin: '暗匿者', berserker: '狂战士',
  shielder: '盾兵', ruler: '裁定者', alterEgo: '他人格',
  avenger: '复仇者', moonCancer: '月之癌', foreigner: '降临者',
  pretender: '伪装者', beast: '兽', beastEresh: '兽(艾蕾)', unBeastOlgaMarie: 'U-兽'
};

const BASE_BOARDS = [
  { id: 1, name: '剑士', signMax: 62, lockMax: 10, crystalId: '55' },
  { id: 2, name: '弓兵', signMax: 62, lockMax: 10, crystalId: '56' },
  { id: 3, name: '枪兵', signMax: 62, lockMax: 10, crystalId: '57' },
  { id: 4, name: '骑兵', signMax: 62, lockMax: 10, crystalId: '58' },
  { id: 5, name: '魔术师', signMax: 62, lockMax: 10, crystalId: '59' },
  { id: 6, name: '暗匿者', signMax: 62, lockMax: 10, crystalId: '60' },
  { id: 7, name: '狂战士', signMax: 62, lockMax: 10, crystalId: '61' },
  { id: 8, name: '额外职阶Ⅰ', signMax: 62, lockMax: 10, crystalId: '62' },
  { id: 9, name: '额外职阶Ⅱ', signMax: 62, lockMax: 10, crystalId: '63' },
];

const GRAND_SLOTS = {
  10001: '冠位剑士', 10002: '冠位弓兵', 10003: '冠位枪兵',
  10004: '冠位骑兵', 10005: '冠位魔术师', 10006: '冠位暗匿者',
  10007: '冠位狂战士', 10008: '冠位额外Ⅰ', 10009: '冠位额外Ⅱ'
};

const STORAGE_KEY_GRAILS = 'chaldea_grail_queue_v1';
const STORAGE_KEY_BONDS = 'chaldea_bond_checks_v1';

let grailQueue = (() => {
  try { return JSON.parse(localStorage.getItem(STORAGE_KEY_GRAILS) || '[]'); } catch { return []; }
})();
let bondCheckedSet = new Set((() => {
  try { return JSON.parse(localStorage.getItem(STORAGE_KEY_BONDS) || '[]'); } catch { return []; }
})());
let bondQueueMode = 'high';

function savePlans() {
  try {
    localStorage.setItem(STORAGE_KEY_GRAILS, JSON.stringify(grailQueue));
    localStorage.setItem(STORAGE_KEY_BONDS, JSON.stringify([...bondCheckedSet]));
  } catch {}
}

function calcStockPulls(useBonus = true) {
  const sq = SNAPSHOT.master.stone || 0;
  const tk = getItemNum(4001);
  if (!useBonus) return Math.floor(sq / 3) + tk;
  return Math.floor(sq / 30) * 11 + Math.floor((sq % 30) / 3) + Math.floor(tk / 10) * 11 + (tk % 10);
}

function sqToPulls(sq, useBonus = true) {
  return useBonus ? Math.floor(sq / 30) * 11 + Math.floor((sq % 30) / 3) : Math.floor(sq / 3);
}

// Exact FGO 330-pity DP distribution for k = 1..6 copies (0.8% single UP SSR)
function calcFgoProbDist(n, repeatPity = true, p = 0.008) {
  const N = Math.max(0, Math.min(2000, Math.floor(n)));
  const PITY = 330;
  const q = 1 - p;
  // g[t] = prob first copy occurs on exact roll t (1..330)
  const g = new Float64Array(PITY + 1);
  let surv = 1;
  for (let t = 1; t < PITY; t++) {
    g[t] = surv * p;
    surv *= q;
  }
  g[PITY] = surv;

  // F[k][m] = P(copies >= k in m rolls)
  const F = [new Float64Array(N + 1).fill(1)];
  const F1 = new Float64Array(N + 1);
  let s = 1;
  for (let m = 0; m <= N; m++) {
    F1[m] = m >= PITY ? 1 : (1 - s);
    s *= q;
  }
  F.push(F1);

  if (repeatPity) {
    for (let k = 2; k <= 6; k++) {
      const prev = F[k - 1];
      const cur = new Float64Array(N + 1);
      for (let m = k; m <= N; m++) {
        let sum = 0;
        const maxT = Math.min(m, PITY);
        for (let t = 1; t <= maxT; t++) {
          sum += g[t] * prev[m - t];
        }
        cur[m] = Math.min(1, sum);
      }
      F.push(cur);
    }
  } else {
    // Traditional single pity: after 1st copy at roll t, remaining (m-t) rolls are binomial
    for (let k = 2; k <= 6; k++) {
      const cur = new Float64Array(N + 1);
      // Precompute binomial tail B(r, k-1, p) for r = 0..N
      const binTail = new Float64Array(N + 1);
      for (let r = k - 1; r <= N; r++) {
        let probLess = 0, comb = 1;
        for (let i = 0; i < k - 1; i++) {
          if (i > 0) comb = comb * (r - i + 1) / i;
          probLess += comb * Math.pow(p, i) * Math.pow(q, r - i);
        }
        binTail[r] = Math.max(0, Math.min(1, 1 - probLess));
      }
      for (let m = k; m <= N; m++) {
        let sum = 0;
        const maxT = Math.min(m, PITY);
        for (let t = 1; t <= maxT; t++) sum += g[t] * binTail[m - t];
        cur[m] = Math.min(1, sum);
      }
      F.push(cur);
    }
  }

  const atLeast = [1];
  for (let k = 1; k <= 6; k++) atLeast.push(F[k][N]);
  // Expected copies (sum of P(X >= k) for k=1..6 + small tail)
  let expected = 0;
  for (let k = 1; k <= 6; k++) expected += atLeast[k];
  const pityHitProb = N >= PITY ? Math.pow(q, PITY - 1) : 0;
  return { atLeast, expected, pityHitProb };
}

const fmt = n => Number(n || 0).toLocaleString('zh-CN');
const getItemNum = id => {
  const f = SNAPSHOT.items.find(x => x.id === String(id));
  return f ? f.num : 0;
};
const getSvtInfo = id => {
  const d = SVT_DICT[String(id)];
  return d ? { name: d[0], rarity: d[1], cls: d[2], face: d[3], colNo: d[4] } : { name: '未知#' + id, rarity: 0, cls: 'unknown', face: '', colNo: 0 };
};

// Tab Switching with URL Hash Persistence
function switchTab(tabId, updateHash = true) {
  const valid = document.getElementById('tab-' + tabId);
  if (!valid) return;
  document.querySelectorAll('.nav-tab').forEach(b => b.classList.toggle('active', b.dataset.tab === tabId));
  document.querySelectorAll('.tab-panel').forEach(p => p.classList.toggle('active', p.id === 'tab-' + tabId));
  if (updateHash) history.replaceState(null, '', '#' + tabId);
}
document.querySelectorAll('.nav-tab').forEach(btn => {
  btn.addEventListener('click', () => switchTab(btn.dataset.tab));
});
const initHash = location.hash.replace('#', '');
if (initHash && document.getElementById('tab-' + initHash)) switchTab(initHash, false);

function updateTabBadges() {
  const svts = SNAPSHOT.servants || [];
  const tbS = document.getElementById('tbServants');
  const tbE = document.getElementById('tbEnh');
  const tbB = document.getElementById('tbBoards');
  if (tbS) tbS.textContent = svts.length;
  if (tbE) tbE.textContent = svts.filter(s => (s.appends||[]).some(v => v > 0) || s.pawSum > 0 || s.codeCount > 0).length;
  if (tbB) tbB.textContent = (SNAPSHOT.classBoards || []).length + '/18';
}

// Quick chips in Servants tab
let activeQuickFilter = 'all';
document.querySelectorAll('#svtQuickChips .chip').forEach(ch => {
  ch.addEventListener('click', () => {
    document.querySelectorAll('#svtQuickChips .chip').forEach(c => c.classList.remove('active'));
    ch.classList.add('active');
    activeQuickFilter = ch.dataset.q;
    renderServantGrid();
  });
});
['svtSearch', 'svtRarity', 'svtClass', 'svtSort'].forEach(id => {
  document.getElementById(id).addEventListener('input', renderServantGrid);
  document.getElementById(id).addEventListener('change', renderServantGrid);
});
document.querySelectorAll('#svtDensityGroup .chip').forEach(ch => {
  ch.addEventListener('click', () => {
    document.querySelectorAll('#svtDensityGroup .chip').forEach(c => c.classList.remove('active'));
    ch.classList.add('active');
    const grid = document.getElementById('svtGrid');
    if (grid) grid.classList.toggle('compact', ch.dataset.density === 'compact');
  });
});
let activeMatFilter = 'all';
document.querySelectorAll('#matFilterChips .chip').forEach(ch => {
  ch.addEventListener('click', () => {
    document.querySelectorAll('#matFilterChips .chip').forEach(c => c.classList.remove('active'));
    ch.classList.add('active');
    activeMatFilter = ch.dataset.mf;
    renderMaterials();
  });
});
['matSearch', 'matSort', 'matSafeLine'].forEach(id => {
  const el = document.getElementById(id);
  if (!el) return;
  el.addEventListener('input', renderMaterials);
  el.addEventListener('change', renderMaterials);
});

function renderAll() {
  updateTabBadges();
  renderHeader();
  renderOverview();
  populateClassSelect();
  renderServantGrid();
  renderEnhancement();
  renderClassBoards();
  renderMaterials();
  populateGrailSelect();
  syncCurrentPulls();
  renderProbAnalyzer();
  renderGrailPlanner();
  renderGrailQueue();
  render310AndCsAction();
  renderBondMining();
}

function renderHeader() {
  const m = SNAPSHOT.master;
  document.getElementById('mName').textContent = m.name;
  document.getElementById('mLv').textContent = 'Lv.' + m.lv;
  const regDate = m.regTime ? new Date(m.regTime * 1000).toLocaleDateString('zh-CN') : '—';
  document.getElementById('mMeta').innerHTML = \`
    <span>UID <b>\${m.uid}</b></span>
    <span>累计登录 <b>\${fmt(m.totalLogin)} 天</b> (连续 \${m.seqLogin} 天)</span>
    <span>入坑日 <b>\${regDate}</b></span>
    <span>客户端 <b>v\${m.appVer || '—'}</b></span>
    <span>快照时间 <b>\${m.capturedAt || '实时导入'}</b></span>
  \`;

  const tickets = getItemNum(4001);
  const rawPulls = calcStockPulls(false);
  const effPulls = calcStockPulls(true);
  const pities = (effPulls / 330).toFixed(2);
  const qpMaxed = m.qp >= 9999999999;
  const grails = getItemNum(7999);
  const lores = getItemNum(6999);
  const goldApples = getItemNum(100);
  const purePri = getItemNum(46);
  const leaves = getItemNum(48);

  document.getElementById('telemetryGrid').innerHTML = \`
    <div class="tele-card gold">
      <div class="tele-label"><span>圣晶石 + 呼符</span><span class="pill-tag pill-gold">\${pities} 井</span></div>
      <div class="tele-val">\${fmt(m.stone)} <span style="font-size:13px;color:var(--text-sub)">+\${tickets}符</span></div>
      <div class="tele-sub">11连折算 \${fmt(effPulls)} 抽 (单抽 \${fmt(rawPulls)} · 免费 \${fmt(m.freeStone)})</div>
    </div>
    <div class="tele-card \${qpMaxed ? 'warn' : ''}">
      <div class="tele-label"><span>QP 量子</span>\${qpMaxed ? '<span class="pill-tag pill-red">满溢警告</span>' : ''}</div>
      <div class="tele-val">\${(m.qp / 1e8).toFixed(2)} 亿</div>
      <div class="tele-sub">\${qpMaxed ? '已达 99.99 亿上限，请尽快消耗' : fmt(m.qp)}</div>
    </div>
    <div class="tele-card gold">
      <div class="tele-label"><span>圣杯 / 传承结晶</span><span class="pill-tag pill-cyan">充裕</span></div>
      <div class="tele-val">\${grails} <span style="font-size:13px;color:var(--text-sub)">/ \${lores}</span></div>
      <div class="tele-sub">另含圣杯之滴 \${getItemNum(7998)}</div>
    </div>
    <div class="tele-card">
      <div class="tele-label"><span>黄金果实</span><span class="pill-tag pill-green">无限池充足</span></div>
      <div class="tele-val">\${fmt(goldApples)}</div>
      <div class="tele-sub">铜苹果 \${getItemNum(102)} · 青铜树苗 \${fmt(getItemNum(103))}</div>
    </div>
    <div class="tele-card">
      <div class="tele-label"><span>魔力 / 稀有 / 纯净棱镜</span></div>
      <div class="tele-val">\${fmt(m.mana)}</div>
      <div class="tele-sub">金方块 \${m.rarePri} · 纯净棱镜 \${fmt(purePri)}</div>
    </div>
    <div class="tele-card">
      <div class="tele-label"><span>巡灵之叶 / 友情点</span></div>
      <div class="tele-val">\${fmt(leaves)}</div>
      <div class="tele-sub">友情点 \${(m.friendPoint / 10000).toFixed(1)} 万</div>
    </div>
  \`;
}

function renderOverview() {
  const svts = SNAPSHOT.servants;
  const m = SNAPSHOT.master;
  const insights = [];

  // 1. QP Cap check
  if (m.qp >= 9999999999) {
    insights.push({
      level: 'crit', tag: '溢出警告', title: 'QP 已达 99.99 亿上限封顶',
      body: '当前 QP 处于 <b>9,999,999,999</b> 满额状态，刷本掉落的 QP 将全部浪费。建议优先用于点亮 <b>魔术师/剑士职阶星图</b>、将主力从者升至 <b>Lv.120</b>，或给未 310 的五星补满技能。'
    });
  }

  // 2. Class score check (dynamic for any Master)
  const cbMap = new Map(SNAPSHOT.classBoards.map(b => [b.id, b]));
  const sand = getItemNum(50);
  const almostDone = [];
  const unstarted = [];
  const inProgress = [];
  for (const b of BASE_BOARDS) {
    const u = cbMap.get(b.id) || { sq: 0, lk: 0 };
    const rem = (b.signMax + b.lockMax) - (u.sq + u.lk);
    if (u.sq + u.lk === 0) unstarted.push(b.name);
    else if (rem > 0 && rem <= 3) almostDone.push(\`\${b.name}(差\${rem}格)\`);
    else if (rem > 3) inProgress.push(\`\${b.name}(\${u.sq}/\${b.signMax})\`);
  }
  if (almostDone.length || unstarted.length || inProgress.length) {
    const parts = [];
    if (almostDone.length) parts.push(\`临门一脚：\${almostDone.join('、')}\`);
    if (inProgress.length) parts.push(\`推进中：\${inProgress.join('、')}\`);
    if (unstarted.length) parts.push(\`未开启：\${unstarted.join('、')}\`);
    insights.push({
      level: almostDone.length ? 'warn' : 'info',
      tag: '星图规划',
      title: almostDone.length
        ? \`\${almostDone.join('、')} 即将圆满\${unstarted.length ? '，' + unstarted.length + ' 个星图未开启' : ''}\`
        : \`尚有 \${unstarted.length + inProgress.length} 个基础职阶星图未圆满\`,
      body: \`\${parts.join('；')}。当前星光之砂余量 <b>\${fmt(sand)}</b>，建议优先收尾临门一脚的星图并坚持清白纸化地球本补砂。\`
    });
  }

  // 3. Grails & Lv120
  const grails = getItemNum(7999);
  const lv120Count = svts.filter(s => s.lv >= 120).length;
  const coinReady = svts.filter(s => s.coins >= 300 && s.lv < 120).length;
  if (grails >= 20 && lv120Count === 0) {
    insights.push({
      level: 'info', tag: '圣杯盈余', title: \`手握 \${grails} 个圣杯，但尚无 Lv.120 完全体从者\`,
      body: \`Box 中目前已有 <b>\${coinReady} 位</b> 从者持有 ≥300 硬币（已满足 100→120 级硬币门槛）。结合当前满溢的 QP 与 <b>\${grails} 圣杯</b>，可在「战术规划中心」挑选 1~2 位冠位主力冲刺 120 级！\`
    });
  }

  // 4. Dreamfire check
  const dreamfire = getItemNum(1000);
  const bond10Count = svts.filter(s => s.bond === 10).length;
  if (dreamfire === 0) {
    insights.push({
      level: 'warn', tag: '库存告急', title: '迦勒底梦火库存归零，60 位满羁绊从者待解锁',
      body: \`当前梦火为 <b>0</b>，而 Box 中共有 <b>\${bond10Count} 位</b> 从者停留在羁绊 10。建议每月稳定用金/绿方块兑换梦火，优先给高频周回拐与冠位打手开 11~15 羁绊挖取 <b>30 石/级</b>。\`
    });
  }

  // 5. Low materials check
  const normalMats = SNAPSHOT.items
    .filter(x => Number(x.id) >= 6500 && Number(x.id) < 6600)
    .sort((a, b) => a.num - b.num)
    .slice(0, 4);
  if (normalMats.length) {
    const names = normalMats.map(x => \`<b>\${ITEM_DICT[x.id][0]}(\${x.num})</b>\`).join('、');
    insights.push({
      level: 'warn', tag: '素材预警', title: '部分高消耗金/银素材库存偏低',
      body: \`当前库存最低的素材为：\${names}。不过你持有 <b>\${fmt(getItemNum(46))} 纯净棱镜</b> 与 <b>\${getItemNum(94137703)} 张重置券</b>，紧急拉练度完全无压力。\`
    });
  }

  // 6. Gacha & Lottery Strength
  const pulls = Math.floor(m.stone / 3) + getItemNum(4001);
  insights.push({
    level: 'good', tag: '战备充沛', title: \`抽卡战备 \${fmt(pulls)} 抽 (\${(pulls/330).toFixed(2)} 井) · 传承结晶 \${getItemNum(6999)} 个\`,
    body: \`距离稳吃 <b>2 井 (660 抽)</b> 仅差 <b>\${Math.max(0, 660 - pulls)} 抽</b>；另有 <b>\${getItemNum(100)} 金苹果</b> + <b>\${fmt(getItemNum(103))} 青铜树苗</b>，无限池爆刷战力拉满。\`
  });

  document.getElementById('insightsGrid').innerHTML = insights.map(ins => \`
    <div class="insight-card \${ins.level}">
      <div class="insight-head">
        <span>\${ins.title}</span>
        <span class="pill-tag \${ins.level==='crit'?'pill-red':ins.level==='warn'?'pill-gold':ins.level==='good'?'pill-green':'pill-cyan'}">\${ins.tag}</span>
      </div>
      <div class="insight-body">\${ins.body}</div>
    </div>
  \`).join('');

  // Grand Servants
  document.getElementById('grandGrid').innerHTML = SNAPSHOT.grands.map(g => {
    const info = getSvtInfo(g.id);
    const svtRec = SNAPSHOT.servants.find(x => x.id === g.id);
    const is310 = g.s1 === 10 && g.s2 === 10 && g.s3 === 10;
    const is2000 = g.fAtk >= 2000 && g.fHp >= 2000;
    const apBadges = svtRec ? svtRec.appends.map((lv, idx) => lv > 0 ? \`<span class="mbadge \${lv===10?'gold':''}">追\${idx+1}:\${lv}</span>\` : '').join('') : '';
    const pawSum = svtRec ? svtRec.pawSum : 0;
    const codeCnt = svtRec ? svtRec.codeCount : 0;
    return \`
      <div class="grand-card">
        <img class="svt-avatar" src="\${info.face}" alt="\${info.name}" loading="lazy" />
        <div class="grand-info">
          <div class="grand-slot">\${GRAND_SLOTS[g.graphId] || g.graphId}</div>
          <div class="grand-name" title="\${info.name}">\${info.name}</div>
          <div class="mini-badges">
            <span class="mbadge gold">Lv.\${g.lv}</span>
            <span class="mbadge">宝\${g.np}</span>
            <span class="mbadge \${is310?'green':''}">\${g.s1}/\${g.s2}/\${g.s3}</span>
            <span class="mbadge pink">羁绊\${g.bond}</span>
            \${is2000 ? '<span class="mbadge gold">2000芙</span>' : ''}
            \${apBadges}
            \${pawSum > 0 ? \`<span class="mbadge gold">足迹+\${pawSum}</span>\` : ''}
            \${codeCnt > 0 ? \`<span class="mbadge">纹章×\${codeCnt}</span>\` : ''}
          </div>
        </div>
      </div>
    \`;
  }).join('');

  // Dex & Class Distribution
  const totalCN = Object.keys(SVT_DICT).length;
  document.getElementById('dexProgressTag').textContent = \`图鉴 \${svts.length} / \${totalCN} (\${(svts.length/totalCN*100).toFixed(1)}%)\`;

  const classCounts = {};
  for (const s of svts) {
    const c = getSvtInfo(s.id).cls;
    classCounts[c] = (classCounts[c] || 0) + 1;
  }
  const classEntries = Object.entries(classCounts).sort((a, b) => b[1] - a[1]);
  const maxC = classEntries[0]?.[1] || 1;
  document.getElementById('classChart').innerHTML = classEntries.map(([cls, cnt]) => \`
    <div class="bar-row">
      <div class="bar-label">\${CLASS_CN[cls] || cls}</div>
      <div class="bar-track"><div class="bar-fill" style="width:\${(cnt/maxC*100).toFixed(1)}%"></div></div>
      <div class="bar-val">\${cnt}</div>
    </div>
  \`).join('');

  // Mastery KPIs & Bond Chart
  const ssrCnt = svts.filter(s => getSvtInfo(s.id).rarity === 5).length;
  const srCnt = svts.filter(s => getSvtInfo(s.id).rarity === 4).length;
  const s310Cnt = svts.filter(s => s.s1 === 10 && s.s2 === 10 && s.s3 === 10).length;
  const grailCnt = svts.filter(s => s.exc > 0).length;
  const fou2000Cnt = svts.filter(s => s.fAtk >= 2000 && s.fHp >= 2000).length;
  const bond10Plus = svts.filter(s => s.bond >= 10).length;
  const bond15 = svts.filter(s => s.bond >= 15).length;

  document.getElementById('bond10Tag').textContent = \`羁绊10+ 共 \${bond10Plus} 位 (满15绊 \${bond15} 位)\`;
  document.getElementById('masteryKpis').innerHTML = \`
    <div class="kpi-box"><div class="k">五星 / 四星</div><div class="v">\${ssrCnt} <span style="font-size:13px;color:var(--text-sub)">/ \${srCnt}</span></div></div>
    <div class="kpi-box"><div class="k">310 从者</div><div class="v">\${s310Cnt}</div></div>
    <div class="kpi-box"><div class="k">喂杯 / 2000芙</div><div class="v">\${grailCnt} <span style="font-size:13px;color:var(--text-sub)">/ \${fou2000Cnt}</span></div></div>
  \`;

  const bondBuckets = [
    { label: '羁绊 15 (满)', cnt: svts.filter(s => s.bond === 15).length, cls: 'gold' },
    { label: '羁绊 11~14', cnt: svts.filter(s => s.bond >= 11 && s.bond <= 14).length, cls: 'gold' },
    { label: '羁绊 10', cnt: svts.filter(s => s.bond === 10).length, cls: 'purple' },
    { label: '羁绊 6~9', cnt: svts.filter(s => s.bond >= 6 && s.bond <= 9).length, cls: '' },
    { label: '羁绊 0~5', cnt: svts.filter(s => s.bond <= 5).length, cls: '' },
  ];
  const maxB = Math.max(...bondBuckets.map(b => b.cnt), 1);
  document.getElementById('bondChart').innerHTML = bondBuckets.map(b => \`
    <div class="bar-row">
      <div class="bar-label">\${b.label}</div>
      <div class="bar-track"><div class="bar-fill \${b.cls}" style="width:\${(b.cnt/maxB*100).toFixed(1)}%"></div></div>
      <div class="bar-val">\${b.cnt}</div>
    </div>
  \`).join('');
}

function populateClassSelect() {
  const sel = document.getElementById('svtClass');
  const present = new Set(SNAPSHOT.servants.map(s => getSvtInfo(s.id).cls));
  sel.innerHTML = '<option value="all">全部职阶</option>' +
    [...present].map(c => \`<option value="\${c}">\${CLASS_CN[c] || c}</option>\`).join('');
}

function renderServantGrid() {
  const q = document.getElementById('svtSearch').value.trim().toLowerCase();
  const rar = document.getElementById('svtRarity').value;
  const cls = document.getElementById('svtClass').value;
  const sort = document.getElementById('svtSort').value;

  let list = SNAPSHOT.servants.map(s => ({ ...s, info: getSvtInfo(s.id) }));

  if (q) list = list.filter(s => s.info.name.toLowerCase().includes(q) || s.id.includes(q));
  if (rar !== 'all') list = list.filter(s => String(s.info.rarity) === rar);
  if (cls !== 'all') list = list.filter(s => s.info.cls === cls);

  if (activeQuickFilter === 'grand') list = list.filter(s => s.isGrand);
  else if (activeQuickFilter === 'grailed') list = list.filter(s => s.exc > 0);
  else if (activeQuickFilter === 's310') list = list.filter(s => s.s1 === 10 && s.s2 === 10 && s.s3 === 10);
  else if (activeQuickFilter === 'ssrNot310') list = list.filter(s => s.info.rarity === 5 && !(s.s1 === 10 && s.s2 === 10 && s.s3 === 10));
  else if (activeQuickFilter === 'fou2000') list = list.filter(s => s.fAtk >= 2000 && s.fHp >= 2000);
  else if (activeQuickFilter === 'bond10') list = list.filter(s => s.bond >= 10);
  else if (activeQuickFilter === 'bondFarm') list = list.filter(s => s.bond >= 6 && s.bond <= 9);
  else if (activeQuickFilter === 'coin300') list = list.filter(s => s.coins >= 300);
  else if (activeQuickFilter === 'hasAppend') list = list.filter(s => (s.appends || []).some(lv => lv > 0));
  else if (activeQuickFilter === 'hasPaw') list = list.filter(s => (s.pawSum || 0) > 0);
  else if (activeQuickFilter === 'hasCode') list = list.filter(s => (s.codeCount || 0) > 0);

  list.sort((a, b) => {
    if (sort === 'lv') return b.lv - a.lv || b.info.rarity - a.info.rarity || b.bond - a.bond;
    if (sort === 'bond') return b.bond - a.bond || b.bondExp - a.bondExp;
    if (sort === 'rarity') return b.info.rarity - a.info.rarity || b.lv - a.lv;
    if (sort === 'np') return b.np - a.np || b.info.rarity - a.info.rarity;
    if (sort === 'coins') return b.coins - a.coins;
    if (sort === 'atk') return b.atk - a.atk;
    return 0;
  });

  document.getElementById('svtCountTag').textContent = \`显示 \${list.length} / \${SNAPSHOT.servants.length} 位\`;

  const display = list.slice(0, 120);
  document.getElementById('svtGrid').innerHTML = display.map(s => {
    const rCls = s.info.rarity === 5 ? 'ssr' : s.info.rarity === 4 ? 'sr' : 'r';
    const is310 = s.s1 === 10 && s.s2 === 10 && s.s3 === 10;
    const extras = [];
    if (s.fAtk >= 2000) extras.push('<span class="mbadge gold">2000芙芙</span>');
    (s.appends || []).forEach((lv, idx) => {
      if (lv > 0) extras.push(\`<span class="mbadge \${lv===10?'gold':''}">追\${idx+1} Lv.\${lv}</span>\`);
    });
    if (s.pawSum > 0) extras.push(\`<span class="mbadge gold">足迹 +\${s.pawSum}</span>\`);
    if (s.codeCount > 0) extras.push(\`<span class="mbadge">纹章 ×\${s.codeCount}</span>\`);
    return \`
      <div class="svt-card \${rCls}">
        <div class="svt-card-head">
          <img class="svt-avatar r\${s.info.rarity}" src="\${s.info.face}" alt="\${s.info.name}" loading="lazy" />
          <div class="svt-card-body">
            <div class="svt-card-top">
              <div class="svt-name" title="\${s.info.name}">\${s.isGrand ? '👑 ' : ''}\${s.info.name}</div>
              <div class="svt-lv">Lv.\${s.lv}</div>
            </div>
            <div class="svt-meta-line">
              <span>\${'★'.repeat(Math.max(s.info.rarity, 0)) || '★0'} · \${CLASS_CN[s.info.cls] || s.info.cls}</span>
              <span>ATK \${fmt(s.atk)}</span>
            </div>
          </div>
        </div>
        <div class="svt-stats-row">
          <div class="svt-stat-cell \${s.np>=5?'gold':''}"><div class="k">宝具</div><div class="v">NP \${s.np}</div></div>
          <div class="svt-stat-cell \${is310?'green':''}"><div class="k">主动技能</div><div class="v">\${s.s1}/\${s.s2}/\${s.s3}</div></div>
          <div class="svt-stat-cell \${s.bond>=10?'pink':''}"><div class="k">羁绊</div><div class="v">Lv.\${s.bond}</div></div>
          <div class="svt-stat-cell \${s.coins>=300?'gold':''}"><div class="k">硬币</div><div class="v">\${fmt(s.coins)}</div></div>
        </div>
        \${extras.length ? \`<div class="svt-extra-row">\${extras.join('')}</div>\` : ''}
      </div>
    \`;
  }).join('') + (list.length > 120 ? \`<div style="grid-column:1/-1;text-align:center;padding:16px;color:var(--text-sub);font-size:13px">已显示前 120 位，请使用上方搜索或筛选器缩小范围</div>\` : '');
}

document.querySelectorAll('#cmdCardFilter .chip').forEach(ch => {
  ch.addEventListener('click', () => {
    document.querySelectorAll('#cmdCardFilter .chip').forEach(c => c.classList.remove('active'));
    ch.classList.add('active');
    cmdCardFilterMode = ch.dataset.cf;
    renderEnhancement();
  });
});

function renderEnhancement() {
  const svts = SNAPSHOT.servants;
  const withAppend = svts.filter(s => (s.appends || []).some(lv => lv > 0));
  const totalAppendUnlocked = withAppend.reduce((sum, s) => sum + s.appends.filter(lv => lv > 0).length, 0);
  const totalAppendMax = withAppend.reduce((sum, s) => sum + s.appends.filter(lv => lv === 10).length, 0);
  const withPaw = svts.filter(s => (s.pawSum || 0) > 0);
  const totalPawPts = withPaw.reduce((sum, s) => sum + s.pawSum, 0);
  const withCode = svts.filter(s => (s.codeCount || 0) > 0);
  const totalCodeSlots = withCode.reduce((sum, s) => sum + s.codeCount, 0);

  document.getElementById('enhSummaryTag').textContent = \`追加 \${withAppend.length} 位 · 足迹 \${withPaw.length} 位 · 纹章 \${withCode.length} 位\`;
  document.getElementById('enhKpis').innerHTML = \`
    <div class="kpi-box"><div class="k">已开追加技能从者</div><div class="v">\${withAppend.length} 位</div><div class="s">共解锁 \${totalAppendUnlocked} 槽 · 满级 Lv.10 共 \${totalAppendMax} 个</div></div>
    <div class="kpi-box"><div class="k">指令卡强化 (兽之足迹)</div><div class="v">\${withPaw.length} 位</div><div class="s">累计强化 +\${fmt(totalPawPts)} (折合 \${Math.round(totalPawPts/20)} 枚足迹)</div></div>
    <div class="kpi-box"><div class="k">已刻印纹章从者</div><div class="v">\${withCode.length} 位</div><div class="s">已装备 \${totalCodeSlots} 枚 · 图鉴收集 \${SNAPSHOT.master.ccCount || 0} / \${Object.keys(CC_DICT).length}</div></div>
    <div class="kpi-box"><div class="k">纹章开启器 / 移除器</div><div class="v">\${getItemNum(5000)} / \${getItemNum(5001)} / \${getItemNum(5002)}</div><div class="s">迅/技/力开启器 · 移除器 \${getItemNum(5003)}</div></div>
  \`;

  // Command Card + Engraved Command Code List
  let ccSvts = svts.filter(s => {
    if (cmdCardFilterMode === 'paw') return (s.pawSum || 0) > 0;
    if (cmdCardFilterMode === 'code') return (s.codeCount || 0) > 0;
    return (s.pawSum || 0) > 0 || (s.codeCount || 0) > 0;
  }).map(s => ({ ...s, info: getSvtInfo(s.id) }))
    .sort((a, b) => (b.pawSum - a.pawSum) || (b.codeCount - a.codeCount) || (b.lv - a.lv));

  document.getElementById('cmdCardList').innerHTML = ccSvts.map(s => {
    const deck = CARD_DICT[s.id] || ['3', '1', '1', '2', '2'];
    const slotsHtml = [0, 1, 2, 3, 4].map(i => {
      const meta = CARD_META[deck[i]] || { cls: 'arts', label: 'CARD ' + (i + 1) };
      const paw = (s.paws && s.paws[i]) || 0;
      const pawCls = paw >= 500 ? 'max' : (paw > 0 ? 'mid' : '');
      const codeVal = s.codes ? s.codes[i] : 0;
      let ccHtml = '<div class="cc-empty">未开纹章槽</div>';
      if (codeVal === -1) ccHtml = '<div class="cc-empty" style="color:var(--cyan-bright)">已开槽 · 空</div>';
      else if (typeof codeVal === 'string' && CC_DICT[codeVal]) {
        const cc = CC_DICT[codeVal];
        ccHtml = \`<img src="\${cc[2]}" alt="\${cc[0]}" loading="lazy" /><div class="cc-name" title="\${cc[0]} (★\${cc[1]})">\${cc[0]}</div>\`;
      }
      return \`
        <div class="cmd-slot \${meta.cls}">
          <div class="cmd-top">
            <span class="cmd-type">\${meta.label}</span>
            <span class="paw-badge \${pawCls}">+\${paw}</span>
          </div>
          <div class="cc-box">\${ccHtml}</div>
        </div>
      \`;
    }).join('');
    return \`
      <div class="enh-row">
        <div class="enh-svt-head">
          <img class="svt-avatar r\${s.info.rarity}" src="\${s.info.face}" alt="\${s.info.name}" loading="lazy" />
          <div style="min-width:0">
            <div style="font-family:var(--font-serif);font-size:14px;font-weight:700;color:var(--gold-bright);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">\${s.isGrand?'👑 ':''}\${s.info.name}</div>
            <div style="font-family:var(--font-mono);font-size:11px;color:var(--text-sub);margin:2px 0">Lv.\${s.lv} · ★\${s.info.rarity} · \${CLASS_CN[s.info.cls]||s.info.cls}</div>
            <div class="mini-badges">
              \${s.pawSum > 0 ? \`<span class="mbadge \${s.pawSum>=2500?'gold':''}">足迹 +\${s.pawSum}/2500</span>\` : ''}
              \${s.codeCount > 0 ? \`<span class="mbadge green">刻印 \${s.codeCount}/5</span>\` : ''}
            </div>
          </div>
        </div>
        <div class="cc-5grid">\${slotsHtml}</div>
      </div>
    \`;
  }).join('') || '<div style="color:var(--text-muted);font-size:13px">暂无符合条件的指令卡强化或刻印记录</div>';

  // Append Skills Matrix
  const q = (document.getElementById('appendSearch')?.value || '').trim().toLowerCase();
  const slotF = document.getElementById('appendSlotFilter')?.value || 'all';
  let apList = withAppend.map(s => ({ ...s, info: getSvtInfo(s.id) }));
  if (q) apList = apList.filter(s => s.info.name.toLowerCase().includes(q) || s.id.includes(q));
  if (slotF !== 'all') apList = apList.filter(s => (s.appends[Number(slotF)] || 0) > 0);
  apList.sort((a, b) => {
    const sumA = a.appends.reduce((x, y) => x + y, 0);
    const sumB = b.appends.reduce((x, y) => x + y, 0);
    return (b.isGrand - a.isGrand) || (sumB - sumA) || (b.lv - a.lv);
  });

  document.getElementById('appendGrid').innerHTML = apList.map(s => {
    const slots = s.appends.map((lv, idx) => {
      const cls = lv === 10 ? 'max' : (lv > 0 ? 'on' : '');
      return \`
        <div class="ap-slot \${cls}">
          <div class="ap-k">\${APPEND_SHORT[idx]}</div>
          <div class="ap-v">\${lv > 0 ? 'Lv.' + lv : '—'}</div>
        </div>
      \`;
    }).join('');
    return \`
      <div class="append-card">
        <div style="display:flex;align-items:center;gap:10px">
          <img class="svt-avatar r\${s.info.rarity}" style="width:44px;height:44px" src="\${s.info.face}" alt="\${s.info.name}" loading="lazy" />
          <div style="min-width:0;flex:1">
            <div style="font-family:var(--font-serif);font-size:13.5px;font-weight:700;color:var(--text-main);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">\${s.isGrand?'👑 ':''}\${s.info.name}</div>
            <div style="font-family:var(--font-mono);font-size:11px;color:var(--text-sub)">Lv.\${s.lv} · 宝\${s.np} · 技能 \${s.s1}/\${s.s2}/\${s.s3} · 硬币 \${s.coins}</div>
          </div>
        </div>
        <div class="append-slots">\${slots}</div>
      </div>
    \`;
  }).join('') || '<div style="color:var(--text-muted);font-size:13px">暂无匹配的追加技能记录</div>';
}

function renderClassBoards() {
  const cbMap = new Map(SNAPSHOT.classBoards.map(b => [b.id, b]));
  document.getElementById('csResourceKpis').innerHTML = \`
    <div class="kpi-box"><div class="k">星光之砂</div><div class="v">\${fmt(getItemNum(50))}</div><div class="s">日常白纸化地球产出</div></div>
    <div class="kpi-box"><div class="k">新星火炬</div><div class="v">\${fmt(getItemNum(51))}</div><div class="s">基础节点解锁</div></div>
    <div class="kpi-box"><div class="k">明星火炬</div><div class="v">\${fmt(getItemNum(52))}</div><div class="s">进阶节点解锁</div></div>
    <div class="kpi-box"><div class="k">极星火炬</div><div class="v">\${fmt(getItemNum(53))}</div><div class="s">终极节点解锁</div></div>
    <div class="kpi-box"><div class="k">回溯罗盘</div><div class="v">\${fmt(getItemNum(70))}</div><div class="s">星图重置道具</div></div>
  \`;

  let baseUnlocked = 0, baseTotal = 0;
  document.getElementById('baseCsGrid').innerHTML = BASE_BOARDS.map(b => {
    const u = cbMap.get(b.id) || { sq: 0, lk: 0 };
    const cur = u.sq + u.lk;
    const max = b.signMax + b.lockMax;
    baseUnlocked += cur; baseTotal += max;
    const pct = (cur / max * 100).toFixed(1);
    const done = cur >= max;
    const cls = done ? 'complete' : (cur === 0 ? 'unstarted' : '');
    const crystal = getItemNum(b.crystalId);
    return \`
      <div class="cs-card \${cls}">
        <div class="cs-head">
          <span class="cs-name">\${b.name}星图</span>
          <span class="cs-pct" style="color:\${done?'#6ee7b7':cur===0?'#fca5a5':'var(--cyan-bright)'}">\${pct}%</span>
        </div>
        <div class="progress-bar"><div class="progress-fill \${done?'done':''}" style="width:\${pct}%"></div></div>
        <div class="cs-stats">
          <span>星迹 \${u.sq}/\${b.signMax} · 星锁 \${u.lk}/\${b.lockMax}</span>
          <span>结晶 \${fmt(crystal)}</span>
        </div>
      </div>
    \`;
  }).join('');
  document.getElementById('csTotalTag').textContent = \`总进度 \${baseUnlocked} / \${baseTotal} (\${(baseUnlocked/baseTotal*100).toFixed(1)}%)\`;

  let gUnlocked = 0, gTotal = 0;
  document.getElementById('grandCsGrid').innerHTML = Object.entries(GRAND_SLOTS).map(([id, name]) => {
    const u = cbMap.get(Number(id)) || { sq: 0 };
    gUnlocked += u.sq; gTotal += 16;
    const pct = (u.sq / 16 * 100).toFixed(0);
    const done = u.sq >= 16;
    return \`
      <div class="cs-card \${done ? 'complete' : ''}">
        <div class="cs-head">
          <span class="cs-name">\${name}</span>
          <span class="cs-pct" style="color:\${done?'#6ee7b7':'var(--cyan-bright)'}">\${u.sq}/16</span>
        </div>
        <div class="progress-bar"><div class="progress-fill \${done?'done':''}" style="width:\${pct}%"></div></div>
        <div class="cs-stats"><span>冠位星图节点</span><span>\${done ? '✦ 已圆满' : '进行中'}</span></div>
      </div>
    \`;
  }).join('');
  document.getElementById('gsTotalTag').textContent = \`冠位星图 \${gUnlocked} / \${gTotal} (\${(gUnlocked/gTotal*100).toFixed(1)}%)\`;
}

const MAT_PLAN_KEY = 'chaldea_mat_plan_v1';
function loadMatPlan() {
  try {
    const raw = JSON.parse(localStorage.getItem(MAT_PLAN_KEY) || '{}');
    return raw && typeof raw === 'object' ? raw : {};
  } catch (_) { return {}; }
}
function saveMatPlan(plan) {
  try { localStorage.setItem(MAT_PLAN_KEY, JSON.stringify(plan)); } catch (_) {}
}
function setMatPlanPreset(val, btn) {
  const inp = document.getElementById('matPlanQty');
  if (inp) inp.value = String(val);
  if (btn) {
    document.querySelectorAll('#matPlanPresets .chip').forEach(c => c.classList.remove('active'));
    btn.classList.add('active');
  }
}
function adjustMatPlan(id, delta) {
  const plan = loadMatPlan();
  const next = Math.max(0, Number(plan[id] || 0) + delta);
  if (next <= 0) delete plan[id];
  else plan[id] = next;
  saveMatPlan(plan);
  renderMaterials();
}
function addSelectedMatToPlan() {
  const sel = document.getElementById('matPlanSelect');
  const qtyEl = document.getElementById('matPlanQty');
  if (!sel || !sel.value) return;
  const qty = Math.max(1, Number(qtyEl && qtyEl.value) || 36);
  const plan = loadMatPlan();
  plan[sel.value] = Number(plan[sel.value] || 0) + qty;
  saveMatPlan(plan);
  renderMaterials();
}
function importLowMatsToPlan() {
  const safeLine = Math.max(20, Number(document.getElementById('matSafeLine')?.value) || 200);
  const lowThresh = Math.floor(safeLine * 0.5);
  const plan = loadMatPlan();
  Object.keys(ITEM_DICT)
    .filter(id => Number(id) >= 6500 && Number(id) < 6600 && getItemNum(id) < lowThresh)
    .forEach(id => { plan[id] = Math.max(Number(plan[id] || 0), safeLine); });
  saveMatPlan(plan);
  renderMaterials();
}
function clearMatPlan() {
  saveMatPlan({});
  renderMaterials();
}

function renderMaterials() {
  const actMax = SNAPSHOT.master.actMax || 150;
  const gApp = getItemNum(100), sApp = getItemNum(101), bApp = getItemNum(102), blueApp = getItemNum(104), sap = getItemNum(103);
  const totalAp = gApp * actMax + sApp * Math.floor(actMax / 2) + bApp * 10 + blueApp * 40;
  const targetBoxes = Math.max(1, Number(document.getElementById('lottoTargetBoxes')?.value) || 100);
  const apPerBox = Math.max(60, Number(document.getElementById('lottoApPerBox')?.value) || 128);
  const estBoxes = Math.floor(totalAp / apPerBox);
  const needAp = targetBoxes * apPerBox;
  const needGoldApples = Math.ceil(needAp / actMax);
  const remainAp = totalAp - needAp;

  document.getElementById('apKpis').innerHTML = \`
    <div class="kpi-box"><div class="k">黄金果实</div><div class="v">\${fmt(gApp)}</div><div class="s">回复 \${actMax} AP/个</div></div>
    <div class="kpi-box"><div class="k">赤铜 / 青铜果实</div><div class="v">\${fmt(bApp)} <span style="font-size:13px;color:var(--text-sub)">/ \${fmt(blueApp)}</span></div><div class="s">白银果实 \${sApp}</div></div>
    <div class="kpi-box"><div class="k">青铜树苗</div><div class="v">\${fmt(sap)}</div><div class="s">可随时把溢出 AP 存蓝苹果</div></div>
    <div class="kpi-box"><div class="k">总折算 AP 储备</div><div class="v">\${fmt(totalAp)}</div><div class="s">按 \${apPerBox} AP/池 约可刷 \${fmt(estBoxes)} 池</div></div>
  \`;
  const simEl = document.getElementById('lottoSimResult');
  if (simEl) {
    simEl.innerHTML = remainAp >= 0
      ? \`需 <b style="color:var(--gold-bright)">\${fmt(needAp)} AP</b>（约 \${fmt(needGoldApples)} 金苹果） · <span style="color:#6ee7b7">库存充足，刷完仍余 \${fmt(remainAp)} AP</span>\`
      : \`需 <b style="color:var(--gold-bright)">\${fmt(needAp)} AP</b>（约 \${fmt(needGoldApples)} 金苹果） · <span style="color:#fca5a5">当前尚缺 \${fmt(-remainAp)} AP</span>\`;
  }

  const plan = loadMatPlan();
  const allNormalMats = Object.entries(ITEM_DICT)
    .filter(([id]) => Number(id) >= 6500 && Number(id) < 6600)
    .map(([id, info]) => ({ id: String(id), num: getItemNum(id), name: info[0], icon: info[1] }));

  // Populate planner select once or preserve selection
  const planSel = document.getElementById('matPlanSelect');
  if (planSel) {
    const prevVal = planSel.value;
    const sortedByName = [...allNormalMats].sort((a, b) => a.num - b.num);
    planSel.innerHTML = sortedByName.map(m => \`<option value="\${m.id}">\${m.name}（当前 \${fmt(m.num)}）</option>\`).join('');
    if (prevVal && sortedByName.some(m => m.id === prevVal)) planSel.value = prevVal;
  }

  // Render Material Target Planner
  const planEntries = Object.entries(plan)
    .filter(([id, qty]) => Number(qty) > 0 && ITEM_DICT[id])
    .map(([id, qty]) => {
      const stock = getItemNum(id);
      const target = Number(qty);
      const deficit = Math.max(0, target - stock);
      return { id, name: ITEM_DICT[id][0], icon: ITEM_DICT[id][1], stock, target, deficit };
    })
    .sort((a, b) => b.deficit - a.deficit || b.target - a.target);

  const totalDeficit = planEntries.reduce((s, e) => s + e.deficit, 0);
  const doneCount = planEntries.filter(e => e.deficit === 0).length;
  // Rough Free Quest average AP per material drop (~45 AP avg across bronze/silver/gold)
  const estFarmAp = totalDeficit * 45;
  const estFarmGold = Math.ceil(estFarmAp / actMax);

  const planKpiEl = document.getElementById('matPlanKpis');
  if (planKpiEl) {
    planKpiEl.innerHTML = \`
      <div class="kpi-box"><div class="k">已规划素材</div><div class="v">\${planEntries.length} 种</div><div class="s">已达标 \${doneCount} / \${planEntries.length}</div></div>
      <div class="kpi-box"><div class="k">总缺口件数</div><div class="v" style="color:\${totalDeficit>0?'#fca5a5':'#6ee7b7'}">\${fmt(totalDeficit)}</div><div class="s">\${totalDeficit>0?'建议优先靠活动商店/无限池补齐':'全部规划素材已达标！'}</div></div>
      <div class="kpi-box"><div class="k">日常 Free 本估算</div><div class="v">\${fmt(estFarmAp)} AP</div><div class="s">约折合 \${fmt(estFarmGold)} 金苹果（均值参考）</div></div>
      <div class="kpi-box"><div class="k">苹果覆盖度</div><div class="v" style="color:\${totalAp>=estFarmAp?'#6ee7b7':'#fca5a5'}">\${totalAp>=estFarmAp?'完全覆盖':'储备不足'}</div><div class="s">当前总储备 \${fmt(totalAp)} AP</div></div>
    \`;
  }

  const planListEl = document.getElementById('matPlanList');
  if (planListEl) {
    if (!planEntries.length) {
      planListEl.innerHTML = '<div style="grid-column:1/-1;padding:18px;text-align:center;color:var(--text-sub);font-size:13px;border:1px dashed rgba(92,225,255,0.2);border-radius:8px">暂未添加素材规划。可在上方下拉选择素材，或直接点击下方素材卡上的「+ 规划」 / 「一键导入告急素材」。</div>';
    } else {
      planListEl.innerHTML = planEntries.map(e => {
        const pct = Math.min(100, Math.round((e.stock / Math.max(1, e.target)) * 100));
        return \`
          <div class="mat-plan-item \${e.deficit===0?'done':''}">
            <div class="mat-card-top">
              <img class="mat-icon" src="\${e.icon}" alt="\${e.name}" loading="lazy" />
              <div class="mat-info">
                <div class="mat-name">\${e.name}</div>
                <div class="mat-num-row">
                  <span style="font-family:var(--font-mono);font-size:13px;color:var(--text-sub)">库存 <b style="color:var(--gold-bright)">\${fmt(e.stock)}</b> / 目标 <b>\${fmt(e.target)}</b></span>
                  <span class="mat-badge" style="\${e.deficit>0?'background:rgba(239,68,68,0.24);color:#fca5a5':'background:rgba(52,211,153,0.18);color:#6ee7b7'}">\${e.deficit>0 ? '缺 ' + fmt(e.deficit) : '已达标'}</span>
                </div>
              </div>
            </div>
            <div class="mat-bar-track"><div class="mat-bar-fill" style="width:\${pct}%;\${e.deficit>0?'background:linear-gradient(90deg,#f59e0b,#fbbf24)':''}"></div></div>
            <div class="mat-actions">
              <span>完成度 \${pct}%</span>
              <div style="display:flex;gap:5px">
                <button class="mat-mini-btn" type="button" onclick="adjustMatPlan('\${e.id}', -18)">-18</button>
                <button class="mat-mini-btn gold" type="button" onclick="adjustMatPlan('\${e.id}', 18)">+18</button>
                <button class="mat-mini-btn danger" type="button" onclick="adjustMatPlan('\${e.id}', -\${e.target})">移除</button>
              </div>
            </div>
          </div>
        \`;
      }).join('');
    }
  }

  const rareIds = ['7999', '7998', '6999', '1000', '46', '94137703', '48', '50', '51', '52', '53', '2102', '2103', '2104', '2105', '2106', '2109'];
  document.getElementById('rareMatGrid').innerHTML = rareIds.map(id => {
    const info = ITEM_DICT[id];
    if (!info) return '';
    const num = getItemNum(id);
    const isLow = (id === '1000' && num === 0) || (id === '50' && num < 100);
    return \`
      <div class="mat-card \${isLow ? 'low' : ''}">
        <div class="mat-card-top">
          <img class="mat-icon" src="\${info[1]}" alt="\${info[0]}" loading="lazy" />
          <div class="mat-info">
            <div class="mat-name">\${info[0]}</div>
            <div class="mat-num-row">
              <div class="mat-num">\${fmt(num)}</div>
              \${isLow ? '<span class="mat-badge">偏低</span>' : ''}
            </div>
          </div>
        </div>
      </div>
    \`;
  }).join('');

  const safeLine = Math.max(20, Number(document.getElementById('matSafeLine')?.value) || 200);
  const lowThresh = Math.floor(safeLine * 0.5);
  const q = document.getElementById('matSearch').value.trim().toLowerCase();
  const sortDir = document.getElementById('matSort').value;
  let mats = [...allNormalMats];

  if (q) mats = mats.filter(m => m.name.toLowerCase().includes(q));
  if (activeMatFilter === 'low') mats = mats.filter(m => m.num < lowThresh);
  else if (activeMatFilter === 'mid') mats = mats.filter(m => m.num >= lowThresh && m.num < safeLine);
  else if (activeMatFilter === 'ok') mats = mats.filter(m => m.num >= safeLine);
  else if (activeMatFilter === 'planned') mats = mats.filter(m => Number(plan[m.id] || 0) > 0);

  mats.sort((a, b) => sortDir === 'asc' ? a.num - b.num : b.num - a.num);

  document.getElementById('normalMatGrid').innerHTML = mats.length ? mats.map(m => {
    const lvl = m.num < lowThresh ? 'low' : (m.num < safeLine ? 'mid' : '');
    const statusLabel = lvl === 'low' ? '告急' : (lvl === 'mid' ? '偏低' : '充裕');
    const pct = Math.min(100, Math.round((m.num / safeLine) * 100));
    const plannedTarget = Number(plan[m.id] || 0);
    const deficit = Math.max(0, plannedTarget - m.num);
    return \`
      <div class="mat-card \${lvl} \${plannedTarget>0?'planned':''}">
        <div class="mat-card-top">
          <img class="mat-icon" src="\${m.icon}" alt="\${m.name}" loading="lazy" />
          <div class="mat-info">
            <div class="mat-name">\${m.name}</div>
            <div class="mat-num-row">
              <div class="mat-num">\${fmt(m.num)}</div>
              <span class="mat-badge">\${statusLabel}</span>
            </div>
          </div>
        </div>
        <div class="mat-bar-track"><div class="mat-bar-fill" style="width:\${pct}%"></div></div>
        <div class="mat-actions">
          <span>\${plannedTarget>0 ? \`目标 \${fmt(plannedTarget)} · \${deficit>0 ? '缺 ' + fmt(deficit) : '已达标'}\` : \`安全线 \${pct}%\`}</span>
          <button class="mat-mini-btn \${plannedTarget>0?'gold':''}" type="button" onclick="adjustMatPlan('\${m.id}', 36)">\${plannedTarget>0 ? '+36' : '+ 规划'}</button>
        </div>
      </div>
    \`;
  }).join('') : '<div style="grid-column:1/-1;padding:18px;text-align:center;color:var(--text-sub);font-size:13px">当前筛选条件下暂无素材。</div>';
}

// --- PLANNER 0: CURRENT PROBABILITY ANALYZER ---
function syncCurrentPulls() {
  const useBonus = document.getElementById('use11Bonus').checked;
  const stockPulls = calcStockPulls(useBonus);
  const slider = document.getElementById('simPullsRange');
  slider.value = Math.min(1500, Math.max(11, stockPulls));
}
function resetSimPullsToStock() {
  syncCurrentPulls();
  renderProbAnalyzer();
}
function renderProbAnalyzer() {
  const useBonus = document.getElementById('use11Bonus').checked;
  const repeatPity = document.getElementById('repeatPity').checked;
  const stockPulls = calcStockPulls(useBonus);
  const n = Number(document.getElementById('simPullsRange').value);
  const isStock = n === stockPulls;
  const sqCost = useBonus ? Math.ceil(n / 11) * 30 : n * 3;
  document.getElementById('simPullsLabel').textContent = \`\${fmt(n)} 抽 (\${isStock ? '当前真实库存' : '模拟投入 ≈ ' + fmt(sqCost) + ' 石'})\`;
  document.getElementById('probModeTag').textContent = \`精确马尔可夫 DP · \${repeatPity ? '可重复330保底' : '仅首宝330保底'}\`;

  const dist = calcFgoProbDist(n, repeatPity, 0.008);
  const srProb = (1 - Math.pow(1 - 0.015, n)) * 100;
  const pitiesCovered = Math.floor(n / 330);
  const upAvgRate = n > 0 ? (dist.expected / n) * 100 : 0.8;
  const upAvgPulls = dist.expected > 0 ? (n / dist.expected) : 125;
  const allSsrExpected = dist.expected + Math.max(0, n - dist.pityHitProb) * 0.002;
  const allSsrAvgRate = n > 0 ? (allSsrExpected / n) * 100 : 1.0;
  const allSsrAvgPulls = allSsrExpected > 0 ? (n / allSsrExpected) : 100;

  document.getElementById('probSummaryKpis').innerHTML = \`
    <div class="kpi-box"><div class="k">当前平均出 5★ 概率</div><div class="v" style="color:var(--cyan-bright)">\${allSsrAvgRate.toFixed(2)}% <span style="font-size:13px;color:var(--text-sub)">/ \${allSsrAvgPulls.toFixed(1)}抽</span></div><div class="s">单UP综合 \${upAvgRate.toFixed(2)}% (均 \${upAvgPulls.toFixed(1)} 抽/UP)</div></div>
    <div class="kpi-box"><div class="k">期望出货宝具数</div><div class="v">\${dist.expected.toFixed(2)} 宝</div><div class="s">0.8% 单UP + 330保底 · 含歪 \${allSsrExpected.toFixed(2)} 金</div></div>
    <div class="kpi-box"><div class="k">至少 1 宝概率</div><div class="v" style="color:\${dist.atLeast[1]>=0.999?'#6ee7b7':'var(--gold-bright)'}">\${(dist.atLeast[1]*100).toFixed(2)}%</div><div class="s">\${pitiesCovered >= 1 ? '已稳吃 ' + pitiesCovered + ' 次330保底' : '距保底还差 ' + (330-n) + ' 抽'}</div></div>
    <div class="kpi-box"><div class="k">至少 2 宝 / 5 宝概率</div><div class="v">\${(dist.atLeast[2]*100).toFixed(1)}% <span style="font-size:13px;color:var(--text-sub)">/ \${(dist.atLeast[5]*100).toFixed(1)}%</span></div><div class="s">3宝概率 \${(dist.atLeast[3]*100).toFixed(1)}% · 四星UP \${srProb.toFixed(1)}%</div></div>
  \`;

  document.getElementById('probBarsGrid').innerHTML = [1, 2, 3, 4, 5, 6].map(k => {
    const pct = dist.atLeast[k] * 100;
    const exact = (dist.atLeast[k] - (dist.atLeast[k + 1] || 0)) * 100;
    return \`
      <div class="prob-col \${pct >= 80 ? 'hi' : ''}">
        <div class="prob-lbl">≥ \${k} 宝\${k===6?' (满配)':''}</div>
        <div class="prob-bar-wrap"><div class="prob-bar-fill" style="height:\${Math.max(2, pct).toFixed(1)}%"></div></div>
        <div class="prob-pct">\${pct >= 99.95 ? '100%' : pct.toFixed(1) + '%'}</div>
        <div class="prob-sub">恰好\${k}宝 \${Math.max(0, exact).toFixed(1)}%</div>
      </div>
    \`;
  }).join('');
}

// --- PLANNER 2: GRAIL & LV.120 ---
function populateGrailSelect() {
  const sel = document.getElementById('grailSvtSelect');
  const sorted = [...SNAPSHOT.servants]
    .map(s => ({ ...s, info: getSvtInfo(s.id) }))
    .sort((a, b) => (b.isGrand - a.isGrand) || (b.lv - a.lv) || (b.coins - a.coins));
  sel.innerHTML = sorted.map(s =>
    \`<option value="\${s.id}">\${s.isGrand?'[冠位] ':''}\${s.info.name} (Lv.\${s.lv} · 宝\${s.np} · 羁绊\${s.bond} · 硬币\${s.coins})</option>\`
  ).join('');
  document.getElementById('grailStockTag').textContent = \`当前持有圣杯: \${getItemNum(7999)} 个\`;
}

function calcGrailCost(rarity, curLv, targetLv) {
  const baseMax = rarity === 5 ? 90 : rarity === 4 ? 80 : rarity === 3 ? 70 : rarity === 2 ? 65 : 60;
  const effCur = Math.max(curLv, baseMax);
  if (targetLv <= effCur) return { grails: 0, coins: 0, qp: 0 };
  let grails = 0, coins = 0, qp = 0;
  // Simplified accurate FGO grail brackets
  if (effCur < 100 && targetLv > effCur) {
    const upTo100 = Math.min(targetLv, 100);
    if (effCur < 70 && upTo100 >= 70) { grails += 1; qp += 1e6; }
    if (effCur < 80 && upTo100 >= 80) { grails += (effCur <= 70 ? 2 : 1); qp += 3e6; }
    if (effCur < 90 && upTo100 >= 90) { grails += 2; qp += 10e6; }
    if (upTo100 > 90) {
      const steps = Math.ceil((upTo100 - Math.max(effCur, 90)) / 2);
      grails += steps;
      qp += steps * 11e6;
    }
  }
  if (targetLv > 100) {
    const start100 = Math.max(effCur, 100);
    const steps = Math.ceil((targetLv - start100) / 2);
    grails += steps;
    coins += steps * 30;
    qp += steps * 30e6; // ~30M QP per 2 levels (grail + embers)
  }
  return { grails, coins, qp };
}

function renderGrailPlanner() {
  const sid = document.getElementById('grailSvtSelect').value;
  const targetLv = Number(document.getElementById('grailTargetLv').value);
  const appendCnt = Number(document.getElementById('gAppendCount').value);
  document.getElementById('gAppendVal').textContent = appendCnt + ' 个';

  const s = SNAPSHOT.servants.find(x => x.id === sid);
  if (!s) return;
  const info = getSvtInfo(sid);
  const cost = calcGrailCost(info.rarity, s.lv, targetLv);
  const totalCoinsNeed = cost.coins + appendCnt * 120;
  const coinDiff = s.coins - totalCoinsNeed;
  const grailStock = getItemNum(7999);

  // Estimate remaining bond coins obtainable up to Bond 15
  const bondCoinTable = [0, 5, 5, 5, 5, 5, 10, 10, 10, 10, 20, 20, 20, 20, 20, 20];
  let remBondCoins = 0;
  for (let b = s.bond + 1; b <= 15; b++) remBondCoins += (bondCoinTable[b] || 20);

  document.getElementById('grailResultArea').innerHTML = \`
    <div style="display:flex;align-items:center;gap:14px;margin-bottom:14px">
      <img class="svt-avatar" src="\${info.face}" alt="\${info.name}" />
      <div>
        <div style="font-family:var(--font-serif);font-size:17px;font-weight:700;color:var(--gold-bright)">\${info.name}</div>
        <div style="font-size:12px;color:var(--text-sub);font-family:var(--font-mono)">当前 Lv.\${s.lv} → 目标 Lv.\${targetLv} · 持有硬币 \${s.coins} · 羁绊 \${s.bond}/15 (满15绊还可拿 \${remBondCoins} 币)</div>
      </div>
    </div>
    <div class="kpi-row">
      <div class="kpi-box">
        <div class="k">所需圣杯</div>
        <div class="v">\${cost.grails}</div>
        <div class="s">库存 \${grailStock} · \${grailStock >= cost.grails ? '完全充足' : '不足'}</div>
      </div>
      <div class="kpi-box">
        <div class="k">所需硬币 (含被动)</div>
        <div class="v">\${totalCoinsNeed}</div>
        <div class="s" style="color:\${coinDiff>=0?'#6ee7b7':'#fca5a5'}">\${coinDiff>=0 ? '已够用 (余 '+coinDiff+')' : '尚缺 '+Math.abs(coinDiff)+' 币'}</div>
      </div>
      <div class="kpi-box">
        <div class="k">预估消耗 QP</div>
        <div class="v">\${(cost.qp/1e8).toFixed(2)} 亿</div>
        <div class="s">\${SNAPSHOT.master.qp >= 9999999999 ? '刚好帮你消化溢出 QP!' : '库存充裕'}</div>
      </div>
    </div>
  \`;
}

function addGrailQueue() {
  const sid = document.getElementById('grailSvtSelect').value;
  const targetLv = Number(document.getElementById('grailTargetLv').value);
  const appendCnt = Number(document.getElementById('gAppendCount').value);
  if (!sid) return;
  grailQueue = grailQueue.filter(x => x.sid !== sid);
  grailQueue.push({ sid, targetLv, appendCnt });
  savePlans();
  renderGrailQueue();
}

function removeGrailQueue(sid) {
  grailQueue = grailQueue.filter(x => x.sid !== sid);
  savePlans();
  renderGrailQueue();
}

function renderGrailQueue() {
  const area = document.getElementById('grailQueueArea');
  if (!grailQueue.length) {
    area.innerHTML = '<div style="font-size:12px;color:var(--text-muted);padding:10px;border:1px dashed rgba(92,225,255,0.2);border-radius:3px">点击左侧「+ 加入多从者 120 级队列」，可同时统筹多位真爱从者的圣杯、硬币与 QP 总预算。</div>';
    return;
  }
  let sumGrails = 0, sumQp = 0;
  const rows = grailQueue.map(q => {
    const s = SNAPSHOT.servants.find(x => x.id === q.sid);
    if (!s) return '';
    const info = getSvtInfo(q.sid);
    const cost = calcGrailCost(info.rarity, s.lv, q.targetLv);
    const needCoins = cost.coins + q.appendCnt * 120;
    const coinDiff = s.coins - needCoins;
    sumGrails += cost.grails;
    sumQp += cost.qp;
    return \`
      <tr>
        <td style="font-weight:600">\${info.name} <span style="color:var(--text-muted);font-family:var(--font-mono)">Lv.\${s.lv}→\${q.targetLv}</span></td>
        <td style="font-family:var(--font-mono)">\${cost.grails} 杯</td>
        <td style="font-family:var(--font-mono);color:\${coinDiff>=0?'#6ee7b7':'#fca5a5'}">\${coinDiff>=0?'充足(余'+coinDiff+')':'缺 '+Math.abs(coinDiff)+' 币'}</td>
        <td style="font-family:var(--font-mono)">\${(cost.qp/1e8).toFixed(2)} 亿</td>
        <td><button class="btn-del" onclick="removeGrailQueue('\${q.sid}')">移除</button></td>
      </tr>
    \`;
  }).join('');
  const grailStock = getItemNum(7999);
  area.innerHTML = \`
    <div style="font-size:12px;color:var(--cyan-bright);margin-bottom:6px;font-weight:700">
      已加入队列 (\${grailQueue.length} 位) · 合计需 <b>\${sumGrails}</b> / \${grailStock} 圣杯 · 预估消耗 <b>\${(sumQp/1e8).toFixed(2)} 亿</b> QP
    </div>
    <table class="chaldea-table">
      <thead><tr><th>从者目标</th><th>圣杯</th><th>硬币状态</th><th>预估 QP</th><th></th></tr></thead>
      <tbody>\${rows}</tbody>
    </table>
  \`;
}

// --- PLANNER 3: 310 & CLASS SCORE ACTION PLAN ---
function render310AndCsAction() {
  const lores = getItemNum(6999);
  const not310 = SNAPSHOT.servants
    .map(s => ({ ...s, info: getSvtInfo(s.id) }))
    .filter(s => s.info.rarity === 5 && !(s.s1 === 10 && s.s2 === 10 && s.s3 === 10))
    .sort((a, b) => b.lv - a.lv || (b.s1 + b.s2 + b.s3) - (a.s1 + a.s2 + a.s3));
  document.getElementById('loreActionTag').textContent = \`未 310 五星 \${not310.length} 位 · 持有传承结晶 \${lores} 个\`;

  document.getElementById('ssrNot310Grid').innerHTML = not310.slice(0, 12).map(s => {
    const needLore = (s.s1 < 10 ? 1 : 0) + (s.s2 < 10 ? 1 : 0) + (s.s3 < 10 ? 1 : 0);
    return \`
      <div class="chk-card">
        <img src="\${s.info.face}" alt="\${s.info.name}" loading="lazy" />
        <div style="min-width:0;flex:1">
          <div style="font-weight:700;font-size:12.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">\${s.info.name}</div>
          <div style="font-family:var(--font-mono);font-size:11px;color:var(--text-sub)">Lv.\${s.lv} · 技能 \${s.s1}/\${s.s2}/\${s.s3} · 缺 \${needLore} 结晶</div>
        </div>
      </div>
    \`;
  }).join('') || '<div style="color:#6ee7b7;font-size:12.5px">✦ 全部五星从者均已 310！</div>';

  const cbMap = new Map(SNAPSHOT.classBoards.map(b => [b.id, b]));
  const incomplete = BASE_BOARDS.map(b => {
    const u = cbMap.get(b.id) || { sq: 0, lk: 0 };
    const rem = (b.signMax + b.lockMax) - (u.sq + u.lk);
    return { ...b, rem, crystal: getItemNum(b.crystalId) };
  }).filter(b => b.rem > 0).sort((a, b) => a.rem - b.rem);

  document.getElementById('csRoadmapBody').innerHTML = incomplete.map(b => {
    const prio = b.rem <= 2 ? '<span class="pill-tag pill-red">极高 (差临门一脚)</span>'
      : b.rem <= 30 ? '<span class="pill-tag pill-gold">高 (优先推进)</span>'
      : '<span class="pill-tag pill-cyan">中 (攒砂后开启)</span>';
    return \`
      <tr>
        <td style="font-weight:600">\${b.name}星图</td>
        <td style="font-family:var(--font-mono)">剩 \${b.rem} 格</td>
        <td style="font-family:var(--font-mono)">\${fmt(b.crystal)}</td>
        <td>\${prio}</td>
      </tr>
    \`;
  }).join('') || '<tr><td colspan="4" style="color:#6ee7b7;text-align:center">✦ 九大基础星图全部圆满！</td></tr>';
}

// --- PLANNER 4: BOND SQ MINING ---
document.querySelectorAll('#bondQueueFilter .chip').forEach(ch => {
  ch.addEventListener('click', () => {
    document.querySelectorAll('#bondQueueFilter .chip').forEach(c => c.classList.remove('active'));
    ch.classList.add('active');
    bondQueueMode = ch.dataset.bf;
    renderBondMining();
  });
});

function toggleBondCheck(sid) {
  if (bondCheckedSet.has(sid)) bondCheckedSet.delete(sid);
  else bondCheckedSet.add(sid);
  savePlans();
  const cnt = bondCheckedSet.size;
  document.getElementById('bondSyncTag').textContent = \`已勾选 \${cnt} 项 (+\${cnt*30} 石)\`;
}

function renderBondMining() {
  const candidates = SNAPSHOT.servants
    .filter(s => bondQueueMode === 'high' ? (s.bond >= 10 && s.bond < 15) : (s.bond >= 6 && s.bond <= 9))
    .map(s => ({ ...s, info: getSvtInfo(s.id) }))
    .sort((a, b) => b.bond - a.bond || b.bondExp - a.bondExp)
    .slice(0, 24);

  document.getElementById('bondSyncTag').textContent = \`已勾选 \${bondCheckedSet.size} 项 (+\${bondCheckedSet.size*30} 石)\`;

  document.getElementById('bondMiningBody').innerHTML = candidates.map(s => {
    const checked = bondCheckedSet.has(s.id) ? 'checked' : '';
    const tip = s.bond >= 10
      ? \`升至羁绊 \${s.bond+1} 立即获 <b>30 圣晶石</b> \${s.bond === 10 ? '(需先喂 1 梦火)' : '(已开上限，冲刺中)'}\`
      : \`距离羁绊 10 还差 \${10 - s.bond} 级 (五星升10绊赠羁绊礼装 + 羁绊石)\`;
    return \`
      <tr>
        <td><input type="checkbox" \${checked} onchange="toggleBondCheck('\${s.id}')" style="accent-color:var(--gold-mid);cursor:pointer" /></td>
        <td style="display:flex;align-items:center;gap:9px">
          <img src="\${s.info.face}" style="width:34px;height:34px;border-radius:3px;border:1px solid var(--gold-mid)" loading="lazy" />
          <span style="font-weight:600;color:var(--text-main)">\${s.info.name}</span>
        </td>
        <td style="font-family:var(--font-mono)">★\${s.info.rarity} · \${CLASS_CN[s.info.cls]||s.info.cls}</td>
        <td><span class="mbadge \${s.bond>=10?'pink':'gold'}">Lv.\${s.bond}</span></td>
        <td style="font-family:var(--font-mono);color:var(--text-sub)">\${fmt(s.bondExp)}</td>
        <td style="font-size:12px;color:var(--text-sub)">\${tip}</td>
      </tr>
    \`;
  }).join('');
}

// --- LIVE JSON IMPORT (File Picker + Drag & Drop) ---
function parseIncomingJson(raw) {
  const r = raw?.data?.cache?.replaced || raw?.cache?.replaced || {};
  const u = raw?.data?.cache?.updated || raw?.cache?.updated || {};
  const ug = (r.userGame && r.userGame[0]) || {};
  const ul = (u.userLogin && u.userLogin[0]) || (r.userLogin && r.userLogin[0]) || {};
  const tbl = (r.tblUserGame && r.tblUserGame[0]) || {};
  if (!ug.userId && !ug.name) throw new Error('未在 JSON 中找到 userGame 字段，请确认是 FGO toplogin 报文');

  const colMap = new Map((r.userSvtCollection || []).map(c => [String(c.svtId), c]));
  const coinMap = new Map((r.userSvtCoin || []).map(c => [String(c.svtId), Number(c.num || 0)]));
  const appendUnlockMap = new Map((r.userSvtAppendPassiveSkill || []).map(a => [String(a.svtId), (a.unlockNums || []).map(Number)]));
  const appendLvMap = new Map();
  for (const a of (r.userSvtAppendPassiveSkillLv || [])) {
    const m = {};
    (a.appendPassiveSkillNums || []).forEach((n, i) => { m[Number(n)] = Number((a.appendPassiveSkillLvs || [])[i] || 1); });
    appendLvMap.set(String(a.userSvtId), m);
  }
  const pawMap = new Map((r.userSvtCommandCard || []).map(p => [String(p.svtId), (p.commandCardParam || [0,0,0,0,0]).map(Number)]));
  const userCcIdToCodeId = new Map((r.userCommandCode || []).map(uc => [String(uc.id), String(uc.commandCodeId)]));
  const codeMap = new Map((r.userSvtCommandCode || []).map(sc => [String(sc.svtId), (sc.userCommandCodeIds || [0,0,0,0,0]).map(id => {
    const n = Number(id);
    return n <= 0 ? n : (userCcIdToCodeId.get(String(n)) || 0);
  })]));
  const grandSet = new Set((r.userSvtGrand || []).map(g => String(g.svtId)));

  const bestSvt = new Map();
  const mark = (arr, st) => {
    for (const s of (arr || [])) {
      const sid = String(s.svtId);
      if (!SVT_DICT[sid]) continue;
      const sc = Number(s.lv||0)*1000 + Number(s.treasureDeviceLv1||1)*100 + Number(s.skillLv1||1) + Number(s.skillLv2||1) + Number(s.skillLv3||1);
      if (!bestSvt.has(sid) || sc > bestSvt.get(sid)._sc) bestSvt.set(sid, { ...s, _sc: sc, _st: st });
    }
  };
  mark(r.userSvt, 0); mark(r.userSvtStorage, 1);

  const servants = [...bestSvt.entries()].map(([sid, s]) => {
    const col = colMap.get(sid) || {};
    const unlocked = appendUnlockMap.get(sid) || [];
    const lvsObj = appendLvMap.get(String(s.id)) || {};
    const appends = [100, 101, 102, 103, 104].map(num => lvsObj[num] || (unlocked.includes(num) ? 1 : 0));
    const paws = pawMap.get(sid) || [0,0,0,0,0];
    const pawSum = paws.reduce((a,b) => a + b, 0);
    const codes = codeMap.get(sid) || [0,0,0,0,0];
    const codeCount = codes.filter(c => typeof c === 'string' && c.length > 0).length;
    return {
      id: sid, uid: String(s.id), lv: Number(s.lv||1), np: Number(s.treasureDeviceLv1||1),
      s1: Number(s.skillLv1||1), s2: Number(s.skillLv2||1), s3: Number(s.skillLv3||1),
      fHp: Number(s.adjustHp||0)*10, fAtk: Number(s.adjustAtk||0)*10, exc: Number(s.exceedCount||0),
      atk: Number(s.atk||col.maxAtk||0), hp: Number(s.hp||col.maxHp||0),
      bond: Number(col.friendshipRank||0), bondExp: Number(col.friendship||0),
      bondExc: Number(col.friendshipExceedCount||0), coins: coinMap.get(sid)||0,
      appends, paws, pawSum, codes, codeCount, isGrand: grandSet.has(sid)?1:0, storage: s._st,
      createdAt: Number(s.createdAt||0)
    };
  });

  const grands = (r.userSvtGrand || []).map(g => ({
    graphId: Number(g.grandGraphId), id: String(g.svtId), lv: Number(g.lv||100),
    np: Number(g.treasureDeviceLv||1), s1: Number(g.skillLv1||10), s2: Number(g.skillLv2||10), s3: Number(g.skillLv3||10),
    fHp: Number(g.adjustHp||0)*10, fAtk: Number(g.adjustAtk||0)*10, atk: Number(g.atk||0), hp: Number(g.hp||0),
    bond: Number((colMap.get(String(g.svtId))||{}).friendshipRank||0),
    appends: (g.appendPassiveSkill||[]).map(a => Number(a.skillLv||1)),
    paws: (g.commandCardParam||[]).map(Number)
  })).sort((a,b) => a.graphId - b.graphId);

  const classBoards = (r.userClassBoardSquare || []).map(b => ({
    id: Number(b.classBoardBaseId), sq: (b.classBoardSquareIds||[]).length, lk: (b.classBoardUnlockSquareIds||[]).length
  }));
  const items = (r.userItem || []).filter(it => ITEM_DICT[String(it.itemId)]).map(it => ({ id: String(it.itemId), num: Number(it.num||0) }));

  SNAPSHOT = {
    master: {
      name: String(ug.name || 'Master').replace(/^\\[[0-9a-fA-F]{6}\\]/, ''),
      uid: String(ug.friendCode || ug.userId || ''), lv: Number(ug.lv||0), exp: Number(ug.exp||0),
      qp: Number(ug.qp||0), freeStone: Number(ug.freeStone||0), chargeStone: Number(ug.chargeStone||0),
      stone: Number(ug.stone ?? (Number(ug.freeStone||0) + Number(ug.chargeStone||0))),
      mana: Number(ug.mana||0), rarePri: Number(ug.rarePri||0), friendPoint: Number(tbl.friendPoint||0),
      actMax: Number(ug.actMax||150), totalLogin: Number(ul.totalLoginCount||0), seqLogin: Number(ul.seqLoginCount||0),
      appVer: String(ug.appVer||''), capturedAt: String(raw.captured_at || new Date().toLocaleString('zh-CN')),
      host: String(raw.host||''), regTime: Number(ug.regtime||0)
    },
    servants, grands, classBoards, items
  };
  renderAll();
}

function handleFile(file) {
  if (!file) return;
  const reader = new FileReader();
  reader.onload = e => {
    try {
      parseIncomingJson(JSON.parse(e.target.result));
      alert('✦ 迦勒底灵基报文解析成功！页面数据已实时刷新。');
    } catch (err) {
      alert('解析失败：' + err.message);
    }
  };
  reader.readAsText(file, 'utf-8');
}

document.getElementById('jsonFileInput').addEventListener('change', e => handleFile(e.target.files[0]));
window.addEventListener('dragover', e => { e.preventDefault(); document.getElementById('dropOverlay').classList.add('show'); });
window.addEventListener('dragleave', e => { if (e.target.id === 'dropOverlay') document.getElementById('dropOverlay').classList.remove('show'); });
window.addEventListener('drop', e => {
  e.preventDefault();
  document.getElementById('dropOverlay').classList.remove('show');
  if (e.dataTransfer.files.length) handleFile(e.dataTransfer.files[0]);
});

renderAll();

// Local loopback bridge auto-loader (active only when served via capture/terminal_bridge.py on 127.0.0.1)
(function initLocalBridgeSync() {
  if (location.protocol !== 'http:' || (location.hostname !== '127.0.0.1' && location.hostname !== 'localhost')) return;
  let lastLoadedFile = '';
  let consecutiveErrors = 0;
  let pollTimer = null;
  function showToast(text) {
    let el = document.getElementById('chaldeaBridgeToast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'chaldeaBridgeToast';
      el.style.cssText = 'position:fixed;right:20px;bottom:20px;z-index:9999;padding:10px 16px;border-radius:10px;background:rgba(10,24,48,0.95);border:1px solid #38bdf8;color:#e2f2ff;font-size:13px;box-shadow:0 8px 24px rgba(0,0,0,0.45);transition:opacity .35s ease;';
      document.body.appendChild(el);
    }
    el.textContent = text;
    el.style.opacity = '1';
    clearTimeout(el._timer);
    el._timer = setTimeout(() => { el.style.opacity = '0'; }, 4200);
  }
  async function syncLatest(initial) {
    try {
      const res = await fetch('/api/latest', { cache: 'no-store' });
      consecutiveErrors = 0;
      if (res.status !== 200) return;
      const fname = res.headers.get('X-Capture-File') || ('capture-' + (res.headers.get('X-Capture-Mtime') || 'latest'));
      if (fname === lastLoadedFile) return;
      const data = await res.json();
      parseIncomingJson(data);
      lastLoadedFile = fname;
      showToast((initial ? '✦ 已自动载入最新抓包：' : '✦ 检测到新抓包并已实时刷新：') + fname);
    } catch (_) {
      consecutiveErrors += 1;
      if (consecutiveErrors >= 3 && pollTimer !== null) {
        clearInterval(pollTimer);
        pollTimer = null;
      }
    }
  }
  syncLatest(true);
  pollTimer = setInterval(() => syncLatest(false), 2500);
})();
</script>
</body>
</html>`;
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});

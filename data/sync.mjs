/**
 * Sync FGO CN metadata from Atlas Academy API into data/metadata.json (offline cache).
 * Includes Servants, Items, Command Codes, Craft Essences, Mystic Codes, and Class Score Boards.
 * Usage: node data/sync.mjs
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_FILE = path.join(__dirname, 'metadata.json');

const CORE_CE_IDS = new Set([
  '9400340', // 黑之圣杯
  '9400350', // 万华镜 (宝石翁)
  '9405850', // 魔道元帅
  '9400330', // 虚数魔术
  '9400260', // 2030年的碎片
  '9400480', // 迦勒底午餐时光
  '9403430', // 迦勒底下午茶时光
  '9403630', // 贝拉·丽莎
  '9400410', // 蒙娜·丽莎
  '9404130', // 名侦探芙尔摩斯
  '9403010', // 迦勒底的显学
  '9400380', // 宇宙棱镜
  '9400490', // 黄金相扑
  '9401350', // 圣夜的晚餐
  '9402400', // 空中骑士
  '9403760', // 苍玉之魔法少女
  '9405000', // 海洋飞行员
  '9406150', // 幻想的公主
  '9407100', // 逆堕泥雨
]);

async function fetchJson(url, timeoutMs = 25000) {
  const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.json();
}

export async function syncMetadata({ save = true } = {}) {
  console.log('Fetching Atlas Academy CN metadata (servants, items, CCs, CEs, mystic codes, class boards, events)...');
  const [svts, items, ccs, equips, mysticCodes, classBoards, events] = await Promise.all([
    fetchJson('https://api.atlasacademy.io/export/CN/basic_servant.json'),
    fetchJson('https://api.atlasacademy.io/export/CN/nice_item.json'),
    fetchJson('https://api.atlasacademy.io/export/CN/basic_command_code.json'),
    fetchJson('https://api.atlasacademy.io/export/CN/basic_equip.json').catch(() => []),
    fetchJson('https://api.atlasacademy.io/export/CN/basic_mystic_code.json').catch(() => []),
    fetchJson('https://api.atlasacademy.io/export/CN/nice_class_board.json').catch(() => []),
    fetchJson('https://api.atlasacademy.io/export/CN/basic_event.json').catch(() => []),
  ]);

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
      [1, 16, 46, 48, 1000, 4001, 5000, 5001, 5002, 5003, 6999, 7998, 7999, 94137703].includes(idNum) ||
      /圣杯|传承结晶|梦火|果实|呼符|纯净棱镜|巡灵之叶|星光之砂|火炬|星冠结晶|兽之足迹|纹章/.test(it.name)
    ) {
      itemDict[String(it.id)] = [it.name, it.icon, it.type];
    }
  }

  // equipDict[id] = [name, rarity, shortFace] (5★, 4★, bond CEs, and core CEs)
  const equipDict = {};
  const FACE_PREFIX = 'https://static.atlasacademy.io/CN/Faces/';
  for (const eq of equips) {
    const sid = String(eq.id);
    const isBond = eq.flag === 'svtEquipFriendShip' || (eq.flags || []).includes('svtEquipFriendShip');
    if (eq.rarity >= 4 || isBond || CORE_CE_IDS.has(sid)) {
      const shortFace = typeof eq.face === 'string' && eq.face.startsWith(FACE_PREFIX)
        ? eq.face.slice(FACE_PREFIX.length)
        : (eq.face || '');
      equipDict[sid] = [eq.name, eq.rarity, shortFace, isBond ? 1 : 0];
    }
  }

  // mysticDict[id] = [name, icon]
  const mysticDict = {};
  for (const mc of mysticCodes) {
    const icon = mc.item?.male || mc.item?.female || '';
    mysticDict[String(mc.id)] = [mc.name, icon];
  }

  // classBoardDict[boardId] = { n: name, sq: { [sqId]: [name, detail, x, y, type, itemsCompact] }, ln: [[prev, next]] }
  // type: 0=sign, 1=lock, 2=waypoint
  const classBoardDict = {};
  for (const b of classBoards) {
    const sqMap = {};
    for (const sq of (b.squares || [])) {
      const isLock = Boolean(sq.lock);
      const isSign = !isLock && Boolean(sq.targetSkill || (sq.items && sq.items.length > 0));
      const type = isLock ? 1 : (isSign ? 0 : 2);
      const name = isLock
        ? (sq.lock?.items?.[0]?.item?.name ? `星锁 · ${sq.lock.items[0].item.name}` : `星锁 #${sq.id}`)
        : (sq.targetSkill?.name || (type === 2 ? '' : `星迹 #${sq.id}`));
      const detail = isLock
        ? (sq.lock?.closedMessage || '解锁后续星图路径')
        : (sq.targetSkill?.detail || '');
      const rawItems = isLock ? (sq.lock?.items || []) : (sq.items || []);
      const itemsCompact = rawItems.map(x => [Number(x.item?.id || 0), Number(x.num || 0)]).filter(x => x[0] > 0);
      sqMap[String(sq.id)] = [name, detail, Number(sq.posX || 0), Number(sq.posY || 0), type, itemsCompact];
    }
    const ln = (b.lines || []).map(l => [Number(l.prevSquareId), Number(l.nextSquareId)]);
    classBoardDict[String(b.id)] = { n: b.name, sq: sqMap, ln };
  }

  // eventDict[eventId] = clean CN event name (for Raid & event history)
  const eventDict = {};
  for (const ev of events) {
    if (ev && ev.id && ev.name) {
      eventDict[String(ev.id)] = String(ev.name).replace(/\s*\r?\n\s*/g, ' ').trim();
    }
  }

  const out = {
    updatedAt: new Date().toISOString().slice(0, 19),
    svtCount: Object.keys(svtDict).length,
    itemCount: Object.keys(itemDict).length,
    ccCount: Object.keys(ccDict).length,
    equipCount: Object.keys(equipDict).length,
    mysticCount: Object.keys(mysticDict).length,
    classBoardCount: Object.keys(classBoardDict).length,
    eventCount: Object.keys(eventDict).length,
    svtDict,
    itemDict,
    ccDict,
    equipDict,
    mysticDict,
    classBoardDict,
    eventDict,
  };

  if (save) {
    fs.writeFileSync(OUT_FILE, JSON.stringify(out), 'utf8');
    console.log(
      `Saved FGO metadata (${out.svtCount} servants, ${out.itemCount} items, ${out.ccCount} CCs, ` +
      `${out.equipCount} CEs, ${out.mysticCount} mystic codes, ${out.classBoardCount} class boards) to ${OUT_FILE} ` +
      `(${(Buffer.byteLength(JSON.stringify(out), 'utf8') / 1024).toFixed(1)} KB)`
    );
  }
  return out;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  syncMetadata().catch(err => {
    console.error(err);
    process.exit(1);
  });
}

/**
 * Sync FGO metadata from Atlas Academy API into data/metadata.json (offline cache).
 * Strategy: CN official Chinese data first, then JP future data fallback for any IDs not yet on CN
 * (covering ~1 year of upcoming servants, CEs, items, command codes, mystic codes, class boards, and events).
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

async function fetchJson(url, timeoutMs = 30000) {
  const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.json();
}

function shouldIncludeItem(it) {
  const idNum = Number(it.id);
  const name = String(it.name || '');
  return (
    (idNum >= 6500 && idNum < 6600) || // ascension/skill mats
    (idNum >= 6001 && idNum <= 6207) || // gems/pieces/monuments
    (idNum >= 50 && idNum <= 75) || // class score mats
    (idNum >= 100 && idNum <= 105) || // apples
    (idNum >= 2000 && idNum <= 2110) || // fou paws
    [1, 16, 46, 48, 1000, 4001, 5000, 5001, 5002, 5003, 6999, 7998, 7999, 94137703].includes(idNum) ||
    /圣杯|聖杯|传承结晶|伝承結晶|梦火|夢火|果实|果実|呼符|纯净棱镜|ピュアプリズム|巡灵之叶|巡霊の葉|星光之砂|星光の砂|火炬|トーチ|星冠结晶|星冠結晶|兽之足迹|獣の足跡|纹章|コード/.test(name)
  );
}

function buildClassBoardEntry(b) {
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
  return { n: b.name, sq: sqMap, ln };
}

export async function syncMetadata({ save = true } = {}) {
  console.log('Fetching Atlas Academy CN + JP metadata (CN official first, JP fills upcoming ~1yr data)...');
  const [
    cnSvts, cnItems, cnCcs, cnEquips, cnMysticCodes, cnClassBoards, cnEvents,
    jpSvts, jpItems, jpCcs, jpEquips, jpMysticCodes, jpClassBoards, jpEvents,
  ] = await Promise.all([
    fetchJson('https://api.atlasacademy.io/export/CN/basic_servant.json'),
    fetchJson('https://api.atlasacademy.io/export/CN/nice_item.json'),
    fetchJson('https://api.atlasacademy.io/export/CN/basic_command_code.json'),
    fetchJson('https://api.atlasacademy.io/export/CN/basic_equip.json').catch(() => []),
    fetchJson('https://api.atlasacademy.io/export/CN/basic_mystic_code.json').catch(() => []),
    fetchJson('https://api.atlasacademy.io/export/CN/nice_class_board.json').catch(() => []),
    fetchJson('https://api.atlasacademy.io/export/CN/basic_event.json').catch(() => []),
    fetchJson('https://api.atlasacademy.io/export/JP/basic_servant.json').catch(() => []),
    fetchJson('https://api.atlasacademy.io/export/JP/nice_item.json').catch(() => []),
    fetchJson('https://api.atlasacademy.io/export/JP/basic_command_code.json').catch(() => []),
    fetchJson('https://api.atlasacademy.io/export/JP/basic_equip.json').catch(() => []),
    fetchJson('https://api.atlasacademy.io/export/JP/basic_mystic_code.json').catch(() => []),
    fetchJson('https://api.atlasacademy.io/export/JP/nice_class_board.json').catch(() => []),
    fetchJson('https://api.atlasacademy.io/export/JP/basic_event.json').catch(() => []),
  ]);

  // 1. svtDict[id] = [name, rarity, className, faceUrl, collectionNo]
  const svtDict = {};
  for (const s of cnSvts) {
    svtDict[String(s.id)] = [s.name, s.rarity, s.className, s.face, s.collectionNo];
  }
  let jpOnlySvtCount = 0;
  for (const s of jpSvts) {
    const sid = String(s.id);
    if (!svtDict[sid]) {
      svtDict[sid] = [s.name, s.rarity, s.className, s.face, s.collectionNo];
      jpOnlySvtCount++;
    }
  }

  // 2. ccDict[id] = [name, rarity, faceUrl]
  const ccDict = {};
  for (const c of cnCcs) {
    ccDict[String(c.id)] = [c.name, c.rarity, c.face];
  }
  for (const c of jpCcs) {
    const cid = String(c.id);
    if (!ccDict[cid]) {
      ccDict[cid] = [c.name, c.rarity, c.face];
    }
  }

  // 3. itemDict[id] = [name, icon, type]
  const itemDict = {};
  for (const it of cnItems) {
    if (shouldIncludeItem(it)) {
      itemDict[String(it.id)] = [it.name, it.icon, it.type];
    }
  }
  for (const it of jpItems) {
    const iid = String(it.id);
    if (!itemDict[iid] && shouldIncludeItem(it)) {
      itemDict[iid] = [it.name, it.icon, it.type];
    }
  }

  // 4. equipDict[id] = [name, rarity, shortFaceOrFullUrl, isBond]
  const equipDict = {};
  const CN_FACE_PREFIX = 'https://static.atlasacademy.io/CN/Faces/';
  const addEquip = (eq, stripCnPrefix) => {
    const sid = String(eq.id);
    if (equipDict[sid]) return;
    const isBond = eq.flag === 'svtEquipFriendShip' || (eq.flags || []).includes('svtEquipFriendShip');
    if (eq.rarity >= 4 || isBond || CORE_CE_IDS.has(sid)) {
      const shortFace = (stripCnPrefix && typeof eq.face === 'string' && eq.face.startsWith(CN_FACE_PREFIX))
        ? eq.face.slice(CN_FACE_PREFIX.length)
        : (eq.face || '');
      equipDict[sid] = [eq.name, eq.rarity, shortFace, isBond ? 1 : 0];
    }
  };
  for (const eq of cnEquips) addEquip(eq, true);
  for (const eq of jpEquips) addEquip(eq, false);

  // 5. mysticDict[id] = [name, icon]
  const mysticDict = {};
  for (const mc of cnMysticCodes) {
    mysticDict[String(mc.id)] = [mc.name, mc.item?.male || mc.item?.female || ''];
  }
  for (const mc of jpMysticCodes) {
    const mid = String(mc.id);
    if (!mysticDict[mid]) {
      mysticDict[mid] = [mc.name, mc.item?.male || mc.item?.female || ''];
    }
  }

  // 6. classBoardDict[boardId]
  const classBoardDict = {};
  for (const b of cnClassBoards) {
    classBoardDict[String(b.id)] = buildClassBoardEntry(b);
  }
  for (const b of jpClassBoards) {
    const bid = String(b.id);
    if (!classBoardDict[bid]) {
      classBoardDict[bid] = buildClassBoardEntry(b);
    }
  }

  // 7. eventDict[eventId]
  const eventDict = {};
  for (const ev of cnEvents) {
    if (ev && ev.id && ev.name) {
      eventDict[String(ev.id)] = String(ev.name).replace(/\s*\r?\n\s*/g, ' ').trim();
    }
  }
  for (const ev of jpEvents) {
    if (ev && ev.id && ev.name && !eventDict[String(ev.id)]) {
      eventDict[String(ev.id)] = String(ev.name).replace(/\s*\r?\n\s*/g, ' ').trim();
    }
  }

  const out = {
    updatedAt: new Date().toISOString().slice(0, 19),
    sources: ['CN', 'JP'],
    cnSvtCount: cnSvts.length,
    jpOnlySvtCount,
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
      `Saved FGO CN+JP metadata (${out.svtCount} servants [${out.cnSvtCount} CN + ${out.jpOnlySvtCount} JP future], ` +
      `${out.itemCount} items, ${out.ccCount} CCs, ${out.equipCount} CEs, ${out.mysticCount} mystic codes, ` +
      `${out.classBoardCount} class boards, ${out.eventCount} events) to ${OUT_FILE} ` +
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

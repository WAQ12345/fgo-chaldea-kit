/**
 * Sync FGO CN metadata from Atlas Academy API into data/fgo/metadata.json (optional offline cache).
 * Usage: node data/fgo/sync.mjs
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_FILE = path.join(__dirname, 'metadata.json');

async function main() {
  console.log('Fetching Atlas Academy CN metadata...');
  const [svts, items, ccs] = await Promise.all([
    fetch('https://api.atlasacademy.io/export/CN/basic_servant.json').then(r => r.json()),
    fetch('https://api.atlasacademy.io/export/CN/nice_item.json').then(r => r.json()),
    fetch('https://api.atlasacademy.io/export/CN/basic_command_code.json').then(r => r.json()),
  ]);

  const svtDict = {};
  for (const s of svts) svtDict[String(s.id)] = [s.name, s.rarity, s.className, s.face, s.collectionNo];

  const ccDict = {};
  for (const c of ccs) ccDict[String(c.id)] = [c.name, c.rarity, c.face];

  const itemDict = {};
  for (const it of items) {
    const idNum = Number(it.id);
    if (
      (idNum >= 6500 && idNum < 6600) ||
      (idNum >= 6001 && idNum <= 6207) ||
      (idNum >= 50 && idNum <= 75) ||
      (idNum >= 100 && idNum <= 105) ||
      (idNum >= 2000 && idNum <= 2110) ||
      [16, 46, 48, 1000, 4001, 5000, 5001, 5002, 5003, 6999, 7998, 7999, 94137703].includes(idNum) ||
      /圣杯|传承结晶|梦火|果实|呼符|纯净棱镜|巡灵之叶|星光之砂|火炬|星冠结晶|兽之足迹|纹章/.test(it.name)
    ) {
      itemDict[String(it.id)] = [it.name, it.icon, it.type];
    }
  }

  const out = {
    updatedAt: new Date().toISOString().slice(0, 19),
    svtCount: Object.keys(svtDict).length,
    itemCount: Object.keys(itemDict).length,
    ccCount: Object.keys(ccDict).length,
    svtDict,
    itemDict,
    ccDict,
  };
  fs.writeFileSync(OUT_FILE, JSON.stringify(out), 'utf8');
  console.log(`Saved FGO metadata (${out.svtCount} servants, ${out.itemCount} items, ${out.ccCount} CCs) to ${OUT_FILE}`);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});

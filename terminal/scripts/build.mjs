/**
 * Modular Compiler for FGO Chaldea Kit Offline Terminal (PWA + Single-File index.html)
 * Compiles terminal/src/{template.html, styles/*, js/*} + data/metadata.json -> terminal/index.html
 * Usage:
 *   node terminal/scripts/build.mjs            (uses cached data/metadata.json or syncs if missing)
 *   node terminal/scripts/build.mjs --sync     (force refresh Atlas Academy CN metadata)
 *   node terminal/scripts/build.mjs --input <toplogin.json>  (optional custom local build)
 */
import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import { fileURLToPath } from 'url';
import { syncMetadata } from '../../data/sync.mjs';
import { parseToploginRaw } from '../src/js/parser.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TERMINAL_DIR = path.resolve(__dirname, '..');
const SRC_DIR = path.join(TERMINAL_DIR, 'src');
const OUT_HTML = parseInputArg() ? path.resolve(TERMINAL_DIR,'../dist/private/index.html') : path.join(TERMINAL_DIR,'index.html');
const ICONS_DIR = path.join(TERMINAL_DIR, 'icons');
const META_CACHE = path.resolve(__dirname, '../../data/metadata.json');

const CSS_FILES = [
  'styles/themes.css',
  'styles/layout.css',
  'styles/mobile.css',
  'styles/observatory.css',
];

const JS_FILES = [
  'js/state.js',
  'js/themes.js',
  'js/parser.js',
  'js/storage.js',
  'js/render_overview.js',
  'js/render_servants.js',
  'js/render_classscore.js',
  'js/render_materials.js',
  'js/render_planner.js',
  'js/render_diff.js',
  'js/render_mining.js',
  'js/export_card.js',
  'js/pwa.js',
  'js/app.js',
];

const DEMO_TOPLOGIN = {
  captured_at: '2026-12-25T12:00:00',
  host: 'demo.chaldea.local',
  data: {
    cache: {
      replaced: {
        userGame: [{
          name: 'Demo Master', friendCode: '000000000', lv: 150, qp: 500000000,
          freeStone: 300, chargeStone: 0, stone: 300, mana: 5000, rarePri: 10,
          actMax: 142, appVer: 'Demo', svtKeep: 500
        }],
        userLogin: [{ totalLoginCount: 365, seqLoginCount: 30 }],
        tblUserGame: [{ friendPoint: 200000 }],
        userSvt: [
          { id: 1, svtId: 100100, lv: 90, limitCount: 4, skillLv1: 10, skillLv2: 10, skillLv3: 10, treasureDeviceLv1: 1, adjustAtk: 1000, adjustHp: 1000 },
          { id: 2, svtId: 504500, lv: 90, limitCount: 4, skillLv1: 10, skillLv2: 10, skillLv3: 10, treasureDeviceLv1: 1, adjustAtk: 1000, adjustHp: 1000 },
          { id: 3, svtId: 800100, lv: 80, limitCount: 4, skillLv1: 10, skillLv2: 10, skillLv3: 10, treasureDeviceLv1: 3, adjustAtk: 1000, adjustHp: 1000 }
        ],
        userItem: [
          { itemId: 100, num: 50 }, { itemId: 101, num: 30 }, { itemId: 4001, num: 10 },
          { itemId: 7999, num: 5 }, { itemId: 6999, num: 12 }, { itemId: 50, num: 1500 }
        ],
        userClassBoardSquare: [
          { classBoardBaseId: 1, classBoardSquareIds: [1, 2, 3, 4, 5], classBoardUnlockSquareIds: [63] }
        ]
      },
      updated: {}
    }
  }
};

function parseInputArg() {
  const idx = process.argv.indexOf('--input');
  return (idx !== -1 && process.argv[idx + 1]) ? path.resolve(process.argv[idx + 1]) : null;
}

// Pure Node PNG generator for crisp Chaldea PWA icons (zero external dependencies)
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const t = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
  return Buffer.concat([len, t, data, crc]);
}

function generateChaldeaIconPng(size, outPath) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  const cx = size / 2;
  const cy = size / 2;
  const rOuter = size * 0.42;
  const rRing = size * 0.34;
  const rGlobe = size * 0.17;
  const pad = size * 0.04;
  const cornerR = size * 0.20;

  for (let y = 0; y < size; y++) {
    const rowOff = y * (size * 4 + 1);
    raw[rowOff] = 0; // filter None
    for (let x = 0; x < size; x++) {
      const px = rowOff + 1 + x * 4;
      // Rounded square mask
      const rx = Math.max(0, Math.abs(x - cx) - (cx - pad - cornerR));
      const ry = Math.max(0, Math.abs(y - cy) - (cy - pad - cornerR));
      const inBox = (rx * rx + ry * ry) <= (cornerR * cornerR);
      if (!inBox) {
        raw[px] = 0; raw[px + 1] = 0; raw[px + 2] = 0; raw[px + 3] = 0;
        continue;
      }

      const dx = x - cx;
      const dy = y - cy;
      const dist = Math.hypot(dx, dy);

      // Deep Chaldea navy background gradient
      let r = 8 + Math.round((1 - dist / size) * 14);
      let g = 20 + Math.round((1 - dist / size) * 26);
      let b = 44 + Math.round((1 - dist / size) * 46);

      // Gold border ring
      if (Math.abs(dist - rRing) < size * 0.018) {
        r = 232; g = 196; b = 104;
      }
      // Tilted orbit ellipses
      const a1 = -28 * Math.PI / 180;
      const x1 = dx * Math.cos(a1) - dy * Math.sin(a1);
      const y1 = dx * Math.sin(a1) + dy * Math.cos(a1);
      const e1 = Math.abs(Math.hypot(x1 / (size * 0.36), y1 / (size * 0.12)) - 1);
      if (e1 < 0.065) { r = 232; g = 196; b = 104; }

      const a2 = 32 * Math.PI / 180;
      const x2 = dx * Math.cos(a2) - dy * Math.sin(a2);
      const y2 = dx * Math.sin(a2) + dy * Math.cos(a2);
      const e2 = Math.abs(Math.hypot(x2 / (size * 0.33), y2 / (size * 0.11)) - 1);
      if (e2 < 0.065) { r = 92; g = 225; b = 255; }

      // Blue Chaldea globe
      if (dist < rGlobe) {
        const t = 1 - dist / rGlobe;
        r = Math.round(24 + t * 90);
        g = Math.round(135 + t * 95);
        b = Math.round(225 + t * 30);
      }
      // 4-point white star
      const adx = Math.abs(dx), ady = Math.abs(dy);
      if ((adx < size * 0.24 && ady < size * 0.025 * (1 - adx / (size * 0.25))) ||
          (ady < size * 0.24 && adx < size * 0.025 * (1 - ady / (size * 0.25)))) {
        r = 255; g = 255; b = 255;
      }
      // Outer gold frame accent
      if (dist > rOuter && (rx * rx + ry * ry) > (cornerR - size * 0.025) ** 2) {
        r = 232; g = 196; b = 104;
      }

      raw[px] = r; raw[px + 1] = g; raw[px + 2] = b; raw[px + 3] = 255;
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const idat = zlib.deflateSync(raw, { level: 9 });
  const png = Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, png);
}

async function loadMetadata() {
  const forceSync = process.argv.includes('--sync');
  if (!forceSync && fs.existsSync(META_CACHE)) {
    const cached = JSON.parse(fs.readFileSync(META_CACHE, 'utf8'));
    if (cached && cached.svtDict && cached.classBoardDict && cached.eventDict) {
      console.log(`Loaded cached Atlas Academy metadata (${cached.svtCount} servants, ${cached.classBoardCount} class boards, ${cached.eventCount || Object.keys(cached.eventDict).length} events, updated ${cached.updatedAt})`);
      return cached;
    }
  }
  try {
    return await syncMetadata({ save: true });
  } catch (err) {
    if (fs.existsSync(META_CACHE)) {
      console.warn('Online sync failed, falling back to cached data/metadata.json:', err.message);
      return JSON.parse(fs.readFileSync(META_CACHE, 'utf8'));
    }
    throw err;
  }
}

async function main() {
  const meta = await loadMetadata();
  const svtDict = meta.svtDict || {};
  const itemDict = meta.itemDict || {};
  const ccDict = meta.ccDict || {};
  const equipDict = meta.equipDict || {};
  const mysticDict = meta.mysticDict || {};
  const classBoardDict = meta.classBoardDict || {};
  const eventDict = meta.eventDict || {};

  const inputPath = parseInputArg();
  const raw = inputPath ? JSON.parse(fs.readFileSync(inputPath, 'utf8')) : DEMO_TOPLOGIN;
  const snapshot = parseToploginRaw(raw, { svtDict, itemDict, ccDict, equipDict, mysticDict });
  const cardDict = {};

  // Ensure PWA PNG icons exist
  const icon192 = path.join(ICONS_DIR, 'icon-192.png');
  const icon512 = path.join(ICONS_DIR, 'icon-512.png');
  if (!fs.existsSync(icon192)) generateChaldeaIconPng(192, icon192);
  if (!fs.existsSync(icon512)) generateChaldeaIconPng(512, icon512);

  // Assemble single-file HTML from modular src/
  const template = fs.readFileSync(path.join(SRC_DIR, 'template.html'), 'utf8');
  const cssBundle = CSS_FILES.map(f => fs.readFileSync(path.join(SRC_DIR, f), 'utf8')).join('\n\n');
  const jsBundle = JS_FILES.map(f => {
    const code = fs.readFileSync(path.join(SRC_DIR, f), 'utf8');
    return code.replace(/^export\s+(?=(?:async\s+)?function\s+|const\s+|let\s+|class\s+)/gm, '');
  }).join('\n\n');

  const safeJson = obj => JSON.stringify(obj).replace(/<\//g, '<\\/');
  const dataBlock = [
    `const SVT_DICT = ${safeJson(svtDict)};`,
    `const ITEM_DICT = ${safeJson(itemDict)};`,
    `const CC_DICT = ${safeJson(ccDict)};`,
    `const EQUIP_DICT = ${safeJson(equipDict)};`,
    `const MYSTIC_DICT = ${safeJson(mysticDict)};`,
    `const CLASS_BOARD_DICT = ${safeJson(classBoardDict)};`,
    `const EVENT_DICT = ${safeJson(eventDict)};`,
    `const CARD_DICT = ${safeJson(cardDict)};`,
    `let SNAPSHOT = ${safeJson(snapshot)};`,
  ].join('\n');

  const html = template
    .replace('/*__STYLES__*/', () => cssBundle)
    .replace('/*__DATA__*/', () => dataBlock)
    .replace('/*__SCRIPTS__*/', () => jsBundle);

  fs.mkdirSync(path.dirname(OUT_HTML), { recursive: true });
  fs.writeFileSync(OUT_HTML, html, 'utf8');
  console.log(`Built ${OUT_HTML} (${(Buffer.byteLength(html, 'utf8') / 1024).toFixed(1)} KB)`);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});

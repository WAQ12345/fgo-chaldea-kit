/**
 * Automated T1 Verification Suite for FGO Chaldea Kit Offline Terminal
 * Usage: node terminal/scripts/test_terminal.mjs
 */
import assert from 'assert';
import fs from 'fs';
import path from 'path';
import vm from 'vm';
import { execSync } from 'child_process';
import { fileURLToPath } from 'url';
import {
  parseToploginRaw,
  desensitizeToplogin,
  exportChaldeaFormat,
  computeSnapshotDiff,
  analyzeClassBoardMissing,
} from '../src/js/parser.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '../..');
const OUT_HTML = path.join(REPO_ROOT, 'terminal/index.html');
const META_FILE = path.join(REPO_ROOT, 'data/metadata.json');
const CAPTURE_DIR = path.join(REPO_ROOT, 'capture/output/fgo');

let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed += 1;
    console.log(`  [PASS] ${name}`);
  } catch (err) {
    console.error(`  [FAIL] ${name}`);
    console.error(err);
    process.exitCode = 1;
  }
}

console.log('Running FGO Chaldea Kit Terminal T1 Verification Suite...\n');

// 1. Build check
test('build.mjs compiles terminal/index.html cleanly with 0 errors', () => {
  execSync('node terminal/scripts/build.mjs', { cwd: REPO_ROOT, stdio: 'pipe' });
  assert.ok(fs.existsSync(OUT_HTML), 'terminal/index.html should exist');
  const html = fs.readFileSync(OUT_HTML, 'utf8');
  assert.ok(html.includes('Demo Master'), 'Default snapshot must be Demo Master');
  assert.ok(!html.includes('fonts.googleapis.com'), 'Must have zero render-blocking Google Fonts');
  for (const theme of ['avalon-light', 'ivory-warm', 'sheba-dark', 'crimson-alter']) {
    assert.ok(html.includes(`[data-theme="${theme}"]`), `Missing theme ${theme}`);
  }
  assert.ok(html.includes('manifest.json'), 'Missing PWA manifest link');
  assert.ok(fs.existsSync(path.join(REPO_ROOT, 'terminal/manifest.json')), 'manifest.json missing');
  assert.ok(fs.existsSync(path.join(REPO_ROOT, 'terminal/sw.js')), 'sw.js missing');
  assert.ok(fs.existsSync(path.join(REPO_ROOT, 'terminal/icons/icon-192.png')), 'icon-192.png missing');
  assert.ok(fs.existsSync(path.join(REPO_ROOT, 'terminal/icons/icon-512.png')), 'icon-512.png missing');

  // Verify embedded inline script has zero JS syntax errors
  const match = html.match(/<script>([\s\S]*?)<\/script>/);
  assert.ok(match, 'Inline <script> not found');
  new vm.Script(match[1]);
});

const meta = JSON.parse(fs.readFileSync(META_FILE, 'utf8'));
const dicts = {
  svtDict: meta.svtDict,
  itemDict: meta.itemDict,
  ccDict: meta.ccDict,
  equipDict: meta.equipDict,
  mysticDict: meta.mysticDict,
};

// No personal capture directory is inspected unless explicitly requested.
function sample(day) {
  return {captured_at: '2026-12-0' + day + 'T10:00:00', data: {cache: {replaced: {
    userGame: [{name: 'Demo Master', friendCode: '000000000', stone: 100 + day, lv: 101}],
    userSvt: Object.keys(meta.svtDict).slice(0, 60).map((svtId,i) => ({id: i+1, svtId, lv: 80})),
    userItem: Object.keys(meta.itemDict).slice(0, 24).map(itemId => ({itemId, num: 5})),
    userClassBoardSquare: [{classBoardBaseId: 1, classBoardSquareIds: [1,2], classBoardUnlockSquareIds: [63]}],
  }}}};
}
const privateRun = process.argv.includes('--private');
const files = privateRun ? fs.readdirSync(CAPTURE_DIR).filter(f => /^toplogin_.*\.json$/.test(f)).sort() : ['1','2'];
const parsedSnapshots = [];
let firstRaw = null;
test('Parse ' + files.length + (privateRun ? ' private' : ' synthetic') + ' snapshots', () => {
  assert.ok(files.length >= 2, 'Need two snapshots');
  for (const f of files) {
    const rawObj = privateRun ? JSON.parse(fs.readFileSync(path.join(CAPTURE_DIR, f),'utf8')) : sample(Number(f));
    if (!firstRaw) firstRaw = rawObj;
    const snap = parseToploginRaw(rawObj, dicts);
    assert.ok(snap.master.name.length > 0, `Master name missing in ${f}`);
    assert.ok(snap.servants.length > 50, `Expected >50 servants in ${f}, got ${snap.servants.length}`);
    assert.ok(snap.classBoards.length > 0, `Expected classBoards in ${f}`);
    assert.ok(Array.isArray(snap.classBoards[0].sqIds), 'sqIds array must be preserved');
    assert.ok(Array.isArray(snap.classBoards[0].lkIds), 'lkIds array must be preserved');
    parsedSnapshots.push({ file: f, snap });
  }
});

// 3. Base64 decode input test
test('Base64-encoded toplogin payload decodes and parses accurately', () => {
  const minimal = {
    data: { cache: { replaced: { userGame: [{ name: 'B64Master', friendCode: '123456789', lv: 140, qp: 1000, stone: 90 }] } } }
  };
  const b64 = Buffer.from(JSON.stringify(minimal), 'utf8').toString('base64');
  const snap = parseToploginRaw(b64, dicts);
  assert.strictEqual(snap.master.name, 'B64Master');
  assert.strictEqual(snap.master.friendCode, '123456789');
  assert.strictEqual(snap.master.stone, 90);
});

// 4. Desensitized JSON export test
test('Desensitized JSON strips authKey/secretKey/sign/userId and preserves friendCode', () => {
  const sample = JSON.parse(JSON.stringify(firstRaw));
  sample.authKey = 'SECRET_AUTH_KEY';
  sample.secretKey = 'SECRET_KEY_123';
  sample.sign = 'DEAD_BEEF_SIGN';
  const clean = desensitizeToplogin(sample);
  const str = JSON.stringify(clean);
  for (const forbidden of ['"authKey"', '"secretKey"', '"sign"', '"userId"', '"usk"', '"md5key"']) {
    assert.ok(!str.includes(forbidden), `Desensitized output still contains ${forbidden}`);
  }
  const cleanUg = clean?.data?.cache?.replaced?.userGame?.[0];
  assert.ok(cleanUg && String(cleanUg.friendCode).length >= 9, 'friendCode must be preserved');
});

// 5. Chaldea format export test
test('Chaldea-compatible JSON export produces valid servant/item/classScore structure', () => {
  const out = exportChaldeaFormat(parsedSnapshots[parsedSnapshots.length - 1].snap);
  assert.strictEqual(out.format, 'chaldea-kit-compatible-v1');
  assert.ok(Object.keys(out.servants).length > 50);
  assert.ok(Object.keys(out.items).length > 10);
});

// 6. Snapshot Diff test between oldest and newest snapshots
test('Snapshot diff between oldest and newest toplogin_*.json produces structured deltas', () => {
  assert.ok(parsedSnapshots.length >= 2, 'Need at least 2 snapshots for diff');
  const oldest = parsedSnapshots[0].snap;
  const newest = parsedSnapshots[parsedSnapshots.length - 1].snap;
  const diff = computeSnapshotDiff(oldest, newest, dicts);
  assert.strictEqual(typeof diff.kpiDeltas.stone, 'number');
  assert.strictEqual(typeof diff.kpiDeltas.qp, 'number');
  const hasAnyDelta =
    diff.kpiDeltas.stone !== 0 ||
    diff.kpiDeltas.qp !== 0 ||
    diff.kpiDeltas.totalLogin !== 0 ||
    diff.materialDeltas.length > 0 ||
    diff.bondUpgrades.length > 0 ||
    diff.newServants.length > 0;
  assert.ok(hasAnyDelta, 'Expected non-empty structured deltas between oldest and newest snapshots');
});

// 7. Class Score missing-node pinpoint test
test('Class Score analyzer extracts exact unlocked & missing node IDs + costs', () => {
  const mockBoard = { id: 1, sq: 60, lk: 9, sqIds: Array.from({ length: 60 }, (_, i) => i + 1), lkIds: [63, 64, 65, 66, 67, 68, 69, 70, 71] };
  const res = analyzeClassBoardMissing(1, mockBoard, meta.classBoardDict);
  assert.strictEqual(res.totalCount, 72, 'Base class board should have 72 actionable nodes (62 signs + 10 locks)');
  assert.strictEqual(res.unlockedCount, 69);
  assert.strictEqual(res.missingNodes.length, 3);
  const missingIds = res.missingNodes.map(n => n.id).sort((a, b) => a - b);
  assert.deepStrictEqual(missingIds, [61, 62, 72]);
  assert.ok(res.hasCoords, 'Expected Atlas Academy coordinates to be loaded');
});



test('Mobile archive reads only the latest usable response, never request fields', () => {
  const har = {log:{entries:[
    {response:{status:200,content:{text:JSON.stringify(sample(1))}}},
    {request:{headers:[{name:'Authorization',value:'private'}]},response:{status:200,content:{encoding:'base64',text:Buffer.from(JSON.stringify(sample(2))).toString('base64')}}},
    {response:{status:500,content:{text:JSON.stringify(sample(1))}}},
    {response:{status:200,content:{text:'invalid'}}}
  ]}};
  const snap = parseToploginRaw(JSON.stringify(har), dicts);
  assert.equal(snap.master.stone,102);
  assert.ok(!JSON.stringify(desensitizeToplogin(har)).includes('private'));
  assert.throws(()=>parseToploginRaw({log:{entries:[]}}),/HAR/);
  assert.deepEqual(desensitizeToplogin({user:{Access_Token:'x',password:'y',friendCode:'000000000'}}),{user:{friendCode:'000000000'}});
});
console.log(`Passed ${passed} tests.`);

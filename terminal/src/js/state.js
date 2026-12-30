// ==================== GLOBAL STATE & CONSTANTS ====================
const APPEND_SHORT = ['追1·追击', '追2·装填', '追3·适性', '追4·特击', '追5·减CD'];
const CARD_META = {
  '3': { cls: 'quick', label: 'QUICK' },
  '1': { cls: 'arts', label: 'ARTS' },
  '2': { cls: 'buster', label: 'BUSTER' },
};

const CLASS_CN = {
  saber: '剑士', archer: '弓兵', lancer: '枪兵', rider: '骑兵',
  caster: '魔术师', assassin: '暗匿者', berserker: '狂战士',
  shielder: '盾兵', ruler: '裁定者', alterEgo: '他人格',
  avenger: '复仇者', moonCancer: '月之癌', foreigner: '降临者',
  pretender: '伪装者', beast: '兽', beastEresh: '兽(艾蕾)', beastVII: '兽Ⅶ', unBeastOlgaMarie: 'U-兽'
};

const SUPPORT_CLASS_NAMES = ['全职阶', '剑士', '弓兵', '枪兵', '骑兵', '魔术师', '暗匿者', '狂战士', '额外职阶'];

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

const CORE_CE_META = [
  { id: '9400480', name: '黑之圣杯', tag: '核心输出' },
  { id: '9400340', name: '万华镜 (宝石翁)', tag: '80/100NP' },
  { id: '9405320', name: '魔道元帅', tag: '80/100NP' },
  { id: '9400280', name: '虚数魔术', tag: '60/75NP' },
  { id: '9400650', name: '2030年的碎片', tag: '每回合产星' },
  { id: '9401970', name: '迦勒底午餐时光', tag: '羁绊+10%' },
  { id: '9403520', name: '迦勒底午茶时光', tag: '助战羁绊+15%' },
  { id: '9403690', name: '贝拉·丽莎', tag: '助战QP+15%' },
  { id: '9400780', name: '蒙娜丽莎', tag: 'QP+10%' },
  { id: '9403990', name: '名侦探芙尔摩斯', tag: '羁绊&QP+5%' },
  { id: '9401850', name: '苍玉之魔法少女', tag: '黄金律NP' },
  { id: '9406510', name: '逆堕之泥雨', tag: '高难核心' },
];

const STORAGE_KEY_GRAILS = 'chaldea_grail_queue_v1';
const STORAGE_KEY_BONDS = 'chaldea_bond_checks_v1';
const STORAGE_KEY_CLAIRVOYANCE = 'chaldea_clairvoyance_v1';
const MAT_PLAN_KEY = 'chaldea_mat_plan_v1';

let ACTIVE_TAB = 'overview';
let TAB_DIRTY = {
  overview: true, servants: true, enhancement: true,
  classboard: true, materials: true, planners: true,
  diff: true, mining: true
};

// Pre-merged servant metadata index rebuilt once per snapshot load
let SVT_INDEX = [];
let CURRENT_RAW_TOPLOGIN = null;
let SNAPSHOT_HISTORY = []; // [{ id, label, capturedAt, masterName, snapshot }]
let SELECTED_BOARD_ID = 1;
let activeQuickFilter = 'all';
let activeMatFilter = 'all';
let cmdCardFilterMode = 'all';
let bondQueueMode = 'high';

let grailQueue = (() => {
  try { return JSON.parse(localStorage.getItem(STORAGE_KEY_GRAILS) || '[]'); } catch { return []; }
})();
let bondCheckedSet = new Set((() => {
  try { return JSON.parse(localStorage.getItem(STORAGE_KEY_BONDS) || '[]'); } catch { return []; }
})());
let clairvoyanceQueue = (() => {
  try { return JSON.parse(localStorage.getItem(STORAGE_KEY_CLAIRVOYANCE) || '[]'); } catch { return []; }
})();

const fmt = n => Number(n || 0).toLocaleString('zh-CN');

function getItemNum(id, snap = SNAPSHOT) {
  const f = (snap?.items || []).find(x => x.id === String(id));
  return f ? f.num : 0;
}

function getSvtInfo(id) {
  const d = SVT_DICT[String(id)];
  return d
    ? { name: d[0], rarity: d[1], cls: d[2], face: d[3], colNo: d[4] }
    : { name: '未知#' + id, rarity: 0, cls: 'unknown', face: '', colNo: 0 };
}

function getEquipInfo(id) {
  const d = EQUIP_DICT[String(id)];
  if (!d) return { name: '礼装#' + id, rarity: 0, face: '', isBond: 0 };
  const face = d[2]
    ? (d[2].startsWith('http') ? d[2] : 'https://static.atlasacademy.io/CN/Faces/' + d[2])
    : '';
  return { name: d[0], rarity: d[1], face, isBond: d[3] || 0 };
}

function getEventName(id) {
  const raw = (typeof EVENT_DICT !== 'undefined' && EVENT_DICT[String(id)]) || '';
  return raw ? raw : `柱子战活动 #${id}`;
}

function rebuildSvtIndex() {
  SVT_INDEX = (SNAPSHOT.servants || []).map(s => {
    const info = getSvtInfo(s.id);
    return {
      ...s,
      info,
      _search: (info.name + ' ' + s.id + ' ' + (CLASS_CN[info.cls] || info.cls)).toLowerCase()
    };
  });
}

function debounce(fn, delay = 180) {
  let timer = null;
  return function (...args) {
    clearTimeout(timer);
    timer = setTimeout(() => fn.apply(this, args), delay);
  };
}

function classCrestDataUri(cls) {
  const label = (CLASS_CN[cls] || cls || '?').slice(0, 2);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="10" fill="#172a4a"/><circle cx="32" cy="32" r="22" fill="none" stroke="#d4af5a" stroke-width="2"/><text x="32" y="37" text-anchor="middle" fill="#f5da8c" font-size="16" font-weight="700" font-family="sans-serif">${label}</text></svg>`;
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}

function showToast(msg, ms = 3600) {
  const el = document.getElementById('toastBanner');
  if (!el) return;
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(el._timer);
  el._timer = setTimeout(() => el.classList.remove('show'), ms);
}

function openModal(id) {
  const el = document.getElementById(id);
  if (el) el.classList.add('show');
}
function closeModal(id) {
  const el = document.getElementById(id);
  if (el) el.classList.remove('show');
}

function savePlans() {
  try {
    localStorage.setItem(STORAGE_KEY_GRAILS, JSON.stringify(grailQueue));
    localStorage.setItem(STORAGE_KEY_BONDS, JSON.stringify([...bondCheckedSet]));
    localStorage.setItem(STORAGE_KEY_CLAIRVOYANCE, JSON.stringify(clairvoyanceQueue));
  } catch {}
}

function calcStockPulls(useBonus = true, snap = SNAPSHOT) {
  const sq = snap?.master?.stone || 0;
  const tk = getItemNum(4001, snap);
  if (!useBonus) return Math.floor(sq / 3) + tk;
  return Math.floor(sq / 30) * 11 + Math.floor((sq % 30) / 3) + Math.floor(tk / 10) * 11 + (tk % 10);
}

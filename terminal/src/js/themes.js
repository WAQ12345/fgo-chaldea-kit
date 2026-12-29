// ==================== 4-THEME SKIN MANAGER ====================
const THEME_STORAGE_KEY = 'chaldea_theme_v2';
const THEME_META_COLORS = {
  'avalon-light': '#eef3fa',
  'ivory-warm': '#f4efe6',
  'sheba-dark': '#040812',
  'crimson-alter': '#0b070c',
};

function applyTheme(themeId, persist = true) {
  const valid = THEME_META_COLORS[themeId] ? themeId : 'avalon-light';
  document.documentElement.setAttribute('data-theme', valid);
  const meta = document.getElementById('metaThemeColor');
  if (meta) meta.setAttribute('content', THEME_META_COLORS[valid]);
  document.querySelectorAll('#themeSwitcher .theme-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.themeId === valid);
  });
  const cardSel = document.getElementById('cardThemeSelect');
  if (cardSel) cardSel.value = valid;
  if (persist) {
    try { localStorage.setItem(THEME_STORAGE_KEY, valid); } catch {}
  }
}

function initThemeSwitcher() {
  let saved = 'avalon-light';
  try { saved = localStorage.getItem(THEME_STORAGE_KEY) || 'avalon-light'; } catch {}
  applyTheme(saved, false);
  document.querySelectorAll('#themeSwitcher .theme-btn').forEach(btn => {
    btn.addEventListener('click', () => applyTheme(btn.dataset.themeId, true));
  });
}

// ==================== MAIN APP CONTROLLER (LAZY TAB RENDERING) ====================
function updateTabBadges() {
  const svts = SVT_INDEX;
  const tbS = document.getElementById('tbServants');
  const tbE = document.getElementById('tbEnh');
  const tbB = document.getElementById('tbBoards');
  if (tbS) tbS.textContent = svts.length;
  if (tbE) tbE.textContent = svts.filter(s => (s.appends || []).some(v => v > 0) || s.pawSum > 0 || s.codeCount > 0).length;
  if (tbB) tbB.textContent = (SNAPSHOT.classBoards || []).length + '/18';
}

function renderActiveTab(force = false) {
  if (!force && !TAB_DIRTY[ACTIVE_TAB]) return;
  if (ACTIVE_TAB === 'overview') renderOverview();
  else if (ACTIVE_TAB === 'servants') { populateClassSelect(); renderServantGrid(); }
  else if (ACTIVE_TAB === 'enhancement') renderEnhancement();
  else if (ACTIVE_TAB === 'classboard') renderClassBoards();
  else if (ACTIVE_TAB === 'materials') renderMaterials();
  else if (ACTIVE_TAB === 'planners') renderPlannersTab();
  else if (ACTIVE_TAB === 'diff') renderDiffView();
  else if (ACTIVE_TAB === 'mining') renderMining();
  TAB_DIRTY[ACTIVE_TAB] = false;
}

function switchTab(tabId, updateHash = true) {
  const valid = document.getElementById('tab-' + tabId);
  if (!valid) return;
  ACTIVE_TAB = tabId;
  document.body.classList.toggle('subpage', tabId !== 'overview');
  if (updateHash) window.scrollTo(0,0);
  document.querySelectorAll('.nav-tab').forEach(b => b.classList.toggle('active', b.dataset.tab === tabId));
  document.querySelectorAll('.mb-nav-btn').forEach(b => b.classList.toggle('active', b.dataset.tab === tabId));
  document.querySelectorAll('.tab-panel').forEach(p => p.classList.toggle('active', p.id === 'tab-' + tabId));
  document.getElementById('moreNav').classList.toggle('active', ['diff','planners','enhancement','mining'].includes(tabId));
  if (updateHash) history.replaceState(null, '', '#' + tabId);
  renderActiveTab(false);
}

function onSnapshotChanged() {
  rebuildSvtIndex();
  Object.keys(TAB_DIRTY).forEach(k => { TAB_DIRTY[k] = true; });
  updateTabBadges();
  renderHeader();
  renderActiveTab(true);
}

function bindEvents() {
  window.addEventListener('keydown', e=>{
    if(e.key==='Escape') document.querySelectorAll('.modal-backdrop.show').forEach(el=>closeModal(el.id));
  });
  // Desktop & Mobile Tabs
  document.querySelectorAll('.nav-tab, .mb-nav-btn[data-tab]').forEach(btn => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  // History switcher
  const histSel = document.getElementById('historySelect');
  if (histSel) {
    histSel.addEventListener('change', () => {
      const rec = SNAPSHOT_HISTORY.find(x => x.id === histSel.value);
      if (rec) {
        CURRENT_RAW_TOPLOGIN = rec.planning || null;
        SNAPSHOT = rec.snapshot;
        onSnapshotChanged();
        showToast(`✦ 已切换快照：${rec.label}`);
      }
    });
  }

  // Servant filters with 180ms debounce on search
  const debouncedServantRender = debounce(() => renderServantGrid(), 180);
  const svtSearch = document.getElementById('svtSearch');
  if (svtSearch) svtSearch.addEventListener('input', debouncedServantRender);
  ['svtRarity', 'svtClass', 'svtSort'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.addEventListener('change', renderServantGrid);
  });
  document.querySelectorAll('#svtQuickChips .chip').forEach(ch => {
    ch.addEventListener('click', () => {
      document.querySelectorAll('#svtQuickChips .chip').forEach(c => c.classList.remove('active'));
      ch.classList.add('active');
      activeQuickFilter = ch.dataset.q;
      renderServantGrid();
    });
  });
  document.querySelectorAll('#svtDensityGroup .chip').forEach(ch => {
    ch.addEventListener('click', () => {
      document.querySelectorAll('#svtDensityGroup .chip').forEach(c => c.classList.remove('active'));
      ch.classList.add('active');
      const grid = document.getElementById('svtGrid');
      if (grid) grid.classList.toggle('compact', ch.dataset.density === 'compact');
    });
  });

  // Enhancement filters
  document.querySelectorAll('#cmdCardFilter .chip').forEach(ch => {
    ch.addEventListener('click', () => {
      document.querySelectorAll('#cmdCardFilter .chip').forEach(c => c.classList.remove('active'));
      ch.classList.add('active');
      cmdCardFilterMode = ch.dataset.cf;
      renderEnhancement();
    });
  });
  const apSearch = document.getElementById('appendSearch');
  if (apSearch) apSearch.addEventListener('input', debounce(renderEnhancement, 180));
  const apSlot = document.getElementById('appendSlotFilter');
  if (apSlot) apSlot.addEventListener('change', renderEnhancement);

  // Materials filters
  document.querySelectorAll('#matFilterChips .chip').forEach(ch => {
    ch.addEventListener('click', () => {
      document.querySelectorAll('#matFilterChips .chip').forEach(c => c.classList.remove('active'));
      ch.classList.add('active');
      activeMatFilter = ch.dataset.mf;
      renderMaterials();
    });
  });
  const matSearch = document.getElementById('matSearch');
  if (matSearch) matSearch.addEventListener('input', debounce(renderMaterials, 180));
  ['matSort', 'matSafeLine'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.addEventListener('change', renderMaterials);
  });

  // Clairvoyance search
  const cvSearch = document.getElementById('cvSearch');
  if (cvSearch) cvSearch.addEventListener('input', debounce(populateClairvoyanceSelect, 180));

  // Bond queue filter
  document.querySelectorAll('#bondQueueFilter .chip').forEach(ch => {
    ch.addEventListener('click', () => {
      document.querySelectorAll('#bondQueueFilter .chip').forEach(c => c.classList.remove('active'));
      ch.classList.add('active');
      bondQueueMode = ch.dataset.bf;
      renderBondMining();
    });
  });

  // File inputs & Drag-and-Drop
  const jsonInput = document.getElementById('jsonFileInput');
  if (jsonInput) jsonInput.addEventListener('change', e => { handleImportedFiles(e.target.files); e.target.value = ''; });
  const diffInput = document.getElementById('diffFilesInput');
  if (diffInput) diffInput.addEventListener('change', e => { handleImportedFiles(e.target.files); e.target.value = ''; });

  window.addEventListener('dragover', e => { e.preventDefault(); document.getElementById('dropOverlay')?.classList.add('show'); });
  window.addEventListener('dragleave', e => { if (e.target.id === 'dropOverlay') document.getElementById('dropOverlay')?.classList.remove('show'); });
  window.addEventListener('drop', e => {
    e.preventDefault();
    document.getElementById('dropOverlay')?.classList.remove('show');
    if (e.dataTransfer?.files?.length) handleImportedFiles(e.dataTransfer.files);
  });
}

// Boot
initThemeSwitcher();
bindEvents();
const initHash = location.hash.replace('#', '');
if (initHash && document.getElementById('tab-' + initHash)) ACTIVE_TAB = initHash;
onSnapshotChanged();
switchTab(ACTIVE_TAB, false);
const historyReady = restorePersistedSnapshots();
historyReady.then(initLocalBridgeSync);
initPwa();

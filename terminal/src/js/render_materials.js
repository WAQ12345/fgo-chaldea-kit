// ==================== MATERIALS VAULT & AP LOTTERY SIMULATOR ====================
function loadMatPlan() {
  try {
    const raw = JSON.parse(localStorage.getItem(MAT_PLAN_KEY) || '{}');
    return raw && typeof raw === 'object' ? raw : {};
  } catch { return {}; }
}
function saveMatPlan(plan) {
  try { localStorage.setItem(MAT_PLAN_KEY, JSON.stringify(plan)); } catch {}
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
  const actMax = SNAPSHOT.master.actMax || 142;
  const gApp = getItemNum(100), sApp = getItemNum(101), bApp = getItemNum(102), blueApp = getItemNum(104), sap = getItemNum(103);
  const totalAp = gApp * actMax + sApp * Math.floor(actMax / 2) + bApp * 10 + blueApp * 40;
  const targetBoxes = Math.max(1, Number(document.getElementById('lottoTargetBoxes')?.value) || 100);
  const apPerBox = Math.max(60, Number(document.getElementById('lottoApPerBox')?.value) || 128);
  const estBoxes = Math.floor(totalAp / apPerBox);
  const needAp = targetBoxes * apPerBox;
  const needGoldApples = Math.ceil(needAp / actMax);
  const remainAp = totalAp - needAp;

  document.getElementById('apKpis').innerHTML = `
    <div class="kpi-box"><div class="k">黄金果实</div><div class="v">${fmt(gApp)}</div><div class="s">回复 ${actMax} AP/个</div></div>
    <div class="kpi-box"><div class="k">赤铜 / 青铜果实</div><div class="v">${fmt(bApp)} <span style="font-size:12px;color:var(--text-sub)">/ ${fmt(blueApp)}</span></div><div class="s">白银果实 ${sApp}</div></div>
    <div class="kpi-box"><div class="k">青铜树苗</div><div class="v">${fmt(sap)}</div><div class="s">可存溢出 AP 为蓝苹果</div></div>
    <div class="kpi-box"><div class="k">总折算 AP 储备</div><div class="v">${fmt(totalAp)}</div><div class="s">按 ${apPerBox} AP/池 约可刷 ${fmt(estBoxes)} 池</div></div>
  `;

  const simEl = document.getElementById('lottoSimResult');
  if (simEl) {
    simEl.innerHTML = remainAp >= 0
      ? `需 <b style="color:var(--gold-bright)">${fmt(needAp)} AP</b>（约 ${fmt(needGoldApples)} 金苹果）· <span style="color:var(--green)">余 ${fmt(remainAp)} AP</span>`
      : `需 <b style="color:var(--gold-bright)">${fmt(needAp)} AP</b>（约 ${fmt(needGoldApples)} 金苹果）· <span style="color:var(--red)">缺 ${fmt(-remainAp)} AP</span>`;
  }

  const plan = loadMatPlan();
  const allNormalMats = Object.entries(ITEM_DICT)
    .filter(([id]) => Number(id) >= 6500 && Number(id) < 6600)
    .map(([id, info]) => ({ id: String(id), num: getItemNum(id), name: info[0], icon: info[1] }));

  const planSel = document.getElementById('matPlanSelect');
  if (planSel) {
    const prevVal = planSel.value;
    const sorted = [...allNormalMats].sort((a, b) => a.num - b.num);
    planSel.innerHTML = sorted.map(m => `<option value="${m.id}">${m.name}（当前 ${fmt(m.num)}）</option>`).join('');
    if (prevVal && sorted.some(m => m.id === prevVal)) planSel.value = prevVal;
  }

  const planEntries = Object.entries(plan)
    .filter(([id, qty]) => Number(qty) > 0 && ITEM_DICT[id])
    .map(([id, qty]) => {
      const stock = getItemNum(id);
      const target = Number(qty);
      return { id, name: ITEM_DICT[id][0], icon: ITEM_DICT[id][1], stock, target, deficit: Math.max(0, target - stock) };
    })
    .sort((a, b) => b.deficit - a.deficit || b.target - a.target);

  const totalDeficit = planEntries.reduce((s, e) => s + e.deficit, 0);
  const doneCount = planEntries.filter(e => e.deficit === 0).length;
  const estFarmAp = totalDeficit * 45;

  document.getElementById('matPlanKpis').innerHTML = `
    <div class="kpi-box"><div class="k">已规划素材</div><div class="v">${planEntries.length} 种</div><div class="s">已达标 ${doneCount} / ${planEntries.length}</div></div>
    <div class="kpi-box"><div class="k">总缺口件数</div><div class="v" style="color:${totalDeficit > 0 ? 'var(--red)' : 'var(--green)'}">${fmt(totalDeficit)}</div><div class="s">${totalDeficit > 0 ? '建议靠活动/无限池补齐' : '全部达标'}</div></div>
    <div class="kpi-box"><div class="k">Free 本估算</div><div class="v">${fmt(estFarmAp)} AP</div><div class="s">约 ${fmt(Math.ceil(estFarmAp / actMax))} 金苹果</div></div>
    <div class="kpi-box"><div class="k">苹果覆盖度</div><div class="v" style="color:${totalAp >= estFarmAp ? 'var(--green)' : 'var(--red)'}">${totalAp >= estFarmAp ? '完全覆盖' : '储备不足'}</div><div class="s">总储备 ${fmt(totalAp)} AP</div></div>
  `;

  document.getElementById('matPlanList').innerHTML = planEntries.length ? planEntries.map(e => {
    const pct = Math.min(100, Math.round((e.stock / Math.max(1, e.target)) * 100));
    return `
      <div class="mat-plan-item ${e.deficit === 0 ? 'done' : ''}">
        <div class="mat-card-top">
          <img class="mat-icon" crossorigin="anonymous" src="${e.icon}" alt="${e.name}" loading="lazy" decoding="async" />
          <div class="mat-info">
            <div class="mat-name">${e.name}</div>
            <div class="mat-num-row">
              <span style="font-family:var(--font-mono);font-size:12px;color:var(--text-sub)"><b>${fmt(e.stock)}</b> / ${fmt(e.target)}</span>
              <span class="pill-tag ${e.deficit > 0 ? 'pill-red' : 'pill-green'}">${e.deficit > 0 ? '缺 ' + fmt(e.deficit) : '达标'}</span>
            </div>
          </div>
        </div>
        <div class="mat-bar-track"><div class="mat-bar-fill" style="width:${pct}%"></div></div>
        <div class="mat-actions">
          <span>${pct}%</span>
          <div style="display:flex;gap:4px">
            <button class="mat-mini-btn" type="button" onclick="adjustMatPlan('${e.id}', -18)">-18</button>
            <button class="mat-mini-btn gold" type="button" onclick="adjustMatPlan('${e.id}', 18)">+18</button>
            <button class="mat-mini-btn danger" type="button" onclick="adjustMatPlan('${e.id}', -${e.target})">移除</button>
          </div>
        </div>
      </div>
    `;
  }).join('') : '<div style="grid-column:1/-1;padding:16px;text-align:center;color:var(--text-muted);font-size:12.5px;border:1px dashed var(--border);border-radius:8px">暂未添加素材规划，可从上方添加或点击下方素材卡「+ 规划」。</div>';

  const rareIds = ['7999', '7998', '6999', '1000', '46', '94137703', '48', '50', '51', '52', '53', '2102', '2103', '2104', '2105', '2106', '2109'];
  document.getElementById('rareMatGrid').innerHTML = rareIds.map(id => {
    const info = ITEM_DICT[id];
    if (!info) return '';
    const num = getItemNum(id);
    const isLow = (id === '1000' && num === 0) || (id === '50' && num < 100);
    return `
      <div class="mat-card ${isLow ? 'low' : ''}">
        <div class="mat-card-top">
          <img class="mat-icon" crossorigin="anonymous" src="${info[1]}" alt="${info[0]}" loading="lazy" decoding="async" />
          <div class="mat-info">
            <div class="mat-name">${info[0]}</div>
            <div class="mat-num-row"><div class="mat-num">${fmt(num)}</div>${isLow ? '<span class="pill-tag pill-red">偏低</span>' : ''}</div>
          </div>
        </div>
      </div>
    `;
  }).join('');

  const safeLine = Math.max(20, Number(document.getElementById('matSafeLine')?.value) || 200);
  const lowThresh = Math.floor(safeLine * 0.5);
  const q = (document.getElementById('matSearch')?.value || '').trim().toLowerCase();
  const sortDir = document.getElementById('matSort')?.value || 'asc';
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
    return `
      <div class="mat-card ${lvl} ${plannedTarget > 0 ? 'planned' : ''}">
        <div class="mat-card-top">
          <img class="mat-icon" crossorigin="anonymous" src="${m.icon}" alt="${m.name}" loading="lazy" decoding="async" />
          <div class="mat-info">
            <div class="mat-name">${m.name}</div>
            <div class="mat-num-row"><div class="mat-num">${fmt(m.num)}</div><span class="mat-badge">${statusLabel}</span></div>
          </div>
        </div>
        <div class="mat-bar-track"><div class="mat-bar-fill" style="width:${pct}%"></div></div>
        <div class="mat-actions">
          <span>${plannedTarget > 0 ? `目标 ${fmt(plannedTarget)} · ${deficit > 0 ? '缺 ' + fmt(deficit) : '达标'}` : `${pct}%`}</span>
          <button class="mat-mini-btn ${plannedTarget > 0 ? 'gold' : ''}" type="button" onclick="adjustMatPlan('${m.id}', 36)">${plannedTarget > 0 ? '+36' : '+ 规划'}</button>
        </div>
      </div>
    `;
  }).join('') : '<div style="grid-column:1/-1;text-align:center;padding:16px;color:var(--text-muted)">无匹配素材</div>';
}

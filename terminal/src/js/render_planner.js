// ==================== PLANNERS: LIGHT CLAIRVOYANCE, 330-PITY DP, GRAILS, 310 & BOND ====================
function calcFgoProbDist(n, repeatPity = true, p = 0.008) {
  const N = Math.max(0, Math.min(2000, Math.floor(n)));
  const PITY = 330;
  const q = 1 - p;
  const g = new Float64Array(PITY + 1);
  let surv = 1;
  for (let t = 1; t < PITY; t++) {
    g[t] = surv * p;
    surv *= q;
  }
  g[PITY] = surv;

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
        for (let t = 1; t <= maxT; t++) sum += g[t] * prev[m - t];
        cur[m] = Math.min(1, sum);
      }
      F.push(cur);
    }
  } else {
    for (let k = 2; k <= 6; k++) {
      const cur = new Float64Array(N + 1);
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
  let expected = 0;
  for (let k = 1; k <= 6; k++) expected += atLeast[k];
  const pityHitProb = N >= PITY ? Math.pow(q, PITY - 1) : 0;
  return { atLeast, expected, pityHitProb };
}

// --- LIGHT CLAIRVOYANCE (3-5 TARGET SERVANTS) ---
const CV_PRESETS = {
  '310': { label: '常规 310', grails: 0, lores: 3, coins: 0, qp: 1.7e8, embers: 380 },
  '100_310': { label: '百级 310 + 1追', grails: 5, lores: 4, coins: 120, qp: 2.9e8, embers: 720 },
  '120_full': { label: '120 满配 + 2追', grails: 15, lores: 5, coins: 540, qp: 6.8e8, embers: 2500 },
};

function populateClairvoyanceSelect() {
  const sel = document.getElementById('cvSelect');
  if (!sel) return;
  const q = (document.getElementById('cvSearch')?.value || '').trim().toLowerCase();
  const entries = Object.entries(SVT_DICT)
    .filter(([, d]) => d[1] >= 4)
    .map(([id, d]) => ({ id, name: d[0], rarity: d[1], cls: d[2], colNo: d[4] || 0 }))
    .filter(x => !q || x.name.toLowerCase().includes(q) || x.id.includes(q))
    .sort((a, b) => b.colNo - a.colNo)
    .slice(0, 60);
  sel.innerHTML = entries.map(x => `<option value="${x.id}">★${x.rarity} ${x.name} (${CLASS_CN[x.cls] || x.cls})</option>`).join('');
}

function addClairvoyanceTarget() {
  if (clairvoyanceQueue.length >= 5) return showToast('轻量未来视最多支持同时规划 5 骑目标从者');
  const sid = document.getElementById('cvSelect')?.value;
  const preset = document.getElementById('cvPlanPreset')?.value || '310';
  if (!sid) return;
  clairvoyanceQueue = clairvoyanceQueue.filter(x => x.sid !== sid);
  clairvoyanceQueue.push({ sid, preset });
  savePlans();
  renderClairvoyance();
}

function removeClairvoyanceTarget(sid) {
  clairvoyanceQueue = clairvoyanceQueue.filter(x => x.sid !== sid);
  savePlans();
  renderClairvoyance();
}

function renderClairvoyance() {
  document.getElementById('clairvoyanceCountTag').textContent = `${clairvoyanceQueue.length} / 5 骑`;
  let needQp = 0, needGrails = 0, needLores = 0, needCoins = 0, needEmbers = 0;
  for (const item of clairvoyanceQueue) {
    const p = CV_PRESETS[item.preset] || CV_PRESETS['310'];
    needQp += p.qp; needGrails += p.grails; needLores += p.lores; needCoins += p.coins; needEmbers += p.embers;
  }
  const qpGap = Math.max(0, needQp - (SNAPSHOT.master.qp || 0));
  const grailGap = Math.max(0, needGrails - getItemNum(7999));
  const loreGap = Math.max(0, needLores - getItemNum(6999));

  document.getElementById('cvSummaryKpis').innerHTML = `
    <div class="kpi-box"><div class="k">总需 QP / 缺口</div><div class="v">${(needQp / 1e8).toFixed(1)} 亿</div><div class="s" style="color:${qpGap > 0 ? 'var(--red)' : 'var(--green)'}">${qpGap > 0 ? '缺 ' + (qpGap / 1e8).toFixed(1) + ' 亿' : '库存充足'}</div></div>
    <div class="kpi-box"><div class="k">总需圣杯 / 缺口</div><div class="v">${needGrails}</div><div class="s" style="color:${grailGap > 0 ? 'var(--red)' : 'var(--green)'}">持有 ${getItemNum(7999)} · ${grailGap > 0 ? '缺 ' + grailGap : '充足'}</div></div>
    <div class="kpi-box"><div class="k">总需传承结晶 / 缺口</div><div class="v">${needLores}</div><div class="s" style="color:${loreGap > 0 ? 'var(--red)' : 'var(--green)'}">持有 ${getItemNum(6999)} · ${loreGap > 0 ? '缺 ' + loreGap : '充足'}</div></div>
    <div class="kpi-box"><div class="k">五星狗粮估算 / 硬币</div><div class="v">${fmt(needEmbers)}</div><div class="s">目标硬币合计 ${fmt(needCoins)}</div></div>
  `;

  const area = document.getElementById('cvQueueArea');
  if (!clairvoyanceQueue.length) {
    area.innerHTML = '<div style="padding:14px;text-align:center;color:var(--text-muted);font-size:12.5px;border:1px dashed var(--border);border-radius:8px">从上方搜索并添加 3~5 骑未来抽取目标，自动计算 QP / 圣杯 / 传承结晶 / 狗粮总缺口。</div>';
    return;
  }
  area.innerHTML = `<div class="checklist-grid">${clairvoyanceQueue.map(item => {
    const info = getSvtInfo(item.sid);
    const p = CV_PRESETS[item.preset] || CV_PRESETS['310'];
    const owned = SVT_INDEX.find(s => s.id === item.sid);
    return `
      <div class="chk-card">
        <img crossorigin="anonymous" src="${info.face || classCrestDataUri(info.cls)}" alt="${info.name}" loading="lazy" decoding="async" />
        <div style="min-width:0;flex:1">
          <div style="font-weight:700;font-size:12.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${info.name}</div>
          <div style="font-size:11px;color:var(--text-sub);font-family:var(--font-mono)">${p.label} · ${(p.qp / 1e8).toFixed(1)}亿QP ${owned ? '· 已持有' : '· 未持有'}</div>
        </div>
        <button class="btn-del" type="button" onclick="removeClairvoyanceTarget('${item.sid}')">移除</button>
      </div>
    `;
  }).join('')}</div>`;
}

// --- PROBABILITY ANALYZER ---
let manualMode = false;
function useManualStock() {
  const values = ['manualStone','manualTicket'].map(id=>document.getElementById(id).value.trim());
  const hint = document.getElementById('manualHint');
  if (!values.some(Boolean) || !values.every(v=>/^\d{0,7}$/.test(v))) {
    hint.textContent = '请输入 0 至 9999999 的整数';
    return;
  }
  const [stone,tickets] = values.map(Number);
  const n = calcStockPulls(document.getElementById('use11Bonus').checked,
    {master:{stone},items:[{id:'4001',num:tickets}]});
  manualMode = true;
  hint.textContent = '可用 '+fmt(n)+' 抽 · '+(n>1500?'概率仅模拟前 1,500 抽 · ':'')+'不会修改档案';
  document.getElementById('simPullsRange').value=Math.min(n,1500);
  renderProbAnalyzer();
}
function refreshStockMode(){
  if (manualMode) useManualStock();
  else resetSimPullsToStock();
}
function syncCurrentPulls() {
  manualMode = false;
  document.getElementById('manualHint').textContent='';
  const useBonus = document.getElementById('use11Bonus')?.checked ?? true;
  const stockPulls = calcStockPulls(useBonus);
  const slider = document.getElementById('simPullsRange');
  if (slider) slider.value = Math.min(1500, Math.max(0, stockPulls));
}
function resetSimPullsToStock() {
  syncCurrentPulls();
  renderProbAnalyzer();
}
function renderProbAnalyzer() {
  const useBonus = document.getElementById('use11Bonus')?.checked ?? true;
  const repeatPity = document.getElementById('repeatPity')?.checked ?? true;
  const stockPulls = calcStockPulls(useBonus);
  const n = Number(document.getElementById('simPullsRange')?.value || 330);
  const isStock = !manualMode && n === stockPulls;
  const sqCost = useBonus ? (n - Math.floor(n / 11)) * 3 : n * 3;
  document.getElementById('simPullsLabel').textContent = `${fmt(n)} 抽 (${isStock ? '档案库存' : '模拟 ≈ ' + fmt(sqCost) + ' 石'})`;
  document.getElementById('probModeTag').textContent = `精确马尔可夫 DP · ${repeatPity ? '重复330保底' : '单次330保底'}`;

  const dist = calcFgoProbDist(n, repeatPity, 0.008);
  const srProb = (1 - Math.pow(1 - 0.015, n)) * 100;
  const pitiesCovered = Math.floor(n / 330);

  document.getElementById('probSummaryKpis').innerHTML = `
    <div class="kpi-box"><div class="k">期望出货宝具数</div><div class="v">${dist.expected.toFixed(2)} 宝</div><div class="s">0.8% 单UP + 330保底</div></div>
    <div class="kpi-box"><div class="k">至少 1 宝概率</div><div class="v" style="color:${dist.atLeast[1] >= 0.999 ? 'var(--green)' : 'var(--gold-bright)'}">${(dist.atLeast[1] * 100).toFixed(2)}%</div><div class="s">${pitiesCovered >= 1 ? '已稳吃 ' + pitiesCovered + ' 井' : '距保底差 ' + (330 - n) + ' 抽'}</div></div>
    <div class="kpi-box"><div class="k">至少 2 宝 / 5 宝</div><div class="v">${(dist.atLeast[2] * 100).toFixed(1)}% / ${(dist.atLeast[5] * 100).toFixed(1)}%</div><div class="s">3宝 ${(dist.atLeast[3] * 100).toFixed(1)}% · 四星UP ${srProb.toFixed(1)}%</div></div>
  `;

  document.getElementById('probBarsGrid').innerHTML = [1, 2, 3, 4, 5, 6].map(k => {
    const pct = dist.atLeast[k] * 100;
    const exact = (dist.atLeast[k] - (dist.atLeast[k + 1] || 0)) * 100;
    return `
      <div class="prob-col ${pct >= 80 ? 'hi' : ''}">
        <div class="prob-lbl">≥ ${k} 宝</div>
        <div class="prob-bar-wrap"><div class="prob-bar-fill" style="height:${Math.max(2, pct).toFixed(1)}%"></div></div>
        <div class="prob-pct">${pct >= 99.95 ? '100%' : pct.toFixed(1) + '%'}</div>
        <div class="prob-sub">恰${k}宝 ${Math.max(0, exact).toFixed(1)}%</div>
      </div>
    `;
  }).join('');
}

// --- GRAIL & LV.120 QUEUE ---
function populateGrailSelect() {
  const sel = document.getElementById('grailSvtSelect');
  if (!sel) return;
  const sorted = [...SVT_INDEX].sort((a, b) => (b.isGrand - a.isGrand) || (b.lv - a.lv) || (b.coins - a.coins));
  sel.innerHTML = sorted.map(s => `<option value="${s.id}">${s.isGrand ? '[冠位] ' : ''}${s.info.name} (Lv.${s.lv} · 宝${s.np} · 币${s.coins})</option>`).join('');
  document.getElementById('grailStockTag').textContent = `当前圣杯: ${getItemNum(7999)}`;
}

function calcGrailCost(rarity, curLv, targetLv) {
  const baseMax = rarity === 5 ? 90 : rarity === 4 ? 80 : rarity === 3 ? 70 : rarity === 2 ? 65 : 60;
  const effCur = Math.max(curLv, baseMax);
  if (targetLv <= effCur) return { grails: 0, coins: 0, qp: 0 };
  let grails = 0, coins = 0, qp = 0;
  if (effCur < 100 && targetLv > effCur) {
    const upTo100 = Math.min(targetLv, 100);
    if (effCur < 70 && upTo100 >= 70) { grails += 1; qp += 1e6; }
    if (effCur < 80 && upTo100 >= 80) { grails += (effCur <= 70 ? 2 : 1); qp += 3e6; }
    if (effCur < 90 && upTo100 >= 90) { grails += 2; qp += 10e6; }
    if (upTo100 > 90) {
      const steps = Math.ceil((upTo100 - Math.max(effCur, 90)) / 2);
      grails += steps; qp += steps * 11e6;
    }
  }
  if (targetLv > 100) {
    const steps = Math.ceil((targetLv - Math.max(effCur, 100)) / 2);
    grails += steps; coins += steps * 30; qp += steps * 30e6;
  }
  return { grails, coins, qp };
}

function renderGrailPlanner() {
  const sid = document.getElementById('grailSvtSelect')?.value;
  const targetLv = Number(document.getElementById('grailTargetLv')?.value || 120);
  const appendCnt = Number(document.getElementById('gAppendCount')?.value || 1);
  document.getElementById('gAppendVal').textContent = appendCnt + ' 个';
  const s = SVT_INDEX.find(x => x.id === sid);
  if (!s) return;
  const cost = calcGrailCost(s.info.rarity, s.lv, targetLv);
  const totalCoinsNeed = cost.coins + appendCnt * 120;
  const coinDiff = s.coins - totalCoinsNeed;
  const grailStock = getItemNum(7999);

  document.getElementById('grailResultArea').innerHTML = `
    <div style="display:flex;align-items:center;gap:12px;margin-bottom:12px">
      <img class="svt-avatar" crossorigin="anonymous" src="${s.info.face || classCrestDataUri(s.info.cls)}" alt="${s.info.name}" />
      <div>
        <div style="font-family:var(--font-serif);font-size:16px;font-weight:700;color:var(--gold-bright)">${s.info.name}</div>
        <div style="font-size:12px;color:var(--text-sub);font-family:var(--font-mono)">Lv.${s.lv} → Lv.${targetLv} · 硬币 ${s.coins} · 羁绊 ${s.bond}/15</div>
      </div>
    </div>
    <div class="kpi-row">
      <div class="kpi-box"><div class="k">所需圣杯</div><div class="v">${cost.grails}</div><div class="s">库存 ${grailStock}</div></div>
      <div class="kpi-box"><div class="k">所需硬币</div><div class="v">${totalCoinsNeed}</div><div class="s" style="color:${coinDiff >= 0 ? 'var(--green)' : 'var(--red)'}">${coinDiff >= 0 ? '余 ' + coinDiff : '缺 ' + Math.abs(coinDiff)}</div></div>
      <div class="kpi-box"><div class="k">预估 QP</div><div class="v">${(cost.qp / 1e8).toFixed(2)} 亿</div><div class="s">含种火喂养</div></div>
    </div>
  `;
}

function addGrailQueue() {
  const sid = document.getElementById('grailSvtSelect')?.value;
  if (!sid) return;
  grailQueue = grailQueue.filter(x => x.sid !== sid);
  grailQueue.push({
    sid,
    targetLv: Number(document.getElementById('grailTargetLv')?.value || 120),
    appendCnt: Number(document.getElementById('gAppendCount')?.value || 1)
  });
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
  if (!area) return;
  if (!grailQueue.length) {
    area.innerHTML = '<div style="font-size:12px;color:var(--text-muted);padding:10px;border:1px dashed var(--border);border-radius:8px">点击左侧加入多从者 120 级队列。</div>';
    return;
  }
  let sumGrails = 0, sumQp = 0;
  const rows = grailQueue.map(q => {
    const s = SVT_INDEX.find(x => x.id === q.sid);
    if (!s) return '';
    const cost = calcGrailCost(s.info.rarity, s.lv, q.targetLv);
    const diff = s.coins - (cost.coins + q.appendCnt * 120);
    sumGrails += cost.grails; sumQp += cost.qp;
    return `<tr><td><b>${s.info.name}</b> Lv.${s.lv}→${q.targetLv}</td><td>${cost.grails}</td><td style="color:${diff >= 0 ? 'var(--green)' : 'var(--red)'}">${diff >= 0 ? '余' + diff : '缺' + Math.abs(diff)}</td><td>${(cost.qp / 1e8).toFixed(2)}亿</td><td><button class="btn-del" type="button" onclick="removeGrailQueue('${q.sid}')">删</button></td></tr>`;
  }).join('');
  area.innerHTML = `<div style="font-size:12px;color:var(--cyan);margin-bottom:6px;font-weight:700">合计 ${sumGrails} / ${getItemNum(7999)} 圣杯 · ${(sumQp / 1e8).toFixed(2)} 亿 QP</div><table class="chaldea-table"><thead><tr><th>从者</th><th>圣杯</th><th>硬币</th><th>QP</th><th></th></tr></thead><tbody>${rows}</tbody></table>`;
}

function render310AndCsAction() {
  const lores = getItemNum(6999);
  const not310 = SVT_INDEX.filter(s => s.info.rarity === 5 && !(s.s1 === 10 && s.s2 === 10 && s.s3 === 10))
    .sort((a, b) => b.lv - a.lv);
  document.getElementById('loreActionTag').textContent = `未310五星 ${not310.length} 位 · 结晶 ${lores}`;
  document.getElementById('ssrNot310Grid').innerHTML = not310.slice(0, 12).map(s => {
    const needLore = (s.s1 < 10 ? 1 : 0) + (s.s2 < 10 ? 1 : 0) + (s.s3 < 10 ? 1 : 0);
    return `<div class="chk-card"><img crossorigin="anonymous" src="${s.info.face || classCrestDataUri(s.info.cls)}" loading="lazy" decoding="async" /><div style="min-width:0"><div style="font-weight:700;font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${s.info.name}</div><div style="font-family:var(--font-mono);font-size:11px;color:var(--text-sub)">Lv.${s.lv} · ${s.s1}/${s.s2}/${s.s3} · 缺${needLore}结晶</div></div></div>`;
  }).join('') || '<div style="color:var(--green);font-size:12.5px">✦ 全部五星从者均已 310！</div>';

  const cbMap = new Map((SNAPSHOT.classBoards || []).map(b => [b.id, b]));
  const incomplete = BASE_BOARDS.map(b => {
    const u = cbMap.get(b.id) || { sq: 0, lk: 0 };
    return { ...b, rem: (b.signMax + b.lockMax) - (u.sq + u.lk), crystal: getItemNum(b.crystalId) };
  }).filter(b => b.rem > 0).sort((a, b) => a.rem - b.rem);
  document.getElementById('csRoadmapBody').innerHTML = incomplete.map(b => `
    <tr><td><b>${b.name}</b></td><td>剩 ${b.rem} 格</td><td>${fmt(b.crystal)}</td><td><span class="pill-tag ${b.rem <= 3 ? 'pill-red' : 'pill-gold'}">${b.rem <= 3 ? '极高' : '推进'}</span></td></tr>
  `).join('') || '<tr><td colspan="4" style="color:var(--green);text-align:center">✦ 全部圆满</td></tr>';
}

function toggleBondCheck(sid) {
  if (bondCheckedSet.has(sid)) bondCheckedSet.delete(sid);
  else bondCheckedSet.add(sid);
  savePlans();
  document.getElementById('bondSyncTag').textContent = `已勾选 ${bondCheckedSet.size} 项 (+${bondCheckedSet.size * 30} 石)`;
}

function renderBondMining() {
  const candidates = SVT_INDEX
    .filter(s => bondQueueMode === 'high' ? (s.bond >= 10 && s.bond < 15) : (s.bond >= 6 && s.bond <= 9))
    .sort((a, b) => b.bond - a.bond || b.bondExp - a.bondExp)
    .slice(0, 24);
  document.getElementById('bondSyncTag').textContent = `已勾选 ${bondCheckedSet.size} 项 (+${bondCheckedSet.size * 30} 石)`;
  document.getElementById('bondMiningBody').innerHTML = candidates.map(s => `
    <tr>
      <td><input type="checkbox" ${bondCheckedSet.has(s.id) ? 'checked' : ''} onchange="toggleBondCheck('${s.id}')" /></td>
      <td style="display:flex;align-items:center;gap:8px"><img crossorigin="anonymous" src="${s.info.face || classCrestDataUri(s.info.cls)}" style="width:32px;height:32px;border-radius:5px" loading="lazy" decoding="async" /><b>${s.info.name}</b></td>
      <td style="font-family:var(--font-mono)">★${s.info.rarity} ${CLASS_CN[s.info.cls] || s.info.cls}</td>
      <td><span class="mbadge ${s.bond >= 10 ? 'pink' : 'gold'}">Lv.${s.bond}</span></td>
      <td style="font-family:var(--font-mono)">${fmt(s.bondExp)}</td>
      <td style="font-size:12px;color:var(--text-sub)">${s.bond >= 10 ? '下一级 +30 石' : `距 10 绊差 ${10 - s.bond} 级`}</td>
    </tr>
  `).join('');
}

function renderPlannersTab() {
  populateClairvoyanceSelect();
  renderClairvoyance();
  populateGrailSelect();
  syncCurrentPulls();
  renderProbAnalyzer();
  renderGrailPlanner();
  renderGrailQueue();
  render310AndCsAction();
  renderBondMining();
}

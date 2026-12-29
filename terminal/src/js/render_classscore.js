// ==================== CLASS SCORE & INTERACTIVE SVG CONSTELLATION ====================
function selectClassBoard(boardId) {
  SELECTED_BOARD_ID = Number(boardId);
  const sel = document.getElementById('csBoardSelect');
  if (sel) sel.value = String(SELECTED_BOARD_ID);
  renderConstellation(SELECTED_BOARD_ID);
  document.querySelectorAll('.cs-card').forEach(c => {
    c.classList.toggle('selected', Number(c.dataset.boardId) === SELECTED_BOARD_ID);
  });
}

function showConstellationNodeInfo(boardId, sqId) {
  const tip = document.getElementById('csNodeTooltip');
  const meta = CLASS_BOARD_DICT[String(boardId)];
  const sq = meta?.sq?.[String(sqId)];
  if (!tip || !sq) return;
  const [name, detail, , , type, itemsCompact] = sq;
  const cb = (SNAPSHOT.classBoards || []).find(b => b.id === Number(boardId)) || { sqIds: [], lkIds: [] };
  const unlocked = type === 1 ? (cb.lkIds || []).includes(Number(sqId)) : (cb.sqIds || []).includes(Number(sqId));
  const costStr = (itemsCompact || []).map(([iid, num]) => {
    const iname = ITEM_DICT[String(iid)]?.[0] || (iid === 1 ? 'QP' : `道具#${iid}`);
    return `${iname} ×${fmt(num)}`;
  }).join(' · ') || '无消耗信息';

  tip.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:4px">
      <b style="color:var(--text-main)">#${sqId} ${name || '星图节点'}</b>
      <span class="pill-tag ${unlocked ? 'pill-green' : 'pill-red'}">${unlocked ? '已点亮' : '未点亮 (漏点)'}</span>
    </div>
    ${detail ? `<div style="margin-bottom:4px">${detail}</div>` : ''}
    <div style="font-family:var(--font-mono);font-size:11.5px;color:var(--gold-bright)">消耗：${costStr}</div>
  `;
}

function renderConstellation(boardId) {
  const cbMap = new Map((SNAPSHOT.classBoards || []).map(b => [b.id, b]));
  const userBoard = cbMap.get(Number(boardId)) || { id: Number(boardId), sq: 0, lk: 0, sqIds: [], lkIds: [] };
  const analysis = analyzeClassBoardMissing(boardId, userBoard, CLASS_BOARD_DICT);

  document.getElementById('csConstellationTitle').textContent = `${analysis.name}星图 · 星座交互定位 (${analysis.unlockedCount}/${analysis.totalCount})`;
  const missTag = document.getElementById('csMissingTag');
  missTag.textContent = analysis.missingNodes.length ? `漏点 ${analysis.missingNodes.length} 格` : '✦ 已圆满';
  missTag.className = 'pill-tag ' + (analysis.missingNodes.length ? 'pill-red' : 'pill-green');

  // Cost KPIs
  const sandNeed = analysis.totalCost['50'] || 0;
  const t1 = analysis.totalCost['51'] || 0;
  const t2 = analysis.totalCost['52'] || 0;
  const t3 = analysis.totalCost['53'] || 0;
  const qpNeed = analysis.totalCost['1'] || 0;
  document.getElementById('csMissingCostKpis').innerHTML = `
    <div class="kpi-box"><div class="k">补齐需星光之砂</div><div class="v">${fmt(sandNeed)}</div><div class="s">当前持有 ${fmt(getItemNum(50))}</div></div>
    <div class="kpi-box"><div class="k">补齐需火炬 (新/明/极)</div><div class="v">${t1}/${t2}/${t3}</div><div class="s">持有 ${getItemNum(51)}/${getItemNum(52)}/${getItemNum(53)}</div></div>
    <div class="kpi-box"><div class="k">补齐需 QP</div><div class="v">${(qpNeed / 1e8).toFixed(2)} 亿</div><div class="s">漏点共 ${analysis.missingNodes.length} 格</div></div>
  `;

  // Missing node list
  const listEl = document.getElementById('csMissingList');
  if (!analysis.missingNodes.length) {
    listEl.innerHTML = '<div style="padding:18px;text-align:center;color:var(--green);font-weight:700;border:1px dashed var(--green);border-radius:10px">✦ 该职阶星图所有节点均已点亮！</div>';
  } else {
    listEl.innerHTML = analysis.missingNodes.map(n => {
      const costText = (n.items || []).filter(([iid]) => iid !== 1).map(([iid, num]) => `${ITEM_DICT[String(iid)]?.[0] || '#' + iid}×${fmt(num)}`).join(' · ');
      return `
        <div class="missing-node-item" onclick="showConstellationNodeInfo(${boardId}, ${n.id})">
          <div style="display:flex;justify-content:space-between;gap:6px">
            <b>#${n.id} ${n.name}</b>
            <span class="pill-tag ${n.type === 1 ? 'pill-gold' : 'pill-red'}">${n.type === 1 ? '星锁' : '星迹'}</span>
          </div>
          ${n.detail ? `<div style="color:var(--text-sub);font-size:11.5px;margin-top:2px">${n.detail}</div>` : ''}
          ${costText ? `<div style="font-family:var(--font-mono);font-size:11px;color:var(--gold-bright);margin-top:3px">${costText}</div>` : ''}
        </div>
      `;
    }).join('');
  }

  // Interactive SVG Constellation
  const svg = document.getElementById('csConstellationSvg');
  const meta = CLASS_BOARD_DICT[String(boardId)];
  if (!svg || !meta || !meta.sq) {
    if (svg) svg.innerHTML = '<text x="400" y="250" text-anchor="middle" fill="var(--text-muted)" font-size="14">离线模式暂无坐标数据，请查看右侧精准漏点 ID 列表</text>';
    return;
  }

  const pts = Object.entries(meta.sq).map(([id, arr]) => ({
    id: Number(id), name: arr[0], x: arr[2], y: -arr[3], type: arr[4]
  }));
  const xs = pts.map(p => p.x);
  const ys = pts.map(p => p.y);
  const minX = Math.min(...xs), maxX = Math.max(...xs);
  const minY = Math.min(...ys), maxY = Math.max(...ys);
  const pad = 42;
  const spanX = Math.max(1, maxX - minX);
  const spanY = Math.max(1, maxY - minY);
  const mapX = x => pad + ((x - minX) / spanX) * (800 - pad * 2);
  const mapY = y => pad + ((y - minY) / spanY) * (500 - pad * 2);
  const ptMap = new Map(pts.map(p => [p.id, { ...p, sx: mapX(p.x), sy: mapY(p.y) }]));

  const unlockedSq = new Set((userBoard.sqIds || []).map(Number));
  const unlockedLk = new Set((userBoard.lkIds || []).map(Number));

  const linesSvg = (meta.ln || []).map(([a, b]) => {
    const p1 = ptMap.get(a), p2 = ptMap.get(b);
    if (!p1 || !p2) return '';
    const aOn = p1.type === 1 ? unlockedLk.has(a) : (p1.type === 2 || unlockedSq.has(a));
    const bOn = p2.type === 1 ? unlockedLk.has(b) : (p2.type === 2 || unlockedSq.has(b));
    const stroke = (aOn && bOn) ? 'var(--gold)' : 'var(--border)';
    const op = (aOn && bOn) ? '0.85' : '0.45';
    return `<line x1="${p1.sx.toFixed(1)}" y1="${p1.sy.toFixed(1)}" x2="${p2.sx.toFixed(1)}" y2="${p2.sy.toFixed(1)}" stroke="${stroke}" stroke-width="${aOn && bOn ? 2.2 : 1.3}" opacity="${op}" />`;
  }).join('');

  const nodesSvg = pts.filter(p => p.type !== 2).map(p => {
    const mp = ptMap.get(p.id);
    const unlocked = p.type === 1 ? unlockedLk.has(p.id) : unlockedSq.has(p.id);
    const fill = unlocked ? (p.type === 1 ? 'var(--gold-bright)' : 'var(--cyan)') : 'var(--red)';
    const r = p.type === 1 ? 8 : 6.2;
    return `
      <g style="cursor:pointer" onclick="showConstellationNodeInfo(${boardId}, ${p.id})" onmouseenter="showConstellationNodeInfo(${boardId}, ${p.id})">
        ${!unlocked ? `<circle class="cs-node-missing-ring" cx="${mp.sx.toFixed(1)}" cy="${mp.sy.toFixed(1)}" r="10" fill="none" stroke="var(--red)" stroke-width="1.8" />` : ''}
        <circle cx="${mp.sx.toFixed(1)}" cy="${mp.sy.toFixed(1)}" r="${r}" fill="${fill}" stroke="var(--bg-deep)" stroke-width="1.5" />
      </g>
    `;
  }).join('');

  svg.innerHTML = `${linesSvg}${nodesSvg}`;
}

function renderClassBoards() {
  const cbMap = new Map((SNAPSHOT.classBoards || []).map(b => [b.id, b]));
  document.getElementById('csResourceKpis').innerHTML = `
    <div class="kpi-box"><div class="k">星光之砂</div><div class="v">${fmt(getItemNum(50))}</div><div class="s">白纸化地球产出</div></div>
    <div class="kpi-box"><div class="k">新星火炬</div><div class="v">${fmt(getItemNum(51))}</div><div class="s">基础星锁</div></div>
    <div class="kpi-box"><div class="k">明星火炬</div><div class="v">${fmt(getItemNum(52))}</div><div class="s">进阶星锁</div></div>
    <div class="kpi-box"><div class="k">极星火炬</div><div class="v">${fmt(getItemNum(53))}</div><div class="s">终极星锁</div></div>
    <div class="kpi-box"><div class="k">回溯罗盘</div><div class="v">${fmt(getItemNum(70))}</div><div class="s">星图重置</div></div>
  `;

  const sel = document.getElementById('csBoardSelect');
  if (sel && !sel.options.length) {
    sel.innerHTML = [
      ...BASE_BOARDS.map(b => `<option value="${b.id}">${b.name}星图</option>`),
      ...Object.entries(GRAND_SLOTS).map(([id, name]) => `<option value="${id}">${name}星图</option>`)
    ].join('');
    sel.addEventListener('change', () => selectClassBoard(Number(sel.value)));
  }

  // Pick first incomplete board by default if current is complete
  let baseUnlocked = 0, baseTotal = 0;
  document.getElementById('baseCsGrid').innerHTML = BASE_BOARDS.map(b => {
    const u = cbMap.get(b.id) || { sq: 0, lk: 0 };
    const cur = u.sq + u.lk;
    const max = b.signMax + b.lockMax;
    baseUnlocked += cur; baseTotal += max;
    const pct = (cur / max * 100).toFixed(1);
    const done = cur >= max;
    const cls = done ? 'complete' : (cur === 0 ? 'unstarted' : '');
    const crystal = getItemNum(b.crystalId);
    return `
      <div class="cs-card ${cls} ${SELECTED_BOARD_ID === b.id ? 'selected' : ''}" data-board-id="${b.id}" onclick="selectClassBoard(${b.id})">
        <div class="cs-head">
          <span>${b.name}星图</span>
          <span style="color:${done ? 'var(--green)' : cur === 0 ? 'var(--red)' : 'var(--cyan)'}">${pct}%</span>
        </div>
        <div class="progress-bar"><div class="progress-fill ${done ? 'done' : ''}" style="width:${pct}%"></div></div>
        <div class="cs-stats"><span>星迹 ${u.sq}/${b.signMax} · 星锁 ${u.lk}/${b.lockMax}</span><span>结晶 ${fmt(crystal)}</span></div>
      </div>
    `;
  }).join('');
  document.getElementById('csTotalTag').textContent = `总进度 ${baseUnlocked} / ${baseTotal} (${(baseUnlocked / baseTotal * 100).toFixed(1)}%)`;

  let gUnlocked = 0, gTotal = 0;
  document.getElementById('grandCsGrid').innerHTML = Object.entries(GRAND_SLOTS).map(([id, name]) => {
    const bid = Number(id);
    const u = cbMap.get(bid) || { sq: 0 };
    gUnlocked += u.sq; gTotal += 16;
    const pct = (u.sq / 16 * 100).toFixed(0);
    const done = u.sq >= 16;
    return `
      <div class="cs-card ${done ? 'complete' : ''} ${SELECTED_BOARD_ID === bid ? 'selected' : ''}" data-board-id="${bid}" onclick="selectClassBoard(${bid})">
        <div class="cs-head">
          <span>${name}</span>
          <span style="color:${done ? 'var(--green)' : 'var(--cyan)'}">${u.sq}/16</span>
        </div>
        <div class="progress-bar"><div class="progress-fill ${done ? 'done' : ''}" style="width:${pct}%"></div></div>
        <div class="cs-stats"><span>冠位星图节点</span><span>${done ? '✦ 已圆满' : '点击查漏'}</span></div>
      </div>
    `;
  }).join('');
  document.getElementById('gsTotalTag').textContent = `冠位星图 ${gUnlocked} / ${gTotal} (${(gUnlocked / gTotal * 100).toFixed(1)}%)`;

  renderConstellation(SELECTED_BOARD_ID);
}

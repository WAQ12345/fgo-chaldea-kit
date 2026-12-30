// ==================== HEADER, TELEMETRY, OVERVIEW & DYNAMIC RAID CARD ====================
function renderHeader() {
  const m = SNAPSHOT.master;
  document.getElementById('mName').textContent = m.name || 'Master';
  document.getElementById('mLv').textContent = 'Lv.' + (m.lv || 0);
  const srvEl = document.getElementById('mServer');
  const demo = m.host === 'demo.chaldea.local';
  if (srvEl) srvEl.textContent = demo ? '✦   MASTER  /  演示档案' : '✦   MASTER  /  本机档案';
  document.getElementById('mMeta').textContent =
    '累计登录 ' + fmt(m.totalLogin) + ' 天　·　连续 ' + fmt(m.seqLogin) + ' 天';

  const tickets = getItemNum(4001);
  const rawPulls = calcStockPulls(false);
  const effPulls = calcStockPulls(true);
  const pities = (effPulls / 330).toFixed(2);
  const qpMaxed = m.qp >= 9999999999;
  const grails = getItemNum(7999);
  const lores = getItemNum(6999);
  const goldApples = getItemNum(100);
  const purePri = getItemNum(46);
  const leaves = getItemNum(48);

  document.getElementById('telemetryGrid').innerHTML = `
    <div class="tele-card gold">
      <div class="tele-label"><span>圣晶石 + 呼符</span><span class="pill-tag pill-gold">${pities} 井</span></div>
      <div class="tele-val">${fmt(m.stone)} <span style="font-size:12px;color:var(--text-sub)">+${tickets}符</span></div>
      <div class="tele-sub">11连折算 ${fmt(effPulls)} 抽 (单抽 ${fmt(rawPulls)})</div>
    </div>
    <div class="tele-card ${qpMaxed ? 'warn' : ''}">
      <div class="tele-label"><span>QP 量子</span>${qpMaxed ? '<span class="pill-tag pill-red">满溢警告</span>' : ''}</div>
      <div class="tele-val">${(m.qp / 1e8).toFixed(2)} 亿</div>
      <div class="tele-sub">${qpMaxed ? '已达 99.99 亿上限，请尽快消耗' : fmt(m.qp)}</div>
    </div>
    <div class="tele-card gold">
      <div class="tele-label"><span>圣杯 / 结晶</span><span class="pill-tag pill-cyan">核心</span></div>
      <div class="tele-val">${grails} <span style="font-size:12px;color:var(--text-sub)">/ ${lores}</span></div>
      <div class="tele-sub">圣杯之滴 ${getItemNum(7998)} · 梦火 ${getItemNum(1000)}</div>
    </div>
    <div class="tele-card">
      <div class="tele-label"><span>黄金果实</span><span class="pill-tag pill-green">体力</span></div>
      <div class="tele-val">${fmt(goldApples)}</div>
      <div class="tele-sub">铜苹果 ${getItemNum(102)} · 青铜树苗 ${fmt(getItemNum(103))}</div>
    </div>
    <div class="tele-card">
      <div class="tele-label"><span>魔力棱镜</span></div>
      <div class="tele-val">${fmt(m.mana)}</div>
      <div class="tele-sub">金方块 ${m.rarePri} · 纯净棱镜 ${fmt(purePri)}</div>
    </div>
    <div class="tele-card">
      <div class="tele-label"><span>巡灵之叶</span></div>
      <div class="tele-val">${fmt(leaves)}</div>
      <div class="tele-sub">友情点 ${(m.friendPoint / 10000).toFixed(1)} 万</div>
    </div>
  `;
}

function renderDynamicRaidCard(selectedEventId) {
  const panel = document.getElementById('raidDynamicPanel');
  if (!panel) return;
  const raid = SNAPSHOT.raid;
  if (!raid || !raid.hasRecords || !raid.events || !raid.events.length) {
    panel.style.display = 'none';
    return;
  }
  panel.style.display = 'block';

  const selectEl = document.getElementById('raidEventSelect');
  const currentId = selectedEventId || (selectEl && selectEl.value && raid.events.some(e => e.eventId === selectEl.value) ? selectEl.value : raid.events[0].eventId);
  const escRaid = s => String(s || '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  if (selectEl) {
    selectEl.innerHTML = raid.events.map(ev => {
      const evName = getEventName(ev.eventId);
      const shortEv = evName.length > 22 ? evName.slice(0, 22) + '…' : evName;
      return `<option value="${ev.eventId}"${ev.eventId === currentId ? ' selected' : ''}>${escRaid(shortEv)}（${ev.pillars.length}柱 · ${fmt(ev.totalKills)}次）</option>`;
    }).join('');
    selectEl.style.display = raid.events.length > 1 ? 'inline-block' : 'none';
    selectEl.onchange = () => renderDynamicRaidCard(selectEl.value);
  }

  const ev = raid.events.find(e => e.eventId === currentId) || raid.events[0];
  const evTitle = getEventName(ev.eventId);
  const titleEl = document.getElementById('raidPanelTitle');
  const statusEl = document.getElementById('raidStatusTag');
  if (ev.isLive) {
    panel.classList.add('raid-panel');
    if (titleEl) titleEl.textContent = `🔥 柱子战实时战报 · ${evTitle}`;
    if (statusEl) { statusEl.className = 'pill-tag pill-red'; statusEl.textContent = '活动进行中'; }
  } else {
    panel.classList.remove('raid-panel');
    if (titleEl) titleEl.textContent = `🏛 柱子战刷取统计 · ${evTitle}`;
    if (statusEl) { statusEl.className = 'pill-tag pill-gold'; statusEl.textContent = '活动已结束'; }
  }

  const sortedByKills = [...ev.pillars].sort((a, b) => b.kills - a.kills);
  const topPillar = sortedByKills[0];
  const topPct = topPillar && ev.totalKills > 0 ? ((topPillar.kills / ev.totalKills) * 100).toFixed(1) : '0.0';

  document.getElementById('raidKpis').innerHTML = `
    <div class="kpi-box"><div class="k">本次活动累计刷柱</div><div class="v">${fmt(ev.totalKills)} 次</div><div class="s">共 ${ev.pillars.length} 根柱子 · ${escRaid(evTitle)}</div></div>
    <div class="kpi-box"><div class="k">${ev.isLive ? '全服柱子剩余血量' : '主力刷取目标'}</div><div class="v">${ev.isLive ? fmt(ev.totalRemainHp) : escRaid(topPillar ? topPillar.name : '—')}</div><div class="s">${ev.isLive ? `活跃柱子 ${ev.liveCount} 根` : (topPillar ? `单柱 ${fmt(topPillar.kills)} 次（占比 ${topPct}%）` : '暂无记录')}</div></div>
    <div class="kpi-box"><div class="k">预计 QP 收益参考</div><div class="v">${((ev.totalKills * 2.5e6) / 1e8).toFixed(2)} 亿</div><div class="s">按 250万 QP/次 估算</div></div>
  `;

  const maxKills = Math.max(1, ...ev.pillars.map(p => p.kills));
  document.getElementById('raidGrid').innerHTML = ev.pillars.map(p => {
    const sharePct = ev.totalKills > 0 ? ((p.kills / ev.totalKills) * 100).toFixed(1) : '0.0';
    const barW = Math.max(p.kills > 0 ? 4 : 0, Math.round((p.kills / maxKills) * 100));
    const subLabel = p.shortName && p.shortName !== p.name ? p.shortName : `编号 #${p.pillarId}`;
    const liveHtml = p.hasLiveHp
      ? `<div style="font-size:11px;color:var(--red);margin-top:4px">全服剩余 ${((p.remainHp / p.maxHp) * 100).toFixed(1)}%（${fmt(p.remainHp)}）</div>`
      : '';
    return `
      <div class="raid-card">
        <div style="display:flex;justify-content:space-between;align-items:baseline;gap:8px">
          <div style="font-weight:700;font-size:13.5px;color:var(--text-main)">${escRaid(p.name)}</div>
          <div style="font-family:var(--font-mono);font-weight:800;font-size:15px;color:var(--gold)">${fmt(p.kills)} <span style="font-size:11px;font-weight:500;color:var(--text-sub)">次</span></div>
        </div>
        <div style="display:flex;justify-content:space-between;font-size:11.5px;color:var(--text-sub);margin-top:3px">
          <span>${escRaid(subLabel)}</span>
          <span style="font-family:var(--font-mono)">占比 ${sharePct}%</span>
        </div>
        <div style="height:5px;background:var(--border);border-radius:99px;overflow:hidden;margin-top:7px">
          <div style="height:100%;width:${barW}%;background:linear-gradient(90deg,var(--gold),var(--cyan));border-radius:99px"></div>
        </div>
        ${liveHtml}
      </div>
    `;
  }).join('');
}

function renderOverview() {
  renderDynamicRaidCard();
  const svts = SVT_INDEX;
  const m = SNAPSHOT.master;
  const insights = [];

  if (m.qp >= 9999999999) {
    insights.push({
      level: 'crit', tag: '溢出警告', title: 'QP 已达 99.99 亿上限封顶',
      body: '当前 QP 处于 <b>9,999,999,999</b> 满额状态，建议优先点亮职阶星图、冲刺 <b>Lv.120</b>，或给未 310 的五星补满技能。'
    });
  }

  const cbMap = new Map((SNAPSHOT.classBoards || []).map(b => [b.id, b]));
  const sand = getItemNum(50);
  const almostDone = [];
  const unstarted = [];
  for (const b of BASE_BOARDS) {
    const u = cbMap.get(b.id) || { sq: 0, lk: 0 };
    const rem = (b.signMax + b.lockMax) - (u.sq + u.lk);
    if (u.sq + u.lk === 0) unstarted.push(b.name);
    else if (rem > 0 && rem <= 3) almostDone.push(`${b.name}(差${rem}格)`);
  }
  if (almostDone.length || unstarted.length) {
    insights.push({
      level: almostDone.length ? 'warn' : 'info',
      tag: '星图规划',
      title: almostDone.length ? `${almostDone.join('、')} 即将圆满` : `尚有 ${unstarted.length} 个基础星图未开启`,
      body: `当前星光之砂 <b>${fmt(sand)}</b>。可前往「职阶星图」查看交互式星座漏点定位与所需火炬清单。`
    });
  }

  const grails = getItemNum(7999);
  const lv120Count = svts.filter(s => s.lv >= 120).length;
  const coinReady = svts.filter(s => s.coins >= 300 && s.lv < 120).length;
  if (grails >= 10 && coinReady > 0) {
    insights.push({
      level: 'info', tag: '圣杯养成', title: `持有 ${grails} 圣杯 · ${coinReady} 位从者硬币≥300`,
      body: `当前已有 <b>${lv120Count} 位</b> Lv.120 从者，另有 <b>${coinReady} 位</b> 已满足 100→120 硬币门槛，可在「战术与未来视」统筹排期。`
    });
  }

  const dreamfire = getItemNum(1000);
  const bond10Count = svts.filter(s => s.bond === 10).length;
  if (dreamfire === 0 && bond10Count > 0) {
    insights.push({
      level: 'warn', tag: '梦火告急', title: `梦火归零 · ${bond10Count} 位满 10 绊待解锁`,
      body: '建议每月用方块兑换梦火，优先给高频周回拐与主力打手开 11~15 羁绊挖取 <b>30 石/级</b>。'
    });
  }

  const effPulls = calcStockPulls(true);
  insights.push({
    level: 'good', tag: '抽卡战备', title: `折算战备 ${fmt(effPulls)} 抽 (${(effPulls / 330).toFixed(2)} 井)`,
    body: `传承结晶 <b>${getItemNum(6999)}</b> 个 · 金苹果 <b>${fmt(getItemNum(100))}</b> · 青铜树苗 <b>${fmt(getItemNum(103))}</b>。`
  });

  document.getElementById('diagCount').textContent = `${insights.length} 条建议`;
  document.getElementById('insightsGrid').innerHTML = insights.map(ins => `
    <div class="insight-card ${ins.level}">
      <div class="insight-head">
        <span>${ins.title}</span>
        <span class="pill-tag ${ins.level === 'crit' ? 'pill-red' : ins.level === 'warn' ? 'pill-gold' : ins.level === 'good' ? 'pill-green' : 'pill-cyan'}">${ins.tag}</span>
      </div>
      <div class="insight-body">${ins.body}</div>
    </div>
  `).join('');

  // Grand Servants
  const grands = SNAPSHOT.grands || [];
  document.getElementById('grandStatusTag').textContent = grands.length ? `已戴冠 ${grands.length} / 9` : '暂无冠位记录';
  document.getElementById('grandGrid').innerHTML = grands.length ? grands.map(g => {
    const info = getSvtInfo(g.id);
    const is310 = g.s1 === 10 && g.s2 === 10 && g.s3 === 10;
    const fallback = classCrestDataUri(info.cls);
    return `
      <div class="grand-card">
        <img class="svt-avatar r${info.rarity}" crossorigin="anonymous" src="${info.face || fallback}" alt="${info.name}" loading="lazy" decoding="async" onerror="this.onerror=null;this.src='${fallback}'" />
        <div class="grand-info">
          <div class="grand-slot">${GRAND_SLOTS[g.graphId] || g.graphId}</div>
          <div class="grand-name" title="${info.name}">${info.name}</div>
          <div class="mini-badges">
            <span class="mbadge gold">Lv.${g.lv}</span>
            <span class="mbadge">宝${g.np}</span>
            <span class="mbadge ${is310 ? 'green' : ''}">${g.s1}/${g.s2}/${g.s3}</span>
            <span class="mbadge pink">羁绊${g.bond}</span>
          </div>
        </div>
      </div>
    `;
  }).join('') : '<div style="grid-column:1/-1;color:var(--text-muted);font-size:13px">当前快照未包含冠位从者数据（导入国服最新 toplogin 后自动展示）</div>';

  // Class Distribution
  const totalCN = Object.keys(SVT_DICT).length || 1;
  document.getElementById('dexProgressTag').textContent = `图鉴 ${svts.length} / ${totalCN} (${(svts.length / totalCN * 100).toFixed(1)}%)`;
  const classCounts = {};
  for (const s of svts) {
    const c = s.info.cls;
    classCounts[c] = (classCounts[c] || 0) + 1;
  }
  const classEntries = Object.entries(classCounts).sort((a, b) => b[1] - a[1]);
  const maxC = classEntries[0]?.[1] || 1;
  document.getElementById('classChart').innerHTML = classEntries.map(([cls, cnt]) => `
    <div class="bar-row">
      <div class="bar-label">${CLASS_CN[cls] || cls}</div>
      <div class="bar-track"><div class="bar-fill" style="width:${(cnt / maxC * 100).toFixed(1)}%"></div></div>
      <div class="bar-val">${cnt}</div>
    </div>
  `).join('');

  // Mastery KPIs & Bond Chart
  const ssrCnt = svts.filter(s => s.info.rarity === 5).length;
  const srCnt = svts.filter(s => s.info.rarity === 4).length;
  const s310Cnt = svts.filter(s => s.s1 === 10 && s.s2 === 10 && s.s3 === 10).length;
  const grailCnt = svts.filter(s => s.exc > 0).length;
  const fou2000Cnt = svts.filter(s => s.fAtk >= 2000 && s.fHp >= 2000).length;
  const bond10Plus = svts.filter(s => s.bond >= 10).length;
  const bond15 = svts.filter(s => s.bond >= 15).length;

  document.getElementById('bond10Tag').textContent = `羁绊10+ 共 ${bond10Plus} 位 (满15绊 ${bond15} 位)`;
  document.getElementById('masteryKpis').innerHTML = `
    <div class="kpi-box"><div class="k">五星 / 四星</div><div class="v">${ssrCnt} <span style="font-size:12px;color:var(--text-sub)">/ ${srCnt}</span></div></div>
    <div class="kpi-box"><div class="k">310 从者</div><div class="v">${s310Cnt}</div></div>
    <div class="kpi-box"><div class="k">喂杯 / 2000芙</div><div class="v">${grailCnt} <span style="font-size:12px;color:var(--text-sub)">/ ${fou2000Cnt}</span></div></div>
  `;

  const bondBuckets = [
    { label: '羁绊 15 (满)', cnt: bond15, cls: 'gold' },
    { label: '羁绊 11~14', cnt: svts.filter(s => s.bond >= 11 && s.bond <= 14).length, cls: 'gold' },
    { label: '羁绊 10', cnt: svts.filter(s => s.bond === 10).length, cls: 'purple' },
    { label: '羁绊 6~9', cnt: svts.filter(s => s.bond >= 6 && s.bond <= 9).length, cls: '' },
    { label: '羁绊 0~5', cnt: svts.filter(s => s.bond <= 5).length, cls: '' },
  ];
  const maxB = Math.max(...bondBuckets.map(b => b.cnt), 1);
  document.getElementById('bondChart').innerHTML = bondBuckets.map(b => `
    <div class="bar-row">
      <div class="bar-label">${b.label}</div>
      <div class="bar-track"><div class="bar-fill ${b.cls}" style="width:${(b.cnt / maxB * 100).toFixed(1)}%"></div></div>
      <div class="bar-val">${b.cnt}</div>
    </div>
  `).join('');
}

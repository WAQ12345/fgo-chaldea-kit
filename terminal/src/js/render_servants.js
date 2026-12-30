// ==================== BATCHED SERVANT GRID (24 + IntersectionObserver) & ENHANCEMENT ====================
const SVT_BATCH_SIZE = 24;
let svtFilteredList = [];
let svtRenderedCount = 0;
let svtObserver = null;

function populateClassSelect() {
  const sel = document.getElementById('svtClass');
  if (!sel) return;
  const present = new Set(SVT_INDEX.map(s => s.info.cls));
  sel.innerHTML = '<option value="all">全部职阶</option>' +
    [...present].map(c => `<option value="${c}">${CLASS_CN[c] || c}</option>`).join('');
}

function buildServantCardHtml(s) {
  const rCls = s.info.rarity === 5 ? 'ssr' : s.info.rarity === 4 ? 'sr' : 'r';
  const is310 = s.s1 === 10 && s.s2 === 10 && s.s3 === 10;
  const fallback = classCrestDataUri(s.info.cls);
  const extras = [];
  if (s.fAtk >= 2000) extras.push('<span class="mbadge gold">2000芙</span>');
  (s.appends || []).forEach((lv, idx) => {
    if (lv > 0) extras.push(`<span class="mbadge ${lv === 10 ? 'gold' : ''}">追${idx + 1}:${lv}</span>`);
  });
  if (s.pawSum > 0) extras.push(`<span class="mbadge gold">足迹+${s.pawSum}</span>`);
  if (s.codeCount > 0) extras.push(`<span class="mbadge">纹章×${s.codeCount}</span>`);

  return `
    <div class="svt-card ${rCls}">
      <div class="svt-card-head">
        <div class="avatar-wrap r${s.info.rarity}">
          <img class="svt-avatar" crossorigin="anonymous" src="${s.info.face || fallback}" alt="${s.info.name}" loading="lazy" decoding="async"
            onload="this.parentElement.classList.add('loaded')"
            onerror="this.onerror=null;this.src='${fallback}';this.parentElement.classList.add('loaded')" />
        </div>
        <div class="svt-card-body">
          <div class="svt-card-top">
            <div class="svt-name" title="${s.info.name}">${s.isGrand ? '👑 ' : ''}${s.info.name}</div>
            <div class="svt-lv">Lv.${s.lv}</div>
          </div>
          <div class="svt-meta-line">
            <span>${'★'.repeat(Math.max(s.info.rarity, 0)) || '★0'} · ${CLASS_CN[s.info.cls] || s.info.cls}</span>
            <span>ATK ${fmt(s.atk)}</span>
          </div>
        </div>
      </div>
      <div class="svt-stats-row">
        <div class="svt-stat-cell ${s.np >= 5 ? 'gold' : ''}"><div class="k">宝具</div><div class="v">NP ${s.np}</div></div>
        <div class="svt-stat-cell ${is310 ? 'green' : ''}"><div class="k">技能</div><div class="v">${s.s1}/${s.s2}/${s.s3}</div></div>
        <div class="svt-stat-cell ${s.bond >= 10 ? 'pink' : ''}"><div class="k">羁绊</div><div class="v">Lv.${s.bond}</div></div>
        <div class="svt-stat-cell ${s.coins >= 300 ? 'gold' : ''}"><div class="k">硬币</div><div class="v">${fmt(s.coins)}</div></div>
      </div>
      ${extras.length ? `<div class="svt-extra-row">${extras.join('')}</div>` : ''}
    </div>
  `;
}

function appendNextServantBatch() {
  const grid = document.getElementById('svtGrid');
  if (!grid || svtRenderedCount >= svtFilteredList.length) return;
  const oldSentinel = grid.querySelector('.svt-sentinel');
  if (oldSentinel) oldSentinel.remove();

  const nextSlice = svtFilteredList.slice(svtRenderedCount, svtRenderedCount + SVT_BATCH_SIZE);
  svtRenderedCount += nextSlice.length;
  grid.insertAdjacentHTML('beforeend', nextSlice.map(buildServantCardHtml).join(''));

  if (svtRenderedCount < svtFilteredList.length) {
    const sentinel = document.createElement('div');
    sentinel.className = 'svt-sentinel';
    sentinel.textContent = `已加载 ${svtRenderedCount} / ${svtFilteredList.length} 位 · 向下滚动自动加载下一批...`;
    grid.appendChild(sentinel);
    if (svtObserver) {
      svtObserver.disconnect();
      svtObserver.observe(sentinel);
    }
  }
}

function renderServantGrid() {
  const q = (document.getElementById('svtSearch')?.value || '').trim().toLowerCase();
  const rar = document.getElementById('svtRarity')?.value || 'all';
  const cls = document.getElementById('svtClass')?.value || 'all';
  const sort = document.getElementById('svtSort')?.value || 'lv';

  let list = SVT_INDEX;
  if (q) list = list.filter(s => s._search.includes(q));
  if (rar !== 'all') list = list.filter(s => String(s.info.rarity) === rar);
  if (cls !== 'all') list = list.filter(s => s.info.cls === cls);

  if (activeQuickFilter === 'grand') list = list.filter(s => s.isGrand);
  else if (activeQuickFilter === 'grailed') list = list.filter(s => s.exc > 0);
  else if (activeQuickFilter === 's310') list = list.filter(s => s.s1 === 10 && s.s2 === 10 && s.s3 === 10);
  else if (activeQuickFilter === 'ssrNot310') list = list.filter(s => s.info.rarity === 5 && !(s.s1 === 10 && s.s2 === 10 && s.s3 === 10));
  else if (activeQuickFilter === 'fou2000') list = list.filter(s => s.fAtk >= 2000 && s.fHp >= 2000);
  else if (activeQuickFilter === 'bond10') list = list.filter(s => s.bond >= 10);
  else if (activeQuickFilter === 'bondFarm') list = list.filter(s => s.bond >= 6 && s.bond <= 9);
  else if (activeQuickFilter === 'coin300') list = list.filter(s => s.coins >= 300);
  else if (activeQuickFilter === 'hasAppend') list = list.filter(s => (s.appends || []).some(lv => lv > 0));
  else if (activeQuickFilter === 'hasPaw') list = list.filter(s => (s.pawSum || 0) > 0);
  else if (activeQuickFilter === 'hasCode') list = list.filter(s => (s.codeCount || 0) > 0);

  svtFilteredList = [...list].sort((a, b) => {
    if (sort === 'lv') return b.lv - a.lv || b.info.rarity - a.info.rarity || b.bond - a.bond;
    if (sort === 'bond') return b.bond - a.bond || b.bondExp - a.bondExp;
    if (sort === 'rarity') return b.info.rarity - a.info.rarity || b.lv - a.lv;
    if (sort === 'np') return b.np - a.np || b.info.rarity - a.info.rarity;
    if (sort === 'coins') return b.coins - a.coins;
    if (sort === 'atk') return b.atk - a.atk;
    return 0;
  });

  document.getElementById('svtCountTag').textContent = `匹配 ${svtFilteredList.length} / ${SVT_INDEX.length} 位`;

  const grid = document.getElementById('svtGrid');
  if (!grid) return;
  grid.innerHTML = '';
  svtRenderedCount = 0;

  if (!svtObserver && typeof IntersectionObserver !== 'undefined') {
    svtObserver = new IntersectionObserver(entries => {
      if (entries.some(e => e.isIntersecting)) appendNextServantBatch();
    }, { rootMargin: '220px' });
  }

  if (!svtFilteredList.length) {
    grid.innerHTML = '<div class="svt-sentinel">没有符合当前筛选条件的从者。</div>';
    return;
  }
  appendNextServantBatch();
}

function renderEnhancement() {
  const svts = SVT_INDEX;
  const withAppend = svts.filter(s => (s.appends || []).some(lv => lv > 0));
  const totalAppendUnlocked = withAppend.reduce((sum, s) => sum + s.appends.filter(lv => lv > 0).length, 0);
  const totalAppendMax = withAppend.reduce((sum, s) => sum + s.appends.filter(lv => lv === 10).length, 0);
  const withPaw = svts.filter(s => (s.pawSum || 0) > 0);
  const totalPawPts = withPaw.reduce((sum, s) => sum + s.pawSum, 0);
  const withCode = svts.filter(s => (s.codeCount || 0) > 0);
  const totalCodeSlots = withCode.reduce((sum, s) => sum + s.codeCount, 0);

  document.getElementById('enhSummaryTag').textContent = `追加 ${withAppend.length} 位 · 足迹 ${withPaw.length} 位 · 纹章 ${withCode.length} 位`;
  document.getElementById('enhKpis').innerHTML = `
    <div class="kpi-box"><div class="k">已开追加技能从者</div><div class="v">${withAppend.length} 位</div><div class="s">共解锁 ${totalAppendUnlocked} 槽 · 满级 ${totalAppendMax}</div></div>
    <div class="kpi-box"><div class="k">指令卡强化 (足迹)</div><div class="v">${withPaw.length} 位</div><div class="s">累计 +${fmt(totalPawPts)} (约 ${Math.round(totalPawPts / 20)} 枚)</div></div>
    <div class="kpi-box"><div class="k">已刻印纹章从者</div><div class="v">${withCode.length} 位</div><div class="s">已装备 ${totalCodeSlots} 枚 · 图鉴 ${SNAPSHOT.master.ccCount || 0}</div></div>
    <div class="kpi-box"><div class="k">纹章开启器 / 移除器</div><div class="v">${getItemNum(5000)} / ${getItemNum(5001)} / ${getItemNum(5002)}</div><div class="s">迅/技/力开启器 · 移除器 ${getItemNum(5003)}</div></div>
  `;

  let ccSvts = svts.filter(s => {
    if (cmdCardFilterMode === 'paw') return (s.pawSum || 0) > 0;
    if (cmdCardFilterMode === 'code') return (s.codeCount || 0) > 0;
    return (s.pawSum || 0) > 0 || (s.codeCount || 0) > 0;
  }).sort((a, b) => (b.pawSum - a.pawSum) || (b.codeCount - a.codeCount) || (b.lv - a.lv));

  document.getElementById('cmdCardList').innerHTML = ccSvts.slice(0, 60).map(s => {
    const deck = CARD_DICT[s.id] || ['3', '1', '1', '2', '2'];
    const fallback = classCrestDataUri(s.info.cls);
    const slotsHtml = [0, 1, 2, 3, 4].map(i => {
      const meta = CARD_META[deck[i]] || { cls: 'arts', label: 'CARD ' + (i + 1) };
      const paw = (s.paws && s.paws[i]) || 0;
      const pawCls = paw >= 500 ? 'max' : (paw > 0 ? 'mid' : '');
      const codeVal = s.codes ? s.codes[i] : 0;
      let ccHtml = '<div class="cc-empty">未开槽</div>';
      if (codeVal === -1) ccHtml = '<div class="cc-empty" style="color:var(--cyan)">已开槽·空</div>';
      else if (typeof codeVal === 'string' && CC_DICT[codeVal]) {
        const cc = CC_DICT[codeVal];
        ccHtml = `<img crossorigin="anonymous" src="${cc[2]}" alt="${cc[0]}" loading="lazy" decoding="async" /><div class="cc-name" title="${cc[0]}">${cc[0]}</div>`;
      }
      return `<div class="cmd-slot ${meta.cls}"><div class="cmd-top"><span class="cmd-type">${meta.label}</span><span class="paw-badge ${pawCls}">+${paw}</span></div><div class="cc-box">${ccHtml}</div></div>`;
    }).join('');
    return `
      <div class="enh-row">
        <div class="enh-svt-head">
          <img class="svt-avatar r${s.info.rarity}" crossorigin="anonymous" src="${s.info.face || fallback}" alt="${s.info.name}" loading="lazy" decoding="async" onerror="this.onerror=null;this.src='${fallback}'" />
          <div style="min-width:0">
            <div style="font-family:var(--font-serif);font-size:13.5px;font-weight:700;color:var(--gold-bright);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${s.isGrand ? '👑 ' : ''}${s.info.name}</div>
            <div style="font-family:var(--font-mono);font-size:11px;color:var(--text-sub)">Lv.${s.lv} · ★${s.info.rarity} · ${CLASS_CN[s.info.cls] || s.info.cls}</div>
          </div>
        </div>
        <div class="cc-5grid">${slotsHtml}</div>
      </div>
    `;
  }).join('') || '<div style="color:var(--text-muted);font-size:13px">暂无指令卡强化或刻印记录</div>';

  const q = (document.getElementById('appendSearch')?.value || '').trim().toLowerCase();
  const slotF = document.getElementById('appendSlotFilter')?.value || 'all';
  let apList = withAppend;
  if (q) apList = apList.filter(s => s._search.includes(q));
  if (slotF !== 'all') apList = apList.filter(s => (s.appends[Number(slotF)] || 0) > 0);
  apList = [...apList].sort((a, b) => (b.isGrand - a.isGrand) || (b.lv - a.lv));

  document.getElementById('appendGrid').innerHTML = apList.slice(0, 80).map(s => {
    const fallback = classCrestDataUri(s.info.cls);
    const slots = s.appends.map((lv, idx) => `
      <div class="ap-slot ${lv === 10 ? 'max' : (lv > 0 ? 'on' : '')}">
        <div class="ap-k">${APPEND_SHORT[idx]}</div>
        <div class="ap-v">${lv > 0 ? 'Lv.' + lv : '—'}</div>
      </div>
    `).join('');
    return `
      <div class="append-card">
        <div style="display:flex;align-items:center;gap:10px">
          <img class="svt-avatar r${s.info.rarity}" crossorigin="anonymous" style="width:42px;height:42px" src="${s.info.face || fallback}" alt="${s.info.name}" loading="lazy" decoding="async" onerror="this.onerror=null;this.src='${fallback}'" />
          <div style="min-width:0;flex:1">
            <div style="font-family:var(--font-serif);font-size:13px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${s.isGrand ? '👑 ' : ''}${s.info.name}</div>
            <div style="font-family:var(--font-mono);font-size:11px;color:var(--text-sub)">Lv.${s.lv} · 宝${s.np} · 硬币 ${s.coins}</div>
          </div>
        </div>
        <div class="append-slots">${slots}</div>
      </div>
    `;
  }).join('') || '<div style="color:var(--text-muted);font-size:13px">暂无匹配的追加技能记录</div>';
}

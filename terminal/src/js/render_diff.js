// ==================== HISTORICAL SNAPSHOT DIFF VIEW ====================
function fmtDelta(n, suffix = '') {
  if (!n) return `<span class="delta-zero">0${suffix}</span>`;
  return n > 0
    ? `<span class="delta-pos">+${fmt(n)}${suffix}</span>`
    : `<span class="delta-neg">${fmt(n)}${suffix}</span>`;
}

function renderDiffView() {
  const area = document.getElementById('diffContentArea');
  if (!area) return;
  if (SNAPSHOT_HISTORY.length < 2) {
    area.innerHTML = `
      <div style="padding:26px;text-align:center;border:1px dashed var(--border);border-radius:10px;color:var(--text-sub)">
        <div style="font-size:15px;font-weight:700;margin-bottom:6px">需要至少 2 份历史快照即可生成成长对比</div>
        <div style="font-size:12.5px">请点击上方「选取两份 JSON 对比」或直接将 2 份不同日期的 <code>toplogin_*.json</code> 拖入页面窗口。</div>
      </div>
    `;
    return;
  }

  const oldId = document.getElementById('diffOldSelect')?.value;
  const newId = document.getElementById('diffNewSelect')?.value;
  const oldRec = SNAPSHOT_HISTORY.find(x => x.id === oldId) || SNAPSHOT_HISTORY[SNAPSHOT_HISTORY.length - 1];
  const newRec = SNAPSHOT_HISTORY.find(x => x.id === newId) || SNAPSHOT_HISTORY[0];

  const diff = computeSnapshotDiff(oldRec.snapshot, newRec.snapshot, getDictBundle());
  const k = diff.kpiDeltas;

  area.innerHTML = `
    <div class="kpi-row">
      <div class="kpi-box"><div class="k">圣晶石净变化</div><div class="v">${fmtDelta(k.stone)}</div><div class="s">呼符 ${fmtDelta(k.tickets)}</div></div>
      <div class="kpi-box"><div class="k">QP 净变化</div><div class="v">${fmtDelta(Math.round(k.qp / 1e4), '万')}</div><div class="s">金苹果 ${fmtDelta(k.goldApples)}</div></div>
      <div class="kpi-box"><div class="k">圣杯 / 传承结晶</div><div class="v">${fmtDelta(k.grails)} / ${fmtDelta(k.lores)}</div><div class="s">登录天数 ${fmtDelta(k.totalLogin, '天')}</div></div>
      <div class="kpi-box"><div class="k">新入库 / 升宝 / 升绊</div><div class="v">+${diff.newServants.length} / ${diff.npUpgrades.length} / ${diff.bondUpgrades.length}</div><div class="s">Lv.100+ 里程碑 ${diff.lvMilestones.length} 项</div></div>
    </div>

    <div class="grid-2">
      <div class="panel" style="margin-bottom:0">
        <div class="panel-head"><div class="panel-title"><h2>灵基成长变化 (新增 / 升宝 / 升绊 / 冲级)</h2></div></div>
        ${diff.newServants.length ? `<div style="margin-bottom:10px"><b>新入库从者 (${diff.newServants.length})：</b> ${diff.newServants.map(s => `<span class="pill-tag pill-gold" style="margin:2px">★${s.rarity} ${s.name}</span>`).join('')}</div>` : ''}
        ${diff.npUpgrades.length ? `<div style="margin-bottom:10px"><b>宝具提升：</b> ${diff.npUpgrades.map(s => `<span class="pill-tag pill-cyan" style="margin:2px">${s.name} NP${s.from}→${s.to}</span>`).join('')}</div>` : ''}
        ${diff.lvMilestones.length ? `<div style="margin-bottom:10px"><b>等级突破：</b> ${diff.lvMilestones.map(s => `<span class="pill-tag pill-green" style="margin:2px">${s.name} Lv.${s.from}→${s.to}</span>`).join('')}</div>` : ''}
        ${diff.bondUpgrades.length ? `<div style="margin-bottom:10px"><b>羁绊提升 (${diff.bondUpgrades.length})：</b> ${diff.bondUpgrades.slice(0, 15).map(s => `<span class="pill-tag pill-violet" style="margin:2px">${s.name} ${s.from}→${s.to}</span>`).join('')}</div>` : ''}
        ${diff.classScoreDeltas.length ? `<div><b>职阶星图推进：</b> ${diff.classScoreDeltas.map(c => `<span class="pill-tag pill-gold" style="margin:2px">${c.name} ${c.from}→${c.to} (${c.delta > 0 ? '+' + c.delta : c.delta})</span>`).join('')}</div>` : ''}
        ${(!diff.newServants.length && !diff.npUpgrades.length && !diff.lvMilestones.length && !diff.bondUpgrades.length && !diff.classScoreDeltas.length) ? '<div style="color:var(--text-muted);font-size:12.5px">两份快照之间暂无从者或星图变动。</div>' : ''}
      </div>

      <div class="panel" style="margin-bottom:0">
        <div class="panel-head"><div class="panel-title"><h2>关键素材与道具净增减 (Top 20)</h2></div></div>
        <div style="max-height:300px;overflow-y:auto">
          <table class="chaldea-table">
            <thead><tr><th>道具/素材</th><th>旧库存</th><th>新库存</th><th>净变化</th></tr></thead>
            <tbody>
              ${diff.materialDeltas.slice(0, 20).map(m => `
                <tr><td><b>${m.name}</b></td><td style="font-family:var(--font-mono)">${fmt(m.from)}</td><td style="font-family:var(--font-mono)">${fmt(m.to)}</td><td>${fmtDelta(m.delta)}</td></tr>
              `).join('') || '<tr><td colspan="4" style="color:var(--text-muted);text-align:center">道具库存无变化</td></tr>'}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  `;
}

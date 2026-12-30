// ==================== VISUAL CANVAS 2D MASTER CARD PNG EXPORTER (DIY) ====================
const CARD_PALETTES = {
  'avalon-light': {
    bg1: '#f8fbff', bg2: '#e7f0fb', heroBg: '#ffffff', card: '#ffffff', card2: '#f3f7fd',
    border: '#cba553', borderSoft: 'rgba(180,125,30,0.28)', text: '#0f1f38', sub: '#4a6285',
    gold: '#b47d1e', gold2: '#e3b857', accent: '#0284c7', accentSoft: 'rgba(2,132,199,0.12)',
    goldSoft: 'rgba(180,125,30,0.12)', green: '#059669', greenSoft: 'rgba(5,150,105,0.12)',
    rose: '#e11d48', track: '#d8e4f3', shadow: 'rgba(15,31,56,0.08)', dark: false,
  },
  'ivory-warm': {
    bg1: '#fffdf8', bg2: '#f2e8d7', heroBg: '#fffcf5', card: '#fcf7ee', card2: '#f5ede0',
    border: '#b88326', borderSoft: 'rgba(168,111,21,0.28)', text: '#261d14', sub: '#62503e',
    gold: '#a86f15', gold2: '#d9a441', accent: '#2563eb', accentSoft: 'rgba(37,99,235,0.11)',
    goldSoft: 'rgba(168,111,21,0.13)', green: '#047857', greenSoft: 'rgba(4,120,87,0.12)',
    rose: '#be123c', track: '#e3d7c3', shadow: 'rgba(38,29,20,0.08)', dark: false,
  },
  'sheba-dark': {
    bg1: '#0b1830', bg2: '#040914', heroBg: '#0e203d', card: '#102342', card2: '#0c1b34',
    border: '#d4af5a', borderSoft: 'rgba(212,175,90,0.30)', text: '#f1f6fd', sub: '#9bb4da',
    gold: '#f5da8c', gold2: '#d4af5a', accent: '#38bdf8', accentSoft: 'rgba(56,189,248,0.16)',
    goldSoft: 'rgba(245,218,140,0.14)', green: '#34d399', greenSoft: 'rgba(52,211,153,0.15)',
    rose: '#fb7185', track: '#1a3158', shadow: 'rgba(0,0,0,0.35)', dark: true,
  },
  'crimson-alter': {
    bg1: '#231025', bg2: '#0d0610', heroBg: '#2b132e', card: '#2d1631', card2: '#221026',
    border: '#e8b364', borderSoft: 'rgba(232,179,100,0.32)', text: '#fbf3f7', sub: '#d3b2c6',
    gold: '#fde09e', gold2: '#e8b364', accent: '#f43f5e', accentSoft: 'rgba(244,63,94,0.18)',
    goldSoft: 'rgba(253,224,158,0.15)', green: '#34d399', greenSoft: 'rgba(52,211,153,0.15)',
    rose: '#fb7185', track: '#3d1e42', shadow: 'rgba(0,0,0,0.40)', dark: true,
  },
};

const CARD_DIY_STORAGE_KEY = 'chaldea_card_diy_v1';
const CARD_IMG_CACHE = new Map();
const CARD_IMG_INFLIGHT = new Map();
let _cardRenderSeq = 0;

function decodeImageElement(src, useCrossOrigin, timeoutMs) {
  return new Promise(resolve => {
    const img = new Image();
    if (useCrossOrigin) img.crossOrigin = 'anonymous';
    let done = false;
    const finish = (val) => {
      if (done) return;
      done = true;
      resolve(val);
    };
    const timer = setTimeout(() => finish(null), timeoutMs);
    img.onload = () => {
      clearTimeout(timer);
      finish(img.naturalWidth > 0 ? img : null);
    };
    img.onerror = () => {
      clearTimeout(timer);
      finish(null);
    };
    img.src = src;
  });
}

async function fetchBlobImage(url, cacheMode, timeoutMs) {
  if (typeof fetch !== 'function') return null;
  const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
  try {
    const resp = await fetch(url, {
      mode: 'cors',
      credentials: 'omit',
      cache: cacheMode,
      signal: ctrl ? ctrl.signal : undefined,
    });
    if (!resp || !resp.ok) return null;
    const blob = await resp.blob();
    if (!blob || blob.size === 0) return null;
    const objUrl = URL.createObjectURL(blob);
    const img = await decodeImageElement(objUrl, false, Math.min(timeoutMs, 5000));
    if (!img) URL.revokeObjectURL(objUrl);
    return img;
  } catch (e) {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function loadCorsImage(url, timeoutMs = 10000) {
  if (!url) return Promise.resolve(null);
  const cached = CARD_IMG_CACHE.get(url);
  if (cached && cached.naturalWidth > 0) return Promise.resolve(cached);
  if (CARD_IMG_INFLIGHT.has(url)) return CARD_IMG_INFLIGHT.get(url);

  const task = (async () => {
    // 1. Data/Blob URIs decode directly without CORS
    if (/^(data:|blob:)/i.test(url)) {
      const localImg = await decodeImageElement(url, false, timeoutMs);
      if (localImg) CARD_IMG_CACHE.set(url, localImg);
      return localImg;
    }

    // 2. Fetch via CORS -> same-origin blob: URL (completely immune to non-CORS <img> cache pollution!)
    let img = await fetchBlobImage(url, 'force-cache', timeoutMs);
    if (!img) {
      img = await fetchBlobImage(url, 'reload', timeoutMs);
    }

    // 3. Fallback: Image with crossOrigin='anonymous' + cache-busting query param
    if (!img) {
      const sep = url.includes('?') ? '&' : '?';
      img = await decodeImageElement(`${url}${sep}_cors=1`, true, timeoutMs);
    }

    // Only cache valid loaded images (never cache failures/timeouts as null)
    if (img && img.naturalWidth > 0) {
      CARD_IMG_CACHE.set(url, img);
      return img;
    }
    return null;
  })().finally(() => {
    CARD_IMG_INFLIGHT.delete(url);
  });

  CARD_IMG_INFLIGHT.set(url, task);
  return task;
}

function drawRoundRect(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function drawClippedImage(ctx, img, x, y, w, h, r, pal, fallbackText) {
  ctx.save();
  drawRoundRect(ctx, x, y, w, h, r);
  ctx.clip();
  if (img && img.naturalWidth > 0) {
    const scale = Math.max(w / img.naturalWidth, h / img.naturalHeight);
    const dw = img.naturalWidth * scale;
    const dh = img.naturalHeight * scale;
    ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
  } else {
    const g = ctx.createLinearGradient(x, y, x + w, y + h);
    g.addColorStop(0, pal.dark ? '#18335c' : '#dce8f8');
    g.addColorStop(1, pal.dark ? '#0b1830' : '#c6d8f0');
    ctx.fillStyle = g;
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = pal.gold;
    ctx.font = `800 ${Math.round(w * 0.28)}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(fallbackText || '★', x + w / 2, y + h / 2);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
  }
  ctx.restore();
}

function drawPill(ctx, x, y, text, bg, fg, font = '700 13px sans-serif', padX = 9, h = 22) {
  ctx.save();
  ctx.font = font;
  const tw = ctx.measureText(text).width;
  const pw = tw + padX * 2;
  ctx.fillStyle = bg;
  drawRoundRect(ctx, x, y, pw, h, h / 2);
  ctx.fill();
  ctx.fillStyle = fg;
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x + padX, y + h / 2 + 0.5);
  ctx.restore();
  return pw;
}

function drawAstrolabeWatermark(ctx, cx, cy, r, pal) {
  ctx.save();
  ctx.translate(cx, cy);
  const rad = ctx.createRadialGradient(0, 0, r * 0.05, 0, 0, r * 1.15);
  rad.addColorStop(0, pal.dark ? 'rgba(56,189,248,0.16)' : 'rgba(2,132,199,0.10)');
  rad.addColorStop(0.55, pal.dark ? 'rgba(245,218,140,0.08)' : 'rgba(180,125,30,0.06)');
  rad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = rad;
  ctx.beginPath();
  ctx.arc(0, 0, r * 1.15, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = pal.dark ? 'rgba(245,218,140,0.22)' : 'rgba(180,125,30,0.18)';
  ctx.lineWidth = 1.6;
  ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.stroke();

  ctx.setLineDash([5, 5]);
  ctx.strokeStyle = pal.dark ? 'rgba(56,189,248,0.24)' : 'rgba(2,132,199,0.18)';
  ctx.beginPath(); ctx.arc(0, 0, r * 0.78, 0, Math.PI * 2); ctx.stroke();
  ctx.setLineDash([]);

  ctx.save();
  ctx.rotate(-0.45);
  ctx.strokeStyle = pal.dark ? 'rgba(245,218,140,0.20)' : 'rgba(180,125,30,0.16)';
  ctx.beginPath(); ctx.ellipse(0, 0, r * 1.04, r * 0.36, 0, 0, Math.PI * 2); ctx.stroke();
  ctx.restore();

  ctx.save();
  ctx.rotate(0.55);
  ctx.strokeStyle = pal.dark ? 'rgba(56,189,248,0.20)' : 'rgba(2,132,199,0.15)';
  ctx.beginPath(); ctx.ellipse(0, 0, r * 0.94, r * 0.30, 0, 0, Math.PI * 2); ctx.stroke();
  ctx.restore();

  ctx.fillStyle = pal.dark ? 'rgba(245,218,140,0.22)' : 'rgba(180,125,30,0.16)';
  ctx.beginPath();
  ctx.moveTo(0, -r * 0.38); ctx.lineTo(r * 0.08, -r * 0.08);
  ctx.lineTo(r * 0.38, 0); ctx.lineTo(r * 0.08, r * 0.08);
  ctx.lineTo(0, r * 0.38); ctx.lineTo(-r * 0.08, r * 0.08);
  ctx.lineTo(-r * 0.38, 0); ctx.lineTo(-r * 0.08, -r * 0.08);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawChaldeaEmblem(ctx, cx, cy, r, pal) {
  ctx.save();
  ctx.translate(cx, cy);
  const bg = ctx.createLinearGradient(-r, -r, r, r);
  bg.addColorStop(0, pal.dark ? '#132a52' : '#0c2142');
  bg.addColorStop(1, pal.dark ? '#071124' : '#183766');
  ctx.fillStyle = bg;
  ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill();

  ctx.strokeStyle = pal.gold2;
  ctx.lineWidth = 2.4;
  ctx.beginPath(); ctx.arc(0, 0, r - 1.5, 0, Math.PI * 2); ctx.stroke();

  ctx.strokeStyle = '#5ce1ff';
  ctx.lineWidth = 1.2;
  ctx.setLineDash([3, 3]);
  ctx.beginPath(); ctx.arc(0, 0, r * 0.72, 0, Math.PI * 2); ctx.stroke();
  ctx.setLineDash([]);

  ctx.save();
  ctx.rotate(-0.48);
  ctx.strokeStyle = pal.gold2;
  ctx.lineWidth = 1.4;
  ctx.beginPath(); ctx.ellipse(0, 0, r * 0.78, r * 0.27, 0, 0, Math.PI * 2); ctx.stroke();
  ctx.restore();

  ctx.fillStyle = '#2596e8';
  ctx.beginPath(); ctx.arc(0, 0, r * 0.33, 0, Math.PI * 2); ctx.fill();

  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.moveTo(0, -r * 0.56); ctx.lineTo(r * 0.11, -r * 0.11);
  ctx.lineTo(r * 0.56, 0); ctx.lineTo(r * 0.11, r * 0.11);
  ctx.lineTo(0, r * 0.56); ctx.lineTo(-r * 0.11, r * 0.11);
  ctx.lineTo(-r * 0.56, 0); ctx.lineTo(-r * 0.11, -r * 0.11);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function fitText(ctx, text, maxW) {
  const s = String(text || '');
  if (ctx.measureText(s).width <= maxW) return s;
  let cut = s.length;
  while (cut > 1 && ctx.measureText(s.slice(0, cut) + '…').width > maxW) cut--;
  return s.slice(0, cut) + '…';
}

function formatFriendCodeDisplay(code) {
  const digits = String(code || '').replace(/\D/g, '');
  if (digits.length === 12) return `${digits.slice(0, 3)},${digits.slice(3, 6)},${digits.slice(6, 9)},${digits.slice(9, 12)}`;
  if (digits.length === 9) return `${digits.slice(0, 3)},${digits.slice(3, 6)},${digits.slice(6, 9)}`;
  return String(code || '');
}

function getCardDiyConfig() {
  const chk = (id, def) => {
    const el = document.getElementById(id);
    return el ? !!el.checked : def;
  };
  return {
    theme: document.getElementById('cardThemeSelect')?.value || 'avalon-light',
    showKpi: chk('cardShowKpi', true),
    showAce: chk('cardShowAce', true),
    showGrands: chk('cardShowGrands', true),
    showClassBoard: chk('cardShowClassBoard', true),
    showSupport: chk('cardShowSupport', true),
    supportDeckIdx: Number(document.getElementById('cardSupportDeckSelect')?.value || 0),
    showRaid: chk('cardShowRaid', false),
    showHighlights: chk('cardShowHighlights', false),
    showFriendCode: chk('cardShowFriendCode', false),
    hideStone: chk('cardHideStone', false),
    customBio: (document.getElementById('cardCustomBio')?.value || '').trim(),
  };
}

function applyCardDiyToControls(cfg) {
  const setChk = (id, val) => {
    const el = document.getElementById(id);
    if (el && typeof val === 'boolean') el.checked = val;
  };
  setChk('cardShowKpi', cfg.showKpi);
  setChk('cardShowAce', cfg.showAce);
  setChk('cardShowGrands', cfg.showGrands);
  setChk('cardShowClassBoard', cfg.showClassBoard);
  setChk('cardShowSupport', cfg.showSupport);
  setChk('cardShowRaid', cfg.showRaid);
  setChk('cardShowHighlights', cfg.showHighlights);
  setChk('cardShowFriendCode', cfg.showFriendCode);
  setChk('cardHideStone', cfg.hideStone);
  const bio = document.getElementById('cardCustomBio');
  if (bio && typeof cfg.customBio === 'string') bio.value = cfg.customBio;
  const sel = document.getElementById('cardThemeSelect');
  if (sel && cfg.theme && CARD_PALETTES[cfg.theme]) sel.value = cfg.theme;
}

function saveCardDiyConfig() {
  try {
    localStorage.setItem(CARD_DIY_STORAGE_KEY, JSON.stringify(getCardDiyConfig()));
  } catch (e) {}
}

function loadCardDiyConfig() {
  try {
    const raw = localStorage.getItem(CARD_DIY_STORAGE_KEY);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch (e) {
    return null;
  }
}

function onCardDiyChanged() {
  const deckSel = document.getElementById('cardSupportDeckSelect');
  const showSup = document.getElementById('cardShowSupport')?.checked ?? true;
  if (deckSel && deckSel.options.length > 1) {
    deckSel.style.display = showSup ? 'inline-block' : 'none';
  }
  saveCardDiyConfig();
  renderMasterCardPreview();
}

function applyCardPreset(preset) {
  const hasRaid = !!(SNAPSHOT.raid && SNAPSHOT.raid.hasRecords && SNAPSHOT.raid.events?.length);
  if (preset === 'social') {
    applyCardDiyToControls({
      showKpi: true, showAce: true, showGrands: false, showClassBoard: false,
      showSupport: true, showRaid: false, showHighlights: false,
      showFriendCode: true, hideStone: true,
    });
  } else if (preset === 'raid') {
    applyCardDiyToControls({
      showKpi: true, showAce: true, showGrands: true, showClassBoard: true,
      showSupport: false, showRaid: hasRaid, showHighlights: true,
      showFriendCode: false, hideStone: false,
    });
  } else {
    applyCardDiyToControls({
      showKpi: true, showAce: true, showGrands: true, showClassBoard: true,
      showSupport: true, showRaid: hasRaid, showHighlights: true,
    });
  }
  onCardDiyChanged();
}

function retryMasterCardImages() {
  CARD_IMG_CACHE.clear();
  renderMasterCardPreview();
}

function openMasterCardModal() {
  const curTheme = document.documentElement.getAttribute('data-theme') || 'avalon-light';
  const saved = loadCardDiyConfig();
  if (saved) {
    applyCardDiyToControls(saved);
  }
  const sel = document.getElementById('cardThemeSelect');
  if (sel && !saved?.theme) sel.value = curTheme;

  // Populate support deck selector if multiple decks exist
  const decks = SNAPSHOT.mining?.supportDecks || [];
  const deckSel = document.getElementById('cardSupportDeckSelect');
  if (deckSel) {
    deckSel.innerHTML = decks.map((d, idx) => `<option value="${idx}">${d.name || ('助战' + (idx + 1))}</option>`).join('');
    if (saved && saved.supportDeckIdx < decks.length) {
      deckSel.value = String(saved.supportDeckIdx);
    }
    const showSup = document.getElementById('cardShowSupport')?.checked ?? true;
    deckSel.style.display = (decks.length > 1 && showSup) ? 'inline-block' : 'none';
  }

  // Toggle visibility/availability of Raid option
  const hasRaid = !!(SNAPSHOT.raid && SNAPSHOT.raid.hasRecords && SNAPSHOT.raid.events?.length);
  const raidWrap = document.getElementById('cardShowRaidWrap');
  if (raidWrap) {
    raidWrap.style.opacity = hasRaid ? '1' : '0.45';
    raidWrap.title = hasRaid ? '展示柱子战刷取战绩' : '当前存档无柱子战记录';
  }

  openModal('masterCardModal');
  renderMasterCardPreview();
}

async function renderMasterCardPreview() {
  const canvas = document.getElementById('masterCardCanvas');
  if (!canvas) return;
  const seq = ++_cardRenderSeq;

  const cfg = getCardDiyConfig();
  const pal = CARD_PALETTES[cfg.theme] || CARD_PALETTES['avalon-light'];
  const m = SNAPSHOT.master;
  const svts = SVT_INDEX;

  // Support deck selection
  const decks = SNAPSHOT.mining?.supportDecks || [];
  const chosenDeck = decks[cfg.supportDeckIdx] || decks[0] || null;
  const supportSlots = (cfg.showSupport && chosenDeck && chosenDeck.slots.length > 0)
    ? chosenDeck.slots.slice(0, 9)
    : [];
  const hasSupport = supportSlots.length > 0;

  // Raid event data
  const raidEv = (cfg.showRaid && SNAPSHOT.raid && SNAPSHOT.raid.hasRecords && SNAPSHOT.raid.events?.length)
    ? SNAPSHOT.raid.events[0]
    : null;

  // Grands / Top 9 Servants
  const highlights = (SNAPSHOT.grands && SNAPSHOT.grands.length)
    ? SNAPSHOT.grands.slice(0, 9).map(g => {
        const info = getSvtInfo(g.id);
        return {
          id: g.id, slot: GRAND_SLOTS[g.graphId] || '冠位',
          name: info.name, face: info.face, rarity: info.rarity,
          lv: g.lv, np: g.np, sk: `${g.s1}/${g.s2}/${g.s3}`, bond: g.bond,
        };
      })
    : [...svts].sort((a, b) => b.lv - a.lv || b.bond - a.bond).slice(0, 9).map(s => ({
        id: s.id, slot: CLASS_CN[s.info.cls] || s.info.cls,
        name: s.info.name, face: s.info.face, rarity: s.info.rarity,
        lv: s.lv, np: s.np, sk: `${s.s1}/${s.s2}/${s.s3}`, bond: s.bond,
      }));
  const hasGrands = cfg.showGrands && highlights.length > 0;
  const grandRows = hasGrands ? Math.ceil(highlights.length / 3) : 0;

  // Ace Servant for Hero portrait medallion
  const aceSvt = cfg.showAce
    ? ([...highlights].sort((a, b) => b.lv - a.lv || b.bond - a.bond || b.np - a.np)[0] || null)
    : null;

  // Collect all image URLs required for current DIY selection
  const urls = new Set();
  if (aceSvt?.face) urls.add(aceSvt.face);
  if (hasGrands) {
    highlights.forEach(h => { if (h.face) urls.add(h.face); });
  }
  if (hasSupport) {
    supportSlots.forEach(sl => {
      const sf = getSvtInfo(sl.svtId).face;
      if (sf) urls.add(sf);
      if (sl.ceId) {
        const cf = getEquipInfo(sl.ceId).face;
        if (cf) urls.add(cf);
      }
    });
  }

  // Compute exact dynamic height based on enabled sections
  const heroH = cfg.customBio ? 186 : 168;
  const kpiH = 112;
  const grandsBlockH = hasGrands ? (36 + grandRows * 136 - 16) : 0;
  const classBoardH = 178;
  const raidPillarCount = raidEv ? Math.min(4, (raidEv.pillars || []).length) : 0;
  const raidBlockH = raidEv ? (142 + (raidPillarCount > 0 ? 74 : 0)) : 0;
  const highlightsH = 132;
  const supportRows = hasSupport ? Math.ceil(supportSlots.length / 3) : 0;
  const supportBlockH = hasSupport ? (36 + supportRows * 134 - 16) : 0;

  let totalH = 56 + heroH;
  if (cfg.showKpi) totalH += 22 + kpiH;
  if (hasGrands) totalH += 34 + grandsBlockH;
  if (cfg.showClassBoard) totalH += 34 + classBoardH;
  if (raidEv) totalH += 34 + raidBlockH;
  if (cfg.showHighlights) totalH += 34 + highlightsH;
  if (hasSupport) totalH += 34 + supportBlockH;
  totalH += 82; // clean footer margin

  const updateImgStatus = (doneCount, totalCount, finished) => {
    const el = document.getElementById('cardImgStatus');
    if (!el || seq !== _cardRenderSeq) return;
    if (totalCount === 0) {
      el.textContent = '✓ 纯文字/进度卡片模式（无需外部立绘）';
      return;
    }
    if (!finished) {
      el.textContent = `⏳ 正在加载立绘图标 (${doneCount}/${totalCount})…`;
    } else if (doneCount >= totalCount) {
      el.textContent = `✓ 全部立绘图标已就绪 (${doneCount}/${totalCount})，可直接保存高清 PNG`;
    } else {
      el.textContent = `⚠ 已加载 ${doneCount}/${totalCount} 个立绘图标（离线或网络波动时可点右上角「刷新图标」重试）`;
    }
  };

  const drawPoster = () => {
    if (seq !== _cardRenderSeq) return;
    const W = 1280;
    const H = totalH;
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');

    // 1. Background gradient
    const bgGrad = ctx.createLinearGradient(0, 0, W, H);
    bgGrad.addColorStop(0, pal.bg1);
    bgGrad.addColorStop(1, pal.bg2);
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, W, H);

    // Subtle astrolabe watermarks
    drawAstrolabeWatermark(ctx, W - 210, 140, 210, pal);
    drawAstrolabeWatermark(ctx, 130, H - 180, 150, pal);

    // Outer double ornamental gold frame
    const frameGrad = ctx.createLinearGradient(0, 0, W, H);
    frameGrad.addColorStop(0, pal.gold2);
    frameGrad.addColorStop(0.5, pal.accent);
    frameGrad.addColorStop(1, pal.gold2);
    ctx.strokeStyle = frameGrad;
    ctx.lineWidth = 3;
    drawRoundRect(ctx, 24, 24, W - 48, H - 48, 24);
    ctx.stroke();

    ctx.strokeStyle = pal.borderSoft;
    ctx.lineWidth = 1;
    drawRoundRect(ctx, 34, 34, W - 68, H - 68, 18);
    ctx.stroke();

    // 2. HERO BANNER
    let curY = 56;
    ctx.save();
    ctx.fillStyle = pal.heroBg;
    ctx.shadowColor = pal.shadow;
    ctx.shadowBlur = 22;
    ctx.shadowOffsetY = 6;
    drawRoundRect(ctx, 56, curY, W - 112, heroH, 18);
    ctx.fill();
    ctx.restore();

    ctx.strokeStyle = pal.borderSoft;
    ctx.lineWidth = 1.5;
    drawRoundRect(ctx, 56, curY, W - 112, heroH, 18);
    ctx.stroke();

    const heroMidY = curY + heroH / 2;
    drawChaldeaEmblem(ctx, 122, heroMidY, 42, pal);

    ctx.fillStyle = pal.accent;
    ctx.font = '700 15px monospace';
    ctx.fillText('CHALDEA SECURITY ORGANIZATION  //  MASTER DOSSIER', 184, curY + 38);

    ctx.fillStyle = pal.text;
    ctx.font = '800 44px "Noto Serif SC", "Microsoft YaHei", serif';
    const maxNameW = aceSvt ? 480 : 820;
    const mName = fitText(ctx, m.name || 'Master', maxNameW);
    ctx.fillText(mName, 184, curY + 90);
    const nameW = ctx.measureText(mName).width;

    drawPill(ctx, 198 + nameW, curY + 60, `Lv.${m.lv}`, pal.gold, pal.dark ? '#081120' : '#ffffff', '800 18px monospace', 14, 30);

    ctx.fillStyle = pal.sub;
    ctx.font = '600 17px monospace';
    const fcStr = cfg.showFriendCode && (m.friendCode || m.uid)
      ? `UID / 好友码：${formatFriendCodeDisplay(m.friendCode || m.uid)}`
      : '好友码：已隐私隐藏';
    ctx.fillText(`${fcStr}    ·    累计登录 ${fmt(m.totalLogin)} 天`, 184, curY + 132);

    if (cfg.customBio) {
      drawPill(ctx, 184, curY + 146, `✎ ${fitText(ctx, cfg.customBio, aceSvt ? 540 : 940)}`, pal.goldSoft, pal.gold, '700 14px sans-serif', 12, 26);
    }

    if (aceSvt) {
      const mx = W - 154;
      const my = heroMidY;
      const mr = 58;
      ctx.save();
      ctx.strokeStyle = pal.gold2;
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(mx, my, mr + 5, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.arc(mx, my, mr, 0, Math.PI * 2); ctx.clip();
      const aceImg = CARD_IMG_CACHE.get(aceSvt.face);
      if (aceImg && aceImg.naturalWidth > 0) {
        const sc = Math.max((mr * 2) / aceImg.naturalWidth, (mr * 2) / aceImg.naturalHeight);
        ctx.drawImage(aceImg, mx - (aceImg.naturalWidth * sc) / 2, my - (aceImg.naturalHeight * sc) / 2, aceImg.naturalWidth * sc, aceImg.naturalHeight * sc);
      } else {
        const g = ctx.createLinearGradient(mx - mr, my - mr, mx + mr, my + mr);
        g.addColorStop(0, pal.dark ? '#18335c' : '#dce8f8');
        g.addColorStop(1, pal.dark ? '#0b1830' : '#c6d8f0');
        ctx.fillStyle = g;
        ctx.fillRect(mx - mr, my - mr, mr * 2, mr * 2);
        ctx.fillStyle = pal.gold;
        ctx.font = '800 34px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(aceSvt.slot.slice(-1) || '★', mx, my);
        ctx.textAlign = 'left';
        ctx.textBaseline = 'alphabetic';
      }
      ctx.restore();

      ctx.textAlign = 'right';
      ctx.fillStyle = pal.gold;
      ctx.font = '700 13px monospace';
      ctx.fillText('★ ACE SERVANT', mx - 76, my - 22);
      ctx.fillStyle = pal.text;
      ctx.font = '700 18px sans-serif';
      ctx.fillText(fitText(ctx, aceSvt.name, 200), mx - 76, my + 5);
      ctx.fillStyle = pal.sub;
      ctx.font = '600 14px monospace';
      ctx.fillText(`Lv.${aceSvt.lv} · 宝${aceSvt.np} · 绊${aceSvt.bond}`, mx - 76, my + 30);
      ctx.textAlign = 'left';
    }

    curY += heroH;

    // 3. KPI 4 CARDS
    if (cfg.showKpi) {
      curY += 22;
      const ssrCnt = svts.filter(s => s.info.rarity === 5).length;
      const s310Cnt = svts.filter(s => s.s1 === 10 && s.s2 === 10 && s.s3 === 10).length;
      const bond10Cnt = svts.filter(s => s.bond >= 10).length;
      const effPulls = calcStockPulls(true);
      const kpis = [
        { k: '灵基总数 / 五星', v: `${svts.length} / ${ssrCnt}★5`, s: `图鉴收集 ${(svts.length / Math.max(1, Object.keys(SVT_DICT).length) * 100).toFixed(1)}%`, c: pal.gold },
        { k: '310 满技能 / 10绊+', v: `${s310Cnt} / ${bond10Cnt}`, s: `Lv.120 从者 ${svts.filter(s => s.lv >= 120).length} 位`, c: pal.accent },
        cfg.hideStone
          ? { k: '圣晶石 + 呼符', v: '*** + ***', s: '已启用防窥隐藏', c: pal.rose }
          : { k: '圣晶石 + 呼符', v: `${fmt(m.stone)} + ${getItemNum(4001)}`, s: `11连折算 ${fmt(effPulls)} 抽`, c: pal.rose },
        { k: '圣杯 / 传承结晶', v: `${getItemNum(7999)} / ${getItemNum(6999)}`, s: `金苹果 ${fmt(getItemNum(100))} · QP ${(m.qp / 1e8).toFixed(1)}亿`, c: pal.green },
      ];

      kpis.forEach((k, i) => {
        const x = 56 + i * 296;
        const y = curY;
        const cw = 280;
        const ch = kpiH;
        ctx.save();
        ctx.fillStyle = pal.card;
        ctx.shadowColor = pal.shadow;
        ctx.shadowBlur = 12;
        ctx.shadowOffsetY = 4;
        drawRoundRect(ctx, x, y, cw, ch, 14);
        ctx.fill();
        ctx.restore();

        ctx.strokeStyle = pal.borderSoft;
        ctx.lineWidth = 1.2;
        drawRoundRect(ctx, x, y, cw, ch, 14);
        ctx.stroke();

        ctx.fillStyle = k.c;
        drawRoundRect(ctx, x + 16, y, 52, 4, 2);
        ctx.fill();

        ctx.fillStyle = pal.sub;
        ctx.font = '600 15px sans-serif';
        ctx.fillText(k.k, x + 18, y + 32);
        ctx.fillStyle = pal.text;
        ctx.font = '800 28px monospace';
        ctx.fillText(k.v, x + 18, y + 70);
        ctx.fillStyle = pal.sub;
        ctx.font = '500 14px sans-serif';
        ctx.fillText(k.s, x + 18, y + 96);
      });
      curY += kpiH;
    }

    // 4. GRAND / TOP 9 SERVANTS PORTRAIT SHOWCASE
    if (hasGrands) {
      curY += 34;
      const titleY = curY + 14;
      ctx.fillStyle = pal.text;
      ctx.font = '800 24px "Noto Serif SC", "Microsoft YaHei", serif';
      ctx.fillText(SNAPSHOT.grands?.length ? '✦ 冠位戴冠殿堂  GRAND SERVANTS' : '✦ 主力高练度灵基  TOP SERVANTS', 56, titleY);

      const gridTop = titleY + 22;
      highlights.forEach((h, i) => {
        const col = i % 3;
        const row = Math.floor(i / 3);
        const x = 56 + col * 396;
        const y = gridTop + row * 136;
        const cw = 376;
        const ch = 120;

        ctx.save();
        ctx.fillStyle = pal.card;
        ctx.shadowColor = pal.shadow;
        ctx.shadowBlur = 12;
        ctx.shadowOffsetY = 4;
        drawRoundRect(ctx, x, y, cw, ch, 14);
        ctx.fill();
        ctx.restore();

        ctx.strokeStyle = pal.borderSoft;
        ctx.lineWidth = 1.3;
        drawRoundRect(ctx, x, y, cw, ch, 14);
        ctx.stroke();

        const imgX = x + 14;
        const imgY = y + 14;
        const imgS = 92;
        const img = CARD_IMG_CACHE.get(h.face);
        drawClippedImage(ctx, img, imgX, imgY, imgS, imgS, 12, pal, h.slot.slice(-1));

        ctx.strokeStyle = pal.gold2;
        ctx.lineWidth = 2;
        drawRoundRect(ctx, imgX, imgY, imgS, imgS, 12);
        ctx.stroke();

        drawPill(ctx, imgX + 4, imgY + 4, `宝${h.np}`, 'rgba(10,20,40,0.82)', '#fde09e', '800 12px monospace', 6, 19);
        const lvStr = `Lv.${h.lv}`;
        ctx.font = '800 12px monospace';
        const lvW = ctx.measureText(lvStr).width + 12;
        drawPill(ctx, imgX + imgS - lvW - 4, imgY + imgS - 23, lvStr, 'rgba(10,20,40,0.84)', '#ffffff', '800 12px monospace', 6, 19);

        const tx = imgX + imgS + 14;
        const maxTw = cw - imgS - 40;
        drawPill(ctx, tx, y + 14, h.slot, pal.accentSoft, pal.accent, '700 12px sans-serif', 8, 21);

        const bondBg = h.bond >= 10 ? pal.goldSoft : pal.card2;
        const bondFg = h.bond >= 10 ? pal.gold : pal.sub;
        const bondStr = `♥ 绊${h.bond}`;
        ctx.font = '700 12px monospace';
        const bw = ctx.measureText(bondStr).width + 16;
        drawPill(ctx, x + cw - bw - 12, y + 14, bondStr, bondBg, bondFg, '700 12px monospace', 8, 21);

        ctx.fillStyle = pal.text;
        ctx.font = '800 20px "Noto Serif SC", "Microsoft YaHei", sans-serif';
        ctx.fillText(fitText(ctx, h.name, maxTw), tx, y + 66);

        drawPill(ctx, tx, y + 82, `技能 ${h.sk}`, pal.card2, pal.sub, '700 13px monospace', 9, 23);
      });
      curY += grandsBlockH;
    }

    // 5. CLASS SCORE VISUAL PROGRESS
    if (cfg.showClassBoard) {
      curY += 34;
      const csY = curY + 24;
      const cbMap = new Map((SNAPSHOT.classBoards || []).map(b => [b.id, b]));
      let baseDone = 0;
      BASE_BOARDS.forEach(b => {
        const u = cbMap.get(b.id) || { sq: 0, lk: 0 };
        baseDone += u.sq + u.lk;
      });
      const baseTotal = BASE_BOARDS.length * 72;
      const basePct = baseDone / baseTotal;

      ctx.fillStyle = pal.text;
      ctx.font = '800 24px "Noto Serif SC", "Microsoft YaHei", serif';
      ctx.fillText('✶ 职阶星图总进度', 56, csY);
      drawPill(ctx, 276, csY - 22, `${baseDone} / ${baseTotal} (${(basePct * 100).toFixed(1)}%)`, pal.goldSoft, pal.gold, '800 15px monospace', 12, 26);

      ctx.fillStyle = pal.track;
      drawRoundRect(ctx, 56, csY + 18, W - 112, 18, 9);
      ctx.fill();
      const barGrad = ctx.createLinearGradient(56, 0, W - 56, 0);
      barGrad.addColorStop(0, pal.gold);
      barGrad.addColorStop(1, pal.accent);
      ctx.fillStyle = barGrad;
      drawRoundRect(ctx, 56, csY + 18, Math.max(18, (W - 112) * basePct), 18, 9);
      ctx.fill();

      BASE_BOARDS.forEach((b, i) => {
        const u = cbMap.get(b.id) || { sq: 0, lk: 0 };
        const done = u.sq + u.lk;
        const pct = Math.min(1, done / 72);
        const isMax = done >= 72;
        const x = 56 + i * 130.5;
        const y = csY + 50;
        const cw = 122;
        const ch = 104;

        ctx.fillStyle = pal.card;
        drawRoundRect(ctx, x, y, cw, ch, 12);
        ctx.fill();
        ctx.strokeStyle = isMax ? pal.green : pal.borderSoft;
        ctx.lineWidth = isMax ? 1.6 : 1.1;
        ctx.stroke();

        const rcx = x + cw / 2;
        const rcy = y + 40;
        const rr = 22;
        ctx.strokeStyle = pal.track;
        ctx.lineWidth = 4.5;
        ctx.beginPath(); ctx.arc(rcx, rcy, rr, 0, Math.PI * 2); ctx.stroke();

        if (pct > 0) {
          ctx.strokeStyle = isMax ? pal.green : pal.gold;
          ctx.lineWidth = 4.5;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.arc(rcx, rcy, rr, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * pct);
          ctx.stroke();
          ctx.lineCap = 'butt';
        }

        ctx.textAlign = 'center';
        ctx.fillStyle = isMax ? pal.green : pal.text;
        ctx.font = '800 13px monospace';
        ctx.fillText(isMax ? 'MAX' : `${done}`, rcx, rcy + 5);

        ctx.fillStyle = pal.sub;
        ctx.font = '700 13px sans-serif';
        ctx.fillText(b.name.slice(0, 5), rcx, y + 84);
        ctx.fillStyle = isMax ? pal.green : pal.gold;
        ctx.font = '600 11px monospace';
        ctx.fillText(`${done}/72`, rcx, y + 98);
        ctx.textAlign = 'left';
      });
      curY += classBoardH;
    }

    // 6. OPTIONAL RAID BREAKDOWN SECTION
    if (raidEv) {
      curY += 34;
      const raidY = curY + 24;
      const evTitle = getEventName(raidEv.eventId);
      ctx.fillStyle = pal.text;
      ctx.font = '800 24px "Noto Serif SC", "Microsoft YaHei", serif';
      ctx.fillText(`🏛 柱子战讨伐战绩  ·  ${fitText(ctx, evTitle, 520)}`, 56, raidY);

      const sortedPillars = [...(raidEv.pillars || [])].sort((a, b) => b.kills - a.kills);
      const topPillar = sortedPillars[0];
      const raidKpis = [
        { k: '累计刷柱总数', v: `${fmt(raidEv.totalKills)} 次`, s: `共 ${sortedPillars.length} 根柱子`, c: pal.gold },
        { k: '主力讨伐柱子', v: fitText(ctx, topPillar ? topPillar.name : '—', 320), s: topPillar ? `单柱 ${fmt(topPillar.kills)} 次` : '暂无', c: pal.accent },
        { k: '预计 QP 收益', v: `${((raidEv.totalKills * 2.5e6) / 1e8).toFixed(2)} 亿`, s: '按 250万 QP/次 估算', c: pal.green },
      ];
      raidKpis.forEach((rk, i) => {
        const x = 56 + i * 396;
        const y = raidY + 18;
        const cw = 376;
        const ch = 92;
        ctx.fillStyle = pal.card;
        drawRoundRect(ctx, x, y, cw, ch, 12);
        ctx.fill();
        ctx.strokeStyle = pal.borderSoft;
        ctx.lineWidth = 1.2;
        ctx.stroke();

        ctx.fillStyle = rk.c;
        drawRoundRect(ctx, x + 14, y, 44, 4, 2);
        ctx.fill();
        ctx.fillStyle = pal.sub;
        ctx.font = '600 14px sans-serif';
        ctx.fillText(rk.k, x + 16, y + 28);
        ctx.fillStyle = pal.text;
        ctx.font = '800 22px monospace';
        ctx.fillText(rk.v, x + 16, y + 58);
        ctx.fillStyle = pal.sub;
        ctx.font = '500 13px sans-serif';
        ctx.fillText(rk.s, x + 16, y + 80);
      });

      const top4 = sortedPillars.slice(0, 4);
      const maxK = Math.max(1, top4[0]?.kills || 1);
      top4.forEach((p, i) => {
        const x = 56 + i * 296;
        const y = raidY + 124;
        const cw = 280;
        const ch = 64;
        ctx.fillStyle = pal.card2;
        drawRoundRect(ctx, x, y, cw, ch, 10);
        ctx.fill();
        ctx.strokeStyle = pal.borderSoft;
        ctx.lineWidth = 1;
        ctx.stroke();

        ctx.fillStyle = pal.text;
        ctx.font = '700 14px sans-serif';
        ctx.fillText(fitText(ctx, p.name, 165), x + 12, y + 26);
        ctx.textAlign = 'right';
        ctx.fillStyle = pal.gold;
        ctx.font = '800 15px monospace';
        ctx.fillText(`${fmt(p.kills)} 次`, x + cw - 12, y + 26);
        ctx.textAlign = 'left';

        ctx.fillStyle = pal.track;
        drawRoundRect(ctx, x + 12, y + 40, cw - 24, 8, 4);
        ctx.fill();
        ctx.fillStyle = pal.gold;
        drawRoundRect(ctx, x + 12, y + 40, Math.max(8, (cw - 24) * (p.kills / maxK)), 8, 4);
        ctx.fill();
      });
      curY += raidBlockH;
    }

    // 7. OPTIONAL HIGHLIGHTS (CE / BOND CE / MINE RADAR / MYSTIC CODES)
    if (cfg.showHighlights) {
      curY += 34;
      const hlY = curY + 24;
      ctx.fillStyle = pal.text;
      ctx.font = '800 24px "Noto Serif SC", "Microsoft YaHei", serif';
      ctx.fillText('💎 礼装储备与深度速览', 56, hlY);

      const min = SNAPSHOT.mining || {};
      const allMlb = Object.values(min.ceMap || {}).filter(rec => rec && rec.mlbCount > 0 && !getEquipInfo(rec.id).isBond);
      const lv100Ce = allMlb.filter(rec => rec.maxLv >= 100).length;
      const estSq = (min.unplayedSvtQuestCount || 0) * 2 + Math.max(0, (min.unplayedOpenCount || 0) - (min.unplayedSvtQuestCount || 0));
      const mcs = min.mysticCodes || [];
      const maxMc = mcs.filter(x => x.lv >= 10).length;

      const items = [
        { k: '满破礼装 / 百级', v: `${allMlb.length} / ${lv100Ce}`, s: '不含羁绊礼装', c: pal.gold },
        { k: '满绊礼装收集', v: `${min.bondCeCollected || 0} 张`, s: `羁绊 10+ 共 ${svts.filter(s => s.bond >= 10).length} 位`, c: pal.rose },
        { k: '迦勒底矿脉估产', v: `~${fmt(estSq)} 石`, s: `未通副本 ${fmt(min.unplayedOpenCount || 0)} 个`, c: pal.accent },
        { k: '魔术礼装满级', v: `${maxMc} / ${mcs.length}`, s: '御主礼装 Lv.10 进度', c: pal.green },
      ];
      items.forEach((it, i) => {
        const x = 56 + i * 296;
        const y = hlY + 18;
        const cw = 280;
        const ch = 90;
        ctx.fillStyle = pal.card;
        drawRoundRect(ctx, x, y, cw, ch, 12);
        ctx.fill();
        ctx.strokeStyle = pal.borderSoft;
        ctx.lineWidth = 1.2;
        ctx.stroke();

        ctx.fillStyle = it.c;
        drawRoundRect(ctx, x + 14, y, 42, 4, 2);
        ctx.fill();
        ctx.fillStyle = pal.sub;
        ctx.font = '600 14px sans-serif';
        ctx.fillText(it.k, x + 16, y + 28);
        ctx.fillStyle = pal.text;
        ctx.font = '800 24px monospace';
        ctx.fillText(it.v, x + 16, y + 58);
        ctx.fillStyle = pal.sub;
        ctx.font = '500 13px sans-serif';
        ctx.fillText(it.s, x + 16, y + 80);
      });
      curY += highlightsH;
    }

    // 8. SUPPORT SETUP PREVIEW (Servant + CE Dual-Image Cards)
    if (hasSupport) {
      curY += 34;
      const supY = curY + 14;
      ctx.fillStyle = pal.text;
      ctx.font = '800 24px "Noto Serif SC", "Microsoft YaHei", serif';
      ctx.fillText(`🤝 常规助战编成预览  (${chosenDeck.name || '助战1'})`, 56, supY);

      const gridTop = supY + 22;
      supportSlots.forEach((sl, i) => {
        const col = i % 3;
        const row = Math.floor(i / 3);
        const x = 56 + col * 396;
        const y = gridTop + row * 134;
        const cw = 376;
        const ch = 118;

        ctx.save();
        ctx.fillStyle = pal.card;
        ctx.shadowColor = pal.shadow;
        ctx.shadowBlur = 10;
        ctx.shadowOffsetY = 3;
        drawRoundRect(ctx, x, y, cw, ch, 14);
        ctx.fill();
        ctx.restore();

        ctx.strokeStyle = pal.borderSoft;
        ctx.lineWidth = 1.2;
        drawRoundRect(ctx, x, y, cw, ch, 14);
        ctx.stroke();

        const sInfo = getSvtInfo(sl.svtId);
        const cInfo = sl.ceId ? getEquipInfo(sl.ceId) : { name: '未装备礼装', face: '' };

        const sx = x + 14;
        const sy = y + 18;
        drawClippedImage(ctx, CARD_IMG_CACHE.get(sInfo.face), sx, sy, 82, 82, 11, pal, '★');
        ctx.strokeStyle = pal.gold2;
        ctx.lineWidth = 1.8;
        drawRoundRect(ctx, sx, sy, 82, 82, 11);
        ctx.stroke();

        if (sl.ceId) {
          const cx = sx + 54;
          const cy = sy + 44;
          ctx.fillStyle = pal.card;
          drawRoundRect(ctx, cx - 2, cy - 2, 50, 50, 9);
          ctx.fill();
          drawClippedImage(ctx, CARD_IMG_CACHE.get(cInfo.face), cx, cy, 46, 46, 7, pal, '礼');
          ctx.strokeStyle = sl.ceMlb ? pal.gold : pal.borderSoft;
          ctx.lineWidth = sl.ceMlb ? 2 : 1.2;
          drawRoundRect(ctx, cx, cy, 46, 46, 7);
          ctx.stroke();
          if (sl.ceMlb) {
            drawPill(ctx, cx + 18, cy - 8, '满', pal.gold, pal.dark ? '#081120' : '#fff', '800 10px sans-serif', 5, 16);
          }
        }

        const tx = sx + 112;
        const maxTw = cw - 140;
        const clsName = SUPPORT_CLASS_NAMES[sl.classId] || '助战';
        const cwPill = drawPill(ctx, tx, y + 14, clsName, pal.accentSoft, pal.accent, '700 12px sans-serif', 8, 21);
        ctx.fillStyle = pal.gold;
        ctx.font = '700 13px monospace';
        ctx.fillText(`Lv.${sl.lv} · 宝${sl.np}`, tx + cwPill + 8, y + 29);

        ctx.fillStyle = pal.text;
        ctx.font = '800 18px "Noto Serif SC", "Microsoft YaHei", sans-serif';
        ctx.fillText(fitText(ctx, sInfo.name, maxTw), tx, y + 63);

        ctx.fillStyle = pal.sub;
        ctx.font = '600 13px sans-serif';
        const ceLabel = `${cInfo.name}${sl.ceMlb ? ' [满破]' : ''}`;
        ctx.fillText(fitText(ctx, ceLabel, maxTw), tx, y + 92);
      });
      curY += supportBlockH;
    }

    // 9. FOOTER
    ctx.fillStyle = pal.sub;
    ctx.font = '600 14px monospace';
    ctx.fillText('CHALDEAS OFFLINE TERMINAL  ·  FGO Chaldea Kit', 56, H - 46);
    ctx.textAlign = 'right';
    ctx.fillText(`Snapshot: ${m.capturedAt || new Date().toISOString().slice(0, 10)}`, W - 56, H - 46);
    ctx.textAlign = 'left';
  };

  // Immediate first paint, then load missing portraits via CORS-safe fetch/blob loader
  drawPoster();
  const allUrls = [...urls];
  const pending = allUrls.filter(u => !(CARD_IMG_CACHE.get(u)?.naturalWidth > 0));
  if (pending.length === 0) {
    updateImgStatus(allUrls.length, allUrls.length, true);
    return;
  }

  let loadedNow = allUrls.length - pending.length;
  updateImgStatus(loadedNow, allUrls.length, false);

  await Promise.all(pending.map(async (u) => {
    const img = await loadCorsImage(u, 10000);
    if (img && img.naturalWidth > 0) loadedNow++;
    updateImgStatus(loadedNow, allUrls.length, false);
  }));

  if (seq !== _cardRenderSeq) return;
  drawPoster();
  updateImgStatus(loadedNow, allUrls.length, true);
}

async function downloadMasterCardPng() {
  await renderMasterCardPreview();
  const canvas = document.getElementById('masterCardCanvas');
  if (!canvas) return;
  try {
    const dataUrl = canvas.toDataURL('image/png');
    const a = document.createElement('a');
    a.download = `chaldea_master_card_${SNAPSHOT.master.uid || 'master'}.png`;
    if (window.ArchiveFiles) return ArchiveFiles.save(a.download, dataUrl.split(',')[1]);
    a.href = dataUrl;
    document.body.appendChild(a);
    a.click();
    a.remove();
    showToast('🖼 高清图文御主名片 PNG 已保存！');
  } catch (err) {
    showToast('保存失败（图片跨域限制），请稍后重试', true);
  }
}

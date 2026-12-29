// ==================== VISUAL CANVAS 2D MASTER CARD PNG EXPORTER ====================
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

const CARD_IMG_CACHE = new Map();
let _cardRenderSeq = 0;

function loadCorsImage(url, timeoutMs = 4000) {
  if (!url) return Promise.resolve(null);
  if (CARD_IMG_CACHE.has(url)) return Promise.resolve(CARD_IMG_CACHE.get(url));
  return new Promise(resolve => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    let done = false;
    const finish = (val) => {
      if (done) return;
      done = true;
      CARD_IMG_CACHE.set(url, val);
      resolve(val);
    };
    const timer = setTimeout(() => finish(null), timeoutMs);
    img.onload = () => { clearTimeout(timer); finish(img); };
    img.onerror = () => { clearTimeout(timer); finish(null); };
    img.src = url;
  });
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
    // Center-crop cover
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

  // 4-point Chaldea star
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

function openMasterCardModal() {
  const curTheme = document.documentElement.getAttribute('data-theme') || 'avalon-light';
  const sel = document.getElementById('cardThemeSelect');
  if (sel) sel.value = curTheme;
  openModal('masterCardModal');
  renderMasterCardPreview();
}

async function renderMasterCardPreview() {
  const canvas = document.getElementById('masterCardCanvas');
  if (!canvas) return;
  const seq = ++_cardRenderSeq;

  const themeId = document.getElementById('cardThemeSelect')?.value || 'avalon-light';
  const showFriendCode = document.getElementById('cardShowFriendCode')?.checked ?? true;
  const showSupport = document.getElementById('cardShowSupport')?.checked ?? true;
  const pal = CARD_PALETTES[themeId] || CARD_PALETTES['avalon-light'];

  const m = SNAPSHOT.master;
  const svts = SVT_INDEX;
  const decks = SNAPSHOT.mining?.supportDecks || [];
  const supportSlots = (showSupport && decks.length > 0 && decks[0].slots.length > 0)
    ? decks[0].slots.slice(0, 9)
    : [];
  const hasSupport = supportSlots.length > 0;

  // Build Highlights (9 Grand or Top 9 Servants)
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

  // Pick Ace Servant for Hero portrait medallion
  const aceSvt = [...highlights].sort((a, b) => b.lv - a.lv || b.bond - a.bond || b.np - a.np)[0] || null;

  // Collect all image URLs needed
  const urls = new Set();
  if (aceSvt?.face) urls.add(aceSvt.face);
  highlights.forEach(h => { if (h.face) urls.add(h.face); });
  supportSlots.forEach(sl => {
    const sf = getSvtInfo(sl.svtId).face;
    if (sf) urls.add(sf);
    if (sl.ceId) {
      const cf = getEquipInfo(sl.ceId).face;
      if (cf) urls.add(cf);
    }
  });

  const drawPoster = () => {
    if (seq !== _cardRenderSeq) return;
    const W = 1280;
    const H = hasSupport ? 1620 : 1190;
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
    ctx.save();
    ctx.fillStyle = pal.heroBg;
    ctx.shadowColor = pal.shadow;
    ctx.shadowBlur = 22;
    ctx.shadowOffsetY = 6;
    drawRoundRect(ctx, 56, 56, W - 112, 168, 18);
    ctx.fill();
    ctx.restore();

    ctx.strokeStyle = pal.borderSoft;
    ctx.lineWidth = 1.5;
    drawRoundRect(ctx, 56, 56, W - 112, 168, 18);
    ctx.stroke();

    // Left emblem
    drawChaldeaEmblem(ctx, 122, 140, 42, pal);

    // Eyebrow + Master Name + Pills
    ctx.fillStyle = pal.accent;
    ctx.font = '700 15px monospace';
    ctx.fillText('CHALDEA SECURITY ORGANIZATION  //  MASTER DOSSIER', 184, 96);

    ctx.fillStyle = pal.text;
    ctx.font = '800 44px "Noto Serif SC", "Microsoft YaHei", serif';
    const mName = fitText(ctx, m.name || 'Master', 520);
    ctx.fillText(mName, 184, 148);
    const nameW = ctx.measureText(mName).width;

    // Lv pill next to name
    drawPill(ctx, 198 + nameW, 118, `Lv.${m.lv}`, pal.gold, pal.dark ? '#081120' : '#ffffff', '800 18px monospace', 14, 30);

    // Friend code + login days row
    ctx.fillStyle = pal.sub;
    ctx.font = '600 18px monospace';
    const fcStr = showFriendCode && (m.friendCode || m.uid)
      ? `UID / 好友码：${formatFriendCodeDisplay(m.friendCode || m.uid)}`
      : '好友码：已隐私隐藏';
    ctx.fillText(`${fcStr}    ·    累计登录 ${fmt(m.totalLogin)} 天`, 184, 190);

    // Right Ace Servant Portrait Medallion
    if (aceSvt) {
      const mx = W - 154;
      const my = 140;
      const mr = 58;
      // Outer glow ring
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
        ctx.fillStyle = pal.card2;
        ctx.fillRect(mx - mr, my - mr, mr * 2, mr * 2);
      }
      ctx.restore();

      // Ace caption on the left of medallion
      ctx.textAlign = 'right';
      ctx.fillStyle = pal.gold;
      ctx.font = '700 13px monospace';
      ctx.fillText('★ ACE SERVANT', mx - 76, 118);
      ctx.fillStyle = pal.text;
      ctx.font = '700 18px sans-serif';
      ctx.fillText(fitText(ctx, aceSvt.name, 200), mx - 76, 145);
      ctx.fillStyle = pal.sub;
      ctx.font = '600 14px monospace';
      ctx.fillText(`Lv.${aceSvt.lv} · 宝${aceSvt.np} · 绊${aceSvt.bond}`, mx - 76, 170);
      ctx.textAlign = 'left';
    }

    // 3. KPI 4 CARDS
    const ssrCnt = svts.filter(s => s.info.rarity === 5).length;
    const s310Cnt = svts.filter(s => s.s1 === 10 && s.s2 === 10 && s.s3 === 10).length;
    const bond10Cnt = svts.filter(s => s.bond >= 10).length;
    const effPulls = calcStockPulls(true);
    const kpis = [
      { k: '灵基总数 / 五星', v: `${svts.length} / ${ssrCnt}★5`, s: `图鉴收集 ${(svts.length / Math.max(1, Object.keys(SVT_DICT).length) * 100).toFixed(1)}%`, c: pal.gold },
      { k: '310 满技能 / 10绊+', v: `${s310Cnt} / ${bond10Cnt}`, s: `Lv.120 从者 ${svts.filter(s => s.lv >= 120).length} 位`, c: pal.accent },
      { k: '圣晶石 + 呼符', v: `${fmt(m.stone)} + ${getItemNum(4001)}`, s: `11连折算 ${fmt(effPulls)} 抽`, c: pal.rose },
      { k: '圣杯 / 传承结晶', v: `${getItemNum(7999)} / ${getItemNum(6999)}`, s: `金苹果 ${fmt(getItemNum(100))} · QP ${(m.qp / 1e8).toFixed(1)}亿`, c: pal.green },
    ];

    kpis.forEach((k, i) => {
      const x = 56 + i * 296;
      const y = 246;
      const cw = 280;
      const ch = 112;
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

      // Top colored accent strip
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

    // 4. GRAND / TOP 9 SERVANTS PORTRAIT SHOWCASE
    const sec1Y = 406;
    ctx.fillStyle = pal.text;
    ctx.font = '800 24px "Noto Serif SC", "Microsoft YaHei", serif';
    ctx.fillText(SNAPSHOT.grands?.length ? '✦ 冠位戴冠殿堂  GRAND SERVANTS' : '✦ 主力高练度灵基  TOP SERVANTS', 56, sec1Y);

    highlights.forEach((h, i) => {
      const col = i % 3;
      const row = Math.floor(i / 3);
      const x = 56 + col * 396;
      const y = sec1Y + 22 + row * 136;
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

      // Servant Portrait (92x92)
      const imgX = x + 14;
      const imgY = y + 14;
      const imgS = 92;
      const img = CARD_IMG_CACHE.get(h.face);
      drawClippedImage(ctx, img, imgX, imgY, imgS, imgS, 12, pal, h.slot.slice(-1));

      // Portrait golden border
      ctx.strokeStyle = pal.gold2;
      ctx.lineWidth = 2;
      drawRoundRect(ctx, imgX, imgY, imgS, imgS, 12);
      ctx.stroke();

      // NP overlay pill on top-left of portrait
      drawPill(ctx, imgX + 4, imgY + 4, `宝${h.np}`, 'rgba(10,20,40,0.82)', '#fde09e', '800 12px monospace', 6, 19);
      // Lv overlay pill on bottom-right of portrait
      const lvStr = `Lv.${h.lv}`;
      ctx.font = '800 12px monospace';
      const lvW = ctx.measureText(lvStr).width + 12;
      drawPill(ctx, imgX + imgS - lvW - 4, imgY + imgS - 23, lvStr, 'rgba(10,20,40,0.84)', '#ffffff', '800 12px monospace', 6, 19);

      // Right text info
      const tx = imgX + imgS + 14;
      const maxTw = cw - imgS - 40;
      drawPill(ctx, tx, y + 14, h.slot, pal.accentSoft, pal.accent, '700 12px sans-serif', 8, 21);

      // Bond badge at top-right of card
      const bondBg = h.bond >= 10 ? pal.goldSoft : pal.card2;
      const bondFg = h.bond >= 10 ? pal.gold : pal.sub;
      const bondStr = `♥ 绊${h.bond}`;
      ctx.font = '700 12px monospace';
      const bw = ctx.measureText(bondStr).width + 16;
      drawPill(ctx, x + cw - bw - 12, y + 14, bondStr, bondBg, bondFg, '700 12px monospace', 8, 21);

      // Servant name
      ctx.fillStyle = pal.text;
      ctx.font = '800 20px "Noto Serif SC", "Microsoft YaHei", sans-serif';
      ctx.fillText(fitText(ctx, h.name, maxTw), tx, y + 66);

      // Skills pill row
      drawPill(ctx, tx, y + 82, `技能 ${h.sk}`, pal.card2, pal.sub, '700 13px monospace', 9, 23);
    });

    // 5. CLASS SCORE VISUAL PROGRESS
    const csY = 874;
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
    ctx.fillText(`✶ 职阶星图总进度`, 56, csY);
    drawPill(ctx, 276, csY - 22, `${baseDone} / ${baseTotal} (${(basePct * 100).toFixed(1)}%)`, pal.goldSoft, pal.gold, '800 15px monospace', 12, 26);

    // Smooth gradient bar
    ctx.fillStyle = pal.track;
    drawRoundRect(ctx, 56, csY + 18, W - 112, 18, 9);
    ctx.fill();
    const barGrad = ctx.createLinearGradient(56, 0, W - 56, 0);
    barGrad.addColorStop(0, pal.gold);
    barGrad.addColorStop(1, pal.accent);
    ctx.fillStyle = barGrad;
    drawRoundRect(ctx, 56, csY + 18, Math.max(18, (W - 112) * basePct), 18, 9);
    ctx.fill();

    // 9 Circular Progress Ring Cards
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

      // Ring gauge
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

    // 6. SUPPORT SETUP PREVIEW (Servant + CE Dual-Image Cards!)
    if (hasSupport) {
      const supY = 1084;
      ctx.fillStyle = pal.text;
      ctx.font = '800 24px "Noto Serif SC", "Microsoft YaHei", serif';
      ctx.fillText(`🤝 常规助战编成预览  (${decks[0].name})`, 56, supY);

      supportSlots.forEach((sl, i) => {
        const col = i % 3;
        const row = Math.floor(i / 3);
        const x = 56 + col * 396;
        const y = supY + 22 + row * 134;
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

        // Servant Portrait (82x82)
        const sx = x + 14;
        const sy = y + 18;
        drawClippedImage(ctx, CARD_IMG_CACHE.get(sInfo.face), sx, sy, 82, 82, 11, pal, '★');
        ctx.strokeStyle = pal.gold2;
        ctx.lineWidth = 1.8;
        drawRoundRect(ctx, sx, sy, 82, 82, 11);
        ctx.stroke();

        // Overlapping CE Thumbnail (46x46) at bottom-right of Servant portrait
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

        // Right info column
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

        // CE label
        ctx.fillStyle = pal.sub;
        ctx.font = '600 13px sans-serif';
        const ceLabel = `${cInfo.name}${sl.ceMlb ? ' [满破]' : ''}`;
        ctx.fillText(fitText(ctx, ceLabel, maxTw), tx, y + 92);
      });
    }

    // 7. FOOTER
    ctx.fillStyle = pal.sub;
    ctx.font = '600 14px monospace';
    ctx.fillText(`CHALDEAS OFFLINE TERMINAL  ·  FGO Chaldea Kit`, 56, H - 46);
    ctx.textAlign = 'right';
    ctx.fillText(`Snapshot: ${m.capturedAt || new Date().toISOString().slice(0, 10)}`, W - 56, H - 46);
    ctx.textAlign = 'left';
  };

  // Immediate first paint (uses cached images / crisp placeholders), then re-paint once CORS portraits load
  drawPoster();
  const pending = [...urls].filter(u => !CARD_IMG_CACHE.has(u));
  if (pending.length > 0) {
    await Promise.all(pending.map(u => loadCorsImage(u)));
    drawPoster();
  }
}

async function downloadMasterCardPng() {
  await renderMasterCardPreview();
  const canvas = document.getElementById('masterCardCanvas');
  if (!canvas) return;
  try {
    const dataUrl = canvas.toDataURL('image/png');
    const a = document.createElement('a');
    a.download = `chaldea_master_card_${SNAPSHOT.master.uid || 'master'}.png`;
    if (window.ArchiveFiles) return ArchiveFiles.save(a.download,dataUrl.split(',')[1]);
    a.href = dataUrl;
    document.body.appendChild(a);
    a.click();
    a.remove();
    showToast('🖼 高清图文御主名片 PNG 已保存！');
  } catch (err) {
    showToast('保存失败（图片跨域限制），请稍后重试', true);
  }
}

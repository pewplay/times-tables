// ================================================================
//  TIMES TABLES — PewPlay
//  @bg #2b3a2e
//  @accent #e0533d
//  @files art.js
//  Tabelline su un quaderno a quadretti appoggiato sul banco: la
//  domanda è scritta a penna, si risponde con la tastierina di una
//  vecchia calcolatrice. Se sbagli, il quaderno disegna la tabellina
//  come schieramento di puntini per capire il perché.
// ================================================================
(function () {
  'use strict';
  const { clamp, sfx, store, lerp, rand } = PP;
  const A = PP.art;
  const GAME_ID = 'times-tables';
  const HAND = "'Segoe Print', 'Bradley Hand', 'Comic Sans MS', 'Chalkboard SE', cursive";
  const TABLES = ['Mixed', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12'];

  let table = 0, mode = 0, frozen = false, auto = false;
  let G = null, geo = {}, keys = [];

  function makeQ(prev) {
    let a, b;
    do {
      a = table ? table + 1 : 2 + Math.floor(Math.random() * 11);
      b = 1 + Math.floor(Math.random() * 12);
      if (Math.random() < 0.5 && !table) [a, b] = [b, a];
    } while (prev && prev.a === a && prev.b === b);
    return { a, b, ans: a * b };
  }
  function newGame() {
    G = { q: makeQ(), typed: '', done: 0, right: 0, streak: 0, bestStreak: 0, time: mode === 1 ? 60 : 0, total: mode === 0 ? 20 : Infinity, fb: null, fbT: 0, history: [], over: false, wrongs: {}, stars: [] };
  }
  function prep() { newGame(); }
  function start() { prep(); store.set('played', store.get('played', 0) + 1); }

  function type(d) {
    if (G.fb || G.over) return;
    if (G.typed.length >= 3) return;
    G.typed += d; sfx.tone(800 + +d * 40, 0.03, 'square', 0.04);
    // risposta automatica quando ha le cifre giuste
    if (G.typed.length >= String(G.q.ans).length) submit();
  }
  function back() { if (!G.fb) { G.typed = G.typed.slice(0, -1); sfx.tone(400, 0.03, 'square', 0.03); } }
  function submit() {
    if (!G.typed || G.fb) return;
    const ok = +G.typed === G.q.ans;
    G.done++; G.history.push({ ...G.q, typed: G.typed, ok });
    if (ok) {
      G.right++; G.streak++; G.bestStreak = Math.max(G.bestStreak, G.streak);
      G.fb = { ok: true }; G.fbT = 0.55; sfx.tone(880, 0.08, 'triangle', 0.12); sfx.tone(1320, 0.12, 'triangle', 0.08);
      if (G.streak % 5 === 0) { G.stars.push({ t: 0 }); sfx.win(); }
    } else {
      G.streak = 0; const k = `${Math.min(G.q.a, G.q.b)}×${Math.max(G.q.a, G.q.b)}`; G.wrongs[k] = (G.wrongs[k] || 0) + 1;
      G.fb = { ok: false }; G.fbT = mode === 1 ? 1.6 : 2.6; sfx.tone(200, 0.25, 'sawtooth', 0.07);
    }
  }
  function nextQ() {
    G.fb = null; G.typed = '';
    if (G.done >= G.total) return finish();
    G.q = makeQ(G.q);
  }
  function finish() {
    G.over = true;
    const k = `best${mode}${table}`, best = store.get(k, 0), val = mode === 1 ? G.right : Math.round(G.right / G.done * 100), rec = val > best; if (rec) store.set(k, val);
    store.set('solved', store.get('solved', 0) + G.right);
    PP.game.overDelay = 200; G.right >= G.done * 0.8 ? sfx.win() : sfx.lose();
    const tricky = Object.entries(G.wrongs).sort((a, b) => b[1] - a[1]).slice(0, 3).map(e => e[0]).join(', ');
    PP.result({ title: val === 100 && mode === 0 ? 'Full marks!' : mode === 1 ? 'Time’s up!' : 'Page complete', score: mode === 1 ? G.right : `${val}%`, label: mode === 1 ? 'correct in 60 s' : 'correct', record: rec && best > 0,
      stats: [{ label: 'Right', value: `${G.right}/${G.done}` }, { label: 'Best streak', value: G.bestStreak }], text: tricky ? `Practise: ${tricky}` : '' });
  }

  function update(dt) {
    if (!G || frozen || G.over) return;
    for (const s of G.stars) s.t += dt; G.stars = G.stars.filter(s => s.t < 1.4);
    if (mode === 1) { G.time -= dt; if (G.time <= 0) { G.time = 0; G.fb = null; return finish(); } }
    if (G.fb) { G.fbT -= dt; if (G.fbT <= 0) nextQ(); }
    if (auto && !G.fb && Math.random() < dt * 3) { const s = String(Math.random() < 0.85 ? G.q.ans : G.q.ans + 1); type(s[G.typed.length] || '0'); }
  }

  // ── DISEGNO ─────────────────────────────────────
  function layout() {
    const W = PP.W, H = PP.H, land = W > H * 1.05;
    if (land) {
      const nh = Math.min(H - 60, 560), nw = Math.min(W * 0.55, nh * 1.15), kw = Math.min(W - nw - 90, nh * 0.62);
      const total = nw + 40 + kw, x0 = (W - total) / 2;
      geo = { W, H, land, note: { x: x0, y: (H - nh) / 2 + 14, w: nw, h: nh }, pad: { x: x0 + nw + 40, y: (H - nh * 0.92) / 2 + 14, w: kw, h: nh * 0.92 } };
    } else {
      const nw = Math.min(W - 24, 480), nh = Math.min(H * 0.46, nw * 1.0), kh = Math.min(H - nh - 100, nw * 1.15);
      geo = { W, H, land, note: { x: (W - nw) / 2, y: 70, w: nw, h: nh }, pad: { x: (W - Math.min(nw, kh * 0.8)) / 2, y: 70 + nh + 16, w: Math.min(nw, kh * 0.8), h: kh } };
    }
  }
  function desk(ctx) {
    const { W, H } = geo;
    ctx.fillStyle = '#8a5a30'; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = A.pat(ctx, 'wood', { color: '#a36a38', scale: 1.1, rings: 0.15, warp: 0.25 }); ctx.fillRect(0, 0, W, H);
    const g = ctx.createRadialGradient(W * 0.4, H * 0.3, 0, W / 2, H / 2, Math.max(W, H) * 0.8); g.addColorStop(0, 'rgba(255,240,200,.15)'); g.addColorStop(1, 'rgba(30,15,5,.5)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    // matita sul banco
    if (!geo.land) return;
    const px = W - 60, py = H * 0.15 + 50;
    ctx.save(); ctx.translate(px, py); ctx.rotate(1.2);
    A.shadow(ctx, 4, 8, 90, 6, 0.3);
    ctx.fillStyle = '#f2c230'; ctx.fillRect(-80, -6, 140, 12); ctx.fillStyle = 'rgba(0,0,0,.12)'; ctx.fillRect(-80, 2, 140, 4);
    ctx.fillStyle = '#e8c9a0'; ctx.beginPath(); ctx.moveTo(60, -6); ctx.lineTo(84, 0); ctx.lineTo(60, 6); ctx.fill(); ctx.fillStyle = '#333'; ctx.beginPath(); ctx.moveTo(78, -1.8); ctx.lineTo(84, 0); ctx.lineTo(78, 1.8); ctx.fill();
    ctx.fillStyle = '#b8b8b8'; ctx.fillRect(-92, -6, 12, 12); ctx.fillStyle = '#e88a9a'; ctx.beginPath(); ctx.roundRect(-104, -6, 14, 12, 4); ctx.fill();
    ctx.restore();
  }
  function notebook(ctx) {
    const n = geo.note;
    ctx.save(); ctx.translate(n.x + n.w / 2, n.y + n.h / 2); ctx.rotate(-0.012);
    const x = -n.w / 2, y = -n.h / 2, w = n.w, h = n.h;
    ctx.shadowColor = 'rgba(30,15,5,.45)'; ctx.shadowBlur = 18; ctx.shadowOffsetY = 8;
    ctx.fillStyle = '#c23a2a'; ctx.fillRect(x - 6, y - 6, w + 12, h + 12); ctx.shadowColor = 'transparent';
    ctx.fillStyle = A.pat(ctx, 'leather', { color: '#b03424', scale: 0.5 }); ctx.fillRect(x - 6, y - 6, w + 12, h + 12);
    ctx.fillStyle = '#fbfaf4'; ctx.fillRect(x, y, w, h);
    ctx.fillStyle = A.pat(ctx, 'paper', { color: '#f8f6ee', scale: 0.6 }); ctx.globalAlpha = 0.6; ctx.fillRect(x, y, w, h); ctx.globalAlpha = 1;
    // quadretti da 5 mm
    const q = Math.max(14, Math.round(w / 26));
    ctx.strokeStyle = 'rgba(80,130,190,.28)'; ctx.lineWidth = 1;
    for (let gx = x + q; gx < x + w; gx += q) { ctx.beginPath(); ctx.moveTo(gx, y); ctx.lineTo(gx, y + h); ctx.stroke(); }
    for (let gy = y + q; gy < y + h; gy += q) { ctx.beginPath(); ctx.moveTo(x, gy); ctx.lineTo(x + w, gy); ctx.stroke(); }
    ctx.strokeStyle = 'rgba(210,60,60,.55)'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(x + q * 2.5, y); ctx.lineTo(x + q * 2.5, y + h); ctx.stroke();
    // spirale
    for (let sy = y + 14; sy < y + h - 6; sy += q * 1.2) { ctx.fillStyle = '#3a3a40'; ctx.beginPath(); ctx.arc(x + 8, sy, 3.5, 0, 7); ctx.fill(); ctx.strokeStyle = '#a8adb5'; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.arc(x - 1, sy, 8, -1.2, 1.2); ctx.stroke(); }
    // testo: domanda e risposta scritta a penna
    const fs = Math.min(h * 0.18, w * 0.13), qy = y + h * 0.32, a = G.q.a, b = G.q.b;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = `700 ${fs}px ${HAND}`; ctx.fillStyle = '#1d3a8a';
    const ans = G.typed || (G.fb ? '' : '?');
    const qtxt = `${a} × ${b} = `;
    const qw = ctx.measureText(qtxt).width, aw = ctx.measureText(ans || ' ').width, sx = -(qw + Math.max(aw, fs * 1.2)) / 2 + q;
    ctx.textAlign = 'left'; ctx.fillText(qtxt, sx, qy);
    ctx.fillStyle = G.fb ? (G.fb.ok ? '#1d7a3a' : '#c0281e') : '#1d3a8a';
    ctx.globalAlpha = !G.typed && !G.fb ? 0.35 + Math.sin(PP.time * 5) * 0.2 : 1;
    ctx.fillText(ans, sx + qw, qy); ctx.globalAlpha = 1;
    if (G.fb && !G.fb.ok) {
      // sbarra l'errore e scrive la correzione in rosso
      ctx.strokeStyle = '#c0281e'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(sx + qw - 4, qy + fs * 0.1); ctx.lineTo(sx + qw + aw + 4, qy - fs * 0.15); ctx.stroke();
      ctx.font = `700 ${fs * 0.75}px ${HAND}`; ctx.fillStyle = '#c0281e'; ctx.fillText(String(G.q.ans), sx + qw + aw + 14, qy - fs * 0.45);
      dots(ctx, a, b, x + q * 3, qy + fs * 0.8, w - q * 4, y + h - (qy + fs * 0.8) - q);
    } else if (G.fb && G.fb.ok) {
      ctx.strokeStyle = '#1d7a3a'; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(sx + qw + aw + 16, qy); ctx.lineTo(sx + qw + aw + 26, qy + 12); ctx.lineTo(sx + qw + aw + 48, qy - 18); ctx.stroke();
    }
    // righe precedenti in piccolo
    if (!(G.fb && !G.fb.ok)) {
      ctx.font = `600 ${fs * 0.42}px ${HAND}`; ctx.textAlign = 'left';
      G.history.slice(-4).reverse().forEach((r, i) => {
        const ly = qy + fs * 1.05 + i * fs * 0.55; if (ly > y + h - q) return;
        ctx.fillStyle = r.ok ? 'rgba(29,58,138,.65)' : 'rgba(192,40,30,.7)';
        ctx.fillText(`${r.a} × ${r.b} = ${r.typed}${r.ok ? '  ✓' : `  ✗ ${r.ans}`}`, x + q * 3.2, ly);
      });
    }
    // intestazione
    ctx.font = `600 ${Math.min(16, fs * 0.36)}px ${HAND}`; ctx.fillStyle = 'rgba(29,58,138,.7)'; ctx.textAlign = 'left';
    ctx.fillText(table ? `Table of ${table + 1}` : 'Mixed tables', x + q * 3.2, y + q * 1.2);
    ctx.textAlign = 'right'; ctx.fillText(mode === 1 ? `${Math.ceil(G.time)} s` : `${Math.min(G.done + 1, G.total)} / ${G.total}`, x + w - q, y + q * 1.2);
    // stelline premio
    for (const s of G.stars) { const k = PP.easeOut(Math.min(1, s.t * 3)); ctx.globalAlpha = Math.min(1, (1.4 - s.t) * 2); ctx.fillStyle = '#f2b632'; starShape(ctx, x + w - q * 2.5, y + h * 0.18, q * 1.4 * k); ctx.fill(); ctx.globalAlpha = 1; }
    ctx.restore();
  }
  function starShape(ctx, x, y, s) { ctx.beginPath(); for (let k = 0; k < 10; k++) { const a = k * Math.PI / 5 - Math.PI / 2, r = k % 2 ? s * 0.45 : s; ctx.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r); } ctx.closePath(); }
  function dots(ctx, a, b, x, y, w, h) {
    // schieramento a × b: a righe da b puntini, raggruppati per 5
    const cell = Math.min(w / (b + 2), h / (a + 1), 22), ox = x + (w - cell * b) / 2, oy = y + 4;
    for (let r = 0; r < a; r++) for (let c = 0; c < b; c++) {
      ctx.fillStyle = c % 10 < 5 ? 'rgba(29,58,138,.8)' : 'rgba(192,40,30,.75)';
      ctx.beginPath(); ctx.arc(ox + c * cell + cell / 2 + (c >= 5 ? 2 : 0), oy + r * cell + cell / 2, cell * 0.32, 0, 7); ctx.fill();
    }
    ctx.font = `600 ${Math.max(11, cell * 0.6)}px ${HAND}`; ctx.fillStyle = 'rgba(29,58,138,.75)'; ctx.textAlign = 'left';
    ctx.fillText(`${a} rows of ${b}`, ox + cell * b + 10, oy + Math.min(a, 3) * cell / 2);
  }
  const KEYS = ['7', '8', '9', '4', '5', '6', '1', '2', '3', '⌫', '0', 'OK'];
  function keypad(ctx) {
    const p = geo.pad;
    // calcolatrice in plastica beige con display LCD
    ctx.save();
    ctx.shadowColor = 'rgba(30,15,5,.5)'; ctx.shadowBlur = 18; ctx.shadowOffsetY = 8;
    const bg = ctx.createLinearGradient(p.x, p.y, p.x + p.w, p.y + p.h); bg.addColorStop(0, '#4a4c52'); bg.addColorStop(1, '#2a2b30');
    ctx.fillStyle = bg; ctx.beginPath(); ctx.roundRect(p.x, p.y, p.w, p.h, 18); ctx.fill(); ctx.restore();
    ctx.strokeStyle = 'rgba(255,255,255,.12)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.roundRect(p.x + 2, p.y + 2, p.w - 4, p.h - 4, 16); ctx.stroke();
    const pad = p.w * 0.07, dh = p.h * 0.16;
    ctx.fillStyle = '#1a1c18'; ctx.beginPath(); ctx.roundRect(p.x + pad - 3, p.y + pad - 3, p.w - pad * 2 + 6, dh + 6, 8); ctx.fill();
    const lg = ctx.createLinearGradient(0, p.y + pad, 0, p.y + pad + dh); lg.addColorStop(0, '#9aa86a'); lg.addColorStop(1, '#7e8c50');
    ctx.fillStyle = lg; ctx.beginPath(); ctx.roundRect(p.x + pad, p.y + pad, p.w - pad * 2, dh, 6); ctx.fill();
    ctx.font = `700 ${dh * 0.62}px 'Courier New', monospace`; ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(30,36,18,.13)'; ctx.fillText('888', p.x + p.w - pad - 10, p.y + pad + dh / 2 + 2);
    ctx.fillStyle = '#1e2412'; ctx.fillText(G.typed || '', p.x + p.w - pad - 10, p.y + pad + dh / 2 + 2);
    ctx.font = `700 ${dh * 0.2}px ${PP.FONT}`; ctx.textAlign = 'left'; ctx.fillText(G.streak >= 2 ? `STREAK ${G.streak}` : '', p.x + pad + 8, p.y + pad + dh * 0.25);
    // tasti
    const gx = p.x + pad, gy = p.y + pad * 1.6 + dh, gw = p.w - pad * 2, gh = p.y + p.h - pad - gy, kw = gw / 3, kh = gh / 4;
    keys = [];
    KEYS.forEach((k, i) => {
      const c = i % 3, r = Math.floor(i / 3), x = gx + c * kw + 4, y = gy + r * kh + 4, w = kw - 8, h = kh - 8;
      const pressed = G.pressKey === k && PP.time - G.pressT < 0.12;
      const col = k === 'OK' ? '#e0533d' : k === '⌫' ? '#8a8d94' : '#eae4d4';
      ctx.fillStyle = 'rgba(0,0,0,.5)'; ctx.beginPath(); ctx.roundRect(x, y + 4, w, h, 10); ctx.fill();
      const kg = ctx.createLinearGradient(0, y, 0, y + h); kg.addColorStop(0, A.shade(col, 0.15)); kg.addColorStop(1, A.shade(col, -0.18));
      ctx.fillStyle = kg; ctx.beginPath(); ctx.roundRect(x, y + (pressed ? 3 : 0), w, h - 2, 10); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,.35)'; ctx.beginPath(); ctx.roundRect(x + 5, y + 3 + (pressed ? 3 : 0), w - 10, h * 0.25, 6); ctx.fill();
      PP.text(k, x + w / 2, y + h / 2 + (pressed ? 3 : 0), Math.min(h * 0.42, 30), k === 'OK' ? '#fff' : '#2a2620', 'center', 800);
      keys.push({ x, y, w, h, k });
    });
  }
  function draw(ctx, W, H) {
    if (!G) prep();
    layout(); desk(ctx); notebook(ctx); keypad(ctx);
    if (mode === 1) { const f = clamp(G.time / 60, 0, 1); ctx.fillStyle = 'rgba(0,0,0,.35)'; ctx.fillRect(0, 0, W, 6); ctx.fillStyle = f < 0.2 ? '#e0533d' : '#f2c230'; ctx.fillRect(0, 0, W * f, 6); }
    PP.text(`${G.right} correct`, 16, 26, 15, '#fff6e0', 'left', 850);
  }

  // ── INPUT ───────────────────────────────────────
  function press(k) {
    G.pressKey = k; G.pressT = PP.time;
    if (k === '⌫') back(); else if (k === 'OK') submit(); else type(k);
  }
  function pointerDown(p) {
    if (!G || frozen || auto) return;
    if (G.fb && !G.fb.ok) { G.fbT = Math.min(G.fbT, 0.05); return; }
    for (const b of keys) if (p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h) return press(b.k);
  }
  function keyDown(code, e) {
    if (!G || frozen || auto) return;
    if (/^(Digit|Numpad)[0-9]$/.test(code)) press(code.slice(-1));
    else if (code === 'Backspace') press('⌫');
    else if (code === 'Enter' || code === 'NumpadEnter') { if (G.fb) G.fbT = 0; else press('OK'); }
    void e;
  }

  function demo(n) {
    table = n === 2 ? 6 : 0; mode = n === 3 ? 1 : 0; start(); frozen = true;
    const hist = [[3, 4, '12'], [6, 7, '42'], [8, 9, '72'], [5, 12, '60']].map(([a, b, t]) => ({ a, b, ans: a * b, typed: t, ok: true }));
    if (n === 1) { G.q = { a: 7, b: 8, ans: 56 }; G.typed = '5'; G.history = hist; G.done = 6; G.right = 6; G.streak = 6; }
    else if (n === 2) { G.q = { a: 7, b: 6, ans: 42 }; G.typed = '48'; G.fb = { ok: false }; G.done = 9; G.right = 7; G.history = hist; }
    else { G.q = { a: 9, b: 4, ans: 36 }; G.typed = '36'; G.fb = { ok: true }; G.time = 23; G.right = 27; G.done = 28; G.streak = 10; G.history = hist; G.stars = [{ t: 0.5 }]; }
  }
  function icon(c, S) {
    c.fillStyle = '#fbfaf4'; c.fillRect(0, 0, S, S);
    c.strokeStyle = 'rgba(80,130,190,.35)'; for (let k = S / 8; k < S; k += S / 8) { c.beginPath(); c.moveTo(k, 0); c.lineTo(k, S); c.moveTo(0, k); c.lineTo(S, k); c.stroke(); }
    c.font = `700 ${S * 0.34}px ${HAND}`; c.fillStyle = '#1d3a8a'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('7×8', S / 2, S * 0.4);
    c.fillStyle = '#c0281e'; c.font = `700 ${S * 0.26}px ${HAND}`; c.fillText('=56', S / 2, S * 0.72);
  }

  PP.run({
    id: GAME_ID,
    title: 'Times Tables',
    intro: 'Practise multiplication on a squared-paper notebook.\nType the answer on the calculator keys; mistakes are drawn as rows of dots so you can see why.',
    stats: () => [{ label: 'Best', value: mode === 1 ? store.get(`best1${table}`, 0) : `${store.get(`best0${table}`, 0)}%`, hi: true }, { label: 'Solved', value: store.get('solved', 0) }],
    choices: () => [
      { label: 'Mode', style: 'cards', value: mode, onChange: i => { mode = i; PP.showMain(); }, options: [{ label: 'Practice', desc: '20 questions, take your time' }, { label: 'Race', desc: 'As many as you can in 60 seconds' }] },
      { label: 'Table', options: TABLES, value: table, onChange: i => { table = i; PP.showMain(); } },
    ],
    playLabel: 'Open the notebook',
    pauseText: () => `${G.right} correct so far`,
    init() { table = store.get('table', 0); mode = store.get('mode', 0); },
    start() { auto = false; frozen = false; store.set('table', table); store.set('mode', mode); start(); },
    update, draw, pointerDown, keyDown, demo, icon,
  });
})();

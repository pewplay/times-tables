/* Times Tables by PewPlay — original code, art and sounds.
   On your own is the original game: Practice (20 questions, no clock)
   or Race (60 seconds) on a squared-paper notebook, one table from
   2 to 12 or Mixed, answers checked automatically as you type,
   mistakes crossed out in red and drawn as rows of dots, a gold star
   every five right in a row, tricky facts listed at the end.
   Races (vs Computer, 2 players split screen, Online) run 60 seconds
   on the very same questions from a common seed; most right wins,
   ties broken by accuracy then best streak.
   Online is real time: pewplay-net.js carries right/wrong, your own
   runner moves in the same frame as the keypress, the rival runner is
   extrapolated by velocity x message age (capped), and the host
   arbitrates the final result from both scores. */
(function () {
  'use strict';

  var TABLES = ['Mixed', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12'];
  var LEVEL_NAMES = ['Easy', 'Normal', 'Hard'];
  var ROUND_MS = 60000;
  var PRACTICE_Q = 20;
  /* CPU think time / error chance per level (calibrated in simulation,
     Mixed, 4000 races each: mean right about 11 / 16 / 21) */
  var CPU_TIME = [3.6, 2.6, 1.95];
  var CPU_ERR = [0.18, 0.11, 0.07];

  /* ---------- storage: old keys kept, same formats ---------- */
  function sget(key, fb) {
    try {
      var v = localStorage.getItem('times-tables:' + key);
      return v === null ? fb : JSON.parse(v);
    } catch (e) { return fb; }
  }
  function sset(key, v) {
    try { localStorage.setItem('times-tables:' + key, JSON.stringify(v)); } catch (e) {}
  }
  var table = sget('table', 0) | 0;      /* 0 = Mixed, 1..11 = table 2..12 */
  var soloMode = sget('mode', 0) | 0;   /* 0 = Practice, 1 = Race */
  var level = sget('level', 1) | 0;
  var muted = !!sget('muted', false);
  if (table < 0 || table > 11) table = 0;
  if (soloMode < 0 || soloMode > 1) soloMode = 0;
  if (level < 0 || level > 2) level = 1;

  /* ---------- dom ---------- */
  function $(id) { return document.getElementById(id); }
  var hud = $('hud'), stage = $('stage'), startScr = $('start'), overlay = $('overlay');
  var hudMode = $('hud-mode'), hudSub = $('hud-sub'), hudTime = $('hud-time'), hudScore = $('hud-score');
  var pingEl = $('ping'), pingMs = $('ping-ms'), btnFs = $('btn-fullscreen');
  var track = $('track'), boardsEl = $('boards'), resultEl = $('result'), hintEl = $('hint');
  var timefill = $('timefill'), countdownEl = $('countdown');
  var runnerYou = $('runner-you'), runnerRival = $('runner-rival');
  var nameYou = $('name-you'), nameRival = $('name-rival');
  var scoreYou = $('score-you'), scoreRival = $('score-rival');
  var ovTitle = $('ov-title'), ovName = $('ov-name'), ovText = $('ov-text');
  var ovPrimary = $('ov-primary'), ovSecondary = $('ov-secondary');
  var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ---------- sound (WebAudio, from code) ---------- */
  var AC = null;
  function beep(freq, dur, type, vol, when) {
    if (muted) return;
    try {
      AC = AC || new (window.AudioContext || window.webkitAudioContext)();
      if (AC.state === 'suspended') AC.resume();
      var t = AC.currentTime + (when || 0);
      var o = AC.createOscillator(), g = AC.createGain();
      o.type = type || 'sine'; o.frequency.value = freq;
      g.gain.setValueAtTime(vol || 0.05, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g); g.connect(AC.destination);
      o.start(t); o.stop(t + dur + 0.02);
    } catch (e) {}
  }
  function sndKey(d) { beep(800 + d * 40, 0.03, 'square', 0.04); }
  function sndGood() { beep(880, 0.08, 'triangle', 0.12); beep(1320, 0.12, 'triangle', 0.08, 0.05); }
  function sndStar() { [1046, 1318, 1568].forEach(function (f, i) { beep(f, 0.16, 'triangle', 0.07, i * 0.09); }); }
  function sndBad() { beep(200, 0.25, 'sawtooth', 0.07); }
  function sndCount(go) { beep(go ? 990 : 440, go ? 0.3 : 0.12, 'sine', 0.06); }
  function sndEnd(win) {
    (win ? [659, 880, 1174] : [392, 330, 262]).forEach(function (f, i) { beep(f, 0.22, 'triangle', 0.055, i * 0.13); });
  }

  /* ---------- questions: original generator ---------- */
  function mulberry32(seed) {
    var a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function makeQ(rand, tableIdx, prev) {
    var a, b;
    do {
      a = tableIdx ? tableIdx + 1 : 2 + Math.floor(rand() * 11);
      b = 1 + Math.floor(rand() * 12);
      if (rand() < 0.5 && !tableIdx) { var t = a; a = b; b = t; }
    } while (prev && prev.a === a && prev.b === b);
    return { a: a, b: b, ans: a * b };
  }
  /* race questions: one seeded sequence, identical for both sides */
  function raceQuestions(seed, tableIdx, n) {
    var rand = mulberry32(seed >>> 0), list = [], prev = null;
    for (var i = 0; i < n; i++) { var q = makeQ(rand, tableIdx, prev); list.push(q); prev = q; }
    return list;
  }

  /* ---------- state ---------- */
  var R = null;
  var room = null, net = null;
  var paused = false;
  var overlayAction = null;

  function tableName(idx) { return idx ? 'Table of ' + (idx + 1) : 'Mixed tables'; }
  function isRace() { return R && (R.mode !== 'solo' || R.soloMode === 1); }

  function newPlayer(name, cls) {
    return {
      name: name, cls: cls, idx: 0, typed: '', q: null, prevQ: null,
      done: 0, right: 0, wrong: 0, streak: 0, bestStreak: 0,
      fb: null, fbUntil: 0, history: [], wrongs: {}, starUntil: 0, els: null
    };
  }
  function buildBoard(p, pi) {
    var board = document.createElement('div');
    board.className = 'board ' + p.cls;
    board.innerHTML =
      '<div class="board-head"><span class="b-name"></span><span class="b-stat"></span><span class="b-score"></span></div>' +
      '<div class="notebook">' +
        '<div class="nb-head"><span class="nb-table"></span><span class="nb-prog"></span></div>' +
        '<div class="question" aria-live="off"></div>' +
        '<div class="feedback" aria-live="polite"></div>' +
        '<div class="dots-wrap"><div class="dots" aria-hidden="true"></div><div class="dots-label"></div></div>' +
        '<div class="history" aria-hidden="true"></div>' +
        '<div class="star-pop" aria-hidden="true">★</div>' +
      '</div>' +
      '<div class="calc">' +
        '<div class="lcd"><span class="streak"></span><span class="digits"></span></div>' +
        '<div class="keypad"></div>' +
      '</div>';
    var pad = board.querySelector('.keypad');
    ['7', '8', '9', '4', '5', '6', '1', '2', '3', 'del', '0', 'ok'].forEach(function (k) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'key' + (k === 'del' ? ' del' : k === 'ok' ? ' ok-key' : '');
      btn.textContent = k === 'del' ? '⌫' : k === 'ok' ? 'OK' : k;
      btn.setAttribute('aria-label', k === 'del' ? 'Delete digit' : k === 'ok' ? 'Confirm answer' : 'Digit ' + k);
      btn.dataset.key = k;
      var lastPointer = 0;
      btn.addEventListener('pointerdown', function (e) {
        e.preventDefault();
        lastPointer = performance.now();
        pressKey(pi, k);
      });
      btn.addEventListener('click', function () {
        if (performance.now() - lastPointer > 500) pressKey(pi, k);
        btn.blur();
      });
      pad.appendChild(btn);
    });
    p.els = {
      board: board,
      name: board.querySelector('.b-name'),
      stat: board.querySelector('.b-stat'),
      score: board.querySelector('.b-score'),
      nbTable: board.querySelector('.nb-table'),
      nbProg: board.querySelector('.nb-prog'),
      question: board.querySelector('.question'),
      feedback: board.querySelector('.feedback'),
      dotsWrap: board.querySelector('.dots-wrap'),
      dots: board.querySelector('.dots'),
      dotsLabel: board.querySelector('.dots-label'),
      history: board.querySelector('.history'),
      star: board.querySelector('.star-pop'),
      streak: board.querySelector('.lcd .streak'),
      digits: board.querySelector('.lcd .digits')
    };
    p.els.name.textContent = p.name;
    return board;
  }
  function showPlayer(p) {
    if (!p.els || !p.q) return;
    var e = p.els, q = p.q;
    e.nbTable.textContent = tableName(R.table);
    e.nbProg.textContent = R.mode === 'solo' && R.soloMode === 0
      ? Math.min(p.done + 1, PRACTICE_Q) + ' / ' + PRACTICE_Q
      : p.right + ' correct';
    var typedHtml;
    if (p.fb && !p.fb.ok) {
      typedHtml = '<span class="typed no">' + p.typed + '</span> <span class="correction">' + q.ans + '</span>';
    } else if (p.fb && p.fb.ok) {
      typedHtml = '<span class="typed ok">' + p.typed + '</span> <span class="typed ok">✓</span>';
    } else if (p.typed) {
      typedHtml = '<span class="typed">' + p.typed + '</span>';
    } else {
      typedHtml = '<span class="qmark">?</span>';
    }
    e.question.innerHTML = q.a + ' × ' + q.b + ' = ' + typedHtml;
    e.digits.textContent = p.typed;
    e.streak.textContent = p.streak >= 2 ? 'STREAK ' + p.streak : '';
    e.score.textContent = p.right + ' ✓';
    e.stat.textContent = p.done + ' answered' + (p.wrong ? ' · ' + p.wrong + ' ✗' : '') +
      (p.bestStreak >= 5 ? ' · best streak ' + p.bestStreak : '');
    if (p.fb && !p.fb.ok) {
      e.feedback.textContent = '✗ ' + q.a + ' × ' + q.b + ' = ' + q.ans;
      e.feedback.className = 'feedback no';
      var html = '';
      for (var r = 0; r < q.a; r++) for (var c = 0; c < q.b; c++) {
        html += '<i' + (c % 10 >= 5 ? ' class="alt"' : '') + '></i>';
      }
      e.dots.style.gridTemplateColumns = 'repeat(' + q.b + ', auto)';
      e.dots.innerHTML = html;
      e.dotsLabel.textContent = q.a + ' rows of ' + q.b + ' = ' + q.ans;
      e.dotsWrap.classList.add('show');
    } else if (p.fb && p.fb.ok) {
      e.feedback.textContent = '✓ Correct' + (p.streak >= 2 ? ' · streak ' + p.streak : '');
      e.feedback.className = 'feedback ok';
      e.dotsWrap.classList.remove('show');
    } else {
      e.feedback.textContent = '';
      e.feedback.className = 'feedback';
      e.dotsWrap.classList.remove('show');
    }
    e.history.innerHTML = p.history.slice(-4).reverse().map(function (h) {
      return '<div' + (h.ok ? '' : ' class="bad-line"') + '>' + h.a + ' × ' + h.b + ' = ' +
        h.typed + (h.ok ? '  ✓' : '  ✗ ' + h.ans) + '</div>';
    }).join('');
    e.star.classList.toggle('show', elapsed() < p.starUntil);
  }
  function nextQuestion(p) {
    p.prevQ = p.q;
    if (R.mode === 'solo') p.q = makeQ(Math.random, R.table, p.prevQ);
    else p.q = R.questions[p.idx % R.questions.length];
    p.typed = '';
    p.fb = null;
    showPlayer(p);
  }
  function elapsed() {
    if (!R) return 0;
    if (R.phase === 'run' || R.phase === 'wait') return performance.now() - R.startAt - R.pausedTotal;
    return R.frozen || 0;
  }
  function accOf(p) { var n = p.right + p.wrong; return n ? p.right / n : 1; }
  function trickyOf(p) {
    return Object.keys(p.wrongs).sort(function (a, b) { return p.wrongs[b] - p.wrongs[a]; })
      .slice(0, 3).join(', ');
  }

  function showStage(modeLabel, race, youLabel, rivalLabel) {
    startScr.classList.add('hidden');
    overlay.classList.add('hidden');
    stage.classList.remove('hidden');
    hud.classList.remove('hidden');
    $('btn-pause').classList.remove('hidden');
    hudMode.textContent = modeLabel;
    hudSub.textContent = race ? 'Same questions · 60 seconds · most right wins'
      : '20 questions · no clock · dots explain mistakes';
    track.classList.toggle('hidden', !race);
    timefill.parentElement.classList.toggle('hidden', !(R && isRace()));
    if (race) { nameYou.textContent = youLabel; nameRival.textContent = rivalLabel; }
    pingEl.classList.toggle('hidden', !(R && R.mode === 'online'));
  }
  function openMenu() {
    paused = false;
    leaveOnline();
    R = null;
    stage.classList.add('hidden');
    hud.classList.add('hidden');
    pingEl.classList.add('hidden');
    $('btn-pause').classList.add('hidden');
    overlay.classList.add('hidden');
    startScr.classList.remove('hidden');
    updateRecord();
  }
  function updateRecord() {
    var bits = [];
    var bp = sget('best0' + table, 0), br = sget('best1' + table, 0);
    if (bp) bits.push('Practice best (' + TABLES[table] + '): ' + bp + '%');
    if (br) bits.push('Race best (' + TABLES[table] + '): ' + br);
    var solved = sget('solved', 0);
    if (solved) bits.push(solved + ' solved in total');
    var w = sget('wins', 0);
    if (w) bits.push(w + ' race' + (w === 1 ? '' : 's') + ' won');
    $('record').textContent = bits.length ? bits.join(' · ') : 'Your records will live here.';
  }
  function showOverlay(eyebrow, name, text, primaryLabel, action) {
    ovTitle.textContent = eyebrow;
    ovName.textContent = name;
    ovText.textContent = text;
    ovPrimary.textContent = primaryLabel;
    ovSecondary.textContent = 'Main menu';
    overlayAction = action;
    overlay.classList.remove('hidden');
    ovPrimary.focus();
  }
  ovPrimary.addEventListener('click', function () { if (overlayAction) overlayAction(); });
  ovSecondary.addEventListener('click', openMenu);

  /* ---------- run setup ---------- */
  function newRun(mode, tableIdx, seed) {
    R = {
      mode: mode, table: tableIdx, seed: seed || 0, soloMode: soloMode,
      questions: mode === 'solo' ? null : raceQuestions(seed || 0, tableIdx, 240),
      phase: 'count', startAt: 0, pausedTotal: 0, pauseStart: 0, frozen: 0,
      players: [], cpu: null,
      rivalRight: 0, rivalWrong: 0, rivalVel: 0, rivalAge: 0, rivalAt: 0, rivalShown: 0,
      velWindow: [], lastSample: -1,
      finSent: false, myFin: null, oppFin: null, resultShown: false,
      againMe: false, againPeer: false, graceTimer: 0, waitShown: false, goSent: false
    };
    boardsEl.innerHTML = '';
    boardsEl.className = mode === 'duo' ? 'duo' : '';
    resultEl.textContent = '';
    if (mode === 'duo') R.players = [newPlayer('● Player 1', 'p1'), newPlayer('■ Player 2', 'p2')];
    else R.players = [newPlayer('● You', 'p1')];
    R.players.forEach(function (p, i) {
      boardsEl.appendChild(buildBoard(p, i));
      nextQuestion(p);
    });
    if (mode === 'cpu') {
      R.cpu = { idx: 0, right: 0, wrong: 0, streak: 0, bestStreak: 0, nextAt: 0 };
    }
    drawLanes();
    updateHud();
  }
  function countdown(ms, done) {
    R.phase = 'count';
    countdownEl.classList.remove('hidden');
    track.classList.remove('hidden');
    var t0 = performance.now();
    (function tick() {
      if (!R || R.phase !== 'count') { countdownEl.classList.add('hidden'); return; }
      var left = ms - (performance.now() - t0);
      if (left <= 0) {
        countdownEl.textContent = 'GO!';
        sndCount(true);
        setTimeout(function () { countdownEl.classList.add('hidden'); }, 450);
        done();
        return;
      }
      var n = Math.ceil(left / (ms / 3));
      if (countdownEl.textContent !== String(n)) { countdownEl.textContent = n; sndCount(false); }
      requestAnimationFrame(tick);
    })();
  }
  function beginRun() {
    R.phase = 'run';
    R.startAt = performance.now();
    R.pausedTotal = 0;
    if (R.cpu) R.cpu.nextAt = cpuThinkMs(R.questions[0]);
    sset('played', (sget('played', 0) | 0) + 1);
    R.players.forEach(showPlayer);
  }
  function startSolo() {
    sset('table', table); sset('mode', soloMode);
    newRun('solo', table, 0);
    showStage((soloMode ? 'Race · ' : 'Practice · ') + tableName(table), false);
    hintEl.textContent = soloMode
      ? 'As many as you can in 60 seconds. Enter confirms early, Esc pauses, red button is fullscreen.'
      : 'Twenty questions, no clock. A mistake is drawn as rows of dots. Red button top-right is fullscreen.';
    beginRun();
  }
  function startCpu() {
    sset('table', table);
    newRun('cpu', table, (Math.random() * 0x7fffffff) | 0);
    showStage('vs Computer · ' + LEVEL_NAMES[level] + ' · ' + tableName(table), true,
      '● You', '■ Bot ' + LEVEL_NAMES[level]);
    hintEl.textContent = 'Same questions as the bot. Most right in 60 seconds wins!';
    countdown(1950, beginRun);
  }
  function startDuo() {
    sset('table', table);
    newRun('duo', table, (Math.random() * 0x7fffffff) | 0);
    showStage('2 players · ' + tableName(table), true, '● Player 1', '■ Player 2');
    hintEl.textContent = 'Same questions on both calculators. Player 1: numpad · Player 2: number row.';
    countdown(1950, beginRun);
  }

  /* ---------- typing (original rules) ---------- */
  function pressKey(pi, k) {
    if (!R || paused || R.phase !== 'run') return;
    if (!overlay.classList.contains('hidden')) return;
    var p = R.players[pi];
    if (!p || !p.q) return;
    if (p.fb) {
      /* tapping during the correction moves on (original), except a
         just-shown race correction keeps a beat so it can be read */
      if (!p.fb.ok) p.fbUntil = Math.min(p.fbUntil, elapsed() + 50);
      return;
    }
    if (k === 'del') {
      p.typed = p.typed.slice(0, -1);
      beep(400, 0.03, 'square', 0.03);
      showPlayer(p);
      return;
    }
    if (k === 'ok') { submit(p); return; }
    if (p.typed.length >= 3) return;
    p.typed += k;
    sndKey(+k);
    if (p.typed.length >= String(p.q.ans).length) submit(p);
    else showPlayer(p);
  }
  function submit(p) {
    if (!p.typed || p.fb) return;
    var ok = +p.typed === p.q.ans;
    p.done++;
    p.history.push({ a: p.q.a, b: p.q.b, ans: p.q.ans, typed: p.typed, ok: ok });
    var race = isRace();
    if (ok) {
      p.right++;
      p.streak++;
      p.bestStreak = Math.max(p.bestStreak, p.streak);
      p.fb = { ok: true };
      p.fbUntil = elapsed() + (race ? 450 : 550);
      sndGood();
      if (p.streak % 5 === 0) { p.starUntil = elapsed() + 1400; sndStar(); }
    } else {
      p.wrong++;
      p.streak = 0;
      var key = Math.min(p.q.a, p.q.b) + '×' + Math.max(p.q.a, p.q.b);
      p.wrongs[key] = (p.wrongs[key] || 0) + 1;
      p.fb = { ok: false };
      p.fbUntil = elapsed() + (R.mode === 'solo' && R.soloMode === 0 ? 2600 : 1600);
      sndBad();
    }
    showPlayer(p);          /* own runner/score move in the same frame */
    drawLanes();
    updateHud();
  }
  function advance(p) {
    p.idx++;
    if (R.mode === 'solo' && R.soloMode === 0 && p.done >= PRACTICE_Q) { finishRun(); return; }
    nextQuestion(p);
  }
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && fsElement()) return; /* Esc leaves fullscreen, no pause */
    if (e.key === 'Escape' || e.code === 'KeyP') {
      if (R && (R.phase === 'run' || R.phase === 'count')) { togglePause(); e.preventDefault(); }
      return;
    }
    if (e.code === 'KeyM') { toggleSound(); return; }
    if (!R || R.phase !== 'run' || paused) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    var numpad = /^Numpad(\d)$/.exec(e.code);
    var digit = /^Digit(\d)$/.exec(e.code);
    if (R.mode === 'duo') {
      if (numpad) { pressKey(0, numpad[1]); e.preventDefault(); }
      else if (digit) { pressKey(1, digit[1]); e.preventDefault(); }
      else if (e.code === 'NumpadDecimal') { pressKey(0, 'del'); e.preventDefault(); }
      else if (e.code === 'Backspace') { pressKey(1, 'del'); e.preventDefault(); }
      else if (e.code === 'NumpadEnter') { pressKey(0, 'ok'); e.preventDefault(); }
      else if (e.code === 'Enter') { pressKey(1, 'ok'); e.preventDefault(); }
    } else {
      if (numpad) { pressKey(0, numpad[1]); e.preventDefault(); }
      else if (digit) { pressKey(0, digit[1]); e.preventDefault(); }
      else if (e.code === 'Backspace') { pressKey(0, 'del'); e.preventDefault(); }
      else if (e.code === 'Enter' || e.code === 'NumpadEnter') { pressKey(0, 'ok'); e.preventDefault(); }
    }
  });

  /* ---------- cpu rival ---------- */
  function gauss() { return (Math.random() + Math.random() + Math.random() - 1.5) / 1.5; }
  function cpuThinkMs(q) {
    var hard = 0.72 + (q.a + q.b) / 42;   /* bigger facts take longer */
    return Math.max(600, CPU_TIME[level] * hard * Math.exp(gauss() * 0.36) * 1000);
  }
  function cpuErrChance(q) {
    return CPU_ERR[level] + Math.max(0, q.a + q.b - 14) * 0.006;
  }
  function cpuStep(ms) {
    var c = R.cpu;
    while (ms >= c.nextAt && ms < ROUND_MS) {
      var q = R.questions[c.idx % R.questions.length];
      var ok = Math.random() >= cpuErrChance(q);
      if (ok) {
        c.right++;
        c.streak++;
        c.bestStreak = Math.max(c.bestStreak, c.streak);
        c.nextAt += 450;                 /* same feedback beat as you */
      } else {
        c.wrong++;
        c.streak = 0;
        c.nextAt += 1600;
      }
      c.idx++;
      c.nextAt += cpuThinkMs(R.questions[c.idx % R.questions.length]);
    }
  }

  /* ---------- lanes / hud ---------- */
  function laneX(right) {
    var lane = runnerYou.parentElement;
    var w = lane.clientWidth - 68;
    return 34 + w * Math.max(0, Math.min(1, right / 30));
  }
  function drawLanes() {
    if (!R || track.classList.contains('hidden')) return;
    var you = R.players[0];
    var rivalRight = R.mode === 'duo' ? R.players[1].right
      : R.mode === 'cpu' ? (R.cpu ? R.cpu.right : 0)
      : R.rivalShown;
    var rivalScore = R.mode === 'duo' ? R.players[1].right
      : R.mode === 'cpu' ? (R.cpu ? R.cpu.right : 0)
      : R.rivalRight;
    runnerYou.style.left = laneX(you.right) + 'px';
    runnerRival.style.left = laneX(rivalRight) + 'px';
    scoreYou.textContent = you.right;
    scoreRival.textContent = rivalScore;
  }
  function updateHud() {
    if (!R) return;
    if (isRace()) {
      var left = Math.max(0, ROUND_MS - elapsed());
      hudTime.textContent = Math.ceil(left / 1000) + 's';
      hudTime.classList.toggle('low', left < 10000 && R.phase === 'run');
      timefill.style.width = (left / ROUND_MS * 100) + '%';
      timefill.classList.toggle('low', left < 10000);
    } else {
      var p0 = R.players[0];
      hudTime.textContent = Math.min(p0.done + 1, PRACTICE_Q) + ' / ' + PRACTICE_Q;
      hudTime.classList.remove('low');
    }
    /* mini ping bottom-left, online only, short text */
    var showPing = R.mode === 'online' && net && net.stats;
    pingEl.classList.toggle('hidden', !showPing);
    if (showPing) {
      var ms = net.stats().rtt;
      pingMs.textContent = (ms == null ? '–' : ms) + ' ms';
      pingEl.className = ms == null || ms <= 100 ? '' : ms <= 200 ? 'warn' : 'bad';
    }
    var p = R.players[0];
    hudScore.textContent = R.mode === 'duo'
      ? '● ' + R.players[0].right + ' · ■ ' + R.players[1].right
      : p.right + ' correct' + (p.streak >= 2 ? ' · streak ' + p.streak : '');
  }

  /* ---------- finishing ---------- */
  function statsLine(p) {
    return p.right + ' correct · ' + Math.round(accOf(p) * 100) + '% accuracy · best streak ' + p.bestStreak;
  }
  function compare(a, b) {
    /* a, b: {r, w, bs} — returns 1 if a wins, -1 if b wins, 0 tie */
    if (a.r !== b.r) return a.r > b.r ? 1 : -1;
    var aa = a.r + a.w ? a.r / (a.r + a.w) : 1;
    var bb = b.r + b.w ? b.r / (b.r + b.w) : 1;
    if (aa !== bb) return aa > bb ? 1 : -1;
    if ((a.bs || 0) !== (b.bs || 0)) return (a.bs || 0) > (b.bs || 0) ? 1 : -1;
    return 0;
  }
  function finOf(p) { return { r: p.right, w: p.wrong, bs: p.bestStreak }; }
  function finishRun() {
    if (R.phase === 'done' || R.phase === 'wait') return;
    R.frozen = isRace() ? ROUND_MS : elapsed();
    if (R.mode === 'solo') {
      R.phase = 'done';
      var p = R.players[0];
      var key = 'best' + R.soloMode + R.table;
      var best = sget(key, 0) | 0;
      var val = R.soloMode === 1 ? p.right : Math.round(p.right / Math.max(1, p.done) * 100);
      var rec = val > best;
      if (rec) sset(key, val);
      sset('solved', (sget('solved', 0) | 0) + p.right);
      sndEnd(p.right >= p.done * 0.8);
      var tricky = trickyOf(p);
      showOverlay((R.soloMode ? 'Race · ' : 'Practice · ') + tableName(R.table),
        val === 100 && R.soloMode === 0 ? 'Full marks!' : R.soloMode === 1 ? "Time's up!" : 'Page complete',
        (R.soloMode === 1 ? p.right + ' correct in 60 s' : val + '% correct') +
        ' · ' + p.right + '/' + p.done + ' right · best streak ' + p.bestStreak + '.' +
        (rec && best > 0 ? ' New record!' : ' Best: ' + Math.max(best, val) + (R.soloMode ? '' : '%') + '.') +
        (tricky ? ' Practise: ' + tricky + '.' : ''),
        R.soloMode ? 'Race again' : 'New page', startSolo);
    } else if (R.mode === 'cpu') {
      R.phase = 'done';
      var me = R.players[0], c = R.cpu;
      var win = compare(finOf(me), finOf(c));
      if (win > 0) sset('wins', (sget('wins', 0) | 0) + 1);
      sset('solved', (sget('solved', 0) | 0) + me.right);
      sndEnd(win >= 0);
      var tricky2 = trickyOf(me);
      showOverlay('vs Computer · ' + LEVEL_NAMES[level] + ' · ' + tableName(R.table),
        win > 0 ? 'You win! 🏆' : win < 0 ? 'The bot wins' : "It's a tie!",
        'You: ' + statsLine(me) + '. Bot: ' + statsLine(c) + '.' +
        (tricky2 ? ' Practise: ' + tricky2 + '.' : ''),
        'Race again', startCpu);
    } else if (R.mode === 'duo') {
      R.phase = 'done';
      var p1 = R.players[0], p2 = R.players[1];
      var w = compare(finOf(p1), finOf(p2));
      sset('solved', (sget('solved', 0) | 0) + p1.right + p2.right);
      sndEnd(true);
      showOverlay('2 players · ' + tableName(R.table),
        w === 0 ? "It's a tie!" : 'Player ' + (w > 0 ? 1 : 2) + ' wins! 🏆',
        'Player 1: ' + statsLine(p1) + '. Player 2: ' + statsLine(p2) + '.',
        'Race again', startDuo);
    } else if (R.mode === 'online') {
      R.phase = 'wait';
      var mine = R.players[0];
      R.myFin = finOf(mine);
      resultEl.textContent = "Time's up! You got " + mine.right + ' right — waiting for the final result…';
      if (net && !R.finSent) {
        R.finSent = true;
        net.event('fin', R.myFin);
      }
      if (room && room.isHost) hostMaybeResult();
    }
  }

  /* ---------- pause ---------- */
  function togglePause() {
    if (!R) return;
    if (!overlay.classList.contains('hidden')) {
      if (paused) resumeRun();
      return;
    }
    if (R.mode === 'online') {
      showOverlay('Online race', 'Paused view',
        'The clock keeps running online — your rival is still answering!',
        'Back to the race', function () { overlay.classList.add('hidden'); });
      return;
    }
    paused = true;
    R.pauseStart = performance.now();
    var p = R.players[0];
    showOverlay('Paused', 'Take a breath',
      (isRace()
        ? 'The clock is frozen at ' + Math.ceil(Math.max(0, ROUND_MS - elapsed()) / 1000) + 's. '
        : 'Question ' + Math.min(p.done + 1, PRACTICE_Q) + ' of ' + PRACTICE_Q + '. ') +
      p.right + ' correct so far. Resume when you are ready.',
      'Resume', resumeRun);
  }
  function resumeRun() {
    if (!paused) { overlay.classList.add('hidden'); return; }
    paused = false;
    if (R) R.pausedTotal += performance.now() - R.pauseStart;
    overlay.classList.add('hidden');
  }
  $('btn-pause').addEventListener('click', togglePause);

  /* ---------- online ---------- */
  function leaveOnline() {
    if (net) { try { net.destroy(); } catch (e) {} net = null; }
    if (room) { try { room.leave(); } catch (e) {} room = null; }
  }
  function myVelocity() {
    if (!R || R.phase !== 'run') return 0;
    var now = elapsed();
    var w = R.velWindow;
    while (w.length && now - w[0][0] > 4000) w.shift();
    if (w.length < 2) return 0;
    var dt = (now - w[0][0]) / 1000;
    return dt > 0.4 ? (R.players[0].right - w[0][1]) / dt : 0;
  }
  function startOnline(r) {
    room = r;
    newRun('online', table, 0);
    showStage('Online · ' + tableName(table), true, '● You', '■ Rival');
    resultEl.textContent = 'Connected! Setting up the race…';
    hintEl.textContent = 'Same questions as your rival. Most right in 60 seconds wins!';
    net = window.PewPlayNet.create(room, {
      rate: 20, rateRelay: 10,
      getState: function () {
        var p = R ? R.players[0] : null;
        return p ? { r: p.right, w: p.wrong, v: Math.round(myVelocity() * 100) / 100 }
                 : { r: 0, w: 0, v: 0 };
      },
      onState: function (p, age) {
        if (!R || !p) return;
        R.rivalRight = Math.max(R.rivalRight, p.r | 0);
        R.rivalWrong = Math.max(R.rivalWrong, p.w | 0);
        R.rivalVel = p.v || 0;
        R.rivalAge = age;
        R.rivalAt = performance.now();
        if (R.waitShown) { R.waitShown = false; overlay.classList.add('hidden'); }
      },
      onEvent: onNetEvent
    });
    net.probe('p0', function () { return [room && room.isHost ? R.players[0].right : R.rivalShown, 0]; });
    net.probe('p1', function () { return [room && room.isHost ? R.rivalShown : R.players[0].right, 0]; });
    net.probe('ball', function () { return [room && room.isHost ? R.players[0].right : R.rivalShown, 0]; });
    room.on('player-left', function () {
      if (R && R.mode === 'online' && !R.resultShown) {
        R.phase = 'done';
        showOverlay('Online race', 'Your rival left', 'The match ended early. Head back and find a new rival!',
          'Main menu', openMenu);
      }
    });
    room.on('closed', function () {
      if (R && R.mode === 'online' && !R.resultShown) {
        R.phase = 'done';
        showOverlay('Online race', 'Match closed', 'The host closed the match.',
          'Main menu', openMenu);
      }
    });
    if (room.isHost) setTimeout(function () { hostSetup(); }, 500);
  }
  function hostSetup() {
    if (!room || !room.isHost || !R) return;
    var seed = (Math.random() * 0x7fffffff) | 0;
    R.againMe = R.againPeer = false;
    setupRaceOnline(table, seed);
    net.event('setup', { table: table, seed: seed });
    setTimeout(function () { if (R && R.phase === 'count' && !R.goSent) hostGo(); }, 2500);
  }
  function setupRaceOnline(tableIdx, seed) {
    var keepAgain = R && { me: R.againMe, peer: R.againPeer };
    newRun('online', tableIdx, seed);
    if (keepAgain) { R.againMe = keepAgain.me; R.againPeer = keepAgain.peer; }
    showStage('Online · ' + tableName(tableIdx), true, '● You', '■ Rival');
    resultEl.textContent = 'Get ready…';
    drawLanes();
  }
  function hostGo() {
    if (!R || R.goSent) return;
    R.goSent = true;
    net.event('go', {});
    countdown(3000, beginRun);
  }
  function onNetEvent(type, d, age) {
    if (!R || R.mode !== 'online') return;
    if (type === 'setup' && room && !room.isHost) {
      setupRaceOnline(d.table | 0, d.seed | 0);
      net.event('ack', {});
    } else if (type === 'ack' && room && room.isHost) {
      hostGo();
    } else if (type === 'go' && room && !room.isHost) {
      countdown(Math.max(600, 3000 - age), beginRun);
    } else if (type === 'fin') {
      R.oppFin = d;
      if (room && room.isHost) hostMaybeResult();
    } else if (type === 'result') {
      showOnlineResult(d);
    } else if (type === 'again') {
      R.againPeer = true;
      if (room && room.isHost && R.againMe) hostSetup();
      else if (R.resultShown) resultEl.textContent = 'Your rival wants a rematch!';
    }
  }
  function hostMaybeResult() {
    if (!room || !room.isHost || !R || R.resultShown) return;
    var mine = R.myFin, opp = R.oppFin;
    if (mine && opp) {
      var cmp = compare(mine, opp);
      var res = { win: cmp === 0 ? -1 : cmp > 0 ? 0 : 1, fins: [mine, opp] };
      net.event('result', res);
      showOnlineResult(res);
    } else if ((mine || opp) && !R.graceTimer) {
      R.graceTimer = setTimeout(function () {
        if (!R || R.resultShown) return;
        var m2 = R.myFin, o2 = R.oppFin;
        var cmp2 = m2 && o2 ? compare(m2, o2) : m2 ? 1 : -1;
        var res2 = {
          win: cmp2 === 0 ? -1 : cmp2 > 0 ? 0 : 1,
          fins: [m2 || { r: -1, w: 0, bs: 0 }, o2 || { r: -1, w: 0, bs: 0 }]
        };
        net.event('result', res2);
        showOnlineResult(res2);
      }, 6000);
    }
  }
  function showOnlineResult(res) {
    if (!R || R.resultShown) return;
    R.resultShown = true;
    if (R.graceTimer) { clearTimeout(R.graceTimer); R.graceTimer = 0; }
    var mySlot = room && room.isHost ? 0 : 1;
    var win = res.win === mySlot, tie = res.win === -1;
    R.phase = 'done';
    if (win) sset('wins', (sget('wins', 0) | 0) + 1);
    sset('solved', (sget('solved', 0) | 0) + R.players[0].right);
    sndEnd(win || tie);
    function line(slot, label) {
      var f = res.fins[slot];
      return f.r < 0 ? label + ': did not finish'
        : label + ': ' + f.r + ' correct · ' +
          Math.round((f.r + f.w ? f.r / (f.r + f.w) : 1) * 100) + '% accuracy · best streak ' + (f.bs || 0);
    }
    var tricky = trickyOf(R.players[0]);
    showOverlay('Online · ' + tableName(R.table),
      tie ? "It's a tie!" : win ? 'You win! 🏆' : 'Your rival wins',
      line(mySlot, 'You') + '. ' + line(1 - mySlot, 'Rival') + '.' +
      (tricky ? ' Practise: ' + tricky + '.' : ''),
      'Rematch', function () {
        R.againMe = true;
        ovPrimary.textContent = 'Waiting for rival…';
        if (net) net.event('again', {});
        if (room && room.isHost && R.againPeer) hostSetup();
      });
  }

  /* ---------- main loop ---------- */
  var lastFrame = performance.now();
  function frame(now) {
    requestAnimationFrame(frame);
    var dt = Math.min(0.1, (now - lastFrame) / 1000);
    lastFrame = now;
    if (net && R && R.mode === 'online') net.frame(dt);
    if (!R || paused) return;
    if (R.phase !== 'run' && R.phase !== 'wait') return;
    var ms = elapsed();
    if (R.phase === 'run') {
      R.players.forEach(function (p) {
        if (p.fb && ms >= p.fbUntil) advance(p);
        else if (p.starUntil && ms >= p.starUntil) { p.starUntil = 0; showPlayer(p); }
      });
      if (!R || R.phase !== 'run') return;   /* practice may have finished */
      if (ms - R.lastSample >= 250) {
        R.lastSample = ms;
        R.velWindow.push([ms, R.players[0].right]);
      }
      if (R.mode === 'cpu' && R.cpu) cpuStep(ms);
    }
    if (R.mode === 'online') {
      var age = R.rivalAge + (R.rivalAt ? now - R.rivalAt : 0);
      var shown = net ? net.extrapolate(R.rivalRight, R.rivalVel, age, 100) : R.rivalRight;
      R.rivalShown = Math.max(R.rivalShown, shown);
      var silence = net ? net.silence() : 0;
      if (silence > 15000 && !R.resultShown && R.phase !== 'done') {
        R.phase = 'done';
        showOverlay('Online race', 'Connection lost', 'No word from your rival for 15 seconds, so the match ended.',
          'Main menu', openMenu);
      } else if (silence > 4000 && !R.resultShown && !R.waitShown && R.phase === 'run') {
        R.waitShown = true;
        showOverlay('Online race', 'Waiting for your rival…',
          'The connection went quiet. The clock is still running.',
          'Keep waiting', function () { R.waitShown = false; overlay.classList.add('hidden'); });
      }
    }
    drawLanes();
    updateHud();
    if (R.phase === 'run' && isRace() && ms >= ROUND_MS) finishRun();
  }
  requestAnimationFrame(frame);

  /* ---------- demo positions for screenshots ---------- */
  function demoHistory(p) {
    p.history = [[3, 4], [6, 7], [8, 9], [5, 12]].map(function (ab) {
      return { a: ab[0], b: ab[1], ans: ab[0] * ab[1], typed: String(ab[0] * ab[1]), ok: true };
    });
  }
  function demo(n) {
    if (n === 1) {
      soloMode = 0;
      newRun('solo', 0, 0);
      showStage('Practice · Mixed tables', false);
      var p = R.players[0];
      demoHistory(p);
      p.q = { a: 7, b: 6, ans: 42 }; p.typed = '48';
      p.done = 9; p.right = 7; p.wrong = 2; p.bestStreak = 6;
      p.fb = { ok: false };
      showPlayer(p);
      R.frozen = 30000;
    } else if (n === 2) {
      newRun('cpu', 0, 12345);
      showStage('vs Computer · Normal · Mixed tables', true, '● You', '■ Bot Normal');
      var me = R.players[0];
      demoHistory(me);
      me.idx = 16; me.done = 16; me.right = 15; me.wrong = 1; me.streak = 9; me.bestStreak = 9;
      nextQuestion(me);
      me.typed = String(me.q.ans).slice(0, 1);
      showPlayer(me);
      R.cpu.right = 13; R.cpu.wrong = 2; R.cpu.bestStreak = 7;
      R.frozen = 38000;
      drawLanes();
    } else {
      newRun('duo', 0, 999);
      showStage('2 players · Mixed tables', true, '● Player 1', '■ Player 2');
      R.players[0].idx = 9; R.players[0].done = 9; R.players[0].right = 8; R.players[0].wrong = 1; R.players[0].streak = 5; R.players[0].bestStreak = 5;
      R.players[1].idx = 8; R.players[1].done = 9; R.players[1].right = 7; R.players[1].wrong = 2; R.players[1].bestStreak = 4;
      nextQuestion(R.players[0]);
      nextQuestion(R.players[1]);
      R.frozen = 30000;
      drawLanes();
    }
    R.phase = 'demo';
    updateHud();
  }

  /* ---------- start screen wiring ---------- */
  var tableSeg = $('table-seg');
  TABLES.forEach(function (label, i) {
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'seg-btn tbl';
    b.dataset.table = i;
    b.textContent = label;
    b.setAttribute('aria-label', i ? 'Table of ' + label : 'Mixed tables');
    b.addEventListener('click', function () { table = i; sset('table', table); syncSegs(); updateRecord(); });
    tableSeg.appendChild(b);
  });
  function syncSegs() {
    document.querySelectorAll('.seg-btn.tbl').forEach(function (b) {
      b.setAttribute('aria-pressed', String(+b.dataset.table === table));
    });
    document.querySelectorAll('.seg-btn.solo-mode').forEach(function (b) {
      b.setAttribute('aria-pressed', String(+b.dataset.mode === soloMode));
    });
    document.querySelectorAll('.seg-btn.lvl').forEach(function (b) {
      b.setAttribute('aria-pressed', String(+b.dataset.level === level));
    });
  }
  document.querySelectorAll('.seg-btn.solo-mode').forEach(function (b) {
    b.addEventListener('click', function () { soloMode = +b.dataset.mode; sset('mode', soloMode); syncSegs(); });
  });
  document.querySelectorAll('.seg-btn.lvl').forEach(function (b) {
    b.addEventListener('click', function () { level = +b.dataset.level; sset('level', level); syncSegs(); });
  });
  $('btn-solo').addEventListener('click', startSolo);
  $('btn-cpu').addEventListener('click', startCpu);
  $('btn-duo').addEventListener('click', startDuo);
  $('btn-online').addEventListener('click', function () {
    if (!window.PewPlayLobby) return;
    window.PewPlayLobby.open({
      game: 'times-tables', max: 2, title: 'Play online', gameTitle: 'Times Tables',
      onReady: startOnline, onCancel: openMenu
    });
  });
  /* fullscreen: red button inside the game, menu included.
     iPhone Safari has no element fullscreen: the button stays hidden.
     If the request is refused (iframe without allowfullscreen) it hides. */
  function fsElement() { return document.fullscreenElement || document.webkitFullscreenElement || null; }
  function fsSupported() {
    var el = document.documentElement;
    return !!((document.fullscreenEnabled || document.webkitFullscreenEnabled) &&
              (el.requestFullscreen || el.webkitRequestFullscreen));
  }
  function syncFs() { btnFs.setAttribute('aria-label', fsElement() ? 'Exit fullscreen' : 'Enter fullscreen'); }
  if (!fsSupported()) btnFs.classList.add('hidden');
  document.addEventListener('fullscreenchange', syncFs);
  document.addEventListener('webkitfullscreenchange', syncFs);
  btnFs.addEventListener('click', function () {
    try {
      var pr;
      if (fsElement()) pr = document.exitFullscreen ? document.exitFullscreen() : document.webkitExitFullscreen();
      else {
        var el = document.documentElement;
        pr = el.requestFullscreen ? el.requestFullscreen() : el.webkitRequestFullscreen();
      }
      if (pr && pr.catch) pr.catch(function () { btnFs.classList.add('hidden'); });
      btnFs.blur();
    } catch (err) { btnFs.classList.add('hidden'); }
  });

  var soundBtn = $('btn-sound');
  function syncSound() {
    soundBtn.setAttribute('aria-pressed', String(!muted));
    soundBtn.setAttribute('aria-label', muted ? 'Sound off' : 'Sound on');
  }
  function toggleSound() {
    muted = !muted;
    sset('muted', muted);
    syncSound();
    if (!muted) sndGood();
  }
  soundBtn.addEventListener('click', toggleSound);

  document.addEventListener('visibilitychange', function () {
    if (document.hidden && R && R.phase === 'run' && R.mode !== 'online' && !paused) togglePause();
  });
  window.addEventListener('pagehide', function () { if (room) { try { room.leave(); } catch (e) {} } });
  window.addEventListener('resize', drawLanes);

  syncSegs();
  syncSound();
  updateRecord();
  var demoMatch = /[?&]demo=([123])/.exec(location.search);
  if (demoMatch) demo(+demoMatch[1]);
})();

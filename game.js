/* Cosmic Merge — PewPlay original. Drop pieces into a radial gravity well;
   matching pairs merge up a ten-step chain. All graphics and sounds are
   generated in code; no external assets or network.
   Shell: planetarium identity (brass ring, cream panels, indigo sky),
   zero bars — mode panel top-left, big scoreboard top-centre, red
   fullscreen + labels/pause/sound/end top-right (fullscreen also in the
   menu), UNDO/PULSE named buttons bottom-right. Drag to aim, release to
   drop: no extra touch controls needed. */
(function () {
  'use strict';

  var CX = 500, CY = 500, RING = 425;
  var TIERS = [
    { name: 'Mote',        r: 17,  c: '#ffd166', d: '#b97e10', pat: 'dots' },
    { name: 'Pebble',      r: 23,  c: '#4cc9c0', d: '#1d7a72', pat: 'stripes' },
    { name: 'Moonlet',     r: 30,  c: '#9db4e8', d: '#4a63a8', pat: 'crescent' },
    { name: 'Moon',        r: 39,  c: '#e8e4d8', d: '#9a927c', pat: 'craters' },
    { name: 'Planet',      r: 50,  c: '#7bd88a', d: '#2e7d46', pat: 'bands' },
    { name: 'Ringed',      r: 63,  c: '#ff8c42', d: '#b3541e', pat: 'ring' },
    { name: 'Star',        r: 78,  c: '#ffc93c', d: '#c98a00', pat: 'star' },
    { name: 'Giant',       r: 95,  c: '#ff5a4e', d: '#b02a20', pat: 'spot' },
    { name: 'Galaxy',      r: 114, c: '#8b5cf6', d: '#4c2a9e', pat: 'spiral' },
    { name: 'Nebula Heart',r: 136, c: '#ff8fa3', d: '#c2446b', pat: 'heart' }
  ];
  var MODES = {
    calm:    { label: 'Calm',    sub: 'Empty well · forgiving ring', anchors: 0, danger: 5,   scale: 0.94, mult: 1,   weights: [38, 32, 20, 10] },
    classic: { label: 'Classic', sub: '2 anchor rocks in the well',  anchors: 2, danger: 3,   scale: 1,    mult: 1,   weights: [34, 30, 22, 14] },
    dense:   { label: 'Dense',   sub: '3 rocks · score ×1.5',        anchors: 3, danger: 2.5, scale: 1.08, mult: 1.5, weights: [30, 30, 24, 16] }
  };

  function $(id) { return document.getElementById(id); }
  var canvas = $('game'), ctx = canvas.getContext('2d');
  var els = {
    play: $('play'), start: $('start'), overlay: $('overlay'),
    score: $('stat-score'), best: $('stat-best'), big: $('stat-big'),
    chipNext: $('chip-next'), chipHold: $('chip-hold'), chain: $('chain'),
    live: $('live'), record: $('record'),
    modeName: $('hud-mode-name'), modeSub: $('hud-mode-sub'),
    ovTitle: $('ov-title'), ovName: $('ov-name'), ovText: $('ov-text'),
    ovPrimary: $('ov-primary'), ovSecondary: $('ov-secondary'), ovTertiary: $('ov-tertiary'),
    undoN: $('undo-n'), pulseN: $('pulse-n')
  };

  function store(k, v) { try { if (v === undefined) return localStorage.getItem('cosmic-merge:' + k); localStorage.setItem('cosmic-merge:' + k, v); } catch (e) { return null; } }
  var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  var mode = store('mode') || 'classic';
  if (!MODES[mode]) mode = 'classic';
  var muted = store('muted') === '1';
  var labels = store('labels') !== '0';

  /* Seeded RNG so tests and screenshots are reproducible. */
  var rngState = 1;
  function seedRng(s) { rngState = (s >>> 0) || 1; }
  function rnd() {
    rngState = (rngState + 0x6D2B79F5) >>> 0;
    var t = rngState;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  var S = null; /* run state */
  var nextId = 1;
  var particles = [], floaters = [];
  var aimAngle = -Math.PI / 2, aimVel = 0, lastAimT = 0, lastAimA = aimAngle;
  var keys = {};
  var overlayKind = null;
  var view = { w: 0, h: 0, scale: 1, ox: 0, oy: 0 };

  function best(m) { return parseInt(store('best-' + m) || '0', 10) || 0; }
  function radius(tier) { return TIERS[tier].r * MODES[S.mode].scale; }

  function drawTier() {
    var w = MODES[S.mode].weights, total = 0, i;
    for (i = 0; i < w.length; i++) total += w[i];
    var x = rnd() * total;
    for (i = 0; i < w.length; i++) { x -= w[i]; if (x < 0) return i; }
    return 0;
  }

  function makeAnchors(n) {
    var out = [], i;
    for (i = 0; i < n; i++) {
      var a = -Math.PI / 2 + i * (Math.PI * 2 / n) + 0.6;
      out.push({ x: CX + Math.cos(a) * 248, y: CY + Math.sin(a) * 248, r: 34, anchor: true });
    }
    return out;
  }

  function newRun(m, seed) {
    mode = m; store('mode', m);
    seedRng(seed === undefined ? (Date.now() % 2147483647) : seed);
    S = {
      mode: m, phase: 'playing', score: 0, drops: 0, merges: 0,
      bodies: [], anchors: makeAnchors(MODES[m].anchors),
      current: 0, next: 0, held: -1, canHold: true,
      cooldown: 0, danger: 0, biggest: -1, combo: 0, comboT: 0,
      undos: 3, pulses: 2, snapshot: null, time: 0, warned: false
    };
    S.current = drawTier(); S.next = drawTier();
    particles = []; floaters = [];
    aimAngle = -Math.PI / 2; aimVel = 0;
    els.start.classList.add('hidden');
    els.play.classList.remove('hidden');
    $('app').classList.add('in-game');
    hideOverlay();
    syncModeSeg(); updateHud(); resize();
    announce(MODES[m].label + ' run started. Current piece: ' + TIERS[S.current].name + ', number ' + (S.current + 1) + '.');
  }

  function snapshot() {
    return JSON.stringify({
      bodies: S.bodies, score: S.score, drops: S.drops, merges: S.merges,
      current: S.current, next: S.next, held: S.held, biggest: S.biggest,
      rngState: rngState
    });
  }
  function restore(json) {
    var d = JSON.parse(json);
    S.bodies = d.bodies; S.score = d.score; S.drops = d.drops; S.merges = d.merges;
    S.current = d.current; S.next = d.next; S.held = d.held; S.biggest = d.biggest;
    rngState = d.rngState; S.danger = 0; S.cooldown = 0.35; S.canHold = true; S.combo = 0;
  }

  function launcherPos(tier) {
    var d = RING - radius(tier) - 16;
    return { x: CX + Math.cos(aimAngle) * d, y: CY + Math.sin(aimAngle) * d };
  }

  function drop() {
    if (!S || S.phase !== 'playing' || S.cooldown > 0) return false;
    S.snapshot = snapshot();
    var p = launcherPos(S.current);
    var tang = Math.max(-1, Math.min(1, aimVel)) * 300;
    var tx = -Math.sin(aimAngle), ty = Math.cos(aimAngle);
    S.bodies.push({
      id: nextId++, tier: S.current, x: p.x, y: p.y,
      vx: -Math.cos(aimAngle) * 140 + tx * tang,
      vy: -Math.sin(aimAngle) * 140 + ty * tang,
      r: radius(S.current), age: 0, pop: 0, angle: rnd() * 6.28, spin: tang * 0.004
    });
    if (S.current > S.biggest) S.biggest = S.current;
    S.drops++;
    S.current = S.next; S.next = drawTier();
    S.cooldown = 0.5; S.canHold = true;
    tone(220, 0.12, 'sine', 0.05, 120);
    updateHud();
    return true;
  }

  function hold() {
    if (!S || S.phase !== 'playing' || !S.canHold) return false;
    if (S.held < 0) { S.held = S.current; S.current = S.next; S.next = drawTier(); }
    else { var t = S.held; S.held = S.current; S.current = t; }
    S.canHold = false;
    tone(520, 0.08, 'triangle', 0.05);
    announce('Holding ' + TIERS[S.held].name + '. Current: ' + TIERS[S.current].name + '.');
    updateHud();
    return true;
  }

  function undo() {
    if (!S || !S.snapshot || S.undos <= 0) return false;
    if (S.phase !== 'playing' && S.phase !== 'over') return false;
    restore(S.snapshot);
    S.snapshot = null; S.undos--; S.phase = 'playing';
    hideOverlay(); updateHud();
    announce('Drop undone. ' + S.undos + ' undos left.');
    return true;
  }

  function pulse() {
    if (!S || S.phase !== 'playing' || S.pulses <= 0) return false;
    S.pulses--;
    S.bodies.forEach(function (b) {
      var dx = CX - b.x, dy = CY - b.y, d = Math.hypot(dx, dy) || 1;
      var f = 240 * (0.35 + d / RING);
      b.vx += dx / d * f; b.vy += dy / d * f;
    });
    if (!reduced) for (var i = 0; i < 36; i++) {
      var a = i / 36 * Math.PI * 2;
      particles.push({ x: CX + Math.cos(a) * RING * 0.92, y: CY + Math.sin(a) * RING * 0.92, vx: -Math.cos(a) * 260, vy: -Math.sin(a) * 260, life: 0.55, c: '#e0a81e', r: 4 });
    }
    tone(90, 0.35, 'sine', 0.12, 55);
    announce('Gravity pulse! ' + S.pulses + ' left.');
    updateHud();
    return true;
  }

  /* ---------- physics ---------- */
  function step(dt) {
    var i, j, b;
    for (i = 0; i < S.bodies.length; i++) {
      b = S.bodies[i];
      var dx = CX - b.x, dy = CY - b.y, d = Math.hypot(dx, dy) || 1;
      var g = 640 * (0.3 + 0.7 * Math.min(1, d / RING));
      b.vx += dx / d * g * dt; b.vy += dy / d * g * dt;
      var damp = Math.exp(-0.32 * dt);
      b.vx *= damp; b.vy *= damp;
      b.x += b.vx * dt; b.y += b.vy * dt;
      b.angle += b.spin * dt + (b.vx * 0.0004) * dt * 60;
      b.age += dt; if (b.pop > 0) b.pop = Math.max(0, b.pop - dt * 3.2);
    }
    for (var iter = 0; iter < 3; iter++) {
      for (i = 0; i < S.bodies.length; i++) {
        for (j = i + 1; j < S.bodies.length; j++) collide(S.bodies[i], S.bodies[j]);
        for (j = 0; j < S.anchors.length; j++) collideAnchor(S.bodies[i], S.anchors[j]);
        wall(S.bodies[i]);
      }
    }
  }

  function collide(a, b) {
    var dx = b.x - a.x, dy = b.y - a.y, min = a.r + b.r;
    var d2 = dx * dx + dy * dy;
    if (d2 >= min * min || d2 === 0) return;
    var d = Math.sqrt(d2), nx = dx / d, ny = dy / d, overlap = min - d;
    var ma = a.r * a.r, mb = b.r * b.r, tot = ma + mb;
    a.x -= nx * overlap * (mb / tot); a.y -= ny * overlap * (mb / tot);
    b.x += nx * overlap * (ma / tot); b.y += ny * overlap * (ma / tot);
    var rvx = b.vx - a.vx, rvy = b.vy - a.vy;
    var vn = rvx * nx + rvy * ny;
    if (vn < 0) {
      var imp = -(1 + 0.12) * vn / (1 / ma + 1 / mb);
      a.vx -= imp / ma * nx; a.vy -= imp / ma * ny;
      b.vx += imp / mb * nx; b.vy += imp / mb * ny;
      /* tangential friction so the pile settles instead of skating */
      var tx = -ny, ty = nx, vt = rvx * tx + rvy * ty;
      var f = vt * 0.08;
      a.vx += tx * f * (mb / tot); a.vy += ty * f * (mb / tot);
      b.vx -= tx * f * (ma / tot); b.vy -= ty * f * (ma / tot);
    }
  }

  function collideAnchor(b, an) {
    var dx = b.x - an.x, dy = b.y - an.y, min = b.r + an.r;
    var d = Math.hypot(dx, dy);
    if (d >= min || d === 0) return;
    var nx = dx / d, ny = dy / d;
    b.x = an.x + nx * min; b.y = an.y + ny * min;
    var vn = b.vx * nx + b.vy * ny;
    if (vn < 0) { b.vx -= 1.15 * vn * nx; b.vy -= 1.15 * vn * ny; }
  }

  function wall(b) {
    var dx = b.x - CX, dy = b.y - CY, d = Math.hypot(dx, dy) || 1;
    var max = RING - b.r;
    if (d > max) {
      var nx = dx / d, ny = dy / d;
      b.x = CX + nx * max; b.y = CY + ny * max;
      var vn = b.vx * nx + b.vy * ny;
      if (vn > 0) { b.vx -= 1.1 * vn * nx; b.vy -= 1.1 * vn * ny; }
    }
  }

  function merges() {
    var used = {}, i, j;
    for (i = 0; i < S.bodies.length; i++) {
      for (j = i + 1; j < S.bodies.length; j++) {
        var a = S.bodies[i], b = S.bodies[j];
        if (a.tier !== b.tier || used[a.id] || used[b.id]) continue;
        if (a.age < 0.12 || b.age < 0.12) continue;
        var d = Math.hypot(b.x - a.x, b.y - a.y);
        if (d > a.r + b.r + 2) continue;
        used[a.id] = used[b.id] = true;
        mergePair(a, b);
        i = -1; break; /* restart scan after mutation */
      }
    }
  }

  function mergePair(a, b) {
    S.bodies = S.bodies.filter(function (x) { return x !== a && x !== b; });
    S.merges++;
    S.combo = S.comboT > 0 ? S.combo + 1 : 1;
    S.comboT = 1.4;
    var mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    if (a.tier >= TIERS.length - 1) {
      var bonus = Math.round(750 * MODES[S.mode].mult);
      S.score += bonus; S.pulses++;
      burst(mx, my, '#ff8fa3', 42);
      floaters.push({ x: mx, y: my, text: '+' + bonus, life: 1.4, c: '#ff8fa3' });
      announce('Two Nebula Hearts met and vanished for ' + bonus + ' points. Extra pulse earned!');
      tone(880, 0.4, 'triangle', 0.1, 1320);
      updateHud(); return;
    }
    var t = a.tier + 1;
    var nb = {
      id: nextId++, tier: t, x: mx, y: my,
      vx: (a.vx + b.vx) / 2, vy: (a.vy + b.vy) / 2,
      r: radius(t), age: 0.2, pop: reduced ? 0 : 1,
      angle: rnd() * 6.28, spin: (rnd() - 0.5) * 0.4
    };
    /* keep the newborn inside the ring */
    var dx = nb.x - CX, dy = nb.y - CY, d = Math.hypot(dx, dy) || 1, max = RING - nb.r;
    if (d > max) { nb.x = CX + dx / d * max; nb.y = CY + dy / d * max; }
    S.bodies.push(nb);
    var pts = Math.round((t + 1) * (t + 1) * 5 * MODES[S.mode].mult) + (S.combo > 1 ? (S.combo - 1) * 10 : 0);
    S.score += pts;
    if (t > S.biggest) {
      S.biggest = t;
      announce('New biggest: ' + TIERS[t].name + ', number ' + (t + 1) + ' of 10!');
      if (t === 8) { S.pulses++; announce('A Galaxy! Extra gravity pulse earned.'); }
    }
    burst(mx, my, TIERS[t].c, reduced ? 0 : 10 + t * 2);
    floaters.push({ x: mx, y: my - nb.r, text: '+' + pts, life: 1.1, c: TIERS[t].c });
    tone(300 + t * 75, 0.16, 'triangle', 0.07, 420 + t * 95);
    updateHud();
  }

  function burst(x, y, c, n) {
    for (var i = 0; i < n; i++) {
      var a = rnd() * Math.PI * 2, sp = 60 + rnd() * 220;
      particles.push({ x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 0.5 + rnd() * 0.4, c: c, r: 2.5 + rnd() * 3.5 });
    }
  }

  function dangerCheck(dt) {
    var touching = false;
    for (var i = 0; i < S.bodies.length; i++) {
      var b = S.bodies[i];
      if (b.age < 0.9) continue;
      if (Math.hypot(b.x - CX, b.y - CY) + b.r > RING - 3) { touching = true; break; }
    }
    if (touching) {
      S.danger += dt;
      if (!S.warned && S.danger > MODES[S.mode].danger * 0.4) {
        S.warned = true; tone(660, 0.15, 'square', 0.04);
        announce('Warning: the pile is leaning on the ring!');
      }
      if (S.danger >= MODES[S.mode].danger) gameOver();
    } else {
      S.danger = Math.max(0, S.danger - dt * 2);
      if (S.danger === 0) S.warned = false;
    }
  }

  function gameOver() {
    S.phase = 'over';
    var prevBest = best(S.mode);
    if (S.score > prevBest) store('best-' + S.mode, String(S.score));
    var prevBig = parseInt(store('biggest') || '-1', 10);
    if (S.biggest > prevBig) store('biggest', String(S.biggest));
    store('games', String((parseInt(store('games') || '0', 10) || 0) + 1));
    tone(392, 0.3, 'triangle', 0.08, 196);
    showOverlay('over');
    updateHud(); refreshRecord();
  }

  /* ---------- audio ---------- */
  var AC = null;
  function tone(freq, dur, type, gain, endFreq) {
    if (muted) return;
    try {
      if (!AC) AC = new (window.AudioContext || window.webkitAudioContext)();
      if (AC.state === 'suspended') AC.resume();
      var o = AC.createOscillator(), g = AC.createGain(), t = AC.currentTime;
      o.type = type; o.frequency.setValueAtTime(freq, t);
      if (endFreq) o.frequency.exponentialRampToValueAtTime(Math.max(30, endFreq), t + dur);
      g.gain.setValueAtTime(gain, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g); g.connect(AC.destination);
      o.start(t); o.stop(t + dur + 0.02);
    } catch (e) { /* audio unavailable */ }
  }

  /* ---------- HUD / overlay ---------- */
  function announce(msg) { els.live.textContent = msg; }
  function chip(el, tier) {
    if (tier < 0) { el.textContent = '–'; el.className = 'sq empty'; el.style.background = ''; return; }
    el.textContent = (tier + 1) + ' ' + TIERS[tier].name;
    el.className = 'sq';
    el.style.background = TIERS[tier].c;
  }
  function updateHud() {
    if (!S) return;
    els.modeName.textContent = MODES[S.mode].label;
    els.modeSub.textContent = MODES[S.mode].sub;
    els.score.textContent = S.score;
    els.best.textContent = Math.max(best(S.mode), S.score);
    els.big.textContent = S.biggest >= 0 ? (S.biggest + 1) + ' ' + TIERS[S.biggest].name : '–';
    chip(els.chipNext, S.next);
    chip(els.chipHold, S.held);
    els.undoN.textContent = S.undos;
    els.pulseN.textContent = S.pulses;
    $('btn-undo').disabled = !(S.snapshot && S.undos > 0);
    $('btn-pulse').disabled = S.pulses <= 0;
    var chips = els.chain.children;
    for (var i = 0; i < chips.length; i++) chips[i].classList.toggle('reached', i <= S.biggest);
    canvas.setAttribute('aria-label',
      'Cosmic Merge gravity well. Score ' + S.score + '. Current piece ' + TIERS[S.current].name +
      ' number ' + (S.current + 1) + ', next ' + TIERS[S.next].name + '. ' + S.bodies.length + ' pieces in the well.');
  }
  function buildChain() {
    els.chain.innerHTML = '';
    TIERS.forEach(function (t, i) {
      var s = document.createElement('span');
      s.className = 'chain-dot'; s.style.background = t.c;
      s.textContent = i + 1; s.title = t.name;
      els.chain.appendChild(s);
    });
  }
  function refreshRecord() {
    var parts = [];
    ['calm', 'classic', 'dense'].forEach(function (m) {
      if (best(m) > 0) parts.push(MODES[m].label + ' best ' + best(m));
    });
    var big = parseInt(store('biggest') || '-1', 10);
    if (big >= 0) parts.push('biggest ever: ' + TIERS[big].name);
    els.record.textContent = parts.length ? parts.join(' · ') : 'Merge two of a kind to grow the next step — all the way to the Nebula Heart.';
  }
  function syncModeSeg() {
    document.querySelectorAll('[data-mode]').forEach(function (b) {
      b.classList.toggle('active', b.getAttribute('data-mode') === mode);
      b.setAttribute('aria-pressed', b.getAttribute('data-mode') === mode ? 'true' : 'false');
    });
  }
  function showOverlay(kind) {
    overlayKind = kind;
    if (kind === 'pause') {
      els.ovTitle.textContent = 'Paused';
      els.ovText.textContent = 'Score ' + S.score + ' · ' + S.drops + ' drops · biggest ' +
        (S.biggest >= 0 ? TIERS[S.biggest].name : 'nothing yet') + '. The well is holding still.';
      els.ovPrimary.textContent = 'Resume';
      els.ovSecondary.textContent = 'Restart';
      els.ovTertiary.textContent = 'Main menu';
    } else if (kind === 'end') {
      els.ovTitle.textContent = 'End this run?';
      els.ovText.textContent = 'Score ' + S.score + ' in ' + MODES[S.mode].label + '. Ending now keeps your best score if you beat it.';
      els.ovPrimary.textContent = 'End run';
      els.ovSecondary.textContent = 'Keep playing';
      els.ovTertiary.textContent = 'Main menu';
    } else {
      els.ovTitle.textContent = 'The pile broke the ring';
      var isBest = S.score >= best(S.mode) && S.score > 0;
      els.ovText.textContent = 'Score ' + S.score + (isBest ? ' — a new ' + MODES[S.mode].label + ' best!' : ' · best ' + best(S.mode)) +
        '. ' + S.drops + ' drops, ' + S.merges + ' merges, biggest ' +
        (S.biggest >= 0 ? TIERS[S.biggest].name + ' (' + (S.biggest + 1) + '/10)' : 'nothing') + '.' +
        (S.snapshot && S.undos > 0 ? ' You can still undo the last drop.' : '');
      els.ovPrimary.textContent = 'Play again';
      els.ovSecondary.textContent = (S.snapshot && S.undos > 0) ? 'Undo last drop (' + S.undos + ')' : 'Change mode';
      els.ovTertiary.textContent = 'Main menu';
    }
    els.overlay.classList.remove('hidden');
    els.ovPrimary.focus();
  }
  function hideOverlay() { overlayKind = null; els.overlay.classList.add('hidden'); }
  function toMenu() {
    if (S) S.phase = 'menu';
    hideOverlay();
    els.play.classList.add('hidden');
    els.start.classList.remove('hidden');
    $('app').classList.remove('in-game');
    refreshRecord();
  }
  function pause() {
    if (!S || S.phase !== 'playing') return;
    S.phase = 'paused'; showOverlay('pause');
  }
  function resume() {
    if (!S) return;
    S.phase = 'playing'; hideOverlay();
  }

  /* ---------- drawing ---------- */
  var stars = [];
  (function () {
    var s = 987654321;
    function r() { s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff; return s / 0x7fffffff; }
    for (var i = 0; i < 130; i++) stars.push({ x: r() * 1000, y: r() * 1000, r: 0.8 + r() * 2.2, p: r() * 6.28 });
  })();

  function dark() { return document.documentElement.getAttribute('data-theme') === 'dark'; }

  function drawBody(b, ghost) {
    var t = TIERS[b.tier], r = b.r * (1 + (b.pop || 0) * 0.18);
    ctx.save();
    ctx.translate(b.x, b.y);
    if (ghost) ctx.globalAlpha = 0.92;
    var grad = ctx.createRadialGradient(-r * 0.35, -r * 0.4, r * 0.15, 0, 0, r);
    grad.addColorStop(0, '#ffffff');
    grad.addColorStop(0.25, t.c);
    grad.addColorStop(1, t.d);
    ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fillStyle = grad; ctx.fill();
    ctx.lineWidth = Math.max(2, r * 0.05);
    ctx.strokeStyle = 'rgba(18,12,44,0.45)'; ctx.stroke();
    ctx.save();
    ctx.beginPath(); ctx.arc(0, 0, r * 0.97, 0, Math.PI * 2); ctx.clip();
    ctx.rotate(b.angle || 0);
    ctx.fillStyle = 'rgba(255,244,236,0.55)';
    ctx.strokeStyle = 'rgba(255,244,236,0.65)';
    var i;
    if (t.pat === 'dots') {
      [[-0.35, -0.2], [0.3, -0.35], [0.05, 0.3], [-0.45, 0.35], [0.5, 0.25]].forEach(function (p) {
        ctx.beginPath(); ctx.arc(p[0] * r, p[1] * r, r * 0.13, 0, Math.PI * 2); ctx.fill();
      });
    } else if (t.pat === 'stripes') {
      ctx.lineWidth = r * 0.16;
      for (i = -2; i <= 2; i++) { ctx.beginPath(); ctx.moveTo(-r, i * r * 0.42 + r * 0.5); ctx.lineTo(r, i * r * 0.42 - r * 0.5); ctx.stroke(); }
    } else if (t.pat === 'crescent' || t.pat === 'craters') {
      ctx.beginPath(); ctx.arc(r * 0.28, -r * 0.1, r * 0.72, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(18,12,44,0.20)'; ctx.fill();
      if (t.pat === 'craters') {
        ctx.fillStyle = 'rgba(120,110,90,0.5)';
        [[-0.4, 0.25, 0.16], [-0.15, -0.45, 0.12], [-0.55, -0.2, 0.1]].forEach(function (p) {
          ctx.beginPath(); ctx.arc(p[0] * r, p[1] * r, p[2] * r, 0, Math.PI * 2); ctx.fill();
        });
      }
    } else if (t.pat === 'bands' || t.pat === 'spot') {
      ctx.fillStyle = 'rgba(255,244,236,0.35)';
      [-0.55, -0.15, 0.3, 0.65].forEach(function (y) { ctx.fillRect(-r, y * r - r * 0.09, r * 2, r * 0.18); });
      if (t.pat === 'spot') {
        ctx.beginPath(); ctx.ellipse(r * 0.3, r * 0.28, r * 0.34, r * 0.2, 0, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(255,244,236,0.8)'; ctx.fill();
      }
    } else if (t.pat === 'ring') {
      ctx.fillStyle = 'rgba(255,244,236,0.3)';
      [-0.4, 0.05, 0.5].forEach(function (y) { ctx.fillRect(-r, y * r - r * 0.08, r * 2, r * 0.16); });
    } else if (t.pat === 'star') {
      ctx.beginPath();
      for (i = 0; i < 10; i++) {
        var a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r * 0.34 : r * 0.72;
        if (i === 0) ctx.moveTo(Math.cos(a) * rr, Math.sin(a) * rr);
        else ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
      }
      ctx.closePath(); ctx.fillStyle = 'rgba(36,26,82,0.75)'; ctx.fill();
    } else if (t.pat === 'spiral') {
      ctx.lineWidth = r * 0.11; ctx.lineCap = 'round';
      for (i = 0; i < 3; i++) {
        ctx.beginPath();
        ctx.arc(0, 0, r * (0.3 + i * 0.24), i * 2.1, i * 2.1 + 3.6);
        ctx.stroke();
      }
      ctx.beginPath(); ctx.arc(0, 0, r * 0.16, 0, Math.PI * 2);
      ctx.fillStyle = '#fff4ec'; ctx.fill();
    } else if (t.pat === 'heart') {
      ctx.beginPath();
      var s = r * 0.052;
      ctx.moveTo(0, 9 * s);
      ctx.bezierCurveTo(-11 * s, 0, -7 * s, -10 * s, 0, -4.5 * s);
      ctx.bezierCurveTo(7 * s, -10 * s, 11 * s, 0, 0, 9 * s);
      ctx.fillStyle = 'rgba(255,244,236,0.92)'; ctx.fill();
    }
    ctx.restore();
    if (t.pat === 'ring') {
      ctx.beginPath();
      ctx.ellipse(0, r * 0.12, r * 1.38, r * 0.34, -0.32, 0, Math.PI * 2);
      ctx.lineWidth = r * 0.13;
      ctx.strokeStyle = 'rgba(255,209,102,0.9)'; ctx.stroke();
    }
    if (labels && r >= 21) {
      var br = Math.max(10, r * 0.3);
      ctx.beginPath(); ctx.arc(r * 0.62, r * 0.62, br, 0, Math.PI * 2);
      ctx.fillStyle = '#241a52'; ctx.fill();
      ctx.lineWidth = 2; ctx.strokeStyle = '#fff4ec'; ctx.stroke();
      ctx.fillStyle = '#fff4ec';
      ctx.font = '900 ' + Math.round(br * 1.25) + 'px system-ui, sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(String(b.tier + 1), r * 0.62, r * 0.62 + 1);
    }
    ctx.restore();
  }

  function draw(now) {
    var w = view.w, h = view.h;
    if (!w) return;
    ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
    var isDark = dark();
    var bg = ctx.createLinearGradient(0, 0, 0, h);
    if (isDark) { bg.addColorStop(0, '#241a4a'); bg.addColorStop(0.55, '#1d1438'); bg.addColorStop(1, '#120d2b'); }
    else { bg.addColorStop(0, '#fdf3e0'); bg.addColorStop(0.6, '#fbe7cd'); bg.addColorStop(1, '#f3d3ae'); }
    ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);
    /* nebula washes in the corners, behind everything */
    [[w * 0.86, h * 0.08, Math.max(w, h) * 0.42, '255,143,163'],
     [w * 0.08, h * 0.92, Math.max(w, h) * 0.46, '76,201,192'],
     [w * 0.94, h * 0.9, Math.max(w, h) * 0.34, '224,168,30']].forEach(function (nb) {
      var ng = ctx.createRadialGradient(nb[0], nb[1], 0, nb[0], nb[1], nb[2]);
      ng.addColorStop(0, 'rgba(' + nb[3] + ',' + (isDark ? 0.2 : 0.28) + ')');
      ng.addColorStop(1, 'rgba(' + nb[3] + ',0)');
      ctx.fillStyle = ng; ctx.fillRect(0, 0, w, h);
    });
    if (w > 900) {
      /* distant planets filling the wide sky, well clear of the ring */
      ctx.save();
      ctx.globalAlpha = isDark ? 0.5 : 0.42;
      var pg = ctx.createRadialGradient(w * 0.085 - 18, h * 0.56 - 20, 8, w * 0.085, h * 0.56, 58);
      pg.addColorStop(0, '#a8e6df'); pg.addColorStop(1, '#1d7a72');
      ctx.beginPath(); ctx.arc(w * 0.085, h * 0.56, 56, 0, Math.PI * 2); ctx.fillStyle = pg; ctx.fill();
      ctx.beginPath(); ctx.ellipse(w * 0.085, h * 0.56 + 8, 86, 20, -0.28, 0, Math.PI * 2);
      ctx.lineWidth = 7; ctx.strokeStyle = 'rgba(224,168,30,0.8)'; ctx.stroke();
      var mg = ctx.createRadialGradient(w * 0.925 - 12, h * 0.44 - 14, 6, w * 0.925, h * 0.44, 40);
      mg.addColorStop(0, '#ffd9e2'); mg.addColorStop(1, '#c2446b');
      ctx.beginPath(); ctx.arc(w * 0.925, h * 0.44, 38, 0, Math.PI * 2); ctx.fillStyle = mg; ctx.fill();
      ctx.beginPath(); ctx.arc(w * 0.925 + 52, h * 0.44 - 44, 11, 0, Math.PI * 2);
      ctx.fillStyle = isDark ? '#e8e4d8' : '#9a927c'; ctx.fill();
      ctx.restore();
    }
    ctx.translate(view.ox, view.oy); ctx.scale(view.scale, view.scale);

    stars.forEach(function (st) {
      var tw = reduced ? 0.7 : 0.45 + 0.35 * Math.sin(now / 900 + st.p);
      ctx.globalAlpha = tw;
      ctx.fillStyle = isDark ? '#fff4ec' : '#7a5a10';
      ctx.beginPath(); ctx.arc(st.x, st.y, st.r, 0, Math.PI * 2); ctx.fill();
    });
    ctx.globalAlpha = 1;

    /* well */
    var well = ctx.createRadialGradient(CX, CY, 40, CX, CY, RING);
    if (isDark) { well.addColorStop(0, 'rgba(255,209,102,0.26)'); well.addColorStop(0.55, 'rgba(76,201,192,0.10)'); well.addColorStop(1, 'rgba(76,201,192,0.03)'); }
    else { well.addColorStop(0, 'rgba(224,168,30,0.30)'); well.addColorStop(0.55, 'rgba(29,154,143,0.12)'); well.addColorStop(1, 'rgba(29,154,143,0.04)'); }
    ctx.beginPath(); ctx.arc(CX, CY, RING, 0, Math.PI * 2); ctx.fillStyle = well; ctx.fill();
    /* faint orbit guides inside the well */
    ctx.save();
    ctx.setLineDash([3, 9]); ctx.lineWidth = 2;
    ctx.strokeStyle = isDark ? 'rgba(255,248,234,0.16)' : 'rgba(122,90,16,0.22)';
    [0.38, 0.62, 0.85].forEach(function (f) {
      ctx.beginPath(); ctx.arc(CX, CY, RING * f, 0, Math.PI * 2); ctx.stroke();
    });
    ctx.restore();
    /* warm heart of the well */
    var heart = ctx.createRadialGradient(CX, CY, 0, CX, CY, 90);
    heart.addColorStop(0, isDark ? 'rgba(255,209,102,0.5)' : 'rgba(224,168,30,0.45)');
    heart.addColorStop(1, 'rgba(255,209,102,0)');
    ctx.beginPath(); ctx.arc(CX, CY, 90, 0, Math.PI * 2); ctx.fillStyle = heart; ctx.fill();

    if (!S) return;

    /* anchors */
    S.anchors.forEach(function (an) {
      var g = ctx.createRadialGradient(an.x - 10, an.y - 12, 6, an.x, an.y, an.r);
      g.addColorStop(0, isDark ? '#5a5480' : '#8f89b8');
      g.addColorStop(1, isDark ? '#2c2750' : '#5a5480');
      ctx.beginPath(); ctx.arc(an.x, an.y, an.r, 0, Math.PI * 2);
      ctx.fillStyle = g; ctx.fill();
      ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(18,12,44,0.5)'; ctx.stroke();
      ctx.beginPath(); ctx.arc(an.x - 9, an.y + 6, 7, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(18,12,44,0.3)'; ctx.fill();
      ctx.beginPath(); ctx.arc(an.x + 11, an.y - 8, 5, 0, Math.PI * 2); ctx.fill();
    });

    /* guide + launcher */
    if (S.phase === 'playing' && S.cooldown <= 0) {
      var p = launcherPos(S.current);
      ctx.save();
      ctx.setLineDash([8, 10]);
      ctx.lineWidth = 3;
      ctx.strokeStyle = isDark ? 'rgba(255,244,236,0.5)' : 'rgba(36,26,82,0.45)';
      ctx.beginPath();
      ctx.moveTo(p.x - Math.cos(aimAngle) * (radius(S.current) + 8), p.y - Math.sin(aimAngle) * (radius(S.current) + 8));
      ctx.lineTo(CX + Math.cos(aimAngle) * 60, CY + Math.sin(aimAngle) * 60);
      ctx.stroke();
      ctx.restore();
      drawBody({ tier: S.current, x: p.x, y: p.y, r: radius(S.current), angle: 0, pop: 0 }, true);
      /* pod on the ring */
      var px = CX + Math.cos(aimAngle) * (RING + 26), py = CY + Math.sin(aimAngle) * (RING + 26);
      ctx.save(); ctx.translate(px, py); ctx.rotate(aimAngle + Math.PI / 2);
      ctx.beginPath();
      ctx.moveTo(0, 20); ctx.lineTo(-15, -12); ctx.quadraticCurveTo(0, -20, 15, -12); ctx.closePath();
      ctx.fillStyle = '#e0a81e'; ctx.fill();
      ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(18,12,44,0.5)'; ctx.stroke();
      ctx.beginPath(); ctx.arc(0, -2, 6.5, 0, Math.PI * 2);
      ctx.fillStyle = '#fff4ec'; ctx.fill();
      ctx.restore();
    }

    S.bodies.slice().sort(function (a, b) { return b.r - a.r; }).forEach(function (b) { drawBody(b, false); });

    /* ring + danger arc */
    var dangerFrac = S.danger / MODES[S.mode].danger;
    /* brass dial: tick marks around the ring, like a planetarium instrument */
    ctx.save();
    ctx.strokeStyle = isDark ? 'rgba(224,168,30,0.55)' : 'rgba(154,106,0,0.6)';
    for (var ti = 0; ti < 60; ti++) {
      var ta = ti / 60 * Math.PI * 2, tl = ti % 5 === 0 ? 20 : 11;
      ctx.lineWidth = ti % 5 === 0 ? 4 : 2.5;
      ctx.beginPath();
      ctx.moveTo(CX + Math.cos(ta) * (RING + 9), CY + Math.sin(ta) * (RING + 9));
      ctx.lineTo(CX + Math.cos(ta) * (RING + 9 + tl), CY + Math.sin(ta) * (RING + 9 + tl));
      ctx.stroke();
    }
    ctx.restore();
    ctx.beginPath(); ctx.arc(CX, CY, RING, 0, Math.PI * 2);
    ctx.lineWidth = 7;
    ctx.strokeStyle = dangerFrac > 0.02 ? '#ff5a4e' : (isDark ? '#e0a81e' : '#b97e10');
    ctx.globalAlpha = dangerFrac > 0.02 ? 0.35 + 0.4 * Math.abs(Math.sin(now / 160)) : 0.9;
    ctx.stroke(); ctx.globalAlpha = 1;
    ctx.beginPath(); ctx.arc(CX, CY, RING - 9, 0, Math.PI * 2);
    ctx.lineWidth = 2;
    ctx.strokeStyle = isDark ? 'rgba(255,248,234,0.35)' : 'rgba(122,90,16,0.4)';
    ctx.stroke();
    if (dangerFrac > 0.02) {
      ctx.beginPath();
      ctx.arc(CX, CY, RING + 14, -Math.PI / 2, -Math.PI / 2 + dangerFrac * Math.PI * 2);
      ctx.lineWidth = 8; ctx.lineCap = 'round'; ctx.strokeStyle = '#ff5a4e'; ctx.stroke();
    }

    particles.forEach(function (pt) {
      ctx.globalAlpha = Math.max(0, pt.life * 1.6);
      ctx.fillStyle = pt.c;
      ctx.beginPath(); ctx.arc(pt.x, pt.y, pt.r, 0, Math.PI * 2); ctx.fill();
    });
    ctx.globalAlpha = 1;
    floaters.forEach(function (f) {
      ctx.globalAlpha = Math.min(1, f.life);
      ctx.fillStyle = f.c;
      ctx.font = '900 34px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.strokeStyle = 'rgba(18,12,44,0.65)'; ctx.lineWidth = 5;
      ctx.strokeText(f.text, f.x, f.y);
      ctx.fillText(f.text, f.x, f.y);
    });
    ctx.globalAlpha = 1;
  }

  /* ---------- loop ---------- */
  var lastT = 0;
  function frame(now) {
    requestAnimationFrame(frame);
    var dt = Math.min(0.05, lastT ? (now - lastT) / 1000 : 0.016);
    lastT = now;
    if (S && S.phase === 'playing') {
      if (keys.left) aimAngle -= 1.9 * dt;
      if (keys.right) aimAngle += 1.9 * dt;
      aimVel *= Math.exp(-6 * dt);
      S.time += dt;
      if (S.cooldown > 0) S.cooldown -= dt;
      if (S.comboT > 0) { S.comboT -= dt; if (S.comboT <= 0) S.combo = 0; }
      var sub = 4, sdt = dt / sub, i;
      for (i = 0; i < sub; i++) step(sdt);
      merges();
      if (S.phase === 'playing') dangerCheck(dt);
    }
    particles = particles.filter(function (pt) {
      pt.life -= dt; pt.x += pt.vx * dt; pt.y += pt.vy * dt;
      pt.vx *= 0.94; pt.vy *= 0.94;
      return pt.life > 0;
    });
    floaters = floaters.filter(function (f) { f.life -= dt; f.y -= 42 * dt; return f.life > 0; });
    if (!els.play.classList.contains('hidden')) draw(now);
  }

  function resize() {
    var stage = $('stage');
    var w = stage.clientWidth, h = stage.clientHeight;
    if (!w || !h) return;
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    view.w = w; view.h = h; view.dpr = dpr;
    /* keep the well clear of the HUD: mode/scoreboard/buttons on top,
       UNDO/PULSE and the hint at the bottom */
    var top = h <= 520 ? 92 : (w <= 640 ? 196 : 132);
    var bottom = h <= 520 ? 14 : (w <= 640 ? 84 : 76);
    view.scale = Math.min(w / 980, Math.max(120, h - top - bottom) / 940);
    view.ox = (w - 1000 * view.scale) / 2;
    view.oy = top + (h - top - bottom - 1000 * view.scale) / 2;
  }
  window.addEventListener('resize', resize);
  window.addEventListener('pewplay-theme', function () { /* next frame redraws */ });

  /* ---------- input ---------- */
  function aimFromEvent(e) {
    var rect = canvas.getBoundingClientRect();
    var x = (e.clientX - rect.left - view.ox) / view.scale;
    var y = (e.clientY - rect.top - view.oy) / view.scale;
    var a = Math.atan2(y - CY, x - CX);
    var now = performance.now();
    if (lastAimT) {
      var da = a - lastAimA;
      while (da > Math.PI) da -= Math.PI * 2;
      while (da < -Math.PI) da += Math.PI * 2;
      var dt = Math.max(8, now - lastAimT) / 1000;
      aimVel = aimVel * 0.55 + (da / dt) * 0.45;
    }
    lastAimA = a; lastAimT = now;
    aimAngle = a;
  }
  var pointerDown = false;
  canvas.addEventListener('pointermove', function (e) {
    if (!S || S.phase !== 'playing') return;
    if (e.pointerType === 'mouse' || pointerDown) aimFromEvent(e);
  });
  canvas.addEventListener('pointerdown', function (e) {
    if (!S || S.phase !== 'playing') return;
    pointerDown = true;
    aimVel = 0; lastAimT = 0;
    aimFromEvent(e);
    canvas.setPointerCapture && canvas.setPointerCapture(e.pointerId);
    e.preventDefault();
  });
  canvas.addEventListener('pointerup', function (e) {
    if (!pointerDown) return;
    pointerDown = false;
    if (!S || S.phase !== 'playing') return;
    aimFromEvent(e);
    drop();
  });
  canvas.addEventListener('pointercancel', function () { pointerDown = false; });

  document.addEventListener('keydown', function (e) {
    var k = e.key;
    if (k === 'ArrowLeft' || k === 'a' || k === 'A') { keys.left = true; if (S && S.phase === 'playing') e.preventDefault(); }
    else if (k === 'ArrowRight' || k === 'd' || k === 'D') { keys.right = true; if (S && S.phase === 'playing') e.preventDefault(); }
    else if (k === ' ' || k === 'ArrowDown' || k === 'Enter') {
      if (S && S.phase === 'playing' && document.activeElement === document.body) { drop(); e.preventDefault(); }
    }
    else if (k === 'h' || k === 'H') hold();
    else if (k === 'u' || k === 'U') undo();
    else if (k === 'f' || k === 'F') pulse();
    else if (k === 'l' || k === 'L') toggleLabels();
    else if (k === 'm' || k === 'M') toggleSound();
    else if (k === 'Escape' || k === 'p' || k === 'P') {
      if (k === 'Escape' && fsElement()) return; /* Esc exits fullscreen, no pause */
      if (S && S.phase === 'playing') pause();
      else if (S && S.phase === 'paused') resume();
    }
  });
  document.addEventListener('keyup', function (e) {
    if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') keys.left = false;
    if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') keys.right = false;
  });
  document.addEventListener('visibilitychange', function () {
    if (document.hidden && S && S.phase === 'playing') pause();
  });

  function toggleLabels() {
    labels = !labels; store('labels', labels ? '1' : '0');
    var b = $('btn-labels');
    b.setAttribute('aria-pressed', labels ? 'true' : 'false');
    b.setAttribute('aria-label', labels ? 'Number labels on' : 'Number labels off');
  }
  function toggleSound() {
    muted = !muted; store('muted', muted ? '1' : '0');
    var b = $('btn-sound');
    b.setAttribute('aria-pressed', muted ? 'false' : 'true');
    b.setAttribute('aria-label', muted ? 'Sound off' : 'Sound on');
    b.querySelector('.wave').style.display = muted ? 'none' : '';
  }

  document.querySelectorAll('[data-mode]').forEach(function (b) {
    b.addEventListener('click', function () { mode = b.getAttribute('data-mode'); store('mode', mode); syncModeSeg(); });
  });
  $('btn-play').addEventListener('click', function () { newRun(mode); });
  $('btn-hold').addEventListener('click', hold);
  $('btn-undo').addEventListener('click', undo);
  $('btn-pulse').addEventListener('click', pulse);
  $('btn-labels').addEventListener('click', toggleLabels);
  $('btn-sound').addEventListener('click', toggleSound);
  $('btn-pause').addEventListener('click', pause);
  $('btn-end').addEventListener('click', function () {
    if (S && S.phase === 'playing') { S.phase = 'paused'; showOverlay('end'); }
  });
  els.ovPrimary.addEventListener('click', function () {
    if (overlayKind === 'pause') resume();
    else if (overlayKind === 'end') { hideOverlay(); gameOver(); }
    else if (overlayKind === 'over') newRun(S.mode);
  });
  els.ovSecondary.addEventListener('click', function () {
    if (overlayKind === 'pause') newRun(S.mode);
    else if (overlayKind === 'end') resume();
    else if (overlayKind === 'over') { if (!undo()) toMenu(); }
  });
  els.ovTertiary.addEventListener('click', toMenu);

  /* fullscreen: red button in-game, also in the menu. Safari iPhone has no
     element fullscreen: button hidden; a refused request hides it too. */
  var btnFs = $('btn-fullscreen');
  function fsElement() { return document.fullscreenElement || document.webkitFullscreenElement || null; }
  function fsSupported() {
    var elm = document.documentElement;
    return !!((document.fullscreenEnabled || document.webkitFullscreenEnabled) &&
              (elm.requestFullscreen || elm.webkitRequestFullscreen));
  }
  function syncFs() { btnFs.setAttribute('aria-label', fsElement() ? 'Exit fullscreen' : 'Enter fullscreen'); }
  if (!fsSupported()) btnFs.classList.add('hidden');
  document.addEventListener('fullscreenchange', syncFs);
  document.addEventListener('webkitfullscreenchange', syncFs);
  btnFs.addEventListener('click', function () {
    btnFs.blur();
    try {
      var pr;
      if (fsElement()) pr = document.exitFullscreen ? document.exitFullscreen() : document.webkitExitFullscreen();
      else {
        var elm = document.documentElement;
        pr = elm.requestFullscreen ? elm.requestFullscreen() : elm.webkitRequestFullscreen();
      }
      if (pr && pr.catch) pr.catch(function () { btnFs.classList.add('hidden'); });
    } catch (err) { btnFs.classList.add('hidden'); }
  });

  /* ---------- test / screenshot hooks ---------- */
  function spawn(tier, x, y, vx, vy) {
    var b = {
      id: nextId++, tier: tier, x: x, y: y, vx: vx || 0, vy: vy || 0,
      r: radius(tier), age: 1, pop: 0, angle: tier * 0.7, spin: 0
    };
    S.bodies.push(b);
    if (tier > S.biggest) S.biggest = tier;
    updateHud();
    return b;
  }
  function arrange() {
    /* a handsome settled pile for screenshots */
    S.bodies = [];
    spawn(8, CX, CY + 30);
    spawn(6, CX - 190, CY - 60);
    spawn(5, CX + 200, CY - 40);
    spawn(4, CX - 90, CY - 190);
    spawn(4, CX + 110, CY + 190);
    spawn(3, CX + 40, CY - 250);
    spawn(2, CX - 260, CY + 120);
    spawn(2, CX + 270, CY + 130);
    spawn(1, CX - 150, CY + 230);
    spawn(0, CX + 170, CY - 210);
    S.score = Math.max(S.score, 1240);
    updateHud();
  }

  window.CosmicMerge = {
    start: function (m, seed) { newRun(m || mode, seed); },
    state: function () {
      if (!S) return null;
      return {
        mode: S.mode, phase: S.phase, score: S.score, drops: S.drops, merges: S.merges,
        bodies: S.bodies.length, tiers: S.bodies.map(function (b) { return b.tier; }),
        current: S.current, next: S.next, held: S.held, canHold: S.canHold,
        biggest: S.biggest, danger: S.danger, undos: S.undos, pulses: S.pulses,
        cooldown: S.cooldown, aim: aimAngle
      };
    },
    aim: function (a) { aimAngle = a; aimVel = 0; },
    drop: drop, hold: hold, undo: undo, pulse: pulse,
    spawn: spawn, arrange: arrange, pause: pause, resume: resume
  };

  buildChain();
  syncModeSeg();
  refreshRecord();
  if (!labels) { labels = true; toggleLabels(); }
  if (muted) { muted = false; toggleSound(); }
  resize();
  requestAnimationFrame(frame);
})();

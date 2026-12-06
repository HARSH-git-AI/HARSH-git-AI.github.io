// Nesting bench: Bottom-Left Fill, GA + BLF and SA + BLF on real OptiLAM layer outlines.
// Parts are rasterised onto a 4 mm grid; occupancy is kept as bit rows so BLF stays fast
// enough to run thousands of placements in the browser.
(function () {
  'use strict';
  var PARTS = window.NEST_PARTS, cv = document.getElementById('nest-canvas');
  if (!PARTS || !cv) return;
  var ctx = cv.getContext('2d');
  var CELL = 4, W_MM = 260, COLS = Math.ceil(W_MM / CELL), WORDS = Math.ceil(COLS / 32), MAXROWS = 160;
  var grid = new Uint32Array(MAXROWS * WORDS);
  var N = PARTS.length;
  var TOTAL_AREA = PARTS.reduce(function (s, p) { return s + p.a; }, 0);

  /* ---- geometry: four 90° variants per part, each with a bitmask per x offset ---- */
  function rotate(rings, k) {
    var out = rings.map(function (r) {
      var o = [];
      for (var i = 0; i < r.length; i += 2) {
        var x = r[i], y = r[i + 1];
        for (var j = 0; j < k; j++) { var t = x; x = -y; y = t; }
        o.push(x, y);
      }
      return o;
    });
    var mx = Infinity, my = Infinity, Mx = -Infinity, My = -Infinity;
    out.forEach(function (r) { for (var i = 0; i < r.length; i += 2) { mx = Math.min(mx, r[i]); Mx = Math.max(Mx, r[i]); my = Math.min(my, r[i + 1]); My = Math.max(My, r[i + 1]); } });
    out = out.map(function (r) { return r.map(function (v, i) { return i % 2 ? v - my : v - mx; }); });
    return { rings: out, w: Mx - mx, h: My - my };
  }
  var off = document.createElement('canvas'), octx = off.getContext('2d', { willReadFrequently: true });
  function variant(shape) {
    var SS = 4, cw = Math.ceil(shape.w / CELL + 0.01), ch = Math.ceil(shape.h / CELL + 0.01);
    off.width = cw * SS; off.height = ch * SS;
    octx.setTransform(SS / CELL, 0, 0, -SS / CELL, 0, ch * SS);   // y up, mm → px
    octx.clearRect(0, 0, shape.w + CELL, shape.h + CELL);
    var r = shape.rings[0];
    octx.beginPath();
    for (var i = 0; i < r.length; i += 2) i ? octx.lineTo(r[i], r[i + 1]) : octx.moveTo(r[i], r[i + 1]);
    octx.closePath(); octx.fillStyle = '#000'; octx.fill();
    octx.lineWidth = 0.6; octx.stroke();
    var data = octx.getImageData(0, 0, off.width, off.height).data;
    var mask = new Uint8Array(cw * ch);                  // row 0 = bottom
    for (var row = 0; row < ch; row++) for (var c = 0; c < cw; c++) {
      var py0 = (ch - 1 - row) * SS, hit = 0;
      for (var dy = 0; dy < SS && !hit; dy++) for (var dx = 0; dx < SS; dx++) {
        if (data[((py0 + dy) * off.width + c * SS + dx) * 4 + 3] > 8) { hit = 1; break; }
      }
      mask[row * cw + c] = hit;
    }
    var shifts = [];
    for (var x = 0; x + cw <= COLS; x++) {
      var m = new Uint32Array(ch * WORDS);
      for (var rr = 0; rr < ch; rr++) for (var cc = 0; cc < cw; cc++) if (mask[rr * cw + cc]) {
        var col = x + cc; m[rr * WORDS + (col >>> 5)] |= (1 << (col & 31));
      }
      shifts.push(m);
    }
    return { cw: cw, ch: ch, shifts: shifts, rings: shape.rings };
  }
  var V = PARTS.map(function (p) { return [0, 1, 2, 3].map(function (k) { return variant(rotate(p.p, k)); }); });

  /* ---- Bottom-Left Fill decoder ---- */
  function place(order, rots) {
    grid.fill(0);
    var H = 0, sumTop = 0, pos = new Array(N);
    for (var n = 0; n < order.length; n++) {
      var pi = order[n], v = V[pi][rots[pi]], placed = false;
      for (var y = 0; y + v.ch <= MAXROWS && !placed; y++) {
        for (var x = 0; x < v.shifts.length; x++) {
          var m = v.shifts[x], ok = true;
          for (var i = 0; i < v.ch && ok; i++) {
            var gb = (y + i) * WORDS, mb = i * WORDS;
            for (var w = 0; w < WORDS; w++) if (grid[gb + w] & m[mb + w]) { ok = false; break; }
          }
          if (ok) {
            for (var i2 = 0; i2 < v.ch; i2++) for (var w2 = 0; w2 < WORDS; w2++) grid[(y + i2) * WORDS + w2] |= m[i2 * WORDS + w2];
            pos[pi] = { x: x, y: y, r: rots[pi] };
            var top = y + v.ch; if (top > H) H = top; sumTop += top; placed = true; break;
          }
        }
      }
      if (!placed) return { fit: 1e12, H: MAXROWS, pos: pos };
    }
    return { fit: H * 1000 + sumTop, H: H, pos: pos };
  }

  /* ---- random helpers ---- */
  var seed = 7;
  function rnd() { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }
  function ri(n) { return Math.floor(Math.random() * n); }
  var inputOrder;
  function shuffleInput() {
    inputOrder = []; for (var i = 0; i < N; i++) inputOrder.push(i);
    for (var j = N - 1; j > 0; j--) { var k = Math.floor(rnd() * (j + 1)); var t = inputOrder[j]; inputOrder[j] = inputOrder[k]; inputOrder[k] = t; }
  }
  shuffleInput();
  function zeros() { var a = []; for (var i = 0; i < N; i++) a.push(0); return a; }

  /* ---- search strategies, run in time-sliced steps ---- */
  function GA() {
    var POP = 26, GENS = 45, ELITE = 2, pop = [], gen = 0, evals = 0;
    function ind(order, rots) { var r = place(order, rots); evals++; return { order: order, rots: rots, fit: r.fit, res: r }; }
    pop.push(ind(inputOrder.slice(), zeros()));
    while (pop.length < POP) {
      var o = inputOrder.slice(); for (var j = N - 1; j > 0; j--) { var k = ri(j + 1), t = o[j]; o[j] = o[k]; o[k] = t; }
      pop.push(ind(o, PARTS.map(function () { return ri(4); })));
    }
    function pick() { var b = pop[ri(POP)]; for (var i = 0; i < 2; i++) { var c = pop[ri(POP)]; if (c.fit < b.fit) b = c; } return b; }
    function ox(a, b) {
      var i = ri(N), j = ri(N), lo = Math.min(i, j), hi = Math.max(i, j), child = new Array(N), used = {};
      for (var k = lo; k <= hi; k++) { child[k] = a[k]; used[a[k]] = 1; }
      var p = (hi + 1) % N;
      for (var m = 0; m < N; m++) { var g = b[(hi + 1 + m) % N]; if (!used[g]) { child[p] = g; p = (p + 1) % N; } }
      return child;
    }
    return {
      evals: function () { return evals; },
      done: function () { return gen >= GENS; },
      best: function () { return pop.reduce(function (a, b) { return b.fit < a.fit ? b : a; }); },
      step: function () {
        pop.sort(function (a, b) { return a.fit - b.fit; });
        var next = pop.slice(0, ELITE);
        while (next.length < POP) {
          var A = pick(), B = pick(), order = ox(A.order, B.order);
          var rots = A.rots.map(function (r, i) { return Math.random() < 0.5 ? r : B.rots[i]; });
          if (Math.random() < 0.35) { var i1 = ri(N), i2 = ri(N), t = order[i1]; order[i1] = order[i2]; order[i2] = t; }
          for (var q = 0; q < N; q++) if (Math.random() < 0.06) rots[q] = ri(4);
          next.push(ind(order, rots));
        }
        pop = next; gen++;
      },
      progress: function () { return 'generation ' + gen + ' / ' + GENS; }
    };
  }
  function SA() {
    var ITERS = 1200, T0 = 4000, T1 = 25, it = 0, evals = 0;
    var cur = { order: inputOrder.slice(), rots: zeros() }; cur.res = place(cur.order, cur.rots); evals++;
    var best = cur, alpha = Math.pow(T1 / T0, 1 / ITERS), T = T0;
    return {
      evals: function () { return evals; },
      done: function () { return it >= ITERS; },
      best: function () { return best; },
      step: function () {
        for (var s = 0; s < 6 && it < ITERS; s++, it++) {
          var o = cur.order.slice(), r = cur.rots.slice(), u = Math.random();
          if (u < 0.55) { var a = ri(N), b = ri(N), t = o[a]; o[a] = o[b]; o[b] = t; }
          else if (u < 0.8) { var from = ri(N), to = ri(N), g = o.splice(from, 1)[0]; o.splice(to, 0, g); }
          else r[ri(N)] = ri(4);
          var res = place(o, r); evals++;
          var d = res.fit - cur.res.fit;
          if (d <= 0 || Math.random() < Math.exp(-d / T)) {
            cur = { order: o, rots: r, res: res };
            if (res.fit < best.res.fit) best = cur;
          }
          T *= alpha;
        }
      },
      progress: function () { return 'iteration ' + it + ' / ' + ITERS + ' · T = ' + T.toFixed(0); }
    };
  }

  /* ---- drawing ---- */
  var shown = null, status = 'BLF · input order';
  function draw() {
    var Wc = cv.width, Hc = cv.height, pad = 34;
    ctx.fillStyle = '#111'; ctx.fillRect(0, 0, Wc, Hc);
    var Hmm = shown ? shown.H * CELL : 0;
    var viewH = Math.max(300, Hmm + 30);
    var s = Math.min((Wc - pad * 2) / W_MM, (Hc - pad * 2 - 10) / viewH);
    var x0 = (Wc - W_MM * s) / 2, yb = Hc - pad;
    // paper strip
    ctx.fillStyle = '#e6d7b8'; ctx.fillRect(x0, yb - viewH * s, W_MM * s, viewH * s);
    ctx.strokeStyle = '#8e6c41'; ctx.lineWidth = 1; ctx.strokeRect(x0 + .5, yb - viewH * s + .5, W_MM * s - 1, viewH * s - 1);
    // ruler
    ctx.fillStyle = '#9c8d76'; ctx.font = '11px IBM Plex Mono, monospace'; ctx.textAlign = 'right';
    for (var mm = 0; mm <= viewH; mm += 50) {
      var yy = yb - mm * s; ctx.fillRect(x0 - 6, yy, 5, 1); ctx.fillText(mm, x0 - 9, yy + 4);
    }
    ctx.textAlign = 'center'; ctx.fillText('260 mm', x0 + W_MM * s / 2, yb + 20);
    if (shown) {
      ctx.lineJoin = 'round';
      for (var pi = 0; pi < N; pi++) {
        var p = shown.pos[pi]; if (!p) continue;
        var rings = V[pi][p.r].rings, ox = p.x * CELL, oy = p.y * CELL;
        ctx.beginPath();
        rings.forEach(function (r) {
          for (var i = 0; i < r.length; i += 2) {
            var X = x0 + (ox + r[i]) * s, Y = yb - (oy + r[i + 1]) * s;
            i ? ctx.lineTo(X, Y) : ctx.moveTo(X, Y);
          }
          ctx.closePath();
        });
        ctx.fillStyle = pi % 2 ? '#c4a273' : '#b8955f'; ctx.fill('evenodd');
        ctx.strokeStyle = '#e0391f'; ctx.lineWidth = 1.1; ctx.stroke();
      }
      var yh = yb - Hmm * s;
      ctx.setLineDash([6, 5]); ctx.strokeStyle = '#e0391f'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(x0 - 4, yh); ctx.lineTo(x0 + W_MM * s + 4, yh); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = '#e0391f'; ctx.textAlign = 'left'; ctx.font = '600 12px IBM Plex Mono, monospace';
      ctx.fillText('H = ' + Hmm + ' mm', x0 + W_MM * s - 92, yh - 7);
    }
    ctx.fillStyle = '#efe4cc'; ctx.textAlign = 'left'; ctx.font = '12px IBM Plex Mono, monospace';
    ctx.fillText(status, 14, 20);
  }

  /* ---- UI ---- */
  var method = 'blf', runner = null, t0 = 0, bests = {};
  var $ = function (id) { return document.getElementById(id); };
  var runBtn = $('nest-run');
  function util(H) { return TOTAL_AREA / (W_MM * H * CELL); }
  function report(res, evals, ms) {
    $('n-h').textContent = res.H * CELL + ' mm';
    $('n-u').textContent = (util(res.H) * 100).toFixed(1) + '%';
    $('n-e').textContent = evals;
    $('n-t').textContent = ms < 1000 ? Math.round(ms) + ' ms' : (ms / 1000).toFixed(1) + ' s';
  }
  function record(m, res, evals) {
    if (!bests[m] || res.fit < bests[m].fit) bests[m] = { fit: res.fit, H: res.H, evals: evals };
    var bestFit = Math.min.apply(null, Object.keys(bests).map(function (k) { return bests[k].fit; }));
    document.querySelectorAll('#n-table tr').forEach(function (tr) {
      var b = bests[tr.dataset.m], td = tr.children;
      if (!b) return;
      td[1].textContent = b.H * CELL + ' mm'; td[2].textContent = (util(b.H) * 100).toFixed(1) + '%'; td[3].textContent = b.evals;
      for (var i = 1; i < 4; i++) td[i].classList.toggle('best', b.fit === bestFit);
    });
  }
  function names(m) { return { blf: 'BLF', ga: 'GA + BLF', sa: 'SA + BLF' }[m]; }
  function run() {
    runner = null;
    if (method === 'blf') {
      var t = performance.now(), res = place(inputOrder, zeros());
      shown = res; status = 'BLF · parts placed in input order, no rotation';
      report(res, 1, performance.now() - t); record('blf', res, 1); draw(); return;
    }
    runner = method === 'ga' ? GA() : SA(); t0 = performance.now();
    runBtn.disabled = true;
    (function tick() {
      if (!runner) return;
      var start = performance.now();
      while (!runner.done() && performance.now() - start < 14) runner.step();
      var b = runner.best(), res = b.res;
      shown = res; status = names(method) + ' · ' + runner.progress();
      report(res, runner.evals(), performance.now() - t0); draw();
      if (runner.done()) {
        status = names(method) + ' · done'; draw();
        record(method, res, runner.evals()); runBtn.disabled = false; runner = null; return;
      }
      requestAnimationFrame(tick);
    })();
  }
  document.querySelectorAll('[data-method]').forEach(function (b) {
    b.addEventListener('click', function () {
      if (runner) return;
      method = b.dataset.method;
      document.querySelectorAll('[data-method]').forEach(function (x) { x.setAttribute('aria-pressed', String(x === b)); });
    });
  });
  runBtn.addEventListener('click', run);
  $('nest-shuffle').addEventListener('click', function () {
    if (runner) return;
    shuffleInput(); bests = {};
    document.querySelectorAll('#n-table tr').forEach(function (tr) { for (var i = 1; i < 4; i++) { tr.children[i].textContent = '--'; tr.children[i].classList.remove('best'); } });
    method = 'blf';
    document.querySelectorAll('[data-method]').forEach(function (x) { x.setAttribute('aria-pressed', String(x.dataset.method === 'blf')); });
    run();
  });
  run();   // start with the plain BLF baseline on screen
})();

// CNC laser engraver: a 500 x 500 mm gantry streams GRBL-style G-code and engraves a nameplate.
(function () {
  'use strict';
  var cv = document.getElementById('cnc-canvas'); if (!cv) return;
  var reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var ctx = cv.getContext('2d'), W = cv.width, H = cv.height;
  var BED = 500, S = 420 / BED, X0 = (W - BED * S) / 2, Y0 = 50;       // bed top-left in px
  var burn = document.createElement('canvas'); burn.width = W; burn.height = H;
  var bctx = burn.getContext('2d');
  var SPEED = 240;                       // mm/s on screen: programmed feed 1200 mm/min shown at 12x
  var $ = function (id) { return document.getElementById(id); };
  var gbox = $('cnc-gcode');

  function px(x, y) { return [X0 + x * S, Y0 + (BED - y) * S]; }
  function f(n) { return n.toFixed(2); }

  /* ---------- job: nameplate (gear logo + name + address line, no numbers) ---------- */
  var prog, lines;
  function circle(cx, cy, r, n) {
    var p = []; for (var i = 0; i <= n; i++) { var a = i / n * Math.PI * 2; p.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]); } return p;
  }
  function gear(cx, cy, teeth, ro, rr) {
    var p = [], per = Math.PI * 2 / teeth;
    for (var t = 0; t < teeth; t++) {
      var a = t * per;
      [[0, rr], [0.18, rr], [0.3, ro], [0.62, ro], [0.74, rr], [1, rr]].forEach(function (k, i) {
        if (t > 0 && i === 0) return;
        var ang = a + k[0] * per; p.push([cx + k[1] * Math.cos(ang), cy + k[1] * Math.sin(ang)]);
      });
    }
    p.push(p[0]); return p;
  }
  function plate(x0, y0, x1, y1, r) {
    var p = [], c = [[x1 - r, y1 - r, 0], [x0 + r, y1 - r, 90], [x0 + r, y0 + r, 180], [x1 - r, y0 + r, 270]];
    c.forEach(function (k) {
      for (var i = 0; i <= 6; i++) { var a = (k[2] + i * 15) * Math.PI / 180; p.push([k[0] + r * Math.cos(a), k[1] + r * Math.sin(a)]); }
    });
    p.push(p[0]); return p;
  }
  // stroke font on a unit box (x 0..1 across the glyph, y 0..1 up)
  var ell = []; for (var ei = 0; ei <= 24; ei++) { var ea = ei / 24 * Math.PI * 2; ell.push([.5 + .5 * Math.cos(ea), .5 + .5 * Math.sin(ea)]); }
  var bowl = [[0, 0], [0, 1], [.7, 1], [.95, .9], [1, .75], [.95, .6], [.7, .5], [0, .5]];
  var GL = {
    V: [[[0, 1], [.5, 0], [1, 1]]],
    A: [[[0, 0], [.5, 1], [1, 0]], [[.2, .35], [.8, .35]]],
    P: [bowl],
    R: [bowl, [[.45, .5], [1, 0]]],
    E: [[[1, 1], [0, 1], [0, 0], [1, 0]], [[0, .5], [.8, .5]]],
    X: [[[0, 1], [1, 0]], [[1, 1], [0, 0]]],
    T: [[[0, 1], [1, 1]], [[.5, 1], [.5, 0]]],
    U: [[[0, 1], [0, .25], [.15, .05], [.5, 0], [.85, .05], [1, .25], [1, 1]]],
    S: [[[1, .9], [.7, 1], [.3, 1], [0, .85], [0, .68], [.3, .52], [.7, .45], [1, .3], [1, .12], [.7, 0], [.3, 0], [0, .1]]],
    I: [[[.5, 1], [.5, 0]]],
    O: [ell],
    N: [[[0, 0], [0, 1], [1, 0], [1, 1]]],
    L: [[[0, 1], [0, 0], [1, 0]]],
    M: [[[0, 0], [0, 1], [.5, .4], [1, 1], [1, 0]]],
    D: [[[0, 0], [0, 1], [.6, 1], [.9, .85], [1, .5], [.9, .15], [.6, 0], [0, 0]]],
    C: [[[1, .85], [.7, 1], [.3, 1], [0, .8], [0, .2], [.3, 0], [.7, 0], [1, .15]]],
    J: [[[1, 1], [1, .2], [.85, .05], [.5, 0], [.15, .05], [0, .25]]],
    G: [[[1, .85], [.7, 1], [.3, 1], [0, .8], [0, .2], [.3, 0], [.7, 0], [1, .15], [1, .45], [.55, .45]]],
    ',': [[[.6, .15], [.3, -.2]]]
  };
  var GW = { I: .3, ',': .3, ' ': .6 }, GAP = .22;
  function text(str, x, y, h, width, w, label) {       // fit the string to `width` mm, `h` mm tall
    var units = 0, i; for (i = 0; i < str.length; i++) units += (GW[str[i]] || 1) + GAP; units -= GAP;
    var u = width / units, out = [], cx = x;
    for (i = 0; i < str.length; i++) {
      var ch = str[i], gw = (GW[ch] || 1) * u;
      (GL[ch] || []).forEach(function (st) {
        out.push({ pts: st.map(function (q) { return [cx + q[0] * gw, y + q[1] * h]; }), w: w, label: label });
      });
      cx += gw + GAP * u;
    }
    return out;
  }
  function buildJob() {
    var paths = [{ pts: plate(80, 150, 420, 340, 14), w: 1.5, label: 'plate outline' }];
    paths.push({ pts: gear(150, 265, 12, 52, 43), w: 2, label: 'gear logo' });
    paths.push({ pts: circle(150, 265, 31, 36), w: 2 }, { pts: circle(150, 265, 15, 24), w: 2 });
    paths = paths.concat(text('VAPA', 215, 252, 62, 188, 5, 'name'));
    paths = paths.concat(text('EXTRUSION SOLUTIONS', 215, 218, 18, 190, 2.4, 'tagline'));
    paths = paths.concat(text('MIDC AREA, JALGAON', 110, 176, 14, 280, 2.2, 'address'));
    prog = []; lines = [];
    function emit(text, op) { lines.push(text); op.i = lines.length - 1; prog.push(op); }
    emit('; vapa_nameplate.nc · illustrative job', { t: 'nop' });
    emit('G21 ; millimetres', { t: 'nop' });
    emit('G90 ; absolute coordinates', { t: 'nop' });
    emit('M4 S0 ; laser mode, beam off', { t: 'laser', on: false });
    var lastLabel = '';
    paths.forEach(function (path) {
      var pts = path.pts;
      if (path.label && path.label !== lastLabel) { emit('; ' + path.label, { t: 'nop' }); lastLabel = path.label; }
      emit('G0 X' + f(pts[0][0]) + ' Y' + f(pts[0][1]), { t: 'move', x: pts[0][0], y: pts[0][1], burn: false });
      emit('S800', { t: 'laser', on: true });
      for (var i = 1; i < pts.length; i++) {
        emit('G1 X' + f(pts[i][0]) + ' Y' + f(pts[i][1]) + (i === 1 ? ' F1200' : ''), { t: 'move', x: pts[i][0], y: pts[i][1], burn: true, w: path.w });
      }
      emit('S0', { t: 'laser', on: false });
    });
    emit('M5 ; laser off', { t: 'laser', on: false });
    emit('G0 X0 Y0 ; home', { t: 'move', x: 0, y: 0, burn: false });
  }

  /* ---------- machine state ---------- */
  var head = { x: 0, y: 0 }, laser = false, pc = 0, wait = 0, done = false, doneAt = 0, lastLine = -1;
  function bedTexture() {
    bctx.clearRect(0, 0, W, H);
    var g = bctx.createLinearGradient(X0, 0, X0 + BED * S, 0);
    g.addColorStop(0, '#d9bb8b'); g.addColorStop(1, '#cfae7b');
    bctx.fillStyle = g; bctx.fillRect(X0, Y0, BED * S, BED * S);
    bctx.strokeStyle = 'rgba(140,100,55,.18)'; bctx.lineWidth = 1;
    for (var i = 0; i < 46; i++) {
      var y = Y0 + 6 + i * BED * S / 46; bctx.beginPath(); bctx.moveTo(X0, y);
      for (var x = 0; x <= BED * S; x += 20) bctx.lineTo(X0 + x, y + Math.sin((x + i * 37) / 53) * 2.2);
      bctx.stroke();
    }
    // steel plate being engraved
    var p0 = px(80, 340), p1 = px(420, 150), sg = bctx.createLinearGradient(p0[0], p0[1], p1[0], p1[1]);
    sg.addColorStop(0, '#c9ccd0'); sg.addColorStop(.5, '#9ea3a8'); sg.addColorStop(1, '#bfc3c7');
    bctx.fillStyle = sg; bctx.beginPath();
    plate(80, 150, 420, 340, 14).forEach(function (q, i) { var c = px(q[0], q[1]); i ? bctx.lineTo(c[0], c[1]) : bctx.moveTo(c[0], c[1]); });
    bctx.closePath(); bctx.fill();
  }
  function restart() {
    buildJob(); bedTexture();
    head.x = 0; head.y = 0; laser = false; pc = 0; wait = 0; done = false; lastLine = -1;
    renderConsole(0);
  }
  function renderConsole(cur) {
    var from = Math.max(0, cur - 3), html = '';
    for (var i = from; i < Math.min(lines.length, from + 10); i++) {
      var t = lines[i].replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/(;.*)$/, '<span class="c">$1</span>');
      html += '<div' + (i === cur ? ' class="cur"' : '') + '>' + t + '</div>';
    }
    gbox.innerHTML = html;
    $('cnc-line').textContent = cur + 1 + ' / ' + lines.length;
  }
  function advance(dt) {
    var budget = SPEED * dt;
    while (budget > 0 && pc < prog.length) {
      var op = prog[pc];
      if (op.t !== 'move') {
        if (wait <= 0) wait = 0.06;
        wait -= dt; if (wait > 0) return;
        if (op.t === 'laser') laser = op.on;
        pc++; continue;
      }
      var speed = op.burn ? 1 : 2.5;                 // rapids travel faster
      var dx = op.x - head.x, dy = op.y - head.y, d = Math.hypot(dx, dy), stepLen = budget * speed;
      var from = px(head.x, head.y);
      if (d <= stepLen) { head.x = op.x; head.y = op.y; budget -= d / speed; pc++; }
      else { head.x += dx / d * stepLen; head.y += dy / d * stepLen; budget = 0; }
      if (op.burn && laser) {
        var to = px(head.x, head.y);
        bctx.strokeStyle = '#17120e'; bctx.lineWidth = (op.w || 2) * S; bctx.lineCap = 'round';
        bctx.beginPath(); bctx.moveTo(from[0], from[1]); bctx.lineTo(to[0], to[1]); bctx.stroke();
      }
    }
    if (pc >= prog.length && !done) { done = true; doneAt = performance.now(); laser = false; }
  }

  /* ---------- draw ---------- */
  function draw() {
    ctx.fillStyle = '#121110'; ctx.fillRect(0, 0, W, H);
    // frame + rails
    ctx.fillStyle = '#3a3f44'; ctx.fillRect(X0 - 34, Y0 - 26, BED * S + 68, BED * S + 52);
    ctx.fillStyle = '#25282b'; ctx.fillRect(X0 - 8, Y0 - 8, BED * S + 16, BED * S + 16);
    ctx.drawImage(burn, 0, 0);
    ctx.fillStyle = '#6c7278'; ctx.fillRect(X0 - 28, Y0 - 20, 12, BED * S + 40); ctx.fillRect(X0 + BED * S + 16, Y0 - 20, 12, BED * S + 40);
    var hp = px(head.x, head.y);
    // gantry beam (moves in Y) + carriage (moves in X)
    ctx.fillStyle = 'rgba(60,64,68,.92)'; ctx.fillRect(X0 - 34, hp[1] - 9, BED * S + 68, 18);
    ctx.fillStyle = '#1b1d1f'; ctx.fillRect(X0 - 34, hp[1] - 13, 22, 26); ctx.fillRect(X0 + BED * S + 12, hp[1] - 13, 22, 26);
    ctx.fillStyle = '#2a2e32'; ctx.fillRect(hp[0] - 15, hp[1] - 15, 30, 30);
    ctx.strokeStyle = '#7b828a'; ctx.lineWidth = 1; ctx.strokeRect(hp[0] - 15 + .5, hp[1] - 15 + .5, 29, 29);
    if (laser && !done) {
      var g = ctx.createRadialGradient(hp[0], hp[1], 0, hp[0], hp[1], 20);
      g.addColorStop(0, 'rgba(255,250,240,1)'); g.addColorStop(.25, 'rgba(120,120,255,.85)'); g.addColorStop(1, 'rgba(90,90,255,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(hp[0], hp[1], 20, 0, 7); ctx.fill();
    } else { ctx.fillStyle = '#555'; ctx.beginPath(); ctx.arc(hp[0], hp[1], 3, 0, 7); ctx.fill(); }
    ctx.font = '12px IBM Plex Mono, monospace'; ctx.fillStyle = '#9c8d76'; ctx.textAlign = 'left';
    ctx.fillText('500 × 500 mm bed · 5.5 W diode · shown at 12× speed', X0 - 30, H - 10);
    ctx.fillText('Y', X0 - 50, Y0 + 10); ctx.fillText('X', X0 + BED * S - 8, Y0 + BED * S + 40);
    $('cnc-pos').textContent = 'X' + f(head.x) + ' Y' + f(head.y);
    var lz = $('cnc-laser'); lz.textContent = laser && !done ? 'ON · S800' : 'OFF'; lz.className = laser && !done ? 'hot' : '';
    var cur = Math.min(pc, prog.length - 1), li = prog[cur].i;
    if (li !== lastLine) { renderConsole(li); lastLine = li; }
  }

  var visible = false, last = 0;
  function loop(t) {
    if (!visible) { last = 0; return; }
    var dt = last ? Math.min(0.05, (t - last) / 1000) : 0; last = t;
    if (!done) advance(dt);
    else if (t - doneAt > 3000) restart();
    draw();
    requestAnimationFrame(loop);
  }
  $('cnc-restart').addEventListener('click', function () { restart(); draw(); });
  restart();
  if (reduce) { while (!done) advance(0.05); draw(); return; }
  draw();
  new IntersectionObserver(function (en) {
    var v = en[0].isIntersecting;
    if (v && !visible) { visible = true; requestAnimationFrame(loop); }
    visible = v;
  }, { threshold: 0.1 }).observe(cv);
})();

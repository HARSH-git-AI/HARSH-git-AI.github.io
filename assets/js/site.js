// Page behaviour: laminating sheets, build rail, laser cursor, counters,
// toolpath timeline, lazy video, hero layer stack and the layer-shift figure.
(function () {
  'use strict';
  var reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var sheets = Array.prototype.slice.call(document.querySelectorAll('.sheet'));
  document.getElementById('year').textContent = new Date().getFullYear();

  /* ---------- laminate sheets + build rail ---------- */
  var railList = document.getElementById('rail-list');
  var railZ = document.getElementById('rail-z');
  var railLinks = sheets.map(function (s, i) {
    var li = document.createElement('li');
    var a = document.createElement('a');
    a.href = '#' + s.id;
    a.innerHTML = '<span>L' + String(i + 1).padStart(2, '0') + ' · ' + s.dataset.layer + '</span>';
    a.setAttribute('aria-label', 'Layer ' + (i + 1) + ': ' + s.dataset.layer);
    li.appendChild(a); railList.appendChild(li);
    return a;
  });

  function laminateUpTo(idx) {
    for (var i = 0; i <= idx; i++) {
      if (!sheets[i].classList.contains('laminated')) sheets[i].classList.add('laminated');
      railLinks[i].classList.add('built');
    }
  }
  if (reduce || !('IntersectionObserver' in window)) {
    laminateUpTo(sheets.length - 1);
  } else {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) { if (e.isIntersecting) laminateUpTo(sheets.indexOf(e.target)); });
    }, { threshold: 0.08 });
    sheets.forEach(function (s) { io.observe(s); });
  }

  var current = -1;
  function onScroll() {
    var mid = window.innerHeight * 0.4, idx = 0;
    for (var i = 0; i < sheets.length; i++) if (sheets[i].getBoundingClientRect().top < mid) idx = i;
    if (idx !== current) {
      if (current >= 0) railLinks[current].classList.remove('here');
      railLinks[idx].classList.add('here');
      railZ.textContent = 'z ' + ((idx + 1) * 0.2).toFixed(2) + ' mm';
      current = idx;
    }
    burnToolpath();
  }

  /* ---------- toolpath timeline ---------- */
  var path = document.getElementById('toolpath');
  var burn = path.querySelector('.burn');
  var steps = Array.prototype.slice.call(path.querySelectorAll('.step'));
  function burnToolpath() {
    var r = path.getBoundingClientRect();
    var p = (window.innerHeight * 0.62 - r.top) / r.height;
    p = Math.max(0, Math.min(1, p));
    if (reduce) p = 1;
    var h = p * (r.height - 12);
    burn.style.height = h + 'px';
    steps.forEach(function (s) { s.classList.toggle('lit', s.offsetTop + 8 <= h + 6); });
  }
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onScroll);
  onScroll();

  /* ---------- counters ---------- */
  document.querySelectorAll('[data-count]').forEach(function (el) {
    var target = parseFloat(el.dataset.count), dec = +el.dataset.decimals || 0;
    if (reduce) { el.textContent = target.toFixed(dec); return; }
    el.textContent = (0).toFixed(dec);
    var started = false;
    new IntersectionObserver(function (en, ob) {
      if (!en[0].isIntersecting || started) return;
      started = true; ob.disconnect();
      var t0 = performance.now();
      (function tick(t) {
        var k = Math.min(1, (t - t0) / 1600), e = 1 - Math.pow(1 - k, 3);
        el.textContent = (target * e).toFixed(dec);
        if (k < 1) requestAnimationFrame(tick);
      })(t0);
    }, { threshold: 0.6 }).observe(el);
  });

  /* ---------- lazy, in-view video ---------- */
  var vids = document.querySelectorAll('video[data-src]');
  if ('IntersectionObserver' in window) {
    var vio = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        var v = e.target;
        if (e.isIntersecting) {
          if (!v.src) v.src = v.dataset.src;
          if (!reduce) { var pr = v.play(); if (pr && pr.catch) pr.catch(function () {}); }
        } else if (!v.paused) v.pause();
      });
    }, { threshold: 0.35 });
    vids.forEach(function (v) { vio.observe(v); });
  }
  vids.forEach(function (v) {
    v.addEventListener('click', function () { if (!v.src) v.src = v.dataset.src; v.paused ? v.play() : v.pause(); });
  });

  /* ---------- laser cursor (galvo-style lag) ---------- */
  var toggle = document.querySelector('.laser-toggle');
  var fine = window.matchMedia('(pointer: fine)').matches;
  if (!fine || reduce) { toggle.style.display = 'none'; }
  else {
    var dot = document.createElement('div'); dot.id = 'laser-dot'; dot.style.opacity = '0';
    document.body.appendChild(dot);
    var on = localStorage.getItem('hvp-laser') !== 'off';
    var tx = -100, ty = -100, x = -100, y = -100, vx = 0, vy = 0, last = 0, running = false;
    var K = 700, C = 2 * Math.sqrt(K) * 0.62;   // slightly under-damped: a touch of overshoot, like a mirror settling
    function setOn(v) {
      on = v; toggle.setAttribute('aria-pressed', String(v));
      document.body.classList.toggle('laser-on', v);
      dot.style.display = v ? '' : 'none';
      localStorage.setItem('hvp-laser', v ? 'on' : 'off');
    }
    setOn(on);
    toggle.addEventListener('click', function () { setOn(!on); });
    function step(t) {
      var dt = Math.min(0.033, (t - (last || t)) / 1000); last = t;
      vx += ((tx - x) * K - vx * C) * dt; vy += ((ty - y) * K - vy * C) * dt;
      x += vx * dt; y += vy * dt;
      dot.style.left = x + 'px'; dot.style.top = y + 'px';
      if (Math.abs(tx - x) + Math.abs(ty - y) + Math.abs(vx) + Math.abs(vy) > 0.3) requestAnimationFrame(step);
      else { running = false; last = 0; }
    }
    document.addEventListener('pointermove', function (e) {
      if (e.pointerType !== 'mouse') return;
      tx = e.clientX; ty = e.clientY;
      if (x < -50) { x = tx; y = ty; }
      dot.style.opacity = '1';
      var interactive = e.target.closest && e.target.closest('a,button,input,select,label,canvas,video');
      dot.classList.toggle('small', !!interactive);
      if (!running) { running = true; requestAnimationFrame(step); }
    });
    document.addEventListener('pointerleave', function () { dot.style.opacity = '0'; });
    document.addEventListener('pointerdown', function (e) {
      if (!on || e.pointerType !== 'mouse') return;
      if (e.target.closest && e.target.closest('canvas,input,button,a,select')) return;
      var b = document.createElement('div'); b.className = 'burn-mark';
      b.style.left = e.clientX + 'px'; b.style.top = e.clientY + 'px';
      document.body.appendChild(b);
      setTimeout(function () { b.remove(); }, 1900);
    });
  }

  /* ---------- hero: laser cuts each layer and stacks it ---------- */
  (function hero() {
    // Layers come pre-aligned (hero-layers.js): centred on their centroid and un-rotated from the
    // nester's 45° placements, so every layer sits in the same orientation as the one above it.
    var cv = document.getElementById('hero-stack'), shapes = window.HERO_LAYERS;
    if (!cv || !shapes) return;
    var ctx = cv.getContext('2d'), label = document.getElementById('hero-layer');
    var N = shapes.length, S = 3.7, TH = 12, CX = 460, CY = 600;
    function iso(x, y, lvl) {
      return [CX + (x - y) * 0.866 * S, CY + (x + y) * 0.5 * S - lvl * TH];
    }
    var outer = shapes.map(function (sh) {
      var r = sh[0], pts = [], len = [0];
      for (var i = 0; i < r.length; i += 2) pts.push([r[i], r[i + 1]]);
      pts.push(pts[0]);
      for (var j = 1; j < pts.length; j++) len.push(len[j - 1] + Math.hypot(pts[j][0] - pts[j - 1][0], pts[j][1] - pts[j - 1][1]));
      return { pts: pts, len: len, total: len[len.length - 1] };
    });
    function poly(sh, lvl, dy) {
      ctx.beginPath();
      sh.forEach(function (r) {
        for (var i = 0; i < r.length; i += 2) {
          var q = iso(r[i], r[i + 1], lvl); q[1] += dy || 0;
          i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1]);
        }
        ctx.closePath();
      });
    }
    var shades = ['#d9c39d', '#cfb68c', '#e2cfab', '#c8ad80'];
    function drawLayer(i) {
      poly(shapes[i], i, TH); ctx.fillStyle = '#8e6c41'; ctx.fill('evenodd');
      poly(shapes[i], i, 0); ctx.fillStyle = shades[i % 4]; ctx.fill('evenodd');
      ctx.lineWidth = 1.6; ctx.strokeStyle = '#6d5332'; ctx.stroke();
    }
    function sheetOutline(lvl, alpha) {
      var h = 64, c = [[-h, -h], [h, -h], [h, h], [-h, h]].map(function (p) { return iso(p[0], p[1], lvl); });
      ctx.beginPath(); c.forEach(function (q, i) { i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1]); }); ctx.closePath();
      ctx.fillStyle = 'rgba(239,228,204,' + (0.85 * alpha) + ')'; ctx.fill();
      ctx.strokeStyle = 'rgba(133,112,79,' + alpha + ')'; ctx.lineWidth = 1.2; ctx.stroke();
    }
    function pointAt(o, d) {
      var j = 1; while (j < o.len.length - 1 && o.len[j] < d) j++;
      var a = o.pts[j - 1], b = o.pts[j], seg = o.len[j] - o.len[j - 1] || 1, k = (d - o.len[j - 1]) / seg;
      return { x: a[0] + (b[0] - a[0]) * k, y: a[1] + (b[1] - a[1]) * k, j: j };
    }
    var CUT = 1700, LAM = 550, HOLD = 2200;
    function frame(t) {
      ctx.clearRect(0, 0, cv.width, cv.height);
      var per = CUT + LAM, cycle = N * per + HOLD, tt = t % cycle;
      var cur = Math.min(N - 1, Math.floor(tt / per)), local = tt - cur * per;
      if (tt >= N * per) { cur = N; local = 0; }
      for (var i = 0; i < Math.min(cur, N); i++) drawLayer(i);
      label.textContent = 'layer ' + Math.min(cur + 1, N) + ' / ' + N;
      if (cur < N) {
        var o = outer[cur];
        if (local < CUT) {
          sheetOutline(cur, 1);
          var d = (local / CUT) * o.total, p = pointAt(o, d);
          ctx.beginPath();
          var q0 = iso(o.pts[0][0], o.pts[0][1], cur); ctx.moveTo(q0[0], q0[1]);
          for (var j = 1; j < p.j; j++) { var q = iso(o.pts[j][0], o.pts[j][1], cur); ctx.lineTo(q[0], q[1]); }
          var qp = iso(p.x, p.y, cur); ctx.lineTo(qp[0], qp[1]);
          ctx.strokeStyle = '#3b2a1a'; ctx.lineWidth = 2.4; ctx.stroke();
          // beam from the galvo head
          ctx.beginPath(); ctx.moveTo(CX, 112); ctx.lineTo(qp[0], qp[1]);
          ctx.strokeStyle = 'rgba(224,57,31,.28)'; ctx.lineWidth = 2; ctx.stroke();
          ctx.fillStyle = '#2a2118'; ctx.fillRect(CX - 26, 92, 52, 22);
          var g = ctx.createRadialGradient(qp[0], qp[1], 0, qp[0], qp[1], 22);
          g.addColorStop(0, 'rgba(255,245,230,1)'); g.addColorStop(.25, 'rgba(255,106,61,.9)'); g.addColorStop(1, 'rgba(255,82,40,0)');
          ctx.fillStyle = g; ctx.beginPath(); ctx.arc(qp[0], qp[1], 22, 0, 7); ctx.fill();
        } else {
          var k = (local - CUT) / LAM;
          sheetOutline(cur, 1 - k);
          ctx.globalAlpha = k; drawLayer(cur); ctx.globalAlpha = 1;
        }
      }
    }
    if (reduce) { for (var i = 0; i < N; i++) drawLayer(i); label.textContent = N + ' layers'; return; }
    var visible = false, t0 = performance.now(), paused = 0, pauseAt = 0;
    new IntersectionObserver(function (en) {
      var v = en[0].isIntersecting;
      if (v && !visible) { paused += pauseAt ? performance.now() - pauseAt : 0; visible = true; requestAnimationFrame(loop); }
      if (!v && visible) { visible = false; pauseAt = performance.now(); }
    }).observe(cv);
    function loop(now) { if (!visible) return; frame(now - t0 - paused); requestAnimationFrame(loop); }
  })();

  /* ---------- layer shift figure ---------- */
  (function shift() {
    var svg = document.getElementById('shift-svg'); if (!svg) return;
    var NS = 'http://www.w3.org/2000/svg', rects = [], N = 18;
    function el(n, a) { var e = document.createElementNS(NS, n); for (var k in a) e.setAttribute(k, a[k]); svg.appendChild(e); return e; }
    el('line', { x1: 70, y1: 228, x2: 380, y2: 228, stroke: '#4a4239', 'stroke-width': 2 });
    for (var i = 0; i < N; i++) {
      var base = i < 5, w = base ? 230 : 84, y = 214 - i * 11;
      var r = el('rect', { x: 90, y: y, width: w, height: 10, rx: 1, fill: ['#d9c39d', '#c8ad80', '#e2cfab'][i % 3], stroke: '#8e6c41', 'stroke-width': 0.8 });
      r.style.transition = reduce ? 'none' : 'transform .9s cubic-bezier(.2,.75,.2,1) ' + (i * 25) + 'ms';
      rects.push(r);
    }
    el('line', { x1: 90, y1: 16, x2: 90, y2: 236, stroke: '#e0391f', 'stroke-width': 1.2, 'stroke-dasharray': '4 4' });
    var t = el('text', { x: 96, y: 22, fill: '#e0391f', 'font-family': 'IBM Plex Mono, monospace', 'font-size': 11 }); t.textContent = 'intended edge';
    var off = el('text', { x: 252, y: 110, fill: '#9c8d76', 'font-family': 'IBM Plex Mono, monospace', 'font-size': 11 });
    function show(mode) {
      var drift = 0;
      rects.forEach(function (r, i) {
        var dx = 0;
        if (mode === 'before') { drift += 1.6 + ((i * 37) % 7) * 0.35; dx = i ? drift : 0; }
        r.style.transform = 'translateX(' + dx + 'px)';
      });
      off.textContent = mode === 'before' ? 'layers drift' : 'layers line up';
      document.querySelectorAll('[data-shift]').forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.shift === mode)); });
    }
    document.querySelectorAll('[data-shift]').forEach(function (b) { b.addEventListener('click', function () { show(b.dataset.shift); }); });
    show('before');
  })();
})();

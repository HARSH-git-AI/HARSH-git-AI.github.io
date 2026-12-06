// Browser re-creation of the ROS 2 line follower's loop.
// Camera frame (640x480, processed at 160x120) -> grayscale -> inverse binary threshold
// -> image moments centroid -> error = cx - 320 -> Twist(linear.x, angular.z) -> differential drive.
(function () {
  'use strict';
  var world = document.getElementById('lf-world'), camOut = document.getElementById('lf-cam');
  if (!world || !camOut) return;
  var reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var ctx = world.getContext('2d'), octx = camOut.getContext('2d');
  var W = world.width, H = world.height, SC = 200;          // 200 px per metre: 4.5 m x 3 m floor
  var floor = document.createElement('canvas'); floor.width = W; floor.height = H;
  var fctx = floor.getContext('2d');
  var IW = 160, IH = 120, FULL_W = 640, CENTRE = FULL_W / 2;  // processed at 1/4 of 640 x 480
  var cam = document.createElement('canvas'); cam.width = IW; cam.height = IH;
  var cctx = cam.getContext('2d', { willReadFrequently: true });
  var proc = document.createElement('canvas'); proc.width = IW; proc.height = IH;
  var pctx = proc.getContext('2d');

  // robot geometry (metres)
  var L = 0.22, CH_L = 0.26, CH_W = 0.20, NEAR = 0.12, FAR = 0.42, CAM_W = (FAR - NEAR) * 4 / 3;
  var FLOOR = '#f3efe6';

  var $ = function (id) { return document.getElementById(id); };
  var state = { x: 0, y: 0, th: 0 }, start = null, trail = [], running = !reduce, lost = false, offFloor = false;
  var cmd = { v: 0, w: 0 }, meas = { cx: null, err: null }, view = 'bin';
  var thr = 100, vSet = 0.20, kp = 0.005, track = 'oval', drawing = null, lastTrack = null;

  /* ---------- tracks ---------- */
  function renderFloor(pts, closed) {
    fctx.fillStyle = FLOOR; fctx.fillRect(0, 0, W, H);
    fctx.strokeStyle = '#e6e0d3'; fctx.lineWidth = 1;
    for (var gx = 0; gx <= W; gx += SC / 2) { fctx.beginPath(); fctx.moveTo(gx + .5, 0); fctx.lineTo(gx + .5, H); fctx.stroke(); }
    for (var gy = 0; gy <= H; gy += SC / 2) { fctx.beginPath(); fctx.moveTo(0, gy + .5); fctx.lineTo(W, gy + .5); fctx.stroke(); }
    if (!pts || pts.length < 2) return;
    fctx.beginPath(); fctx.moveTo(pts[0][0], pts[0][1]);
    for (var i = 1; i < pts.length; i++) fctx.lineTo(pts[i][0], pts[i][1]);
    if (closed) fctx.closePath();
    fctx.strokeStyle = '#141210'; fctx.lineWidth = 0.045 * SC; fctx.lineCap = 'round'; fctx.lineJoin = 'round'; fctx.stroke();
  }
  function preset(name) {
    var pts = [], n = 360, cx = W / 2, cy = H / 2;
    for (var i = 0; i < n; i++) {
      var t = -Math.PI / 2 + i / n * Math.PI * 2;
      if (name === 'oval') pts.push([cx + 1.75 * SC * Math.cos(t), cy + 1.1 * SC * Math.sin(t)]);
      else { var r = 0.98 * SC * (1 + 0.2 * Math.sin(3 * t)); pts.push([cx + 1.55 * r * Math.cos(t), cy + r * Math.sin(t)]); }
    }
    return pts;
  }
  function setTrack(pts, closed) {
    lastTrack = { pts: pts, closed: closed };
    renderFloor(pts, closed);
    var a = pts[0], b = pts[Math.min(4, pts.length - 1)];
    start = { x: a[0], y: a[1], th: Math.atan2(b[1] - a[1], b[0] - a[0]) };
    reset();
  }
  function reset() {
    state.x = start.x; state.y = start.y; state.th = start.th;
    trail = []; cmd.v = 0; cmd.w = 0; lost = false; offFloor = false;
    sense(); draw();
  }
  function chaikin(p) {
    var o = [p[0]];
    for (var i = 0; i < p.length - 1; i++) {
      var a = p[i], b = p[i + 1];
      o.push([a[0] * .75 + b[0] * .25, a[1] * .75 + b[1] * .25], [a[0] * .25 + b[0] * .75, a[1] * .25 + b[1] * .75]);
    }
    o.push(p[p.length - 1]); return o;
  }

  /* ---------- camera + image processing (the node's callback) ---------- */
  function grabFrame() {
    var c = Math.cos(state.th), s = Math.sin(state.th);
    var fx = c, fy = s, rx = -s, ry = c;                       // forward and right in canvas coords (y down)
    var ox = state.x + (FAR * fx - CAM_W / 2 * rx) * SC, oy = state.y + (FAR * fy - CAM_W / 2 * ry) * SC;
    var dux = rx * CAM_W * SC / IW, duy = ry * CAM_W * SC / IW;          // one image column
    var dvx = -fx * (FAR - NEAR) * SC / IH, dvy = -fy * (FAR - NEAR) * SC / IH; // one image row (top = far)
    var det = dux * dvy - dvx * duy;
    var a = dvy / det, b = -duy / det, cc = -dvx / det, d = dux / det;
    cctx.setTransform(1, 0, 0, 1, 0, 0); cctx.fillStyle = FLOOR; cctx.fillRect(0, 0, IW, IH);
    cctx.setTransform(a, b, cc, d, -(a * ox + cc * oy), -(b * ox + d * oy));
    cctx.drawImage(floor, 0, 0);
    cctx.setTransform(1, 0, 0, 1, 0, 0);
    return cctx.getImageData(0, 0, IW, IH);
  }
  var grayBuf = new Uint8ClampedArray(IW * IH), binBuf = new Uint8ClampedArray(IW * IH);
  function sense() {
    var img = grabFrame().data, m00 = 0, m10 = 0;
    for (var i = 0, p = 0; i < IW * IH; i++, p += 4) {
      var g = 0.299 * img[p] + 0.587 * img[p + 1] + 0.114 * img[p + 2];   // cv2.COLOR_BGR2GRAY weights
      grayBuf[i] = g;
      var v = g > thr ? 0 : 255;                                          // cv2.THRESH_BINARY_INV
      binBuf[i] = v;
      if (v) { m00 += 1; m10 += i % IW; }
    }
    if (m00 > 0) {
      meas.cx = (m10 / m00 + 0.5) * (FULL_W / IW);
      meas.err = meas.cx - CENTRE;
      cmd.v = vSet; cmd.w = -kp * meas.err;     // line right of centre -> turn right (negative z)
      lost = false;
    } else {
      meas.cx = null; meas.err = null; cmd.v = 0; cmd.w = 0; lost = true;
    }
  }

  /* ---------- differential drive ---------- */
  function integrate(dt) {
    state.x += cmd.v * Math.cos(state.th) * SC * dt;
    state.y += cmd.v * Math.sin(state.th) * SC * dt;
    state.th -= cmd.w * dt;                    // ROS z-up CCW positive; canvas y is down
    if (state.x < -10 || state.y < -10 || state.x > W + 10 || state.y > H + 10) { offFloor = true; running = false; syncRun(); }
    if (!trail.length || Math.hypot(state.x - trail[trail.length - 1][0], state.y - trail[trail.length - 1][1]) > 3) {
      trail.push([state.x, state.y]); if (trail.length > 700) trail.shift();
    }
  }

  /* ---------- drawing ---------- */
  function drawRobot() {
    ctx.save(); ctx.translate(state.x, state.y); ctx.rotate(state.th); ctx.scale(SC, SC);
    // camera footprint
    ctx.beginPath(); ctx.rect(NEAR, -CAM_W / 2, FAR - NEAR, CAM_W);
    ctx.fillStyle = 'rgba(224,57,31,.10)'; ctx.fill();
    ctx.setLineDash([0.02, 0.015]); ctx.lineWidth = 0.006; ctx.strokeStyle = '#e0391f'; ctx.stroke(); ctx.setLineDash([]);
    ctx.beginPath(); ctx.moveTo(CH_L / 2, 0); ctx.lineTo(NEAR, -CAM_W / 2); ctx.moveTo(CH_L / 2, 0); ctx.lineTo(NEAR, CAM_W / 2);
    ctx.strokeStyle = 'rgba(224,57,31,.35)'; ctx.lineWidth = 0.004; ctx.stroke();
    // wheels
    ctx.fillStyle = '#2a2118';
    ctx.fillRect(-0.06 - 0.045, -L / 2 - 0.018, 0.09, 0.036);
    ctx.fillRect(-0.06 - 0.045, L / 2 - 0.018, 0.09, 0.036);
    // chassis
    ctx.fillStyle = '#c4a273'; ctx.strokeStyle = '#2a2118'; ctx.lineWidth = 0.008;
    ctx.beginPath(); ctx.rect(-CH_L / 2, -CH_W / 2, CH_L, CH_W); ctx.fill(); ctx.stroke();
    // caster + camera
    ctx.beginPath(); ctx.arc(0.08, 0, 0.02, 0, 7); ctx.fillStyle = '#8e6c41'; ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#2a2118'; ctx.fillRect(CH_L / 2 - 0.02, -0.03, 0.03, 0.06);
    ctx.restore();
  }
  function draw() {
    ctx.drawImage(floor, 0, 0);
    if (drawing && drawing.length > 1) {
      ctx.beginPath(); ctx.moveTo(drawing[0][0], drawing[0][1]);
      drawing.forEach(function (p) { ctx.lineTo(p[0], p[1]); });
      ctx.strokeStyle = '#141210'; ctx.lineWidth = 0.045 * SC; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.stroke();
    }
    if (trail.length > 1) {
      ctx.beginPath(); ctx.moveTo(trail[0][0], trail[0][1]);
      for (var i = 1; i < trail.length; i++) ctx.lineTo(trail[i][0], trail[i][1]);
      ctx.strokeStyle = 'rgba(224,57,31,.55)'; ctx.lineWidth = 2; ctx.stroke();
    }
    if (!drawing) drawRobot();
    ctx.font = '600 15px IBM Plex Mono, monospace'; ctx.textAlign = 'left';
    var msg = drawing ? 'drawing the track…' : offFloor ? 'robot left the floor · press Reset'
      : lost ? 'no line in view · publishing zero Twist' : running ? 'running · closed loop' : 'paused';
    ctx.fillStyle = 'rgba(27,25,22,.85)'; ctx.fillRect(10, 10, ctx.measureText(msg).width + 20, 28);
    ctx.fillStyle = lost || offFloor ? '#ff6a3d' : '#efe4cc'; ctx.fillText(msg, 20, 29);
    ctx.fillStyle = '#9c8d76'; ctx.font = '12px IBM Plex Mono, monospace'; ctx.fillText('grid 0.5 m', W - 92, H - 12);
    drawCam();
    readouts();
  }
  function drawCam() {
    var Wd = camOut.width, Hd = camOut.height;
    octx.imageSmoothingEnabled = view === 'raw';
    if (view === 'raw') octx.drawImage(cam, 0, 0, Wd, Hd);
    else {
      var id = pctx.createImageData(IW, IH), src = view === 'gray' ? grayBuf : binBuf;
      for (var i = 0, p = 0; i < IW * IH; i++, p += 4) { id.data[p] = id.data[p + 1] = id.data[p + 2] = src[i]; id.data[p + 3] = 255; }
      pctx.putImageData(id, 0, 0); octx.drawImage(proc, 0, 0, Wd, Hd);
    }
    var k = Wd / FULL_W;
    octx.setLineDash([5, 4]); octx.strokeStyle = '#4fb3ff'; octx.lineWidth = 1.5;
    octx.beginPath(); octx.moveTo(CENTRE * k, 0); octx.lineTo(CENTRE * k, Hd); octx.stroke(); octx.setLineDash([]);
    octx.font = '11px IBM Plex Mono, monospace'; octx.fillStyle = '#4fb3ff'; octx.fillText('centre 320', CENTRE * k + 4, 14);
    if (meas.cx != null) {
      var X = meas.cx * k;
      octx.strokeStyle = '#ff6a3d'; octx.lineWidth = 2;
      octx.beginPath(); octx.moveTo(X, 0); octx.lineTo(X, Hd); octx.stroke();
      octx.beginPath(); octx.arc(X, Hd / 2, 6, 0, 7); octx.fillStyle = '#ff6a3d'; octx.fill();
      octx.beginPath(); octx.moveTo(CENTRE * k, Hd - 16); octx.lineTo(X, Hd - 16); octx.stroke();
      octx.fillStyle = '#ff6a3d'; octx.fillText('cx ' + meas.cx.toFixed(0), Math.min(X + 6, Wd - 52), Hd / 2 - 10);
    }
  }
  function readouts() {
    $('lf-cx').textContent = meas.cx == null ? 'none' : meas.cx.toFixed(0) + ' px';
    $('lf-err').textContent = meas.err == null ? '--' : (meas.err > 0 ? '+' : '') + meas.err.toFixed(0);
    $('lf-v').textContent = cmd.v.toFixed(2) + ' m/s';
    $('lf-w').textContent = cmd.w.toFixed(2) + ' rad/s';
    var vR = cmd.v + cmd.w * L / 2, vL = cmd.v - cmd.w * L / 2;
    $('lf-wheels').textContent = vL.toFixed(2) + ' / ' + vR.toFixed(2);
    if (start) {
      var dx = (state.x - start.x) / SC, dy = -(state.y - start.y) / SC, y0 = -start.th;
      var ox = dx * Math.cos(-y0) - dy * Math.sin(-y0), oy = dx * Math.sin(-y0) + dy * Math.cos(-y0);
      var yaw = -(state.th - start.th); yaw = Math.atan2(Math.sin(yaw), Math.cos(yaw));
      $('lf-odom').textContent = ox.toFixed(2) + ', ' + oy.toFixed(2) + ', ' + yaw.toFixed(2);
    }
  }

  /* ---------- loop ---------- */
  var visible = false, last = 0, acc = 0, tickN = 0, STEP = 1 / 60;
  function loop(t) {
    if (!visible) { last = 0; return; }
    var dt = last ? Math.min(0.1, (t - last) / 1000) : 0; last = t;
    if (running && !drawing) {
      acc += dt;
      while (acc >= STEP) {
        if (tickN++ % 2 === 0) sense();          // camera + node at 30 Hz
        integrate(STEP); acc -= STEP;
        if (!running) break;
      }
    }
    draw();
    requestAnimationFrame(loop);
  }
  new IntersectionObserver(function (en) {
    var v = en[0].isIntersecting;
    if (v && !visible) { visible = true; requestAnimationFrame(loop); }
    visible = v;
  }, { threshold: 0.05 }).observe(world);

  /* ---------- controls ---------- */
  var runBtn = $('lf-run'), hint = $('lf-hint');
  function syncRun() { runBtn.textContent = running ? '❚❚ Pause' : '▶ Run'; }
  runBtn.addEventListener('click', function () { if (offFloor) reset(); running = !running; syncRun(); });
  $('lf-reset').addEventListener('click', function () { reset(); running = true; syncRun(); });
  function selectTrack(name) {
    track = name;
    document.querySelectorAll('[data-track]').forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.track === name)); });
    world.classList.toggle('draw', name === 'draw');
    hint.style.visibility = name === 'draw' ? 'visible' : 'hidden';
    if (name !== 'draw') { setTrack(preset(name), true); running = true; syncRun(); }
    else { running = false; syncRun(); renderFloor(null); trail = []; drawing = null; meas.cx = meas.err = null; cmd.v = cmd.w = 0; start = null; draw(); }
  }
  document.querySelectorAll('[data-track]').forEach(function (b) { b.addEventListener('click', function () { selectTrack(b.dataset.track); }); });
  document.querySelectorAll('[data-view]').forEach(function (b) {
    b.addEventListener('click', function () {
      view = b.dataset.view;
      document.querySelectorAll('[data-view]').forEach(function (x) { x.setAttribute('aria-pressed', String(x === b)); });
      drawCam();
    });
  });
  function bindRange(id, fn) { var el = $(id); el.addEventListener('input', function () { fn(+el.value); }); fn(+el.value); }
  bindRange('lf-thr', function (v) { thr = v; $('lf-thr-v').textContent = v; });
  bindRange('lf-speed', function (v) { vSet = v / 100; $('lf-speed-v').textContent = vSet.toFixed(2); });
  bindRange('lf-gain', function (v) { kp = v / 1000; $('lf-gain-v').textContent = kp.toFixed(3); });

  function toCanvas(e) {
    var r = world.getBoundingClientRect();
    return [(e.clientX - r.left) * W / r.width, (e.clientY - r.top) * H / r.height];
  }
  world.addEventListener('pointerdown', function (e) {
    if (track !== 'draw') return;
    world.setPointerCapture(e.pointerId);
    renderFloor(null); trail = []; drawing = [toCanvas(e)]; running = false; syncRun(); draw();
  });
  world.addEventListener('pointermove', function (e) {
    if (!drawing) return;
    var p = toCanvas(e), q = drawing[drawing.length - 1];
    if (Math.hypot(p[0] - q[0], p[1] - q[1]) > 7) { drawing.push(p); draw(); }
  });
  function endDraw() {
    if (!drawing) return;
    var pts = drawing, len = 0; drawing = null;
    for (var i = 1; i < pts.length; i++) len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    if (len < 160) { draw(); return; }
    var closed = Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]) < 40;
    setTrack(chaikin(chaikin(pts)), closed); running = true; syncRun();
  }
  world.addEventListener('pointerup', endDraw);
  world.addEventListener('pointercancel', endDraw);

  hint.style.visibility = 'hidden';
  setTrack(preset('oval'), true);
  syncRun();
})();

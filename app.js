/*
 * Math Arte 종이회로 설계도 — 앱
 * 네이비 카드 한 장 위에서 부품 수 선택 · 옮기기 · 구리전선 그리기 · 불 점검.
 */
(function () {
  'use strict';
  var C = window.PaperCircuit;
  var LW = C.LW, LH = C.LH, TAU = Math.PI * 2;
  var FONT = "Pretendard, 'Apple SD Gothic Neo', 'Noto Sans KR', 'Malgun Gothic', sans-serif";
  var NAVY = '#1b2a44';
  function $(id) { return document.getElementById(id); }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function hypot(a, b) { return Math.sqrt(a * a + b * b); }
  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  // 부품 기본 자리 (보드 1000×1280 기준 비율)
  var SLOTS = {
    led: {
      1: [[0.50, 0.17]],
      2: [[0.30, 0.17], [0.70, 0.17]],
      3: [[0.20, 0.165], [0.50, 0.165], [0.80, 0.165]],
      4: [[0.285, 0.135], [0.715, 0.135], [0.285, 0.355], [0.715, 0.355]]
    },
    sw: {
      0: [],
      1: [[0.50, 0.54]],
      2: [[0.30, 0.54], [0.70, 0.54]],
      3: [[0.20, 0.54], [0.50, 0.54], [0.80, 0.54]]
    },
    bat: {
      1: [[0.50, 0.845]],
      2: [[0.30, 0.845], [0.70, 0.845]]
    }
  };

  var state = {
    ledCount: 1, swCount: 1, batCount: 1,
    comps: {}, wires: [],
    simSwitch: {}, simActive: false, sim: null,
    selected: null, wireMode: false, liveWire: null
  };

  var cv = $('cv');
  var board = $('board');
  var ctx = cv.getContext('2d');
  var view = { k: 1, w: 0, h: 0 };
  var drag = null;
  var animId = 0;
  var rafLayout = 0;
  var layoutPending = false;

  /* ------------------------------ 상태 · UI ------------------------------ */
  function countOf(kind) { return kind === 'led' ? state.ledCount : kind === 'sw' ? state.swCount : state.batCount; }
  function prefixOf(kind) { return kind === 'led' ? 'led' : kind === 'sw' ? 'sw' : 'bat'; }
  function isClosed(id) { return state.simSwitch[id] !== false; }

  function layoutType(kind) {
    var n = countOf(kind);
    var prefix = prefixOf(kind);
    var slots = SLOTS[kind][n];
    for (var i = 0; i < C.MAX[kind]; i++) {
      var id = prefix + (i + 1);
      if (i < n) state.comps[id] = { x: slots[i][0], y: slots[i][1], rot: 0, rev: false };
      else delete state.comps[id];
    }
    if (kind === 'sw') {
      for (var j = 1; j <= C.MAX.sw; j++) {
        if (j <= n) { if (state.simSwitch['sw' + j] == null) state.simSwitch['sw' + j] = true; }
        else delete state.simSwitch['sw' + j];
      }
    }
  }

  function compLabel(id) {
    if (id.indexOf('led') === 0) return 'LED ' + id.slice(3);
    if (id.indexOf('sw') === 0) return '스위치 ' + id.slice(2);
    return state.batCount > 1 ? '전지 ' + id.slice(3) : '전지';
  }

  function syncCounts() {
    $('numLed').textContent = state.ledCount;
    $('numSw').textContent = state.swCount;
    $('numBat').textContent = state.batCount;
    document.querySelectorAll('.st-btn').forEach(function (b) {
      var kind = b.dataset.kind, d = parseInt(b.dataset.d, 10), cur = countOf(kind);
      b.disabled = (d < 0 && cur <= C.MIN[kind]) || (d > 0 && cur >= C.MAX[kind]);
    });
  }

  function syncTools() {
    $('wireToggle').setAttribute('aria-pressed', state.wireMode ? 'true' : 'false');
    $('undoBtn').disabled = !state.wires.length;
    $('clearWiresBtn').disabled = !state.wires.length;
    $('checkBtn').setAttribute('aria-pressed', state.simActive ? 'true' : 'false');
    $('checkBtnTx').textContent = state.simActive ? '불 점검 끄기' : '불 점검';
  }

  function syncCompbar() {
    var sel = state.selected;
    var acts = $('cbActs'), hint = $('cbHint');
    if (sel && state.comps[sel]) {
      hint.hidden = true; acts.hidden = false;
      $('cbName').textContent = compLabel(sel);
      var isSw = sel.indexOf('sw') === 0;
      $('cbFlip').hidden = isSw;
      $('cbRot').hidden = false;
      $('cbSw').hidden = !isSw;
      if (isSw) {
        var closed = isClosed(sel);
        $('cbSwTx').textContent = closed ? '스위치 끄기' : '스위치 켜기';
        $('cbSw').classList.toggle('on', closed);
      }
    } else {
      hint.hidden = false; acts.hidden = true;
      hint.textContent = state.wireMode
        ? '단자(구리 점)에서 전선을 그어 이어 보세요'
        : '부품을 끌어 옮겨 보세요 · 탭하면 극성·회전 버튼';
    }
    board.classList.toggle('wire', state.wireMode);
  }

  function syncUI() { syncCounts(); syncTools(); syncCompbar(); }

  /* ------------------------------ 점검 · 배너 ------------------------------ */
  function renderBanner() {
    var sim = state.sim;
    var b = $('banner');
    if (!state.simActive || !sim) { if (!b.hidden) { b.hidden = true; layoutSoon(); } return; }
    var wasHidden = b.hidden;
    b.hidden = false;
    b.className = 'banner ' + sim.kind;
    $('bannerHead').textContent = sim.headline;
    $('bannerLines').innerHTML = (sim.lines || []).map(function (l) { return '<div class="bline">' + esc(l) + '</div>'; }).join('');
    $('bannerUse').setAttribute('href', sim.kind === 'ok' ? '#i-check' : '#i-warn');
    if (wasHidden) layoutSoon();
  }

  function startAnim() {
    if (animId) return;
    animId = requestAnimationFrame(animLoop);
  }
  function stopAnim() {
    if (animId) { cancelAnimationFrame(animId); animId = 0; }
  }
  function animLoop(now) {
    animId = requestAnimationFrame(animLoop);
    draw(now);
  }

  function afterEdit(sync) {
    if (state.simActive) {
      state.sim = C.validate(state);
      renderBanner();
    }
    if (sync) syncUI();
    draw();
  }

  function toggleCheck() {
    state.simActive = !state.simActive;
    if (state.simActive) {
      state.sim = C.validate(state);
      renderBanner();
      startAnim();
    } else {
      state.sim = null;
      renderBanner();
      stopAnim();
    }
    syncUI();
    draw();
    layoutSoon();
  }

  function toggleSwitch(id) {
    state.simSwitch[id] = !isClosed(id);
    afterEdit(true);
  }

  /* ------------------------------ 부품 수 · 예시 · 초기화 ------------------------------ */
  function changeCount(kind, d) {
    var cur = countOf(kind);
    var nxt = clamp(cur + d, C.MIN[kind], C.MAX[kind]);
    if (nxt === cur) return;
    if (kind === 'led') state.ledCount = nxt;
    else if (kind === 'sw') state.swCount = nxt;
    else state.batCount = nxt;
    layoutType(kind);
    state.liveWire = null;
    if (state.selected && !state.comps[state.selected]) state.selected = null;
    syncUI();
    afterEdit(true);
  }

  function applyTemplate(id) {
    var t = null;
    C.TEMPLATES.forEach(function (x) { if (x.id === id) t = x; });
    if (!t) return;
    state.ledCount = t.ledCount; state.swCount = t.swCount; state.batCount = t.batCount;
    state.comps = {};
    Object.keys(t.comps).forEach(function (k) {
      var c = t.comps[k];
      state.comps[k] = { x: c.x, y: c.y, rot: c.rot || 0, rev: !!c.rev };
    });
    state.wires = t.wires.map(function (pts) {
      return { pts: pts.map(function (p) { return { x: p.x, y: p.y }; }) };
    });
    state.simSwitch = {};
    for (var i = 1; i <= t.swCount; i++) state.simSwitch['sw' + i] = true;
    state.selected = null;
    state.liveWire = null;
    syncUI();
    afterEdit(true);
  }

  function resetAll() {
    stopAnim();
    state.ledCount = 1; state.swCount = 1; state.batCount = 1;
    state.comps = {}; state.wires = []; state.simSwitch = {};
    state.simActive = false; state.sim = null;
    state.selected = null; state.liveWire = null; state.wireMode = false;
    layoutType('led'); layoutType('sw'); layoutType('bat');
    $('banner').hidden = true;
    syncUI();
    draw();
    layoutSoon();
  }

  /* ------------------------------ 캔버스 크기 ------------------------------ */
  function layoutSoon() {
    if (rafLayout) return;
    rafLayout = requestAnimationFrame(function () { rafLayout = 0; layout(); });
  }

  function layout() {
    if (drag || state.liveWire) { layoutPending = true; return; }
    layoutPending = false;
    var sh = $('boardShell').getBoundingClientRect();
    var maxW = Math.max(100, sh.width);
    var maxH = Math.max(140, sh.height);
    var w = Math.floor(Math.min(maxW, maxH * LW / LH));
    var h = Math.floor(w * LH / LW);
    if (w !== view.w || h !== view.h) {
      view.w = w; view.h = h;
      board.style.width = w + 'px';
      board.style.height = h + 'px';
    }
    var dpr = Math.min(window.devicePixelRatio || 1, 3);
    var cw = Math.round(w * dpr), ch = Math.round(h * dpr);
    if (cv.width !== cw || cv.height !== ch) { cv.width = cw; cv.height = ch; }
    view.k = cw / LW;
    draw();
  }

  /* ------------------------------ 그리기 도우미 ------------------------------ */
  function roundRect(c, x, y, w, h, r) {
    c.beginPath();
    c.moveTo(x + r, y);
    c.arcTo(x + w, y, x + w, y + h, r);
    c.arcTo(x + w, y + h, x, y + h, r);
    c.arcTo(x, y + h, x, y, r);
    c.arcTo(x, y, x + w, y, r);
    c.closePath();
  }
  function tracePoly(c, pts) {
    c.beginPath();
    c.moveTo(pts[0].x, pts[0].y);
    for (var i = 1; i < pts.length; i++) c.lineTo(pts[i].x, pts[i].y);
  }
  function polyLen(pts) {
    var total = 0, segs = [], i;
    for (i = 0; i < pts.length - 1; i++) {
      var a = pts[i], b = pts[i + 1];
      var len = hypot(b.x - a.x, b.y - a.y);
      segs.push({ a: a, b: b, len: len, start: total });
      total += len;
    }
    return { segs: segs, total: total };
  }
  function pointAtLen(info, d) {
    if (!info.segs.length) return null;
    if (info.total <= 0) return info.segs[0].a;
    d = ((d % info.total) + info.total) % info.total;
    for (var i = 0; i < info.segs.length; i++) {
      var s = info.segs[i];
      if (d <= s.start + s.len || i === info.segs.length - 1) {
        var t = s.len ? (d - s.start) / s.len : 0;
        t = Math.max(0, Math.min(1, t));
        return { x: s.a.x + (s.b.x - s.a.x) * t, y: s.a.y + (s.b.y - s.a.y) * t };
      }
    }
    return info.segs[0].a;
  }

  /* ------------------------------ 그리기 ------------------------------ */
  function draw(time) {
    var t = (time == null) ? (state.simActive ? performance.now() : 0) : time;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, cv.width, cv.height);
    ctx.setTransform(view.k, 0, 0, view.k, 0, 0);
    render(t);
  }

  function render(t) {
    var sim = state.simActive ? state.sim : null;
    var ids = C.compIds(state);
    var T = C.terminals(state);
    var i;

    // 보드: 네이비 + 아주 옅은 점 격자
    ctx.fillStyle = NAVY;
    ctx.fillRect(0, 0, LW, LH);
    var bg = ctx.createRadialGradient(LW * 0.5, LH * 0.28, 60, LW * 0.5, LH * 0.55, LH * 0.8);
    bg.addColorStop(0, 'rgba(74,110,170,0.16)');
    bg.addColorStop(1, 'rgba(10,18,36,0.24)');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, LW, LH);
    ctx.fillStyle = 'rgba(170,200,245,0.115)';
    for (var gy = 25; gy < LH; gy += 50) {
      for (var gx = 25; gx < LW; gx += 50) {
        ctx.beginPath(); ctx.arc(gx, gy, 2.3, 0, TAU); ctx.fill();
      }
    }

    // 전선
    var energ = {}, shortW = {};
    if (sim) {
      (sim.energizedWires || []).forEach(function (k) { energ[k] = true; });
      (sim.shortWires || []).forEach(function (k) { shortW[k] = true; });
    }
    for (i = 0; i < state.wires.length; i++) drawWire(state.wires[i].pts, !!energ[i], !!shortW[i], t);
    if (state.liveWire) drawLive(state.liveWire);

    // 부품
    ids.bats.forEach(function (id) { drawBattery(id); });
    ids.sws.forEach(function (id) { drawSwitch(id); });
    ids.leds.forEach(function (id) { drawLed(id, sim, t); });

    // 선택 표시
    if (state.selected && state.comps[state.selected]) {
      var sc = state.comps[state.selected];
      var sr = state.selected.indexOf('led') === 0 ? C.LED_R + 24 : (state.selected.indexOf('sw') === 0 ? C.SW_TX + 20 : C.BAT_TX + 22);
      ctx.save();
      ctx.setLineDash([16, 12]);
      ctx.lineWidth = 5;
      ctx.strokeStyle = 'rgba(140,185,255,0.9)';
      ctx.beginPath(); ctx.arc(sc.x * LW, sc.y * LH, sr, 0, TAU); ctx.stroke();
      ctx.restore();
    }

    // 단자 패드 + 극성 표시
    Object.keys(T).forEach(function (k) {
      var tp = T[k];
      ctx.beginPath(); ctx.arc(tp.x, tp.y, 12, 0, TAU);
      ctx.fillStyle = '#c87533'; ctx.fill();
      ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(255,228,192,0.6)'; ctx.stroke();
      ctx.beginPath(); ctx.arc(tp.x, tp.y, 4.5, 0, TAU);
      ctx.fillStyle = 'rgba(40,22,8,0.55)'; ctx.fill();
    });
    drawSigns(T);

    // 흐르는 전류 점
    if (sim && !sim.short) drawFlow(sim, t);
  }

  function drawWire(pts, energized, shorted, t) {
    if (!pts || pts.length < 2) return;
    ctx.save();
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    if (shorted) {
      tracePoly(ctx, pts);
      ctx.strokeStyle = 'rgba(255,90,80,0.28)'; ctx.lineWidth = 58; ctx.stroke();
      tracePoly(ctx, pts);
      ctx.strokeStyle = '#df4a44'; ctx.lineWidth = 24; ctx.stroke();
      tracePoly(ctx, pts);
      ctx.setLineDash([34, 26]);
      ctx.lineDashOffset = -((t || 0) / 9) % 60;
      ctx.strokeStyle = '#ffd3cb'; ctx.lineWidth = 7; ctx.stroke();
      ctx.restore();
      return;
    }
    // 그림자
    ctx.save();
    ctx.translate(0, 4);
    tracePoly(ctx, pts);
    ctx.strokeStyle = 'rgba(8,12,24,0.4)'; ctx.lineWidth = 24; ctx.stroke();
    ctx.restore();
    if (energized) {
      tracePoly(ctx, pts);
      ctx.strokeStyle = 'rgba(255,170,60,0.27)'; ctx.lineWidth = 60; ctx.stroke();
    }
    tracePoly(ctx, pts);
    ctx.strokeStyle = energized ? '#f28c2e' : '#c87533';
    ctx.lineWidth = 24; ctx.stroke();
    tracePoly(ctx, pts);
    ctx.strokeStyle = energized ? '#ffe1a8' : '#e2a068';
    ctx.lineWidth = 7; ctx.stroke();
    ctx.restore();
  }

  function drawLive(lw) {
    var pts = lw.pts.slice();
    var last = pts[pts.length - 1];
    if (lw.end && hypot(lw.end.x - last.x, lw.end.y - last.y) > 2) pts.push(lw.end);
    if (pts.length >= 2) {
      ctx.save();
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      tracePoly(ctx, pts);
      ctx.strokeStyle = 'rgba(242,150,70,0.9)'; ctx.lineWidth = 20; ctx.stroke();
      tracePoly(ctx, pts);
      ctx.strokeStyle = 'rgba(255,228,180,0.85)'; ctx.lineWidth = 6; ctx.stroke();
      ctx.restore();
    }
    if (lw.end && lw.end.tid) {
      ctx.save();
      ctx.beginPath(); ctx.arc(lw.end.x, lw.end.y, 27, 0, TAU);
      ctx.strokeStyle = '#ffe1a0'; ctx.lineWidth = 5; ctx.stroke();
      ctx.restore();
    }
  }

  function drawSigns(T) {
    ctx.save();
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    Object.keys(T).forEach(function (k) {
      var t = T[k];
      if (!t.sign) return;
      var c = state.comps[t.comp];
      var cx = c.x * LW, cy = c.y * LH;
      var dx = t.x - cx, dy = t.y - cy;
      var dl = hypot(dx, dy) || 1;
      var px = t.x + (dx / dl) * 31, py = t.y + (dy / dl) * 31;
      var plus = t.sign === '+';
      function bars() {
        ctx.beginPath(); ctx.moveTo(px - 16, py); ctx.lineTo(px + 16, py);
        if (plus) { ctx.moveTo(px, py - 16); ctx.lineTo(px, py + 16); }
      }
      ctx.lineWidth = 22; ctx.strokeStyle = NAVY; bars(); ctx.stroke();
      ctx.lineWidth = 10; ctx.strokeStyle = plus ? '#ff9d7c' : '#8fb6ff'; bars(); ctx.stroke();
    });
    ctx.restore();
  }

  function drawBattery(id) {
    var c = state.comps[id];
    var a = C.angleOf(c, true);
    var cx = c.x * LW, cy = c.y * LH;
    ctx.save();
    ctx.translate(cx, cy); ctx.rotate(a);
    // 다리
    ctx.strokeStyle = 'rgba(205,220,242,0.78)'; ctx.lineWidth = 7; ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-C.BAT_TX, 0); ctx.lineTo(-C.BAT_HW, 0);
    ctx.moveTo(C.BAT_HW, 0); ctx.lineTo(C.BAT_TX, 0);
    ctx.stroke();
    // 동전전지 몸통
    var g = ctx.createLinearGradient(0, -36, 0, 36);
    g.addColorStop(0, '#f0f4fa'); g.addColorStop(0.45, '#c4cddb'); g.addColorStop(1, '#7f8fa8');
    roundRect(ctx, -C.BAT_HW, -36, C.BAT_HW * 2, 72, 17);
    ctx.fillStyle = g; ctx.fill();
    ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(16,26,46,0.55)'; ctx.stroke();
    // 안쪽 홈
    ctx.beginPath(); ctx.arc(0, 0, 23, 0, TAU);
    ctx.fillStyle = 'rgba(32,48,78,0.16)'; ctx.fill();
    ctx.restore();
    ctx.save();
    ctx.font = '800 21px ' + FONT; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(30,44,72,0.78)';
    ctx.fillText('3V', cx, cy + 1);
    ctx.restore();
    ctx.save();
    ctx.font = '600 44px ' + FONT; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#cfd9ec';
    ctx.fillText(compLabel(id), cx, cy + 92);
    ctx.restore();
  }

  function drawSwitch(id) {
    var c = state.comps[id];
    var a = C.angleOf(c, false);
    var cx = c.x * LW, cy = c.y * LH;
    var closed = isClosed(id);
    var n = id.slice(2);
    var horiz = Math.abs(Math.sin(a)) < 0.5;
    ctx.save();
    ctx.translate(cx, cy); ctx.rotate(a);
    ctx.lineCap = 'round';
    // 다리
    ctx.strokeStyle = 'rgba(205,220,242,0.8)'; ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(-C.SW_TX, 0); ctx.lineTo(-C.SW_POST, 0);
    ctx.moveTo(C.SW_POST, 0); ctx.lineTo(C.SW_TX, 0);
    ctx.stroke();
    // 접점
    ctx.fillStyle = '#c87533';
    ctx.beginPath(); ctx.arc(-C.SW_POST, 0, 13, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.arc(C.SW_POST, 0, 13, 0, TAU); ctx.fill();
    ctx.strokeStyle = 'rgba(255,228,192,0.55)'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(-C.SW_POST, 0, 13, 0, TAU); ctx.stroke();
    ctx.beginPath(); ctx.arc(C.SW_POST, 0, 13, 0, TAU); ctx.stroke();
    // 레버
    var ex = closed ? C.SW_POST : C.SW_POST - 14;
    var ey = closed ? 0 : -62;
    ctx.lineWidth = 14;
    ctx.strokeStyle = closed ? '#ffb054' : '#93a0b8';
    ctx.beginPath(); ctx.moveTo(-C.SW_POST, 0); ctx.lineTo(ex, ey); ctx.stroke();
    ctx.beginPath(); ctx.arc(ex, ey, 9, 0, TAU);
    ctx.fillStyle = closed ? '#ffd08a' : '#c3ccdc'; ctx.fill();
    ctx.restore();

    var label = '스위치 ' + n + (state.simActive && horiz ? (closed ? ' · ON' : ' · OFF') : '');
    ctx.save();
    ctx.font = (horiz ? '600 44px ' : '600 40px ') + FONT;
    ctx.fillStyle = state.simActive ? (closed ? '#d6f2e0' : '#ffcf8a') : '#cfd9ec';
    if (horiz) {
      ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
      ctx.fillText(label, cx, cy + 84);
    } else {
      ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      ctx.fillText(label, cx + C.SW_TX + 14, cy + 14);
    }
    ctx.restore();
  }

  function drawLed(id, sim, t) {
    var c = state.comps[id];
    var a = C.angleOf(c, true);
    var cx = c.x * LW, cy = c.y * LH;
    var n = id.slice(3);
    var lit = !!(sim && sim.lit && sim.lit[id]);
    var issue = !!(sim && sim.issues && sim.issues[id]);
    var horiz = Math.abs(Math.sin(a)) < 0.5;

    if (lit) {
      var pulse = 1 + 0.035 * Math.sin((t || 0) / 380);
      var R = 300 * pulse;
      var g0 = ctx.createRadialGradient(cx, cy, 10, cx, cy, R);
      g0.addColorStop(0, 'rgba(255,244,190,0.95)');
      g0.addColorStop(0.22, 'rgba(255,214,96,0.55)');
      g0.addColorStop(0.55, 'rgba(255,186,54,0.17)');
      g0.addColorStop(1, 'rgba(255,180,40,0)');
      ctx.fillStyle = g0;
      ctx.beginPath(); ctx.arc(cx, cy, R, 0, TAU); ctx.fill();
    }

    ctx.save();
    ctx.translate(cx, cy); ctx.rotate(a);
    ctx.beginPath(); ctx.arc(0, 0, C.LED_R, 0, TAU);
    if (lit) {
      var bg = ctx.createRadialGradient(0, 0, 8, 0, 0, C.LED_R);
      bg.addColorStop(0, '#fff7c9'); bg.addColorStop(0.55, '#ffdd68'); bg.addColorStop(1, '#ffc53c');
      ctx.fillStyle = bg;
    } else {
      ctx.fillStyle = 'rgba(190,215,255,0.075)';
    }
    ctx.fill();
    ctx.lineWidth = 8;
    ctx.strokeStyle = lit ? '#fff3b8' : (issue ? '#ff7b72' : 'rgba(214,227,250,0.86)');
    ctx.stroke();
    // 다이오드 기호: + 는 오른쪽(+x), 전류는 +x → −x
    var dc = lit ? '#5a3b05' : 'rgba(224,236,252,0.95)';
    ctx.fillStyle = dc;
    ctx.beginPath(); ctx.moveTo(34, -34); ctx.lineTo(34, 34); ctx.lineTo(-24, 0); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = dc; ctx.lineWidth = 10; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-37, -36); ctx.lineTo(-37, 36); ctx.stroke();
    if (lit) {
      ctx.strokeStyle = '#fff6c0'; ctx.lineWidth = 9;
      for (var k = -1; k <= 1; k++) {
        var ang = -Math.PI / 4 + k * 0.5;
        ctx.beginPath();
        ctx.moveTo(Math.cos(ang) * 94, Math.sin(ang) * 94);
        ctx.lineTo(Math.cos(ang) * 122, Math.sin(ang) * 122);
        ctx.stroke();
      }
    }
    ctx.restore();

    if (issue) {
      ctx.save();
      ctx.setLineDash([12, 9]); ctx.lineWidth = 5; ctx.strokeStyle = '#ff8f85';
      ctx.beginPath(); ctx.arc(cx, cy, C.LED_R + 17, 0, TAU); ctx.stroke();
      ctx.restore();
    }

    ctx.save();
    ctx.font = '600 44px ' + FONT;
    ctx.fillStyle = lit ? '#ffeab0' : '#cfd9ec';
    if (horiz) {
      ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
      ctx.fillText('LED ' + n, cx, cy + C.LED_R + 54);
    } else {
      ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      ctx.fillText('LED ' + n, cx + C.LED_R + 24, cy + 14);
    }
    ctx.restore();
  }

  function drawFlow(sim, t) {
    (sim.routes || []).forEach(function (route) {
      var info = polyLen(route.pts);
      if (info.total < 40) return;
      var speed = 0.24;
      var count = Math.max(2, Math.round(info.total / 250));
      for (var d = 0; d < count; d++) {
        var dd = ((t || 0) * speed + d * info.total / count) % info.total;
        var p = pointAtLen(info, dd);
        if (!p) continue;
        var g = ctx.createRadialGradient(p.x, p.y, 1, p.x, p.y, 30);
        g.addColorStop(0, 'rgba(255,255,235,1)');
        g.addColorStop(0.35, 'rgba(255,205,90,0.75)');
        g.addColorStop(1, 'rgba(255,220,120,0)');
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.arc(p.x, p.y, 30, 0, TAU); ctx.fill();
        ctx.fillStyle = '#fffdf0';
        ctx.beginPath(); ctx.arc(p.x, p.y, 12, 0, TAU); ctx.fill();
      }
    });
  }

  /* ------------------------------ 포인터 조작 ------------------------------ */
  function toLogical(e) {
    var r = cv.getBoundingClientRect();
    return { x: (e.clientX - r.left) / r.width * LW, y: (e.clientY - r.top) / r.height * LH };
  }

  function hitComp(p) {
    var ids = C.compIds(state);
    var cands = [];
    ids.bats.forEach(function (id) { cands.push({ id: id, r: 96 }); });
    ids.sws.forEach(function (id) { cands.push({ id: id, r: 94 }); });
    ids.leds.forEach(function (id) { cands.push({ id: id, r: 102 }); });
    var best = null, bd = Infinity;
    for (var i = 0; i < cands.length; i++) {
      var comp = state.comps[cands[i].id];
      if (!comp) continue;
      var d = hypot(p.x - comp.x * LW, p.y - comp.y * LH);
      if (d <= cands[i].r && d / cands[i].r < bd) { bd = d / cands[i].r; best = cands[i].id; }
    }
    return best;
  }

  function nearestTerm(p, tol) {
    var T = C.terminals(state);
    var best = null, bd = tol;
    Object.keys(T).forEach(function (k) {
      var d = hypot(p.x - T[k].x, p.y - T[k].y);
      if (d <= bd) { bd = d; best = { x: T[k].x, y: T[k].y, tid: k }; }
    });
    return best;
  }

  function nearestWirePoint(p) {
    var best = null, bd = C.WIRE_TOL + 4;
    state.wires.forEach(function (w) {
      for (var i = 0; i < w.pts.length - 1; i++) {
        var r = C.pointSeg(p, w.pts[i], w.pts[i + 1]);
        if (r.d <= bd) { bd = r.d; best = { x: r.x, y: r.y }; }
      }
    });
    return best;
  }

  function snapPoint(p) {
    var t = nearestTerm(p, C.SNAP_TERM);
    if (t) return { x: t.x, y: t.y };
    var w = nearestWirePoint(p);
    if (w) return w;
    return { x: p.x, y: p.y };
  }

  function simplify(pts) {
    if (pts.length < 3) return pts.slice();
    var out = [pts[0]];
    for (var i = 1; i < pts.length; i++) {
      var last = out[out.length - 1];
      if (hypot(pts[i].x - last.x, pts[i].y - last.y) > 3) out.push(pts[i]);
    }
    if (out.length < 3) return out;
    var res = [out[0]];
    for (var k = 1; k < out.length - 1; k++) {
      var a = res[res.length - 1], b = out[k], c = out[k + 1];
      var cr = Math.abs((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x));
      if (cr > 1.5) res.push(b);
    }
    res.push(out[out.length - 1]);
    return res;
  }
  function lengthOf(pts) {
    var s = 0;
    for (var i = 1; i < pts.length; i++) s += hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    return s;
  }

  cv.addEventListener('pointerdown', function (e) {
    if (e.button != null && e.button !== 0) return;
    if (drag || state.liveWire) return;
    e.preventDefault();
    var p = toLogical(e);
    var term = nearestTerm(p, C.SNAP_TERM);
    var hit = hitComp(p);

    if (state.wireMode) {
      // 점검 중에는 스위치 몸통 가운데를 콕 누르면 전선이 아니라 스위치를 켜고 끈다
      var tapSw = null;
      if (hit && hit.indexOf('sw') === 0 && state.simActive) {
        var hc = state.comps[hit];
        if (hypot(p.x - hc.x * LW, p.y - hc.y * LH) <= 60) tapSw = hit;
      }
      var term2 = tapSw ? null : term;
      var start = term2 ? { x: term2.x, y: term2.y } : snapPoint(p);
      state.liveWire = { pts: [start], end: { x: start.x, y: start.y }, tapSw: tapSw, moved: false };
      if (state.selected) { state.selected = null; syncCompbar(); }
      try { cv.setPointerCapture(e.pointerId); } catch (_) {}
      draw();
      return;
    }
    if (hit) {
      var comp = state.comps[hit];
      drag = { id: hit, sx: e.clientX, sy: e.clientY, moved: false, dx: p.x - comp.x * LW, dy: p.y - comp.y * LH };
      try { cv.setPointerCapture(e.pointerId); } catch (_) {}
      return;
    }
    if (state.selected) { state.selected = null; syncCompbar(); draw(); }
  });

  cv.addEventListener('pointermove', function (e) {
    if (drag) {
      if (!drag.moved && hypot(e.clientX - drag.sx, e.clientY - drag.sy) < 6) return;
      if (!drag.moved) { drag.moved = true; state.selected = drag.id; syncCompbar(); }
      var p = toLogical(e);
      var c = state.comps[drag.id];
      c.x = clamp((p.x - drag.dx) / LW, 0.125, 0.875);
      c.y = clamp((p.y - drag.dy) / LH, 0.085, 0.875);
      afterEdit(false);
      return;
    }
    if (state.liveWire) {
      var q = toLogical(e);
      var lw = state.liveWire;
      var pts = lw.pts;
      var last = pts[pts.length - 1];
      var dx = q.x - last.x, dy = q.y - last.y;
      var np = { x: q.x, y: q.y };
      if (Math.abs(dx) > Math.abs(dy) * 2.5) np.y = last.y;
      else if (Math.abs(dy) > Math.abs(dx) * 2.5) np.x = last.x;
      if (hypot(np.x - last.x, np.y - last.y) >= 16) {
        pts.push(np);
        lw.moved = true;
        lw.tapSw = null;
      }
      var t2 = nearestTerm(q, C.SNAP_TERM);
      if (t2) lw.end = { x: t2.x, y: t2.y, tid: t2.tid };
      else {
        var w2 = nearestWirePoint(q);
        if (w2) lw.end = { x: w2.x, y: w2.y };
        else lw.end = { x: np.x, y: np.y };
      }
      draw();
    }
  });

  function endPointer() {
    if (drag) {
      var d = drag;
      drag = null;
      if (!d.moved) {
        if (d.id.indexOf('sw') === 0 && state.simActive) {
          state.selected = d.id;
          toggleSwitch(d.id);
          return;
        }
        state.selected = d.id;
        syncCompbar();
        draw();
      } else {
        state.selected = d.id;
        afterEdit(true);
      }
      if (layoutPending) layout();
      return;
    }
    if (state.liveWire) {
      var lw = state.liveWire;
      state.liveWire = null;
      if (lw.tapSw) { toggleSwitch(lw.tapSw); return; }
      var pts = lw.pts.slice();
      var last = pts[pts.length - 1];
      if (hypot(lw.end.x - last.x, lw.end.y - last.y) > 2) pts.push({ x: lw.end.x, y: lw.end.y });
      var clean = simplify(pts);
      if (clean.length >= 2 && lengthOf(clean) >= 46) {
        state.wires.push({ pts: clean });
        afterEdit(true);
      } else {
        draw();
      }
      if (layoutPending) layout();
    }
  }
  cv.addEventListener('pointerup', endPointer);
  cv.addEventListener('pointercancel', endPointer);
  cv.addEventListener('contextmenu', function (e) { e.preventDefault(); });

  /* ------------------------------ 버튼 연결 ------------------------------ */
  document.querySelectorAll('.st-btn').forEach(function (b) {
    b.addEventListener('click', function () {
      changeCount(b.dataset.kind, parseInt(b.dataset.d, 10));
    });
  });

  $('wireToggle').addEventListener('click', function () {
    state.wireMode = !state.wireMode;
    state.liveWire = null;
    if (state.wireMode) state.selected = null;
    syncUI();
    draw();
  });

  $('undoBtn').addEventListener('click', function () {
    if (!state.wires.length) return;
    state.wires.pop();
    afterEdit(true);
  });

  $('clearWiresBtn').addEventListener('click', function () {
    if (!state.wires.length) return;
    state.wires = [];
    afterEdit(true);
  });

  $('resetBtn').addEventListener('click', resetAll);
  $('checkBtn').addEventListener('click', toggleCheck);

  document.querySelectorAll('.chip[data-tpl]').forEach(function (b) {
    b.addEventListener('click', function () { applyTemplate(b.dataset.tpl); });
  });

  $('cbFlip').addEventListener('click', function () {
    var id = state.selected;
    if (!id || !state.comps[id] || id.indexOf('sw') === 0) return;
    state.comps[id].rev = !state.comps[id].rev;
    afterEdit(true);
  });
  $('cbRot').addEventListener('click', function () {
    var id = state.selected;
    if (!id || !state.comps[id]) return;
    state.comps[id].rot = (((state.comps[id].rot || 0) + 90) % 360);
    afterEdit(true);
  });
  $('cbSw').addEventListener('click', function () {
    var id = state.selected;
    if (!id || !state.comps[id] || id.indexOf('sw') !== 0) return;
    toggleSwitch(id);
  });
  $('cbClose').addEventListener('click', function () {
    state.selected = null;
    syncCompbar();
    draw();
  });

  /* ------------------------------ 시작 ------------------------------ */
  function init() {
    layoutType('led'); layoutType('sw'); layoutType('bat');
    syncUI();
    layout();
  }

  if (window.ResizeObserver) {
    new ResizeObserver(function () { layoutSoon(); }).observe($('boardShell'));
  }
  window.addEventListener('resize', layoutSoon);
  window.addEventListener('orientationchange', function () { setTimeout(layoutSoon, 150); });
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(layoutSoon);

  init();
  window.addEventListener('load', layoutSoon);

  // 테스트·디버그용 노출
  window.PaperApp = {
    state: state,
    validate: function () { return C.validate(state); },
    draw: draw,
    layout: layout,
    applyTemplate: applyTemplate,
    changeCount: changeCount,
    toggleCheck: toggleCheck
  };
})();

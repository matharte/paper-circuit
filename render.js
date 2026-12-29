/*
 * 종이회로 도안 — 캔버스 그리기
 * 모든 그림은 1000×1280 논리 좌표(3면 한 장) 위에서 그리고, ctx 변환으로 화면·내보내기 크기에 맞춘다.
 */
(function (root) {
  'use strict';
  var C = root.PaperCircuit;
  var LW = 1000, LH = 1280;
  var FONT = "Pretendard, 'Noto Sans CJK KR', 'Apple SD Gothic Neo', 'Malgun Gothic', sans-serif";
  var HAND = "Gaegu, Pretendard, 'Noto Sans CJK KR', 'Apple SD Gothic Neo', sans-serif";

  function hexToRgb(hex) {
    var h = String(hex || '#1c1e22').replace('#', '');
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    return { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16) };
  }
  function luminance(hex) {
    var c = hexToRgb(hex);
    return (0.299 * c.r + 0.587 * c.g + 0.114 * c.b) / 255;
  }
  function isDark(hex) { return luminance(hex) < 0.48; }
  function inkOf(paper) { return isDark(paper) ? '#f3eee3' : '#2a2520'; }
  function rgba(hex, a) { var c = hexToRgb(hex); return 'rgba(' + c.r + ',' + c.g + ',' + c.b + ',' + a + ')'; }

  function drawText(ctx, text, x, y, o) {
    o = o || {};
    ctx.save();
    ctx.font = (o.weight || 600) + ' ' + (o.size || 56) + 'px ' + (o.font || FONT);
    ctx.textAlign = o.align || 'center';
    ctx.textBaseline = o.baseline || 'alphabetic';
    if (o.halo) {
      ctx.lineJoin = 'round';
      ctx.lineWidth = o.haloW || 16;
      ctx.strokeStyle = o.halo;
      ctx.strokeText(text, x, y);
    }
    ctx.fillStyle = o.color || '#fff';
    ctx.fillText(text, x, y);
    ctx.restore();
  }

  function polyLen(pts) {
    var total = 0, segs = [], i;
    for (i = 0; i < pts.length - 1; i++) {
      var a = pts[i], b = pts[i + 1];
      var len = Math.hypot(b.x - a.x, b.y - a.y);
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

  /* ------------------------------ 3면 : 회로도 ------------------------------ */
  function drawWire(ctx, pts, energized, shorted, preview) {
    if (!pts || pts.length < 2) return;
    var base = shorted ? '#ef4b4b' : (energized ? '#f28c2e' : '#c87533');
    var inner = shorted ? '#ffb3b3' : (energized ? '#ffd98c' : '#eaa05c');
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (var i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
    if (energized || shorted) {
      ctx.strokeStyle = shorted ? 'rgba(255,90,90,0.28)' : 'rgba(255,176,72,0.30)';
      ctx.lineWidth = 62;
      ctx.stroke();
    }
    ctx.strokeStyle = base;
    ctx.lineWidth = 30;
    if (preview) ctx.globalAlpha = 0.85;
    ctx.stroke();
    ctx.strokeStyle = inner;
    ctx.lineWidth = 11;
    ctx.stroke();
    ctx.restore();
  }

  function drawBattery(ctx, state, ink, paper) {
    var b = state.comps.battery;
    var a = C.angleOf(b, true);
    var cx = b.x * LW, cy = b.y * LH;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(a);
    ctx.lineCap = 'round';
    ctx.strokeStyle = ink;
    ctx.lineWidth = 9;
    ctx.beginPath();
    ctx.moveTo(-C.BAT_TX, 0); ctx.lineTo(-26, 0);
    ctx.moveTo(26, 0); ctx.lineTo(C.BAT_TX, 0);
    ctx.stroke();
    ctx.lineWidth = 22;                    // − 극: 짧고 굵은 선
    ctx.beginPath(); ctx.moveTo(-26, -36); ctx.lineTo(-26, 36); ctx.stroke();
    ctx.lineWidth = 10;                    // + 극: 길고 얇은 선
    ctx.beginPath(); ctx.moveTo(26, -62); ctx.lineTo(26, 62); ctx.stroke();
    ctx.restore();
    var horiz = Math.abs(Math.sin(a)) < 0.5;
    if (horiz) drawText(ctx, '전지', cx, cy + 112, { size: 56, color: ink, halo: paper });
    else drawText(ctx, '전지', cx + 44, cy + 20, { size: 56, align: 'left', color: ink, halo: paper });
  }

  function drawLed(ctx, state, id, ink, paper, simOn, sim) {
    var c = state.comps[id];
    var a = C.angleOf(c, true);
    var cx = c.x * LW, cy = c.y * LH;
    var dark = isDark(paper);
    var lit = !!(simOn && sim && sim.lit && sim.lit[id]);
    var issue = simOn && sim && sim.issues && sim.issues[id];
    var n = id === 'led1' ? 1 : 2;

    if (lit) {
      var g = ctx.createRadialGradient(cx, cy, 8, cx, cy, 320);
      g.addColorStop(0, 'rgba(255,240,170,0.95)');
      g.addColorStop(0.32, 'rgba(255,210,88,0.62)');
      g.addColorStop(0.7, 'rgba(255,186,54,0.22)');
      g.addColorStop(1, 'rgba(255,180,40,0)');
      ctx.save();
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(cx, cy, 320, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(a);
    ctx.beginPath(); ctx.arc(0, 0, 95, 0, Math.PI * 2);
    ctx.fillStyle = lit ? '#ffd95e' : (dark ? 'rgba(255,255,255,0.075)' : 'rgba(0,0,0,0.045)');
    ctx.fill();
    ctx.lineWidth = 14;
    ctx.strokeStyle = lit ? '#fff3b8' : (issue ? '#ff6b62' : ink);
    ctx.stroke();
    // 다이오드 기호: + 는 오른쪽(+x), 전류는 +x → −x
    var dc = lit ? '#5a3b05' : ink;
    ctx.fillStyle = dc;
    ctx.beginPath(); ctx.moveTo(40, -42); ctx.lineTo(40, 42); ctx.lineTo(-32, 0); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = dc;
    ctx.lineWidth = 13;
    ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-46, -46); ctx.lineTo(-46, 46); ctx.stroke();
    if (lit) {
      ctx.strokeStyle = '#fff6c0';
      ctx.lineWidth = 12;
      for (var k = -1; k <= 1; k++) {
        var ang = -Math.PI / 4 + k * 0.46;
        ctx.beginPath();
        ctx.moveTo(Math.cos(ang) * 112, Math.sin(ang) * 112);
        ctx.lineTo(Math.cos(ang) * 152, Math.sin(ang) * 152);
        ctx.stroke();
      }
    }
    ctx.restore();

    var horiz = Math.abs(Math.sin(a)) < 0.5;
    if (horiz) drawText(ctx, 'LED ' + n, cx, cy + 95 + 56, { size: 56, color: ink, halo: paper });
    else drawText(ctx, 'LED ' + n, cx + 95 + 24, cy + 20, { size: 56, align: 'left', color: ink, halo: paper });

    if (issue) {
      ctx.save();
      ctx.setLineDash([18, 14]);
      ctx.lineWidth = 9;
      ctx.strokeStyle = '#ff6b62';
      ctx.beginPath(); ctx.arc(cx, cy, 132, 0, Math.PI * 2); ctx.stroke();
      ctx.restore();
    }
  }

  function drawSwitch(ctx, state, id, ink, paper, simOn) {
    var c = state.comps[id];
    var a = C.angleOf(c, false);
    var cx = c.x * LW, cy = c.y * LH;
    var closed = state.simSwitch ? state.simSwitch[id] !== false : true;
    var n = id === 'sw1' ? 1 : 2;

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(a);
    ctx.lineCap = 'round';
    ctx.strokeStyle = ink;
    ctx.lineWidth = 9;
    ctx.beginPath();
    ctx.moveTo(-C.SW_TX, 0); ctx.lineTo(-65, 0);
    ctx.moveTo(65, 0); ctx.lineTo(C.SW_TX, 0);
    ctx.stroke();
    // 접점
    ctx.fillStyle = '#c87533';
    ctx.beginPath(); ctx.arc(-65, 0, 17, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(65, 0, 17, 0, Math.PI * 2); ctx.fill();
    // 레버
    ctx.lineWidth = 16;
    ctx.strokeStyle = closed ? '#f0a052' : '#a26c3e';
    ctx.beginPath();
    ctx.moveTo(-65, 0);
    if (closed) ctx.lineTo(65, 0);
    else ctx.lineTo(44, -78);
    ctx.stroke();
    ctx.restore();

    var horiz = Math.abs(Math.sin(a)) < 0.5;
    var label = '스위치 ' + n;
    ctx.save();
    ctx.font = '600 56px ' + FONT;
    var w1 = ctx.measureText(label).width;
    var stateTxt = simOn ? (closed ? ' · ON' : ' · OFF') : '';
    var w2 = stateTxt ? ctx.measureText(stateTxt).width : 0;
    ctx.restore();
    var tw = w1 + w2;
    var x0, y0;
    if (horiz) { x0 = cx - tw / 2; y0 = cy + 78; }
    else { x0 = cx + 50; y0 = cy + 20; }
    drawText(ctx, label, x0, y0, { size: 56, align: 'left', color: ink, halo: paper });
    if (stateTxt) {
      drawText(ctx, stateTxt, x0 + w1, y0, { size: 56, align: 'left', color: closed ? (isDark(paper) ? '#8ee3a6' : '#1f8b4c') : '#ffb454', halo: paper });
    }
  }

  function drawInner(ctx, state, opts) {
    opts = opts || {};
    var paper = state.paper;
    var dark = isDark(paper);
    var ink = inkOf(paper);
    var sim = opts.sim || null;
    var simOn = !!(sim && opts.simActive);
    var ids = C.compIds(state);
    var T = C.terminals(state);
    var i, keys;

    ctx.save();
    ctx.fillStyle = paper;
    ctx.fillRect(0, 0, LW, LH);

    var energized = {};
    if (simOn && sim) (sim.energizedWires || []).forEach(function (k) { energized[k] = true; });
    var shortW = {};
    if (simOn && sim && sim.short) (sim.shortWires || []).forEach(function (k) { shortW[k] = true; });

    var wires = state.wires || [];
    for (i = 0; i < wires.length; i++) drawWire(ctx, wires[i].pts, !!energized[i], !!shortW[i], false);
    if (opts.liveWire && opts.liveWire.pts && opts.liveWire.pts.length > 1) drawWire(ctx, opts.liveWire.pts, false, false, true);

    drawBattery(ctx, state, ink, paper);
    for (i = 0; i < ids.leds.length; i++) drawLed(ctx, state, ids.leds[i], ink, paper, simOn, sim);
    for (i = 0; i < ids.sws.length; i++) drawSwitch(ctx, state, ids.sws[i], ink, paper, simOn);

    // 단자 패드 + 극성 표시
    keys = Object.keys(T);
    for (i = 0; i < keys.length; i++) {
      var t = T[keys[i]];
      ctx.beginPath(); ctx.arc(t.x, t.y, 15, 0, Math.PI * 2);
      ctx.fillStyle = '#c87533'; ctx.fill();
      ctx.lineWidth = 4; ctx.strokeStyle = dark ? 'rgba(255,255,255,0.35)' : 'rgba(0,0,0,0.35)'; ctx.stroke();
    }
    for (i = 0; i < keys.length; i++) {
      var tt = T[keys[i]];
      if (!tt.sign) continue;
      var c = state.comps[tt.comp];
      var ccx = c.x * LW, ccy = c.y * LH;
      var dx = tt.x - ccx, dy = tt.y - ccy;
      var dl = Math.hypot(dx, dy) || 1;
      var px = tt.x + (dx / dl) * 52, py = tt.y + (dy / dl) * 52;
      var col = tt.sign === '+' ? (dark ? '#ffb9a0' : '#d4472c') : (dark ? '#a9c9ff' : '#2c5fd4');
      drawText(ctx, tt.sign, px, py, { size: 68, weight: 800, color: col, halo: paper });
    }

    // 선택 표시
    if (opts.selected && state.comps[opts.selected]) {
      var sc = state.comps[opts.selected];
      ctx.save();
      ctx.setLineDash([22, 16]);
      ctx.lineWidth = 8;
      ctx.strokeStyle = '#6aa6ff';
      ctx.beginPath(); ctx.arc(sc.x * LW, sc.y * LH, opts.selected === 'battery' ? 158 : 140, 0, Math.PI * 2); ctx.stroke();
      ctx.restore();
    }

    // 전류 흐름 애니메이션
    if (simOn && sim) drawFlow(ctx, sim, opts.time || 0);

    ctx.restore();
  }

  function drawFlow(ctx, sim, time) {
    var i, k;
    function dot(x, y, col, r) {
      var g = ctx.createRadialGradient(x, y, 1, x, y, r * 2.4);
      g.addColorStop(0, 'rgba(255,255,235,1)');
      g.addColorStop(0.35, col);
      g.addColorStop(1, 'rgba(255,220,120,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(x, y, r * 2.4, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#fffdf0';
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    }
    if (sim.short && sim.shortRoute && sim.shortRoute.length > 1) {
      var sp = sim.shortRoute;
      ctx.save();
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      ctx.strokeStyle = 'rgba(255,70,70,0.9)';
      ctx.lineWidth = 16;
      ctx.setLineDash([46, 30]);
      ctx.lineDashOffset = -(time / 12) % 76;
      ctx.beginPath(); ctx.moveTo(sp[0].x, sp[0].y);
      for (i = 1; i < sp.length; i++) ctx.lineTo(sp[i].x, sp[i].y);
      ctx.stroke();
      ctx.restore();
      var infoS = polyLen(sp);
      if (infoS.total > 0) {
        for (k = 0; k < 4; k++) {
          var pt = pointAtLen(infoS, (time * 0.28 + k * infoS.total / 4) % infoS.total);
          if (pt) dot(pt.x, pt.y, 'rgba(255,90,80,0.75)', 14);
        }
      }
      return;
    }
    (sim.routes || []).forEach(function (route) {
      var info = polyLen(route.pts);
      if (info.total < 30) return;
      var speed = 0.20; // 논리 px / ms
      var spacing = Math.max(220, info.total / Math.ceil(info.total / 260));
      var count = Math.max(2, Math.round(info.total / spacing));
      for (var d = 0; d < count; d++) {
        var dist = (time * speed + d * (info.total / count)) % info.total;
        var p = pointAtLen(info, dist);
        if (p) dot(p.x, p.y, 'rgba(255,205,90,0.72)', 13);
      }
    });
  }

  /* ------------------------------ 1면 : 표지 ------------------------------ */
  function drawStrokeList(ctx, strokes, paper) {
    (strokes || []).forEach(function (s) {
      if (!s.pts || s.pts.length < 1) return;
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = s.eraser ? paper : s.color;
      ctx.lineWidth = s.w || 26;
      ctx.beginPath();
      if (s.pts.length === 1) {
        ctx.arc(s.pts[0].x * LW, s.pts[0].y * LH, (s.w || 26) / 2, 0, Math.PI * 2);
        ctx.fillStyle = ctx.strokeStyle;
        ctx.fill();
      } else {
        ctx.moveTo(s.pts[0].x * LW, s.pts[0].y * LH);
        for (var i = 1; i < s.pts.length; i++) ctx.lineTo(s.pts[i].x * LW, s.pts[i].y * LH);
        ctx.stroke();
      }
      ctx.restore();
    });
  }

  function drawHoleRing(ctx, x, y, label, paper) {
    var dark = isDark(paper);
    var ink = inkOf(paper);
    ctx.save();
    ctx.beginPath(); ctx.arc(x, y, 30, 0, Math.PI * 2);
    ctx.fillStyle = dark ? 'rgba(8,8,10,0.55)' : 'rgba(40,30,20,0.18)';
    ctx.fill();
    ctx.lineWidth = 7;
    ctx.strokeStyle = rgba(ink, 0.85);
    ctx.stroke();
    ctx.restore();
    if (label) drawText(ctx, label, x, y + 78, { size: 42, color: ink, halo: paper, weight: 600 });
  }

  function drawCover(ctx, state, opts) {
    opts = opts || {};
    var paper = state.paper;
    ctx.save();
    ctx.fillStyle = paper;
    ctx.fillRect(0, 0, LW, LH);
    drawStrokeList(ctx, state.coverStrokes, paper);
    if (opts.holes !== false) {
      var ids = C.compIds(state);
      var items = [];
      ids.leds.forEach(function (id) { items.push({ id: id, label: id === 'led1' ? 'LED 1' : 'LED 2' }); });
      ids.sws.forEach(function (id) { items.push({ id: id, label: id === 'sw1' ? '스위치 1' : '스위치 2' }); });
      items.forEach(function (it) {
        var h = state.holes[it.id];
        if (!h) return;
        drawHoleRing(ctx, h.x * LW, h.y * LH, it.label, paper);
      });
    }
    ctx.restore();
  }

  /* ------------------------------ 5면 : 편지 ------------------------------ */
  function wrapLines(ctx, text, maxW) {
    var out = [];
    var paras = String(text || '').split('\n');
    for (var p = 0; p < paras.length; p++) {
      var para = paras[p];
      if (!para.trim()) { out.push(''); continue; }
      // 공백 단위로 접어 보고, 한 단어가 너무 길 때만 글자 단위로 나눈다
      var words = para.split(/(\s+)/);
      var line = '';
      for (var w = 0; w < words.length; w++) {
        var token = words[w];
        if (!token) continue;
        var test = line + token;
        if (ctx.measureText(test).width <= maxW || !line.trim()) {
          if (ctx.measureText(token).width > maxW) {
            var chars = Array.from(token);
            for (var i = 0; i < chars.length; i++) {
              var t2 = line + chars[i];
              if (ctx.measureText(t2).width > maxW && line) { out.push(line); line = chars[i]; }
              else line = t2;
            }
          } else {
            line = test;
          }
        } else {
          out.push(line.replace(/\s+$/, ''));
          line = /^\s+$/.test(token) ? '' : token;
        }
      }
      if (line.trim()) out.push(line.replace(/\s+$/, ''));
    }
    return out;
  }

  function drawLetter(ctx, state, opts) {
    opts = opts || {};
    var paper = state.paper;
    var ink = inkOf(paper);
    ctx.save();
    ctx.fillStyle = paper;
    ctx.fillRect(0, 0, LW, LH);
    drawStrokeList(ctx, state.letterStrokes, paper);
    var text = (state.letterText || '').trim();
    if (text && opts.text !== false) {
      ctx.font = '400 74px ' + HAND;
      var lines = wrapLines(ctx, state.letterText, 800);
      var lineH = 108;
      var total = lines.length * lineH;
      var y = LH / 2 - total / 2 + 74;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      ctx.fillStyle = ink;
      for (var i = 0; i < lines.length; i++) ctx.fillText(lines[i], LW / 2, y + i * lineH);
    }
    ctx.restore();
  }

  /* ------------------------------ 도안 PNG 내보내기 ------------------------------ */
  function roundRectPath(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function exportCanvas(state) {
    var EW = 2400, EH = 1290;
    var cv = document.createElement('canvas');
    cv.width = EW; cv.height = EH;
    var ctx = cv.getContext('2d');
    ctx.fillStyle = '#F4F2EE';
    ctx.fillRect(0, 0, EW, EH);

    drawText(ctx, '종이회로 도안', 96, 108, { size: 68, weight: 800, align: 'left', color: '#221f1a' });
    drawText(ctx, '3단 접이식 회로 카드 · Math Arte', 96, 158, { size: 34, weight: 600, align: 'left', color: '#6c6459' });
    drawText(ctx, 'Math Arte · @math__arte', EW - 96, 104, { size: 36, weight: 700, align: 'right', color: '#6c6459' });

    var PW = 700, PH = 896, gap = 54;
    var x0 = (EW - (PW * 3 + gap * 2)) / 2;
    var y0 = 268;
    var items = [
      { label: '1면 · 표지 (그림 + 구멍 자리)', draw: function (c) { drawCover(c, state, { holes: true }); } },
      { label: '3면 · 회로도 그리고 붙이는 면', draw: function (c) { drawInner(c, state, { sim: null, simActive: false }); } },
      { label: '5면 · 편지 쓰는 면', draw: function (c) { drawLetter(c, state, {}); } }
    ];
    for (var i = 0; i < 3; i++) {
      var px = x0 + i * (PW + gap);
      drawText(ctx, items[i].label, px + 4, y0 - 28, { size: 34, weight: 700, align: 'left', color: '#5c554c' });
      ctx.save();
      roundRectPath(ctx, px, y0, PW, PH, 22);
      ctx.clip();
      ctx.translate(px, y0);
      ctx.scale(PW / LW, PH / LH);
      items[i].draw(ctx);
      ctx.restore();
      ctx.save();
      roundRectPath(ctx, px, y0, PW, PH, 22);
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(30,26,20,0.14)';
      ctx.stroke();
      ctx.restore();
    }

    var fy = y0 + PH + 62;
    drawText(ctx, 'matharte.github.io/paper-circuit', x0 + 4, fy, { size: 32, weight: 600, align: 'left', color: '#6c6459' });
    drawText(ctx, '구리테이프는 끊기지 않게 · LED 다리 긴 쪽이 (+) · 접는 선 위에는 테이프를 넘기지 않아요', EW - x0 - 4, fy, { size: 32, weight: 600, align: 'right', color: '#6c6459' });
    return cv;
  }

  root.PaperRender = {
    LW: LW, LH: LH,
    isDark: isDark, inkOf: inkOf,
    drawInner: drawInner, drawCover: drawCover, drawLetter: drawLetter,
    drawStrokeList: drawStrokeList, drawHoleRing: drawHoleRing,
    exportCanvas: exportCanvas
  };
})(typeof window !== 'undefined' ? window : globalThis);

/*
 * Math Arte 종이회로 설계도 — 회로 해석기
 * 구리테이프(전선)와 부품 단자를 전기적 노드로 합치고,
 * 전지(− → +)와 LED(+ → −)를 따라 닫히는 고리를 찾아
 * LED 점등 · 직렬/병렬 · 합선 · 극성 반대 · 열린 스위치를 판정한다.
 */
(function (root) {
  'use strict';

  var LW = 1000, LH = 1280;
  var TERM_TOL = 72;       // 전선 끝 ↔ 부품 단자 연결 반경 (논리 px)
  var WIRE_TOL = 38;       // 전선 ↔ 전선 접촉 반경
  var SNAP_TERM = 112;     // 그리기 중 단자에 달라붙는 반경
  var LED_TX = 106, SW_TX = 92, BAT_TX = 96, LED_R = 80, SW_POST = 46, BAT_HW = 50;
  var MIN = { led: 1, sw: 0, bat: 1 };
  var MAX = { led: 4, sw: 3, bat: 2 };

  var TOPO_NAME = {
    single: '단일 전구 회로',
    series: '직렬 회로',
    parallel: '병렬 회로',
    mixed: '혼합 회로'
  };

  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

  function compIds(state) {
    var leds = [], sws = [], bats = [], i;
    for (i = 1; i <= state.ledCount && i <= MAX.led; i++) leds.push('led' + i);
    for (i = 1; i <= state.swCount && i <= MAX.sw; i++) sws.push('sw' + i);
    for (i = 1; i <= state.batCount && i <= MAX.bat; i++) bats.push('bat' + i);
    return { leds: leds, sws: sws, bats: bats };
  }

  function angleOf(c, withRev) {
    return (((c.rot || 0) + (withRev && c.rev ? 180 : 0)) * Math.PI) / 180;
  }

  function terminals(state) {
    var T = {};
    var ids = compIds(state);
    var i, id, c, a, cx, cy, dx, dy;
    for (i = 0; i < ids.leds.length; i++) {
      id = ids.leds[i]; c = state.comps[id]; a = angleOf(c, true);
      cx = c.x * LW; cy = c.y * LH; dx = Math.cos(a); dy = Math.sin(a);
      T[id + 'p'] = { x: cx + dx * LED_TX, y: cy + dy * LED_TX, comp: id, sign: '+' };
      T[id + 'm'] = { x: cx - dx * LED_TX, y: cy - dy * LED_TX, comp: id, sign: '−' };
    }
    for (i = 0; i < ids.sws.length; i++) {
      id = ids.sws[i]; c = state.comps[id]; a = angleOf(c, false);
      cx = c.x * LW; cy = c.y * LH; dx = Math.cos(a); dy = Math.sin(a);
      T[id + 'a'] = { x: cx - dx * SW_TX, y: cy - dy * SW_TX, comp: id, sign: '' };
      T[id + 'b'] = { x: cx + dx * SW_TX, y: cy + dy * SW_TX, comp: id, sign: '' };
    }
    for (i = 0; i < ids.bats.length; i++) {
      id = ids.bats[i]; c = state.comps[id]; a = angleOf(c, true);
      cx = c.x * LW; cy = c.y * LH; dx = Math.cos(a); dy = Math.sin(a);
      T[id + 'm'] = { x: cx - dx * BAT_TX, y: cy - dy * BAT_TX, comp: id, sign: '−' };
      T[id + 'p'] = { x: cx + dx * BAT_TX, y: cy + dy * BAT_TX, comp: id, sign: '+' };
    }
    return T;
  }

  function dist(a, b) { return Math.sqrt((a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y)); }

  function pointSeg(p, a, b) {
    var vx = b.x - a.x, vy = b.y - a.y;
    var l2 = vx * vx + vy * vy;
    if (!l2) { var dd = dist(p, a); return { d: dd, x: a.x, y: a.y, t: 0 }; }
    var t = ((p.x - a.x) * vx + (p.y - a.y) * vy) / l2;
    t = clamp(t, 0, 1);
    var x = a.x + vx * t, y = a.y + vy * t;
    return { d: Math.sqrt((p.x - x) * (p.x - x) + (p.y - y) * (p.y - y)), x: x, y: y, t: t };
  }

  function cross(p, q, r) { return (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x); }

  function segIntersect(a, b, c, d) {
    var d1 = cross(a, b, c), d2 = cross(a, b, d), d3 = cross(c, d, a), d4 = cross(c, d, b);
    return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
  }

  function segSeg(a, b, c, d) {
    if (segIntersect(a, b, c, d)) return 0;
    return Math.min(pointSeg(a, c, d).d, pointSeg(b, c, d).d, pointSeg(c, a, b).d, pointSeg(d, a, b).d);
  }

  // 두 전선 폴리라인이 서로 닿았는가 (교차 또는 tol 이내 접근)
  function polysTouch(pa, pb, tol) {
    var t = tol == null ? WIRE_TOL : tol;
    if (!pa || !pb || pa.length < 2 || pb.length < 2) return false;
    var i, j;
    for (i = 0; i < pa.length - 1; i++) {
      var a = pa[i], b = pa[i + 1];
      var minxa = Math.min(a.x, b.x) - t, maxxa = Math.max(a.x, b.x) + t;
      var minya = Math.min(a.y, b.y) - t, maxya = Math.max(a.y, b.y) + t;
      for (j = 0; j < pb.length - 1; j++) {
        var c = pb[j], d = pb[j + 1];
        if (Math.max(c.x, d.x) < minxa || Math.min(c.x, d.x) > maxxa) continue;
        if (Math.max(c.y, d.y) < minya || Math.min(c.y, d.y) > maxya) continue;
        if (segSeg(a, b, c, d) <= t) return true;
      }
    }
    return false;
  }

  function makeUF() {
    var p = new Map();
    function find(x) {
      if (!p.has(x)) { p.set(x, x); return x; }
      var r = x;
      while (p.get(r) !== r) r = p.get(r);
      while (p.get(x) !== r) { var n = p.get(x); p.set(x, r); x = n; }
      return r;
    }
    function union(a, b) {
      var ra = find(a), rb = find(b);
      if (ra !== rb) p.set(ra, rb);
    }
    return { find: find, union: union };
  }

  // swStates: { sw1: true(닫힘/켜짐), sw2: false(열림) } — true인 스위치는 두 단자를 합선한다
  function buildUF(state, swStates) {
    var uf = makeUF();
    var T = terminals(state);
    var wires = state.wires || [];
    var tids = Object.keys(T);
    var i, j, k;
    for (i = 0; i < wires.length; i++) {
      uf.find('W:' + i);
      for (j = i + 1; j < wires.length; j++) {
        if (polysTouch(wires[i].pts, wires[j].pts, WIRE_TOL)) uf.union('W:' + i, 'W:' + j);
      }
    }
    for (i = 0; i < wires.length; i++) {
      var pts = wires[i].pts;
      if (!pts || !pts.length) continue;
      var e0 = pts[0], e1 = pts[pts.length - 1];
      for (k = 0; k < tids.length; k++) {
        var tp = T[tids[k]];
        if (dist(e0, tp) <= TERM_TOL || dist(e1, tp) <= TERM_TOL) uf.union('W:' + i, 'T:' + tids[k]);
      }
    }
    for (k = 0; k < tids.length; k++) uf.find('T:' + tids[k]);
    var ids = compIds(state);
    for (i = 0; i < ids.sws.length; i++) {
      if (swStates[ids.sws[i]]) uf.union('T:' + ids.sws[i] + 'a', 'T:' + ids.sws[i] + 'b');
    }
    return { uf: uf, T: T };
  }

  function swStatesOf(state, sws) {
    var out = {};
    var src = state.simSwitch || {};
    sws.forEach(function (s) { out[s] = src[s] !== false; });
    return out;
  }

  // net 안에서 from 단자 → to 단자 로 가는 전선들의 연속 경로 (BFS). 닫힌 스위치는 전선 사이를 이어 준다.
  function routeWires(state, swStates, T, fromTid, toTid) {
    var wires = state.wires || [];
    var n = wires.length;
    var ids = compIds(state);
    var i, j, k;
    function attachedWires(tid) {
      var out = [];
      var tp = T[tid];
      if (!tp) return out;
      for (var w = 0; w < n; w++) {
        var pts = wires[w].pts;
        if (!pts || pts.length < 2) continue;
        var e0 = pts[0], e1 = pts[pts.length - 1];
        if (dist(e0, tp) <= TERM_TOL || dist(e1, tp) <= TERM_TOL) out.push(w);
      }
      return out;
    }
    var start = attachedWires(fromTid);
    var goal = new Set(attachedWires(toTid));
    if (!start.length || !goal.size) return [];
    // 접촉 그래프 (같은 net 안)
    var adj = new Map();
    for (i = 0; i < n; i++) adj.set(i, []);
    for (i = 0; i < n; i++) {
      var pa = wires[i].pts;
      if (!pa || pa.length < 2) continue;
      for (j = i + 1; j < n; j++) {
        var pb = wires[j].pts;
        if (!pb || pb.length < 2) continue;
        if (polysTouch(pa, pb, WIRE_TOL)) { adj.get(i).push(j); adj.get(j).push(i); }
      }
    }
    // 닫힌 스위치: 두 단자에 붙은 전선을 서로 이어 준다
    for (k = 0; k < ids.sws.length; k++) {
      var sw = ids.sws[k];
      if (!swStates[sw]) continue;
      var wa = attachedWires(sw + 'a'), wb = attachedWires(sw + 'b');
      wa.forEach(function (a) { wb.forEach(function (b) { if (a !== b) { adj.get(a).push(b); adj.get(b).push(a); } }); });
    }
    var prev = new Map();
    var q = [];
    start.forEach(function (s) { prev.set(s, null); q.push(s); });
    var hit = null;
    for (var qi = 0; qi < q.length && hit == null; qi++) {
      var cur = q[qi];
      if (goal.has(cur)) { hit = cur; break; }
      var nb = adj.get(cur);
      for (var m = 0; m < nb.length; m++) {
        if (!prev.has(nb[m])) { prev.set(nb[m], cur); q.push(nb[m]); }
      }
    }
    if (hit == null) return [];
    var seq = [];
    var c = hit;
    while (c != null) { seq.unshift(c); c = prev.get(c); }
    return seq;
  }

  // 단자 → 단자 경로를 따라 그릴 수 있는 폴리라인으로 (전선을 차례로 이어 붙임)
  function polyBetween(state, swStates, T, fromTid, toTid, tripWires) {
    var from = T[fromTid], to = T[toTid];
    if (!from || !to) return null;
    if (fromTid === toTid) return [{ x: from.x, y: from.y }];
    var seq = routeWires(state, swStates, T, fromTid, toTid);
    var poly = [{ x: from.x, y: from.y }];
    if (!seq.length) {
      poly.push({ x: to.x, y: to.y });
      return poly;
    }
    var cur = poly[0];
    for (var s = 0; s < seq.length; s++) {
      var idx = seq[s];
      if (tripWires) tripWires.add(idx);
      var pts = state.wires[idx].pts;
      var rev = dist(cur, pts[pts.length - 1]) < dist(cur, pts[0]);
      for (var i = 0; i < pts.length; i++) {
        var p = pts[rev ? pts.length - 1 - i : i];
        var last = poly[poly.length - 1];
        if (!last || dist(last, p) > 0.5) poly.push({ x: p.x, y: p.y });
      }
      cur = poly[poly.length - 1];
    }
    poly.push({ x: to.x, y: to.y });
    return poly;
  }

  function uniq(arr) {
    var seen = {}, out = [];
    arr.forEach(function (v) { if (!seen[v]) { seen[v] = true; out.push(v); } });
    return out;
  }

  /* --------------------------- 그래프 고리 탐색 ---------------------------
   * 노드 = 전선·단자·닫힌 스위치를 합친 전기적 덩어리(UF).
   * LED는 + → − 방향으로만, 전지는 − → + (기전력 방향)이면 +1, 거꾸로면 −1.
   * 전지 하나를 −→+ 로 지나 시작해 다시 그 전지의 − 로 돌아오는 단순 경로를 모두 찾는다.
   *  · 경로의 전지 합 > 0 이고 LED를 하나 이상 지나면 → 켜지는 고리(lit loop)
   *  · 전지 합 > 0 인데 LED가 없으면 → 합선(short loop)
   */
  function collectEdges(state, uf, flip) {
    var ids = compIds(state);
    var f = function (x) { return uf.find(x); };
    var leds = ids.leds.map(function (id) {
      var p = 'T:' + id + 'p', m = 'T:' + id + 'm';
      if (flip && flip[id]) { var t = p; p = m; m = t; }
      return { kind: 'led', id: id, u: f(p), v: f(m) };
    });
    var bats = ids.bats.map(function (id) {
      return { kind: 'bat', id: id, pos: f('T:' + id + 'p'), neg: f('T:' + id + 'm') };
    });
    return { leds: leds, bats: bats, ids: ids };
  }

  function findLoops(state, uf, flip) {
    var g = collectEdges(state, uf, flip);
    var leds = g.leds, bats = g.bats;
    var loops = [], shortLoops = [];
    var bi;

    function search(b) {
      if (b.pos === b.neg) {
        shortLoops.push({ bat: b.id, steps: [], nodes: [b.pos], leds: [], weight: 1 });
        return;
      }
      var visited = {}, usedLed = {};
      var steps = [], ledIn = [], nodes = [b.pos];
      visited[b.pos] = true;

      function dfs(node, w) {
        if (loops.length + shortLoops.length > 400) return;
        if (node === b.neg) {
          if (w > 0) {
            if (ledIn.length) loops.push({ bat: b.id, steps: steps.slice(), nodes: nodes.slice(), leds: ledIn.slice(), weight: w });
            else shortLoops.push({ bat: b.id, steps: steps.slice(), nodes: nodes.slice(), leds: [], weight: w });
          }
          return;
        }
        var i, e, b2;
        for (i = 0; i < leds.length; i++) {
          e = leds[i];
          if (e.u === e.v || usedLed[e.id]) continue;
          if (e.u !== node || visited[e.v]) continue;
          usedLed[e.id] = true; visited[e.v] = true; ledIn.push(e.id);
          steps.push({ kind: 'led', id: e.id, dir: 1 }); nodes.push(e.v);
          dfs(e.v, w);
          nodes.pop(); steps.pop(); ledIn.pop(); visited[e.v] = false; usedLed[e.id] = false;
        }
        for (i = 0; i < bats.length; i++) {
          b2 = bats[i];
          if (b2.id === b.id || b2.pos === b2.neg) continue;
          if (b2.neg === node && !visited[b2.pos]) {
            visited[b2.pos] = true; steps.push({ kind: 'bat', id: b2.id, dir: 1 }); nodes.push(b2.pos);
            dfs(b2.pos, w + 1);
            nodes.pop(); steps.pop(); visited[b2.pos] = false;
          } else if (b2.pos === node && !visited[b2.neg]) {
            visited[b2.neg] = true; steps.push({ kind: 'bat', id: b2.id, dir: -1 }); nodes.push(b2.neg);
            dfs(b2.neg, w - 1);
            nodes.pop(); steps.pop(); visited[b2.neg] = false;
          }
        }
      }
      dfs(b.pos, 1);
    }

    for (bi = 0; bi < bats.length; bi++) search(bats[bi]);
    return { loops: loops, shortLoops: shortLoops, short: shortLoops.length > 0 };
  }

  function solve(state, swStates, flip) {
    var real = buildUF(state, swStates);
    var l = findLoops(state, real.uf, flip);
    var ids = compIds(state);
    var lit = {};
    ids.leds.forEach(function (id) { lit[id] = false; });
    if (!l.short) {
      l.loops.forEach(function (lp) { lp.leds.forEach(function (id) { lit[id] = true; }); });
    }
    return { real: real, loops: l.loops, shortLoops: l.shortLoops, short: l.short, lit: lit };
  }

  // 고리 하나를 따라 그릴 수 있는 폴리라인 (전선 → 부품 → 전선 …)
  function buildRoute(state, swStates, T, lp) {
    var trip = new Set();
    var poly = [];
    function push(arr) {
      if (!arr) return;
      for (var q = 0; q < arr.length; q++) {
        var last = poly[poly.length - 1];
        if (!last || dist(last, arr[q]) > 0.5) poly.push({ x: arr[q].x, y: arr[q].y });
      }
    }
    var curTid = lp.bat + 'p';
    push([T[curTid]]);
    for (var s = 0; s < lp.steps.length; s++) {
      var st = lp.steps[s], inTid, outTid;
      if (st.kind === 'led') { inTid = st.id + 'p'; outTid = st.id + 'm'; }
      else if (st.dir === 1) { inTid = st.id + 'm'; outTid = st.id + 'p'; }
      else { inTid = st.id + 'p'; outTid = st.id + 'm'; }
      if (!T[inTid] || !T[outTid]) return null;
      push(polyBetween(state, swStates, T, curTid, inTid, trip));
      var c = state.comps[st.id];
      push([T[inTid], { x: c.x * LW, y: c.y * LH }, T[outTid]]);
      curTid = outTid;
    }
    push(polyBetween(state, swStates, T, curTid, lp.bat + 'm', trip));
    return { pts: poly, wires: Array.from(trip) };
  }

  /* --------------------------- 회로 형태(직렬·병렬) --------------------------- */
  // 모든 스위치를 닫았다고 보고, 방향을 무시한 그래프에서 전지를 포함한 고리들을 찾아 LED 묶음으로 판단
  function topologyOf(state) {
    var ids = compIds(state);
    var allClosed = {};
    ids.sws.forEach(function (s) { allClosed[s] = true; });
    var real = buildUF(state, allClosed);
    var f = function (x) { return real.uf.find(x); };
    var edges = [];
    ids.leds.forEach(function (id) {
      var u = f('T:' + id + 'p'), v = f('T:' + id + 'm');
      if (u !== v) edges.push({ kind: 'led', id: id, u: u, v: v });
    });
    ids.bats.forEach(function (id) {
      var u = f('T:' + id + 'p'), v = f('T:' + id + 'm');
      if (u !== v) edges.push({ kind: 'bat', id: id, u: u, v: v });
    });
    var cycles = [];
    edges.filter(function (e) { return e.kind === 'bat'; }).forEach(function (be) {
      var visited = {};
      visited[be.u] = true;
      var ledSet = {};
      (function dfs(node) {
        if (cycles.length > 120) return;
        if (node === be.v) {
          var arr = Object.keys(ledSet);
          if (arr.length) cycles.push(arr);
          return;
        }
        for (var i = 0; i < edges.length; i++) {
          var e = edges[i];
          if (e === be) continue;
          var other = e.u === node ? e.v : (e.v === node ? e.u : null);
          if (other === null || other === node || visited[other]) continue;
          visited[other] = true;
          var had = e.kind === 'led' && ledSet[e.id];
          if (e.kind === 'led') ledSet[e.id] = true;
          dfs(other);
          if (e.kind === 'led' && !had) delete ledSet[e.id];
          visited[other] = false;
        }
      })(be.u);
    });
    if (!cycles.length) return null;
    var involved = {};
    cycles.forEach(function (c) { c.forEach(function (id) { involved[id] = true; }); });
    var inv = Object.keys(involved);
    if (!inv.length) return null;
    if (ids.leds.length === 1 || inv.length === 1) return 'single';
    var hasSeries = cycles.some(function (c) { return c.length >= 2; });
    var parallel = false;
    for (var a = 0; a < inv.length && !parallel; a++) {
      for (var b = a + 1; b < inv.length; b++) {
        var together = cycles.some(function (c) { return c.indexOf(inv[a]) >= 0 && c.indexOf(inv[b]) >= 0; });
        if (!together) { parallel = true; break; }
      }
    }
    if (hasSeries && parallel) return 'mixed';
    if (parallel) return 'parallel';
    if (hasSeries) return 'series';
    return 'single';
  }

  function successHeadline(topology, n) {
    var cnt = n > 1 ? '전구 ' + n + '개 모두 켜졌어요!' : '전구가 켜졌어요!';
    if (topology === 'parallel') return '병렬 회로 · ' + cnt;
    if (topology === 'series') return '직렬 회로 · ' + cnt;
    if (topology === 'mixed') return '혼합 회로 · ' + cnt;
    return '단일 전구 회로 · ' + cnt;
  }

  function summaryOf(t) {
    if (t === 'series') return '전류가 전구들을 차례로 지나 전지(−)로 돌아가요.';
    if (t === 'parallel') return '전류가 갈래로 나뉘어 전구를 하나씩 지나요 — 한쪽이 끊겨도 다른 쪽은 켜져요.';
    if (t === 'mixed') return '직렬과 병렬이 섞여 있어요 — 전류가 갈라졌다 다시 합쳐져요.';
    return '전지(+)에서 나온 전류가 전구를 지나 전지(−)로 돌아가요.';
  }

  /* ------------------------------- 점검 ------------------------------- */
  function validate(state) {
    var ids = compIds(state);
    var leds = ids.leds, sws = ids.sws, bats = ids.bats;
    var swStates = swStatesOf(state, sws);
    var base = solve(state, swStates, null);
    var wires = state.wires || [];
    var T = base.real.T;
    var f = function (x) { return base.real.uf.find(x); };

    var res = {
      short: base.short, lit: base.lit,
      litIds: leds.filter(function (id) { return base.lit[id]; }),
      openSwitches: sws.filter(function (s) { return !swStates[s]; }),
      issues: {}, routes: [], shortRoutes: [], energizedWires: [], shortWires: [],
      topology: null, topologyName: '', allLit: false, someLit: false,
      headline: '', lines: [], kind: 'warn', summary: ''
    };

    var wi;
    var wireNet = [];
    var wireNets = {};
    for (wi = 0; wi < wires.length; wi++) { wireNet.push(f('W:' + wi)); wireNets[wireNet[wi]] = true; }
    function attached(tid) { return !!wireNets[f('T:' + tid)]; }

    // ---- 전류 경로 · 점등 전선 ----
    if (!base.short) {
      base.loops.forEach(function (lp) {
        var r = buildRoute(state, swStates, T, lp);
        if (!r) return;
        res.routes.push({ leds: lp.leds, pts: r.pts });
        r.wires.forEach(function (k) { res.energizedWires.push(k); });
      });
      res.energizedWires = uniq(res.energizedWires);
    } else {
      var sn = {};
      base.shortLoops.forEach(function (lp) {
        lp.nodes.forEach(function (n) { sn[n] = true; });
        if (lp.steps.length) {
          var rs = buildRoute(state, swStates, T, lp);
          if (rs && rs.pts.length > 1) res.shortRoutes.push({ pts: rs.pts });
        }
      });
      for (wi = 0; wi < wires.length; wi++) { if (sn[wireNet[wi]]) res.shortWires.push(wi); }
    }

    // ---- LED 별 진단 ----
    function num(id) { return parseInt(String(id).replace(/\D/g, ''), 10) || 1; }
    function josa(n, kind) {
      var odd = (n % 2) === 1;
      if (kind === 'subj') return odd ? '이' : '가';
      return odd ? '을' : '를';
    }
    function flipOf(id) { var o = {}; o[id] = true; return o; }

    leds.forEach(function (id) {
      if (base.short || base.lit[id]) return;
      var n = num(id);
      var issue = null;

      // 1) LED 양 끝이 같은 전선에 붙음 (LED가 건너뛰어짐)
      if (f('T:' + id + 'p') === f('T:' + id + 'm')) {
        issue = {
          kind: 'shorted',
          title: 'LED ' + n + '의 + 와 − 가 같은 전선에 닿아 있어요',
          hint: '전선이 LED ' + n + josa(n, 'obj') + ' 건너뛰지 않게 다시 이어 보세요'
        };
      }
      // 2) 극성 반대
      if (!issue) {
        var altF = solve(state, swStates, flipOf(id));
        if (!altF.short && altF.lit[id]) {
          issue = {
            kind: 'reversed',
            title: 'LED ' + n + ' 극성이 반대로 연결됐어요',
            hint: 'LED ' + n + josa(n, 'obj') + ' 고르고 \'극성 반전\'을 눌러 보세요'
          };
        }
      }
      // 3) 열린 스위치
      if (!issue && res.openSwitches.length) {
        var blamed = null, oi;
        for (oi = 0; oi < res.openSwitches.length && !blamed; oi++) {
          var st2 = {};
          for (var k = 0; k < sws.length; k++) st2[sws[k]] = swStates[sws[k]] || sws[k] === res.openSwitches[oi];
          var altS = solve(state, st2, null);
          if (!altS.short && altS.lit[id]) blamed = res.openSwitches[oi];
        }
        if (blamed) {
          var bn = num(blamed);
          issue = {
            kind: 'switch-open', sw: blamed,
            title: '스위치 ' + bn + josa(bn, 'subj') + ' 열려 있어요',
            hint: '스위치 ' + bn + josa(bn, 'obj') + ' 눌러 켜 보세요'
          };
        } else {
          var stAll = {};
          sws.forEach(function (s) { stAll[s] = true; });
          var altA = solve(state, stAll, null);
          if (!altA.short && altA.lit[id]) {
            var nums = res.openSwitches.map(num);
            issue = {
              kind: 'switch-open',
              title: '스위치 ' + nums.join(', ') + josa(nums[nums.length - 1], 'subj') + ' 열려 있어요',
              hint: '스위치를 눌러 켜 보세요'
            };
          }
        }
      }
      // 4) 다른 LED의 문제로 함께 꺼진 경우
      if (!issue) {
        for (var q2 = 0; q2 < leds.length && !issue; q2++) {
          var other = leds[q2];
          if (other === id) continue;
          var altO = solve(state, swStates, flipOf(other));
          if (!altO.short && altO.lit[id]) {
            var on = num(other);
            issue = {
              kind: 'blocked',
              title: 'LED ' + n + '도 함께 꺼져 있어요',
              hint: 'LED ' + on + josa(on, 'obj') + ' 먼저 확인해 보세요'
            };
          }
        }
      }
      // 5) 연결 안 됨
      if (!issue) {
        var pa = attached(id + 'p'), ma = attached(id + 'm');
        if (!pa && !ma) {
          issue = { kind: 'unconnected', title: 'LED ' + n + ' 가지가 아직 안 연결됐어요', hint: 'LED ' + n + '의 + 와 − 끝에서 전지까지 전선을 이어 주세요' };
        } else if (!pa) {
          issue = { kind: 'unconnected', title: 'LED ' + n + '의 + 쪽에 전선이 아직 안 닿았어요', hint: '+ 표시 끝에서 전지(+) 쪽으로 전선을 이어 보세요' };
        } else if (!ma) {
          issue = { kind: 'unconnected', title: 'LED ' + n + '의 − 쪽에 전선이 아직 안 닿았어요', hint: '− 표시 끝에서 전지(−) 쪽으로 전선을 이어 보세요' };
        } else {
          issue = { kind: 'unconnected', title: 'LED ' + n + ' 가지가 아직 안 연결됐어요', hint: 'LED ' + n + '의 + 와 − 에서 전지(+)·(−)까지 전선이 이어져야 해요' };
        }
      }
      res.issues[id] = issue;
    });

    // ---- 전지 연결 힌트 ----
    var batHints = [];
    if (!base.short) {
      bats.forEach(function (b) {
        var label = bats.length > 1 ? '전지 ' + num(b) : '전지';
        if (!attached(b + 'p')) batHints.push(label + '의 + 끝에 전선이 아직 안 닿았어요 — + 표시 끝에서 전선을 이어 보세요');
        if (!attached(b + 'm')) batHints.push(label + '의 − 끝에 전선이 아직 안 닿았어요 — − 표시 끝에서 전선을 이어 보세요');
      });
    }

    // ---- 형태 · 요약 문구 ----
    res.topology = topologyOf(state);
    res.topologyName = TOPO_NAME[res.topology] || '';
    res.allLit = !base.short && leds.length > 0 && res.litIds.length === leds.length;
    res.someLit = !base.short && res.litIds.length > 0 && res.litIds.length < leds.length;

    var ISSUE_RANK = { reversed: 0, shorted: 0, 'switch-open': 1, blocked: 2, unconnected: 3 };
    var issueList = leds.map(function (id) { return res.issues[id]; }).filter(Boolean);
    issueList.sort(function (a, b) { return (a.kind in ISSUE_RANK ? ISSUE_RANK[a.kind] : 9) - (b.kind in ISSUE_RANK ? ISSUE_RANK[b.kind] : 9); });
    var litCount = res.litIds.length;

    if (base.short) {
      res.kind = 'err';
      res.headline = '합선(단락) 위험!';
      res.lines = ['전지(+)와 (−)가 LED 없이 전선만으로 바로 이어져 있어요.'];
    } else if (res.allLit) {
      res.kind = 'ok';
      res.headline = successHeadline(res.topology, leds.length);
      res.summary = summaryOf(res.topology);
      res.lines = [res.summary];
    } else if (res.someLit) {
      res.kind = 'warn';
      res.headline = '전구 ' + litCount + '개만 켜졌어요';
      res.lines = issueList.slice(0, 2).map(function (it) { return it.title + ' — ' + it.hint; });
    } else if (!wires.length) {
      res.kind = 'warn';
      res.headline = '아직 전선이 없어요';
      res.lines = ['전선 그리기를 켜고 부품 단자에서 전선을 그어 보세요. 예시에서 기본 회로를 불러와도 좋아요.'];
    } else if (issueList.length) {
      res.kind = (issueList[0].kind === 'reversed' || issueList[0].kind === 'shorted' || issueList[0].kind === 'blocked') ? 'err' : 'warn';
      res.headline = issueList[0].title;
      var lines = [issueList[0].hint];
      issueList.slice(1, 3).forEach(function (it) { lines.push(it.title + ' — ' + it.hint); });
      res.lines = lines;
    } else {
      res.kind = 'warn';
      res.headline = '아직 불이 켜지지 않았어요';
      res.lines = batHints.slice(0, 2);
    }
    return res;
  }

  /* ---------------- 예시 회로 (논리 좌표 1000×1280) ---------------- */
  function P(x, y) { return { x: x, y: y }; }
  var TEMPLATES = [
    {
      id: 'basic', label: '기본', ledCount: 1, swCount: 1, batCount: 1,
      comps: {
        led1: { x: 0.5, y: 0.17, rot: 0, rev: false },
        sw1: { x: 0.5, y: 0.54, rot: 0 },
        bat1: { x: 0.5, y: 0.845, rot: 0, rev: false }
      },
      wires: [
        [P(596, 1081), P(900, 1081), P(900, 218), P(606, 218)],
        [P(394, 218), P(112, 218), P(112, 691), P(408, 691)],
        [P(592, 691), P(592, 860), P(404, 860), P(404, 1081)]
      ]
    },
    {
      id: 'series', label: '직렬', ledCount: 2, swCount: 1, batCount: 1,
      comps: {
        led1: { x: 0.5, y: 0.133, rot: 0, rev: false },
        led2: { x: 0.5, y: 0.367, rot: 0, rev: true },
        sw1: { x: 0.5, y: 0.594, rot: 0 },
        bat1: { x: 0.5, y: 0.836, rot: 0, rev: false }
      },
      wires: [
        [P(596, 1070), P(912, 1070), P(912, 170), P(606, 170)],
        [P(394, 170), P(394, 470)],
        [P(606, 470), P(606, 760)],
        [P(408, 760), P(408, 1070)]
      ]
    },
    {
      id: 'parallel', label: '병렬', ledCount: 2, swCount: 2, batCount: 1,
      comps: {
        led1: { x: 0.28, y: 0.258, rot: 90, rev: false },
        led2: { x: 0.72, y: 0.258, rot: 90, rev: false },
        sw1: { x: 0.28, y: 0.578, rot: 90 },
        sw2: { x: 0.72, y: 0.578, rot: 90 },
        bat1: { x: 0.5, y: 0.844, rot: 0, rev: false }
      },
      wires: [
        [P(280, 224), P(280, 96), P(720, 96), P(720, 224)],
        [P(280, 224), P(72, 224), P(72, 1080), P(404, 1080)],
        [P(596, 1080), P(596, 950), P(280, 950), P(280, 832)],
        [P(596, 1080), P(596, 950), P(720, 950), P(720, 832)],
        [P(280, 648), P(280, 436)],
        [P(720, 648), P(720, 436)]
      ]
    }
  ];

  root.PaperCircuit = {
    LW: LW, LH: LH, TERM_TOL: TERM_TOL, WIRE_TOL: WIRE_TOL, SNAP_TERM: SNAP_TERM,
    LED_TX: LED_TX, SW_TX: SW_TX, BAT_TX: BAT_TX, LED_R: LED_R, SW_POST: SW_POST, BAT_HW: BAT_HW,
    MIN: MIN, MAX: MAX,
    compIds: compIds, angleOf: angleOf, terminals: terminals,
    dist: dist, pointSeg: pointSeg, polysTouch: polysTouch, segSeg: segSeg,
    validate: validate, solve: solve, topologyOf: topologyOf,
    TEMPLATES: TEMPLATES, TOPO_NAME: TOPO_NAME
  };
})(typeof window !== 'undefined' ? window : globalThis);

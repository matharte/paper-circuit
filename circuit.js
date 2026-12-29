/*
 * 종이회로 도안 — 회로 해석기
 * 구리테이프(전선)와 부품을 전기적 노드(합선 없는 도체 덩어리)로 합치고,
 * 전지(+) → LED들 → 전지(−) 로 가는 유효한 경로를 찾아 LED 점등 · 직렬/병렬 · 합선을 판정한다.
 */
(function (root) {
  'use strict';

  var LW = 1000;           // 3면(회로면) 논리 가로 길이
  var LH = 1280;           // 3면(회로면) 논리 세로 길이
  var TERM_TOL = 95;       // 전선 끝 ↔ 부품 단자 연결 반경
  var WIRE_TOL = 44;       // 전선 ↔ 전선 접촉 반경
  var LED_TX = 117;        // LED 중심 → 단자 거리
  var SW_TX = 100;         // 스위치 중심 → 단자 거리
  var BAT_TX = 100;        // 전지 중심 → 단자 거리

  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

  function compIds(state) {
    var leds = [], sws = [];
    if (state.ledCount >= 1) leds.push('led1');
    if (state.ledCount >= 2) leds.push('led2');
    if (state.swCount >= 1) sws.push('sw1');
    if (state.swCount >= 2) sws.push('sw2');
    return { leds: leds, sws: sws };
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
    c = state.comps.battery; a = angleOf(c, true);
    cx = c.x * LW; cy = c.y * LH; dx = Math.cos(a); dy = Math.sin(a);
    T.batm = { x: cx - dx * BAT_TX, y: cy - dy * BAT_TX, comp: 'battery', sign: '−' };
    T.batp = { x: cx + dx * BAT_TX, y: cy + dy * BAT_TX, comp: 'battery', sign: '+' };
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

  // S→T 로 가는 단순 경로 모두 (Edge = {id, u, v}). 노드와 엣지를 다시 지나지 않는다.
  function simplePaths(edges, S, T, limit) {
    var adj = new Map();
    var i;
    for (i = 0; i < edges.length; i++) {
      var e = edges[i];
      if (e.u === e.v) continue;
      if (!adj.has(e.u)) adj.set(e.u, []);
      adj.get(e.u).push(e);
    }
    var res = [];
    var max = limit || 400;
    var nodes = new Set([S]);
    var used = new Set();
    var path = [];
    if (S === T) return res;
    (function dfs(node) {
      if (res.length >= max) return;
      if (node === T) { res.push(path.slice()); return; }
      var list = adj.get(node);
      if (!list) return;
      for (var k = 0; k < list.length; k++) {
        var ed = list[k];
        if (used.has(ed) || nodes.has(ed.v)) continue;
        used.add(ed); nodes.add(ed.v); path.push(ed);
        dfs(ed.v);
        path.pop(); nodes.delete(ed.v); used.delete(ed);
      }
    })(S);
    return res;
  }

  function edgeList(state, uf, leds) {
    return leds.map(function (id) {
      return { id: id, u: uf.find('T:' + id + 'p'), v: uf.find('T:' + id + 'm') };
    });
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
    var from = T[fromTid], to = T[toTid];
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

  var TOPO_NAME = {
    single: '단일 LED 회로',
    series: '직렬 회로',
    parallel: '병렬 회로',
    mixed: '혼합 회로'
  };

  function validate(state) {
    var ids = compIds(state);
    var leds = ids.leds, sws = ids.sws;
    var i, k;
    var res = {
      short: false, shortRoute: null, shortWires: [],
      topology: null, topologyName: '',
      paths: [], routes: [], energizedWires: [], lit: {}, issues: {},
      allLit: false, someLit: false, messages: [], summary: '', openSwitches: []
    };
    leds.forEach(function (id) { res.lit[id] = false; });

    var swStates = swStatesOf(state, sws);
    res.openSwitches = sws.filter(function (s) { return !swStates[s]; });

    var real = buildUF(state, swStates);
    var f = real.uf.find.bind(real.uf);
    var T = real.T;
    var S = f('T:batp'), E = f('T:batm');
    var short = S === E;
    res.short = short;

    var wireNets = new Set();
    for (i = 0; i < (state.wires || []).length; i++) wireNets.add(f('W:' + i));
    function attached(tid) { return wireNets.has(f('T:' + tid)); }

    var ledEdges = edgeList(state, real.uf, leds);
    var paths = short ? [] : simplePaths(ledEdges, S, E);
    res.paths = paths.map(function (p) { return p.map(function (e) { return e.id; }); });
    paths.forEach(function (p) { p.forEach(function (e) { res.lit[e.id] = true; }); });

    // 전류 경로 그리기 + 점등된 전선 모으기
    var tripWires = new Set();
    if (short) {
      var sr = polyBetween(state, swStates, T, 'batp', 'batm', tripWires);
      res.shortRoute = sr;
    } else {
      paths.forEach(function (p) {
        var poly = [];
        var curTid = 'batp';
        function push(arr) {
          if (!arr) return;
          for (var q = 0; q < arr.length; q++) {
            var last = poly[poly.length - 1];
            if (!last || dist(last, arr[q]) > 0.5) poly.push({ x: arr[q].x, y: arr[q].y });
          }
        }
        p.forEach(function (e) {
          push(polyBetween(state, swStates, T, curTid, e.id + 'p', tripWires));
          // LED 몸통을 지나 − 단자로
          var c = state.comps[e.id];
          push([T[e.id + 'p'], { x: c.x * LW, y: c.y * LH }, T[e.id + 'm']]);
          curTid = e.id + 'm';
        });
        push(polyBetween(state, swStates, T, curTid, 'batm', tripWires));
        res.routes.push({ leds: p.map(function (e) { return e.id; }), pts: poly });
      });
    }
    res.energizedWires = Array.from(tripWires);
    res.shortWires = short ? res.energizedWires.slice() : [];
    res.litIds = leds.filter(function (id) { return res.lit[id]; });

    // ---- 설계 의도(모든 스위치를 닫았을 때의 그래프)로 고장 원인과 회로 형태 판단 ----
    var allClosed = {};
    sws.forEach(function (s) { allClosed[s] = true; });
    var rel = buildUF(state, allClosed);
    var r = rel.uf.find.bind(rel.uf);
    var Sr = r('T:batp'), Er = r('T:batm');
    var relEdges = edgeList(state, rel.uf, leds);
    var relPaths = Sr === Er ? [] : simplePaths(relEdges, Sr, Er);

    // 회로 형태: 방향을 무시하고(전지 +/− 쪽에서 LED가 어느 쪽에 있어도) 경로 구조로 판단
    (function topology() {
      if (Sr === Er) return;
      var bi = [];
      relEdges.forEach(function (e) {
        bi.push({ id: e.id, u: e.u, v: e.v });
        bi.push({ id: e.id, u: e.v, v: e.u });
      });
      var bp = simplePaths(bi, Sr, Er, 300);
      var involved = new Set();
      bp.forEach(function (p) { p.forEach(function (e) { involved.add(e.id); }); });
      if (!involved.size) return;
      var inv = Array.from(involved);
      if (leds.length === 1 || inv.length === 1) { res.topology = 'single'; return; }
      var hasSeries = bp.some(function (p) {
        var s = new Set(); p.forEach(function (e) { s.add(e.id); });
        return s.size >= 2;
      });
      var parallel = false;
      for (var a = 0; a < inv.length && !parallel; a++) {
        for (var b = a + 1; b < inv.length; b++) {
          var both = bp.some(function (p) {
            var hasA = false, hasB = false;
            p.forEach(function (e) { if (e.id === inv[a]) hasA = true; if (e.id === inv[b]) hasB = true; });
            return hasA && hasB;
          });
          if (!both) { parallel = true; break; }
        }
      }
      if (hasSeries && parallel) res.topology = 'mixed';
      else if (parallel) res.topology = 'parallel';
      else if (hasSeries) res.topology = 'series';
      else res.topology = 'single';
    })();
    res.topologyName = TOPO_NAME[res.topology] || '';

    // ---- LED 별 진단 ----
    var swNum = function (s) { return s === 'sw1' ? 1 : 2; };
    var ledNum = function (id) { return id === 'led1' ? 1 : 2; };
    var josa = function (n, kind) { // 1(일)은 받침 있음, 2(이)는 받침 없음
      if (kind === 'obj') return n === 1 ? '을' : '를';     // 을/를
      if (kind === 'subj') return n === 1 ? '이' : '가';    // 이/가
      return '';
    };
    leds.forEach(function (id) {
      if (res.lit[id] || short) return;
      var e = ledEdges.filter(function (x) { return x.id === id; })[0];
      var n = ledNum(id);
      var issue = null;
      // 1) LED 양 끝이 같은 전선에 붙음 (LED가 건너뛰어짐)
      if (e.u === e.v) {
        issue = { kind: 'shorted', text: 'LED ' + n + '의 + 와 − 가 같은 전선에 닿아 있어요 — 전선이 LED ' + n + josa(n, 'obj') + ' 건너뛰지 않게 다시 이어 보세요.' };
      }
      // 2) 극성 반대
      if (!issue && Sr !== Er) {
        var revEdges = relEdges.map(function (x) {
          return x.id === id ? { id: x.id, u: x.v, v: x.u } : x;
        });
        var rp = simplePaths(revEdges, Sr, Er);
        if (rp.some(function (p) { return p.some(function (x) { return x.id === id; }); })) {
          issue = { kind: 'reversed', text: 'LED ' + n + ' 극성이 반대로 연결됐어요 — LED ' + n + josa(n, 'obj') + ' 고르고 \'극성 반전\'을 눌러 보세요.' };
        }
      }
      // 3) 열린 스위치
      if (!issue && relPaths.some(function (p) { return p.some(function (x) { return x.id === id; }); })) {
        var openList = sws.filter(function (s) { return !swStates[s]; });
        var blamed = null;
        for (k = 0; k < openList.length && !blamed; k++) {
          var st = {};
          sws.forEach(function (s) { st[s] = swStates[s] || s === openList[k]; });
          var bu = buildUF(state, st).uf;
          var ce = edgeList(state, bu, leds);
          var cp = simplePaths(ce, bu.find('T:batp'), bu.find('T:batm'));
          if (cp.some(function (p) { return p.some(function (x) { return x.id === id; }); })) blamed = openList[k];
        }
        if (blamed) {
          var bn = swNum(blamed);
          issue = { kind: 'switch-open', sw: blamed, text: '스위치 ' + bn + josa(bn, 'subj') + ' 열려 있어요 — 화면의 스위치 ' + bn + josa(bn, 'obj') + ' 눌러 켜 보세요.' };
        } else if (openList.length) {
          issue = { kind: 'switch-open', text: '스위치 ' + openList.map(swNum).join(', ') + josa(swNum(openList[0]), 'subj') + ' 열려 있어요 — 스위치를 눌러 켜 보세요.' };
        } else {
          issue = { kind: 'blocked', text: 'LED ' + n + '도 함께 꺼져 있어요 — 다른 LED의 연결이나 극성을 먼저 고쳐 보세요.' };
        }
      }
      // 3-b) 다른 LED의 극성이 반대라서 함께 꺼진 경우
      if (!issue && Sr !== Er) {
        for (var q2 = 0; q2 < leds.length && !issue; q2++) {
          var other = leds[q2];
          if (other === id) continue;
          var revOther = relEdges.map(function (x) {
            return x.id === other ? { id: x.id, u: x.v, v: x.u } : x;
          });
          var op = simplePaths(revOther, Sr, Er);
          if (op.some(function (p) { return p.some(function (x) { return x.id === id; }); })) {
            var on = ledNum(other);
            issue = { kind: 'blocked', text: 'LED ' + n + '도 함께 꺼져 있어요 — LED ' + on + josa(on, 'obj') + ' 먼저 확인해 보세요.' };
          }
        }
      }
      // 4) 연결 안 됨
      if (!issue) {
        var pa = attached(id + 'p'), ma = attached(id + 'm');
        if (!pa && !ma) {
          issue = { kind: 'unconnected', text: 'LED ' + n + ' 가지가 아직 안 연결됐어요 — LED ' + n + '의 + 와 − 끝에서 전지까지 전선을 이어 주세요.' };
        } else if (!pa) {
          issue = { kind: 'unconnected', text: 'LED ' + n + '의 + 쪽에 전선이 아직 안 닿았어요 — + 표시 끝에서 전지(+) 쪽으로 전선을 이어 보세요.' };
        } else if (!ma) {
          issue = { kind: 'unconnected', text: 'LED ' + n + '의 − 쪽에 전선이 아직 안 닿았어요 — − 표시 끝에서 전지(−) 쪽으로 전선을 이어 보세요.' };
        } else {
          issue = { kind: 'unconnected', text: 'LED ' + n + ' 가지가 아직 안 연결됐어요 — LED ' + n + '의 + 와 − 에서 전지(+)·(−)까지 전선이 이어져야 해요.' };
        }
      }
      res.issues[id] = issue;
    });

    // ---- 메시지 ----
    var litIds = leds.filter(function (id) { return res.lit[id]; });
    res.allLit = !short && leds.length > 0 && litIds.length === leds.length;
    res.someLit = !short && litIds.length > 0 && litIds.length < leds.length;
    var seenMsg = new Set();
    function addMsg(kind, text) {
      if (seenMsg.has(text)) return;
      seenMsg.add(text);
      res.messages.push({ kind: kind, text: text });
    }

    if (short) {
      addMsg('err', '합선(단락) 위험! 전지(+)와 (−)가 전선만으로 바로 이어져 있어요. LED를 거치지 않고 전지 양쪽이 만나면 전지가 뜨거워질 수 있어요.');
    } else {
      if (!(state.wires || []).length) {
        addMsg('warn', '아직 전선이 없어요 — 부품을 놓고 구리테이프(전선)로 이어 보세요.');
      }
      leds.forEach(function (id) {
        if (res.issues[id]) addMsg('err', res.issues[id].text);
      });
      if (!litIds.length && (state.wires || []).length) {
        if (!attached('batp')) addMsg('warn', '전지(+)에 전선이 아직 안 닿았어요 — 전지의 + 끝에서 전선을 이어 보세요.');
        if (!attached('batm')) addMsg('warn', '전지(−)에 전선이 아직 안 닿았어요 — 전지의 − 끝에서 전선을 이어 보세요.');
      }
    }

    if (res.allLit) {
      if (res.topology === 'single') res.summary = '전지(+)에서 나온 전류가 LED 하나를 지나 전지(−)로 돌아가는 길이 만들어졌어요.';
      else if (res.topology === 'series') res.summary = '전지(+)에서 나온 전류가 LED 두 개를 차례로 지나 전지(−)로 돌아가요. 같은 길 위에 직렬로 이어져 있어요.';
      else if (res.topology === 'parallel') res.summary = '전류가 두 갈래 길로 나뉘어 LED를 하나씩 지나요. 한쪽 길이 끊겨도 다른 쪽 LED는 계속 켜져요.';
      else if (res.topology === 'mixed') res.summary = '직렬과 병렬이 섞여 있어요 — 전류가 갈라졌다 다시 합쳐져요.';
      else res.summary = '전지(+)에서 나온 전류가 전지(−)로 돌아가는 길이 만들어졌어요.';
    }
    return res;
  }

  /* ---------------- 도안 예시 (3면 회로면, 논리 좌표 1000×1280) ---------------- */
  function P(x, y) { return { x: x, y: y }; }
  var TEMPLATES = [
    {
      id: 'basic', label: '기본 (전구1·스위치1)', short: '기본',
      ledCount: 1, swCount: 1,
      comps: {
        led1: { x: 0.500, y: 0.234, rot: 0, rev: false },
        sw1: { x: 0.500, y: 0.500, rot: 0 },
        battery: { x: 0.500, y: 0.781, rot: 0, rev: false }
      },
      wires: [
        [P(600, 1000), P(880, 1000), P(880, 300), P(617, 300)],
        [P(383, 300), P(120, 300), P(120, 640), P(400, 640)],
        [P(600, 640), P(600, 800), P(400, 800), P(400, 1000)]
      ]
    },
    {
      id: 'series', label: '직렬 (전구2·스위치1)', short: '직렬',
      ledCount: 2, swCount: 1,
      comps: {
        led1: { x: 0.500, y: 0.164, rot: 0, rev: false },
        led2: { x: 0.500, y: 0.4375, rot: 0, rev: false },
        sw1: { x: 0.500, y: 0.648, rot: 0 },
        battery: { x: 0.500, y: 0.883, rot: 0, rev: false }
      },
      wires: [
        [P(600, 1130), P(925, 1130), P(925, 110), P(617, 110), P(617, 210)],
        [P(383, 210), P(170, 210), P(170, 410), P(830, 410), P(830, 560), P(617, 560)],
        [P(383, 560), P(110, 560), P(110, 830), P(400, 830)],
        [P(600, 830), P(600, 980), P(400, 980), P(400, 1130)]
      ]
    },
    {
      id: 'parallel', label: '병렬 (전구2·스위치1)', short: '병렬',
      ledCount: 2, swCount: 1,
      comps: {
        led1: { x: 0.500, y: 0.234, rot: 0, rev: false },
        led2: { x: 0.500, y: 0.469, rot: 0, rev: false },
        sw1: { x: 0.700, y: 0.742, rot: 0 },
        battery: { x: 0.500, y: 0.898, rot: 0, rev: false }
      },
      wires: [
        [P(600, 1150), P(600, 950)],
        [P(800, 950), P(920, 950), P(920, 300), P(617, 300)],
        [P(617, 600), P(920, 600)],
        [P(383, 300), P(90, 300), P(90, 1150), P(400, 1150)],
        [P(383, 600), P(90, 600)]
      ]
    },
    {
      id: 'parallel2', label: '병렬 (전구2·스위치2)', short: '병렬·스위치2',
      ledCount: 2, swCount: 2,
      comps: {
        led1: { x: 0.300, y: 0.344, rot: 90, rev: false },
        led2: { x: 0.700, y: 0.344, rot: 90, rev: false },
        sw1: { x: 0.300, y: 0.617, rot: 90 },
        sw2: { x: 0.700, y: 0.617, rot: 90 },
        battery: { x: 0.500, y: 0.898, rot: 0, rev: false }
      },
      wires: [
        [P(230, 180), P(770, 180)],
        [P(230, 1000), P(770, 1000)],
        [P(600, 1150), P(600, 1000)],
        [P(400, 1150), P(60, 1150), P(60, 180), P(230, 180)],
        [P(300, 323), P(300, 180)],
        [P(300, 557), P(300, 690)],
        [P(300, 890), P(300, 1000)],
        [P(700, 323), P(700, 180)],
        [P(700, 557), P(700, 690)],
        [P(700, 890), P(700, 1000)]
      ]
    }
  ];

  function templateHoles(tpl) {
    var h = {};
    ['led1', 'led2', 'sw1', 'sw2'].forEach(function (id) {
      if (tpl.comps[id]) h[id] = { x: tpl.comps[id].x, y: tpl.comps[id].y };
    });
    return h;
  }

  root.PaperCircuit = {
    LW: LW, LH: LH, TERM_TOL: TERM_TOL, WIRE_TOL: WIRE_TOL,
    LED_TX: LED_TX, SW_TX: SW_TX, BAT_TX: BAT_TX,
    compIds: compIds, angleOf: angleOf, terminals: terminals,
    dist: dist, pointSeg: pointSeg, polysTouch: polysTouch, segSeg: segSeg,
    validate: validate, TEMPLATES: TEMPLATES, templateHoles: templateHoles,
    TOPO_NAME: TOPO_NAME
  };
})(typeof window !== 'undefined' ? window : globalThis);

/*
 * 종이회로 도안 — 앱 (5단계 마법사 · 3D 3단 접기 카드 · 표지 그리기 · 회로 설계)
 */
(function () {
  'use strict';
  var C = window.PaperCircuit;
  var R = window.PaperRender;
  function $(id) { return document.getElementById(id); }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  var PAPERS = [
    { name: '검정 도화지', color: '#1c1e22' },
    { name: '크림', color: '#f5efe2' },
    { name: '네이비', color: '#1e2c45' },
    { name: '딥그린', color: '#21382f' }
  ];
  var PEN_DARK = [
    { id: 'white', name: '흰색 펜', color: '#f7f3ea' },
    { id: 'yellow', name: '노랑 펜', color: '#ffd45e' },
    { id: 'pink', name: '분홍 펜', color: '#ff9db8' },
    { id: 'mint', name: '민트 펜', color: '#8fe6c6' }
  ];
  var PEN_LIGHT = [
    { id: 'black', name: '검정 펜', color: '#2a2622' },
    { id: 'orange', name: '주황 펜', color: '#e46b2a' },
    { id: 'blue', name: '파랑 펜', color: '#3b78d8' },
    { id: 'red', name: '빨강 펜', color: '#d9453f' }
  ];

  var state = {
    step: 1,
    paper: '#1c1e22',
    ledCount: 1,
    swCount: 1,
    holes: {},
    comps: {},
    wires: [],
    coverStrokes: [],
    letterStrokes: [],
    letterText: '',
    folds: { L: 1, R: 1 },
    translucent: false,
    simSwitch: { sw1: true, sw2: true },
    selected: null,
    simActive: false,
    sim: null,
    tool: { draw: true, eraser: false, penColor: null, wire: true, doodle: false },
    liveWire: null,
    liveStroke: null,
    liveLetter: null
  };

  function resetLayoutDefaults(keepWires) {
    if (!keepWires) state.wires = [];
    state.comps = {
      led1: { x: 0.5, y: 0.30, rot: 0, rev: false },
      led2: { x: 0.70, y: 0.30, rot: 0, rev: false },
      sw1: { x: 0.5, y: 0.74, rot: 0 },
      sw2: { x: 0.70, y: 0.74, rot: 0 },
      battery: { x: 0.5, y: 0.90, rot: 0, rev: false }
    };
    state.holes.led1 = { x: 0.5, y: 0.30 };
    state.holes.led2 = { x: 0.70, y: 0.30 };
    state.holes.sw1 = { x: 0.5, y: 0.74 };
    state.holes.sw2 = { x: 0.70, y: 0.74 };
    applyCountDefaults('led');
    applyCountDefaults('sw');
  }

  function applyCountDefaults(kind) {
    if (kind === 'led') {
      if (state.ledCount === 1) setHolePos('led1', 0.5, 0.30);
      else { setHolePos('led1', 0.30, 0.30); setHolePos('led2', 0.70, 0.30); }
    } else {
      if (state.swCount === 1) setHolePos('sw1', 0.5, 0.74);
      else { setHolePos('sw1', 0.30, 0.74); setHolePos('sw2', 0.70, 0.74); }
    }
  }
  function setHolePos(id, x, y) {
    state.holes[id] = { x: x, y: y };
    var c = state.comps[id];
    if (c) { c.x = x; c.y = y; }
  }

  /* ------------------------------- 캔버스 ------------------------------- */
  var cv1 = $('cv1'), cv3 = $('cv3'), cv5 = $('cv5');
  var face1 = $('face1'), face3 = $('face3'), face5 = $('face5');
  var card = $('card'), stage = $('stage');
  var scale = 0.9; // 900×1152 캔버스 / 1000×1280 논리 좌표

  function applyTheme() {
    stage.style.setProperty('--paper', state.paper);
    stage.style.setProperty('--ink', R.inkOf(state.paper));
    var dark = R.isDark(state.paper);
    stage.style.setProperty('--tag-bg', dark ? 'rgba(255,255,255,0.14)' : 'rgba(255,255,255,0.72)');
    stage.style.setProperty('--tag-ink', dark ? '#efe9dc' : '#4a4338');
    stage.style.setProperty('--sheet-shadow', dark ? '0 3px 10px rgba(0,0,0,.35)' : '0 3px 10px rgba(40,30,15,.16)');
  }

  function renderCover() {
    var ctx = cv1.getContext('2d');
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    var strokes = state.coverStrokes.slice();
    if (state.liveStroke) strokes.push(state.liveStroke);
    R.drawCover(ctx, {
      paper: state.paper, ledCount: state.ledCount, swCount: state.swCount,
      holes: state.holes, coverStrokes: strokes
    }, { holes: state.step !== 2 });
  }

  function renderInner(time) {
    var ctx = cv3.getContext('2d');
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    R.drawInner(ctx, state, {
      sim: state.sim, simActive: state.simActive,
      selected: state.selected, time: time || 0, liveWire: state.liveWire
    });
  }

  function renderLetter() {
    var ctx = cv5.getContext('2d');
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    var strokes = state.letterStrokes.slice();
    if (state.liveLetter) strokes.push(state.liveLetter);
    R.drawLetter(ctx, {
      paper: state.paper, letterStrokes: strokes, letterText: state.letterText
    }, { text: false });
  }

  function renderLetterDom() {
    var el = $('letterText');
    var txt = (state.letterText || '').trim();
    if (txt) el.textContent = state.letterText;
    else el.innerHTML = '<span class="ph">여기에 편지를 써요</span>';
  }

  function refreshAll() {
    applyTheme();
    positionHoles();
    renderCover();
    renderInner(state.simActive ? performance.now() : 0);
    renderLetter();
    renderLetterDom();
    $('tag3').style.display = (state.step === 4 && state.wires.length > 0) ? 'none' : '';
    $('undoCover').disabled = state.coverStrokes.length === 0;
    $('undoWire').disabled = state.wires.length === 0;
  }

  /* --------------------------- 3D 접기 / 보기 --------------------------- */
  function applyFolds() {
    card.style.setProperty('--foldL', (state.folds.L * 180) + 'deg');
    card.style.setProperty('--foldR', (state.folds.R * 180) + 'deg');
  }
  function applyTranslucent() {
    card.classList.toggle('translucent', !!state.translucent);
    document.querySelectorAll('.viewctl .trans').forEach(function (b) {
      b.classList.toggle('on', !!state.translucent);
      b.textContent = state.translucent ? '불투명 (표지만)' : '반투명 (뒤쪽 보기)';
    });
  }
  function foldValText(v) { return v > 0.985 ? '접힘' : (v < 0.015 ? '펼침' : '반쯤'); }
  function syncViewUI() {
    document.querySelectorAll('.viewctl').forEach(function (el) {
      var single = el.querySelector('input[data-role="fold"]');
      if (single) single.value = String(Math.round(((state.folds.L + state.folds.R) / 2) * 100) / 100);
      var fl = el.querySelector('input[data-role="foldL"]');
      var fr = el.querySelector('input[data-role="foldR"]');
      if (fl) { fl.value = String(state.folds.L); }
      if (fr) { fr.value = String(state.folds.R); }
      var vl = el.querySelector('[data-role="valL"]');
      var vr = el.querySelector('[data-role="valR"]');
      if (vl) vl.textContent = foldValText(state.folds.L);
      if (vr) vr.textContent = foldValText(state.folds.R);
      var mode = null;
      var L = state.folds.L, Rr = state.folds.R;
      if (L < 0.02 && Rr < 0.02) mode = 'open';
      else if (L > 0.98 && Rr > 0.98) mode = 'closed';
      else if (Math.abs(L - 0.42) < 0.06 && Math.abs(Rr - 0.42) < 0.06) mode = 'half';
      else if (L < 0.02 && Rr > 0.98) mode = 'letter';
      el.querySelectorAll('.quick button').forEach(function (b) {
        b.classList.toggle('on', b.dataset.view === mode);
      });
    });
    applyFolds();
  }

  function setFolds(L, Rr, smooth) {
    state.folds.L = L; state.folds.R = Rr;
    if (smooth) {
      card.classList.add('smooth');
      clearTimeout(setFolds._t);
      setFolds._t = setTimeout(function () { card.classList.remove('smooth'); }, 460);
    } else {
      card.classList.remove('smooth');
    }
    syncViewUI();
    updateCaption();
    scheduleLayout();
  }

  function buildViewCtl(el, dual) {
    if (!dual) {
      el.innerHTML =
        '<div class="foldrow"><span class="fl">펼침</span>' +
        '<input type="range" min="0" max="1" step="0.01" value="1" data-role="fold" aria-label="접기 정도">' +
        '<span class="fl">접힘</span></div>' +
        '<div class="quick">' +
        '<button type="button" data-view="open">펼쳐서 위치 보기</button>' +
        '<button type="button" data-view="half">반접기 (ㄷ자)</button>' +
        '<button type="button" data-view="closed">접힌 상태 (표지)</button>' +
        '</div>' +
        '<button type="button" class="trans" data-role="trans">반투명 (뒤쪽 보기)</button>';
    } else {
      el.innerHTML =
        '<div class="foldrow"><span class="fl">왼쪽 (1·2면)</span>' +
        '<input type="range" min="0" max="1" step="0.01" value="0" data-role="foldL" aria-label="왼쪽 접기">' +
        '<span class="fl end" data-role="valL">펼침</span></div>' +
        '<div class="foldrow"><span class="fl">오른쪽 (4·5면)</span>' +
        '<input type="range" min="0" max="1" step="0.01" value="1" data-role="foldR" aria-label="오른쪽 접기">' +
        '<span class="fl end" data-role="valR">접힘</span></div>' +
        '<div class="quick quick4">' +
        '<button type="button" data-view="open">펼쳐서 위치 보기</button>' +
        '<button type="button" data-view="letter">편지 보기 (5면)</button>' +
        '<button type="button" data-view="half">반접기 (ㄷ자)</button>' +
        '<button type="button" data-view="closed">접힌 상태 (표지)</button>' +
        '</div>' +
        '<button type="button" class="trans" data-role="trans">반투명 (뒤쪽 보기)</button>';
    }
    el.addEventListener('input', function (e) {
      var role = e.target.dataset.role;
      var v = parseFloat(e.target.value);
      if (role === 'fold') setFolds(v, v, false);
      else if (role === 'foldL') setFolds(v, state.folds.R, false);
      else if (role === 'foldR') setFolds(state.folds.L, v, false);
    });
    el.addEventListener('click', function (e) {
      var b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.view) {
        var v = b.dataset.view;
        if (v === 'open') setFolds(0, 0, true);
        else if (v === 'closed') setFolds(1, 1, true);
        else if (v === 'half') setFolds(0.42, 0.42, true);
        else if (v === 'letter') setFolds(0, 1, true);
      } else if (b.dataset.role === 'trans') {
        state.translucent = !state.translucent;
        applyTranslucent();
      }
    });
  }

  /* ------------------------------- 레이아웃 ------------------------------- */
  var layoutQueued = false;
  function scheduleLayout() {
    if (layoutQueued) return;
    layoutQueued = true;
    requestAnimationFrame(function () { layoutQueued = false; layout(); });
  }

  function layout() {
    var sheet = $('sheet');
    var banner = $('resultBanner');
    document.documentElement.style.setProperty('--wizH', $('wizard').offsetHeight + 'px');
    var sr = stage.getBoundingClientRect();
    var left = sr.left + 5, right = sr.right - 5, bottom = sr.bottom - 2;
    var desktop = window.innerWidth >= 1024;
    var pr = sheet.getBoundingClientRect();
    if (pr.width > 0 && pr.height > 0) {
      if (desktop) {
        right = Math.min(right, pr.left - 6);
      } else if (!sheet.classList.contains('collapsed')) {
        bottom = Math.min(bottom, pr.top - 4);
      }
    }
    var top = sr.top + 4;
    if (!banner.hidden) {
      // 배너는 카드가 놓이는 영역의 가운데로 맞추고, 배너 높이는 보여 준 뒤 가장 컸던 높이로 고정해
      // 스위치를 누를 때마다 카드가 위아래로 튀지 않게 한다.
      banner.style.left = (((left + right) / 2) - sr.left) + 'px';
      banner.style.width = Math.max(240, Math.min(640, right - left - 4)) + 'px';
      var bh = banner.getBoundingClientRect().height;
      if (!banner._reserved || bh > banner._reserved) banner._reserved = bh;
      top = Math.max(top, sr.top + 8 + banner._reserved + 6);
    } else {
      banner._reserved = 0;
      var cap = $('caption');
      top = Math.max(top, cap.getBoundingClientRect().bottom + 2);
    }
    var uw = Math.max(120, right - left);
    var uh = Math.max(120, bottom - top);
    var g = function (t) { return (1 + Math.cos(t)) / 2; };
    var gL = g(state.folds.L * Math.PI), gR = g(state.folds.R * Math.PI);
    var ext = 1 + gL + gR;
    var W = Math.min((uw - 8) / ext, (uh - 8) / 1.28, state.step <= 3 ? 430 : 360);
    W = Math.max(80, W);
    var H = W * 1.28;
    card.style.setProperty('--pw', W + 'px');
    card.style.setProperty('--ph', H + 'px');
    // 펼친 날개 쪽으로 무게가 쏠리므로, 보이는 카드 전체(펼친 날개 포함)의 가운데를 맞춤
    var cxm = ((left + right) / 2) + (gL - gR) * W / 2;
    card.style.setProperty('--cx', (cxm - sr.left) + 'px');
    card.style.setProperty('--cy', (((top + bottom) / 2) - sr.top) + 'px');
  }

  /* ------------------------------ 결과 배너 ------------------------------ */
  function renderBanner(res) {
    var el = $('resultBanner');
    var leds = C.compIds(state).leds;
    var litIds = leds.filter(function (id) { return res.lit[id]; });
    var litNames = litIds.map(function (id) { return id === 'led1' ? 'LED 1' : 'LED 2'; });
    var sws = C.compIds(state).sws;
    var tone, icon, title, lines = [];
    if (res.short) {
      tone = 'bad'; icon = 'i-warn'; title = '합선(단락) 위험!';
      lines = res.messages.map(function (m) { return m.text; });
    } else if (res.allLit) {
      tone = 'ok'; icon = 'i-check';
      title = (res.topologyName || '회로') + ' · 전구 ' + leds.length + '개 모두 켜졌어요!';
      lines.push(res.summary);
      if (sws.length) lines.push('스위치를 눌러 켜고 끌 수 있어요.');
    } else if (litIds.length) {
      tone = 'warn'; icon = 'i-bolt';
      title = '일부만 켜졌어요 · ' + litNames.join(', ') + ' 켜짐';
      lines = res.messages.map(function (m) { return m.text; });
    } else {
      tone = 'bad'; icon = 'i-warn';
      title = '아직 켜지지 않았어요';
      lines = res.messages.map(function (m) { return m.text; });
    }
    var html = '<div class="rb-head"><span class="rb-ic"><svg aria-hidden="true"><use href="#' + icon + '"/></svg></span>' +
      '<strong>' + esc(title) + '</strong>' +
      '<button type="button" class="rb-x" id="bannerClose" aria-label="결과 닫기"><svg aria-hidden="true"><use href="#i-x"/></svg></button></div>';
    if (lines.length) {
      html += '<ul class="rb-lines">' + lines.map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('') + '</ul>';
    }
    el.innerHTML = html;
    el.className = 'result tone-' + tone;
    el.hidden = false;
    stage.classList.add('has-result');
    document.body.classList.add('sim-on');
    $('bannerClose').addEventListener('click', function () { hideBanner(); });
    scheduleLayout();
  }

  function hideBanner() {
    var el = $('resultBanner');
    el.hidden = true;
    el.innerHTML = '';
    stage.classList.remove('has-result');
    document.body.classList.remove('sim-on');
    state.simActive = false;
    state.sim = null;
    stopAnim();
    scheduleLayout();
  }

  /* ------------------------------ 점검 / 애니메이션 ------------------------------ */
  var animId = 0;
  function animLoop(now) { renderInner(now); animId = requestAnimationFrame(animLoop); }
  function startAnim() { if (!animId) animId = requestAnimationFrame(animLoop); }
  function stopAnim() { if (animId) cancelAnimationFrame(animId); animId = 0; }

  function runValidate() {
    state.sim = C.validate(state);
    state.simActive = true;
    renderBanner(state.sim);
    renderInner(performance.now());
    startAnim();
    syncCompButtons();
  }

  function afterCircuitEdit() {
    if (state.simActive) runValidate();
    else renderInner(0);
    syncCompButtons();
    $('undoWire').disabled = state.wires.length === 0;
  }

  /* ------------------------------ 컴포넌트 버튼 ------------------------------ */
  function buildCompBtns() {
    var box = $('compBtns');
    box.innerHTML = '';
    var ids = C.compIds(state);
    var list = [{ id: 'battery', label: '전지 (+/−)' }];
    ids.leds.forEach(function (id) { list.push({ id: id, label: '전구 ' + (id === 'led1' ? 1 : 2) }); });
    ids.sws.forEach(function (id) { list.push({ id: id, label: '스위치 ' + (id === 'sw1' ? 1 : 2) }); });
    list.forEach(function (it) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'tbtn cbtn';
      b.dataset.comp = it.id;
      b.textContent = it.label;
      b.addEventListener('click', function () {
        selectComp(state.selected === it.id ? null : it.id);
      });
      box.appendChild(b);
    });
    syncCompButtons();
  }
  function selectComp(id) {
    state.selected = id;
    syncCompButtons();
    renderInner(state.simActive ? performance.now() : 0);
  }
  function syncCompButtons() {
    document.querySelectorAll('.cbtn').forEach(function (b) {
      b.classList.toggle('sel', b.dataset.comp === state.selected);
    });
    var rev = $('revBtn'), rot = $('rotBtn');
    var sel = state.selected;
    if (rev) rev.disabled = !sel || sel.indexOf('sw') === 0;
    if (rot) rot.disabled = !sel;
  }

  /* ------------------------------ 템플릿 ------------------------------ */
  function buildTemplates() {
    var box = $('tplList');
    box.innerHTML = '';
    C.TEMPLATES.forEach(function (t) {
      var b = document.createElement('button');
      b.type = 'button';
      b.textContent = t.label;
      b.dataset.tpl = t.id;
      b.addEventListener('click', function () {
        applyTemplate(t);
        box.hidden = true;
        $('tplBtn').classList.remove('on');
      });
      box.appendChild(b);
    });
  }
  function applyTemplate(t) {
    state.ledCount = t.ledCount;
    state.swCount = t.swCount;
    state.comps = JSON.parse(JSON.stringify(t.comps));
    // 없는 부품에 기본값도 채워 둔다 (나중에 개수를 늘릴 때)
    if (!state.comps.led2) state.comps.led2 = { x: 0.70, y: 0.30, rot: 0, rev: false };
    if (!state.comps.sw2) state.comps.sw2 = { x: 0.70, y: 0.74, rot: 0 };
    state.holes = C.templateHoles(t);
    state.wires = t.wires.map(function (pts) { return { pts: pts.map(function (p) { return { x: p.x, y: p.y }; }) }; });
    state.simSwitch = { sw1: true, sw2: true };
    state.selected = null;
    state.tool.wire = true;
    $('wireToggle').classList.add('on');
    buildCompBtns();
    buildHoles();
    refreshAll();
    layout();
    if (state.simActive) runValidate();
  }

  /* ------------------------------ 1단계 : 종이색·부품 수 ------------------------------ */
  function buildPaperChips() {
    var box = $('paperChips');
    box.innerHTML = '';
    PAPERS.forEach(function (p) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'paper-chip' + (state.paper === p.color ? ' sel' : '');
      b.dataset.color = p.color;
      b.innerHTML = '<span class="swatch" style="background:' + p.color + '"></span><span>' + esc(p.name) + '</span>';
      b.addEventListener('click', function () {
        if (state.paper === p.color) return;
        state.paper = p.color;
        state.tool.penColor = null;
        buildPaperChips();
        buildPenChips();
        refreshAll();
      });
      box.appendChild(b);
    });
  }

  function syncCountsUI() {
    $('ledNum').textContent = String(state.ledCount);
    $('swNum').textContent = String(state.swCount);
    document.querySelectorAll('.rbtn').forEach(function (b) {
      var kind = b.dataset.count;
      var cur = kind === 'led' ? state.ledCount : state.swCount;
      var d = parseInt(b.dataset.d, 10);
      b.disabled = (d < 0 && cur <= 1) || (d > 0 && cur >= 2);
    });
  }

  /* ------------------------------ 2단계 : 구멍 자리 ------------------------------ */
  function buildHoles() {
    var box = $('holes');
    box.innerHTML = '';
    var ids = C.compIds(state);
    function mk(id, kind, num) {
      var d = document.createElement('div');
      d.className = 'hole ' + kind;
      d.dataset.id = id;
      d.innerHTML = '<svg aria-hidden="true"><use href="#' + (kind === 'led' ? 'i-bulb' : 'i-switch') + '"/></svg><b>' + num + '</b>';
      d.addEventListener('pointerdown', onHoleDown);
      box.appendChild(d);
    }
    ids.leds.forEach(function (id) { mk(id, 'led', id === 'led1' ? '1' : '2'); });
    ids.sws.forEach(function (id) { mk(id, 'sw', id === 'sw1' ? '1' : '2'); });
    positionHoles();
  }
  function positionHoles() {
    document.querySelectorAll('.hole').forEach(function (el) {
      var h = state.holes[el.dataset.id];
      if (!h) return;
      el.style.left = (h.x * 100) + '%';
      el.style.top = (h.y * 100) + '%';
    });
  }

  var holeDrag = null;
  function onHoleDown(e) {
    if (state.step !== 2) return;
    if (state.folds.L < 0.97) return;   // 표지가 접혀 있을 때만 옮길 수 있다
    e.preventDefault();
    e.stopPropagation();
    var el = e.currentTarget;
    holeDrag = { id: el.dataset.id, el: el };
    el.classList.add('dragging');
    try { el.setPointerCapture(e.pointerId); } catch (_) {}
  }
  function onHoleMove(e) {
    if (!holeDrag) return;
    var r = face1.getBoundingClientRect();
    var x = clamp((e.clientX - r.left) / r.width, 0.09, 0.91);
    var y = clamp((e.clientY - r.top) / r.height, 0.08, 0.92);
    state.holes[holeDrag.id] = { x: x, y: y };
    var c = state.comps[holeDrag.id];
    if (c) { c.x = x; c.y = y; }
    positionHoles();
    renderInner(state.simActive ? performance.now() : 0);
    renderCover();
  }
  function onHoleUp() {
    if (!holeDrag) return;
    holeDrag.el.classList.remove('dragging');
    holeDrag = null;
  }

  /* ------------------------------ 3단계 : 표지 그리기 ------------------------------ */
  function penList() { return R.isDark(state.paper) ? PEN_DARK : PEN_LIGHT; }
  function curPen() {
    var list = penList();
    for (var i = 0; i < list.length; i++) if (list[i].color === state.tool.penColor) return list[i].color;
    return list[0].color;
  }
  function buildPenChips() {
    var box = $('penChips');
    box.innerHTML = '';
    penList().forEach(function (p) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'pen' + (!state.tool.eraser && curPen() === p.color ? ' sel' : '');
      b.style.background = p.color;
      b.title = p.name;
      b.setAttribute('aria-label', p.name);
      b.addEventListener('click', function () {
        state.tool.penColor = p.color;
        state.tool.eraser = false;
        $('eraserBtn').classList.remove('on');
        buildPenChips();
      });
      box.appendChild(b);
    });
  }

  function coverPt(e) {
    var r = face1.getBoundingClientRect();
    return { x: clamp((e.clientX - r.left) / r.width, 0, 1), y: clamp((e.clientY - r.top) / r.height, 0, 1) };
  }

  face1.addEventListener('pointerdown', function (e) {
    if (state.step !== 3) return;
    if (e.target && e.target.closest && e.target.closest('.hole')) return;
    if (!state.tool.draw) return;
    if (state.folds.L < 0.97) return;
    e.preventDefault();
    state.liveStroke = { pts: [coverPt(e)], color: curPen(), w: 26, eraser: state.tool.eraser };
    try { face1.setPointerCapture(e.pointerId); } catch (_) {}
    renderCover();
  });
  face1.addEventListener('pointermove', function (e) {
    if (!state.liveStroke) return;
    var p = coverPt(e);
    var last = state.liveStroke.pts[state.liveStroke.pts.length - 1];
    if (Math.hypot((p.x - last.x) * 1000, (p.y - last.y) * 1280) < 11) return;
    state.liveStroke.pts.push(p);
    renderCover();
  });
  function endCoverStroke() {
    if (!state.liveStroke) return;
    var s = state.liveStroke;
    state.liveStroke = null;
    if (s.pts.length === 1) {
      // 점 찍기
      var p = s.pts[0];
      s.pts.push({ x: p.x + 0.004, y: p.y + 0.003 });
    }
    if (s.eraser) s.color = null;
    state.coverStrokes.push(s);
    renderCover();
    $('undoCover').disabled = state.coverStrokes.length === 0;
  }
  face1.addEventListener('pointerup', endCoverStroke);
  face1.addEventListener('pointercancel', endCoverStroke);

  /* ------------------------------ 4단계 : 회로 설계 ------------------------------ */
  function cpt(e) {
    var r = face3.getBoundingClientRect();
    return { x: (e.clientX - r.left) / r.width * C.LW, y: (e.clientY - r.top) / r.height * C.LH };
  }
  function hitComp(x, y) {
    var ids = C.compIds(state);
    var cands = [{ id: 'battery', r: 160 }];
    ids.leds.forEach(function (id) { cands.push({ id: id, r: 122 }); });
    ids.sws.forEach(function (id) { cands.push({ id: id, r: 124 }); });
    var best = null, bd = Infinity;
    for (var i = 0; i < cands.length; i++) {
      var comp = state.comps[cands[i].id];
      if (!comp) continue;
      var d = Math.hypot(x - comp.x * C.LW, y - comp.y * C.LH);
      if (d <= cands[i].r && d / cands[i].r < bd) { bd = d / cands[i].r; best = cands[i].id; }
    }
    return best;
  }
  function nearestTerminal(p, tol) {
    var T = C.terminals(state);
    var best = null, bd = tol || C.TERM_TOL;
    Object.keys(T).forEach(function (tid) {
      var d = Math.hypot(p.x - T[tid].x, p.y - T[tid].y);
      if (d <= bd) { bd = d; best = { x: T[tid].x, y: T[tid].y, tid: tid }; }
    });
    return best;
  }
  function snapPoint(p) {
    var t = nearestTerminal(p, C.TERM_TOL);
    if (t) return { x: t.x, y: t.y };
    var bw = null, bwd = C.WIRE_TOL;
    state.wires.forEach(function (w) {
      for (var i = 0; i < w.pts.length - 1; i++) {
        var r = C.pointSeg(p, w.pts[i], w.pts[i + 1]);
        if (r.d <= bwd) { bwd = r.d; bw = { x: r.x, y: r.y }; }
      }
    });
    return bw || p;
  }
  function polyLen(pts) {
    var s = 0;
    for (var i = 1; i < pts.length; i++) s += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    return s;
  }
  function simplify(pts) {
    var out = [pts[0]];
    for (var i = 1; i < pts.length; i++) {
      var last = out[out.length - 1];
      if (Math.hypot(pts[i].x - last.x, pts[i].y - last.y) > 3) out.push(pts[i]);
    }
    if (out.length < 3) return out;
    var res = [out[0]];
    for (var k = 1; k < out.length - 1; k++) {
      var a = res[res.length - 1], b = out[k], c = out[k + 1];
      var cross = Math.abs((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x));
      if (cross > 1.5) res.push(b);
    }
    res.push(out[out.length - 1]);
    return res;
  }

  var dragComp = null;
  function circuitActive() { return state.step === 4 && state.folds.L < 0.02 && state.folds.R < 0.02; }

  face3.addEventListener('pointerdown', function (e) {
    if (!circuitActive()) return;
    e.preventDefault();
    var p = cpt(e);
    // 전선 모드에서는 부품 몸통보다 부품 단자(끝점)에서 시작하는 전선을 우선한다
    if (state.tool.wire && nearestTerminal(p, C.TERM_TOL)) {
      var tp = nearestTerminal(p, C.TERM_TOL);
      state.liveWire = { pts: [{ x: tp.x, y: tp.y }] };
      try { face3.setPointerCapture(e.pointerId); } catch (_) {}
      if (state.selected) selectComp(null);
      renderInner(state.simActive ? performance.now() : 0);
      return;
    }
    var hit = hitComp(p.x, p.y);
    if (hit) {
      var comp = state.comps[hit];
      dragComp = { id: hit, sx: e.clientX, sy: e.clientY, moved: false, dx: p.x - comp.x * C.LW, dy: p.y - comp.y * C.LH };
      try { face3.setPointerCapture(e.pointerId); } catch (_) {}
      return;
    }
    if (state.tool.wire) {
      state.liveWire = { pts: [snapPoint(p)] };
      try { face3.setPointerCapture(e.pointerId); } catch (_) {}
      if (state.selected) selectComp(null);
      renderInner(state.simActive ? performance.now() : 0);
    } else if (state.selected) {
      selectComp(null);
    }
  });

  face3.addEventListener('pointermove', function (e) {
    if (dragComp) {
      if (!dragComp.moved && Math.hypot(e.clientX - dragComp.sx, e.clientY - dragComp.sy) < 7) return;
      dragComp.moved = true;
      var p = cpt(e);
      var comp = state.comps[dragComp.id];
      comp.x = clamp((p.x - dragComp.dx) / C.LW, 0.09, 0.91);
      comp.y = clamp((p.y - dragComp.dy) / C.LH, 0.07, 0.93);
      if (dragComp.id !== 'battery') state.holes[dragComp.id] = { x: comp.x, y: comp.y };
      positionHoles();
      renderInner(state.simActive ? performance.now() : 0);
      renderCover();
      return;
    }
    if (state.liveWire) {
      var q = cpt(e);
      var pts = state.liveWire.pts;
      var last = pts[pts.length - 1];
      var dx = q.x - last.x, dy = q.y - last.y;
      var np = { x: q.x, y: q.y };
      if (Math.abs(dx) > Math.abs(dy) * 3) np.y = last.y;
      else if (Math.abs(dy) > Math.abs(dx) * 3) np.x = last.x;
      if (Math.hypot(np.x - last.x, np.y - last.y) < 14) return;
      pts.push(np);
      renderInner(state.simActive ? performance.now() : 0);
    }
  });

  function endCircuitPointer() {
    if (dragComp) {
      var d = dragComp;
      dragComp = null;
      if (!d.moved) {
        if (d.id.indexOf('sw') === 0 && state.simActive) {
          state.simSwitch[d.id] = state.simSwitch[d.id] === false;
          afterCircuitEdit();
        }
        selectComp(d.id);
      } else {
        state.selected = d.id;
        afterCircuitEdit();
      }
      return;
    }
    if (state.liveWire) {
      var pts = state.liveWire.pts;
      state.liveWire = null;
      if (pts.length < 2 || polyLen(pts) < 60) {
        renderInner(state.simActive ? performance.now() : 0);
        return;
      }
      pts[0] = snapPoint(pts[0]);
      pts[pts.length - 1] = snapPoint(pts[pts.length - 1]);
      var clean = simplify(pts);
      if (clean.length < 2 || polyLen(clean) < 40) { renderInner(0); return; }
      state.wires.push({ pts: clean });
      afterCircuitEdit();
    }
  }
  face3.addEventListener('pointerup', endCircuitPointer);
  face3.addEventListener('pointercancel', endCircuitPointer);

  /* ------------------------------ 5단계 : 편지 ------------------------------ */
  function letterPt(e) {
    var r = face5.getBoundingClientRect();
    return { x: clamp((e.clientX - r.left) / r.width, 0, 1), y: clamp((e.clientY - r.top) / r.height, 0, 1) };
  }
  face5.addEventListener('pointerdown', function (e) {
    if (state.step !== 5 || !state.tool.doodle) return;
    if (state.folds.R < 0.97) return;
    e.preventDefault();
    state.liveLetter = { pts: [letterPt(e)], color: R.inkOf(state.paper), w: 22, eraser: false };
    try { face5.setPointerCapture(e.pointerId); } catch (_) {}
    renderLetter();
  });
  face5.addEventListener('pointermove', function (e) {
    if (!state.liveLetter) return;
    var p = letterPt(e);
    var last = state.liveLetter.pts[state.liveLetter.pts.length - 1];
    if (Math.hypot((p.x - last.x) * 1000, (p.y - last.y) * 1280) < 11) return;
    state.liveLetter.pts.push(p);
    renderLetter();
  });
  function endLetterStroke() {
    if (!state.liveLetter) return;
    var s = state.liveLetter;
    state.liveLetter = null;
    if (s.pts.length === 1) { s.pts.push({ x: s.pts[0].x + 0.004, y: s.pts[0].y + 0.003 }); }
    state.letterStrokes.push(s);
    renderLetter();
  }
  face5.addEventListener('pointerup', endLetterStroke);
  face5.addEventListener('pointercancel', endLetterStroke);

  /* ------------------------------ 단계 UI ------------------------------ */
  function updateCaption() {
    var txt = '';
    if (state.step === 1) txt = '표지 미리보기 · 접힌 카드';
    else if (state.step === 2) txt = '1면 · 표지 (구멍 자리 정하기)';
    else if (state.step === 3) txt = '1면 · 표지 (그림 그리기)';
    else if (state.step === 4) txt = '3면 · 회로도 그리고 붙이는 면';
    else {
      if (state.folds.L > 0.98 && state.folds.R > 0.98) txt = '접힌 카드 · 표지(1면)';
      else if (state.folds.L < 0.02 && state.folds.R > 0.98) txt = '5면 · 편지 쓰는 면';
      else if (state.folds.L < 0.02 && state.folds.R < 0.02) txt = '안쪽 · 2면 · 3면 · 4면';
      else txt = '접어서 확인하기';
    }
    $('caption').textContent = txt;
  }

  function syncWizard() {
    $('stepLabel').textContent = state.step + ' / 5 단계';
    $('prevBtn').disabled = state.step === 1;
    $('nextBtn').disabled = state.step === 5;
    var dots = $('wdots').children;
    for (var i = 0; i < dots.length; i++) dots[i].classList.toggle('on', i < state.step);
  }

  function syncStepUI() {
    document.querySelectorAll('.step-sec').forEach(function (sec) {
      sec.classList.toggle('active', sec.dataset.step === String(state.step));
    });
    $('drawToggle').textContent = state.tool.draw ? '그리기 ON' : '그리기 OFF';
    $('drawToggle').classList.toggle('on', state.tool.draw);
    $('eraserBtn').classList.toggle('on', state.tool.eraser);
    $('wireToggle').textContent = state.tool.wire ? '전선 ON' : '전선 OFF';
    $('wireToggle').classList.toggle('on', state.tool.wire);
    $('doodleToggle').textContent = state.tool.doodle ? '낙서 ON' : '낙서 OFF';
    $('doodleToggle').classList.toggle('on', state.tool.doodle);
  }

  function goStep(n) {
    n = clamp(n, 1, 5);
    var prev = state.step;
    if (state.simActive) hideBanner();
    state.step = n;
    card.dataset.step = String(n);
    if (n <= 3) { state.folds.L = 1; state.folds.R = 1; state.translucent = false; }
    else if (n === 4) { state.folds.L = 0; state.folds.R = 0; state.translucent = false; }
    else if (n === 5) { state.folds.L = 0; state.folds.R = 1; state.translucent = false; }
    state.selected = null;
    state.liveWire = null;
    state.liveStroke = null;
    state.liveLetter = null;
    if (n !== 2 && holeDrag) { holeDrag.el.classList.remove('dragging'); holeDrag = null; }
    applyTranslucent();
    syncViewUI();
    syncStepUI();
    syncWizard();
    updateCaption();
    refreshAll();
    scheduleLayout();
    if (prev !== n) {
      // 시트 본문이 바뀌면 높이가 달라지므로 한 프레임 뒤 다시 계산
      requestAnimationFrame(layout);
      setTimeout(layout, 120);
    }
  }

  /* ------------------------------ 이벤트 연결 ------------------------------ */
  $('prevBtn').addEventListener('click', function () { goStep(state.step - 1); });
  $('nextBtn').addEventListener('click', function () { goStep(state.step + 1); });
  face1.addEventListener('pointermove', onHoleMove);
  face1.addEventListener('pointerup', onHoleUp);
  face1.addEventListener('pointercancel', onHoleUp);

  // 1단계: 부품 수
  document.querySelectorAll('.rbtn').forEach(function (b) {
    b.addEventListener('click', function () {
      var kind = b.dataset.count, d = parseInt(b.dataset.d, 10);
      if (kind === 'led') {
        var nv = clamp(state.ledCount + d, 1, 2);
        if (nv === state.ledCount) return;
        state.ledCount = nv;
        applyCountDefaults('led');
      } else {
        var ns = clamp(state.swCount + d, 1, 2);
        if (ns === state.swCount) return;
        state.swCount = ns;
        applyCountDefaults('sw');
      }
      syncCountsUI();
      buildCompBtns();
      buildHoles();
      refreshAll();
    });
  });

  // 3단계 도구
  $('drawToggle').addEventListener('click', function () {
    state.tool.draw = !state.tool.draw;
    syncStepUI();
  });
  $('eraserBtn').addEventListener('click', function () {
    state.tool.eraser = !state.tool.eraser;
    syncStepUI();
    buildPenChips();
  });
  $('undoCover').addEventListener('click', function () {
    state.coverStrokes.pop();
    renderCover();
    $('undoCover').disabled = state.coverStrokes.length === 0;
  });
  $('clearCover').addEventListener('click', function () {
    state.coverStrokes = [];
    renderCover();
    $('undoCover').disabled = true;
  });

  // 4단계 도구
  $('wireToggle').addEventListener('click', function () {
    state.tool.wire = !state.tool.wire;
    syncStepUI();
  });
  $('revBtn').addEventListener('click', function () {
    var id = state.selected;
    if (!id || id.indexOf('sw') === 0) return;
    var c = state.comps[id];
    c.rev = !c.rev;
    afterCircuitEdit();
  });
  $('rotBtn').addEventListener('click', function () {
    var id = state.selected;
    if (!id) return;
    state.comps[id].rot = ((state.comps[id].rot || 0) + 90) % 360;
    afterCircuitEdit();
  });
  $('undoWire').addEventListener('click', function () {
    if (!state.wires.length) return;
    state.wires.pop();
    afterCircuitEdit();
  });
  $('resetCircuit').addEventListener('click', function () {
    state.wires = [];
    var ids = C.compIds(state);
    ids.leds.forEach(function (id) {
      var h = state.holes[id] || { x: 0.5, y: 0.3 };
      state.comps[id] = { x: h.x, y: h.y, rot: 0, rev: false };
    });
    ids.sws.forEach(function (id) {
      var h = state.holes[id] || { x: 0.5, y: 0.74 };
      state.comps[id] = { x: h.x, y: h.y, rot: 0 };
    });
    state.comps.battery = { x: 0.5, y: 0.90, rot: 0, rev: false };
    state.simSwitch = { sw1: true, sw2: true };
    state.selected = null;
    afterCircuitEdit();
    renderCover();
  });
  $('tplBtn').addEventListener('click', function () {
    var box = $('tplList');
    box.hidden = !box.hidden;
    $('tplBtn').classList.toggle('on', !box.hidden);
  });
  $('checkBtn').addEventListener('click', function () { runValidate(); });

  // 5단계
  $('letterInput').addEventListener('input', function (e) {
    state.letterText = e.target.value;
    renderLetter();
    renderLetterDom();
  });
  $('doodleToggle').addEventListener('click', function () {
    state.tool.doodle = !state.tool.doodle;
    syncStepUI();
  });
  $('clearDoodle').addEventListener('click', function () {
    state.letterStrokes = [];
    renderLetter();
  });
  $('foldDoneBtn').addEventListener('click', function () {
    setFolds(1, 1, true);
    var tmp = JSON.parse(JSON.stringify({
      ledCount: state.ledCount, swCount: state.swCount, comps: state.comps,
      wires: state.wires, simSwitch: { sw1: true, sw2: true }
    }));
    var rr = C.validate(tmp);
    var sum = '설계 요약: ' + (rr.topologyName || '회로 미완성') + ' · LED ' + state.ledCount + '개 · 스위치 ' + state.swCount + '개' + (rr.allLit ? ' · 모두 켜짐' : '');
    $('modalSummary').textContent = sum;
    $('modal').hidden = false;
  });
  $('modalOk').addEventListener('click', function () { $('modal').hidden = true; });
  $('modal').addEventListener('click', function (e) { if (e.target === $('modal')) $('modal').hidden = true; });

  var exporting = false;
  $('exportBtn').addEventListener('click', function () {
    if (exporting) return;
    exporting = true;
    var fonts = [];
    try {
      fonts.push(document.fonts.load('700 74px Gaegu'));
      fonts.push(document.fonts.load('600 56px Pretendard'));
    } catch (_) {}
    Promise.all(fonts).catch(function () {}).then(function () {
      var cv = R.exportCanvas(state);
      var finish = function (blob) {
        exporting = false;
        if (!blob) return;
        var url = URL.createObjectURL(blob);
        var a = document.createElement('a');
        a.href = url;
        a.download = '종이회로-도안.png';
        document.body.appendChild(a);
        a.click();
        setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 4000);
      };
      if (cv.toBlob) cv.toBlob(finish, 'image/png');
      else exporting = false;
    });
  });

  // 시트 접기 / 끌어 이동
  $('collapseBtn').addEventListener('click', function () {
    var sheet = $('sheet');
    sheet.classList.toggle('collapsed');
    $('collapseBtn').textContent = sheet.classList.contains('collapsed') ? '펼치기 ▴' : '접기 ▾';
    scheduleLayout();
    setTimeout(layout, 60);
  });
  var sheetOff = { x: 0, y: 0 };
  var sheetDrag = null;
  var sheetEl = $('sheet');
  $('sheetGrip').addEventListener('pointerdown', function (e) {
    e.preventDefault();
    sheetDrag = { sx: e.clientX, sy: e.clientY, ox: sheetOff.x, oy: sheetOff.y };
    try { $('sheetGrip').setPointerCapture(e.pointerId); } catch (_) {}
  });
  $('sheetGrip').addEventListener('pointermove', function (e) {
    if (!sheetDrag) return;
    var nx = sheetDrag.ox + (e.clientX - sheetDrag.sx);
    var ny = sheetDrag.oy + (e.clientY - sheetDrag.sy);
    nx = clamp(nx, -window.innerWidth * 0.38, window.innerWidth * 0.38);
    ny = clamp(ny, -window.innerHeight * 0.5, window.innerHeight * 0.25);
    sheetOff.x = nx; sheetOff.y = ny;
    sheetEl.style.setProperty('--dx', nx + 'px');
    sheetEl.style.setProperty('--dy', ny + 'px');
  });
  function endSheetDrag() {
    if (!sheetDrag) return;
    sheetDrag = null;
    scheduleLayout();
  }
  $('sheetGrip').addEventListener('pointerup', endSheetDrag);
  $('sheetGrip').addEventListener('pointercancel', endSheetDrag);

  window.addEventListener('resize', scheduleLayout);
  if (window.visualViewport) window.visualViewport.addEventListener('resize', scheduleLayout);

  /* ------------------------------ 시작 ------------------------------ */
  function init() {
    // 단계 점
    var dots = $('wdots');
    for (var i = 0; i < 5; i++) dots.appendChild(document.createElement('i'));
    resetLayoutDefaults(false);
    buildViewCtl($('vc2'), false);
    buildViewCtl($('vc3'), false);
    buildViewCtl($('vc4'), false);
    buildViewCtl($('vc5'), true);
    buildPaperChips();
    buildPenChips();
    buildCompBtns();
    buildTemplates();
    buildHoles();
    syncCountsUI();
    applyTheme();
    goStep(1);
    requestAnimationFrame(layout);
    setTimeout(layout, 150);
    setTimeout(layout, 600);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { scheduleLayout(); });
  }

  init();

  // 테스트·디버그용 핸들 (읽기 전용 목적)
  window.PaperApp = {
    state: state,
    goStep: goStep,
    validate: function () { return C.validate(state); },
    runValidate: runValidate,
    applyTemplateById: function (id) {
      var t = C.TEMPLATES.filter(function (x) { return x.id === id; })[0];
      if (t) applyTemplate(t);
    },
    layout: layout
  };
})();

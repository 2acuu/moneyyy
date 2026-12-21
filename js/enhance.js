'use strict';
/* enhance.js：高畫質、全螢幕、拖曳視角、角色行走。必須放在 main.js 之後。 */
const ISLE = Math.SQRT2;   // 邊長 ×√2 ＝ 面積 2 倍
(function () {
  const game = document.getElementById('game');
  const rect = () => game.getBoundingClientRect();
  const touch = matchMedia('(pointer: coarse)').matches;

  /* ---------- 版面與高畫質 ---------- */
  Object.assign(game.style, { position: 'relative', zIndex: '1', width: 'min(100vw, 160vh)' });
  if (CSS.supports('height', '100dvh')) game.style.width = 'min(100vw, 160dvh)';

  function sizeAll() {
    pixelDensity(Math.min(3, Math.max(1, rect().width * (window.devicePixelRatio || 1) / CONFIG.CANVAS_W)));
    if (!Stage3D.ok) return;
    Stage3D.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    Stage3D.renderer.setSize(innerWidth, innerHeight, false);
    Stage3D.camera.aspect = innerWidth / innerHeight;
    Stage3D.camera.updateProjectionMatrix();
  }
  const baseSetup = window.setup;
  window.setup = function () { baseSetup(); sizeAll(); };
  window.addEventListener('resize', () => setTimeout(sizeAll, 100));

  /* 全螢幕按鈕（iPhone Safari 不支援網頁全螢幕，會自動隱藏） */
  const root = document.documentElement;
  if (root.requestFullscreen) {
    const b = document.createElement('button');
    b.textContent = '⛶';
    b.setAttribute('aria-label', '切換全螢幕');
    b.style.cssText = 'position:fixed;right:6px;top:50%;z-index:30;width:40px;height:40px;border:0;border-radius:10px;background:rgba(14,34,58,.75);color:#fff;font-size:22px;cursor:pointer';
    b.onclick = async () => {
      try {
        if (document.fullscreenElement) await document.exitFullscreen();
        else { await root.requestFullscreen(); if (touch) await screen.orientation.lock('landscape'); }
      } catch (e) { /* 裝置不支援鎖定方向時忽略 */ }
    };
    document.body.appendChild(b);
  }
  const tip = document.createElement('style');
  tip.textContent = '@media (orientation:portrait) and (pointer:coarse){body::after{content:"把手機轉成橫向，畫面會更大";position:fixed;bottom:12px;left:0;right:0;text-align:center;color:#fff;font:14px sans-serif;text-shadow:0 1px 3px #000;pointer-events:none;z-index:40}}';
  document.head.appendChild(tip);

  if (typeof THREE === 'undefined') return;

  /* ---------- 3D 畫面鋪滿整個視窗 ---------- */
  const init0 = Stage3D.init;
  Stage3D.init = function () {
    const first = !this.ok, ok = init0.call(this);
    if (ok && first) {
      document.body.appendChild(this.wrap);
      this.wrap.style.position = 'fixed';
      this.renderer.domElement.style.cssText = 'width:100%;height:100%;display:block';
      if (!touch) this.wrap.dataset.hd = '1';
      sizeAll();
    }
    return ok;
  };
  const cam0 = Stage3D._applyCamera;
  Stage3D._applyCamera = function (st) {           // 直向螢幕時把鏡頭拉遠
    const v = st.viewNow;
    st.viewNow = v * Math.max(1, 1.6 / this.camera.aspect);
    cam0.call(this, st);
    st.viewNow = v;
  };
  const toNdc = (cx, cy) => new THREE.Vector2(cx / innerWidth * 2 - 1, -(cy / innerHeight) * 2 + 1);
  const hit = (cx, cy) => {
    Stage3D.raycaster.setFromCamera(toNdc(cx, cy), Stage3D.camera);
    const h = Stage3D.raycaster.intersectObjects(Stage3D.cur.pickMeshes, false)[0];
    return h ? h.object.userData.key : null;
  };
  Stage3D.pick = function (mx, my) {
    if (!this.cur) return null;
    const r = rect(), k = r.width / CONFIG.CANVAS_W;
    return hit(r.left + mx * k, r.top + my * k);
  };
  Stage3D.screenOf = function (key, anchor) {
    const r = rect(), k = CONFIG.CANVAS_W / r.width;
    this.tmp.copy(this.cur.items[key][anchor || 'plate']).project(this.camera);
    return { x: ((this.tmp.x + 1) / 2 * innerWidth - r.left) * k, y: ((1 - this.tmp.y) / 2 * innerHeight - r.top) * k };
  };

  /* ---------- 角色模型 ---------- */
  function makeAvatar() {
    const a = player.appearance, g = new THREE.Group(), S = Stage3D;
    const limb = (x, y, w, h, col) => {            // 以上端為軸心，方便擺動
      const p = new THREE.Group(); p.position.set(x, y, 0);
      S._box(p, w, h, w, col, 0, -h / 2, 0); g.add(p); return p;
    };
    const legs = [limb(-0.11, 0.42, 0.17, 0.42, a.bottom), limb(0.11, 0.42, 0.17, 0.42, a.bottom)];
    S._box(g, 0.46, 0.46, 0.28, a.top, 0, 0.65, 0);
    const arms = [limb(-0.3, 0.86, 0.12, 0.42, a.skin), limb(0.3, 0.86, 0.12, 0.42, a.skin)];
    S._box(g, 0.42, 0.38, 0.38, a.skin, 0, 1.08, 0);
    if (a.hairStyle !== 3) S._box(g, 0.46, 0.14, 0.42, a.hair, 0, 1.31, -0.01);
    if (a.hairStyle === 1) S._box(g, 0.46, 0.46, 0.1, a.hair, 0, 1.05, -0.23);
    if (a.hairStyle === 2) S._box(g, 0.14, 0.34, 0.14, a.hair, 0, 1.1, -0.27);
    S._box(g, 0.06, 0.06, 0.02, '#222222', -0.1, 1.1, 0.2);
    S._box(g, 0.06, 0.06, 0.02, '#222222', 0.1, 1.1, 0.2);
    if (a.accessory === 'cap') S._box(g, 0.48, 0.1, 0.62, '#e5534b', 0, 1.4, 0.08);
    if (a.accessory === 'glasses') S._box(g, 0.34, 0.03, 0.02, '#222222', 0, 1.1, 0.215);
    g.scale.setScalar(1.15);
    g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    g.userData = { legs, arms, look: JSON.stringify(a) };
    return g;
  }

  /* ---------- 可走範圍、門口與尋路 ---------- */
  const LISTS = { homeTown: HOME_TOWN_BUILDINGS, financeTown: FINANCE_TOWN_BUILDINGS, lifeTown: LIFE_TOWN_BUILDINGS };
  const P = (t) => Stage3D.world(t.x, t.y);
  function door(id, key) {
    if (id === 'island') { const p = P(townById(key)); return { x: p.x * ISLE, z: p.z * ISLE + 2 }; }
    return { x: P(LISTS[id].find((b) => b.id === key)).x, z: 1.7 };
  }
  function walkable(id, x, z) {
    if (id !== 'island') {
      return x > -13 && x < 10 && z > -5 && z < 6.5 &&
        !LISTS[id].some((b) => Math.abs(x - P(b).x) < 2.8 && z < 1.3 && z > -2.9);
    }
    x /= ISLE; z /= ISLE;
    const ps = TOWNS.map(P);
    if (ps.some((p) => Math.hypot(x - p.x, z - p.z) < 1.3 / ISLE)) return false;    // 建築物本體
    if (ps.some((p) => Math.hypot(x - p.x, z - p.z) < 2.3)) return true;
    return ROADS.some(([a, b]) => {
      const A = P(townById(a)), B = P(townById(b)), dx = B.x - A.x, dz = B.z - A.z;
      const t = Math.max(0, Math.min(1, ((x - A.x) * dx + (z - A.z) * dz) / (dx * dx + dz * dz)));
      return Math.hypot(x - A.x - dx * t, z - A.z - dz * t) < 1.35;
    });
  }
  const CELL = 0.4;
  Stage3D.goTo = (key) => { const st = Stage3D.cur; st.goal = key; st.path = findPath(st.id, st.av.position, door(st.id, key)); };
  function findPath(id, from, to) {               // BFS：走到最接近目標的可走格子
    const k = (i, j) => i + ',' + j;
    const s = [Math.round(from.x / CELL), Math.round(from.z / CELL)];
    const prev = new Map([[k(...s), null]]), q = [s];
    let best = s, bd = Infinity;
    for (let h = 0; h < q.length && h < 30000; h++) {
      const [i, j] = q[h], d = Math.hypot(i * CELL - to.x, j * CELL - to.z);
      if (d < bd) { bd = d; best = q[h]; }
      if (d < CELL) break;
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
        const n = [i + di, j + dj], key = k(...n);
        if (!prev.has(key) && walkable(id, n[0] * CELL, n[1] * CELL)) { prev.set(key, q[h]); q.push(n); }
      }
    }
    const path = [];
    for (let c = best; c; c = prev.get(k(...c))) path.unshift({ x: c[0] * CELL, z: c[1] * CELL });
    return path.slice(1);
  }

  /* ---------- 進入建築／小鎮（沿用原本的扣 AP 規則） ---------- */
  function enter(id, key) {
    if (id === 'island') IslandScene.mousePressed.call({ ui: [], _townAt: () => townById(key) }, 0, 0);
    else {
      const orig = { homeTown: HomeTownScene, financeTown: FinanceTownScene, lifeTown: LifeTownScene }[id];
      orig.mousePressed.call({ ui: [], _at: () => LISTS[id].find((b) => b.id === key) }, 0, 0);
    }
  }
  const keysOf = (id) => (id === 'island' ? TOWNS : LISTS[id]).map((t) => t.id);
  const nearest = (st) => keysOf(st.id).find((key) => {
    const d = door(st.id, key);
    return Math.hypot(st.av.position.x - d.x, st.av.position.z - d.z) < 0.9;
  });

  const show0 = Stage3D.show;
  Stage3D.show = function (id) {
    if (!show0.call(this, id)) return false;
    const st = this.cur;
    if (!st.av || st.av.userData.look !== JSON.stringify(player.appearance)) {
      const old = st.av;
      st.av = makeAvatar();
      if (old) { st.av.position.copy(old.position); st.scene.remove(old); }
      else st.av.position.set(id === 'island' ? 0 : -1.6, 0, 2.3);
      st.scene.add(st.av);
      if (!old && id === 'island') st.pickMeshes.forEach((m) => m.scale.set(0.65, 1, 0.65));
      if (!touch) { st.sun.shadow.mapSize.set(4096, 4096); }
    }
    if (id === 'island') {
      const d = door(id, player.progress.townId || 'homeTown');
      st.av.position.set(d.x, 0, d.z);
    }
    st.path = []; st.goal = null; keys.clear();
    return true;
  };

  /* ---------- 每幀移動與鏡頭跟隨 ---------- */
  const keys = new Set();
  const DIR = { ArrowUp: [0, 1], KeyW: [0, 1], ArrowDown: [0, -1], KeyS: [0, -1], ArrowLeft: [-1, 0], KeyA: [-1, 0], ArrowRight: [1, 0], KeyD: [1, 0] };
  let phase = 0;
  function move(st) {
    const av = st.av, p = av.position, step = 4 * Math.min(0.05, deltaTime / 1000);
    let dx = 0, dz = 0;
    if (!UI.hasModal() && !SceneManager._tr) {
      let r = 0, f = 0;
      for (const c of keys) { r += DIR[c][0]; f += DIR[c][1]; }
      if (r || f) {                                // 方向鍵以目前鏡頭方向為準
        const a = THREE.MathUtils.degToRad(WORLD3D.AZIMUTH), n = step / Math.hypot(r, f);
        dx = (r * Math.cos(a) - f * Math.sin(a)) * n;
        dz = (-r * Math.sin(a) - f * Math.cos(a)) * n;
        st.path = []; st.goal = null;
        if (!walkable(st.id, p.x + dx, p.z + dz)) {
          if (walkable(st.id, p.x + dx, p.z)) dz = 0;
          else if (walkable(st.id, p.x, p.z + dz)) dx = 0;
          else dx = dz = 0;
        }
      } else if (st.path.length) {
        const t = st.path[0], d = Math.hypot(t.x - p.x, t.z - p.z);
        if (d <= step) { dx = t.x - p.x; dz = t.z - p.z; st.path.shift(); }
        else { dx = (t.x - p.x) / d * step; dz = (t.z - p.z) / d * step; }
      } else if (st.goal) { const g = st.goal; st.goal = null; enter(st.id, g); }
    }
    const moving = Math.hypot(dx, dz) > 0.001;
    p.x += dx; p.z += dz;
    p.y = st.id === 'island' ? 0.38 : (p.z > 1.65 && p.z < 2.95 ? 0.12 : 0.06);
    if (moving) { av.rotation.y = Math.atan2(dx, dz); phase += step * 4; }
    const swing = moving ? Math.sin(phase) * 0.7 : 0;
    av.userData.legs.forEach((l, i) => { l.rotation.x = i ? -swing : swing; });
    av.userData.arms.forEach((l, i) => { l.rotation.x = i ? swing : -swing; });
    st.target.x += (p.x - st.target.x) * 0.06;
    st.target.z += (p.z - st.target.z) * 0.06;
  }
  const frame0 = Stage3D.frame;
  Stage3D.frame = function (hover) {
    const st = this.cur;
    if (st && st.av) move(st);
    frame0.call(this, hover || (st && st.av && nearest(st)));
  };
  window.world3dHint = function () {
    const st = Stage3D.cur, near = st && st.av && nearest(st);
    const msg = (near ? (touch ? '點一下建築即可進入' : '按 Enter 進入') : (touch ? '點地面移動・拖曳旋轉・雙指縮放' : '方向鍵或點地面移動・拖曳旋轉・滾輪縮放')) + '　' + DayNight.label();
    push(); textSize(15); textAlign(LEFT, CENTER); stroke(0, 0, 0, 160); strokeWeight(4); fill(255);
    text(msg, 24, CONFIG.CANVAS_H - (SceneManager.current === 'island' ? 88 : 40)); pop();
  };

  /* ---------- 輸入：點擊移動、拖曳旋轉、雙指縮放 ---------- */
  for (const id of ['island', 'homeTown', 'financeTown', 'lifeTown']) {
    const s = MapScenes[id], base = s.mousePressed;
    s.mousePressed = function (x, y) { return this._3d ? UI.clickAll(this.ui, x, y) : base.call(this, x, y); };
  }
  const active = () => {
    const d = SceneManager._def;
    return d && d._3d && STAGE_CFG[SceneManager.current] && !UI.hasModal() && !SceneManager._tr;
  };
  const pts = new Map();
  let start = null, dragged = false;
  window.addEventListener('pointerdown', (e) => {
    if (!active() || e.button > 0 || e.target.tagName === 'BUTTON') return;
    const r = rect(), k = CONFIG.CANVAS_W / r.width, x = (e.clientX - r.left) * k, y = (e.clientY - r.top) * k;
    const onUI = (x >= 0 && x <= CONFIG.CANVAS_W && y >= 0 && y < CONFIG.HUD_H) || SceneManager._def.ui.some((b) => UI._hit(b, x, y));
    if (onUI) return;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pts.size === 1) { start = { x: e.clientX, y: e.clientY }; dragged = false; } else dragged = true;
  }, true);
  window.addEventListener('pointermove', (e) => {
    const p = pts.get(e.pointerId);
    if (!p || !active()) return;
    const q = { x: e.clientX, y: e.clientY };
    if (pts.size === 2) {
      const o = [...pts].find(([i]) => i !== e.pointerId)[1];
      Stage3D.zoomBy((Math.hypot(p.x - o.x, p.y - o.y) - Math.hypot(q.x - o.x, q.y - o.y)) * 4);
    } else {
      if (Math.hypot(q.x - start.x, q.y - start.y) > 8) dragged = true;
      if (dragged) {
        WORLD3D.AZIMUTH -= (q.x - p.x) * 0.3;
        WORLD3D.ELEVATION = Math.max(20, Math.min(78, WORLD3D.ELEVATION + (q.y - p.y) * 0.25));
      }
    }
    pts.set(e.pointerId, q);
  });
  const release = (e) => {
    if (!pts.delete(e.pointerId) || pts.size || dragged || e.type === 'pointercancel' || !active()) return;
    const st = Stage3D.cur, key = hit(e.clientX, e.clientY);
    let to;
    if (key) to = door(st.id, key);
    else {
      Stage3D.raycaster.setFromCamera(toNdc(e.clientX, e.clientY), Stage3D.camera);
      const ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), st.id === 'island' ? -0.38 : -0.06);
      to = Stage3D.raycaster.ray.intersectPlane(ground, new THREE.Vector3());
    }
    if (!to) return;
    st.goal = key;
    st.path = findPath(st.id, st.av.position, to);
  };
  window.addEventListener('pointerup', release);
  window.addEventListener('pointercancel', release);
  window.addEventListener('keydown', (e) => {
    if (!active() || e.target.tagName === 'INPUT') return;
    if (DIR[e.code]) { keys.add(e.code); e.preventDefault(); }
    else if (e.code === 'Enter' && !e.repeat) { const n = nearest(Stage3D.cur); if (n) enter(Stage3D.cur.id, n); }
  });
  window.addEventListener('keyup', (e) => keys.delete(e.code));
  window.addEventListener('blur', () => { keys.clear(); pts.clear(); });
})();

/* ===== 全螢幕版面、3D 標題／設定頁、放大島嶼 ===== */
(function () {
  if (typeof THREE === 'undefined') return;
  const game = document.getElementById('game');
  Stage3D.world = (x, y) => ({ x: (x - 480) / WORLD3D.UNIT, z: (y - 300) / WORLD3D.UNIT });
  Object.assign(STAGE_CFG.island, { view: 19, max: 55, shadow: 21, fog: [60, 135] });

  /* 島嶼放大：陸地加寬加長，建築與樹維持原大小、位置外移 */
  const build0 = Stage3D._buildIsland;
  Stage3D._buildIsland = function (st) {
    build0.call(this, st);
    const out = (o) => { o.position.x *= ISLE; o.position.z *= ISLE; };
    for (const c of st.scene.children) {
      if (c === st.sun || c === st.hemi || (c.geometry && c.geometry.type === 'PlaneGeometry')) continue;
      if (c.isGroup && !c.position.x && !c.position.z) {
        if (c.children[0].isGroup) c.children.forEach(out);      // 樹
        else c.scale.set(ISLE, 1, ISLE);                          // 陸地
      } else out(c);
    }
    for (const it of Object.values(st.items)) { it.plate.x *= ISLE; it.plate.z = (it.plate.z - 2.5) * ISLE + 2.5; }
  };

  /* 依場景切換畫布比例：地圖類鋪滿視窗，其他面板維持 16:10 */
  const FULL = ['title', 'island', 'homeTown', 'financeTown', 'lifeTown'];
  let full = false;
  function fit() {
    const a = innerWidth / innerHeight;
    const w = full && a > 1.6 ? Math.round(600 * a) : 960;
    const h = full && a < 1.6 ? Math.round(960 / a) : 600;
    CONFIG.CANVAS_W = w; CONFIG.CANVAS_H = h;
    Object.assign(game.style, full
      ? { width: '100vw', height: innerHeight + 'px', aspectRatio: 'auto' }
      : { width: 'min(100vw, ' + innerHeight * 1.6 + 'px)', height: '', aspectRatio: '16 / 10' });
    resizeCanvas(w, h, true);
    pixelDensity(Math.min(3, Math.max(1, game.getBoundingClientRect().width * (devicePixelRatio || 1) / w)));
  }
  const enter0 = SceneManager._enter;
  SceneManager._enter = function (id, params) {
    full = Stage3D.init() && (FULL.includes(id) || (id === 'home' && (!!params.setup || !player.progress.setupDone)));
    fit();
    if (id === 'island') WORLD3D.AZIMUTH = 38;
    enter0.call(this, id, params);
  };
  addEventListener('resize', () => setTimeout(fit, 150));

  function backdrop() {                       // 緩慢環繞的 3D 島嶼
    clear();
    WORLD3D.AZIMUTH += 0.04;
    Stage3D.frame(null);
  }

  /* 標題頁 */
  const T = MapScenes.title, tEnter = T.onEnter, tDraw = T.draw;
  T.onEnter = function () { tEnter.call(this); this._bg = Stage3D.show('island'); if (this._bg) Stage3D.setViewSize(24, true); };
  T.onExit = () => Stage3D.hide();
  T.draw = function () {
    if (!this._bg) return tDraw.call(this);
    backdrop();
    const W = CONFIG.CANVAS_W, H = CONFIG.CANVAS_H;
    push();
    textAlign(CENTER, CENTER); textStyle(BOLD); stroke(8, 30, 55, 190); strokeJoin(ROUND); fill(255);
    strokeWeight(10); textSize(84); text('島嶼理財', W / 2, H * 0.24);
    strokeWeight(5); textSize(21); text('用一個學期，學會分配生活費、存錢、投資，還有識破詐騙', W / 2, H * 0.24 + 76);
    pop();
    Object.assign(this.ui[0], { x: W / 2 - 130, y: H * 0.72 });
    UI.drawAll(this.ui);
  };

  /* 設定頁：面板置中，背景為 3D 島嶼 */
  const off = () => ({ x: (CONFIG.CANVAS_W - 960) / 2, y: (CONFIG.CANVAS_H - 600) / 2 });
  const hit0 = UI._hit.bind(UI);
  function shifted(o, fn) {
    const prev = UI._hit;
    UI._hit = (b, x, y) => hit0(b, x - o.x, y - o.y);
    try { return fn(); } finally { UI._hit = prev; }
  }
  const H = HomeScene, hEnter = H.onEnter, hExit = H.onExit, hDraw = H._drawSetup, hPress = H.mousePressed, inZone = H._inZone, fieldRect = H._fieldRect;
  H.onEnter = function (p) {
    hEnter.call(this, p);
    if (this.setupMode && Stage3D.show('island')) Stage3D.setViewSize(24, true);
  };
  H.onExit = function () { hExit.call(this); Stage3D.hide(); };
  H._inZone = function (z, x, y) { const o = off(); return inZone.call(this, z, x - o.x, y - o.y); };
  H._fieldRect = function (n) { const r = fieldRect.call(this, n), o = off(); return [r[0] + o.x, r[1] + o.y, r[2], r[3]]; };
  H.mousePressed = function (x, y) {
    return this.setupMode ? shifted(off(), () => hPress.call(this, x, y)) : hPress.call(this, x, y);
  };
  H._drawSetup = function () {
    backdrop();
    const o = off(), bg = window.background;
    window.background = () => {};            // 不讓原本的底色蓋掉 3D
    push(); translate(o.x, o.y);
    try { shifted(o, () => hDraw.call(this)); } finally { window.background = bg; pop(); }
  };

  /* 寬螢幕時 HUD 內容置中 */
  const hud0 = UI.drawHUD, hudPress = UI.hudMousePressed;
  const hx = () => (CONFIG.CANVAS_W - 960) / 2;
  UI.drawHUD = function () {
    const x = hx(), w = CONFIG.CANVAS_W;
    if (x <= 0) return hud0.call(this);
    push(); noStroke(); fill(CONFIG.COLORS.hudBg);
    rect(0, 0, x, CONFIG.HUD_H); rect(x + 960, 0, x + 1, CONFIG.HUD_H);
    translate(x, 0); CONFIG.CANVAS_W = 960;
    try { shifted({ x, y: 0 }, () => hud0.call(this)); } finally { CONFIG.CANVAS_W = w; pop(); }
  };
  UI.hudMousePressed = function (x, y) { return hudPress.call(this, x - Math.max(0, hx()), y); };

  /* 地圖：右上選單＋底部小鎮快捷列 */
  const I = MapScenes.island, iEnter = I.onEnter, iDraw = I.draw;
  I.onEnter = function () {
    iEnter.call(this);
    if (!this._3d) return;
    this.nav = TOWNS.map((t) => UI.button({ w: 170, h: 48, size: 17, label: t.emoji + ' ' + t.name, style: 'secondary', onClick: () => Stage3D.goTo(t.id) }));
    this.ui.push(...this.nav);
  };
  I.draw = function () {
    if (this._3d) {
      const W = CONFIG.CANVAS_W;
      Object.assign(this.ui[0], { x: W - 126, y: CONFIG.HUD_H + 12 });
      this.nav.forEach((b, i) => Object.assign(b, { x: W / 2 - 449 + i * 182, y: CONFIG.CANVAS_H - 64 }));
    }
    iDraw.call(this);
  };
})();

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
    if (id !== 'room' && (Stage3D.cur.blocks || []).some(([bx, bz, w, d]) => Math.abs(x - bx) < w / 2 + 0.2 && Math.abs(z - bz) < d / 2 + 0.2)) return false;
    if (id === 'room') return Math.abs(x) < 3.6 && z > -2.6 && z < 2.7 &&
      !Stage3D.cur.blocks.some(([bx, bz, w, d]) => Math.abs(x - bx) < w / 2 + 0.25 && Math.abs(z - bz) < d / 2 + 0.25);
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
  const keysOf = (id) => (id === 'island' ? TOWNS : LISTS[id] || []).map((t) => t.id);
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
    return d && d._3d && (STAGE_CFG[SceneManager.current] || SceneManager.current === 'home') && !UI.hasModal() && !SceneManager._tr;
  };
  const pts = new Map();
  let start = null, dragged = false;
  window.addEventListener('pointerdown', (e) => {
    if (!active() || e.button > 0 || e.target.tagName === 'BUTTON') return;
    const r = rect(), k = CONFIG.CANVAS_W / r.width, x = (e.clientX - r.left) * k, y = (e.clientY - r.top) * k;
    const house = SceneManager.current === 'home';
    const ox = house ? (CONFIG.CANVAS_W - 960) / 2 : 0, oy = house ? (CONFIG.CANVAS_H - 600) / 2 : 0;
    const onUI = (y >= 0 && y < CONFIG.HUD_H) || (house && x - ox > 612) || SceneManager._def.ui.some((b) => UI._hit(b, x - ox, y - oy));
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
    full = Stage3D.init();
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
    stroke('#006c76'); fill('#ffd36a'); strokeWeight(16); textSize(336); text('島嶼理財', W / 2, H * 0.2);
    stroke(8, 30, 55, 200); fill(255);
    strokeWeight(5); textSize(21); text('用一個學期，學會分配生活費、存錢、投資，還有識破詐騙', W / 2, H * 0.2 + 94);
    pop();
    Object.assign(this.ui[0], { x: W / 2 - 130, y: H * 0.77 });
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

/* ===== 大字體、遊戲介紹、說明選單、遊玩天數、面板全螢幕 ===== */
(function () {
  /* 小字加大（16 以上維持原樣，避免版面爆開） */
  const setup0 = window.setup;
  window.setup = function () {
    const size0 = window.textSize.bind(window);
    window.textSize = (n) => (n === undefined ? size0() : size0(n < 16 ? Math.min(16, n + 2) : n));
    setup0();
  };

  /* 面板場景（銀行、百貨、股市、學校…）：背景鋪滿視窗，內容置中 */
  function centered(self, fn) {
    const W = CONFIG.CANVAS_W, H = CONFIG.CANVAS_H, mx = window.mouseX, my = window.mouseY;
    const x = (W - 960) / 2, y = (H - 600) / 2;
    CONFIG.CANVAS_W = 960; CONFIG.CANVAS_H = 600;
    window.mouseX = mx - x; window.mouseY = my - y;
    push(); translate(x, y);
    try { return fn(x, y); } finally { pop(); CONFIG.CANVAS_W = W; CONFIG.CANVAS_H = H; window.mouseX = mx; window.mouseY = my; }
  }
  for (const [id, s] of Object.entries(MapScenes)) {
    if (['title', 'island', 'homeTown', 'financeTown', 'lifeTown'].includes(id)) continue;
    for (const name of ['onEnter', 'update', 'draw', 'mousePressed']) {
      const f = s[name];
      if (!f) continue;
      s[name] = function (...args) {
        const setupPage = id === 'home' && (name === 'onEnter'
          ? (!!(args[0] && args[0].setup) || !player.progress.setupDone) : this.setupMode);
        if (setupPage) return f.apply(this, args);
        return centered(this, (x, y) => f.apply(this, name === 'mousePressed' ? [args[0] - x, args[1] - y] : args));
      };
    }
  }

  /* 遊玩天數：顯示在狀態列右側 */
  const playedDays = () => ((player.semester || 1) - 1) * CONFIG.SEMESTER_WEEKS * 7 + (player.week - 1) * 7 + player.day;
  const hud0 = UI.drawHUD;
  UI.drawHUD = function () {
    const text0 = window.text;
    window.text = (s, x, y, ...r) => {
      if (typeof s === 'string' && /^第 \d+ 週/.test(s)) {
        text0(s, x, y - 10);
        push(); fill(CONFIG.COLORS.money); textStyle(BOLD); text0('遊玩第 ' + playedDays() + ' 天', x, y + 11); pop();
      } else text0(s, x, y, ...r);
    };
    try { hud0.call(this); } finally { window.text = text0; }
  };

  /* 標題頁簡介 */
  const T = MapScenes.title, tDraw = T.draw;
  T.draw = function () {
    tDraw.call(this);
    const W = CONFIG.CANVAS_W, y = CONFIG.CANVAS_H * 0.2 + 118;
    push(); noStroke(); fill(10, 30, 52, 220); rect(W / 2 - 300, y, 600, 148, 14);
    fill(255); textAlign(CENTER, CENTER); textSize(18);
    ['你是大學生，要靠生活費撐過 16 週的學期',
     '每天分配行動點：打工、上課、休息、逛街、投資',
     '留意帳單、突發事件和詐騙，別讓自己破產',
     '期末依儲蓄、消費、風險與預備金給出評等'].forEach((l, i) => text(l, W / 2, y + 27 + i * 32));
    pop();
  };

  /* 選單說明 */
  const TOWN_HELP = [
    '🏠 住宅鎮\n玩家小屋：休息、睡覺結束今天、查看本月預算。\n結算屋：本週收支、跳到週末、學期雷達圖。\n\n🏦 理財鎮\n銀行：存提款、預備金、信用卡、分期、理財教室。\n防詐中心：六種詐騙教學與挑戰題。',
    '🎓 生活鎮\n打工中心：賺錢，但消耗體力、也影響學業。\n學校：上課、作業、自習、運動、考試、暑修。\n\n📈 模擬股市\n買賣 ETF 與個股，價格每週結算後更新。\n\n🛍️ 百貨鎮\n食物、交通工具、家具、寵物、服飾與彩券。'
  ];
  const RULE_HELP = [
    '⏰ 時間與行動點\n每天 5 AP，至少用 2 AP 才能結束今天。\n7 天為一週，一學期 16 週。\n睡覺恢復體力；體力或心情歸零，隔天 AP 減少。\n\n🚶 通勤\n前往其他小鎮依通勤方式扣 AP 與體力。\n在島上走路本身不扣。',
    '💰 金錢\n第 1、5、9、13 週入帳生活費並扣固定支出。\n活存年利率 1.5%，信用卡循環年息 15%。\n連續 2 個月欠繳會破產。\n\n🎓 學業\n第 8 週期中考、第 16 週期末考。\n被當 2 科或期末學業低於 40 會延畢。\n理財與防詐挑戰全對可得 $500（每主題一次）。'
  ];
  function pages(title, list, i) {
    const buttons = [];
    if (i > 0) buttons.push({ label: '上一頁', onClick: () => pages(title, list, i - 1) });
    if (i < list.length - 1) buttons.push({ label: '下一頁', primary: true, onClick: () => pages(title, list, i + 1) });
    buttons.push({ label: '關閉', cancel: true });
    UI.dialog({ title: title + '（' + (i + 1) + '/' + list.length + '）', icon: '📘', body: list[i], buttons });
  }
  function mySettings() {
    const f = player.monthlyFixed, m = COMMUTE_MODES[f.commuteMode];
    return '⚙️ 我的設定\n每月生活費：$' + UI.fmt(player.income.allowance) + '\n房租：$' + UI.fmt(f.rent) +
      '\n通勤：' + m.name + '（月費 $' + UI.fmt(f.commute) + '）\n其他固定花費：$' + UI.fmt(f.other) +
      '\n寵物：' + player.pets.length + ' 隻\n目前：遊玩第 ' + playedDays() + ' 天';
  }
  MapScenes.island.openMenu = () => UI.dialog({
    title: '選單', icon: '☰', body: '想了解什麼？',
    buttons: [
      { label: '小鎮介紹', primary: true, onClick: () => pages('小鎮介紹', TOWN_HELP, 0) },
      { label: '遊戲說明', primary: true, onClick: () => pages('設定與機制', RULE_HELP.concat(mySettings()), 0) },
      { label: '回到標題', onClick: () => Game.requestBackToTitle() },
      { label: '重新開始', danger: true, onClick: () => Game.requestRestart() },
      { label: '取消', cancel: true }
    ]
  });
})();

/* ===== 3D 玩家小屋 ===== */
(function () {
  if (typeof THREE === 'undefined') return;
  STAGE_CFG.room = { target: [1.5, 0.6, -1], view: 11, min: 7, max: 18, shadow: 9, fog: [50, 110] };

  function buildRoom(st) {
    const S = Stage3D, g = st.scene, has = (id) => player.house.furniture.includes(id);
    st.blocks = [];
    const box = (w, h, d, c, x, y, z, parent) => {
      const m = S._box(parent || g, w, h, d, c, x, y, z); m.castShadow = m.receiveShadow = true; return m;
    };
    const solid = (x, z, w, d) => st.blocks.push([x, z, w, d]);
    box(30, 0.1, 30, '#7fbf7a', 0, -0.2, 0);                      // 屋外草地
    box(8.2, 0.2, 6.4, '#c9a67a', 0, -0.04, 0);                   // 地板
    const wall = ['#f3e6d3', '#dcebf5', '#f8e1d4'][player.house.level - 1] || '#f3e6d3';
    const back = new THREE.Group(), left = new THREE.Group(); g.add(back, left);
    box(8.2, 3, 0.2, wall, 0, 1.5, -3.1, back);
    box(0.2, 3, 6.4, wall, -4.1, 1.5, 0, left);
    box(1.6, 1.2, 0.06, '#9fd4f0', 0.2, 1.8, -2.98, back);        // 窗
    box(0.06, 1.2, 0.06, '#ffffff', 0.2, 1.8, -2.94, back);
    if (has('furn_curtain')) [-0.75, 1.15].forEach((x) => box(0.35, 1.6, 0.1, '#5b6fb0', x, 1.75, -2.9, back));
    if (has('furn_ac')) box(1.3, 0.4, 0.3, '#f5f7fa', 2.6, 2.5, -2.85, back);

    box(1.8, 0.4, 2.6, '#8a5a2b', -3, 0.26, -1.6);                // 床
    box(1.7, has('furn_mattress') ? 0.35 : 0.2, 2.5, '#e5534b', -3, 0.6, -1.6);
    box(1.2, 0.18, 0.55, '#ffffff', -3, 0.82, -2.45); solid(-3, -1.6, 1.8, 2.6);

    box(2, 0.1, 0.9, '#8e5b3a', 2.6, 0.95, -2.4);                 // 書桌與電腦
    [1.7, 3.5].forEach((x) => box(0.1, 0.9, 0.8, '#6b4a2b', x, 0.5, -2.4));
    box(0.8, 0.5, 0.05, '#2b3440', 2.5, 1.35, -2.6); solid(2.6, -2.4, 2, 0.9);
    if (has('furn_lamp')) { box(0.08, 0.45, 0.08, '#3a3f4a', 3.3, 1.22, -2.5); box(0.3, 0.2, 0.3, '#ffd966', 3.3, 1.5, -2.5); }
    if (has('furn_sofa')) {
      box(0.9, 0.4, 2, '#4f9d8c', -3.5, 0.3, 1.5); box(0.25, 0.9, 2, '#3f8272', -3.9, 0.6, 1.5); solid(-3.5, 1.5, 1, 2);
    }
    if (has('furn_plant')) { box(0.4, 0.4, 0.4, '#c8553d', 3.6, 0.26, 0.2); S._tree(g, 3.6, 0.45, 0.2, 0.7); solid(3.6, 0.2, 0.5, 0.5); }
    box(2.6, 0.03, 1.8, '#e9c46a', 0, 0.08, 0);                   // 地毯

    player.pets.slice(0, 6).forEach((pet, i) => {
      const c = { cat: '#f4a261', dog: '#9d6b45', hamster: '#f2d29b' }[pet.type] || '#bbbbbb';
      const x = 0.6 + (i % 3) * 0.8, z = 1.3 + Math.floor(i / 3) * 0.8;
      box(0.45, 0.25, 0.25, c, x, 0.24, z); box(0.24, 0.24, 0.24, c, x + 0.27, 0.45, z);
    });

    const light = new THREE.PointLight('#ffd9a0', 0, 12, 2);
    light.position.set(0, 2.6, 0); g.add(light);
    st.lamps.push({ mat: { emissiveIntensity: 0 }, light });
    st.anim = () => {                                             // 固定鏡頭；擋住視線的牆自動隱藏
      const a = THREE.MathUtils.degToRad(WORLD3D.AZIMUTH);
      back.visible = Math.cos(a) > -0.1; left.visible = Math.sin(a) > -0.1;
      st.target.set(...st.cfg.target);
    };
  }

  const build0 = Stage3D._build;
  Stage3D._build = function (id) {
    if (id !== 'room') return build0.call(this, id);
    const st = this._newStage(id);
    buildRoom(st);
    st.scene.updateMatrixWorld(true);
    return st;
  };

  const H = HomeScene, enter0 = H.onEnter, house0 = H._drawHouse;
  H.onEnter = function (p) {
    enter0.call(this, p);
    this._3d = false;
    if (this.setupMode || !Stage3D.init()) return;
    const old = Stage3D.stages.room;          // 每次進屋重建，才會反映新買的家具
    if (old) old.scene.traverse((o) => { if (o.isMesh) { o.geometry.dispose(); o.material.dispose(); } });
    delete Stage3D.stages.room;
    WORLD3D.AZIMUTH = 38;
    this._3d = Stage3D.show('room');
  };
  H._drawHouse = function () {
    if (!this._3d) return house0.call(this);
    clear();
    Stage3D.frame(null);
    UI.drawAll(this.ui);
    this._drawBudget();
    const a = CONFIG.ACTIONS.rest;
    push(); noStroke(); fill(14, 28, 46, 220); rect(24, 536, 572, 52, 10);
    fill(255); textAlign(LEFT, CENTER); textSize(14);
    text('AP ' + player.ap + '/' + player.apMax + '　今天休息 ' + Day.counter('rest') + '/' + a.perDay + '　睡眠預估體力 +' + Day.sleepPreview(false).actual, 38, 551);
    text('方向鍵或點地板走動，拖曳旋轉視角', 38, 574);
    pop();
  };
})();

/* ===== 台灣風景與細節 ===== */
(function () {
  if (typeof THREE === 'undefined') return;
  const S = Stage3D;
  const B = (g, w, h, d, c, x, y, z) => { const m = S._box(g, w, h, d, c, x, y, z); m.castShadow = m.receiveShadow = true; return m; };
  const C = (g, rt, rb, h, c, x, y, z, n) => { const m = S._cyl(g, rt, rb, h, c, x, y, z, n); m.castShadow = true; return m; };
  const group = (p, x, y, z) => { const g = new THREE.Group(); g.position.set(x, y, z); p.add(g); return g; };

  function sign(g, words, bg, x, y, z) {                 // 直式招牌
    const cv = document.createElement('canvas'), n = words.length;
    cv.width = 128; cv.height = 120 * n;
    const c = cv.getContext('2d');
    c.fillStyle = bg; c.fillRect(0, 0, 128, cv.height);
    c.strokeStyle = '#fff'; c.lineWidth = 6; c.strokeRect(6, 6, 116, cv.height - 12);
    c.fillStyle = '#fff'; c.font = 'bold 88px "Noto Sans TC", sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
    [...words].forEach((t, i) => c.fillText(t, 64, 60 + i * 120));
    const m = new THREE.Mesh(new THREE.PlaneGeometry(0.55, 0.52 * n), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(cv), side: THREE.DoubleSide }));
    m.position.set(x, y, z); g.add(m);
  }
  function lanterns(g, x1, x2, y, z) {                   // 紅燈籠串，夜晚發亮
    const n = Math.max(2, Math.round(Math.abs(x2 - x1) / 0.8));
    B(g, x2 - x1, 0.02, 0.02, '#333333', (x1 + x2) / 2, y + 0.24, z);
    for (let i = 0; i <= n; i++) {
      const x = x1 + (x2 - x1) * i / n;
      const m = new THREE.Mesh(new THREE.SphereGeometry(0.18, 12, 10), S._mat('#e8332a', { emissive: '#ff3b1f', emissiveIntensity: 0 }));
      m.scale.y = 0.85; m.position.set(x, y, z); g.add(m); S.glow.push(m.material);
      C(g, 0.08, 0.08, 0.05, '#ffcf4a', x, y + 0.17, z, 8); C(g, 0.02, 0.02, 0.18, '#ffcf4a', x, y - 0.22, z, 6);
    }
  }
  function scooter(p, x, y, z, color) {
    const g = group(p, x, y, z);
    B(g, 0.3, 0.24, 0.7, color, 0, 0.34, -0.05); B(g, 0.26, 0.08, 0.42, '#222222', 0, 0.5, -0.12);
    B(g, 0.28, 0.5, 0.1, color, 0, 0.45, 0.34); B(g, 0.46, 0.05, 0.05, '#333333', 0, 0.76, 0.33);
    [-0.34, 0.38].forEach((w) => { C(g, 0.17, 0.17, 0.12, '#1d1d1d', 0, 0.17, w, 14).rotation.z = Math.PI / 2; });
  }
  function palm(p, x, y, z, h) {                          // 檳榔樹
    const g = group(p, x, y, z);
    C(g, 0.07, 0.11, h, '#9b8a6a', 0, h / 2, 0, 7); C(g, 0.09, 0.09, 0.3, '#6fae4f', 0, h + 0.1, 0, 8);
    for (let i = 0; i < 7; i++) {
      const leaf = group(g, 0, h + 0.3, 0); leaf.rotation.y = i * Math.PI * 2 / 7; leaf.rotation.z = -0.35;
      B(leaf, 1, 0.04, 0.2, '#3f9a4d', 0.5, 0, 0);
    }
  }
  function temple(p, x, y, z, s) {                        // 廟宇：紅柱、雙層翹脊屋頂
    const g = group(p, x, y, z); g.scale.setScalar(s);
    B(g, 2.6, 0.2, 1.8, '#b9b2a6', 0, 0.1, 0); B(g, 2, 0.9, 1.1, '#c63b2b', 0, 0.65, -0.1);
    B(g, 0.5, 0.65, 0.04, '#5a1f14', 0, 0.52, 0.47); B(g, 0.8, 0.2, 0.05, '#ffcf4a', 0, 1, 0.48);
    [-1.05, -0.45, 0.45, 1.05].forEach((i) => C(g, 0.08, 0.08, 0.95, '#d9372b', i, 0.68, 0.68, 12));
    [[1.2, 2.7, 1.8], [1.75, 1.9, 1.25]].forEach(([h, w, d]) => {
      B(g, w, 0.18, d, '#e8871e', 0, h, 0); B(g, w * 0.8, 0.2, d * 0.55, '#f2a128', 0, h + 0.18, 0);
      B(g, w * 0.7, 0.1, 0.12, '#2f8f6b', 0, h + 0.33, 0);
      [-1, 1].forEach((i) => { B(g, 0.55, 0.1, 0.14, '#2f8f6b', i * w * 0.43, h + 0.4, 0).rotation.z = i * 0.55; });
    });
    lanterns(g, -0.9, 0.9, 0.86, 0.85);
    C(g, 0.22, 0.16, 0.3, '#8a6a2a', 0, 0.35, 1.15, 12);   // 香爐
  }
  function tower(p, x, y, z) {                            // 台北 101 意象
    const g = group(p, x, y, z);
    C(g, 0.65, 0.95, 1.2, '#5f8f92', 0, 0.6, 0, 4).rotation.y = Math.PI / 4;
    for (let i = 0; i < 8; i++) {
      C(g, 0.68, 0.5, 0.5, '#6fb3ad', 0, 1.45 + i * 0.52, 0, 4).rotation.y = Math.PI / 4;
      B(g, 1, 0.05, 1, '#d9efe9', 0, 1.71 + i * 0.52, 0);
    }
    C(g, 0.2, 0.3, 0.5, '#5f8f92', 0, 5.85, 0, 8); C(g, 0.02, 0.06, 1.2, '#dddddd', 0, 6.6, 0, 6);
  }
  function stall(p, x, y, z, color, name) {               // 夜市攤車
    const g = group(p, x, y, z);
    B(g, 1.2, 0.6, 0.6, '#c9ced6', 0, 0.4, 0); B(g, 1.4, 0.12, 0.85, color, 0, 1.45, 0);
    [-0.6, 0.6].forEach((i) => { C(g, 0.025, 0.025, 0.75, '#666666', i, 1.05, -0.25, 6); C(g, 0.14, 0.14, 0.08, '#222222', i * 0.8, 0.14, 0.32, 10).rotation.x = Math.PI / 2; });
    sign(g, name, color, 0.95, 1.05, 0.2);
  }
  const tank = (g, x, y, z) => { C(g, 0.34, 0.34, 0.65, '#d7dde3', x, y + 0.5, z, 16); C(g, 0.1, 0.36, 0.16, '#c2c9d1', x, y + 0.9, z, 16); B(g, 0.6, 0.18, 0.6, '#555b63', x, y + 0.09, z); };

  function island(st) {
    const g = st.scene, at = (id) => { const t = townById(id), w = S.world(t.x, t.y); return { x: w.x * ISLE, z: w.z * ISLE }; };
    const solid = (x, z, w, d) => st.blocks.push([x, z, w, d]);
    TOWNS.forEach((t, i) => {
      const p = at(t.id);
      [[-2.6, -1.2], [2.7, -0.8], [2.3, 1.7]].forEach(([dx, dz], k) => palm(g, p.x + dx, 0.35, p.z + dz, 1.5 + ((i + k) % 3) * 0.3));
      scooter(g, p.x - 2.3, 0.38, p.z + 0.2, '#3d85c6'); scooter(g, p.x - 2.3 + 0.45, 0.38, p.z + 0.2, '#e5534b');
    });
    let p = at('homeTown'); temple(g, p.x, 0.35, p.z - 2.3, 0.75); solid(p.x, p.z - 2.3, 2, 1.4);
    p = at('stockMarket'); tower(g, p.x + 0.4, 0.35, p.z - 2.2); solid(p.x + 0.4, p.z - 2.2, 1.4, 1.4);
    p = at('mall'); stall(g, p.x - 1.2, 0.35, p.z - 2.3, '#d9372b', '雞排'); stall(g, p.x + 0.8, 0.35, p.z - 2.3, '#2f8f6b', '奶茶');
    solid(p.x - 0.2, p.z - 2.3, 3.4, 0.9);
    p = at('lifeTown'); lanterns(g, p.x - 2, p.x + 2, 2.3, p.z - 1.6);
    p = at('financeTown'); lanterns(g, p.x - 2, p.x + 2, 2.4, p.z - 1.6);
  }

  function street(st, id) {
    const g = st.scene;
    const shops = { homeTown: ['早餐店', '洗衣店', '自助餐'], financeTown: ['鐘錶行', '代書', '茶葉行'], lifeTown: ['牛肉麵', '影印店', '機車行'] }[id];
    for (let i = 0; i < 7; i++) {                          // 後排透天厝、鐵皮加蓋、水塔
      const x = -14 + i * 4, h = 3.4 + (i % 3) * 0.7, col = ['#e9d8c4', '#cfd8d3', '#e4c1b0', '#d9d4e4'][i % 4];
      B(g, 3.6, h, 2, col, x, h / 2, -9);
      for (let f = 1.3; f < h - 0.4; f += 1.1) [-0.9, 0.9].forEach((dx) => { S._win(g, 1, 0.6, 0.06, x + dx, f, -7.97); B(g, 1.15, 0.06, 0.14, '#8d949c', x + dx, f - 0.34, -7.95); });
      B(g, 3.8, 0.14, 2.3, ['#b5473a', '#3f7f66', '#4a6f96'][i % 3], x, h + 0.55, -9).rotation.x = 0.12;
      [-1.6, 1.6].forEach((dx) => B(g, 0.08, 0.55, 0.08, '#666666', x + dx, h + 0.27, -8.2));
      tank(g, x + 1.1, h + 0.6, -9.4);
      sign(g, shops[i % 3], ['#c0392b', '#1f7a5a', '#2b5a9e'][i % 3], x + 1.75, 2, -7.7);
    }
    [-8.6, -8, -7.4, 4.2, 4.8, 5.4].forEach((x, i) => scooter(g, x, 0.12, 2.1, ['#e5534b', '#3d85c6', '#f2f2f2'][i % 3]));
    lanterns(g, -10, 7, 4.4, -3);
    stall(g, -9.5, 0.06, 6.8, '#d9372b', '蚵仔煎'); stall(g, 5.5, 0.06, 6.8, '#e8871e', '豆花');
    palm(g, -12, 0, 0.5, 2.6); palm(g, 9, 0, 0.5, 2.3);
  }

  function room(st) {
    const g = st.scene;
    C(g, 0.26, 0.24, 0.34, '#d9372b', 1.9, 1.17, -2.35, 18); C(g, 0.1, 0.27, 0.1, '#c9ced6', 1.9, 1.39, -2.35, 18);  // 大同電鍋
    C(g, 0.3, 0.22, 0.08, '#d9372b', 1.6, 0.58, -1.2, 16);                                                        // 紅色塑膠椅
    [-0.18, 0.18].forEach((x) => [-0.18, 0.18].forEach((z) => B(g, 0.06, 0.48, 0.06, '#c22f25', 1.6 + x, 0.3, -1.2 + z)));
    st.blocks.push([1.6, -1.2, 0.5, 0.5]);
    const back = group(g, 0, 0, 0);
    sign(back, '招財進寶', '#c0271d', -1.5, 1.7, -2.96);
    const anim = st.anim;
    st.anim = (t) => { anim(t); back.visible = Math.cos(THREE.MathUtils.degToRad(WORLD3D.AZIMUTH)) > -0.1; };
  }

  const build0 = S._build;
  S._build = function (id) {
    const st = build0.call(this, id);
    st.blocks = st.blocks || [];
    if (id === 'island') island(st); else if (id === 'room') room(st); else street(st, id);
    st.scene.updateMatrixWorld(true);
    return st;
  };
})();

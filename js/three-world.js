'use strict';
/* =====================================================================
 * three-world.js — 3D 世界（取代 three-island.js）
 *
 * 3D 場景（three.js 負責 3D；HUD、名牌、按鈕、對話框仍由 p5 繪製）：
 *   island（島嶼地圖）、homeTown（住宅鎮）、financeTown（理財鎮）、lifeTown（生活鎮）
 *   其他場景（銀行、百貨、股市…）是介面面板，維持 2D。
 *
 * 共同規則
 *   - 透視攝影機從右上方斜俯視；滾輪改變該場景的 viewSize（畫面垂直方向看得到的世界高度）來縮放。
 *   - 日夜光影：今天花掉的 AP（player.apSpentToday）越多，越接近夜晚。
 *       0 AP 清晨 → 1 上午 → 2 中午 → 3 下午 → 4 傍晚 → 5 夜晚（路燈與窗戶亮起）。
 *     隔天 AP 重置後，光影會慢慢回到早晨。
 *   - 點擊小鎮／建築的邏輯沿用原本場景，只換掉偵測（Raycaster）與繪製。
 *   - three.js 沒載入或不支援 WebGL 時，自動退回原本的 2D 場景。
 *
 * 載入位置：home.js、life.js、bank.js 之後、main.js 之前。需要全域 THREE（r128）。
 * ===================================================================== */

const WORLD3D = {
  UNIT: 40,                  // 2D 地圖的幾個像素 = 1 個世界單位
  FOV: 35,                   // 透視攝影機垂直視角（度）
  AZIMUTH: 38,               // 水平方位（度）：0 = 從正南方看；越大越往「右邊」繞
  ELEVATION: 48,             // 仰角（度）：越大越接近俯視
  ZOOM_SPEED: 0.0012,        // 滾輪靈敏度
  ZOOM_EASE: 0.14,           // 縮放緩動（0–1）
  DAY_EASE: 0.035,           // 光影變化的緩動（越大變得越快）
  CAMERA_EASE: 0.16,         // 拖曳視角的緩動
  PLAYER_SPEED: 2.8,         // 角色移動速度（世界單位／秒）
  DRAG_THRESHOLD: 6          // 低於此位移視為點擊
};

// 各場景：攝影機看向的點、預設／最小／最大 viewSize、陰影範圍、霧的遠近
const STAGE_CFG = {
  island:      { target: [0.4, 0, 0.3],   view: 16, min: 6, max: 40, shadow: 14, fog: [45, 95] },
  homeTown:    { target: [-1.6, 0.9, 1.0], view: 15, min: 7, max: 34, shadow: 16, fog: [40, 100] },
  financeTown: { target: [-1.6, 0.9, 1.0], view: 15, min: 7, max: 34, shadow: 16, fog: [40, 100] },
  lifeTown:    { target: [-1.6, 0.9, 1.0], view: 15, min: 7, max: 34, shadow: 16, fog: [40, 100] }
};

const STREET_THEME = {
  homeTown:    { grass: '#8fd18a', road: '#6f7580', walk: '#d8d2c4', trees: 8 },
  financeTown: { grass: '#a5d6a0', road: '#6a7482', walk: '#dcd6c8', trees: 7 },
  lifeTown:    { grass: '#9bd68f', road: '#6f7580', walk: '#d8d2c4', trees: 9 }
};

/* =====================================================================
 * DayNight — 依今天花掉的 AP 決定時間；6 個關鍵影格（0–5 AP），之間線性內插
 * ===================================================================== */
const DayNight = {
  cur: 0, goal: 0, _ready: false, _P: null, _K: null,
  NAMES: ['🌅 清晨', '🌤️ 上午', '☀️ 中午', '🌇 下午', '🌆 傍晚', '🌙 夜晚'],

  // sky 天空與霧｜sun 太陽（夜晚是月光）顏色／強度／仰角／方位｜hemi 環境光｜night 夜晚程度（路燈、窗戶）
  KEYS: [
    { sky: '#a6dcff', sun: '#fff0d0', sunI: 0.85, elev: 28, azi: 80,   hs: '#dff1ff', hg: '#7a9a62', hi: 0.75, night: 0 },
    { sky: '#8fd3ff', sun: '#ffffff', sunI: 1.0,  elev: 50, azi: 65,   hs: '#dff1ff', hg: '#7a9a62', hi: 0.8,  night: 0 },
    { sky: '#7ec8f5', sun: '#fffbe8', sunI: 1.05, elev: 68, azi: 30,   hs: '#e4f3ff', hg: '#7a9a62', hi: 0.85, night: 0 },
    { sky: '#f0cf9a', sun: '#ffd49a', sunI: 0.95, elev: 30, azi: -20,  hs: '#ffe9c8', hg: '#7a8a5a', hi: 0.75, night: 0.05 },
    { sky: '#e8855f', sun: '#ff8a4c', sunI: 0.55, elev: 10, azi: -60,  hs: '#c8809a', hg: '#4a3a50', hi: 0.55, night: 0.45 },
    { sky: '#0c1a3c', sun: '#8fa8ff', sunI: 0.3,  elev: 45, azi: -120, hs: '#33457a', hg: '#141a33', hi: 0.6,  night: 1 }
  ],

  _prep() {
    if (this._ready) return;
    this._K = this.KEYS.map((k) => Object.assign({}, k, {
      sky: new THREE.Color(k.sky), sun: new THREE.Color(k.sun), hs: new THREE.Color(k.hs), hg: new THREE.Color(k.hg)
    }));
    this._P = { sky: new THREE.Color(), sun: new THREE.Color(), hs: new THREE.Color(), hg: new THREE.Color(), sunI: 0, elev: 0, azi: 0, hi: 0, night: 0 };
    this._ready = true;
  },

  /** 今天已花掉的 AP 比例 0–1 */
  progress() {
    const n = CONFIG.AP_PER_DAY || 5;
    return Math.max(0, Math.min(1, ((typeof player !== 'undefined' && player.apSpentToday) || 0) / n));
  },

  step() {
    this.goal = this.progress();
    this.cur += (this.goal - this.cur) * WORLD3D.DAY_EASE;
    if (Math.abs(this.goal - this.cur) < 0.0005) this.cur = this.goal;
  },

  sample(t) {
    this._prep();
    const K = this._K, P = this._P, x = Math.max(0, Math.min(1, t)) * (K.length - 1);
    const i = Math.min(K.length - 2, Math.floor(x)), f = x - i, a = K[i], b = K[i + 1];
    const L = (u, v) => u + (v - u) * f;
    P.sky.copy(a.sky).lerp(b.sky, f); P.sun.copy(a.sun).lerp(b.sun, f);
    P.hs.copy(a.hs).lerp(b.hs, f); P.hg.copy(a.hg).lerp(b.hg, f);
    P.sunI = L(a.sunI, b.sunI); P.elev = L(a.elev, b.elev); P.azi = L(a.azi, b.azi);
    P.hi = L(a.hi, b.hi); P.night = L(a.night, b.night);
    return P;
  },

  label() { return this.NAMES[Math.max(0, Math.min(5, Math.round(this.cur * 5)))]; }
};

/* =====================================================================
 * Stage3D — 共用的 renderer／攝影機／縮放，每個場景各有自己的 THREE.Scene
 * ===================================================================== */
const Stage3D = {
  ok: false, failed: false, stages: {}, cur: null, glow: [],

  world(x, y) { return { x: (x - CONFIG.CANVAS_W / 2) / WORLD3D.UNIT, z: (y - CONFIG.CANVAS_H / 2) / WORLD3D.UNIT }; },

  init() {
    if (this.ok) return true;
    if (this.failed) return false;
    if (typeof THREE === 'undefined') { this.failed = true; console.warn('[3D] 找不到 three.js，改用 2D 場景'); return false; }
    try {
      const host = document.getElementById('game');
      host.style.position = 'relative';
      const p5c = host.querySelector('canvas');
      if (p5c) { p5c.style.position = 'relative'; p5c.style.zIndex = '1'; }
      const wrap = document.createElement('div');
      wrap.style.cssText = 'position:absolute;left:0;top:0;right:0;bottom:0;z-index:0;pointer-events:none;display:none;';
      host.insertBefore(wrap, host.firstChild);
      this.wrap = wrap;
      const W = CONFIG.CANVAS_W, H = CONFIG.CANVAS_H;
      const r = new THREE.WebGLRenderer({ antialias: true, alpha: false });
      r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      r.setSize(W, H, false);                       // 內部解析度固定 960x600，外觀由 CSS 縮放
      r.shadowMap.enabled = true;
      r.shadowMap.type = THREE.PCFSoftShadowMap;
      wrap.appendChild(r.domElement);
      this.renderer = r;
      this.camera = new THREE.PerspectiveCamera(WORLD3D.FOV, W / H, 0.5, 220);
      this.raycaster = new THREE.Raycaster();
      this.ndc = new THREE.Vector2();
      this.tmp = new THREE.Vector3();
      this.ok = true;
    } catch (e) {
      this.failed = true;
      console.warn('[3D] 初始化失敗，改用 2D 場景：', e);
    }
    return this.ok;
  },

  /** 進入某個 3D 場景（第一次才建立）；回傳是否成功 */
  show(id) {
    if (!this.init()) return false;
    try {
      if (!this.stages[id]) this.stages[id] = this._build(id);
    } catch (e) {
      console.warn('[3D] 建立場景失敗（' + id + '），改用 2D：', e);
      this.failed = true; this.ok = false;
      return false;
    }
    this.cur = this.stages[id];
    this.wrap.style.display = 'block';
    return true;
  },
  hide() { if (this.wrap) this.wrap.style.display = 'none'; },

  resize() {
    if (!this.renderer) return;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(CONFIG.CANVAS_W, CONFIG.CANVAS_H, false);
  },

  /* ---------- 縮放 ---------- */
  zoomBy(delta) {
    const st = this.cur; if (!st) return;
    st.viewGoal = Math.max(st.cfg.min, Math.min(st.cfg.max, st.viewGoal * Math.exp(delta * WORLD3D.ZOOM_SPEED)));
  },
  setViewSize(v, instant) {
    const st = this.cur; if (!st) return;
    st.viewGoal = Math.max(st.cfg.min, Math.min(st.cfg.max, v));
    if (instant) st.viewNow = st.viewGoal;
  },

  _applyCamera(st) {
    const cam = this.camera;
    // viewSize ＝ 目標點那個距離上，畫面垂直方向看得到的世界高度 → 距離 = (viewSize / 2) / tan(fov / 2)
    const dist = (st.viewNow / 2) / Math.tan(THREE.MathUtils.degToRad(WORLD3D.FOV / 2));
    const az = THREE.MathUtils.degToRad(st.azimuthNow), el = THREE.MathUtils.degToRad(st.elevationNow);
    cam.position.set(
      st.target.x + dist * Math.cos(el) * Math.sin(az),
      st.target.y + dist * Math.sin(el),
      st.target.z + dist * Math.cos(el) * Math.cos(az));
    cam.lookAt(st.target);
    cam.updateMatrixWorld(true);
  },

  /* ---------- 偵測與座標 ---------- */
  /** 滑鼠指到的物件 key（小鎮 id 或建築 id），沒有就回傳 null */
  pick(mx, my) {
    const st = this.cur; if (!st) return null;
    this.ndc.set(mx / CONFIG.CANVAS_W * 2 - 1, -(my / CONFIG.CANVAS_H) * 2 + 1);
    this.raycaster.setFromCamera(this.ndc, this.camera);
    const hits = this.raycaster.intersectObjects(st.pickMeshes, false);
    return hits.length ? hits[0].object.userData.key : null;
  },

  /** 地面座標（用於滑鼠／觸控點選移動） */
  pickGround(mx, my) {
    const st = this.cur; if (!st || !st.groundMeshes.length) return null;
    this.ndc.set(mx / CONFIG.CANVAS_W * 2 - 1, -(my / CONFIG.CANVAS_H) * 2 + 1);
    this.raycaster.setFromCamera(this.ndc, this.camera);
    const hits = this.raycaster.intersectObjects(st.groundMeshes, false);
    return hits.length ? hits[0].point : null;
  },

  startDrag(x, y) {
    const st = this.cur; if (!st) return;
    st.drag = { x, y, totalX: 0, totalY: 0, moved: false };
  },

  dragBy(dx, dy) {
    const st = this.cur; if (!st || !st.drag) return;
    st.drag.totalX += dx; st.drag.totalY += dy;
    st.drag.moved = st.drag.moved || Math.hypot(st.drag.totalX, st.drag.totalY) > WORLD3D.DRAG_THRESHOLD;
    st.azimuthGoal -= dx * 0.008;
    st.elevationGoal = Math.max(25, Math.min(76, st.elevationGoal - dy * 0.008));
  },

  endDrag() {
    const st = this.cur; if (!st) return false;
    const moved = !!(st.drag && st.drag.moved);
    st.drag = null;
    return moved;
  },

  setDestinationFromScreen(mx, my) {
    const st = this.cur, p = this.pickGround(mx, my); if (!st || !p) return false;
    const limitX = st.id === 'island' ? 12 : 13;
    const limitZ = st.id === 'island' ? 12 : 8;
    st.player.target.set(
      Math.max(-limitX, Math.min(limitX, p.x)),
      st.player.baseY,
      Math.max(-limitZ, Math.min(limitZ, p.z)));
    st.player.keyboardDir.set(0, 0, 0);
    return true;
  },

  updateKeyboard() {
    const st = this.cur; if (!st || !st.player || typeof keyIsDown !== 'function') return;
    const left = keyIsDown(37), right = keyIsDown(39), up = keyIsDown(38), down = keyIsDown(40);
    if (!left && !right && !up && !down) {
      st.player.keyboardDir.set(0, 0, 0);
      return;
    }
    const az = THREE.MathUtils.degToRad(st.azimuthGoal);
    const horizontal = (right ? 1 : 0) - (left ? 1 : 0);
    const vertical = (up ? 1 : 0) - (down ? 1 : 0);
    const dir = st.player.keyboardDir;
    dir.set(
      horizontal * Math.cos(az) - vertical * Math.sin(az),
      0,
      -horizontal * Math.sin(az) - vertical * Math.cos(az));
    if (dir.lengthSq()) dir.normalize();
  },

  /** 某個物件上的錨點（'plate' 名牌、'icon' 浮空圖示）投影到畫布座標 */
  screenOf(key, anchor) {
    const it = this.cur.items[key];
    this.tmp.copy(it[anchor || 'plate']).project(this.camera);
    return { x: (this.tmp.x + 1) / 2 * CONFIG.CANVAS_W, y: (1 - this.tmp.y) / 2 * CONFIG.CANVAS_H };
  },

  /* ---------- 每幀 ---------- */
  frame(hoverKey) {
    const st = this.cur; if (!st) return;
    DayNight.step();
    const P = DayNight.sample(DayNight.cur);
    st.viewNow += (st.viewGoal - st.viewNow) * WORLD3D.ZOOM_EASE;
    if (Math.abs(st.viewGoal - st.viewNow) < 0.001) st.viewNow = st.viewGoal;
    st.azimuthNow += (st.azimuthGoal - st.azimuthNow) * WORLD3D.CAMERA_EASE;
    st.elevationNow += (st.elevationGoal - st.elevationNow) * WORLD3D.CAMERA_EASE;
    this._updatePlayer(st);
    this._applyCamera(st);
    this._light(st, P);
    if (st.anim) st.anim(frameCount);
    const t = frameCount;
    for (const key of Object.keys(st.items)) {
      const o = st.items[key], hov = key === hoverKey;
      o.lift += ((hov ? 0.14 : 0) - o.lift) * 0.2;
      o.group.position.y = o.baseY + o.lift;
      o.ring.material.opacity = hov ? 0.5 + 0.3 * Math.sin(t * 0.15) : 0;
    }
    this.renderer.render(st.scene, this.camera);
  },

  _updatePlayer(st) {
    const p = st.player; if (!p) return;
    const pos = p.pos, dir = p.dir;
    let distance = 0;
    if (p.keyboardDir.lengthSq() > 0) {
      dir.copy(p.keyboardDir);
    } else {
      dir.subVectors(p.target, pos);
      distance = dir.length();
      if (distance < 0.05) dir.set(0, 0, 0);
      else dir.normalize();
    }
    if (dir.lengthSq() > 0) {
      const step = p.keyboardDir.lengthSq() > 0
        ? WORLD3D.PLAYER_SPEED / CONFIG.FPS
        : Math.min(WORLD3D.PLAYER_SPEED / CONFIG.FPS, distance);
      pos.addScaledVector(dir, step);
      p.group.position.x = pos.x; p.group.position.z = pos.z;
      p.group.rotation.y = Math.atan2(dir.x, dir.z);
      p.walk += 0.18;
      p.leftLeg.rotation.x = Math.sin(p.walk) * 0.55;
      p.rightLeg.rotation.x = -Math.sin(p.walk) * 0.55;
      p.leftArm.rotation.x = -Math.sin(p.walk) * 0.45;
      p.rightArm.rotation.x = Math.sin(p.walk) * 0.45;
      p.group.position.y = p.baseY + Math.abs(Math.sin(p.walk * 2)) * 0.035;
    } else {
      p.leftLeg.rotation.x *= 0.8; p.rightLeg.rotation.x *= 0.8;
      p.leftArm.rotation.x *= 0.8; p.rightArm.rotation.x *= 0.8;
      p.group.position.y = p.baseY;
    }
    st.target.x += (pos.x - st.target.x) * 0.08;
    st.target.z += (pos.z - st.target.z) * 0.08;
  },

  /** 套用日夜光影 */
  _light(st, P) {
    st.scene.background.copy(P.sky);
    st.scene.fog.color.copy(P.sky);
    st.hemi.color.copy(P.hs); st.hemi.groundColor.copy(P.hg); st.hemi.intensity = P.hi;
    const e = THREE.MathUtils.degToRad(P.elev), a = THREE.MathUtils.degToRad(P.azi);
    st.sun.color.copy(P.sun); st.sun.intensity = P.sunI;
    st.sun.position.set(st.target.x + 30 * Math.cos(e) * Math.sin(a), st.target.y + 30 * Math.sin(e), st.target.z + 30 * Math.cos(e) * Math.cos(a));
    st.sun.target.position.copy(st.target);
    st.sun.target.updateMatrixWorld();
    for (const m of this.glow) m.emissiveIntensity = P.night * 1.5;
    for (const l of st.lamps) { l.mat.emissiveIntensity = P.night * 1.8; l.light.intensity = P.night * 2.0; }
  },

  /* =====================================================================
   * 建立場景
   * ===================================================================== */
  _mat(c, o) { return new THREE.MeshStandardMaterial(Object.assign({ color: c, roughness: 0.9, metalness: 0 }, o || {})); },
  _box(g, w, h, d, col, x, y, z) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), this._mat(col));
    m.position.set(x, y, z); g.add(m); return m;
  },
  _cyl(g, rt, rb, h, col, x, y, z, seg) {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg || 24), this._mat(col));
    m.position.set(x, y, z); g.add(m); return m;
  },
  _cone(g, r, h, col, x, y, z, seg) {
    const geo = new THREE.ConeGeometry(r, h, seg || 24);
    if (seg === 4) geo.rotateY(Math.PI / 4);        // 四角錐：邊對齊座標軸
    const m = new THREE.Mesh(geo, this._mat(col));
    m.position.set(x, y, z); g.add(m); return m;
  },
  /** 窗戶／門燈：夜晚會發光 */
  _win(g, w, h, d, x, y, z) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), this._mat('#bfe3f5', { emissive: '#ffcc66', emissiveIntensity: 0, roughness: 0.4 }));
    m.position.set(x, y, z); g.add(m);
    this.glow.push(m.material);
    return m;
  },
  _tree(parent, x, y, z, s) {
    const g = new THREE.Group();
    this._cyl(g, 0.07, 0.09, 0.4, '#6b4a2b', 0, 0.2, 0, 6);
    this._cone(g, 0.42, 0.7, '#3f8f4a', 0, 0.65, 0, 7);
    this._cone(g, 0.32, 0.55, '#58aa5e', 0, 1.05, 0, 7);
    g.scale.set(s, s, s);
    g.position.set(x, y, z);
    g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    parent.add(g);
  },
  _lamp(st, x, y, z) {
    const g = new THREE.Group();
    this._cyl(g, 0.05, 0.07, 2.2, '#3a3f4a', 0, 1.1, 0, 8);
    const mat = this._mat('#fff4cc', { emissive: '#ffd27a', emissiveIntensity: 0 });
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.17, 12, 8), mat);
    bulb.position.set(0, 2.3, 0); g.add(bulb);
    g.position.set(x, y, z);
    g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    st.scene.add(g);
    const light = new THREE.PointLight('#ffd9a0', 0, 11, 2);
    light.position.set(x, y + 2.3, z);
    st.scene.add(light);
    st.lamps.push({ mat, light });
  },

  _newStage(id) {
    const cfg = STAGE_CFG[id];
    const st = { id, cfg, scene: new THREE.Scene(), items: {}, pickMeshes: [], groundMeshes: [], lamps: [], anim: null,
      target: new THREE.Vector3(...cfg.target), viewNow: cfg.view, viewGoal: cfg.view,
      azimuthNow: WORLD3D.AZIMUTH, azimuthGoal: WORLD3D.AZIMUTH,
      elevationNow: WORLD3D.ELEVATION, elevationGoal: WORLD3D.ELEVATION, drag: null };
    st.scene.background = new THREE.Color('#9ad8ff');
    st.scene.fog = new THREE.Fog('#9ad8ff', cfg.fog[0], cfg.fog[1]);
    st.hemi = new THREE.HemisphereLight('#dff1ff', '#6f8f5a', 0.8);
    st.sun = new THREE.DirectionalLight('#fff4dc', 0.9);
    st.sun.castShadow = true;
    st.sun.shadow.mapSize.set(2048, 2048);
    const sc = st.sun.shadow.camera, s = cfg.shadow;
    sc.left = -s; sc.right = s; sc.top = s; sc.bottom = -s; sc.near = 1; sc.far = 90;
    st.sun.shadow.bias = -0.0006;
    st.scene.add(st.hemi, st.sun, st.sun.target);
    return st;
  },

  /** 登記一個可點擊／可 hover 的物件：group（會浮起）、ring（hover 光圈）、看不見的偵測物 */
  _register(st, key, group, baseY, pick, ring, plate, icon) {
    pick.userData.key = key;
    st.scene.add(pick);
    st.pickMeshes.push(pick);
    st.scene.add(ring);
    st.items[key] = { group, baseY, lift: 0, ring, plate, icon: icon || plate };
  },

  _build(id) {
    const st = this._newStage(id);
    if (id === 'island') this._buildIsland(st); else this._buildStreet(st, id);
    this._createPlayer(st);
    st.scene.updateMatrixWorld(true);
    return st;
  },

  /* ---------------- 島嶼 ---------------- */
  _buildIsland(st) {
    const S = st.scene, GRASS = 0.35;

    // 海（會輕輕起伏）
    const sea = new THREE.Mesh(new THREE.PlaneGeometry(160, 160, 80, 80), this._mat('#2c8ac4', { flatShading: true, roughness: 0.6 }));
    sea.rotation.x = -Math.PI / 2; sea.position.y = -0.15; sea.receiveShadow = true;
    S.add(sea);

    // 陸地：淺灘 → 沙灘 → 草地（小鎮圓台＋道路）
    const land = new THREE.Group();
    const shallowM = this._mat('#a0e0ee', { transparent: true, opacity: 0.4, depthWrite: false });
    const sandM = this._mat('#f1dfa8'), grassM = this._mat('#86c880'), roadM = this._mat('#cba56a'), dashM = this._mat('#f6e8c6');
    const strip = (a, b, w, h, y, mat) => {
      const dx = b.x - a.x, dz = b.z - a.z, len = Math.hypot(dx, dz);
      const m = new THREE.Mesh(new THREE.BoxGeometry(len, h, w), mat);
      m.position.set((a.x + b.x) / 2, y, (a.z + b.z) / 2);
      m.rotation.y = -Math.atan2(dz, dx);
      m.receiveShadow = true; land.add(m);
    };
    const disc = (p, r, h, y, mat) => {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 48), mat);
      m.position.set(p.x, y, p.z); m.receiveShadow = true; land.add(m);
    };
    const pos = {};
    for (const t of TOWNS) pos[t.id] = this.world(t.x, t.y);
    for (const [a, b] of ROADS) {
      strip(pos[a], pos[b], 5.2, 0.02, -0.1, shallowM);
      strip(pos[a], pos[b], 3.8, 0.5, 0.0, sandM);
      strip(pos[a], pos[b], 3.0, 0.7, 0.0, grassM);
      strip(pos[a], pos[b], 0.6, 0.06, 0.37, roadM);
      strip(pos[a], pos[b], 0.09, 0.07, 0.372, dashM);
    }
    for (const t of TOWNS) {
      const p = pos[t.id];
      disc(p, 3.3, 0.02, -0.1, shallowM); disc(p, 3.0, 0.5, 0.0, sandM); disc(p, 2.4, 0.7, 0.0, grassM);
    }
    S.add(land);

    const groundPick = new THREE.Mesh(new THREE.PlaneGeometry(26, 26), new THREE.MeshBasicMaterial({ visible: false }));
    groundPick.rotation.x = -Math.PI / 2; groundPick.position.y = 0.37;
    st.groundMeshes.push(groundPick); S.add(groundPick);

    // 樹（固定亂數）
    let seed = 12345;
    const rnd = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
    const trees = new THREE.Group();
    let placed = 0, guard = 0;
    while (placed < 30 && guard++ < 3000) {
      const [a, b] = ROADS[Math.floor(rnd() * ROADS.length)], A = pos[a], B = pos[b];
      const t = rnd(), side = rnd() < 0.5 ? -1 : 1, off = side * (0.95 + rnd() * 0.5);
      const dx = B.x - A.x, dz = B.z - A.z, len = Math.hypot(dx, dz);
      const px = A.x + dx * t - dz / len * off, pz = A.z + dz * t + dx / len * off;
      if (TOWNS.some((tw) => Math.hypot(px - pos[tw.id].x, pz - pos[tw.id].z) < 2.7)) continue;
      this._tree(trees, px, GRASS, pz, 0.85 + rnd() * 0.5);
      placed++;
    }
    S.add(trees);

    // 小鎮：建築、路燈、偵測與光圈
    for (const t of TOWNS) {
      const p = pos[t.id], g = new THREE.Group();
      g.position.set(p.x, GRASS, p.z);
      this._islandBuilding(g, t.id);
      g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
      S.add(g);
      this._lamp(st, p.x - 1.7, GRASS, p.z + 1.5);
      const pick = new THREE.Mesh(new THREE.CylinderGeometry(2.3, 2.3, 3.4, 16), new THREE.MeshBasicMaterial({ visible: false }));
      pick.position.set(p.x, GRASS + 1.6, p.z);
      const ring = new THREE.Mesh(new THREE.RingGeometry(2.55, 2.85, 56),
        new THREE.MeshBasicMaterial({ color: '#ffe98c', transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false }));
      ring.rotation.x = -Math.PI / 2; ring.position.set(p.x, GRASS + 0.06, p.z);
      this._register(st, t.id, g, GRASS, pick, ring, new THREE.Vector3(p.x, GRASS + 0.1, p.z + 2.5));
    }

    // 小船與雲
    const boat = new THREE.Group();
    this._box(boat, 1.4, 0.3, 0.5, '#7a5230', 0, 0.1, 0);
    const sh = new THREE.Shape(); sh.moveTo(0, 0); sh.lineTo(0, 1.3); sh.lineTo(0.8, 0); sh.lineTo(0, 0);
    const sail = new THREE.Mesh(new THREE.ShapeGeometry(sh), this._mat('#ffffff', { side: THREE.DoubleSide }));
    sail.position.set(-0.1, 0.25, 0); boat.add(sail);
    boat.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    boat.position.set(0, -0.05, 8);
    S.add(boat);
    const clouds = [];
    [[-9, 9, -9], [4, 10, 11], [14, 9, -12]].forEach((c) => {
      const g = new THREE.Group(), cm = this._mat('#ffffff', { transparent: true, opacity: 0.6, depthWrite: false });
      [[0, 0, 0, 1.4], [-1.3, -0.15, 0.2, 1.0], [1.4, -0.1, -0.1, 1.1]].forEach((s) => {
        const m = new THREE.Mesh(new THREE.SphereGeometry(s[3], 12, 8), cm);
        m.position.set(s[0], s[1], s[2]); m.scale.y = 0.55; g.add(m);
      });
      g.position.set(c[0], c[1], c[2]); S.add(g); clouds.push(g);
    });

    st.anim = (t) => {
      const pa = sea.geometry.attributes.position;
      for (let i = 0; i < pa.count; i++) {
        const x = pa.getX(i), y = pa.getY(i);
        pa.setZ(i, Math.sin(x * 0.35 + t * 0.03) * 0.05 + Math.cos(y * 0.3 + t * 0.025) * 0.05);
      }
      pa.needsUpdate = true;
      boat.position.x = ((t * 0.012) % 40) - 20;
      boat.position.y = -0.05 + Math.sin(t * 0.04) * 0.04;
      clouds.forEach((c, i) => { c.position.x += 0.004 * (i + 1); if (c.position.x > 24) c.position.x = -24; });
    };
  },

  _islandBuilding(g, id) {
    const B = (...a) => this._box(g, ...a), Cy = (...a) => this._cyl(g, ...a), Co = (...a) => this._cone(g, ...a), Wn = (...a) => this._win(g, ...a);
    if (id === 'homeTown') {
      [[-0.85, -0.15, '#f4a261'], [0.15, -0.35, '#e9c46a'], [-0.2, 0.45, '#8ecae6']].forEach(([x, z, c]) => {
        B(0.9, 0.7, 0.8, c, x, 0.35, z);
        Co(0.78, 0.55, '#c8553d', x, 0.975, z, 4);
        Wn(0.2, 0.32, 0.04, x, 0.22, z + 0.42);
      });
    } else if (id === 'financeTown') {
      B(2.1, 1.0, 1.4, '#e8eef7', 0, 0.5, 0);
      Co(1.45, 0.7, '#cfd9e8', 0, 1.35, 0, 4).scale.z = 0.85;
      for (let i = 0; i < 4; i++) Cy(0.07, 0.07, 0.9, '#9fb2cc', -0.75 + i * 0.5, 0.45, 0.78, 12);
      Cy(0.32, 0.32, 0.08, '#ffc933', 0, 1.98, 0, 24).rotation.x = Math.PI / 2;
    } else if (id === 'lifeTown') {
      B(2.0, 0.9, 1.3, '#f2c14e', 0, 0.45, 0);
      Co(1.45, 0.65, '#b5532f', 0, 1.225, 0, 4).scale.z = 0.75;
      Cy(0.2, 0.2, 0.06, '#ffffff', 0, 0.72, 0.66, 24).rotation.x = Math.PI / 2;
      B(0.3, 0.45, 0.05, '#7a5230', 0, 0.22, 0.66);
      Wn(0.4, 0.32, 0.04, -0.65, 0.5, 0.66); Wn(0.4, 0.32, 0.04, 0.65, 0.5, 0.66);
      Cy(0.025, 0.025, 1.5, '#555555', 1.35, 0.75, 0.3, 8);
      B(0.5, 0.3, 0.02, '#e5534b', 1.62, 1.35, 0.3);
    } else if (id === 'stockMarket') {
      B(2.3, 1.4, 0.6, '#1f3b57', 0, 0.7, 0);
      [18, 28, 14, 34, 24, 40].forEach((v, i) => {
        const h = v / 40;
        B(0.24, h, 0.1, [0, 1, 3, 5].indexOf(i) >= 0 ? '#4cd18b' : '#ff6b6b', -0.95 + i * 0.38, 0.12 + h / 2, 0.34);
      });
    } else if (id === 'mall') {
      B(2.6, 1.0, 1.3, '#f7d6df', 0, 0.5, 0);
      B(2.7, 0.1, 1.4, '#e9bccb', 0, 1.05, 0);
      for (let i = 0; i < 8; i++) B(2.6 / 8, 0.3, 0.7, i % 2 ? '#ffffff' : '#d4587a', -1.3 + 0.1625 + i * 0.325, 1.22, 0.35);
      Wn(0.6, 0.45, 0.04, -0.75, 0.5, 0.66); Wn(0.6, 0.45, 0.04, 0.75, 0.5, 0.66);
      B(0.35, 0.6, 0.04, '#7a5230', 0, 0.3, 0.66);
    }
  },

  /* ---------------- 小鎮街景（兩棟建築、人行道、馬路、路燈） ---------------- */
  _buildStreet(st, id) {
    const S = st.scene, th = STREET_THEME[id];
    const list = { homeTown: HOME_TOWN_BUILDINGS, financeTown: FINANCE_TOWN_BUILDINGS, lifeTown: LIFE_TOWN_BUILDINGS }[id];

    const ground = new THREE.Mesh(new THREE.PlaneGeometry(180, 180), this._mat(th.grass));
    ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; S.add(ground);
    st.groundMeshes.push(ground);
    const walk = this._box(S, 44, 0.12, 1.3, th.walk, -1.6, 0.06, 2.3);
    const road = this._box(S, 44, 0.06, 2.6, th.road, -1.6, 0.03, 4.5);
    walk.receiveShadow = true; road.receiveShadow = true;
    for (let i = -9; i <= 5; i++) this._box(S, 1.1, 0.07, 0.12, '#f6e8c6', -1.6 + i * 2.2, 0.065, 4.5).receiveShadow = true;

    // 建築
    for (const b of list) {
      const x = this.world(b.x, b.y).x, g = this._streetBuilding(b, x);
      S.add(g);
      const pick = new THREE.Mesh(new THREE.BoxGeometry(6.0, 4.6, 4.2), new THREE.MeshBasicMaterial({ visible: false }));
      pick.position.set(x, 2.3, -0.8);
      const ring = new THREE.Mesh(new THREE.PlaneGeometry(6.6, 4.8),
        new THREE.MeshBasicMaterial({ color: '#ffe98c', transparent: true, opacity: 0, depthWrite: false }));
      ring.rotation.x = -Math.PI / 2; ring.position.set(x, 0.02, -0.8);
      this._register(st, b.id, g, 0, pick, ring, new THREE.Vector3(x, 0.2, 2.5), new THREE.Vector3(x, 5.0, -0.8));
    }

    // 樹、灌木、長椅、路燈
    let seed = 777;
    const rnd = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
    for (let i = 0; i < th.trees; i++) {
      const x = -13 + rnd() * 22;
      if (list.some((b) => Math.abs(x - this.world(b.x, b.y).x) < 3.6)) { i--; if (rnd() < 0.2) i++; continue; }
      this._tree(S, x, 0, -3.5 - rnd() * 4, 1.1 + rnd() * 0.6);
    }
    const midX = (this.world(list[0].x, 0).x + this.world(list[1].x, 0).x) / 2;
    this._tree(S, midX, 0, 0.2, 1.2);
    [-1.6 - 8, midX, 5.6].forEach((x) => {
      const b = new THREE.Mesh(new THREE.SphereGeometry(0.45, 10, 8), this._mat('#58aa5e'));
      b.position.set(x + 0.9, 0.3, 1.2); b.castShadow = true; S.add(b);
    });
    const bench = new THREE.Group();
    this._box(bench, 1.4, 0.1, 0.45, '#8a5a2b', 0, 0.45, 0);
    this._box(bench, 1.4, 0.4, 0.07, '#8a5a2b', 0, 0.7, -0.2);
    this._box(bench, 0.08, 0.4, 0.4, '#3a3f4a', -0.6, 0.2, 0); this._box(bench, 0.08, 0.4, 0.4, '#3a3f4a', 0.6, 0.2, 0);
    bench.position.set(midX, 0.12, 2.1);
    bench.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    S.add(bench);
    [-9, midX - 3, midX + 3, 6].forEach((x) => this._lamp(st, x, 0.12, 2.8));

    // 雲
    const clouds = [];
    [[-8, 11, -10], [6, 12, -14]].forEach((c) => {
      const g = new THREE.Group(), cm = this._mat('#ffffff', { transparent: true, opacity: 0.6, depthWrite: false });
      [[0, 0, 0, 1.6], [-1.5, -0.15, 0.2, 1.1], [1.6, -0.1, -0.1, 1.2]].forEach((s) => {
        const m = new THREE.Mesh(new THREE.SphereGeometry(s[3], 12, 8), cm);
        m.position.set(s[0], s[1], s[2]); m.scale.y = 0.55; g.add(m);
      });
      g.position.set(c[0], c[1], c[2]); S.add(g); clouds.push(g);
    });
    st.anim = () => clouds.forEach((c, i) => { c.position.x += 0.004 * (i + 1); if (c.position.x > 26) c.position.x = -26; });
  },

  _createPlayer(st) {
    const app = (typeof player !== 'undefined' && player.appearance) || {};
    const g = new THREE.Group();
    const skin = this._mat(app.skin || '#f2c9a0');
    const hair = this._mat(app.hair || '#3b2a20');
    const top = this._mat(app.top || '#4a90d9');
    const bottom = this._mat(app.bottom || '#555555');
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.28, 20, 14), skin);
    head.position.y = 1.55; head.castShadow = true; g.add(head);
    const hairCap = new THREE.Mesh(new THREE.SphereGeometry(0.29, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), hair);
    hairCap.position.y = 1.67; hairCap.castShadow = true; g.add(hairCap);
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.8, 16), top);
    body.position.y = 1.02; body.castShadow = true; g.add(body);
    const armGeo = new THREE.CylinderGeometry(0.075, 0.075, 0.48, 10);
    const leftArm = new THREE.Mesh(armGeo, skin), rightArm = new THREE.Mesh(armGeo, skin);
    leftArm.position.set(-0.36, 1.05, 0); rightArm.position.set(0.36, 1.05, 0);
    leftArm.castShadow = rightArm.castShadow = true; g.add(leftArm, rightArm);
    const legGeo = new THREE.CylinderGeometry(0.09, 0.09, 0.48, 6);
    const leftLeg = new THREE.Mesh(legGeo, bottom), rightLeg = new THREE.Mesh(legGeo, bottom);
    leftLeg.position.set(-0.15, 0.38, 0); rightLeg.position.set(0.15, 0.38, 0);
    leftLeg.castShadow = rightLeg.castShadow = true; g.add(leftLeg, rightLeg);
    const start = st.id === 'island' ? new THREE.Vector3(0, 0.37, 4.8) : new THREE.Vector3(-1.6, 0, 6);
    g.position.copy(start); g.scale.setScalar(0.72); st.scene.add(g);
    st.player = {
      group: g, pos: start.clone(), target: start.clone(), dir: new THREE.Vector3(),
      keyboardDir: new THREE.Vector3(), baseY: start.y, walk: 0,
      leftArm, rightArm, leftLeg, rightLeg
    };
  },

  _streetBuilding(b, x) {
    const g = new THREE.Group(), W = 5.0, H = 2.6, D = 3.4, FZ = D / 2 + 0.02;
    const B = (...a) => this._box(g, ...a), Cy = (...a) => this._cyl(g, ...a);
    B(W + 0.2, 0.25, D + 0.2, '#5a4632', 0, 0.125, 0);
    B(W, H, D, b.wall, 0, H / 2 + 0.1, 0);
    const sh = new THREE.Shape();
    sh.moveTo(-W / 2 - 0.4, 0); sh.lineTo(W / 2 + 0.4, 0); sh.lineTo(0, 1.6); sh.closePath();
    const rg = new THREE.ExtrudeGeometry(sh, { depth: D + 0.5, bevelEnabled: false });
    rg.translate(0, 0, -(D + 0.5) / 2);
    const roof = new THREE.Mesh(rg, this._mat(b.roof));
    roof.position.y = H + 0.1; g.add(roof);
    B(0.9, 1.5, 0.08, '#7a5230', 0, 0.85, FZ);
    this._win(g, 0.95, 0.8, 0.08, -1.55, 1.5, FZ); this._win(g, 0.95, 0.8, 0.08, 1.55, 1.5, FZ);
    this._win(g, 0.08, 0.8, 0.95, W / 2 + 0.02, 1.5, -0.7); this._win(g, 0.08, 0.8, 0.95, W / 2 + 0.02, 1.5, 0.7);
    const top = H + 0.1, roofFront = (D + 0.5) / 2 + 0.02;
    if (b.id === 'home') {
      B(0.4, 1.2, 0.4, '#a0522d', 1.4, top + 0.7, -0.6);
    } else if (b.id === 'settlement' || b.id === 'school') {
      Cy(0.35, 0.35, 0.08, '#ffffff', 0, top + 0.65, roofFront, 24).rotation.x = Math.PI / 2;
      if (b.id === 'school') { Cy(0.03, 0.03, 2.4, '#555555', W / 2 + 0.4, 1.3, 0.8, 8); B(0.7, 0.4, 0.03, '#e5534b', W / 2 + 0.78, 2.2, 0.8); }
    } else if (b.id === 'bank') {
      for (let i = 0; i < 4; i++) Cy(0.13, 0.13, 2.4, '#e8eef7', -1.5 + i, 1.3, D / 2 + 0.45, 14);
      B(W + 0.2, 0.15, 1.0, '#cfd9e8', 0, 2.55, D / 2 + 0.45);
      Cy(0.42, 0.42, 0.1, '#ffc933', 0, top + 1.9, 0, 24).rotation.x = Math.PI / 2;
    } else if (b.id === 'antifraud') {
      Cy(0.25, 0.25, 0.4, '#e5534b', 0, top + 1.8, 0, 16);
      B(1.4, 0.5, 0.06, '#ffffff', 0, 2.35, FZ + 0.03);
    } else if (b.id === 'job') {
      B(W + 0.2, 0.12, 1.0, '#c8553d', 0, 2.3, D / 2 + 0.5);
      B(1.8, 0.45, 0.06, '#ffffff', 0, 2.8, FZ + 0.04);
    }
    g.position.set(x, 0, -0.8);
    g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    return g;
  }
};

/* =====================================================================
 * 場景外掛：沿用原本場景的 onEnter／按鈕／點擊邏輯，只換掉偵測與繪製
 * ===================================================================== */
function world3dPlate(label, x, y, hov) {
  const C = CONFIG.COLORS;
  push();
  textAlign(CENTER, CENTER); textStyle(BOLD); textSize(17);
  const w = textWidth(label) + 34, ly = y + (hov ? -2 : 0);
  noStroke();
  fill(0, 0, 0, 40); rect(x - w / 2 + 2, ly - 14 + 3, w, 30, 15);
  fill(hov ? '#fff4c2' : 255); rect(x - w / 2, ly - 14, w, 30, 15);
  fill(C.text); text(label, x, ly + 1);
  pop();
}

function world3dTooltip(lines, x, y) {
  push();
  textSize(14);
  let w = 0;
  for (const s of lines) w = Math.max(w, textWidth(s));
  w += 28;
  const h = lines.length * 22 + 16;
  const tx = Math.max(8, Math.min(CONFIG.CANVAS_W - w - 8, x - w / 2));
  const ty = Math.max(CONFIG.HUD_H + 8, Math.min(CONFIG.CANVAS_H - h - 8, y + 24));
  noStroke(); fill(14, 28, 46, 232); rect(tx, ty, w, h, 10);
  textAlign(LEFT, TOP);
  lines.forEach((s, i) => { fill(i === lines.length - 1 ? '#ffd966' : 255); text(s, tx + 14, ty + 10 + i * 22); });
  pop();
}

/** 左下角提示列：操作說明＋目前時間（AP 越花越晚） */
function world3dHint(text0) {
  const n = CONFIG.AP_PER_DAY || 5, used = Math.min(n, player.apSpentToday || 0);
  push();
  textSize(14); textAlign(LEFT, CENTER); noStroke();
  fill(0, 0, 0, 120); text(text0 + '　｜　' + DayNight.label() + '（今天已用 ' + used + '/' + n + ' AP）', 25, CONFIG.CANVAS_H - 39);
  fill(255, 255, 255, 235); text(text0 + '　｜　' + DayNight.label() + '（今天已用 ' + used + '/' + n + ' AP）', 24, CONFIG.CANVAS_H - 40);
  pop();
}

const Island3D = Object.assign({}, IslandScene, {
  onEnter() {
    IslandScene.onEnter.call(this);
    this._3d = Stage3D.show('island');
  },
  onExit() { Stage3D.hide(); },
  _townAt(x, y) {
    if (!this._3d) return IslandScene._townAt.call(this, x, y);
    const k = Stage3D.pick(x, y);
    return k ? townById(k) : null;
  },
  mouseWheel(delta) {
    if (!this._3d) return false;
    Stage3D.zoomBy(delta);
    return true;                       // 回傳 true：擋掉網頁本身的捲動
  },
  update() {
    IslandScene.update.call(this);
    if (this._3d) Stage3D.updateKeyboard();
  },
  mousePressed(x, y) {
    if (!this._3d) return IslandScene.mousePressed.call(this, x, y);
    Stage3D.startDrag(x, y);
    return true;
  },
  mouseDragged(x, y) {
    if (!this._3d) return;
    const st = Stage3D.cur;
    if (!st || !st.drag) return;
    Stage3D.dragBy(x - st.drag.x, y - st.drag.y);
    st.drag.x = x; st.drag.y = y;
  },
  mouseReleased(x, y) {
    if (!this._3d) return;
    if (Stage3D.endDrag()) return;
    if (IslandScene.mousePressed.call(this, x, y)) return;
    Stage3D.setDestinationFromScreen(x, y);
  },
  draw() {
    if (!this._3d) { IslandScene.draw.call(this); return; }
    clear();                           // 讓底下的 3D 畫面透出來
    Stage3D.frame(this.hover ? this.hover.id : null);
    for (const t of TOWNS) {
      const p = Stage3D.screenOf(t.id, 'plate');
      world3dPlate(t.emoji + ' ' + t.name, p.x, p.y, this.hover === t);
    }
    if (this.hover) {
      const p = Stage3D.screenOf(this.hover.id, 'plate');
      world3dTooltip(this.hover.features.concat(['👆 點擊前往']), p.x, p.y);
    }
    world3dHint('點擊小鎮前往・滾輪縮放');
    UI.drawAll(this.ui);
  }
});

/** 小鎮街景外掛：orig 是原本的場景物件，list 是它的建築資料，title 是畫面上方的標題 */
function makeStreet3D(orig, id, list, title) {
  return Object.assign({}, orig, {
    onEnter() {
      orig.onEnter.apply(this, arguments);
      this._3d = Stage3D.show(id);
    },
    onExit() { Stage3D.hide(); },
    _at(x, y) {
      if (!this._3d) return orig._at.call(this, x, y);
      const k = Stage3D.pick(x, y);
      return k ? list.find((b) => b.id === k) || null : null;
    },
    mouseWheel(delta) {
      if (!this._3d) return false;
      Stage3D.zoomBy(delta);
      return true;
    },
    update() {
      orig.update.apply(this, arguments);
      if (this._3d) Stage3D.updateKeyboard();
    },
    mousePressed(x, y) {
      if (!this._3d) return orig.mousePressed.apply(this, arguments);
      Stage3D.startDrag(x, y);
      return true;
    },
    mouseDragged(x, y) {
      if (!this._3d) return;
      const st = Stage3D.cur;
      if (!st || !st.drag) return;
      Stage3D.dragBy(x - st.drag.x, y - st.drag.y);
      st.drag.x = x; st.drag.y = y;
    },
    mouseReleased(x, y) {
      if (!this._3d) return;
      if (Stage3D.endDrag()) return;
      if (orig.mousePressed.apply(this, [x, y])) return;
      Stage3D.setDestinationFromScreen(x, y);
    },
    draw() {
      if (!this._3d) { orig.draw.call(this); return; }
      clear();
      Stage3D.frame(this.hover ? this.hover.id : null);
      push();
      textAlign(CENTER, CENTER); textStyle(BOLD); textSize(34);
      stroke(0, 0, 0, 120); strokeWeight(6); fill(255);
      text(title, CONFIG.CANVAS_W / 2, 108);
      pop();
      const bob = Math.sin(frameCount * 0.06) * 4;
      for (const b of list) {
        const hov = this.hover === b;
        const ic = Stage3D.screenOf(b.id, 'icon'), p = Stage3D.screenOf(b.id, 'plate');
        push(); textAlign(CENTER, CENTER); textSize(hov ? 44 : 38); text(b.icon, ic.x, ic.y + bob - (hov ? 6 : 0)); pop();
        world3dPlate(b.name, p.x, p.y, hov);
      }
      if (this.hover) {
        const p = Stage3D.screenOf(this.hover.id, 'plate');
        world3dTooltip([this.hover.desc, '👆 點擊進入'], p.x, p.y);
      }
      world3dHint('點擊建築進入・滾輪縮放');
      UI.drawAll(this.ui);
    }
  });
}

// 有 three.js 才換成 3D（main.js 的 setup() 會統一註冊 MapScenes）
if (typeof THREE !== 'undefined') {
  MapScenes.island = Island3D;
  MapScenes.homeTown = makeStreet3D(HomeTownScene, 'homeTown', HOME_TOWN_BUILDINGS, '🏘️ 住宅鎮');
  MapScenes.financeTown = makeStreet3D(FinanceTownScene, 'financeTown', FINANCE_TOWN_BUILDINGS, '🏦 理財鎮');
  MapScenes.lifeTown = makeStreet3D(LifeTownScene, 'lifeTown', LIFE_TOWN_BUILDINGS, '🎓 生活鎮');
} else console.warn('[3D] three.js 沒有載入，維持 2D 場景');

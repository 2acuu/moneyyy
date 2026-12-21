'use strict';
/* =====================================================================
 * three-island.js — 3D 島嶼地圖（three.js 負責 3D，p5.js 負責 HUD／標籤／對話框）
 *
 * 做法：
 *   - 在 #game 裡放一個 three.js 的 canvas（在 p5 畫布「下面」），島嶼場景畫面時 p5 先 clear() 變透明，
 *     3D 畫面就會透出來；HUD、小鎮名牌、按鈕、對話框仍然是 p5 畫的，完全不用改。
 *   - 透視攝影機（PerspectiveCamera）從「右上方」斜俯視島嶼（AZIMUTH 往右轉、ELEVATION 抬高）。
 *   - 滾輪改變 viewSize（＝目標點附近畫面垂直方向看得到幾個世界單位），攝影機距離由 viewSize 換算，並有緩動。
 *   - 滑鼠偵測用 Raycaster；點擊小鎮的移動／AP 扣除邏輯沿用 IslandScene.mousePressed，不重寫。
 *   - 如果 three.js 沒載入或瀏覽器不支援 WebGL，會自動退回原本的 2D 島嶼。
 *
 * 載入位置：map.js 之後、main.js 之前（index.html 在 main.js 前面加一行即可）。
 * 需要：<script src=".../three.js/r128/three.min.js">（全域 THREE）
 * ===================================================================== */

const ISLAND3D = {
  UNIT: 40,                  // 2D 地圖的幾個像素 = 1 個世界單位
  FOV: 35,                   // 透視攝影機垂直視角（度）
  AZIMUTH: 38,               // 水平方位（度）：0 = 從正南方看；越大越往「右邊」繞
  ELEVATION: 48,             // 仰角（度）：越大越接近俯視
  LOOK_AT: [0.4, 0, 0.3],    // 攝影機看向的點
  VIEW_SIZE: 16,             // 預設 viewSize
  VIEW_MIN: 6,               // 最大放大（viewSize 最小值）
  VIEW_MAX: 40,              // 最大縮小（viewSize 最大值）
  ZOOM_SPEED: 0.0012,        // 滾輪靈敏度（越大縮放越快）
  ZOOM_EASE: 0.14            // 縮放緩動（0–1，越大越快到位）
};

const Stage3D = {
  ok: false, failed: false,
  viewGoal: ISLAND3D.VIEW_SIZE, viewNow: ISLAND3D.VIEW_SIZE,

  /* ---------- 座標轉換 ---------- */
  world(x, y) { return { x: (x - CONFIG.CANVAS_W / 2) / ISLAND3D.UNIT, z: (y - CONFIG.CANVAS_H / 2) / ISLAND3D.UNIT }; },

  /* ---------- 初始化 ---------- */
  init() {
    if (this.ok) return true;
    if (this.failed) return false;
    if (typeof THREE === 'undefined') { this.failed = true; console.warn('[3D] 找不到 three.js，改用 2D 島嶼'); return false; }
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
      const r = new THREE.WebGLRenderer({ antialias: true });
      r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      r.setSize(W, H, false);                       // 內部解析度固定 960x600，外觀由 CSS 縮放（和 p5 畫布一樣）
      r.shadowMap.enabled = true;
      r.shadowMap.type = THREE.PCFSoftShadowMap;
      wrap.appendChild(r.domElement);
      this.renderer = r;

      this.scene = new THREE.Scene();
      this.scene.background = new THREE.Color('#2a86c0');
      this.scene.fog = new THREE.Fog('#2a86c0', 45, 95);
      this.camera = new THREE.PerspectiveCamera(ISLAND3D.FOV, W / H, 0.5, 200);
      this.target = new THREE.Vector3(...ISLAND3D.LOOK_AT);
      this.raycaster = new THREE.Raycaster();
      this.ndc = new THREE.Vector2();
      this.tmp = new THREE.Vector3();

      this._buildWorld();
      this._applyCamera();
      this.scene.updateMatrixWorld(true);
      this.ok = true;
    } catch (e) {
      this.failed = true;
      console.warn('[3D] 初始化失敗，改用 2D 島嶼：', e);
    }
    return this.ok;
  },

  show() { if (this.init()) this.wrap.style.display = 'block'; return this.ok; },
  hide() { if (this.wrap) this.wrap.style.display = 'none'; },

  /* ---------- 建立世界 ---------- */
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

  _buildWorld() {
    const S = this.scene, GRASS = 0.35;
    this.GRASS = GRASS;

    // 光線
    S.add(new THREE.HemisphereLight('#dff1ff', '#6f8f5a', 0.8));
    const sun = new THREE.DirectionalLight('#fff4dc', 0.85);
    sun.position.set(9, 18, 8);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const sc = sun.shadow.camera;
    sc.left = -13; sc.right = 13; sc.top = 13; sc.bottom = -13; sc.near = 1; sc.far = 60;
    sun.shadow.bias = -0.0006;
    S.add(sun);

    // 海（會輕輕起伏）
    const sg = new THREE.PlaneGeometry(160, 160, 80, 80);
    this.sea = new THREE.Mesh(sg, this._mat('#2c8ac4', { flatShading: true, roughness: 0.6 }));
    this.sea.rotation.x = -Math.PI / 2;
    this.sea.position.y = -0.15;
    this.sea.receiveShadow = true;
    S.add(this.sea);

    // 陸地：淺灘 → 沙灘 → 草地（小鎮圓台＋道路）
    const land = new THREE.Group();
    const shallowM = this._mat('#a0e0ee', { transparent: true, opacity: 0.4, depthWrite: false });
    const strip = (a, b, w, h, y, mat) => {
      const dx = b.x - a.x, dz = b.z - a.z, len = Math.hypot(dx, dz);
      const m = new THREE.Mesh(new THREE.BoxGeometry(len, h, w), mat);
      m.position.set((a.x + b.x) / 2, y, (a.z + b.z) / 2);
      m.rotation.y = -Math.atan2(dz, dx);
      m.castShadow = false; m.receiveShadow = true;
      land.add(m); return m;
    };
    const disc = (p, r, h, y, mat) => {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 48), mat);
      m.position.set(p.x, y, p.z); m.receiveShadow = true; land.add(m); return m;
    };
    const sandM = this._mat('#f1dfa8'), grassM = this._mat('#86c880'), roadM = this._mat('#cba56a'), dashM = this._mat('#f6e8c6');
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
      disc(p, 3.3, 0.02, -0.1, shallowM);
      disc(p, 3.0, 0.5, 0.0, sandM);
      disc(p, 2.4, 0.7, 0.0, grassM);
    }
    S.add(land);

    // 樹（固定亂數：每次位置都一樣）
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
      const g = new THREE.Group();
      this._cyl(g, 0.07, 0.09, 0.4, '#6b4a2b', 0, 0.2, 0, 6);
      this._cone(g, 0.42, 0.7, '#3f8f4a', 0, 0.65, 0, 7);
      this._cone(g, 0.32, 0.55, '#58aa5e', 0, 1.05, 0, 7);
      const s = 0.85 + rnd() * 0.5;
      g.scale.set(s, s, s);
      g.position.set(px, GRASS, pz);
      trees.add(g); placed++;
    }
    S.add(trees);

    // 小鎮建築與滑鼠偵測用的看不見圓柱
    this.towns = {};
    this.pickMeshes = [];
    for (const t of TOWNS) {
      const g = new THREE.Group(), p = pos[t.id];
      g.position.set(p.x, GRASS, p.z);
      this._building(g, t.id);
      g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
      S.add(g);
      const pick = new THREE.Mesh(new THREE.CylinderGeometry(2.3, 2.3, 3.4, 16), new THREE.MeshBasicMaterial({ visible: false }));
      pick.position.set(p.x, GRASS + 1.6, p.z);
      pick.userData.townId = t.id;
      S.add(pick);
      this.pickMeshes.push(pick);
      const ring = new THREE.Mesh(new THREE.RingGeometry(2.55, 2.85, 56),
        new THREE.MeshBasicMaterial({ color: '#ffe98c', transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false }));
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(p.x, GRASS + 0.06, p.z);
      S.add(ring);
      this.towns[t.id] = { group: g, ring, pos: p, lift: 0 };
    }

    // 小船
    const boat = new THREE.Group();
    this._box(boat, 1.4, 0.3, 0.5, '#7a5230', 0, 0.1, 0);
    const sh = new THREE.Shape(); sh.moveTo(0, 0); sh.lineTo(0, 1.3); sh.lineTo(0.8, 0); sh.lineTo(0, 0);
    const sail = new THREE.Mesh(new THREE.ShapeGeometry(sh), this._mat('#ffffff', { side: THREE.DoubleSide }));
    sail.position.set(-0.1, 0.25, 0);
    boat.add(sail);
    boat.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    boat.position.set(0, -0.05, 8);
    S.add(boat);
    this.boat = boat;

    // 雲
    this.clouds = [];
    [[-9, 9, -9], [4, 10, 11], [14, 9, -12]].forEach((c) => {
      const g = new THREE.Group();
      const cm = this._mat('#ffffff', { transparent: true, opacity: 0.6, depthWrite: false });
      [[0, 0, 0, 1.4], [-1.3, -0.15, 0.2, 1.0], [1.4, -0.1, -0.1, 1.1]].forEach((s) => {
        const m = new THREE.Mesh(new THREE.SphereGeometry(s[3], 12, 8), cm);
        m.position.set(s[0], s[1], s[2]); m.scale.y = 0.55; g.add(m);
      });
      g.position.set(c[0], c[1], c[2]);
      S.add(g); this.clouds.push(g);
    });
  },

  /** 各小鎮的建築（沿用 2D 地圖的配色，面向 +z） */
  _building(g, id) {
    const B = (...a) => this._box(g, ...a), Cy = (...a) => this._cyl(g, ...a), Co = (...a) => this._cone(g, ...a);
    if (id === 'homeTown') {
      [[-0.85, -0.15, '#f4a261'], [0.15, -0.35, '#e9c46a'], [-0.2, 0.45, '#8ecae6']].forEach(([x, z, c]) => {
        B(0.9, 0.7, 0.8, c, x, 0.35, z);
        Co(0.78, 0.55, '#c8553d', x, 0.975, z, 4);
        B(0.2, 0.32, 0.04, '#fff8e7', x, 0.16, z + 0.42);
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
      B(0.4, 0.32, 0.04, '#bfe3f5', -0.65, 0.5, 0.66); B(0.4, 0.32, 0.04, '#bfe3f5', 0.65, 0.5, 0.66);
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
      B(0.6, 0.45, 0.04, '#bfe3f5', -0.75, 0.5, 0.66); B(0.6, 0.45, 0.04, '#bfe3f5', 0.75, 0.5, 0.66);
      B(0.35, 0.6, 0.04, '#7a5230', 0, 0.3, 0.66);
    }
  },

  /* ---------- 攝影機與縮放 ---------- */
  /** 滾輪：delta > 0 縮小（viewSize 變大），delta < 0 放大 */
  zoomBy(delta) {
    const I = ISLAND3D;
    this.viewGoal = Math.max(I.VIEW_MIN, Math.min(I.VIEW_MAX, this.viewGoal * Math.exp(delta * I.ZOOM_SPEED)));
  },
  setViewSize(v, instant) {
    const I = ISLAND3D;
    this.viewGoal = Math.max(I.VIEW_MIN, Math.min(I.VIEW_MAX, v));
    if (instant) this.viewNow = this.viewGoal;
  },

  _applyCamera() {
    const I = ISLAND3D, cam = this.camera;
    // viewSize ＝ 目標點那個距離上、畫面垂直方向看得到的世界高度 → 距離 = (viewSize / 2) / tan(fov / 2)
    const dist = (this.viewNow / 2) / Math.tan(THREE.MathUtils.degToRad(I.FOV / 2));
    const az = THREE.MathUtils.degToRad(I.AZIMUTH), el = THREE.MathUtils.degToRad(I.ELEVATION);
    cam.position.set(
      this.target.x + dist * Math.cos(el) * Math.sin(az),
      this.target.y + dist * Math.sin(el),
      this.target.z + dist * Math.cos(el) * Math.cos(az));
    cam.lookAt(this.target);
    cam.updateMatrixWorld(true);
  },

  /* ---------- 偵測與座標 ---------- */
  pickTown(mx, my) {
    this.ndc.set(mx / CONFIG.CANVAS_W * 2 - 1, -(my / CONFIG.CANVAS_H) * 2 + 1);
    this.raycaster.setFromCamera(this.ndc, this.camera);
    const hits = this.raycaster.intersectObjects(this.pickMeshes, false);
    return hits.length ? townById(hits[0].object.userData.townId) : null;
  },

  /** 小鎮名牌的畫面位置（在小鎮南邊一點） */
  labelPos(id) {
    const p = this.towns[id].pos;
    this.tmp.set(p.x, this.GRASS + 0.1, p.z + 2.5).project(this.camera);
    return { x: (this.tmp.x + 1) / 2 * CONFIG.CANVAS_W, y: (1 - this.tmp.y) / 2 * CONFIG.CANVAS_H };
  },

  /* ---------- 每幀 ---------- */
  frame(hoverId) {
    const t = frameCount;
    this.viewNow += (this.viewGoal - this.viewNow) * ISLAND3D.ZOOM_EASE;
    if (Math.abs(this.viewGoal - this.viewNow) < 0.001) this.viewNow = this.viewGoal;
    this._applyCamera();

    const pa = this.sea.geometry.attributes.position;
    for (let i = 0; i < pa.count; i++) {
      const x = pa.getX(i), y = pa.getY(i);
      pa.setZ(i, Math.sin(x * 0.35 + t * 0.03) * 0.05 + Math.cos(y * 0.3 + t * 0.025) * 0.05);
    }
    pa.needsUpdate = true;

    this.boat.position.x = ((t * 0.012) % 40) - 20;
    this.boat.position.y = -0.05 + Math.sin(t * 0.04) * 0.04;
    this.clouds.forEach((c, i) => { c.position.x += 0.004 * (i + 1); if (c.position.x > 24) c.position.x = -24; });

    for (const id of Object.keys(this.towns)) {
      const o = this.towns[id], hov = id === hoverId;
      o.lift += ((hov ? 0.14 : 0) - o.lift) * 0.2;
      o.group.position.y = this.GRASS + o.lift;
      o.ring.material.opacity = hov ? 0.65 + 0.3 * Math.sin(t * 0.15) : 0;
    }
    this.renderer.render(this.scene, this.camera);
  }
};

/* =====================================================================
 * Island3D — 沿用 IslandScene 的 onEnter／按鈕／點擊移動邏輯，只換掉偵測與繪製
 * ===================================================================== */
const Island3D = Object.assign({}, IslandScene, {
  onEnter() {
    IslandScene.onEnter.call(this);
    Stage3D.show();
  },

  onExit() { Stage3D.hide(); },

  _townAt(x, y) {
    if (!Stage3D.ok) return IslandScene._townAt.call(this, x, y);
    return Stage3D.pickTown(x, y);
  },

  mouseWheel(delta) {
    if (!Stage3D.ok) return false;
    Stage3D.zoomBy(delta);
    return true;                       // 回傳 true：擋掉網頁本身的捲動
  },

  draw() {
    if (!Stage3D.ok) { IslandScene.draw.call(this); return; }
    const C = CONFIG.COLORS;
    clear();                           // 讓底下的 3D 畫面透出來
    Stage3D.frame(this.hover ? this.hover.id : null);

    for (const t of TOWNS) {
      const hov = this.hover === t, p = Stage3D.labelPos(t.id);
      push();
      textAlign(CENTER, CENTER);
      textStyle(BOLD); textSize(17);
      const label = t.emoji + ' ' + t.name;
      const w = textWidth(label) + 34, ly = p.y + (hov ? -2 : 0);
      noStroke();
      fill(0, 0, 0, 40); rect(p.x - w / 2 + 2, ly - 14 + 3, w, 30, 15);
      fill(hov ? '#fff4c2' : 255); rect(p.x - w / 2, ly - 14, w, 30, 15);
      fill(C.text); text(label, p.x, ly + 1);
      pop();
    }

    if (this.hover) {
      const t = this.hover, p = Stage3D.labelPos(t.id);
      push();
      textSize(14);
      const lines = t.features.concat(['👆 點擊前往']);
      let w = 0;
      for (const s of lines) w = Math.max(w, textWidth(s));
      w += 28;
      const h = lines.length * 22 + 16;
      const x = Math.max(8, Math.min(CONFIG.CANVAS_W - w - 8, p.x - w / 2));
      const y = Math.max(CONFIG.HUD_H + 8, Math.min(CONFIG.CANVAS_H - h - 8, p.y + 24));
      noStroke(); fill(14, 28, 46, 232); rect(x, y, w, h, 10);
      fill(255); textAlign(LEFT, TOP);
      for (let i = 0; i < lines.length; i++) {
        fill(i === lines.length - 1 ? '#ffd966' : 255);
        text(lines[i], x + 14, y + 10 + i * 22);
      }
      pop();
    }

    push();
    textSize(14); fill(255, 255, 255, 220); textAlign(LEFT, CENTER);
    text('點擊小鎮前往・滾輪縮放', 24, CONFIG.CANVAS_H - 40);
    pop();
    UI.drawAll(this.ui);
  }
});

// 有 three.js 才換成 3D（main.js 的 setup() 會統一註冊 MapScenes）
if (typeof THREE !== 'undefined') MapScenes.island = Island3D;
else console.warn('[3D] three.js 沒有載入，維持 2D 島嶼');

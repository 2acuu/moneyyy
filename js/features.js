'use strict';
/* features.js：背景音樂、AP 用完自動換日、機車、公車。放在 enhance.js 之後載入。 */

/* ---------- 1. 背景音樂（Web Audio 合成，不需音檔） ---------- */
const Music = {
  on: true, vol: 1, ctx: null, step: 0,
  notes: [262, 330, 392, 440, 392, 330, 294, 330, 349, 440, 523, 440, 392, 330, 294, 0],
  tone(freq, type, vol, len) {
    const c = this.ctx, o = c.createOscillator(), g = c.createGain(), t = c.currentTime;
    o.type = type; o.frequency.value = freq;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(Math.max(0.0001, vol * this.vol), t + 0.03);
    g.gain.exponentialRampToValueAtTime(0.001, t + len);
    o.connect(g); g.connect(c.destination); o.start(t); o.stop(t + len);
  },
  start() {                                  // 瀏覽器規定：要有點擊或按鍵後才能出聲
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC || !this.on) return;
    if (this.ctx) { this.ctx.resume(); return; }
    this.ctx = new AC();
    setInterval(() => {
      if (!this.on || this.ctx.state !== 'running') return;
      const i = this.step++ % this.notes.length;
      if (this.notes[i]) this.tone(this.notes[i], 'triangle', 0.05, 0.6);
      if (i % 4 === 0) this.tone([131, 147, 175, 147][i / 4], 'sine', 0.06, 1.5);
    }, 380);
  },
  toggle() {
    this.on = !this.on;
    if (this.on) this.start(); else if (this.ctx) this.ctx.suspend();
    UI.toast(this.on ? '音樂已開啟' : '音樂已關閉');
  }
};
['pointerdown', 'keydown'].forEach((e) => addEventListener(e, () => Music.start(), true));

/* ---------- 2. AP 用完自動到下一天 ---------- */
let apWait = 0;
const update0 = SceneManager.update;
SceneManager.update = function () {
  update0.apply(this, arguments);
  const idle = player.progress.setupDone && !player.progress.bankrupt && player.ap <= 0 &&
    !this._tr && !UI.hasModal() && !['title', 'ending', 'weeklyReport', 'drive'].includes(this.current);
  apWait = idle ? apWait + 1 : 0;
  if (apWait === 1) UI.toast('今天的 AP 用完了，即將進入下一天');
  if (apWait > 120) { apWait = 0; Day.present(Day.end()); }   // 約 2 秒後
};

/* ---------- 3、4. 機車與公車（需要 3D） ---------- */
(function () {
  if (typeof THREE === 'undefined') return;
  const LOOP = ['homeTown', 'financeTown', 'stockMarket', 'mall', 'lifeTown'];
  const at = (id) => { const t = townById(id), w = Stage3D.world(t.x, t.y); return { x: w.x * ISLE, z: w.z * ISLE }; };
  const stopPos = (id) => ({ x: at(id).x + 1.8, z: at(id).z + 1.6 });
  const front = (id) => ({ x: at(id).x, z: at(id).z + 2.7 });
  const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
  function leg(a, b) {                         // 兩鎮之間的行車路線
    const A = at(a), B = at(b), mix = (t) => ({ x: A.x + (B.x - A.x) * t, z: A.z + (B.z - A.z) * t });
    if (a === 'stockMarket' && b === 'mall') {
      const m = at(b);
      return [front(a), { x: m.x - 3.5, z: m.z + 0.2 }, front(b)];
    }
    return [front(a), mix(0.3), mix(0.7), front(b)];
  }
  function route(from, to) {                   // 環狀路線，走站數較少的方向
    const n = LOOP.length, i = LOOP.indexOf(from), j = LOOP.indexOf(to);
    const dir = (j - i + n) % n <= n / 2 ? 1 : -1, pts = [];
    for (let k = i; k !== j; k = (k + dir + n) % n) pts.push(...leg(LOOP[k], LOOP[(k + dir + n) % n]));
    return pts;
  }
  const loopPts = LOOP.flatMap((id, i) => leg(id, LOOP[(i + 1) % LOOP.length]));

  /* 地圖上的站牌與行駛中的公車 */
  let bus = null, busIndex = 0;
  const build0 = Stage3D._build;
  Stage3D._build = function (id) {
    const st = build0.call(this, id);
    if (id !== 'island') return st;
    const box = (g, w, h, d, c, x, y, z) => { this._box(g, w, h, d, c, x, y, z).castShadow = true; };
    for (const t of LOOP) {
      const g = new THREE.Group(), p = stopPos(t);
      box(g, 0.08, 1.3, 0.08, '#4a5260', 0, 0.65, 0);
      box(g, 0.55, 0.4, 0.08, '#1f6fd8', 0, 1.45, 0);
      box(g, 0.35, 0.08, 0.1, '#ffffff', 0, 1.45, 0);
      box(g, 0.9, 0.1, 0.3, '#8a5a2b', -0.6, 0.3, 0);
      g.position.set(p.x, 0.35, p.z); st.scene.add(g);
    }
    bus = new THREE.Group();
    box(bus, 0.7, 0.65, 1.5, '#2e9e5b', 0, 0.55, 0);
    box(bus, 0.72, 0.25, 1.3, '#bfe3f5', 0, 0.68, 0);
    for (const x of [-0.36, 0.36]) for (const z of [-0.5, 0.5]) box(bus, 0.12, 0.28, 0.28, '#1d1d1d', x, 0.18, z);
    bus.position.set(loopPts[0].x, 0.38, loopPts[0].z); st.scene.add(bus);
    st.scene.updateMatrixWorld(true);
    return st;
  };
  function follow(obj, pts, i, step) {         // 沿路點前進，回傳下一個路點
    const t = pts[i], p = obj.position, d = Math.hypot(t.x - p.x, t.z - p.z);
    if (d <= step) return i + 1;
    p.x += (t.x - p.x) / d * step; p.z += (t.z - p.z) / d * step;
    obj.rotation.y = Math.atan2(t.x - p.x, t.z - p.z);
    return i;
  }
  const frame0 = Stage3D.frame;
  Stage3D.frame = function (hover) {
    if (this.cur && this.cur.id === 'island' && bus) busIndex = follow(bus, loopPts, busIndex, 0.025) % loopPts.length;
    frame0.call(this, hover);
  };

  /* 第一視角場景 */
  function onRoad(x, z) {
    const u = { x: x / ISLE, z: z / ISLE };
    const ps = TOWNS.map((t) => Stage3D.world(t.x, t.y));
    if (ps.some((p) => dist(p, u) < 1)) return false;                  // 建築物
    if (Stage3D.cur.blocks.some(([bx, bz, w, d]) => Math.abs(x - bx) < w / 2 && Math.abs(z - bz) < d / 2)) return false;
    if (ps.some((p) => dist(p, u) < 2.4)) return true;
    return ROADS.some(([a, b]) => {
      const A = Stage3D.world(townById(a).x, townById(a).y), B = Stage3D.world(townById(b).x, townById(b).y);
      const dx = B.x - A.x, dz = B.z - A.z;
      const t = Math.max(0, Math.min(1, ((u.x - A.x) * dx + (u.z - A.z) * dz) / (dx * dx + dz * dz)));
      return Math.hypot(u.x - A.x - dx * t, u.z - A.z - dz * t) < 1.4;
    });
  }
  const keys = new Set();
  addEventListener('keydown', (e) => { keys.add(e.code); });
  addEventListener('keyup', (e) => keys.delete(e.code));
  addEventListener('blur', () => keys.clear());

  function arrive(id) { player.progress.townId = id; changeScene(id); }

  const Drive = {
    hud: true, clockActive: true,
    onEnter(p) {
      Object.assign(this, { mode: p.mode, to: p.to, i: 0, look: 0, done: false });
      keys.clear();
      Stage3D.show('island');
      const st = Stage3D.cur;
      st.av.visible = false; bus.visible = false;
      this.cam = new THREE.PerspectiveCamera(70, innerWidth / innerHeight, 0.1, 220);
      this.me = new THREE.Object3D();
      const s = front(p.from);
      this.me.position.set(s.x, 0, s.z);
      this.me.rotation.y = Math.PI / 2;
      this.path = p.mode === 'bus' ? route(p.from, p.to) : null;
      this.exitBtn = UI.button({ w: 130, h: 40, label: p.mode === 'bus' ? '提前下車' : '停車回地圖', style: 'secondary', onClick: () => changeScene('island') });
      this.enterBtn = UI.button({ w: 220, h: 48, label: '', visible: false, onClick: () => arrive(this.near) });
      this.ui = [this.exitBtn, this.enterBtn];
    },
    onExit() { Stage3D.cur.av.visible = true; bus.visible = true; Stage3D.hide(); },
    pads() {                                   // 觸控／滑鼠方向鍵
      const W = CONFIG.CANVAS_W, H = CONFIG.CANVAS_H;
      return [['◀', W - 214, H - 74, 'ArrowLeft'], ['▲', W - 144, H - 144, 'ArrowUp'], ['▼', W - 144, H - 74, 'ArrowDown'], ['▶', W - 74, H - 74, 'ArrowRight']];
    },
    update() {
      const step = Math.min(0.05, deltaTime / 1000);
      if (UI.hasModal() || SceneManager._tr) return;
      const pad = mouseIsPressed && this.pads().find(([, x, y]) => mouseX >= x && mouseX <= x + 60 && mouseY >= y && mouseY <= y + 60);
      const on = (a, b) => keys.has(a) || keys.has(b) || !!(pad && pad[3] === a);
      const turn = (on('ArrowLeft', 'KeyA') ? 1 : 0) - (on('ArrowRight', 'KeyD') ? 1 : 0);
      const m = this.me;
      if (this.mode === 'bus') {
        this.look = Math.max(-1.6, Math.min(1.6, this.look + turn * step * 1.5));
        if (this.i < this.path.length) this.i = follow(m, this.path, this.i, step * 4);
        else if (!this.done) { this.done = true; arrive(this.to); }
        return;
      }
      const go = on('ArrowUp', 'KeyW') ? { bike: 3.5, scooter: 6, car: 8 }[this.mode] : on('ArrowDown', 'KeyS') ? -2.5 : (pad && turn ? 2 : 0);
      m.rotation.y += turn * step * 2;
      const nx = m.position.x + Math.sin(m.rotation.y) * go * step, nz = m.position.z + Math.cos(m.rotation.y) * go * step;
      if (go && onRoad(nx, nz)) m.position.set(nx, 0, nz);
      this.near = LOOP.find((id) => dist(at(id), m.position) < 3);
      this.enterBtn.visible = !!this.near;
      if (this.near) this.enterBtn.label = '進入' + townById(this.near).name + '（Enter）';
    },
    keyPressed(k, code) { if (code === ENTER && this.mode !== 'bus' && this.near) arrive(this.near); },
    draw() {
      const st = Stage3D.cur, cam = this.cam, p = this.me.position, a = this.me.rotation.y + this.look;
      const W = CONFIG.CANVAS_W, H = CONFIG.CANVAS_H;
      clear();
      DayNight.step(); Stage3D._light(st, DayNight.sample(DayNight.cur));
      if (st.anim) st.anim(frameCount);
      const eye = { bus: 1.65, bike: 1.5, scooter: 1.35, car: 1.15 }[this.mode];
      cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix();
      cam.position.set(p.x, eye, p.z);
      cam.lookAt(p.x + Math.sin(a) * 4, eye - 0.5, p.z + Math.cos(a) * 4);
      cam.updateMatrixWorld(true);
      Stage3D.renderer.render(st.scene, cam);
      for (const id of LOOP) {
        const v = new THREE.Vector3(at(id).x, 2.6, at(id).z).project(cam);
        if (v.z < 1 && Math.abs(v.x) < 1 && Math.abs(v.y) < 1) world3dPlate(townById(id).emoji + ' ' + townById(id).name, (v.x + 1) / 2 * W, (1 - v.y) / 2 * H, false);
      }
      push(); noStroke();
      if (this.mode === 'bus') {                // 車窗框與扶手
        fill('#2e9e5b'); rect(0, CONFIG.HUD_H, W, 26); rect(0, H - 100, W, 100);
        fill('#26313d'); rect(0, 0 + CONFIG.HUD_H, 22, H); rect(W - 22, CONFIG.HUD_H, 22, H); rect(W * 0.28, CONFIG.HUD_H, 12, H - 156);
        fill('#f2b134'); rect(W * 0.72, CONFIG.HUD_H, 10, H - 156);
      } else if (this.mode === 'car') {         // A 柱、儀表板、方向盤
        fill('#1f2630'); quad(0, CONFIG.HUD_H, 40, CONFIG.HUD_H, 150, H - 130, 0, H - 100); quad(W, CONFIG.HUD_H, W - 40, CONFIG.HUD_H, W - 150, H - 130, W, H - 100);
        rect(0, H - 130, W, 130, 30, 30, 0, 0);
        noFill(); stroke('#0d1116'); strokeWeight(22); circle(W * 0.35, H, 250);
        push(); translate(W * 0.35, H); rotate((keys.has('ArrowLeft') ? -0.5 : 0) + (keys.has('ArrowRight') ? 0.5 : 0)); line(-120, 0, 120, 0); line(0, 0, 0, -120); pop();
      } else if (this.mode === 'bike') {        // 細龍頭與車鈴
        stroke('#2f80ed'); strokeWeight(12); line(W * 0.3, H - 90, W * 0.7, H - 90); line(W / 2, H - 90, W / 2, H);
        stroke('#20252c'); strokeWeight(18); line(W * 0.27, H - 90, W * 0.33, H - 90); line(W * 0.67, H - 90, W * 0.73, H - 90);
        noStroke(); fill('#d9dee6'); circle(W * 0.37, H - 108, 30);
      } else {                                  // 龍頭、後照鏡與儀表
        stroke('#20252c'); strokeWeight(20); line(W * 0.22, H - 70, W * 0.78, H - 70); line(W / 2, H - 70, W / 2, H);
        strokeWeight(5); line(W * 0.3, H - 70, W * 0.24, H - 170); line(W * 0.7, H - 70, W * 0.76, H - 170);
        fill('#9fc7de'); ellipse(W * 0.24, H - 180, 80, 46); ellipse(W * 0.76, H - 180, 80, 46);
        noStroke(); fill('#d9372b'); rect(W / 2 - 80, H - 100, 160, 100, 40, 40, 0, 0);
      }
      noStroke(); fill(255); textAlign(CENTER, CENTER); textSize(16);
      text(this.mode === 'bus' ? '開往' + townById(this.to).name + '，左右鍵看風景' : '方向鍵或 WASD 移動，靠近建築可進入', W / 2, H - 30);
      pop();
      Object.assign(this.exitBtn, { x: 30, y: CONFIG.HUD_H + 40 });
      Object.assign(this.enterBtn, { x: W / 2 - 110, y: CONFIG.HUD_H + 40 });
      UI.drawAll(this.ui);
      for (const [label, x, y] of this.pads()) UI.drawButton(UI.button({ x, y, w: 60, h: 60, label, style: 'ghost' }));
    },
    mousePressed(x, y) { return UI.clickAll(this.ui, x, y); }
  };
  MapScenes.drive = Drive;
  EVENT_RULES.excludeScenes.push('drive');

  /* 地圖上的兩個乘車按鈕 */
  const here = () => player.progress.townId || 'homeTown';
  const RIDE = { bike: ['腳踏車', 'bike_basic', 0], scooter: ['機車', 'scooter', 30], car: ['汽車', 'car', 60] };
  function ride(mode) {
    const [name, item, fuel] = RIDE[mode], m = COMMUTE_MODES[mode];
    const warn = (t) => UI.toast(t, { type: 'warn' });
    if (!(player.inventory[item] > 0)) return warn('你還沒有' + name + '，請先到百貨鎮購買');
    if (player.ap < m.travelAp) return warn('AP 不夠，需要 ' + m.travelAp + ' AP');
    if (fuel && player.monthlyFixed.commuteMode !== mode && !Finance.pay(fuel, 'commute', { kind: 'need', methods: ['cash'] }).ok) return warn('現金不足，付不出油錢 $' + fuel);
    if (m.travelAp) Player.spendAp(m.travelAp);
    if (m.travelEnergy) Player.add('energy', -m.travelEnergy);
    if (m.moodPerTrip && player.weekly.bikeMoodGain < 3) { player.weekly.bikeMoodGain++; Player.add('mood', m.moodPerTrip); }
    changeScene('drive', { mode, from: here() });
  }
  function takeBus() {
    const av = Stage3D.cur.av.position;
    const from = LOOP.find((id) => dist(stopPos(id), av) < 2.5);
    if (!from) return UI.toast('請先走到公車站牌旁（藍色牌子）', { type: 'warn' });
    const free = player.monthlyFixed.commuteMode === 'bus';
    UI.dialog({
      title: townById(from).name + '站', icon: '🚌',
      body: (free ? '你有公車月費，這趟免費。' : '單程票價 $15。') + '\n體力 −1，要搭到哪裡？',
      buttons: LOOP.filter((id) => id !== from).map((to) => ({
        label: townById(to).name,
        onClick: () => {
          if (!free && !Finance.pay(15, 'commute', { kind: 'need', methods: ['cash'] }).ok) return UI.toast('現金不足，付不出車資', { type: 'warn' });
          Player.add('energy', -1);
          changeScene('drive', { mode: 'bus', from, to });
        }
      })).concat([{ label: '取消', cancel: true }])
    });
  }
  const I = MapScenes.island, enter0 = I.onEnter, draw0 = I.draw;
  I.onEnter = function () {
    enter0.call(this);
    if (!this._3d) return;
    this.rides = [['🚲 腳踏車', () => ride('bike')], ['🛵 機車', () => ride('scooter')], ['🚗 汽車', () => ride('car')], ['🚌 公車', takeBus]]
      .map(([label, onClick], i) => UI.button({ x: 16 + i * 118, w: 112, h: 40, label, onClick }));
    this.ui.push(...this.rides);
  };
  I.draw = function () {
    if (this.rides) this.rides.forEach((b) => { b.y = CONFIG.HUD_H + 12; });
    draw0.call(this);
  };
})();

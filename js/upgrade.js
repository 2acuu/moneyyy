'use strict';
/* upgrade.js：必須放在 polish.js 之後。 */

/* ---------- 1. 全遊戲字型 ---------- */
const GAME_FONT = '"Chiron GoRound TC"';
CONFIG.FONT = GAME_FONT + ',"Segoe UI Emoji","Apple Color Emoji",sans-serif';
{
  const s = document.createElement('style');
  s.textContent = 'body,body *,body::after,input,button{font-family:' + GAME_FONT + ',sans-serif!important}';
  document.head.appendChild(s);
}
// 3D 招牌是畫成圖片的，字型載入後要重建一次標題背景
Promise.all(['400', '700'].map((w) => document.fonts.load(w + ' 88px ' + GAME_FONT, '理財島嶼雞排奶茶早餐店洗衣自助鐘錶行代書葉牛肉麵影印機車蚵仔煎豆花')))
  .then(() => {
    if (typeof Stage3D === 'undefined' || SceneManager.current !== 'title' || !Stage3D.stages.island) return;
    delete Stage3D.stages.island;
    if (Stage3D.show('island')) Stage3D.setViewSize(24, true);
  }).catch(() => {});

/* ---------- 6. 字體放大（小鎮標題 3 倍） ---------- */
{
  const setup0 = window.setup;
  window.setup = function () {
    setup0.apply(this, arguments);
    const size0 = window.textSize.bind(window);
    const big = (n) => {
      if (n === 34) return 102;                 // 小鎮大標題 ×3
      if (n === 24) return 30;                  // 面板標題受版面高度限制
      if (n === 26) return 36;
      if (n <= 12) return 15;
      if (n === 13) return 16;
      if (n <= 15) return 17;
      return n <= 22 ? n + 2 : n;
    };
    window.textSize = (n) => (n === undefined ? size0() : size0(big(n)));
  };
}

/* ---------- 3. 介面美化 ---------- */
Object.assign(CONFIG.COLORS, {
  primary: '#007c85', primaryHover: '#006068', panel: '#fffcf5', panelBorder: '#a9d3ce',
  text: '#14384a', textMuted: '#587180', hudBg: 'rgba(8,52,68,0.95)'
});
UI.card = function (x, y, w, h, r = 20) {
  push();
  drawingContext.shadowColor = 'rgba(10,50,70,0.22)';
  drawingContext.shadowBlur = 18;
  drawingContext.shadowOffsetY = 6;
  stroke(CONFIG.COLORS.panelBorder); strokeWeight(2); fill(CONFIG.COLORS.panel);
  rect(x, y, w, h, r);
  pop();
};
UI.drawButton = function (b) {
  if (b.visible === false) return;
  const C = CONFIG.COLORS, en = this._enabled(b);
  const hov = !this._blocked() && this._hit(b, mouseX, mouseY);
  const look = {
    secondary: [hov ? '#dff2ef' : '#fffcf5', '#a9d3ce', C.text],
    danger: [hov ? C.dangerHover : C.danger, '#a8362f', '#ffffff'],
    ghost: [hov ? 'rgba(255,255,255,0.3)' : 'rgba(255,255,255,0.16)', 'rgba(255,255,255,0.5)', '#ffffff'],
    primary: [hov ? C.primaryHover : C.primary, '#00474d', '#ffffff']
  };
  const [bg, edge, fg] = en ? (look[b.style] || look.primary) : ['#d5dde0', '#bcc7cc', '#7a8a92'];
  const lift = hov && en ? -2 : 0, r = Math.min(16, b.h / 2);
  push();
  noStroke(); fill(edge); rect(b.x, b.y + 3, b.w, b.h, r);
  stroke(edge); strokeWeight(1.5); fill(bg); rect(b.x, b.y + lift, b.w, b.h, r);
  noStroke(); fill(fg); textAlign(CENTER, CENTER); textStyle(BOLD); textSize(b.size || 16);
  translate(b.x + b.w / 2, b.y + b.h / 2 + 1 + lift);
  scale(Math.min(1, (b.w - 10) / Math.max(1, textWidth(b.label))));   // 字太長時自動縮小
  text(b.label, 0, 0);
  pop();
  if (hov) {
    if (en) this.hover = true;
    else if (b.tip) this._tipHover = { text: b.tip, x: mouseX, y: mouseY };
  }
};

/* ---------- 2、4、5. 3D 世界 ---------- */
if (typeof THREE !== 'undefined') (function () {
  const S = Stage3D;

  /* 建築變大、道路變寬 */
  function enlarge(st, id) {
    const island = id === 'island', k = island ? 1.5 : 1.2;
    st.blocks = st.blocks || [];
    for (const it of Object.values(st.items)) {
      it.group.scale.set(k, k, k);
      if (island) {
        const p = it.group.position;
        st.blocks.push([p.x, p.z, 3.6, 2.2]);      // 放大後的建築不可穿過
      } else {
        it.group.position.z = -1.3;                 // 往後退，不擋住人行道
        it.icon.y = 5.9;
      }
    }
    st.scene.traverse((o) => {
      const g = o.geometry && o.geometry.parameters;
      if (island) {
        if (!g || o.geometry.type !== 'BoxGeometry') return;
        if (g.height === 0.06 && g.depth === 1.4) o.scale.z = 1.35;        // 路面
        else if (g.height === 0.7 && g.depth === 3) o.scale.z = 1.25;      // 草地
        else if (g.height === 0.5 && g.depth === 3.8) o.scale.z = 1.2;     // 沙灘
        else if (g.height === 0.02 && g.depth === 5.2) o.scale.z = 1.15;   // 淺灘
      } else {
        if (g && g.depth === 2.6 && g.width === 44) { o.scale.z = 1.5; o.position.z = 5; }
        else if (g && g.depth === 0.12 && g.height === 0.07) o.position.z = 5;
        else if (o.isGroup && o.position.z === 6.8) o.position.z = 7.8;    // 攤車移出馬路
      }
    });
  }
  const build0 = S._build;
  S._build = function (id) {
    const pets = player.pets;
    if (id === 'room') player.pets = [];           // 小屋不再放固定不動的寵物
    let st;
    try { st = build0.call(this, id); } finally { player.pets = pets; }
    if (id !== 'room') enlarge(st, id);
    st.scene.updateMatrixWorld(true);
    return st;
  };

  /* 寵物模型 */
  function makePet(type) {
    const g = new THREE.Group();
    const c = { cat: '#f4a261', dog: '#9d6b45', hamster: '#f2d29b' }[type] || '#bbbbbb';
    const box = (w, h, d, col, x, y, z) => { S._box(g, w, h, d, col, x, y, z).castShadow = true; };
    box(0.28, 0.24, 0.46, c, 0, 0.24, 0);
    box(0.3, 0.28, 0.26, c, 0, 0.45, 0.3);
    const tall = type === 'cat' ? 0.14 : 0.09;
    for (const x of [-0.1, 0.1]) {
      box(0.08, tall, 0.06, c, x, 0.62, 0.28);
      box(0.045, 0.045, 0.02, '#222222', x * 0.7, 0.48, 0.44);
      for (const z of [-0.14, 0.14]) box(0.08, 0.14, 0.08, c, x, 0.07, z);
    }
    if (type !== 'hamster') box(0.07, 0.26, 0.07, c, 0, 0.44, -0.26);
    if (type === 'hamster') g.scale.setScalar(0.75);
    return g;
  }
  function followPets(st) {
    const av = st.av, list = player.pets.slice(0, 5), key = list.map((p) => p.type).join();
    if (st.petKey !== key) {
      (st.pets || []).forEach((g) => st.scene.remove(g));
      st.pets = list.map((p, i) => {
        const g = makePet(p.type);
        g.position.set(av.position.x + 0.6 * (i + 1), av.position.y, av.position.z + 0.3);
        st.scene.add(g);
        return g;
      });
      st.petKey = key;
    }
    let lead = av.position;
    st.pets.forEach((g, i) => {
      g.visible = av.visible && SceneManager.current !== 'title';
      const p = g.position, dx = lead.x - p.x, dz = lead.z - p.z, d = Math.hypot(dx, dz), gap = i ? 0.6 : 0.9;
      let hop = 0;
      if (d > 8) p.set(lead.x + 0.6, p.y, lead.z);
      else if (d > gap && !sleeping) {
        const step = (d - gap) * 0.12;
        p.x += dx / d * step; p.z += dz / d * step;
        g.rotation.y = Math.atan2(dx, dz);
        if (step > 0.008) hop = Math.abs(Math.sin(frameCount * 0.3 + i)) * 0.1;
      }
      p.y = (sleeping ? 0.06 : av.position.y) + hop;
      lead = p;
    });
  }

  /* 睡覺：角色躺到床上，再執行原本的結束今天 */
  let sleeping = null;
  function lie(st) {
    const av = st.av;
    av.position.set(-3, 1, -0.75);                 // 腳的位置；頭落在枕頭上
    av.rotation.set(-Math.PI / 2, 0, 0);
    av.userData.legs.concat(av.userData.arms).forEach((l) => { l.rotation.x = 0; });
    if (!sleeping.quilt) {
      const q = S._box(st.scene, 1.6, 0.18, 1.55, '#4a90d9', -3, 1.18, -1.1);
      sleeping.quilt = q; sleeping.st = st;
    }
  }
  const light0 = S._light;                         // 在角色移動之後、畫面輸出之前
  S._light = function (st, P) {
    light0.call(this, st, P);
    if (!st.av) return;
    if (sleeping && st.id === 'room') lie(st);
    followPets(st);
  };
  const confirm0 = UI.confirm;
  UI.confirm = function (o) {
    if (o.title === '結束今天' && SceneManager.current === 'home' && HomeScene._3d) {
      const done = o.onOk;
      o = Object.assign({}, o, { onOk: () => {
        const hold = { type: 'sleep' };            // 睡覺期間暫停操作，畫面變暗
        UI._queue.push(hold);
        sleeping = {};
        setTimeout(() => {
          const { quilt, st } = sleeping;
          if (quilt) {
            st.scene.remove(quilt);
            st.av.rotation.set(0, 0, 0);
            st.av.position.set(-1.6, 0.06, -1);    // 起床站在床邊
          }
          sleeping = null;
          UI._queue.splice(UI._queue.indexOf(hold), 1);
          done();
        }, 3000);
      } });
    }
    return confirm0.call(this, o);
  };
  const house0 = HomeScene._drawHouse;
  HomeScene._drawHouse = function () {
    house0.call(this);
    if (!sleeping) return;
    push(); textAlign(CENTER, CENTER); textStyle(BOLD); fill(255); textSize(40);
    text('💤 晚安…', CONFIG.CANVAS_W / 2, 100);
    pop();
  };
})();

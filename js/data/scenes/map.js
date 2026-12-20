'use strict';
/* =====================================================================
 * scenes/map.js — 標題畫面、島嶼地圖、五個小鎮的「建置中」頁面
 * 這個檔只「定義」場景（MapScenes），由 main.js 的 setup() 統一註冊。
 * ===================================================================== */

/* ---------- 小鎮資料（位置、說明；之後的小鎮場景檔會沿用這些 id） ---------- */
const TOWNS = [
  { id: 'homeTown',    name: '住宅鎮', emoji: '🏠', x: 170, y: 350, color: '#f08a4b',
    features: ['玩家小屋：生活費與固定支出設定', '結算屋：每週結算與期末雷達圖'] },
  { id: 'financeTown', name: '理財鎮', emoji: '🏦', x: 395, y: 205, color: '#3d85c6',
    features: ['銀行：儲蓄、複利、緊急預備金、信用卡', '防詐中心：案例教學與挑戰題'] },
  { id: 'lifeTown',    name: '生活鎮', emoji: '🎓', x: 430, y: 420, color: '#e0a526',
    features: ['打工：賺錢但消耗體力與學業', '學校：上課、作業、考試、操場運動'] },
  { id: 'stockMarket', name: '模擬股市', emoji: '📈', x: 705, y: 205, color: '#2e9e6b',
    features: ['指數型 ETF 與熱門個股', '平日 09:00–14:00 開盤'] },
  { id: 'mall',        name: '百貨鎮', emoji: '🛍️', x: 745, y: 430, color: '#d4587a',
    features: ['商品、通勤工具、家具、寵物用品', '刮刮樂與樂透'] }
];
// 相連的道路（決定陸地怎麼連在一起）
const ROADS = [
  ['homeTown', 'financeTown'], ['homeTown', 'lifeTown'], ['financeTown', 'lifeTown'],
  ['financeTown', 'stockMarket'], ['lifeTown', 'mall'], ['stockMarket', 'mall']
];
const townById = (id) => TOWNS.find(t => t.id === id);

/* ---------- 地圖美術：靜態部分只畫一次，存進 p5.Graphics 重複貼上 ---------- */
const MapArt = {
  ready: false, sea: null, land: null,

  ensure() {
    if (this.ready) return;
    const W = CONFIG.CANVAS_W, H = CONFIG.CANVAS_H;

    // 1) 海面漸層
    const sea = createGraphics(W, H);
    sea.pixelDensity(1);
    sea.noStroke();
    for (let y = 0; y < H; y += 4) {
      const k = y / H;
      sea.fill(lerp(44, 18, k), lerp(138, 88, k), lerp(196, 150, k));
      sea.rect(0, y, W, 4);
    }

    // 2) 陸地（透明底）：淺灘 → 沙灘 → 草地 → 道路 → 樹 → 各鎮建築
    const L = createGraphics(W, H);
    L.pixelDensity(1);
    L.noFill();
    L.strokeCap(ROUND);
    L.strokeJoin(ROUND);
    const strokeLand = (weight, col, bumps) => {
      L.stroke(col);
      L.strokeWeight(weight);
      for (const [a, b] of ROADS) {
        const A = townById(a), B = townById(b);
        L.line(A.x, A.y, B.x, B.y);
      }
      for (const t of TOWNS) L.point(t.x, t.y);
      for (const bp of bumps) L.point(bp[0], bp[1]);
    };
    // 讓海岸線不要太死板的小突起
    const bumps = [[300, 330], [560, 300], [585, 200], [290, 190], [95, 300], [800, 320], [560, 440], [250, 450]];
    strokeLand(210, 'rgba(160,224,238,0.38)', bumps);
    strokeLand(168, '#f1dfa8', bumps);
    strokeLand(136, '#86c880', bumps.map(b => b));

    // 道路（土色底＋淡色虛線中心線）
    L.stroke('#cba56a');
    L.strokeWeight(22);
    for (const [a, b] of ROADS) { const A = townById(a), B = townById(b); L.line(A.x, A.y, B.x, B.y); }
    L.stroke('#f6e8c6');
    L.strokeWeight(3);
    L.drawingContext.setLineDash([10, 12]);
    for (const [a, b] of ROADS) { const A = townById(a), B = townById(b); L.line(A.x, A.y, B.x, B.y); }
    L.drawingContext.setLineDash([]);

    // 樹：用固定公式產生位置（不用 random，每次畫面都一樣）
    const segDist = (px, py, ax, ay, bx, by) => {
      const dx = bx - ax, dy = by - ay;
      const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
      return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
    };
    let seed = 12345;
    const rnd = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
    let placed = 0, guard = 0;
    L.noStroke();
    while (placed < 34 && guard++ < 4000) {
      const px = 40 + rnd() * (W - 80), py = 90 + rnd() * (H - 120);
      let onGrass = false;
      for (const [a, b] of ROADS) {
        const A = townById(a), B = townById(b);
        const d = segDist(px, py, A.x, A.y, B.x, B.y);
        if (d < 52 && d > 24) { onGrass = true; break; }
      }
      if (!onGrass) continue;
      if (TOWNS.some(t => Math.hypot(px - t.x, py - t.y) < 92)) continue;
      L.fill('#6b4a2b'); L.rect(px - 2, py - 2, 4, 12, 1);
      L.fill('#3f8f4a'); L.circle(px, py - 8, 22);
      L.fill('#58aa5e'); L.circle(px - 3, py - 11, 12);
      placed++;
    }

    for (const t of TOWNS) this._townArt(L, t);

    this.sea = sea;
    this.land = L;
    this.ready = true;
  },

  _townArt(g, t) {
    const x = t.x, y = t.y;
    g.strokeWeight(1.5);
    g.stroke('#5a4632');
    switch (t.id) {
      case 'homeTown':
        for (const h of [[-34, -6, '#f4a261'], [6, -14, '#e9c46a'], [-8, 18, '#8ecae6']]) {
          g.fill(h[2]); g.rect(x + h[0] - 17, y + h[1] - 12, 34, 26, 3);
          g.fill('#c8553d'); g.triangle(x + h[0] - 22, y + h[1] - 12, x + h[0] + 22, y + h[1] - 12, x + h[0], y + h[1] - 34);
          g.fill('#fff8e7'); g.rect(x + h[0] - 5, y + h[1] + 2, 10, 12, 2);
        }
        break;
      case 'financeTown':
        g.fill('#e8eef7'); g.rect(x - 38, y - 8, 76, 38, 2);
        g.fill('#cfd9e8'); g.triangle(x - 46, y - 8, x + 46, y - 8, x, y - 38);
        g.noStroke(); g.fill('#9fb2cc');
        for (let i = 0; i < 4; i++) g.rect(x - 30 + i * 19, y - 4, 7, 30);
        g.stroke('#8a6a10'); g.strokeWeight(1.5); g.fill('#ffc933'); g.circle(x, y - 17, 17);
        g.noStroke(); g.fill('#8a6a10'); g.rect(x - 1.5, y - 23, 3, 12);
        break;
      case 'lifeTown':
        g.fill('#f2c14e'); g.rect(x - 40, y - 10, 80, 36, 2);
        g.fill('#b5532f'); g.triangle(x - 46, y - 10, x + 46, y - 10, x, y - 34);
        g.fill('#fff'); g.circle(x, y - 18, 14);
        g.stroke('#333'); g.line(x, y - 18, x, y - 23); g.line(x, y - 18, x + 4, y - 16);
        g.stroke('#5a4632'); g.fill('#7a5230'); g.rect(x - 7, y + 8, 14, 18, 2);
        g.fill('#bfe3f5'); g.rect(x - 32, y, 14, 12); g.rect(x + 18, y, 14, 12);
        g.stroke('#555'); g.line(x + 52, y + 26, x + 52, y - 22);
        g.noStroke(); g.fill('#e5534b'); g.triangle(x + 52, y - 22, x + 52, y - 10, x + 68, y - 16);
        break;
      case 'stockMarket':
        g.fill('#1f3b57'); g.rect(x - 44, y - 30, 88, 56, 5);
        g.noStroke();
        [[0, 18, '#4cd18b'], [1, 28, '#4cd18b'], [2, 14, '#ff6b6b'], [3, 34, '#4cd18b'], [4, 24, '#ff6b6b'], [5, 40, '#4cd18b']]
          .forEach(b => { g.fill(b[2]); g.rect(x - 36 + b[0] * 13, y + 20 - b[1], 9, b[1]); });
        g.stroke('#5a4632'); g.fill('#7a5230'); g.rect(x - 4, y + 26, 8, 10);
        break;
      case 'mall':
        g.fill('#f7d6df'); g.rect(x - 48, y - 12, 96, 40, 3);
        for (let i = 0; i < 8; i++) {
          g.fill(i % 2 ? '#ffffff' : '#d4587a');
          g.rect(x - 48 + i * 12, y - 26, 12, 16);
        }
        g.fill('#bfe3f5'); g.rect(x - 38, y - 2, 22, 18); g.rect(x + 16, y - 2, 22, 18);
        g.fill('#7a5230'); g.rect(x - 8, y + 4, 16, 24, 2);
        break;
    }
    g.noStroke();
  },

  /** 海 → 波浪 → 陸地 → 雲 → 船（t = frameCount，只有波浪、雲、船會動） */
  drawBase(t) {
    this.ensure();
    const W = CONFIG.CANVAS_W, H = CONFIG.CANVAS_H;
    image(this.sea, 0, 0);
    push();
    noFill();
    stroke(255, 255, 255, 46);
    strokeWeight(2);
    for (let i = 0; i < 12; i++) {
      const y = 80 + i * 46;
      beginShape();
      for (let x = 0; x <= W; x += 24) vertex(x, y + Math.sin(x * 0.02 + t * 0.03 + i) * 5);
      endShape();
    }
    pop();
    image(this.land, 0, 0);

    push();
    noStroke();
    // 小船
    const bx = (t * 0.45) % (W + 160) - 80, by = 548 + Math.sin(t * 0.04) * 3;
    fill('#7a5230'); quad(bx - 18, by, bx + 18, by, bx + 12, by + 9, bx - 12, by + 9);
    fill('#ffffff'); triangle(bx - 2, by - 2, bx - 2, by - 26, bx + 14, by - 2);
    // 雲
    for (let i = 0; i < 3; i++) {
      const cx = (t * (0.18 + i * 0.07) + i * 330) % (W + 260) - 130, cy = 120 + i * 190;
      fill(255, 255, 255, 120);
      ellipse(cx, cy, 90, 30); ellipse(cx - 24, cy + 6, 56, 24); ellipse(cx + 26, cy + 5, 60, 24);
    }
    pop();
  }
};

/* ---------- 標題畫面 ---------- */
const TitleScene = {
  hud: false, clockActive: false,

  onEnter() {
    const cx = (CONFIG.CANVAS_W - 260) / 2;
    this.ui = [
      UI.button({ x: cx, y: 350, w: 260, h: 56, label: '開始遊戲', size: 20,
        onClick: () => Game.newGame() })
    ];
  },

  update() { if (!UI.hasModal()) { const b = this.ui[0]; if (UI._hit(b, mouseX, mouseY)) UI.hover = true; } },

  draw() {
    const W = CONFIG.CANVAS_W;
    MapArt.drawBase(frameCount);
    push();
    noStroke();
    fill(6, 20, 40, 92);
    rect(0, 0, W, CONFIG.CANVAS_H);
    textAlign(CENTER, CENTER);
    textStyle(BOLD);
    fill(0, 0, 0, 90); textSize(72); text('島嶼理財', W / 2 + 3, 138);
    fill(255); text('島嶼理財', W / 2, 135);
    textStyle(NORMAL); textSize(22); fill(255, 255, 255, 235);
    text('大學生理財教學遊戲', W / 2, 205);
    textSize(16); fill(255, 255, 255, 200);
    text('用一個學期，學會分配生活費、存錢、投資，還有識破詐騙', W / 2, 245);
    textSize(14); fill(255, 255, 255, 170);
    pop();
    UI.drawAll(this.ui);
  },

  mousePressed(x, y) { return UI.clickAll(this.ui, x, y); }
};

/* ---------- 島嶼地圖 ---------- */
const IslandScene = {
  hud: true, clockActive: true,

  onEnter() {
    MapArt.ensure();
    this.hover = null;
    this.ui = [
      UI.button({ x: CONFIG.CANVAS_W - 24 - 110, y: CONFIG.CANVAS_H - 24 - 40, w: 110, h: 40,
        label: '☰ 選單', style: 'secondary', size: 15, onClick: () => this.openMenu() })
    ];
  },

  openMenu() {
    UI.dialog({
      title: '選單', icon: '☰', body: '',
      buttons: [
        { label: '回到標題', onClick: () => Game.requestBackToTitle() },
        { label: '重新開始', danger: true, onClick: () => Game.requestRestart() },
        { label: '取消', cancel: true }
      ]
    });
  },

  _townAt(x, y) {
    for (const t of TOWNS) if (Math.hypot(x - t.x, y - t.y) <= 84) return t;
    return null;
  },

  update() {
    this.hover = UI.hasModal() ? null : this._townAt(mouseX, mouseY);
    if (this.hover) UI.hover = true;
  },

  draw() {
    const C = CONFIG.COLORS;
    MapArt.drawBase(frameCount);

    for (const t of TOWNS) {
      const hov = this.hover === t;
      push();
      textAlign(CENTER, CENTER);
      if (hov) {
        noFill();
        stroke(255, 236, 140, 200 + 55 * Math.sin(frameCount * 0.15));
        strokeWeight(4);
        circle(t.x, t.y, 168 + Math.sin(frameCount * 0.15) * 4);
      }
      // 名牌
      textStyle(BOLD);
      textSize(17);
      const label = t.emoji + ' ' + t.name;
      const w = textWidth(label) + 34, ly = t.y + 62 + (hov ? -2 : 0);
      noStroke();
      fill(0, 0, 0, 40); rect(t.x - w / 2 + 2, ly - 14 + 3, w, 30, 15);
      fill(hov ? '#fff4c2' : 255); rect(t.x - w / 2, ly - 14, w, 30, 15);
      fill(C.text); text(label, t.x, ly + 1);
      pop();
    }

    // 滑過時顯示說明
    if (this.hover) {
      const t = this.hover;
      push();
      textSize(14);
      const lines = t.features.concat(['👆 點擊前往']);
      let w = 0;
      for (const s of lines) w = Math.max(w, textWidth(s));
      w += 28;
      const h = lines.length * 22 + 16;
      const x = Math.max(8, Math.min(CONFIG.CANVAS_W - w - 8, t.x - w / 2));
      const y = Math.min(CONFIG.CANVAS_H - h - 8, t.y + 96);
      noStroke();
      fill(14, 28, 46, 232);
      rect(x, y, w, h, 10);
      fill(255); textAlign(LEFT, TOP);
      for (let i = 0; i < lines.length; i++) {
        fill(i === lines.length - 1 ? '#ffd966' : 255);
        text(lines[i], x + 14, y + 10 + i * 22);
      }
      pop();
    }

    push();
    textSize(14); fill(255, 255, 255, 215); textAlign(LEFT, CENTER);
    text('點擊小鎮前往', 24, CONFIG.CANVAS_H - 40);
    pop();
    UI.drawAll(this.ui);
  },

  mousePressed(x, y) {
    if (UI.clickAll(this.ui, x, y)) return true;
    const t = this._townAt(x, y);
    if (t) {
  const cur = player.progress.townId || 'homeTown';
  if (t.id !== cur) {
    const m = COMMUTE_MODES[player.monthlyFixed.commuteMode] || COMMUTE_MODES.walk;
    if (player.ap < m.travelAp) { UI.toast('AP 不夠，走不到那裡（需要 ' + m.travelAp + ' AP）', { type: 'warn' }); return true; }
    if (m.travelAp > 0) Player.spendAp(m.travelAp);
    if (m.travelEnergy) Player.add('energy', -m.travelEnergy);
    if (m.moodPerTrip && player.weekly.bikeMoodGain < 3) { player.weekly.bikeMoodGain++; Player.add('mood', m.moodPerTrip); }
  }
  player.progress.townId = t.id;
  changeScene(t.id);
  return true;
}
    return false;
  }
};

/* ---------- 五個小鎮的「建置中」頁面 ---------- */
function makeStubScene(town) {
  return {
    hud: true, clockActive: true,

    onEnter() {
      this.bg = lerpColor(color(town.color), color(255), 0.84);
      this.ui = [
        UI.button({ x: 24, y: CONFIG.HUD_H + 18, w: 150, h: 44, label: '← 返回地圖', style: 'secondary',
          onClick: () => changeScene('island') })
      ];
      if (CONFIG.DEV_TOOLS) this._buildDevTools();
    },

    _buildDevTools() {
      const defs = [
        ['＋1,000 元', () => { Finance.earn(1000, 'dev'); }],
        ['體力 −10', () => { Player.add('energy', -10); }],
        ['學業 ＋5', () => { Player.add('academics', 5); }],
        ['心情 ＋5', () => { Player.add('mood', 5); }],
        ['週數 ＋1', () => { player.week = Math.min(CONFIG.SEMESTER_WEEKS, player.week + 1); }],
        ['測試對話框', () => {
          UI.dialog({ title: '對話框測試', icon: '💬', body: '這是共用對話框。\n可以有多行文字，也可以有多個按鈕。',
            buttons: [{ label: '取消', cancel: true }, { label: '確定', primary: true, onClick: () => UI.toast('你按了確定', { type: 'good' }) }] });
        }],
        ['測試選擇題（真題庫）', () => {
          const set = QUIZ_SETS[Math.floor(Math.random() * QUIZ_SETS.length)];
          UI.quizSet(set.id, (r) => {
            if (r.aborted) { UI.toast('已放棄挑戰', { type: 'warn' }); return; }
            if (r.passed) Finance.earn(r.reward, 'quiz');
            UI.toast(r.passed ? '挑戰成功，獲得 $' + r.reward : '挑戰未通過（' + r.correct + '/' + r.total + '）',
              { type: r.passed ? 'good' : 'warn' });
          });
        }]
      ];
      const bw = 170, bh = 40, gap = 12, x0 = (CONFIG.CANVAS_W - (bw * 4 + gap * 3)) / 2, y0 = 452;
      defs.forEach((d, i) => {
        const col = i % 4, row = Math.floor(i / 4);
        this.ui.push(UI.button({
          x: x0 + col * (bw + gap), y: y0 + row * (bh + gap), w: bw, h: bh, size: 15,
          label: d[0], style: 'secondary',
          onClick: () => d[1]()
        }));
      });
    },

    draw() {
      const C = CONFIG.COLORS, W = CONFIG.CANVAS_W;
      background(this.bg);
      push();
      noStroke();
      fill(town.color + '22');
      circle(W - 120, 160, 360); circle(80, 560, 280);
      textAlign(CENTER, CENTER);
      textSize(86); text(town.emoji, W / 2, 150);
      textStyle(BOLD); textSize(40); fill(C.text); text(town.name, W / 2, 232);
      textSize(26); fill('#c27a00'); text('🚧 建置中', W / 2, 282);
      textStyle(NORMAL); textSize(16); fill('#46556a');
      text('這裡之後會加入：', W / 2, 330);
      fill(C.text);
      for (let i = 0; i < town.features.length; i++) text('・' + town.features[i], W / 2, 362 + i * 28);
      if (CONFIG.DEV_TOOLS) {
        textSize(13); fill(C.textMuted);
        text('── 開發測試（驗收用，正式版會移除）──', W / 2, 432);
      }
      pop();
      UI.drawAll(this.ui);
    },

    mousePressed(x, y) { return UI.clickAll(this.ui, x, y); }
  };
}

/* ---------- 對外：main.js 會把這份表全部註冊進 SceneManager ---------- */
const MapScenes = { title: TitleScene, island: IslandScene };
for (const t of TOWNS) MapScenes[t.id] = makeStubScene(t);

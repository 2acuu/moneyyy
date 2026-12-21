'use strict';
/* =====================================================================
 * main.js — 場景狀態機（SceneManager / changeScene）、輸入分派、p5 的 setup / draw
 * 必須最後載入（SPEC 第 1 節）。
 * ===================================================================== */

/* ---------- 場景狀態機 ---------- */
const SceneManager = {
  scenes: {},
  current: null,            // 目前場景 id
  previous: null,           // 上一個場景 id（給「返回」用）
  _def: null,
  _tr: null,                // 轉場狀態：{ phase:'out'|'in', f, id, params }
  TR_FRAMES: 6,             // 淡出 6 影格 + 淡入 6 影格 ≈ 12 影格
  _lastError: null,

  register(id, def) { this.scenes[id] = def; },
  registerAll(map) { for (const id of Object.keys(map)) this.register(id, map[id]); },

  /** 直接進入場景（沒有轉場，也不存檔），開機時用 */
  start(id, params) { this._enter(id, params || {}); },

  /**
   * 切換場景（SPEC 4.3）：有 modal 開啟或正在轉場時會被忽略；
   * 淡出 → onExit/onEnter → 淡入
   */
  change(id, params) {
    if (!this.scenes[id]) { console.warn('[SceneManager] 找不到場景：', id); return false; }
    if (this._tr || UI.hasModal()) return false;
    this._tr = { phase: 'out', f: 0, id, params: params || {} };
    return true;
  },

  _enter(id, params) {
    const def = this.scenes[id];
    if (!def) throw new Error('找不到場景：' + id);
    if (this._def && this._def.onExit) this._def.onExit();
    this.previous = this.current;
    this.current = id;
    this._def = def;
    this._lastError = null;
    if (def.onEnter) def.onEnter(params || {});
  },

  update() {
    const tr = this._tr;
    if (tr) {
      tr.f++;
      if (tr.phase === 'out' && tr.f >= this.TR_FRAMES) {
        try {
          this._enter(tr.id, tr.params);
        } catch (e) { this._fail(e); }
        tr.phase = 'in';
        tr.f = 0;
      } else if (tr.phase === 'in' && tr.f >= this.TR_FRAMES) {
        this._tr = null;
      }
      return;                                   // 轉場期間不更新場景
    }
    if (this._def && this._def.update) {
      try { this._def.update(); } catch (e) { this._fail(e); }
    }
  },

  draw() {
    const def = this._def;
    if (!def) { background(0); return; }
    try {
      def.draw();
      if (def.hud !== false) UI.drawHUD();
    } catch (e) { this._fail(e); }
    if (this._lastError) this._drawError();
    UI.drawModal();
    UI.drawToasts();
    if (this._tr) {                              // 轉場遮罩
      const k = this._tr.phase === 'out' ? this._tr.f / this.TR_FRAMES : 1 - this._tr.f / this.TR_FRAMES;
      push();
      noStroke();
      fill(0, 0, 0, 255 * Math.max(0, Math.min(1, k)));
      rect(0, 0, CONFIG.CANVAS_W, CONFIG.CANVAS_H);
      pop();
    }
  },

  _fail(e) {
    if (!this._lastError) console.error('[SceneManager] 場景發生錯誤：', e);
    this._lastError = String(e && e.message ? e.message : e);
  },

  _drawError() {
    push();
    noStroke();
    fill(120, 20, 20, 235);
    rect(24, CONFIG.HUD_H + 12, CONFIG.CANVAS_W - 48, 40, 8);
    fill(255);
    textAlign(LEFT, CENTER);
    textSize(14);
    text('⚠ 場景發生錯誤（詳見 Console）：' + this._lastError, 40, CONFIG.HUD_H + 32);
    pop();
  }
};

/** 全域快捷：changeScene('island') */
function changeScene(id, params) { return SceneManager.change(id, params); }

/* ---------- 輸入分派：有 modal 時只給 modal，否則給目前場景 ---------- */
const InputRouter = {
  _inside(x, y) { return x >= 0 && y >= 0 && x <= CONFIG.CANVAS_W && y <= CONFIG.CANVAS_H; },

  mousePressed(x, y, btn) {
    if (!this._inside(x, y)) return;             // 點到畫布外面不處理
    if (SceneManager._tr) return false;          // 轉場中不接受輸入
    if (UI.hasModal()) { UI.modalMousePressed(x, y); return false; }
    const d = SceneManager._def;
if (d && d.hud !== false && UI.hudMousePressed(x, y)) return false;
    if (d && d.mousePressed) {
      try { d.mousePressed(x, y, btn); } catch (e) { SceneManager._fail(e); }
    }
    return false;
  },

  mouseReleased(x, y) {
    if (SceneManager._tr || UI.hasModal()) return;
    const d = SceneManager._def;
    if (d && d.mouseReleased) d.mouseReleased(x, y);
  },

  mouseDragged(x, y) {
    if (SceneManager._tr || UI.hasModal()) return;
    const d = SceneManager._def;
    if (d && d.mouseDragged) d.mouseDragged(x, y);
  },

  mouseWheel(e) {
    if (SceneManager._tr || UI.hasModal()) return;
    const d = SceneManager._def;
    if (d && d.mouseWheel) return d.mouseWheel(e.delta) === true ? false : undefined;
  },

  keyPressed(k, code) {
    if (SceneManager._tr) return;
    if (UI.hasModal()) { UI.modalKeyPressed(k, code); return false; }
    const d = SceneManager._def;
    if (d && d.keyPressed) d.keyPressed(k, code);
  }
};

/* ---------- 遊戲流程：開始／重新開始／回標題（沒有存檔，離開就從頭開始） ---------- */
const Game = {
  /** 開始一局全新的遊戲 */
  newGame() {
    player = createDefaultPlayer();
    world = createDefaultWorld();
    changeScene('home', { setup: true });          // 先做開局設定，完成後才進入島嶼地圖
  },

  requestRestart() {
    UI.confirm({
      title: '重新開始', icon: '🔄', body: '目前的進度會清除，從頭開始。\n確定嗎？',
      okLabel: '重新開始', danger: true, onOk: () => this.newGame()
    });
  },

  requestBackToTitle() {
    UI.confirm({
      title: '回到標題', icon: '🏠', body: '回到標題後，目前的進度不會保留。\n確定要離開嗎？',
      okLabel: '離開', danger: true, onOk: () => changeScene('title')
    });
  }
};

/* ---------- 題庫檢查：開發模式下，開機時在 Console 印出結果 ---------- */
function validateQuestionBank() {
  if (typeof QUESTIONS === 'undefined' || typeof QUIZ_SETS === 'undefined') {
    console.warn('[題庫] 找不到 QUESTIONS / QUIZ_SETS（檢查 js/data/questions.js 是否載入）');
    return false;
  }
  const errs = [], ids = new Set();
  for (const q of QUESTIONS) {
    if (ids.has(q.id)) errs.push('id 重複：' + q.id);
    ids.add(q.id);
    if (!Array.isArray(q.options) || q.options.length !== 4) errs.push(q.id + '：選項不是 4 個');
    if (!(q.answer >= 0 && q.answer < 4)) errs.push(q.id + '：answer 不在 0–3');
    if (!q.question || !q.explanation) errs.push(q.id + '：缺少題目或解析');
  }
  for (const s of QUIZ_SETS) {
    const n = QUESTIONS.filter(q => q.set === s.id).length;
    if (n < s.pick) errs.push('題組 ' + s.id + ' 只有 ' + n + ' 題，不足 ' + s.pick + ' 題');
  }
  const bank = QUESTIONS.filter(q => q.topic === 'bank').length;
  const fraud = QUESTIONS.filter(q => q.topic === 'fraud').length;
  console.info('[題庫] 共 ' + QUESTIONS.length + ' 題（銀行 ' + bank + '／防詐 ' + fraud + '），' + QUIZ_SETS.length + ' 個題組');
  if (errs.length) {
    console.error('[題庫] 發現問題：\n' + errs.join('\n'));
    UI.toast('題庫有 ' + errs.length + ' 個問題，詳見 Console', { type: 'warn', ms: 4000 });
  }
  return errs.length === 0;
}

/* ---------- 開發／測試用：在 Console 輸入 DEBUG.xxx() ---------- */
const DEBUG = {
  addMoney(n) { Finance.earn(n === undefined ? 1000 : n, 'debug'); return player.money; },
  set(stat, v) { player[stat] = v; Player.sanitize(player); return player[stat]; },
  add(stat, d) { return Player.add(stat, d); },
  dump() { return JSON.parse(JSON.stringify({ scene: SceneManager.current, player, world })); }
};
window.DEBUG = DEBUG;

/* ---------- p5 入口 ---------- */
function setup() {
  pixelDensity(Math.min(window.devicePixelRatio || 1, 2));
  const c = createCanvas(CONFIG.CANVAS_W, CONFIG.CANVAS_H);
  c.parent('game');
  frameRate(CONFIG.FPS);
  textFont(CONFIG.FONT);
  // 主動請求字型，載入完成後畫面會自動用新字型重畫
  if (document.fonts && document.fonts.load) {
    document.fonts.load('16px "Noto Sans TC"').catch(() => {});
    document.fonts.load('700 16px "Noto Sans TC"').catch(() => {});
  }

  SceneManager.registerAll(MapScenes);
  SceneManager.start('title');
  if (CONFIG.DEV_TOOLS) validateQuestionBank();
}

function windowResized() {
  resizeCanvas(CONFIG.CANVAS_W, CONFIG.CANVAS_H);
  if (typeof Stage3D !== 'undefined') Stage3D.resize();
}

function draw() {
  UI.hover = false;
  SceneManager.update();
  SceneManager.draw();
  cursor(UI.hover ? HAND : ARROW);
}

function mousePressed()  { return InputRouter.mousePressed(mouseX, mouseY, mouseButton); }
function mouseReleased() { return InputRouter.mouseReleased(mouseX, mouseY); }
function mouseDragged()  { return InputRouter.mouseDragged(mouseX, mouseY); }
function mouseWheel(e)   { return InputRouter.mouseWheel(e); }
function keyPressed()    { return InputRouter.keyPressed(key, keyCode); }

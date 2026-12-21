'use strict';
/* polish.js：字型、大標題、島嶼視野、音效、選單與音量。放在 features.js 之後。 */
CONFIG.FONT = '"Chiron GoRound TC",' + CONFIG.FONT;
document.fonts.load('700 32px "Chiron GoRound TC"', '理財島嶼').catch(() => {});
if (typeof STAGE_CFG !== 'undefined') Object.assign(STAGE_CFG.island, { view: 24, max: 80, shadow: 30, fog: [80, 190] });

/* ---------- 標題頁 ---------- */
const title0 = MapScenes.title.draw;
MapScenes.title.draw = function () {
  if (!this._bg) return title0.call(this);
  clear(); WORLD3D.AZIMUTH += 0.04; Stage3D.frame(null);
  const W = CONFIG.CANVAS_W, H = CONFIG.CANVAS_H;
  push();
  textAlign(CENTER, CENTER); textStyle(BOLD); strokeJoin(ROUND);
  stroke('#006c76'); strokeWeight(16); fill('#ffd36a');
  textSize(Math.min(216, W * 0.23)); text('理財島嶼', W / 2, H * 0.24);
  stroke(8, 30, 55, 200); strokeWeight(5); fill(255); textSize(21);
  text('用一個學期，學會分配生活費、存錢、投資，還有識破詐騙', W / 2, H * 0.46);
  noStroke(); fill(10, 30, 52, 220); rect(W / 2 - 300, H * 0.5, 600, 148, 14);
  fill(255); textSize(18);
  ['你是大學生，要靠生活費撐過 16 週的學期', '每天分配行動點：打工、上課、休息、逛街、投資',
    '留意帳單、突發事件和詐騙，別讓自己破產', '期末依儲蓄、消費、風險與預備金給出評等']
    .forEach((l, i) => text(l, W / 2, H * 0.5 + 27 + i * 32));
  pop();
  Object.assign(this.ui[0], { x: W / 2 - 130, y: H * 0.5 + 162 });
  UI.drawAll(this.ui);
};

/* ---------- 音效 ---------- */
const Sfx = {
  vol: 0.7,
  play(freqs, type, len) {
    const c = Music.ctx;
    if (!c || !this.vol) return;
    if (c.state !== 'running') c.resume();
    freqs.forEach((f, i) => {
      const o = c.createOscillator(), g = c.createGain(), t = c.currentTime + i * 0.07;
      o.type = type; o.frequency.value = f;
      g.gain.setValueAtTime(0.18 * this.vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + len);
      o.connect(g); g.connect(c.destination); o.start(t); o.stop(t + len);
    });
  }
};
// 音樂關閉時仍要能播音效
Music.start = function () {
  if (this.ctx) { this.ctx.resume(); return; }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  this.ctx = new AC();
  setInterval(() => {
    if (!this.on || !this.vol || this.ctx.state !== 'running') return;
    const i = this.step++ % this.notes.length;
    if (this.notes[i]) this.tone(this.notes[i], 'triangle', 0.05, 0.6);
    if (i % 4 === 0) this.tone([131, 147, 175, 147][i / 4], 'sine', 0.06, 1.5);
  }, 380);
};
function after(obj, name, fn) {
  const f = obj[name];
  obj[name] = function (...a) { const r = f.apply(this, a); fn.call(this, r, a); return r; };
}
after(UI, 'clickAll', (hit) => { if (hit) Sfx.play([660], 'square', 0.06); });
after(UI, 'toast', (r, [msg, o]) => {
  if (o && o.type === 'good') Sfx.play([523, 784], 'sine', 0.25);
  if (o && o.type === 'warn') Sfx.play([220, 165], 'sawtooth', 0.18);
});
after(Finance, 'earn', (ok) => { if (ok) Sfx.play([988, 1319], 'square', 0.2); });
after(Finance, 'pay', (r, [amount]) => { if (r.ok && amount > 0) Sfx.play([784, 523], 'triangle', 0.15); });
after(UI, '_quizPick', (r, [m]) => {
  const a = m.answers[m.answers.length - 1];
  if (a) Sfx.play(a.correct ? [659, 880, 1175] : [196, 147], 'triangle', 0.22);
});

/* 行駛引擎聲與公車、車鈴提示音 */
if (MapScenes.drive) {
  const D = MapScenes.drive;
  let engine = null;
  after(D, 'onEnter', function () {
    Sfx.play(this.mode === 'bike' ? [1760, 1760] : this.mode === 'bus' ? [784, 659] : [110, 147, 196], 'triangle', 0.3);
    const c = Music.ctx;
    if (!c || this.mode === 'bike') return;
    const o = c.createOscillator(), g = c.createGain();
    o.type = 'sawtooth'; g.gain.value = 0; o.connect(g); g.connect(c.destination); o.start();
    engine = { o, g };
    this.last = this.me.position.clone();
  });
  after(D, 'update', function () {
    if (!engine) return;
    const moving = this.me.position.distanceTo(this.last) > 0.001;
    this.last.copy(this.me.position);
    engine.o.frequency.value = (this.mode === 'scooter' ? 90 : 55) * (moving ? 1.6 : 1);
    engine.g.gain.value = 0.03 * Sfx.vol;
  });
  after(D, 'onExit', () => { if (engine) { engine.o.stop(); engine = null; } });
}

/* ---------- 選單與音量 ---------- */
const css = document.createElement('style');
css.textContent = '#menu{position:fixed;inset:0;z-index:50;display:flex;align-items:center;justify-content:center;font-family:"Chiron GoRound TC",sans-serif}' +
  '#menu section{width:min(360px,88vw);max-height:92vh;overflow:auto;box-sizing:border-box;padding:24px;border-radius:24px;background:#fffaf0;color:#14384a;border:4px solid #006c76}' +
  '#menu h2{margin:0 0 14px;font-size:24px}#menu label{display:grid;grid-template-columns:3em 1fr 3em;gap:10px;align-items:center;margin:10px 0}' +
  '#menu input{accent-color:#006c76;width:100%}#menu output{text-align:right}' +
  '#menu button{display:block;width:100%;margin-top:8px;padding:11px;border:0;border-radius:12px;background:#e3f1ef;color:#14384a;font-weight:700;font-size:16px;font-family:inherit;cursor:pointer}' +
  '#menu button.main{background:#006c76;color:#fff}#menu button.danger{background:#fde7e5;color:#a12a22}';
document.head.appendChild(css);

const openMenu0 = MapScenes.island.openMenu;
MapScenes.island.openMenu = function () {
  if (UI.hasModal()) return;
  let old = [];
  const dialog0 = UI.dialog;
  UI.dialog = (o) => { old = o.buttons; };          // 借用原選單各按鈕的動作
  openMenu0.call(this);
  UI.dialog = dialog0;

  const hold = { type: 'menu' };                    // 開選單時暫停遊戲輸入
  UI._queue.push(hold);
  const el = document.createElement('div');
  el.id = 'menu';
  el.innerHTML = '<section role="dialog" aria-label="選單"><h2>選單</h2></section>';
  const box = el.firstChild;
  const close = () => { el.remove(); UI._queue.splice(UI._queue.indexOf(hold), 1); };
  [['音樂', Music], ['音效', Sfx]].forEach(([name, t]) => {
    const row = document.createElement('label');
    row.innerHTML = name + '<input type="range" min="0" max="100"><output></output>';
    const input = row.querySelector('input'), out = row.querySelector('output');
    input.value = Math.round(t.vol * 100); out.textContent = input.value + '%';
    input.oninput = () => { t.vol = input.value / 100; out.textContent = input.value + '%'; };
    input.onchange = () => { if (t === Sfx) Sfx.play([660, 880], 'sine', 0.2); };
    box.appendChild(row);
  });
  [['繼續遊戲', 'main'], ['小鎮介紹'], ['遊戲說明'], ['回到標題'], ['重新開始', 'danger']].forEach(([label, cls]) => {
    const b = document.createElement('button');
    b.textContent = label; b.className = cls || '';
    b.onclick = () => {
      close(); Sfx.play([660], 'square', 0.06);
      const found = old.find((x) => x.label === label);
      if (found && found.onClick) found.onClick();
    };
    box.appendChild(b);
  });
  ['mousedown', 'mouseup', 'touchstart', 'touchmove', 'touchend'].forEach((n) => el.addEventListener(n, (e) => e.stopPropagation()));
  document.body.appendChild(el);
};

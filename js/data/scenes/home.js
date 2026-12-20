'use strict';
/* =====================================================================
 * scenes/home.js — 住宅鎮：homeTown（街景）、home（玩家小屋）、settlement（結算屋）
 *
 * home 有兩種模式：
 *   開局設定（params.setup 或尚未完成設定）：生活費／房租 → 通勤 → 其他固定花費 → 造型 → 寵物 → 確認
 *   小屋（設定完成後）：在家休息、睡覺（結束今天）、本月預算概況
 * 載入位置：weekly.js 之後、main.js 之前。
 * ===================================================================== */

/* =====================================================================
 * 資料區（數值與文字都放這裡，不寫死在邏輯裡）
 * ===================================================================== */

// 通勤方式（SPEC 4.4 表格）。selectableAtStart=false 的交通工具要到百貨鎮購買；
// 想讓玩家一開始就擁有，把它改成 true（選了就會直接送一件）。
const COMMUTE_MODES = {
  walk:    { id: 'walk',    name: '步行',   icon: '🚶', monthlyCost: 0,    travelAp: 1, travelEnergy: 3, moodPerTrip: 0,
             needsItem: null,         itemPrice: 0,      selectableAtStart: true,
             note: '免費，但每次跨鎮要花 1 點 AP' },
  bus:     { id: 'bus',     name: '公車',   icon: '🚌', monthlyCost: 600,  travelAp: 0, travelEnergy: 1, moodPerTrip: 0,
             needsItem: null,         itemPrice: 0,      selectableAtStart: true,
             note: '不佔 AP，體力消耗少' },
  bike:    { id: 'bike',    name: '腳踏車', icon: '🚲', monthlyCost: 0,    travelAp: 1, travelEnergy: 2, moodPerTrip: 1,
             needsItem: 'bike_basic', itemPrice: 3500,   selectableAtStart: false,
             note: '騎車心情 +1（每週最多 +3）' },
  scooter: { id: 'scooter', name: '機車',   icon: '🛵', monthlyCost: 1500, travelAp: 0, travelEnergy: 0, moodPerTrip: 0,
             needsItem: 'scooter',    itemPrice: 20000,  selectableAtStart: false,
             note: '不耗 AP 也不耗體力；可接外送' },
  car:     { id: 'car',     name: '汽車',   icon: '🚗', monthlyCost: 3000, travelAp: 0, travelEnergy: 0, moodPerTrip: 0,
             needsItem: 'car',        itemPrice: 300000, selectableAtStart: false,
             note: '不耗 AP 也不耗體力；可接外送與 Uber' }
};
const COMMUTE_ORDER = ['walk', 'bus', 'bike', 'scooter', 'car'];

// 寵物種類（每週飼料費；每月約 ×4）。快樂度預設 50，心情加成見 Player.petMoodBonus()
const PET_TYPES = [
  { id: 'cat',     name: '貓',   icon: '🐱', weeklyCost: 150, defaultName: '小花' },
  { id: 'dog',     name: '狗',   icon: '🐶', weeklyCost: 200, defaultName: '旺財' },
  { id: 'hamster', name: '倉鼠', icon: '🐹', weeklyCost: 60,  defaultName: '栗子' }
];
const PET_START_HAPPINESS = 50;

// 人物造型選項
const APPEARANCE_OPTIONS = {
  skin:   ['#f8d9bd', '#f2c9a0', '#e0ac7e', '#c68c5d', '#9d6b45', '#6f4a32'],
  hair:   ['#1f1a17', '#3b2a20', '#6b4423', '#b5772f', '#d9b25f', '#8a8f98'],
  hairStyle: [{ id: 0, name: '短髮' }, { id: 1, name: '長髮' }, { id: 2, name: '馬尾' }, { id: 3, name: '平頭' }],
  top:    ['#4a90d9', '#e5534b', '#2e9e5b', '#f5a623', '#8e5bd9', '#3a3f4a', '#f2f2f2', '#e86fa1'],
  bottom: ['#555555', '#2b3a67', '#7a5a3a', '#3f6b4f', '#b8b8b8'],
  accessory: [{ id: null, name: '無' }, { id: 'glasses', name: '眼鏡' }, { id: 'cap', name: '帽子' }]
};
const LOOK_ROWS = [
  { key: 'skin', label: '膚色', type: 'swatch' }, { key: 'hair', label: '髮色', type: 'swatch' },
  { key: 'hairStyle', label: '髮型', type: 'choice' }, { key: 'top', label: '上衣', type: 'swatch' },
  { key: 'bottom', label: '褲子', type: 'swatch' }, { key: 'accessory', label: '配件', type: 'choice' }
];

// 輸入限制與欄位說明（A17：技術上限 9,999,999；soft 為「看起來不尋常」的提醒，不會擋人）
const INPUT_LIMITS = { hardMax: 9999999, petNameMax: 8 };
const INPUT_FIELDS = {
  allowance: {
    label: '每月生活費', hint: '家裡每個月給你的錢（元）', placeholder: '例如 12000',
    soft: [
      { when: (v) => v === 0, text: '每月生活費是 0 元，整個學期都不會有收入來源。' },
      { when: (v) => v > 0 && v < 5000, text: '每月生活費低於 5,000 元，很難付房租和日常開銷。' },
      { when: (v) => v > 100000, text: '每月生活費超過 100,000 元，遠高於一般大學生。' }
    ]
  },
  rent: {
    label: '每月房租', hint: '住宿費用；住在家裡可以填 0', placeholder: '例如 5000',
    soft: [{ when: (v) => v > 40000, text: '每月房租超過 40,000 元，比一般學生租屋貴很多。' }]
  },
  other: {
    label: '其他每月固定花費', hint: '手機費、訂閱服務、基本餐費…每個月固定會花的錢；沒有就填 0', placeholder: '例如 3000',
    soft: [{ when: (v) => v > 30000, text: '其他固定花費超過 30,000 元，相當高。' }]
  }
};

// 設定流程步驟
const SETUP_STEPS = [
  { id: 'income',  title: '① 每月生活費與房租', hint: '先輸入家裡每個月給你的錢，以及每個月要付的房租。' },
  { id: 'commute', title: '② 選擇通勤方式',     hint: '不同通勤方式的月費、體力與行動點（AP）消耗都不一樣。' },
  { id: 'other',   title: '③ 其他每月固定花費', hint: '還有哪些每個月一定會花的錢？' },
  { id: 'look',    title: '④ 選擇人物造型',     hint: '挑選你的膚色、髮型和穿搭。' },
  { id: 'pet',     title: '⑤ 要養寵物嗎？',     hint: '寵物會讓心情變好，但每週要花飼料費。' },
  { id: 'confirm', title: '⑥ 確認設定',         hint: '確認沒問題就開始這一個學期。' }
];

const HOME_TEXT = {
  err: {
    empty: '請輸入金額（沒有的話請填 0）',
    negative: '金額不可以是負數',
    decimal: '請輸入整數（元），不要有小數點',
    notNumber: '請只輸入數字 0–9（可以加逗號）',
    tooBig: '數字太大了，最多只能輸入 {max} 元',
    petNameLong: '名字最多 {n} 個字'
  },
  toast: {
    pickCommute: '請先選一種通勤方式',
    locked: '{name}要先到百貨鎮購買（{price} 元，可分期），一開始只能選步行或公車',
    fixErrors: '請先修正紅字的欄位'
  },
  pet: {
    none: '不養寵物', yes: '養一隻寵物',
    info: '寵物每週有飼料費，但能讓每週心情 +{bonus}。最多可以養 {max} 隻，開局先養 1 隻。',
    noneInfo: '不養寵物也可以，之後有機會再領養。'
  },
  confirm: {
    warnTitle: '有幾個數字看起來不太尋常',
    overTitle: '固定支出超過生活費',
    overBody: '每月固定支出 {fixed} 元，比每月生活費 {allowance} 元多 {over} 元。\n每個月會有 {over} 元付不出來，累積欠繳；連續 2 個月欠繳就會破產。\n仍要這樣開始嗎？'
  },
  room: {
    restTip: { ap: 'AP 不夠了', perDay: '今天已經休息 {n} 次了（每天最多 {n} 次）' },
    restDone: '休息一下：體力 +{energy}、心情 +{mood}',
    budgetTitle: '📊 本月預算', stage: '第 {n} / {total} 週　距離下次發生活費還有 {left} 週'
  },
  settlement: { jumpTitle: '跳到本週結束', jumpBody: '剩下的 {days} 天會直接睡過去（只恢復體力、不做其他行動），然後進行本週結算。\n確定嗎？' }
};

/* =====================================================================
 * 小工具
 * ===================================================================== */

/** 解析金額輸入：回傳 { ok, value, error, warnings } */
function parseMoneyInput(raw, field) {
  const E = HOME_TEXT.err;
  let s = String(raw === null || raw === undefined ? '' : raw).trim();
  if (!s) return { ok: false, error: E.empty };
  s = s.replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xFEE0))   // 全形數字 → 半形
       .replace(/[，,\s_]/g, '')                                                    // 逗號、空白
       .replace(/^(NT\$|NTD|\$|＄)/i, '').replace(/元$/, '');
  if (!s) return { ok: false, error: E.empty };
  if (/^[-−－]/.test(s)) return { ok: false, error: E.negative };
  if (s[0] === '+') s = s.slice(1);
  if (/^\d+[.．]\d*$/.test(s)) return { ok: false, error: E.decimal };
  if (!/^\d+$/.test(s)) return { ok: false, error: E.notNumber };
  s = s.replace(/^0+(?=\d)/, '');
  if (s.length > 7 || Number(s) > INPUT_LIMITS.hardMax) {
    return { ok: false, error: tpl(E.tooBig, { max: UI.fmt(INPUT_LIMITS.hardMax) }) };
  }
  const v = Number(s);
  const warnings = (field && field.soft ? field.soft : []).filter((r) => r.when(v)).map((r) => r.text);
  return { ok: true, value: v, warnings };
}

/** 畫面上的 DOM 輸入框（疊在畫布上；canvas 縮放時會跟著換算位置） */
function createDomField(opts) {
  const el = document.createElement('input');
  el.type = 'text';
  el.setAttribute('inputmode', opts.numeric ? 'numeric' : 'text');
  el.setAttribute('autocomplete', 'off');
  el.maxLength = opts.maxLength || 14;
  el.placeholder = opts.placeholder || '';
  el.value = opts.value || '';
  const st = el.style;
  st.position = 'fixed'; st.zIndex = '20'; st.boxSizing = 'border-box';
  st.border = '2px solid #9fb3cc'; st.borderRadius = '10px'; st.padding = '0 12px';
  st.outline = 'none'; st.fontFamily = CONFIG.FONT; st.color = '#1f2933'; st.background = '#fff';
  st.display = 'none';
  // p5 在 window 上聽滑鼠事件，且 mousePressed 回傳 false 會 preventDefault，導致點不進輸入框；所以這裡擋掉冒泡
  el.addEventListener('mousedown', (e) => e.stopPropagation());
  el.addEventListener('touchstart', (e) => e.stopPropagation());
  el.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter' && opts.onEnter) opts.onEnter();
  });
  document.body.appendChild(el);
  return {
    el,
    value() { return el.value; },
    setError(bad) { st.borderColor = bad ? '#e5534b' : '#9fb3cc'; },
    focus() { try { el.focus(); } catch (e) { /* 忽略 */ } },
    place(x, y, w, h, visible) {
      const cv = document.querySelector('#game canvas');
      if (!cv || !visible) { st.display = 'none'; return; }
      const r = cv.getBoundingClientRect(), k = r.width / CONFIG.CANVAS_W;
      st.display = 'block';
      st.left = (r.left + x * k) + 'px'; st.top = (r.top + y * k) + 'px';
      st.width = (w * k) + 'px'; st.height = (h * k) + 'px';
      st.fontSize = Math.max(14, 18 * k) + 'px';
    },
    destroy() { if (el.parentNode) el.parentNode.removeChild(el); }
  };
}

/** 畫人物（cx = 中心 x，by = 腳底 y，s = 縮放） */
function drawCharacter(cx, by, s, ap) {
  push();
  noStroke();
  fill(ap.hair);
  if (ap.hairStyle === 1) rect(cx - 27 * s, by - 134 * s, 54 * s, 62 * s, 16 * s);
  else if (ap.hairStyle !== 3) ellipse(cx, by - 118 * s, 52 * s, 44 * s);
  if (ap.hairStyle === 2) circle(cx + 28 * s, by - 104 * s, 18 * s);
  fill(ap.bottom);
  rect(cx - 15 * s, by - 44 * s, 13 * s, 44 * s, 4 * s);
  rect(cx + 2 * s, by - 44 * s, 13 * s, 44 * s, 4 * s);
  fill('#2b2b2b');
  rect(cx - 17 * s, by - 6 * s, 16 * s, 7 * s, 3 * s);
  rect(cx + 1 * s, by - 6 * s, 16 * s, 7 * s, 3 * s);
  fill(ap.top);
  rect(cx - 22 * s, by - 96 * s, 44 * s, 56 * s, 10 * s);
  fill(ap.skin);
  rect(cx - 30 * s, by - 92 * s, 9 * s, 40 * s, 4 * s);
  rect(cx + 21 * s, by - 92 * s, 9 * s, 40 * s, 4 * s);
  circle(cx, by - 112 * s, 46 * s);
  fill(ap.hair);
  if (ap.hairStyle === 3) rect(cx - 22 * s, by - 132 * s, 44 * s, 10 * s, 5 * s);
  else rect(cx - 24 * s, by - 136 * s, 48 * s, 16 * s, 8 * s);
  fill('#2b2b2b');
  circle(cx - 9 * s, by - 110 * s, 5 * s);
  circle(cx + 9 * s, by - 110 * s, 5 * s);
  stroke('#8a4b3a'); strokeWeight(Math.max(1, 1.6 * s));
  line(cx - 5 * s, by - 98 * s, cx + 5 * s, by - 98 * s);
  if (ap.accessory === 'glasses') {
    noFill(); stroke('#2b2b2b'); strokeWeight(Math.max(1, 1.8 * s));
    circle(cx - 9 * s, by - 110 * s, 14 * s); circle(cx + 9 * s, by - 110 * s, 14 * s);
    line(cx - 2 * s, by - 110 * s, cx + 2 * s, by - 110 * s);
  } else if (ap.accessory === 'cap') {
    noStroke(); fill('#e5534b');
    rect(cx - 25 * s, by - 138 * s, 50 * s, 16 * s, 8 * s);
    rect(cx - 6 * s, by - 126 * s, 36 * s, 6 * s, 3 * s);
  }
  pop();
}

/** 本月預算（從「月初帳務」那一刻起算的收入與各類支出） */
function computeBudget() {
  const s = player.stats, ex = progressExt();
  const ms = ex.monthStart || { income: 0, spend: 0, byCat: {} };
  const dcat = (k) => Math.max(0, (s.spendByCategory[k] || 0) - ((ms.byCat || {})[k] || 0));
  const income = s.totalIncome - ms.income;
  const used = s.totalSpend - ms.spend;
  const rent = dcat('rent'), commute = dcat('commute'), other = dcat('otherFixed');
  const arrears = dcat('arrears'), pet = dcat('pet');
  const rest = Math.max(0, used - rent - commute - other - arrears - pet);
  const weekInMonth = ((player.week - 1) % CONFIG.WEEKS_PER_MONTH) + 1;
  return { income, used, left: income - used, rent, commute, other, arrears, pet, rest,
    weekInMonth, weeksToPayday: CONFIG.WEEKS_PER_MONTH - weekInMonth + 1 };
}

/** 月初帳務摘要對話框（開局第一次月初用；之後的月初顯示在週報告畫面） */
function showPaydayDialog(rep, dayEffects) {
  const lines = rep.lines.map((l) => l.label + '　' + (l.amount === 0 ? '—' : fmtSigned(l.amount)) + (l.note ? '（' + l.note + '）' : ''));
  lines.push('', '目前現金：$' + UI.fmt(rep.moneyAfter));
  for (const w of rep.warnings) lines.push('⚠ ' + w);
  for (const e of dayEffects) lines.push('📅 ' + e);
  UI.dialog({ title: '月初帳務', icon: '📅', body: lines.join('\n') });
  if (rep.tip === 'bankEmergency') Day._tipDialog('bankEmergency');
}

/* 畫小屋與街景共用的卡片標題 */
function cardTitle(txt, x, y) {
  push(); textAlign(LEFT, CENTER); textStyle(BOLD); textSize(17); fill(CONFIG.COLORS.text); text(txt, x, y); pop();
}

/* =====================================================================
 * homeTown — 住宅鎮街景：兩棟建築（小屋、結算屋）
 * ===================================================================== */
const HOME_TOWN_BUILDINGS = [
  { id: 'home',       name: '玩家小屋', icon: '🏠', x: 230, y: 330, w: 220, h: 170, wall: '#f4a261', roof: '#c8553d', desc: '開局設定、休息、睡覺、本月預算' },
  { id: 'settlement', name: '結算屋',   icon: '🧾', x: 600, y: 330, w: 220, h: 170, wall: '#8ecae6', roof: '#3d6fa8', desc: '本週收支、週結算' }
];

const HomeTownScene = {
  hud: true, clockActive: true,

  onEnter() {
    this.hover = null;
    this.ui = [UI.button({ x: 24, y: CONFIG.HUD_H + 18, w: 150, h: 44, label: '← 返回地圖', style: 'secondary',
      onClick: () => changeScene('island') })];
  },

  _at(x, y) {
    for (const b of HOME_TOWN_BUILDINGS) if (x >= b.x - b.w / 2 && x <= b.x + b.w / 2 && y >= b.y - b.h && y <= b.y + 40) return b;
    return null;
  },

  update() {
    this.hover = UI.hasModal() ? null : this._at(mouseX, mouseY);
    if (this.hover) UI.hover = true;
  },

  draw() {
    const W = CONFIG.CANVAS_W, H = CONFIG.CANVAS_H;
    background('#bfe3f5');
    push();
    noStroke();
    fill('#8fd18a'); rect(0, 400, W, H - 400);
    fill('#c9b79c'); rect(0, 470, W, 70);
    fill('#f6e8c6'); for (let x = 20; x < W; x += 80) rect(x, 502, 44, 6, 3);
    fill(255, 255, 255, 170); ellipse(180, 130, 120, 36); ellipse(740, 110, 150, 40);
    textAlign(CENTER, CENTER); textStyle(BOLD); textSize(34); fill(CONFIG.COLORS.text);
    text('🏘️ 住宅鎮', W / 2, 108);
    pop();

    for (const b of HOME_TOWN_BUILDINGS) {
      const hov = this.hover === b;
      push();
      noStroke();
      fill(0, 0, 0, 30); rect(b.x - b.w / 2 + 6, b.y - b.h + 10, b.w, b.h, 8);
      stroke(hov ? '#ffd24a' : '#5a4632'); strokeWeight(hov ? 4 : 2);
      fill(b.wall); rect(b.x - b.w / 2, b.y - b.h + 50, b.w, b.h - 50, 8);
      fill(b.roof); triangle(b.x - b.w / 2 - 14, b.y - b.h + 54, b.x + b.w / 2 + 14, b.y - b.h + 54, b.x, b.y - b.h - 20);
      noStroke(); fill('#7a5230'); rect(b.x - 18, b.y - 56, 36, 56, 4);
      fill('#fff8e7'); rect(b.x - b.w / 2 + 22, b.y - b.h + 80, 42, 38, 4); rect(b.x + b.w / 2 - 64, b.y - b.h + 80, 42, 38, 4);
      textAlign(CENTER, CENTER); textSize(40); text(b.icon, b.x, b.y - b.h + 20);
      fill(hov ? '#fff4c2' : 255); stroke(0, 0, 0, 40); strokeWeight(1);
      rect(b.x - 70, b.y + 52, 140, 34, 17);
      noStroke(); fill(CONFIG.COLORS.text); textStyle(BOLD); textSize(18); text(b.name, b.x, b.y + 70);
      if (hov) {
        textStyle(NORMAL); textSize(14); fill(14, 28, 46, 230);
        rect(b.x - 130, b.y - b.h - 62, 260, 32, 10);
        fill(255); text(b.desc, b.x, b.y - b.h - 46);
      }
      pop();
    }
    UI.drawAll(this.ui);
  },

  mousePressed(x, y) {
    if (UI.clickAll(this.ui, x, y)) return true;
    const b = this._at(x, y);
    if (b) { changeScene(b.id); return true; }
    return false;
  }
};

/* =====================================================================
 * home — 玩家小屋（開局設定 ＋ 小屋）
 * ===================================================================== */
const HomeScene = {
  clockActive: true,
  // 設定流程中不顯示 HUD（數值還沒決定）；小屋模式才顯示
  get hud() { return !this.setupMode; },

  onEnter(params) {
    params = params || {};
    this.fields = {};
    this.zones = [];
    this.ui = [];
    this.setupMode = !!params.setup || !player.progress.setupDone;
    if (this.setupMode) this._initSetup(); else this._initHouse();
  },

  onExit() { this._destroyFields(); },

  /* ---------------- 共用：DOM 輸入框 ---------------- */
  _destroyFields() {
    for (const k of Object.keys(this.fields || {})) this.fields[k].destroy();
    this.fields = {};
  },
  _field(name, opts) {
    if (!this.fields[name]) {
      this.fields[name] = createDomField(Object.assign({ numeric: true, onEnter: () => this._next() }, opts));
    }
    return this.fields[name];
  },
  _fieldRect(name) {
    const R = { allowance: [64, 214, 320, 44], rent: [64, 318, 320, 44], other: [64, 214, 320, 44], petName: [64, 428, 320, 40] };
    return R[name];
  },

  /* ---------------- 開局設定 ---------------- */
  _initSetup() {
    this.step = 0;
    this.raw = { allowance: '', rent: '', other: '', petName: '' };
    this.val = { allowance: null, rent: null, other: null };
    this.errors = {};
    this.choice = { commute: null, hasPet: false, petType: 'cat' };
    this.look = Object.assign({}, player.appearance);
    this._rebuildStep();
  },

  _stepId() { return SETUP_STEPS[this.step].id; },

  _saveRaw() { for (const k of Object.keys(this.fields)) this.raw[k] = this.fields[k].value(); },

  _rebuildStep() {
    this._destroyFields();
    this.errors = {};
    const id = this._stepId();
    const F = INPUT_FIELDS;
    if (id === 'income') {
      this._field('allowance', { placeholder: F.allowance.placeholder, value: this.raw.allowance });
      this._field('rent', { placeholder: F.rent.placeholder, value: this.raw.rent });
      this.fields.allowance.focus();
    } else if (id === 'other') {
      this._field('other', { placeholder: F.other.placeholder, value: this.raw.other });
      this.fields.other.focus();
    } else if (id === 'pet' && this.choice.hasPet) {
      this._field('petName', { numeric: false, maxLength: 20, placeholder: '寵物的名字（不填就用預設）', value: this.raw.petName });
    }
    // 底部按鈕
    const last = this.step === SETUP_STEPS.length - 1;
    this.ui = [
      UI.button({ x: 64, y: 500, w: 150, h: 44, label: '← 上一步', style: 'secondary', onClick: () => this._prev() }),
      UI.button({ x: 470, y: 500, w: 170, h: 44, label: last ? '開始遊戲 🚀' : '下一步 →', onClick: () => this._next() })
    ];
    this.ui[0].visible = this.step > 0;
    this.zones = this._buildZones();
  },

  _buildZones() {
    const id = this._stepId(), zones = [];
    if (id === 'commute') {
      COMMUTE_ORDER.forEach((mid, i) => {
        const col = i % 3, row = Math.floor(i / 3);
        zones.push({ kind: 'commute', data: mid, x: 64 + col * 196, y: 190 + row * 150, w: 184, h: 140,
          act: () => this._pickCommute(mid) });
      });
    } else if (id === 'look') {
      LOOK_ROWS.forEach((r, ri) => {
        const y = 196 + ri * 48;
        const opts = APPEARANCE_OPTIONS[r.key];
        opts.forEach((o, oi) => {
          const val = r.type === 'swatch' ? o : o.id;
          if (r.type === 'swatch') zones.push({ kind: 'swatch', row: r.key, data: val, color: o, x: 150 + oi * 44, y, w: 36, h: 36, act: () => { this.look[r.key] = val; } });
          else zones.push({ kind: 'choice', row: r.key, data: val, label: o.name, x: 150 + oi * 96, y, w: 88, h: 36, act: () => { this.look[r.key] = val; } });
        });
      });
    } else if (id === 'pet') {
      zones.push({ kind: 'toggle', data: false, label: HOME_TEXT.pet.none, x: 64, y: 190, w: 180, h: 44, act: () => this._setPet(false) });
      zones.push({ kind: 'toggle', data: true, label: HOME_TEXT.pet.yes, x: 256, y: 190, w: 180, h: 44, act: () => this._setPet(true) });
      if (this.choice.hasPet) {
        PET_TYPES.forEach((t, i) => zones.push({ kind: 'pettype', data: t.id, x: 64 + i * 196, y: 290, w: 184, h: 108, act: () => { this.choice.petType = t.id; } }));
      }
    }
    return zones;
  },

  _setPet(v) {
    this._saveRaw();
    this.choice.hasPet = v;
    this._rebuildStep();
  },

  _pickCommute(mid) {
    const m = COMMUTE_MODES[mid];
    if (!m.selectableAtStart) {
      UI.toast(tpl(HOME_TEXT.toast.locked, { name: m.name, price: UI.fmt(m.itemPrice) }), { type: 'warn', ms: 3200 });
      return;
    }
    this.choice.commute = mid;
  },

  _prev() { this._saveRaw(); if (this.step > 0) { this.step--; this._rebuildStep(); } },

  _next() {
    if (UI.hasModal()) return;
    this._saveRaw();
    if (!this._validateStep()) return;
    if (this.step < SETUP_STEPS.length - 1) { this.step++; this._rebuildStep(); } else this._finish();
  },

  /** 驗證目前這一步；有錯就設定 this.errors 並回傳 false */
  _validateStep() {
    const id = this._stepId(), E = HOME_TEXT.err;
    this.errors = {};
    const parse = (name) => {
      const r = parseMoneyInput(this.raw[name], INPUT_FIELDS[name]);
      if (!r.ok) { this.errors[name] = r.error; this.val[name] = null; } else this.val[name] = r.value;
    };
    if (id === 'income') { parse('allowance'); parse('rent'); }
    else if (id === 'other') parse('other');
    else if (id === 'commute') { if (!this.choice.commute) UI.toast(HOME_TEXT.toast.pickCommute, { type: 'warn' }); return !!this.choice.commute; }
    else if (id === 'pet' && this.choice.hasPet) {
      const n = (this.raw.petName || '').trim();
      if (Array.from(n).length > INPUT_LIMITS.petNameMax) this.errors.petName = tpl(E.petNameLong, { n: INPUT_LIMITS.petNameMax });
    }
    for (const k of Object.keys(this.fields)) this.fields[k].setError(!!this.errors[k]);
    const bad = Object.keys(this.errors).length > 0;
    if (bad) UI.toast(HOME_TEXT.toast.fixErrors, { type: 'warn' });
    return !bad;
  },

  /** 最後一步：蒐集不尋常的數字與固定支出過高的警告，確認後才寫入 player */
  _finish() {
    const a = this.val.allowance, r = this.val.rent, o = this.val.other;
    const mode = COMMUTE_MODES[this.choice.commute];
    if (a === null || r === null || o === null || !mode) { UI.toast(HOME_TEXT.toast.fixErrors, { type: 'warn' }); return; }
    const fixed = r + mode.monthlyCost + o;
    const warns = [];
    for (const k of ['allowance', 'rent', 'other']) {
      const res = parseMoneyInput(this.raw[k], INPUT_FIELDS[k]);
      if (res.ok) for (const w of res.warnings) warns.push(w);
    }
    const askOver = () => {
      if (fixed > a) {
        UI.confirm({
          title: HOME_TEXT.confirm.overTitle, icon: '⚠️', danger: true, okLabel: '仍要開始', cancelLabel: '回去修改',
          body: tpl(HOME_TEXT.confirm.overBody, { fixed: UI.fmt(fixed), allowance: UI.fmt(a), over: UI.fmt(fixed - a) }),
          onOk: () => this._apply(a, r, o, mode)
        });
      } else this._apply(a, r, o, mode);
    };
    if (warns.length) {
      UI.confirm({ title: HOME_TEXT.confirm.warnTitle, icon: '🤔', okLabel: '沒問題', cancelLabel: '回去修改',
        body: warns.map((w) => '・' + w).join('\n') + '\n確定要這樣設定嗎？', onOk: askOver });
    } else askOver();
  },

  /** 把設定寫進 player → 第一次月初帳務 → 進入島嶼地圖 */
  _apply(a, r, o, mode) {
    const p = player;
    p.income.allowance = a;
    p.monthlyFixed = { rent: r, commuteMode: mode.id, commute: mode.monthlyCost, other: o };
    p.appearance = Object.assign({}, p.appearance, this.look);
    if (mode.needsItem && mode.selectableAtStart) p.inventory[mode.needsItem] = Math.max(1, p.inventory[mode.needsItem] || 0);
    p.pets = [];
    if (this.choice.hasPet) {
      const t = PET_TYPES.find((x) => x.id === this.choice.petType) || PET_TYPES[0];
      const nm = (this.raw.petName || '').trim() || t.defaultName;
      p.pets.push({ id: 'pet_1', type: t.id, name: nm, weeklyCost: t.weeklyCost, happiness: PET_START_HAPPINESS,
        outfit: null, adoptedWeek: p.week, source: 'setup' });
    }
    p.progress.setupDone = true;
    const start = Settlement.startGame();
    this._destroyFields();
    changeScene('island');
    showPaydayDialog(start.payday, start.dayEffects);
  },

  /* ---------------- 小屋模式 ---------------- */
  _initHouse() {
    this.ui = [
      UI.button({ x: 24, y: 484, w: 210, h: 46, label: '🛋 在家休息', style: 'secondary',
        enabled: () => this.canRest().ok, tip: '', onClick: () => this.doRest() }),
      UI.button({ x: 246, y: 484, w: 214, h: 46, label: '😴 睡覺（結束今天）',
        enabled: () => Player.canEndDay(), tip: '', onClick: () => Day.requestEnd() }),
      UI.button({ x: 472, y: 484, w: 124, h: 46, label: '← 住宅鎮', style: 'secondary', onClick: () => changeScene('homeTown') })
    ];
  },

  canRest() {
    const a = CONFIG.ACTIONS.rest, T = HOME_TEXT.room.restTip;
    if (player.ap < a.ap) return { ok: false, reason: T.ap };
    const used = Day.counter('rest');
    if (used >= a.perDay) return { ok: false, reason: tpl(T.perDay, { n: a.perDay }) };
    return { ok: true, reason: '' };
  },

  doRest() {
    const a = CONFIG.ACTIONS.rest;
    if (!this.canRest().ok) return;
    Player.spendAp(a.ap);
    Player.add('energy', a.energy);
    Player.add('mood', a.mood);
    player.weekly.restAp += a.ap;
    Day.bump('rest');
    if (typeof Clock !== 'undefined' && Clock.advance) Clock.advance(a.hours * 60);
    UI.toast(tpl(HOME_TEXT.room.restDone, { energy: a.energy, mood: a.mood }), { type: 'good' });
  },

  /* ---------------- update / draw / input ---------------- */
  update() {
    if (this.setupMode) {
      const vis = !UI.hasModal();
      for (const k of Object.keys(this.fields)) {
        const r = this._fieldRect(k);
        this.fields[k].place(r[0], r[1], r[2], r[3], vis);
      }
      for (const z of this.zones) if (!UI.hasModal() && this._inZone(z, mouseX, mouseY)) UI.hover = true;
    } else {
      this.ui[0].tip = this.canRest().reason;
      this.ui[1].tip = Player.endDayBlockedReason();
    }
  },

  _inZone(z, x, y) { return x >= z.x && x <= z.x + z.w && y >= z.y && y <= z.y + z.h; },

  mousePressed(x, y) {
    if (UI.clickAll(this.ui, x, y)) return true;
    if (this.setupMode) {
      for (const z of this.zones) if (this._inZone(z, x, y)) { z.act(); return true; }
    }
    return false;
  },

  keyPressed(k, code) {
    if (this.setupMode && (code === ENTER || code === RETURN)) this._next();
  },

  draw() {
    if (this.setupMode) this._drawSetup(); else this._drawHouse();
  },

  /* ---------------- 繪製：設定流程 ---------------- */
  _silent(name) {
    const f = this.fields[name];
    const raw = f ? f.value() : this.raw[name];
    const r = parseMoneyInput(raw, INPUT_FIELDS[name]);
    return r.ok ? r.value : null;
  },

  _drawSetup() {
    const C = CONFIG.COLORS, st = SETUP_STEPS[this.step], id = st.id;
    background('#dff0fb');
    push(); noStroke(); fill(255, 255, 255, 120); ellipse(120, 70, 140, 40); ellipse(820, 60, 180, 44); pop();
    UI.card(40, 76, 620, 484);
    UI.card(680, 76, 240, 484);

    // 標題與進度點
    push();
    textAlign(LEFT, CENTER); textStyle(BOLD); textSize(24); fill(C.text);
    text(st.title, 64, 112);
    textStyle(NORMAL); textSize(15); fill(C.textMuted); textAlign(LEFT, TOP);
    const hl = UI.wrap(st.hint, 570);
    hl.forEach((l, i) => text(l, 64, 138 + i * 22));
    noStroke();
    SETUP_STEPS.forEach((s, i) => { fill(i === this.step ? C.primary : (i < this.step ? '#7fb3f0' : '#d5dce6')); circle(520 + i * 24, 112, i === this.step ? 12 : 9); });
    pop();

    if (id === 'income') this._drawIncome();
    else if (id === 'commute') this._drawCommute();
    else if (id === 'other') this._drawOther();
    else if (id === 'look') this._drawLook();
    else if (id === 'pet') this._drawPet();
    else this._drawConfirm();

    this._drawPreview();
    UI.drawAll(this.ui);
  },

  _drawField(name, y) {
    const F = INPUT_FIELDS[name], C = CONFIG.COLORS;
    push();
    textAlign(LEFT, CENTER); textStyle(BOLD); textSize(16); fill(C.text);
    text(F.label + '（元／月）', 64, y);
    textStyle(NORMAL); textSize(13); fill(C.textMuted);
    text(F.hint, 64 + 190, y);
    const err = this.errors[name];
    if (err) { fill(C.danger); textSize(14); text('✖ ' + err, 64, y + 74); }
    else {
      const r = parseMoneyInput(this.fields[name] ? this.fields[name].value() : this.raw[name], F);
      if (r.ok && r.warnings.length) { fill('#b36b00'); textSize(13); text('⚠ ' + r.warnings[0], 64, y + 74); }
      else if (r.ok) { fill(C.good); textSize(13); text('NT$ ' + UI.fmt(r.value), 64, y + 74); }
    }
    pop();
  },

  _drawIncome() {
    this._drawField('allowance', 196);
    this._drawField('rent', 300);
    push(); textAlign(LEFT, TOP); textSize(13); fill(CONFIG.COLORS.textMuted);
    text('小提醒：金額可以加逗號（12,000）；最多 ' + UI.fmt(INPUT_LIMITS.hardMax) + ' 元。', 64, 410);
    text('按 Enter 也可以進到下一步。', 64, 432);
    pop();
  },

  _drawOther() {
    this._drawField('other', 196);
    push(); textAlign(LEFT, TOP); textSize(14); fill(CONFIG.COLORS.textMuted);
    ['常見項目：手機月租費、網路／訂閱服務（影音、音樂）、基本餐費、保險…', '寵物飼料另外每週計算，不用算在這裡。'].forEach((l, i) => text(l, 64, 300 + i * 24));
    pop();
  },

  _drawCommute() {
    const C = CONFIG.COLORS;
    for (const z of this.zones) {
      const m = COMMUTE_MODES[z.data], sel = this.choice.commute === m.id, hov = this._inZone(z, mouseX, mouseY) && !UI.hasModal();
      const locked = !m.selectableAtStart;
      push();
      stroke(sel ? C.primary : (hov ? '#9fb3cc' : '#d5dce6')); strokeWeight(sel ? 3 : 1.5);
      fill(locked ? '#f1f3f6' : (sel ? '#eaf3ff' : '#ffffff'));
      rect(z.x, z.y, z.w, z.h, 12);
      noStroke(); textAlign(CENTER, CENTER);
      fill(locked ? '#9aa4b2' : C.text);
      textSize(30); text(m.icon, z.x + z.w / 2, z.y + 26);
      textStyle(BOLD); textSize(17); text(m.name, z.x + z.w / 2, z.y + 56);
      textStyle(NORMAL); textSize(13);
      text('月費 ' + (m.monthlyCost ? '$' + UI.fmt(m.monthlyCost) : '免費'), z.x + z.w / 2, z.y + 78);
      text('跨鎮：AP ' + (m.travelAp ? '-' + m.travelAp : '0') + '　體力 ' + (m.travelEnergy ? '-' + m.travelEnergy : '0'), z.x + z.w / 2, z.y + 96);
      fill(locked ? '#b36b00' : C.textMuted); textSize(12);
      text(locked ? '🔒 購買 $' + UI.fmt(m.itemPrice) + '（百貨鎮）' : m.note, z.x + z.w / 2, z.y + 120);
      pop();
    }
  },

  _drawLook() {
    const C = CONFIG.COLORS;
    push(); textAlign(LEFT, CENTER); textStyle(BOLD); textSize(15); fill(C.text);
    LOOK_ROWS.forEach((r, i) => text(r.label, 64, 196 + i * 48 + 18));
    pop();
    for (const z of this.zones) {
      const sel = this.look[z.row] === z.data;
      push();
      if (z.kind === 'swatch') {
        stroke(sel ? C.primary : '#c5cedb'); strokeWeight(sel ? 4 : 1.5); fill(z.color);
        rect(z.x, z.y, z.w, z.h, 8);
      } else {
        stroke(sel ? C.primary : '#c5cedb'); strokeWeight(sel ? 3 : 1.5); fill(sel ? '#eaf3ff' : '#fff');
        rect(z.x, z.y, z.w, z.h, 8);
        noStroke(); fill(C.text); textAlign(CENTER, CENTER); textSize(14); text(z.label, z.x + z.w / 2, z.y + z.h / 2 + 1);
      }
      pop();
    }
  },

  _drawPet() {
    const C = CONFIG.COLORS, P = HOME_TEXT.pet;
    for (const z of this.zones) {
      if (z.kind === 'toggle') {
        const sel = this.choice.hasPet === z.data;
        push();
        stroke(sel ? C.primary : '#c5cedb'); strokeWeight(sel ? 3 : 1.5); fill(sel ? '#eaf3ff' : '#fff');
        rect(z.x, z.y, z.w, z.h, 10);
        noStroke(); fill(C.text); textAlign(CENTER, CENTER); textStyle(BOLD); textSize(16); text(z.label, z.x + z.w / 2, z.y + z.h / 2 + 1);
        pop();
      } else if (z.kind === 'pettype') {
        const t = PET_TYPES.find((x) => x.id === z.data), sel = this.choice.petType === t.id;
        push();
        stroke(sel ? C.primary : '#d5dce6'); strokeWeight(sel ? 3 : 1.5); fill(sel ? '#eaf3ff' : '#fff');
        rect(z.x, z.y, z.w, z.h, 12);
        noStroke(); fill(C.text); textAlign(CENTER, CENTER);
        textSize(32); text(t.icon, z.x + z.w / 2, z.y + 28);
        textStyle(BOLD); textSize(16); text(t.name, z.x + z.w / 2, z.y + 60);
        textStyle(NORMAL); textSize(13); fill(C.textMuted);
        text('每週 $' + UI.fmt(t.weeklyCost) + '（每月約 $' + UI.fmt(t.weeklyCost * CONFIG.WEEKS_PER_MONTH) + '）', z.x + z.w / 2, z.y + 86);
        pop();
      }
    }
    push(); textAlign(LEFT, TOP); textSize(14); fill(C.textMuted);
    const info = this.choice.hasPet
      ? tpl(P.info, { bonus: Math.floor(PET_START_HAPPINESS / 25), max: CONFIG.PET_MAX })
      : P.noneInfo;
    UI.wrap(info, 560).forEach((l, i) => text(l, 64, 244 + i * 22));
    if (this.choice.hasPet) {
      textStyle(BOLD); textSize(15); fill(C.text); textAlign(LEFT, CENTER);
      text('寵物的名字', 64, 412);
      const err = this.errors.petName;
      if (err) { fill(C.danger); textStyle(NORMAL); textSize(14); text('✖ ' + err, 64, 484); }
    }
    pop();
  },

  _drawConfirm() {
    const C = CONFIG.COLORS;
    const a = this.val.allowance, r = this.val.rent, o = this.val.other, m = COMMUTE_MODES[this.choice.commute];
    const petT = this.choice.hasPet ? PET_TYPES.find((x) => x.id === this.choice.petType) : null;
    const petM = petT ? petT.weeklyCost * CONFIG.WEEKS_PER_MONTH : 0;
    const fixed = (r || 0) + (m ? m.monthlyCost : 0) + (o || 0);
    const rows = [
      ['每月生活費', '$' + UI.fmt(a || 0)], ['每月房租', '$' + UI.fmt(r || 0)],
      ['通勤方式', m ? m.icon + ' ' + m.name + '（月費 $' + UI.fmt(m.monthlyCost) + '）' : '—'],
      ['其他固定花費', '$' + UI.fmt(o || 0)], ['每月固定支出合計', '$' + UI.fmt(fixed)],
      ['寵物', petT ? petT.icon + ' ' + (this.raw.petName.trim() || petT.defaultName) + '（每月約 $' + UI.fmt(petM) + '）' : '不養'],
      ['固定支出後每月剩餘', (a - fixed - petM >= 0 ? '$' : '−$') + UI.fmt(Math.abs((a || 0) - fixed - petM))]
    ];
    push(); textSize(16);
    rows.forEach((row, i) => {
      const y = 200 + i * 36;
      textAlign(LEFT, CENTER); textStyle(NORMAL); fill(C.textMuted); text(row[0], 64, y);
      textAlign(RIGHT, CENTER); textStyle(BOLD); fill(i === rows.length - 1 && (a || 0) - fixed - petM < 0 ? C.danger : C.text); text(row[1], 640, y);
    });
    if (fixed > (a || 0)) {
      fill(C.danger); textAlign(LEFT, TOP); textStyle(NORMAL); textSize(14);
      UI.wrap('⚠ 固定支出超過生活費！每個月都會有付不出來的錢，連續 2 個月欠繳就會破產。', 570).forEach((l, i) => text(l, 64, 462 + i * 20));
    }
    pop();
  },

  _drawPreview() {
    const C = CONFIG.COLORS;
    push(); textAlign(CENTER, CENTER); textStyle(BOLD); textSize(16); fill(C.text); text('預覽', 800, 100); pop();
    push(); noStroke(); fill('#eef4fb'); rect(700, 116, 200, 190, 12); pop();
    drawCharacter(800, 290, 1.25, this.look);
    if (this.choice.hasPet) {
      const t = PET_TYPES.find((x) => x.id === this.choice.petType);
      push(); textAlign(CENTER, CENTER); textSize(28); text(t.icon, 868, 286); pop();
    }
    const a = this._silent('allowance') !== null ? this._silent('allowance') : this.val.allowance;
    const r = this._silent('rent') !== null ? this._silent('rent') : this.val.rent;
    const o = this._silent('other') !== null ? this._silent('other') : this.val.other;
    const m = this.choice.commute ? COMMUTE_MODES[this.choice.commute] : null;
    const petT = this.choice.hasPet ? PET_TYPES.find((x) => x.id === this.choice.petType) : null;
    const petM = petT ? petT.weeklyCost * CONFIG.WEEKS_PER_MONTH : 0;
    const rows = [['生活費', a, 1], ['房租', r, -1], ['通勤', m ? m.monthlyCost : null, -1], ['其他固定', o, -1], ['寵物（月）', petT ? petM : 0, -1]];
    push();
    textSize(14);
    rows.forEach((row, i) => {
      const y = 336 + i * 26;
      textAlign(LEFT, CENTER); fill(C.textMuted); textStyle(NORMAL); text(row[0], 700, y);
      textAlign(RIGHT, CENTER); fill(row[1] === null ? '#b8c0cc' : (row[2] > 0 ? C.good : C.text));
      text(row[1] === null ? '—' : (row[2] > 0 ? '+' : '−') + UI.fmt(row[1]), 900, y);
    });
    stroke('#d5dce6'); line(700, 466, 900, 466); noStroke();
    const known = a !== null && a !== undefined && r !== null && r !== undefined && o !== null && o !== undefined && m;
    const left = known ? a - r - m.monthlyCost - o - petM : null;
    textAlign(LEFT, CENTER); textStyle(BOLD); textSize(15); fill(C.text); text('每月剩餘', 700, 488);
    textAlign(RIGHT, CENTER); fill(left === null ? '#b8c0cc' : (left >= 0 ? C.good : C.danger));
    text(left === null ? '—' : (left >= 0 ? '$' : '−$') + UI.fmt(Math.abs(left)), 900, 488);
    pop();
  },

  /* ---------------- 繪製：小屋 ---------------- */
  _drawHouse() {
    const C = CONFIG.COLORS, W = CONFIG.CANVAS_W;
    background('#e9eef5');
    // 房間
    UI.card(24, 76, 572, 396);
    push();
    noStroke();
    fill('#f3e6d3'); rect(36, 88, 548, 250, 8);
    fill('#c9a67a'); rect(36, 338, 548, 122, 0, 0, 8, 8);
    fill('#bfe3f5'); rect(60, 112, 110, 86, 6); stroke('#fff'); strokeWeight(4); line(115, 112, 115, 198); line(60, 155, 170, 155);
    noStroke(); fill('#8e5b3a'); rect(440, 268, 120, 14, 4); rect(448, 282, 10, 56); rect(542, 282, 10, 56);
    fill('#e5534b'); rect(46, 252, 150, 86, 8); fill('#f2f2f2'); rect(56, 262, 54, 28, 8); fill('#fff8e7'); rect(46, 252, 150, 18, 8);
    textAlign(CENTER, CENTER); textSize(28); text('🪴', 410, 312); text('💻', 500, 250);
    pop();
    drawCharacter(320, 440, 1.5, player.appearance);
    player.pets.slice(0, 6).forEach((p, i) => {
      const t = PET_TYPES.find((x) => x.id === p.type);
      push(); textAlign(CENTER, CENTER); textSize(30); text(t ? t.icon : '🐾', 410 + (i % 3) * 38, 424 + Math.floor(i / 3) * 4 - (i % 2) * 6); pop();
    });
    push();
    textAlign(LEFT, CENTER); textStyle(BOLD); textSize(18); fill(C.text);
    text('🏠 玩家小屋', 40, 100 + 2 - 2);
    textStyle(NORMAL); textSize(13); fill(C.textMuted); textAlign(RIGHT, CENTER);
    text('第 ' + player.week + ' 週・' + Player.dayName(), 580, 100);
    pop();

    UI.drawAll(this.ui);

    // 今日狀態列
    const pv = Day.sleepPreview(false);
    push();
    textAlign(LEFT, TOP); textSize(14); fill(C.textMuted);
    text('今日 AP：' + player.ap + ' / ' + player.apMax + '（已花 ' + player.apSpentToday + '）　今天休息：' + Day.counter('rest') + ' / ' + CONFIG.ACTIONS.rest.perDay +
      '　睡眠預估：體力 +' + pv.actual, 24, 540);
    pop();

    this._drawBudget();
  },

  _drawBudget() {
    const C = CONFIG.COLORS, B = computeBudget(), d = player.debt;
    UI.card(612, 76, 324, 484);
    cardTitle(HOME_TEXT.room.budgetTitle, 632, 102);
    push();
    textAlign(LEFT, CENTER); textSize(13); fill(C.textMuted);
    text(tpl(HOME_TEXT.room.stage, { n: B.weekInMonth, total: CONFIG.WEEKS_PER_MONTH, left: B.weeksToPayday }), 632, 126);
    // 預算條：已用 / 本月收入
    const bw = 284, k = B.income > 0 ? Math.min(1, B.used / B.income) : (B.used > 0 ? 1 : 0);
    noStroke(); fill('#e6ebf3'); rect(632, 144, bw, 14, 7);
    fill(B.left < 0 ? C.danger : (k > 0.8 ? '#f59e3d' : C.good)); if (k > 0) rect(632, 144, Math.max(14, bw * k), 14, 7);
    pop();
    const rows = [
      ['本月收入', '+' + UI.fmt(B.income), C.good],
      ['已用', '−' + UI.fmt(B.used), C.danger],
      ['剩餘', (B.left >= 0 ? '' : '−') + UI.fmt(Math.abs(B.left)), B.left >= 0 ? C.good : C.danger]
    ];
    push(); textSize(16);
    rows.forEach((r, i) => {
      const y = 188 + i * 30;
      textAlign(LEFT, CENTER); textStyle(i === 2 ? BOLD : NORMAL); fill(C.text); text(r[0], 632, y);
      textAlign(RIGHT, CENTER); textStyle(BOLD); fill(r[2]); text('$' + r[1], 916, y);
    });
    stroke('#d5dce6'); line(632, 270, 916, 270); noStroke();
    textSize(14);
    const det = [['房租', B.rent], ['通勤', B.commute], ['其他固定', B.other], ['寵物飼料', B.pet], ['補繳欠款', B.arrears], ['其他花費', B.rest]];
    det.forEach((r, i) => {
      const y = 290 + i * 24;
      textAlign(LEFT, CENTER); textStyle(NORMAL); fill(C.textMuted); text(r[0], 632, y);
      textAlign(RIGHT, CENTER); fill(r[1] ? C.text : '#b8c0cc'); text(r[1] ? '$' + UI.fmt(r[1]) : '—', 916, y);
    });
    stroke('#d5dce6'); line(632, 440, 916, 440); noStroke();
    textAlign(LEFT, CENTER); textStyle(BOLD); textSize(15); fill(C.text); text('目前現金', 632, 462);
    textAlign(RIGHT, CENTER); fill(C.text); text('$' + UI.fmt(player.money), 916, 462);
    textStyle(NORMAL); textSize(13);
    const debts = [];
    if (d.arrears > 0) debts.push('欠繳 $' + UI.fmt(d.arrears));
    if (d.cardBalance > 0) debts.push('卡債 $' + UI.fmt(d.cardBalance));
    textAlign(LEFT, CENTER); fill(debts.length ? C.danger : C.textMuted);
    text(debts.length ? '⚠ ' + debts.join('　') : '目前沒有欠款', 632, 492);
    fill(C.textMuted);
    text('月初固定支出 $' + UI.fmt(Player.monthlyFixedTotal()) + '　寵物每週 $' + UI.fmt(Player.petWeeklyCost()), 632, 518);
    pop();
  }
};

// 「今天還有沒有行動可做」：在家休息還能做 → 回傳 true（給 Player.canEndDay 的防卡死判斷）
Day.actionProviders.push(() => HomeScene.canRest().ok);

/* =====================================================================
 * settlement — 結算屋：本週收支、預估下次結算、跳到本週結束
 * ===================================================================== */
const SettlementScene = {
  hud: true, clockActive: true,

  onEnter() {
    this.ui = [
      UI.button({ x: 24, y: 500, w: 230, h: 46, label: '⏭ 跳到本週結束', onClick: () => this.askJump() }),
      UI.button({ x: 266, y: 500, w: 150, h: 46, label: '← 住宅鎮', style: 'secondary', onClick: () => changeScene('homeTown') })
    ];
  },

  askJump() {
    const days = CONFIG.DAYS_PER_WEEK - player.day + 1;
    UI.confirm({ title: HOME_TEXT.settlement.jumpTitle, icon: '⏭', body: tpl(HOME_TEXT.settlement.jumpBody, { days }),
      okLabel: '跳過', onOk: () => weeklySettlement() });
  },

  draw() {
    const C = CONFIG.COLORS, ex = progressExt(), ws = ex.weekStart || takeSnapshot(), pv = Settlement.preview(), B = computeBudget();
    background('#e9eef5');
    push(); textAlign(LEFT, CENTER); textStyle(BOLD); textSize(24); fill(C.text);
    text('🧾 結算屋', 24, 100); textStyle(NORMAL); textSize(14); fill(C.textMuted);
    text('第 ' + player.week + ' 週・' + Player.dayName() + '（本週還剩 ' + (CONFIG.DAYS_PER_WEEK - player.day + 1) + ' 天，含今天）', 160, 102);
    pop();

    // 左：本週到目前為止
    UI.card(24, 124, 456, 360);
    cardTitle('📊 本週到目前為止', 44, 150);
    const stats = [['金錢', ws.money, player.money, '$'], ['體力', ws.energy, player.energy, ''], ['學業', ws.academics, player.academics, ''], ['心情', ws.mood, player.mood, '']];
    push(); textSize(15);
    stats.forEach((s, i) => {
      const y = 186 + i * 28, diff = s[2] - s[1];
      textAlign(LEFT, CENTER); textStyle(NORMAL); fill(C.text); text(s[0], 44, y);
      textAlign(RIGHT, CENTER); fill(C.textMuted); text(s[3] + UI.fmt(s[1]) + ' → ' + s[3] + UI.fmt(s[2]), 380, y);
      textStyle(BOLD); fill(diff > 0 ? C.good : (diff < 0 ? C.danger : C.textMuted)); text(diff === 0 ? '±0' : fmtSigned(diff), 460, y);
    });
    const inc = player.stats.totalIncome - ws.income, sp = player.stats.totalSpend - ws.spend;
    stroke('#d5dce6'); line(44, 306, 460, 306); noStroke();
    textStyle(NORMAL);
    [['本週收入', '+$' + UI.fmt(inc), C.good], ['本週支出', '−$' + UI.fmt(sp), C.danger]].forEach((r, i) => {
      textAlign(LEFT, CENTER); fill(C.text); text(r[0], 44, 330 + i * 28);
      textAlign(RIGHT, CENTER); fill(r[2]); textStyle(BOLD); text(r[1], 460, 330 + i * 28); textStyle(NORMAL);
    });
    textAlign(LEFT, CENTER); textSize(13); fill(C.textMuted);
    text('（含月初的生活費與固定支出）', 44, 392);
    pop();

    // 右上：預估下次週結算
    UI.card(496, 124, 440, 250);
    cardTitle('🔮 預估本週結算', 516, 150);
    push(); textSize(14);
    const est = [
      ['寵物飼料', pv.petCost ? '−$' + UI.fmt(pv.petCost) : '—', pv.petCost ? C.danger : '#b8c0cc'],
      ['活存／預備金利息', pv.savingsInterest ? '+$' + UI.fmt(pv.savingsInterest) : '—', pv.savingsInterest ? C.good : '#b8c0cc'],
      ['信用卡利息', pv.cardInterest ? '−$' + UI.fmt(pv.cardInterest) : '—', pv.cardInterest ? C.danger : '#b8c0cc'],
      ['學業（本週沒上學）', pv.academicsDecay ? '−' + pv.academicsDecay : '—', pv.academicsDecay ? C.danger : '#b8c0cc'],
      ['心情合計', (pv.moodTotal > 0 ? '+' : (pv.moodTotal < 0 ? '−' : '±')) + Math.abs(pv.moodTotal), pv.moodTotal >= 0 ? C.good : C.danger]
    ];
    est.forEach((r, i) => {
      const y = 182 + i * 26;
      textAlign(LEFT, CENTER); textStyle(NORMAL); fill(C.text); text(r[0], 516, y);
      textAlign(RIGHT, CENTER); textStyle(BOLD); fill(r[2]); text(r[1], 916, y);
    });
    textAlign(LEFT, TOP); textStyle(NORMAL); textSize(13); fill(C.textMuted);
    text(pv.moodParts.map((p) => p.label + (p.delta > 0 ? ' +' : ' −') + Math.abs(p.delta)).join('　'), 516, 322, 400);
    pop();

    // 右下：月份進度
    UI.card(496, 386, 440, 98);
    cardTitle('📅 本月進度', 516, 410);
    push(); textSize(14); textAlign(LEFT, CENTER); fill(C.text);
    text('第 ' + B.weekInMonth + ' / ' + CONFIG.WEEKS_PER_MONTH + ' 週，距離下次發生活費還有 ' + B.weeksToPayday + ' 週', 516, 438);
    fill(B.left >= 0 ? C.good : C.danger);
    text('本月預算：已用 $' + UI.fmt(B.used) + '，剩餘 ' + (B.left >= 0 ? '$' : '−$') + UI.fmt(Math.abs(B.left)), 516, 462);
    pop();

    UI.drawAll(this.ui);
  },

  mousePressed(x, y) { return UI.clickAll(this.ui, x, y); }
};

// 併入場景表：用真正的住宅鎮場景取代 map.js 裡「建置中」的 homeTown
Object.assign(MapScenes, { homeTown: HomeTownScene, home: HomeScene, settlement: SettlementScene });

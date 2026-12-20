'use strict';
/* =====================================================================
 * player.js — 全域設定 CONFIG、player 預設值、Player 輔助函式
 * （對應 SPEC 第 2 節。Finance 目前是「暫代版」，之後會移到 core/finance.js）
 * ===================================================================== */

const CONFIG = {
  CANVAS_W: 960,
  CANVAS_H: 600,
  FPS: 60,
  HUD_H: 56,
  DEV_TOOLS: true,                         // 驗收用測試按鈕；正式版改成 false

  // 繁體中文字型：優先 Noto Sans TC，其次各系統內建繁中字型；最後放 emoji 字型
  FONT: '"Noto Sans TC","PingFang TC","Microsoft JhengHei","Heiti TC","Noto Sans CJK TC","Segoe UI Emoji","Apple Color Emoji",sans-serif',

  SEMESTER_WEEKS: 16,
  WEEKS_PER_MONTH: 4,
  AP_PER_DAY: 5,
  PET_MAX: 10,
  DAY_NAMES: ['週一', '週二', '週三', '週四', '週五', '週六', '週日'],

  COLORS: {
    text: '#1f2933', textLight: '#ffffff', textMuted: '#6b7685',
    primary: '#2f80ed', primaryHover: '#1f6fd8',
    danger: '#e5534b', dangerHover: '#cf3f37',
    good: '#2e9e5b', goodBg: '#e3f6ea', badBg: '#fde7e5',
    disabled: '#c3cad5', disabledText: '#7a8594',
    panel: '#ffffff', panelBorder: '#d5dce6',
    hudBg: 'rgba(14,34,58,0.94)',
    overlay: 'rgba(8,18,32,0.62)',
    money: '#ffcf4a', energy: '#4cb36b', academics: '#4a9df0', mood: '#f59e3d'
  }
};

function createDefaultPlayer() {
  return {
    // ── 身分與進度 ──
    name: '同學',
    week: 1,                  // 1 ~ CONFIG.SEMESTER_WEEKS（16）
    day: 1,                   // 1 ~ 7（本週第幾天）
    ap: 5,                    // 今日剩餘行動點（Action Points）
    apMax: 5,
    apSpentToday: 0,          // 今天已花費的 AP；>= 2 才能按「結束今天」，每日重設
    clock: { elapsed: 0 },    // 自今天 07:00 起經過的遊戲分鐘（0–1020）

    // ── 四個核心數值 ──
    money: 0,                 // 現金 NT$，永遠 >= 0
    energy: 80,               // 體力 0–100
    academics: 60,            // 學業 0–100
    mood: 70,                 // 心情 0–100

    // ── 收入與月固定支出（住宅鎮設定）──
    income: { allowance: 0 },
    monthlyFixed: { rent: 0, commuteMode: 'walk', commute: 0, other: 0 },

    // ── 寵物（最多 CONFIG.PET_MAX 隻）──
    pets: [],

    // ── 銀行與儲蓄 ──
    savings: { balance: 0, emergencyFund: 0 },

    // ── 負債 ──
    debt: {
      cardBalance: 0, cardLimit: 15000, cardAprOverride: null,
      installments: [], lateFeesPaid: 0, arrears: 0, missedMonths: 0, studentLoan: 0
    },

    // ── 投資 ──
    holdings: {},

    // ── 背包與家具 ──
    inventory: {},
    house: { level: 1, furniture: [] },

    // ── 角色造型 ──
    appearance: {
      skin: '#f2c9a0', hair: '#3b2a20', hairStyle: 0,
      top: '#4a90d9', bottom: '#555555', accessory: null
    },

    // ── 週計數器（每次結算後歸零）──
    weekly: {
      workShifts: 0, schoolActions: 0, socialCount: 0, restAp: 0,
      jobUse: {}, shopLimitUse: {}, examTaken: false,
      lowEnergyDays: 0, exerciseCount: 0, bikeMoodGain: 0
    },

    // ── 進度與旗標 ──
    progress: {
      setupDone: false, warnWeeks: 0, failedCourses: 0, delayedGraduation: false,
      quizCleared: {}, midtermScore: null, finalScore: null,
      burnoutNextDay: false, bankrupt: false,
      tips: { bankEmergency: false, bankFirstVisit: false, lateNight: false }
    },

    // ── 統計（雷達圖與期末回饋用）──
    stats: {
      totalIncome: 0, totalSpend: 0, spendByCategory: {},
      spendByKind: { need: 0, want: 0, mixed: 0, fixed: 0, other: 0 },
      impulseSpend: 0, gambleSpend: 0, gambleWin: 0,
      cardInterestPaid: 0, feesPaid: 0, taxPaid: 0,
      fraudLoss: 0, fraudAvoided: 0, fraudFallen: 0,
      emergencyWithdrawals: 0, delayCost: 0,
      quizAttempts: 0, quizPassed: 0, weeklySnapshots: []
    }
  };
}

// 不屬於 player 的世界狀態（股市、事件、亂數）；骨架階段先放預設值
function createDefaultWorld() {
  return {
    rngState: 123456789,
    market: null,
    events: { pending: [], cooldowns: {}, seen: {} }
  };
}

// 全域單一 player / world；重新開始時會「重新指定」這兩個變數（沒有存檔，每次開啟都是新的）
let player = createDefaultPlayer();
let world = createDefaultWorld();

const Player = {
  clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); },

  /** 修改體力／學業／心情，自動限制在 0–100，回傳實際變化量 */
  add(stat, delta) {
    if (stat !== 'energy' && stat !== 'academics' && stat !== 'mood') {
      console.warn('[Player.add] 不支援的欄位：', stat);
      return 0;
    }
    const before = player[stat];
    player[stat] = Player.clamp(Math.round(before + delta), 0, 100);
    return player[stat] - before;
  },

  monthlyFixedTotal() {
    const m = player.monthlyFixed;
    return (m.rent || 0) + (m.commute || 0) + (m.other || 0);
  },

  dayName() {
    return CONFIG.DAY_NAMES[(Math.max(1, player.day) - 1) % 7];
  },

  /** 保險：把數值修正回合法範圍（DEBUG 直接改值時用） */
  sanitize(p) {
    const num = (v, d) => (Number.isFinite(Number(v)) ? Number(v) : d);
    p.money = Math.max(0, Math.round(num(p.money, 0)));
    p.energy = Player.clamp(Math.round(num(p.energy, 80)), 0, 100);
    p.academics = Player.clamp(Math.round(num(p.academics, 60)), 0, 100);
    p.mood = Player.clamp(Math.round(num(p.mood, 70)), 0, 100);
    p.week = Player.clamp(Math.round(num(p.week, 1)), 1, CONFIG.SEMESTER_WEEKS);
    p.day = Player.clamp(Math.round(num(p.day, 1)), 1, 7);
    p.apMax = Player.clamp(Math.round(num(p.apMax, CONFIG.AP_PER_DAY)), 1, 10);
    p.ap = Player.clamp(Math.round(num(p.ap, p.apMax)), 0, p.apMax);
    if (!Array.isArray(p.pets)) p.pets = [];
    if (p.pets.length > CONFIG.PET_MAX) p.pets.length = CONFIG.PET_MAX;
    return p;
  }
};

/* 暫代版 Finance：之後所有金錢出入都要走這裡（SPEC 設計總則第 4 點） */
const Finance = {
  _assertBalances() {
    if (!Number.isFinite(player.money) || player.money < 0) {
      throw new RangeError('現金餘額不可為負數或非數字');
    }
    if (!player.debt || !Number.isFinite(player.debt.cardBalance) || player.debt.cardBalance < 0) {
      throw new RangeError('信用卡餘額不可為負數或非數字');
    }
  },
  _setMoney(amount) {
    amount = Math.round(amount);
    if (!Number.isFinite(amount) || amount < 0) throw new RangeError('現金餘額不可為負數或非數字');
    player.money = amount;
    this._assertBalances();
  },
  _adjustCardBalance(delta) {
    delta = Math.round(delta);
    if (!Number.isFinite(delta)) throw new RangeError('信用卡餘額變動必須是數字');
    const next = player.debt.cardBalance + delta;
    if (!Number.isFinite(next) || next < 0) throw new RangeError('信用卡餘額不可為負數或非數字');
    player.debt.cardBalance = next;
    this._assertBalances();
  },
  earn(amount, source) {
    amount = Math.round(amount);
    if (!(amount > 0)) return false;
    this._setMoney(player.money + amount);
    player.stats.totalIncome += amount;
    return true;
  },
  spend(amount, category, opts) {
    amount = Math.round(amount);
    if (!(amount > 0) || player.money < amount) return false;
    const cat = category || 'other';
    this._setMoney(player.money - amount);
    player.stats.totalSpend += amount;
    player.stats.spendByCategory[cat] = (player.stats.spendByCategory[cat] || 0) + amount;
    return true;
  },
  deposit(amount, to) {
    amount = Math.round(amount);
    if (!(amount > 0) || player.money < amount) return false;
    this._setMoney(player.money - amount);
    if (to === 'emergency') player.savings.emergencyFund += amount;
    else player.savings.balance += amount;
    return true;
  },
  withdraw(amount, from) {
    amount = Math.round(amount);
    const key = from === 'emergency' ? 'emergencyFund' : 'balance';
    if (!(amount > 0) || player.savings[key] < amount) return false;
    player.savings[key] -= amount;
    this._setMoney(player.money + amount);
    if (from === 'emergency') player.stats.emergencyWithdrawals += amount;
    return true;
  },
  cardRepay(amount) {
    amount = Math.min(Math.round(amount), player.debt.cardBalance);
    if (!(amount > 0)) return { ok: false, paid: 0 };
    if (this._avail('money') + this._avail('savings') < amount) return { ok: false, paid: 0 };
    const r = this._take(amount, ['money', 'savings']);
    this._adjustCardBalance(-r.paid);
    return { ok: true, paid: r.paid };
  },
  receiveAsset(amount) {
    amount = Math.round(amount);
    if (!(amount > 0)) return false;
    this._setMoney(player.money + amount);
    return true;
  }
};

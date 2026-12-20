'use strict';
/* =====================================================================
 * weekly.js — 每日／月初／每週結算邏輯（SPEC 第 7 節）＋「週結算報告」畫面
 *
 * 提供（名稱照 SPEC）：
 *   Day.end() / Day.begin() / Day.requestEnd()   每日流程（7.2）
 *   Payday.run()                                 月初帳務日（7.3）
 *   Settlement.run() / finishSemester()          每週結算（7.4、7.6）
 *   weeklySettlement()                           跳到本週結束並顯示報告（結算屋用）
 *   Player.* / Finance.* 缺少的輔助函式（2.3、7.9）以 Object 擴充方式補上
 *   weeklyReport 場景（併入 MapScenes）
 *
 * 載入位置：ui.js 之後、scenes/map.js 之後、scenes/home.js 之前。
 * 還沒做的系統（Clock、Market、EventEngine、ending 場景）一律先檢查是否存在再呼叫。
 * ===================================================================== */

/* ---------- 資料：SPEC 7.1 常數（已存在的欄位不覆蓋）＋本檔規則參數 ---------- */
const WEEKLY_CONFIG_DEFAULTS = {
  DAYS_PER_WEEK: 7,
  MIDTERM_WEEK: 8, FINAL_WEEK: 16,
  CLOCK: {
    DAY_START_MIN: 420, DAY_LENGTH_MIN: 1020, HOURS_PER_AP: 2,
    LATE_NIGHT_RECOVER_RATE: 0.5,
    BEDTIME_HINT_ELAPSED: [900, 960]
  },
  CALENDAR: {
    DAY_NAMES: ['週一', '週二', '週三', '週四', '週五', '週六', '週日'],
    DAY_EFFECTS: { 1: { mood: -1 }, 6: { mood: +1 }, 7: { mood: +1 } },
    MARKET_DAYS: [1, 2, 3, 4, 5]
  },
  SAVINGS_APR: 0.015, CARD_APR: 0.15,
  CARD_MIN_RATE: 0.10, CARD_MIN_AMOUNT: 1000, CARD_LATE_FEE: 500,
  ENERGY_DAILY_RECOVER: 10,
  MOOD_WEEKLY_BASE: -4,
  ACADEMICS_WEEKLY_DECAY: 4,
  ACADEMICS_WARN_LINE: 40, ACADEMICS_FAIL_LINE: 30,
  RETAKE_FEE: 3000, DELAY_COST: 30000, EXAM_PASS_LINE: 60,
  PET_MOOD_CAP: 6,
  HARD: {
    CARD_LIMIT: 15000, EVENT_CHANCE_PER_SCENE: 0.25, EVENT_MAX_PER_WEEK: 2,
    ARREARS_PENALTY_RATE: 0.05, BANKRUPT_MISSED_MONTHS: 2, QUIZ_REWARD: 500
  },
  // SPEC 7.7：單次行動數值
  ACTIONS: {
    rest: { label: '在家休息', ap: 1, hours: 2, energy: 10, mood: 2, perDay: 2 }
  },
  // 本檔自訂的規則參數（SPEC 沒有給常數的地方）
  RULES: {
    minApToEndDay: 2,            // 「結束今天」至少要花的 AP（SPEC 4.4）；測試時可改成 0
    lateNightElapsed: 900,       // 22:00 起不再限制「結束今天」（自 07:00 起經過的分鐘）
    furnitureEnergyCap: 5,       // 家具對睡眠恢復的加成上限
    petUnpaidHappiness: -20,     // 付不出飼料：該隻寵物快樂度
    petUnpaidMood: -2,           // 付不出飼料：每隻心情
    petUnpaidMoodCap: -6,        // 所有寵物合計最多
    arrearsMoodPenalty: 10,      // 固定支出欠繳
    lateFeeMoodPenalty: 5,       // 信用卡最低還款逾期
    burnoutApPenalty: 2,         // 昏倒／崩潰隔天少的 AP
    delayMoodPenalty: 15,        // 延畢心情
    tutoringAcademics: 10,       // 被當後補救輔導加學業
    tutoringMood: -10,           // 被當的心情
    absentExamAcademics: -15,    // 缺考
    requireExamScene: 'school'   // 只有 school 場景存在時才判定「缺考」（考試功能做好之前不誤判）
  }
};

const isPlainObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
function fillDefaults(target, defaults) {
  for (const k of Object.keys(defaults)) {
    if (target[k] === undefined) target[k] = JSON.parse(JSON.stringify(defaults[k]));
    else if (isPlainObj(target[k]) && isPlainObj(defaults[k])) fillDefaults(target[k], defaults[k]);
  }
}
fillDefaults(CONFIG, WEEKLY_CONFIG_DEFAULTS);

/* ---------- 資料：文字（報告、提示、結局佔位） ---------- */
const WEEKLY_TEXT = {
  stat: { money: '金錢', energy: '體力', academics: '學業', mood: '心情' },
  lines: {
    allowance: '生活費入帳', arrears: '補繳欠款', rent: '房租', commute: '通勤',
    otherFixed: '其他固定花費', installment: '分期付款', cardMin: '信用卡最低還款',
    pet: '寵物飼料', savingsInterest: '活存利息', emergencyInterest: '預備金利息',
    cardInterest: '信用卡利息', retake: '重修費', cardLate: '信用卡逾期費'
  },
  mood: {
    base: '每週基本消耗', pet: '寵物陪伴', furniture: '家具', social: '聚會', exercise: '規律運動',
    bike: '騎腳踏車通勤', card: '信用卡有負債', lowEnergy: '體力過低 2 天以上',
    academics: '學業低於警戒線', arrears: '有欠繳', petUnpaid: '寵物沒飯吃'
  },
  acad: { noSchool: '本週沒有上學' },
  warn: {
    petUnpaid: '付不出 {name} 的飼料錢（{cost} 元），牠的快樂度下降了。',
    emergencyUsed: '動用了緊急預備金 {amount} 元。',
    savingsUsed: '現金不夠，從活存扣了 {amount} 元。',
    arrearsNew: '{label} 不足 {amount} 元，記為欠繳（含 5% 罰金，共欠 {debt} 元），心情 −10。',
    missed: '已連續 {n} 個月欠繳；再欠 {left} 個月就會破產！',
    cardLate: '付不出信用卡最低還款，逾期費 {fee} 元已加進卡債，心情 −5。',
    acadWarn: '學業警示：學業低於 {line}（已連續 {n} 週）。',
    failed: '學業連續低於 {line}，這一科被當了！重修費 {fee} 元，補救輔導學業 +10、心情 −10。',
    retakeUnpaid: '重修費付不出來，{fee} 元記入欠繳。',
    absent: '考試週沒有參加考試，視同缺考：學業 −15、被當 1 科。',
    tipEmergency: '銀行有「緊急預備金專戶」，建議存下 3 個月的固定支出，遇到意外才不會欠繳或刷卡。'
  },
  report: {
    titleWeekly: '📋 第 {week} 週結算報告',
    titlePayday: '📅 月初帳務',
    money: '金錢收支', stats: '四個數值（本週開始 → 現在）', mood: '心情明細',
    notes: '提醒', continue: '繼續', continueEnd: '看結果', empty: '（本週沒有收支）'
  },
  ending: {
    bankrupt: { icon: '💥', title: '破產了', body: '連續欠繳固定支出，學期提前結束。\n破產後不能續玩，只能重新開始。\n（結局畫面還在建置中）' },
    graduated: { icon: '🎓', title: '學期結束', body: '你完成了這個學期！\n（結局與雷達圖畫面還在建置中）' },
    delayed: { icon: '📚', title: '學期結束：延畢', body: '你沒有達到畢業門檻，延畢費用已經扣款。\n（結局與雷達圖畫面還在建置中）' }
  }
};

const tpl = (s, v) => String(s).replace(/\{(\w+)\}/g, (_, k) => (v && v[k] !== undefined ? v[k] : ''));
const fmtSigned = (n) => (n >= 0 ? '+' : '−') + UI.fmt(Math.abs(n));

// 持有哪些東西算「有車」（之後 data/products.js 有 vehicle 欄位就改用商品資料）
const VEHICLE_ITEMS = [{ id: 'scooter', vehicle: 'motor' }, { id: 'car', vehicle: 'car' }];

/* ---------- 本檔新增的執行期欄位：player.progress.ext ---------- */
function progressExt() {
  const pr = player.progress;
  if (!pr.ext) pr.ext = { weekStart: null, monthStart: null, weekLog: [], dayCounters: { key: '' } };
  return pr.ext;
}
function takeSnapshot() {
  const s = player.stats;
  return {
    week: player.week, money: player.money, energy: player.energy,
    academics: player.academics, mood: player.mood,
    income: s.totalIncome, spend: s.totalSpend, byCat: Object.assign({}, s.spendByCategory)
  };
}

/* ---------- Player 輔助函式（SPEC 2.3；已存在就不覆蓋） ---------- */
const PLAYER_EXT = {
  isPayday() { return (player.week - 1) % CONFIG.WEEKS_PER_MONTH === 0 && player.day === 1; },
  petWeeklyCost() { return player.pets.reduce((a, p) => a + (p.weeklyCost || 0), 0); },
  /** 扣 AP（所有行動唯一入口），同步累計 apSpentToday；AP 不夠回傳 false */
  spendAp(n) {
    n = Math.round(n);
    if (!(n > 0)) return true;
    if (player.ap < n) return false;
    player.ap -= n;
    player.apSpentToday += n;
    return true;
  },
  canEndDay() {
    return player.apSpentToday >= CONFIG.RULES.minApToEndDay || player.ap <= 0 ||
      (player.clock && player.clock.elapsed >= CONFIG.RULES.lateNightElapsed) ||
      !Day.hasActionAvailable();
  },
  endDayBlockedReason() {
    return '今天至少要行動 ' + CONFIG.RULES.minApToEndDay + ' 點 AP 才能結束（目前 ' + player.apSpentToday + ' 點）';
  },
  hasVehicle(types) {
    const items = (typeof PRODUCTS !== 'undefined' && Array.isArray(PRODUCTS) && PRODUCTS.some(p => p.vehicle))
      ? PRODUCTS.filter(p => p.vehicle) : VEHICLE_ITEMS;
    return items.some(it => (!types || types.indexOf(it.vehicle) >= 0) && (player.inventory[it.id] || 0) > 0);
  },
  /** min(PET_MOOD_CAP, Σ floor(happiness / 25))；快樂度 < 20 的寵物不計 */
  petMoodBonus() {
    let sum = 0;
    for (const p of player.pets) if (p.happiness >= 20) sum += Math.floor(p.happiness / 25);
    return Math.min(CONFIG.PET_MOOD_CAP, sum);
  },
  liquidMonths() {
    return (player.savings.emergencyFund + 0.5 * player.savings.balance) / Math.max(1, Player.monthlyFixedTotal());
  },
  riskRatio() {
    if (typeof Market === 'undefined' || !Market.holdingsValue) return 0;
    const v = Market.holdingsValue();
    return v / Math.max(1, v + player.money + player.savings.balance + player.savings.emergencyFund);
  },
  netWorth() {
    const d = player.debt;
    const inst = d.installments.reduce((a, i) => a + (i.monthlyPay || 0) * (i.monthsLeft || 0), 0);
    const hold = (typeof Market !== 'undefined' && Market.holdingsValue) ? Market.holdingsValue() : 0;
    return player.money + player.savings.balance + player.savings.emergencyFund + hold -
      d.cardBalance - inst - d.studentLoan - d.arrears;
  }
};
for (const k of Object.keys(PLAYER_EXT)) if (typeof Player[k] !== 'function') Player[k] = PLAYER_EXT[k];

/* ---------- Finance 擴充（SPEC 7.9：payFixed / pay / payForced） ---------- */
const FINANCE_EXT = {
  _METHOD: { cash: 'money', savings: 'savings', emergency: 'emergency', card: 'card' },
  _order(methods) { return methods.map(m => this._METHOD[m] || m); },
  _avail(src) {
    if (src === 'money') return player.money;
    if (src === 'savings') return player.savings.balance;
    if (src === 'emergency') return player.savings.emergencyFund;
    if (src === 'card') return Math.max(0, player.debt.cardLimit - player.debt.cardBalance);
    return 0;
  },
  /** 依序從各來源扣款（部分扣款），回傳 { paid, shortfall, parts } */
  _take(amount, order) {
    amount = Math.max(0, Math.round(amount));
    let remain = amount;
    const parts = { money: 0, savings: 0, emergency: 0, card: 0 };
    for (const src of order) {
      if (remain <= 0) break;
      const t = Math.min(this._avail(src), remain);
      if (t <= 0) continue;
      if (src === 'money') this._setMoney(player.money - t);
      else if (src === 'savings') player.savings.balance -= t;
      else if (src === 'emergency') { player.savings.emergencyFund -= t; player.stats.emergencyWithdrawals += t; }
      else if (src === 'card') this._adjustCardBalance(t);
      parts[src] += t;
      remain -= t;
    }
    return { paid: amount - remain, shortfall: remain, parts };
  },
  /** 記錄消費統計（totalSpend、分類、kind、衝動消費） */
  _record(amount, category, kind) {
    amount = Math.round(amount);
    if (!(amount > 0)) return;
    const s = player.stats, k = kind || 'other';
    s.totalSpend += amount;
    s.spendByCategory[category] = (s.spendByCategory[category] || 0) + amount;
    s.spendByKind[k] = (s.spendByKind[k] || 0) + amount;
    if (k === 'want') s.impulseSpend += amount;
    else if (k === 'mixed') s.impulseSpend += Math.round(amount * 0.5);
  },
  /** 固定支出：現金 → 活存 → 預備金（不可刷卡）；不足的部分以 shortfall 回傳 */
  payFixed(amount, category) {
    const r = this._take(amount, ['money', 'savings', 'emergency']);
    this._record(r.paid, category, 'fixed');
    return r;
  },
  /** 一般付款：all-or-nothing；methods 例如 ['cash','savings']；回傳 { ok, paid, shortfall, parts } */
  pay(amount, category, opts) {
    opts = opts || {};
    amount = Math.round(amount);
    if (!(amount > 0)) return { ok: true, paid: 0, shortfall: 0, parts: {} };
    const order = this._order(opts.methods || ['cash']);
    const total = order.reduce((a, s) => a + this._avail(s), 0);
    if (total < amount) return { ok: false, paid: 0, shortfall: amount, parts: {} };
    const r = this._take(amount, order);
    this._record(amount, category, opts.kind);
    return { ok: true, paid: amount, shortfall: 0, parts: r.parts };
  },
  /** 強制扣款（延畢）：全額計入支出；扣不到的差額轉為學貸 debt.studentLoan */
  payForced(amount, category, opts) {
    opts = opts || {};
    amount = Math.round(amount);
    const r = this._take(amount, this._order(opts.order || ['money', 'savings', 'emergency']));
    this._record(amount, category, 'fixed');
    if (r.shortfall > 0) player.debt.studentLoan += r.shortfall;
    return r;
  }
};
for (const k of Object.keys(FINANCE_EXT)) if (Finance[k] === undefined) Finance[k] = FINANCE_EXT[k];

/* ---------- 小工具：報告的收支列 ---------- */
function addLine(list, label, amount, type, note) {
  list.push({ label, amount, type: type || 'cash', note: note || '' });
}
/** 把「用了哪些來源」變成警示文字 */
function noteSources(rep, parts) {
  const T = WEEKLY_TEXT.warn;
  if (parts && parts.savings > 0) rep.warnings.push(tpl(T.savingsUsed, { amount: UI.fmt(parts.savings) }));
  if (parts && parts.emergency > 0) rep.warnings.push(tpl(T.emergencyUsed, { amount: UI.fmt(parts.emergency) }));
}

/* =====================================================================
 * Day — 每日流程（SPEC 7.2）
 * ===================================================================== */
const Day = {
  actionProviders: [],     // 各場景註冊「今天還有沒有耗 AP 的行動可做」的函式，供防卡死判斷

  hasActionAvailable() {
    return this.actionProviders.some(fn => { try { return !!fn(); } catch (e) { return false; } });
  },

  /** 每日計數器（例如今天已休息幾次）；換天自動歸零 */
  counter(name) {
    const ex = progressExt(), key = player.week + '-' + player.day;
    if (ex.dayCounters.key !== key) ex.dayCounters = { key };
    return ex.dayCounters[name] || 0;
  },
  bump(name) {
    this.counter(name);
    const c = progressExt().dayCounters;
    c[name] = (c[name] || 0) + 1;
  },

  furnitureBonus(key) {
    if (typeof PRODUCTS === 'undefined' || !Array.isArray(PRODUCTS)) return 0;
    let sum = 0;
    for (const id of player.house.furniture) {
      const p = PRODUCTS.find(x => x.id === id);
      if (p && p.furniture && p.furniture[key]) sum += p.furniture[key];
    }
    return sum;
  },

  /** 睡眠恢復預估：plan = 預計恢復量、actual = 扣掉上限 100 後實際恢復量 */
  sleepPreview(forced) {
    const C = CONFIG;
    const raw = (C.ENERGY_DAILY_RECOVER + Math.min(C.RULES.furnitureEnergyCap, this.furnitureBonus('energyBonus'))) *
      (forced ? C.CLOCK.LATE_NIGHT_RECOVER_RATE : 1);
    const plan = Math.round(raw);
    return { plan, actual: Math.min(100 - player.energy, plan) };
  },

  /** 新的一天開始的日效果（週一心情 −1、週六日心情 +1）；回傳要顯示的文字 */
  begin() {
    const out = [], eff = CONFIG.CALENDAR.DAY_EFFECTS[player.day];
    if (!eff) return out;
    for (const stat of Object.keys(eff)) {
      Player.add(stat, eff[stat]);
      out.push(CONFIG.DAY_NAMES[player.day - 1] + '：' + WEEKLY_TEXT.stat[stat] + ' ' + (eff[stat] > 0 ? '+' : '−') + Math.abs(eff[stat]));
    }
    return out;
  },

  /**
   * 結束今天（睡覺）。p 預留給 SPEC 的 Day.end(player) 寫法，實際用全域 player。
   * opts.forced：被迫（熬夜）；opts.skipped：結算屋「跳到本週結束」
   */
  end(p, opts) {
    opts = opts || {};
    const C = CONFIG, forced = !!opts.forced;
    const res = {
      forced, week: player.week, day: player.day, energyBefore: player.energy, energyGain: 0,
      dayEffects: [], weekly: null, payday: null, endState: null, fainted: false, tips: []
    };
    // 0. 時鐘補完（Clock 還沒做時略過）
    if (typeof Clock !== 'undefined' && Clock.finishDay) Clock.finishDay();
    // 1. 體力過低天數
    if (player.energy < 20) player.weekly.lowEnergyDays++;
    // 2. 睡眠恢復
    res.energyGain = Player.add('energy', this.sleepPreview(forced).plan);
    // 3. 昏倒判定
    if (player.energy === 0 || player.mood === 0) { player.progress.burnoutNextDay = true; res.fainted = true; }
    // 4. day++
    player.day++;
    // 5. 週結算
    if (player.day > C.DAYS_PER_WEEK) {
      res.weekly = Settlement.run();
      if (res.weekly.endState) {
        res.endState = res.weekly.endState;
        player.progress.ext.dayCounters = { key: '' };
        return res;                         // 學期結束：不再開新的一天
      }
    }
    // 6. 新的一天：AP 重置
    player.apMax = C.AP_PER_DAY;
    player.ap = C.AP_PER_DAY - (player.progress.burnoutNextDay ? C.RULES.burnoutApPenalty : 0);
    player.progress.burnoutNextDay = false;
    player.apSpentToday = 0;
    if (player.clock) player.clock.elapsed = 0;
    // 6b. 日效果
    res.dayEffects = this.begin();
    // 7. 月初帳務
    if (Player.isPayday()) {
      res.payday = Payday.run();
      if (res.payday.bankrupt) res.endState = { reason: 'bankrupt' };
      if (res.payday.tip) res.tips.push(res.payday.tip);
    }
    // 8. 事件預抽（EventEngine 還沒做時略過）
    if (typeof EventEngine !== 'undefined' && EventEngine.rollDay) EventEngine.rollDay();
    return res;
  },

  /** 按下「睡覺／結束今天」：先確認（顯示預估恢復量），確認後執行並顯示結果 */
  requestEnd() {
    if (!Player.canEndDay()) { UI.toast(Player.endDayBlockedReason(), { type: 'warn' }); return; }
    const pv = this.sleepPreview(false);
    const lastDay = player.day === CONFIG.DAYS_PER_WEEK;
    UI.confirm({
      title: '結束今天', icon: '😴',
      body: '睡一覺可以恢復體力 +' + pv.actual + '（' + player.energy + ' → ' + (player.energy + pv.actual) + '）。' +
        (lastDay ? '\n今天是本週最後一天，睡醒會進入「週結算」。' : '') + '\n確定要結束今天嗎？',
      okLabel: '睡覺', onOk: () => this.present(this.end())
    });
  },

  /** 顯示一次 Day.end 的結果：有週結算或結局 → 報告畫面；否則用提示訊息 */
  present(res) {
    if (res.weekly || res.endState) {
      changeScene('weeklyReport', { result: res });
      for (const t of res.tips) if (t === 'bankEmergency') this._tipDialog('bankEmergency');
      return;
    }
    UI.toast('☀ 第 ' + player.week + ' 週・' + Player.dayName() + '　睡眠恢復體力 +' + res.energyGain, { type: 'good', ms: 2600 });
    for (const t of res.dayEffects) UI.toast(t, { ms: 2600 });
    if (res.fainted) UI.toast('你昨天累倒了，今天少 ' + CONFIG.RULES.burnoutApPenalty + ' 點 AP', { type: 'warn', ms: 3200 });
  },

  _tipDialog(id) {
    if (id === 'bankEmergency') {
      UI.dialog({ title: '小提醒', icon: '💡', body: WEEKLY_TEXT.warn.tipEmergency });
    }
  }
};

/* =====================================================================
 * Payday — 月初帳務日（SPEC 7.3）：第 1、5、9、13 週的第 1 天
 * ===================================================================== */
const Payday = {
  run() {
    const C = CONFIG, T = WEEKLY_TEXT, d = player.debt, ex = progressExt();
    const rep = { kind: 'payday', week: player.week, lines: [], warnings: [], bankrupt: false, tip: null,
      moneyBefore: player.money, moneyAfter: player.money };
    ex.monthStart = takeSnapshot();          // 本月預算的起點（在入帳與扣款之前）

    // 1. 生活費入帳
    const a = player.income.allowance;
    if (a > 0) { Finance.earn(a, 'allowance'); addLine(rep.lines, T.lines.allowance, +a, 'cash'); }

    // 2. 固定支出：先補繳欠款，再房租、通勤、其他
    let newShort = 0;
    if (d.arrears > 0) {
      const r = Finance.payFixed(d.arrears, 'arrears');
      d.arrears -= r.paid;
      if (r.paid > 0) addLine(rep.lines, T.lines.arrears, -r.paid, 'cash');
      noteSources(rep, r.parts);
    }
    const items = [['rent', player.monthlyFixed.rent], ['commute', player.monthlyFixed.commute], ['otherFixed', player.monthlyFixed.other]];
    for (const it of items) {
      const amount = Math.max(0, Math.round(it[1] || 0));
      if (amount <= 0) continue;
      const r = Finance.payFixed(amount, it[0]);
      if (r.paid > 0) addLine(rep.lines, T.lines[it[0]], -r.paid, 'cash');
      noteSources(rep, r.parts);
      if (r.shortfall > 0) {
        const owe = Math.ceil(r.shortfall * (1 + C.HARD.ARREARS_PENALTY_RATE));
        d.arrears += owe;
        newShort += r.shortfall;
        addLine(rep.lines, T.lines[it[0]] + '（欠繳）', 0, 'debt', '欠 ' + UI.fmt(owe));
        rep.warnings.push(tpl(T.warn.arrearsNew, { label: T.lines[it[0]], amount: UI.fmt(r.shortfall), debt: UI.fmt(owe) }));
      }
    }
    if (newShort > 0) Player.add('mood', -C.RULES.arrearsMoodPenalty);

    // 3. 分期付款（依序付款；不足記入欠繳；償還本金不算消費）
    for (const ins of d.installments.slice()) {
      const r = Finance._take(ins.monthlyPay, ['money', 'savings', 'emergency']);
      if (r.paid > 0) addLine(rep.lines, T.lines.installment + '：' + (ins.name || ''), -r.paid, 'cash');
      noteSources(rep, r.parts);
      if (r.shortfall > 0) { d.arrears += r.shortfall; newShort += r.shortfall; }
      ins.monthsLeft--;
      if (ins.monthsLeft <= 0) d.installments.splice(d.installments.indexOf(ins), 1);
    }

    // 4. 信用卡最低還款
    if (d.cardBalance > 0) {
      const minPay = Math.min(d.cardBalance, Math.max(C.CARD_MIN_AMOUNT, Math.round(d.cardBalance * C.CARD_MIN_RATE)));
      const r = Finance._take(minPay, ['money', 'savings', 'emergency']);
      Finance._adjustCardBalance(-r.paid);
      if (r.paid > 0) addLine(rep.lines, T.lines.cardMin, -r.paid, 'cash');
      noteSources(rep, r.parts);
      if (r.shortfall > 0) {
        Finance._adjustCardBalance(C.CARD_LATE_FEE);
        d.lateFeesPaid += C.CARD_LATE_FEE;
        Finance._record(C.CARD_LATE_FEE, 'fee', 'fixed');
        player.stats.feesPaid += C.CARD_LATE_FEE;
        Player.add('mood', -C.RULES.lateFeeMoodPenalty);
        addLine(rep.lines, T.lines.cardLate, 0, 'debt', '＋' + UI.fmt(C.CARD_LATE_FEE) + ' 卡債');
        rep.warnings.push(tpl(T.warn.cardLate, { fee: UI.fmt(C.CARD_LATE_FEE) }));
        newShort += r.shortfall;
      }
    }

    // 連續欠繳計數（有新欠繳，或舊欠款還沒補完 → 算這個月欠繳）
    if (newShort > 0 || d.arrears > 0) d.missedMonths++; else d.missedMonths = 0;

    // 5. 破產判定
    if (d.missedMonths >= C.HARD.BANKRUPT_MISSED_MONTHS) {
      player.progress.bankrupt = true;
      rep.bankrupt = true;
    } else if (d.missedMonths > 0) {
      rep.warnings.push(tpl(T.warn.missed, { n: d.missedMonths, left: C.HARD.BANKRUPT_MISSED_MONTHS - d.missedMonths }));
    }

    // 6. 紀錄到本週明細
    for (const l of rep.lines) ex.weekLog.push(l);
    rep.moneyAfter = player.money;

    // 7. 預備金提示（只提示一次）
    if (Player.liquidMonths() < 1 && !player.progress.tips.bankEmergency) {
      player.progress.tips.bankEmergency = true;
      rep.tip = 'bankEmergency';
    }
    return rep;
  }
};

/* =====================================================================
 * Settlement — 每週結算（SPEC 7.4、7.6）：第 7 天結束時由 Day.end 呼叫
 * ===================================================================== */
const Settlement = {
  /** 心情明細（只計算不套用；結算屋預覽也會用）。acad = 用來判斷「學業低於警戒線」的學業值 */
  moodParts(acad) {
    const C = CONFIG, T = WEEKLY_TEXT.mood, w = player.weekly, parts = [];
    const push = (label, delta) => { if (delta) parts.push({ label, delta }); };
    push(T.base, C.MOOD_WEEKLY_BASE);
    push(T.pet, Player.petMoodBonus());
    push(T.furniture, Day.furnitureBonus('moodBonus'));
    push(T.social, (w.socialCount || 0) * 3);
    push(T.exercise, w.exerciseCount >= 2 ? 3 : 0);
    push(T.bike, w.bikeMoodGain || 0);
    push(T.card, player.debt.cardBalance > 0 ? -3 : 0);
    push(T.lowEnergy, w.lowEnergyDays >= 2 ? -5 : 0);
    push(T.academics, (acad === undefined ? player.academics : acad) < C.ACADEMICS_WARN_LINE ? -4 : 0);
    push(T.arrears, player.debt.arrears > 0 ? -5 : 0);
    return parts;
  },

  /** 預估下一次週結算（結算屋顯示用，不會改任何資料） */
  preview() {
    const C = CONFIG, d = player.debt;
    const acad = player.academics - (player.weekly.schoolActions === 0 ? C.ACADEMICS_WEEKLY_DECAY : 0);
    const parts = this.moodParts(acad);
    return {
      petCost: Player.petWeeklyCost(),
      savingsInterest: Math.floor(player.savings.balance * C.SAVINGS_APR / 52) +
        Math.floor(player.savings.emergencyFund * C.SAVINGS_APR / 52),
      cardInterest: Math.ceil(d.cardBalance * C.CARD_APR / 52),
      academicsDecay: player.weekly.schoolActions === 0 ? C.ACADEMICS_WEEKLY_DECAY : 0,
      moodParts: parts,
      moodTotal: parts.reduce((a, p) => a + p.delta, 0)
    };
  },

  run() {
    const C = CONFIG, T = WEEKLY_TEXT, d = player.debt, w = player.weekly, ex = progressExt();
    const ws = ex.weekStart || takeSnapshot();
    const own = [];
    const rep = {
      kind: 'weekly', week: player.week, lines: [], moodParts: [], moodDelta: 0, acadParts: [],
      warnings: [], changes: [], moneyBefore: ws.money, moneyAfter: 0, endState: null, marketNote: null
    };

    // 1. 寵物飼料（現金 → 活存）；付不出：快樂度 −20、心情 −2（合計最多 −6）
    let paidCount = 0, paidSum = 0, petLoss = 0;
    for (const pet of player.pets) {
      const r = Finance.pay(pet.weeklyCost, 'pet', { kind: 'need', methods: ['cash', 'savings'] });
      if (r.ok) { paidCount++; paidSum += pet.weeklyCost; }
      else {
        pet.happiness = Player.clamp(pet.happiness + C.RULES.petUnpaidHappiness, 0, 100);
        petLoss += C.RULES.petUnpaidMood;
        rep.warnings.push(tpl(T.warn.petUnpaid, { name: pet.name, cost: UI.fmt(pet.weeklyCost) }));
      }
    }
    if (paidSum > 0) addLine(own, T.lines.pet + '（' + paidCount + ' 隻）', -paidSum, 'cash');
    petLoss = Math.max(petLoss, C.RULES.petUnpaidMoodCap);

    // 2. 利息：活存、預備金每週複利；信用卡計入支出
    const si = Math.floor(player.savings.balance * C.SAVINGS_APR / 52);
    const ei = Math.floor(player.savings.emergencyFund * C.SAVINGS_APR / 52);
    if (si > 0) { player.savings.balance += si; addLine(own, T.lines.savingsInterest, +si, 'asset', '入活存'); }
    if (ei > 0) { player.savings.emergencyFund += ei; addLine(own, T.lines.emergencyInterest, +ei, 'asset', '入預備金'); }
    const ci = Math.ceil(d.cardBalance * C.CARD_APR / 52);
    if (ci > 0) {
      Finance._adjustCardBalance(ci);
      player.stats.cardInterestPaid += ci;
      Finance._record(ci, 'interest', 'other');
      addLine(own, T.lines.cardInterest, -ci, 'debt', '加進卡債');
    }

    // 3. 股市摘要（Market 還沒做時略過）
    if (typeof Market !== 'undefined' && Market.weekSummary) rep.marketNote = Market.weekSummary();

    // 4. 學業：本週沒有任何學校行動 → 扣分
    if (w.schoolActions === 0) {
      Player.add('academics', -C.ACADEMICS_WEEKLY_DECAY);
      rep.acadParts.push({ label: T.acad.noSchool, delta: -C.ACADEMICS_WEEKLY_DECAY });
    }

    // 5. 心情
    const parts = this.moodParts();
    if (petLoss) parts.push({ label: T.mood.petUnpaid, delta: petLoss });
    const total = parts.reduce((a, p) => a + p.delta, 0);
    rep.moodParts = parts;
    rep.moodDelta = Player.add('mood', total);

    // 6. 學業門檻與考試（7.6）
    const pr = player.progress;
    if (player.academics < C.ACADEMICS_WARN_LINE) {
      pr.warnWeeks++;
      rep.warnings.push(tpl(T.warn.acadWarn, { line: C.ACADEMICS_WARN_LINE, n: pr.warnWeeks }));
    } else pr.warnWeeks = 0;
    if (player.academics < C.ACADEMICS_FAIL_LINE && pr.warnWeeks >= 2) {
      pr.failedCourses++;
      const r = Finance.pay(C.RETAKE_FEE, 'retake', { kind: 'fixed', methods: ['cash', 'savings', 'emergency', 'card'] });
      if (r.ok) addLine(own, T.lines.retake, -C.RETAKE_FEE, 'cash');
      else { d.arrears += C.RETAKE_FEE; rep.warnings.push(tpl(T.warn.retakeUnpaid, { fee: UI.fmt(C.RETAKE_FEE) })); }
      Player.add('academics', C.RULES.tutoringAcademics);
      Player.add('mood', C.RULES.tutoringMood);
      pr.warnWeeks = 0;
      rep.warnings.push(tpl(T.warn.failed, { line: C.ACADEMICS_FAIL_LINE, fee: UI.fmt(C.RETAKE_FEE) }));
    }
    const examWeek = player.week === C.MIDTERM_WEEK || player.week === C.FINAL_WEEK;
    const examReady = typeof SceneManager !== 'undefined' && !!SceneManager.scenes[C.RULES.requireExamScene];
    if (examWeek && examReady && !w.examTaken) {
      Player.add('academics', C.RULES.absentExamAcademics);
      pr.failedCourses++;
      rep.warnings.push(T.warn.absent);
    }

    // 7. 雷達快照
    player.stats.weeklySnapshots.push({ week: player.week, riskRatio: Player.riskRatio(),
      liquidMonths: Player.liquidMonths(), net: Player.netWorth() });

    // 報告用：本週四個數值（開始 → 現在）與完整收支明細（含月初帳務）
    rep.lines = ex.weekLog.concat(own);
    rep.moneyAfter = player.money;
    for (const k of ['money', 'energy', 'academics', 'mood']) {
      rep.changes.push({ key: k, label: T.stat[k], before: ws[k], after: player[k] });
    }

    // 8. 歸零與前進
    player.weekly = createDefaultPlayer().weekly;
    player.week++;
    player.day = 1;
    ex.weekStart = takeSnapshot();
    ex.weekLog = [];
    ex.dayCounters = { key: '' };

    // 9. 學期結束？
    if (player.week > C.SEMESTER_WEEKS) rep.endState = this.finishSemester();
    return rep;
  },

  /** 第 16 週結算後：延畢判定與扣款（7.6），回傳 endState */
  finishSemester() {
    const C = CONFIG, pr = player.progress;
    const delayed = pr.failedCourses >= 2 || player.academics < 40;
    const st = { reason: delayed ? 'delayed' : 'graduated', delayCost: 0, loan: 0 };
    if (delayed) {
      pr.delayedGraduation = true;
      const r = Finance.payForced(C.DELAY_COST, 'tuition', { order: ['money', 'savings', 'emergency'] });
      player.stats.delayCost = C.DELAY_COST;
      Player.add('mood', -C.RULES.delayMoodPenalty);
      st.delayCost = C.DELAY_COST;
      st.loan = r.shortfall;
    }
    return st;
  },

  /** 新遊戲設定完成後呼叫：建立本週起點、執行第一次月初帳務、套用第 1 天的日效果 */
  startGame() {
    const ex = progressExt();
    ex.weekStart = takeSnapshot();
    ex.weekLog = [];
    ex.dayCounters = { key: '' };
    const payday = Payday.run();
    const dayEffects = Day.begin();
    return { payday, dayEffects };
  },

  /** 進入結局；ending 場景還沒做時用對話框代替（破產後只能重新開始或回標題） */
  goEnding(reason) {
    if (typeof SceneManager !== 'undefined' && SceneManager.scenes.ending) { changeScene('ending', { reason }); return; }
    const t = WEEKLY_TEXT.ending[reason] || WEEKLY_TEXT.ending.graduated;
    UI.dialog({
      title: t.title, icon: t.icon, body: t.body,
      buttons: [
        { label: '回標題', onClick: () => changeScene('title') },
        { label: '重新開始', primary: true, onClick: () => Game.newGame() }
      ]
    });
  }
};

/**
 * 跳到本週結束：把本週剩下的天數全部睡過去，做週結算（含月初帳務），再顯示報告畫面。
 * 結算屋的按鈕使用。回傳最後一次 Day.end 的結果。
 */
function weeklySettlement() {
  const startWeek = player.week;
  let last = null, guard = 0, gain = 0, days = 0;
  while (player.week === startWeek && guard++ < CONFIG.DAYS_PER_WEEK + 1) {
    last = Day.end(player, { skipped: true });
    gain += last.energyGain;
    days++;
    if (last.endState) break;
  }
  if (last) { last.skippedDays = days; last.energyGainTotal = gain; Day.present(last); }
  return last;
}

/* =====================================================================
 * weeklyReport — 週結算報告畫面（也會顯示同一天發生的月初帳務）
 * ===================================================================== */
const WeeklyReportScene = {
  hud: true, clockActive: true,

  onEnter(params) {
    const res = (params && params.result) || {};
    const T = WEEKLY_TEXT.report;
    this.res = res;
    this.returnTo = (SceneManager.previous && SceneManager.previous !== 'weeklyReport') ? SceneManager.previous : 'island';
    const wk = res.weekly, pd = res.payday;
    this.title = wk ? tpl(T.titleWeekly, { week: wk.week }) : T.titlePayday;
    this.moneyRows = wk ? wk.lines : [];
    this.paydayRows = pd ? pd.lines : [];
    this.changes = wk ? wk.changes : [];
    this.moodRows = wk ? wk.moodParts.concat(wk.acadParts.map(p => ({ label: '（學業）' + p.label, delta: p.delta }))) : [];
    // 提醒文字（先折行，之後 draw 不用再算）
    const notes = [];
    if (wk) for (const s of wk.warnings) notes.push(s);
    if (pd) for (const s of pd.warnings) notes.push(s);
    if (wk && wk.marketNote) notes.push(wk.marketNote);
    if (res.skippedDays > 1) notes.push('這一週剩下的 ' + res.skippedDays + ' 天都睡過去了（體力共恢復 +' + res.energyGainTotal + '）。');
    if (res.dayEffects) for (const s of res.dayEffects) notes.push('新的一週：' + s);
    if (res.endState) notes.push(res.endState.reason === 'bankrupt' ? '你破產了。' : '學期結束了！');
    push(); textSize(14);
    this.noteLines = [];
    for (const n of notes) { const ls = UI.wrap('・' + n, 420); for (const l of ls) this.noteLines.push(l); }
    pop();
    this.ui = [UI.button({
      x: (CONFIG.CANVAS_W - 200) / 2, y: 538, w: 200, h: 44,
      label: res.endState ? T.continueEnd : T.continue,
      onClick: () => {
        if (res.endState) Settlement.goEnding(res.endState.reason);
        else changeScene(this.returnTo);
      }
    })];
  },

  _row(label, amount, x, y, w, kind) {
    const C = CONFIG.COLORS;
    textAlign(LEFT, CENTER); fill(C.text); text(label, x, y);
    textAlign(RIGHT, CENTER);
    if (kind === 'debt') fill('#b36b00');
    else fill(amount > 0 ? C.good : (amount < 0 ? C.danger : C.textMuted));
    text(kind === 'debt' || amount === 0 ? (amount === 0 ? '—' : fmtSigned(amount)) : fmtSigned(amount), x + w, y);
  },

  draw() {
    const C = CONFIG.COLORS, T = WEEKLY_TEXT.report, res = this.res;
    background('#eaf1f8');
    push();
    textAlign(CENTER, CENTER); textStyle(BOLD); textSize(26); fill(C.text);
    text(this.title, CONFIG.CANVAS_W / 2, 90);
    pop();

    // 左：金錢收支
    UI.card(24, 116, 456, 408);
    push();
    textAlign(LEFT, CENTER); textStyle(BOLD); textSize(17); fill(C.text);
    text('💰 ' + T.money, 44, 142);
    textStyle(NORMAL); textSize(14);
    let y = 172;
    const maxRows = 11;
    const rows = this.moneyRows.slice(0, maxRows);
    if (!rows.length) { fill(C.textMuted); text(T.empty, 44, y); y += 24; }
    for (const r of rows) {
      this._row(r.label + (r.note ? '（' + r.note + '）' : ''), r.amount, 44, y, 416, r.type === 'debt' ? 'debt' : 'cash');
      y += 22;
    }
    if (this.moneyRows.length > maxRows) { fill(C.textMuted); textAlign(LEFT, CENTER); text('…另有 ' + (this.moneyRows.length - maxRows) + ' 筆', 44, y); y += 22; }
    if (this.paydayRows.length) {
      y += 10;
      textStyle(BOLD); textSize(15); fill('#2f6fb3'); textAlign(LEFT, CENTER);
      text('📅 新的月份開始（月初帳務）', 44, y); y += 26;
      textStyle(NORMAL); textSize(14);
      for (const r of this.paydayRows.slice(0, 7)) {
        this._row(r.label + (r.note ? '（' + r.note + '）' : ''), r.amount, 44, y, 416, r.type === 'debt' ? 'debt' : 'cash');
        y += 22;
      }
    }
    pop();

    // 右上：四個數值
    UI.card(496, 116, 440, 150);
    push();
    textAlign(LEFT, CENTER); textStyle(BOLD); textSize(17); fill(C.text);
    text('📊 ' + T.stats, 516, 142);
    textStyle(NORMAL); textSize(15);
    let sy = 172;
    for (const c of this.changes) {
      const diff = c.after - c.before;
      textAlign(LEFT, CENTER); fill(C.text); text(c.label, 516, sy);
      textAlign(RIGHT, CENTER);
      fill(C.textMuted);
      text((c.key === 'money' ? '$' : '') + UI.fmt(c.before) + ' → ' + (c.key === 'money' ? '$' : '') + UI.fmt(c.after), 836, sy);
      fill(diff > 0 ? C.good : (diff < 0 ? C.danger : C.textMuted));
      textStyle(BOLD);
      text(diff === 0 ? '±0' : fmtSigned(diff), 916, sy);
      textStyle(NORMAL);
      sy += 24;
    }
    pop();

    // 右中：心情明細
    UI.card(496, 278, 440, 118);
    push();
    textAlign(LEFT, CENTER); textStyle(BOLD); textSize(15); fill(C.text);
    text('😊 ' + T.mood, 516, 298);
    textStyle(NORMAL); textSize(13);
    const half = Math.ceil(this.moodRows.length / 2);
    this.moodRows.forEach((p, i) => {
      const col = i < half ? 0 : 1, row = i < half ? i : i - half;
      const x = 516 + col * 214, yy = 322 + row * 18;
      textAlign(LEFT, CENTER); fill(C.text); text(p.label, x, yy);
      textAlign(RIGHT, CENTER); fill(p.delta > 0 ? C.good : C.danger); text(fmtSigned(p.delta), x + 196, yy);
    });
    pop();

    // 右下：提醒
    UI.card(496, 408, 440, 116);
    push();
    textAlign(LEFT, TOP); textStyle(BOLD); textSize(15); fill(C.text);
    text('⚠ ' + T.notes, 516, 418);
    textStyle(NORMAL); textSize(14); fill('#8a4b00');
    const show = this.noteLines.slice(0, 4);
    show.forEach((l, i) => text(l, 516, 442 + i * 19));
    if (this.noteLines.length > 4) { fill(C.textMuted); text('…還有 ' + (this.noteLines.length - 4) + ' 行', 516, 442 + 4 * 19); }
    if (!this.noteLines.length) { fill(C.textMuted); text('沒有特別的提醒。', 516, 442); }
    pop();

    UI.drawAll(this.ui);
  },

  mousePressed(x, y) { return UI.clickAll(this.ui, x, y); }
};

// 併入場景表（main.js 的 setup() 會統一註冊）
Object.assign(MapScenes, { weeklyReport: WeeklyReportScene });

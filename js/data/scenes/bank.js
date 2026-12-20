'use strict';
/* =====================================================================
 * scenes/bank.js — 理財鎮街景（financeTown）＋銀行（bank）
 *
 * 銀行四個分頁：
 *   💰 存提款：活存、緊急預備金專戶（3 個月目標進度條）、每週複利利息預估
 *   💳 信用卡：欠款、額度、最低應繳、還款
 *   📆 分期：信用卡帳單分期、目前分期清單、提前清償
 *   📚 理財教室：四個主題（複利／緊急預備金／循環利息／分期真實成本）
 *        每個主題一頁教學＋試算器；動手操作試算器後才能挑戰；
 *        五題全對才發獎金（每主題只領一次，記在 progress.quizCleared）；答錯不扣錢，但要重看教學。
 *
 * 與既有系統的整合（不改 weekly.js）：
 *   - 利息：活存／預備金每週複利、信用卡每週計息，都由 Settlement.run() 處理；
 *     本檔只負責顯示、預估，並掛一層 hook 累計「已領到的利息」。
 *   - 分期、信用卡最低應繳：由 Payday.run() 月初自動扣款；本檔建立／清償 player.debt.installments。
 *   - Finance.deposit / withdraw / cardRepay 由 player.js 提供；installment 在這裡補上。
 * 資料：題目在 data/questions_bank.js（BANK_QUESTIONS）與 questions.js（QUESTIONS），依 set 合併。
 * 載入位置：weekly.js、home.js 之後，main.js 之前。
 * ===================================================================== */

fillDefaults(CONFIG.ACTIONS, { quiz: { label: '理財挑戰', ap: 1, hours: 1, energy: -3 } });

/* =====================================================================
 * 資料區
 * ===================================================================== */
const BANK_RULES = {
  emergencyMonths: 3,                 // 預備金目標：幾個月的固定支出
  installPlans: [                     // 信用卡帳單分期方案（feeRate ＝ 總手續費占本金比例）
    { months: 6,  feeRate: 0.04 },
    { months: 12, feeRate: 0.08 },
    { months: 24, feeRate: 0.14 }
  ],
  minConvert: 1000,                   // 帳單分期最低金額
  prepayFeeShare: 0.5,                // 提前清償：剩餘手續費要付的比例（另一半免除）
  reviewTouches: 3                    // 答錯後，重新操作試算器的次數
};

const BANK_TABS = [
  { id: 'save',  label: '💰 存提款' },
  { id: 'card',  label: '💳 信用卡' },
  { id: 'inst',  label: '📆 分期' },
  { id: 'class', label: '📚 理財教室' }
];

const bankPct = (r) => Math.round(r * 1000) / 10;      // 0.015 → 1.5
const bm = (n) => '$' + UI.fmt(n);

const BANK_TOPICS = [
  { id: 'bank_sav', icon: '📈', name: '複利與儲蓄', desc: '利息再生利息，時間是最大的槓桿',
    points: () => [
      '複利＝利息會再生利息。單利只算本金；複利把已經領到的利息一起算進下一期，時間越長差距越大。',
      '遊戲裡活存年利率 ' + bankPct(CONFIG.SAVINGS_APR) + '%，每週結算一次（每週利率＝年利率 ÷ 52），利息直接滾進餘額。',
      '72 法則：72 ÷ 年報酬率（%）≈ 本金翻倍所需年數。',
      '利率要和通膨比較：利率低於物價漲幅，錢變多了，購買力卻在縮水。'] },
  { id: 'bank_emg', icon: '🛟', name: '緊急預備金', desc: '意外來的時候，不用借錢也撐得住',
    points: () => [
      '緊急預備金是給「突發、必要、無法避免」的支出：看病、失去收入、必要維修。',
      '建議存 3–6 個月的必要生活支出（房租、餐費、通勤…）；打工或接案收入不穩，就存多一點。',
      '放在隨時領得到、本金不縮水的地方：銀行的「緊急預備金專戶」。',
      '用掉之後優先補回來。想買的東西就算特價，也不是動用預備金的理由。',
      '沒有預備金時，意外只能靠刷卡、分期或欠繳來扛——利息和壓力都會跟著來。'] },
  { id: 'bank_card', icon: '💳', name: '信用卡循環利息', desc: '只繳最低應繳，債務其實沒有消失',
    points: () => [
      '信用卡是「先花、後還」的借款。沒有全額繳清，剩下的金額要付循環利息（年息 ' + bankPct(CONFIG.CARD_APR) + '%）。',
      '遊戲裡循環利息每週滾進卡債；每月月初自動扣「最低應繳」（至少 $' + UI.fmt(CONFIG.CARD_MIN_AMOUNT) + '，或餘額的 ' + bankPct(CONFIG.CARD_MIN_RATE) + '%）。',
      '最低應繳只是「不算違約」的門檻，不是還清。付不出來要加收逾期費 $' + UI.fmt(CONFIG.CARD_LATE_FEE) + '、心情 −5。',
      '最好的習慣：只刷付得起的金額，盡量全額繳清；真的還不完，先還利率最高的債。'] },
  { id: 'bank_inst', icon: '📆', name: '分期付款的真實成本', desc: '每月只要幾百元？先算總價與年利率',
    points: () => [
      '分期總價＝每期金額 × 期數。一定要拿它和現金價比較。',
      '手續費看起來只有幾 %，但本金每個月都在減少，手續費卻照全額收，所以實質年利率通常比標示高。',
      '分期會變成每月固定負擔。多筆疊加，月初扣不出來就欠繳；連續 2 個月欠繳會破產。',
      '比較貸款看「總費用年百分率」，不要只看每月金額或「0 手續費」。'] }
];

/* =====================================================================
 * 小工具
 * ===================================================================== */
function bankProg() {
  const pr = player.progress;
  if (!pr.bank) pr.bank = { topics: {}, interestTotal: 0, converted: 0 };
  return pr.bank;
}
function bankTopic(id) {
  const b = bankProg();
  if (!b.topics[id]) b.topics[id] = { learned: false, needReview: false, attempts: 0, passes: 0 };
  return b.topics[id];
}
function bankMinutesLeft() { return CONFIG.CLOCK.DAY_LENGTH_MIN - (player.clock ? player.clock.elapsed : 0); }
function bankAdvance(h) { if (h > 0 && typeof Clock !== 'undefined' && Clock.advance) Clock.advance(Math.round(h * 60)); }
function bankWeeksToPayday() { return CONFIG.WEEKS_PER_MONTH - ((player.week - 1) % CONFIG.WEEKS_PER_MONTH); }

/** 題池：BANK_QUESTIONS ＋ QUESTIONS 中相同 set 的題目，依 id 去重 */
function bankPool(setId) {
  const seen = {}, out = [];
  const add = (arr) => { for (const q of arr) if (q && q.set === setId && !seen[q.id]) { seen[q.id] = 1; out.push(q); } };
  if (typeof QUESTIONS !== 'undefined') add(QUESTIONS);
  if (typeof BANK_QUESTIONS !== 'undefined') add(BANK_QUESTIONS);
  return out;
}
function bankSet(t) {
  const s = (typeof QUIZ_SETS !== 'undefined') ? QUIZ_SETS.find((x) => x.id === t.id) : null;
  return s || { id: t.id, title: t.name + '挑戰', pick: 5, passCorrect: 5, reward: CONFIG.HARD.QUIZ_REWARD };
}
function bankChallengeCost() {
  const a = CONFIG.ACTIONS.quiz, R = LIFE_FALLBACK;
  if (player.ap < a.ap) return { ok: false, reason: R.noAp };
  const left = bankMinutesLeft();
  if (left < a.hours * 60) return { ok: false, reason: '今天只剩 ' + (Math.max(0, left) / 60).toFixed(1) + ' 小時' };
  if (player.energy < -a.energy) return { ok: false, reason: '體力不足（需要 ' + (-a.energy) + '）' };
  return { ok: true, reason: '' };
}
const LIFE_FALLBACK = { noAp: 'AP 不夠了' };

/** 分期試算：回傳手續費、總付款、每月付款與「實質年利率」 */
function bankQuote(principal, months, feeRate) {
  const fee = Math.round(principal * feeRate), total = principal + fee, monthly = Math.ceil(total / months);
  let apr = 0;
  if (fee > 0) {
    let lo = 0, hi = 0.2;
    for (let i = 0; i < 50; i++) {
      const r = (lo + hi) / 2;
      const pv = monthly * (1 - Math.pow(1 + r, -months)) / r;
      if (pv > principal) lo = r; else hi = r;
    }
    apr = ((lo + hi) / 2) * 12;
  }
  return { fee, total, monthly, apr };
}

function bankCardMinDue(bal) {
  return Math.min(bal, Math.max(CONFIG.CARD_MIN_AMOUNT, Math.round(bal * CONFIG.CARD_MIN_RATE)));
}
/** 依遊戲規則模擬：每月月初還款，之後 4 週各計一次週息（和 Payday／Settlement 相同） */
function bankCardSim(bal, mode, fixed) {
  let months = 0, interest = 0, paid = 0;
  const series = [bal];
  while (bal > 0 && months < 120) {
    const pay = mode === 'min' ? bankCardMinDue(bal) : Math.min(bal, fixed);
    bal -= pay; paid += pay; months++;
    if (bal > 0) {
      for (let w = 0; w < CONFIG.WEEKS_PER_MONTH; w++) {
        const i = Math.ceil(bal * CONFIG.CARD_APR / 52);
        bal += i; interest += i;
      }
    }
    series.push(bal);
  }
  return { months, interest, paid, done: bal <= 0, series };
}

function bankCompound(P, bp, weeks) {
  const rate = bp / 10000, comp = [P], simp = [P];
  for (let k = 1; k <= weeks; k++) {
    comp.push(P * Math.pow(1 + rate / 52, k));
    simp.push(P * (1 + rate * k / 52));
  }
  return { comp, simp };
}

/** 活存＋預備金放著不動，到學期結束（含本週結算）的預估總額；每週無條件捨去，和 Settlement 相同 */
function bankProject(weeks) {
  let b = player.savings.balance, e = player.savings.emergencyFund;
  const pts = [b + e];
  for (let i = 0; i < weeks; i++) {
    b += Math.floor(b * CONFIG.SAVINGS_APR / 52);
    e += Math.floor(e * CONFIG.SAVINGS_APR / 52);
    pts.push(b + e);
  }
  return pts;
}

function bankPrepayQuote(ins) {
  const left = Math.max(0, ins.monthsLeft || 0), months = ins.months || left || 1;
  const owed = (ins.monthlyPay || 0) * left;
  const remainPrincipal = ins.principal ? Math.min(owed, Math.ceil(ins.principal * left / months)) : owed;
  const remainFee = Math.max(0, owed - remainPrincipal);
  const penalty = Math.round(remainFee * BANK_RULES.prepayFeeShare);
  return { owed, remainPrincipal, remainFee, penalty, waived: remainFee - penalty, charge: remainPrincipal + penalty };
}

/** 把先前已記入的手續費沖回（提前清償免除的部分） */
function bankUnrecord(amount, cat, kind) {
  const s = player.stats;
  amount = Math.min(Math.round(amount), s.totalSpend);
  if (!(amount > 0)) return;
  s.totalSpend -= amount;
  s.spendByCategory[cat] = Math.max(0, (s.spendByCategory[cat] || 0) - amount);
  s.spendByKind[kind] = Math.max(0, (s.spendByKind[kind] || 0) - amount);
  s.feesPaid = Math.max(0, s.feesPaid - amount);
}

/* ---------- Finance 補充（SPEC 7.9；已存在就不覆蓋） ---------- */
if (typeof Finance.installment !== 'function') {
  Finance.installment = function (name, principal, months, feeRate) {
    const q = bankQuote(principal, months, feeRate);
    const rec = { id: 'inst_' + player.week + '_' + player.day + '_' + player.debt.installments.length,
      name, principal, months, monthsLeft: months, monthlyPay: q.monthly, totalFee: q.fee };
    player.debt.installments.push(rec);
    if (q.fee > 0) { Finance._record(q.fee, 'fee', 'other'); player.stats.feesPaid += q.fee; }
    return rec;
  };
}

/* =====================================================================
 * 金額輸入列（−1萬 −1千 −100 [金額] +100 +1千 +1萬 最大）
 * ===================================================================== */
function makeBankPad(x, y, getMax) {
  const pad = { x, y, value: 0, btns: [] };
  pad.max = () => Math.max(0, Math.round(getMax()));
  pad.get = () => Math.max(0, Math.min(pad.max(), pad.value));
  const mk = (label, bx, fn) => pad.btns.push(UI.button({ x: bx, y, w: 56, h: 40, size: 13, label, style: 'secondary', onClick: fn }));
  const delta = (d) => () => { pad.value = Math.max(0, Math.min(pad.max(), pad.get() + d)); };
  [['−1萬', -10000], ['−1千', -1000], ['−100', -100]].forEach((s, i) => mk(s[0], x + i * 62, delta(s[1])));
  [['+100', 100], ['+1千', 1000], ['+1萬', 10000]].forEach((s, i) => mk(s[0], x + 302 + i * 62, delta(s[1])));
  mk('最大', x + 488, () => { pad.value = pad.max(); });
  pad.draw = () => {
    push();
    stroke('#c5cedb'); strokeWeight(1.5); fill(255);
    rect(x + 186, y, 110, 40, 8);
    noStroke(); fill(CONFIG.COLORS.text);
    textAlign(CENTER, CENTER); textStyle(BOLD); textSize(17);
    text(bm(pad.get()), x + 241, y + 21);
    pop();
  };
  return pad;
}

/* ---------- 繪圖小工具 ---------- */
function bankTitle(txt, x, y, size) {
  push(); textAlign(LEFT, CENTER); textStyle(BOLD); textSize(size || 17); fill(CONFIG.COLORS.text); text(txt, x, y); pop();
}
function bankRows(rows, x, y, w, gap) {
  gap = gap || 22;
  push();
  textSize(14);
  rows.forEach((r, i) => {
    const yy = y + i * gap;
    textAlign(LEFT, CENTER); textStyle(NORMAL); fill(CONFIG.COLORS.textMuted); text(r[0], x, yy);
    textAlign(RIGHT, CENTER); textStyle(BOLD); fill(r[2] || CONFIG.COLORS.text); text(r[1], x + w, yy);
  });
  pop();
}
function bankBar(x, y, w, h, k, col) {
  push(); noStroke();
  fill('#e6ebf3'); rect(x, y, w, h, h / 2);
  k = Math.max(0, Math.min(1, k));
  if (k > 0) { fill(col); rect(x, y, Math.max(h, w * k), h, h / 2); }
  pop();
}
function bankChart(x, y, w, h, series) {
  push();
  noStroke(); fill('#f4f7fb'); rect(x, y, w, h, 8);
  let lo = Infinity, hi = -Infinity;
  for (const s of series) for (const p of s.pts) { if (p < lo) lo = p; if (p > hi) hi = p; }
  if (hi - lo < 1) hi = lo + 1;
  noFill(); strokeWeight(2);
  for (const s of series) {
    stroke(s.col);
    beginShape();
    const n = s.pts.length;
    for (let i = 0; i < n; i++) vertex(x + 10 + (w - 20) * i / Math.max(1, n - 1), y + h - 10 - (h - 24) * (s.pts[i] - lo) / (hi - lo));
    endShape();
  }
  noStroke(); textSize(11); textAlign(LEFT, CENTER);
  series.forEach((s, i) => { if (s.label) { fill(s.col); text('● ' + s.label, x + 12 + i * 70, y + 12); } });
  pop();
}

/* =====================================================================
 * 教學頁的試算器定義
 *   rows：step（－－ － 值 ＋ ＋＋）或 toggle；calc(v) 算結果；draw(v, r, x, y, w) 畫結果
 * ===================================================================== */
const BANK_CALCS = {
  bank_sav: {
    rows: [
      { type: 'step', key: 'principal', label: '存入本金', min: 1000, max: 200000, step: 1000, big: 10000, fmt: bm },
      { type: 'step', key: 'bp', label: '年利率', min: 50, max: 1200, step: 50, big: 100, fmt: (v) => (v / 100).toFixed(1) + '%' },
      { type: 'step', key: 'weeks', label: '存放時間', min: 4, max: 260, step: 4, big: 52, fmt: (v) => v + ' 週（' + (v / 52).toFixed(1) + ' 年）' }
    ],
    init: () => ({ principal: 10000, bp: Math.round(CONFIG.SAVINGS_APR * 10000), weeks: 52 }),
    calc: (v) => bankCompound(v.principal, v.bp, v.weeks),
    draw(v, r, x, y, w) {
      const c = Math.round(r.comp[v.weeks]), s = Math.round(r.simp[v.weeks]);
      bankRows([
        ['單利本利和', bm(s)],
        ['複利本利和（每週複利）', bm(c)],
        ['複利多賺', '+' + bm(c - s), CONFIG.COLORS.good],
        ['72 法則：本金翻倍約需', (72 / (v.bp / 100)).toFixed(1) + ' 年']
      ], x, y, w);
      bankChart(x, y + 100, w, 96, [{ pts: r.simp, col: '#9aa4b2', label: '單利' }, { pts: r.comp, col: '#2f80ed', label: '複利' }]);
      push(); textSize(11); fill(CONFIG.COLORS.textMuted); textAlign(LEFT, TOP); textStyle(NORMAL);
      text('試算用精確數字；遊戲內每週利息會無條件捨去到整數元，實際略少。', x, y + 204, w);
      pop();
    }
  },

  bank_emg: {
    rows: [
      { type: 'step', key: 'monthly', label: '每月必要支出', min: 1000, max: 100000, step: 1000, big: 5000, fmt: bm },
      { type: 'step', key: 'months', label: '目標月數', min: 1, max: 12, step: 1, big: 3, fmt: (v) => v + ' 個月' },
      { type: 'step', key: 'weekly', label: '每週存入預備金', min: 0, max: 10000, step: 100, big: 500, fmt: bm }
    ],
    init: () => ({ monthly: Math.max(1000, Math.round(Player.monthlyFixedTotal() / 1000) * 1000) || 12000, months: BANK_RULES.emergencyMonths, weekly: 500 }),
    calc: (v) => ({ target: v.monthly * v.months }),
    draw(v, r, x, y, w) {
      const C = CONFIG.COLORS, cur = player.savings.emergencyFund, gap = Math.max(0, r.target - cur);
      const wk = gap <= 0 ? '—' : (v.weekly > 0 ? Math.ceil(gap / v.weekly) + ' 週（約 ' + (Math.ceil(gap / v.weekly) / CONFIG.WEEKS_PER_MONTH).toFixed(1) + ' 個月）' : '請先設定每週存入');
      bankRows([
        ['目標金額（' + v.months + ' 個月）', bm(r.target)],
        ['建議區間 3–6 個月', bm(v.monthly * 3) + ' – ' + bm(v.monthly * 6)],
        ['你的預備金專戶', bm(cur) + '（約 ' + (cur / v.monthly).toFixed(1) + ' 個月）'],
        ['還差', gap > 0 ? bm(gap) : '已達標 ✅', gap > 0 ? C.danger : C.good],
        ['每週存 ' + bm(v.weekly) + '，需要', wk]
      ], x, y, w);
      bankBar(x, y + 126, w, 16, r.target > 0 ? cur / r.target : 0, cur >= r.target ? C.good : '#f59e3d');
      push(); textSize(12); fill(C.textMuted); textAlign(LEFT, TOP); textStyle(NORMAL);
      text('進度：' + bm(cur) + ' / ' + bm(r.target) + '（' + Math.round(100 * Math.min(1, cur / Math.max(1, r.target))) + '%）', x, y + 150);
      text('提醒：收入越不穩定（打工、接案），目標月數越要往 6 個月靠近。', x, y + 172, w);
      pop();
    }
  },

  bank_card: {
    rows: [
      { type: 'step', key: 'balance', label: '信用卡欠款', min: 1000, max: 15000, step: 1000, big: 5000, fmt: bm },
      { type: 'toggle', key: 'mode', label: '還款方式', options: [['min', '只繳最低應繳'], ['fixed', '每月固定繳']] },
      { type: 'step', key: 'fixed', label: '每月固定繳', min: 500, max: 15000, step: 500, big: 2000, fmt: bm, enabled: (v) => v.mode === 'fixed' }
    ],
    init: () => ({ balance: player.debt.cardBalance > 0 ? Math.max(1000, Math.min(15000, Math.ceil(player.debt.cardBalance / 1000) * 1000)) : 8000, mode: 'min', fixed: 2000 }),
    calc: (v) => bankCardSim(v.balance, v.mode, v.fixed),
    draw(v, r, x, y, w) {
      const C = CONFIG.COLORS;
      bankRows([
        ['還清需要', r.done ? r.months + ' 個月' : '超過 10 年還不完 ⚠', r.done ? C.text : C.danger],
        ['多付的循環利息', bm(r.interest), C.danger],
        ['總共還出去', bm(r.paid)],
        ['這筆錢如果當月全額繳清', '利息 $0', C.good]
      ], x, y, w);
      bankChart(x, y + 100, w, 90, [{ pts: r.series, col: '#e5534b', label: '剩餘欠款' }]);
      push(); textSize(11); fill(C.textMuted); textAlign(LEFT, TOP); textStyle(NORMAL);
      text('年息 ' + bankPct(CONFIG.CARD_APR) + '%：每放著 $10,000 一年，利息約 $' + UI.fmt(Math.round(10000 * CONFIG.CARD_APR)) + '。', x, y + 198, w);
      pop();
    }
  },

  bank_inst: {
    rows: [
      { type: 'step', key: 'price', label: '商品現金價', min: 1000, max: 200000, step: 1000, big: 10000, fmt: bm },
      { type: 'step', key: 'months', label: '分期期數', min: 3, max: 36, step: 3, big: 6, fmt: (v) => v + ' 期' },
      { type: 'step', key: 'fee', label: '手續費（占現金價）', min: 0, max: 20, step: 1, big: 5, fmt: (v) => v + '%' }
    ],
    init: () => ({ price: 24000, months: 12, fee: 5 }),
    calc: (v) => bankQuote(v.price, v.months, v.fee / 100),
    draw(v, r, x, y, w) {
      const C = CONFIG.COLORS, real = r.apr * 100;
      bankRows([
        ['現金價', bm(v.price)],
        ['分期總價', bm(r.total)],
        ['多付的手續費', bm(r.fee), r.fee > 0 ? C.danger : C.good],
        ['每月付款', bm(r.monthly) + ' × ' + v.months + ' 期']
      ], x, y, w);
      const mx = Math.max(20, v.fee, real, 1);
      push(); textSize(13); textStyle(NORMAL); fill(C.textMuted); textAlign(LEFT, CENTER);
      text('標示費率（看起來像年利率）', x, y + 112);
      pop();
      bankBar(x, y + 124, w - 70, 14, v.fee / mx, '#9aa4b2');
      push(); textSize(13); textStyle(BOLD); fill(C.text); textAlign(RIGHT, CENTER); text(v.fee + '%', x + w, y + 131); pop();
      push(); textSize(13); textStyle(NORMAL); fill(C.textMuted); textAlign(LEFT, CENTER);
      text('實質年利率', x, y + 156);
      pop();
      bankBar(x, y + 168, w - 70, 14, real / mx, real > v.fee ? C.danger : C.good);
      push(); textSize(13); textStyle(BOLD); fill(real > v.fee ? C.danger : C.good); textAlign(RIGHT, CENTER); text(real.toFixed(1) + '%', x + w, y + 175); pop();
      push(); textSize(11); fill(C.textMuted); textAlign(LEFT, TOP); textStyle(NORMAL);
      text('本金每月都在減少，手續費卻照全額收，所以實質年利率比標示高。', x, y + 192, w);
      pop();
    }
  }
};

/* =====================================================================
 * Bank — 銀行動作（存提款、還款、帳單分期、提前清償）
 * ===================================================================== */
const Bank = {
  /* ---- 存提款 ---- */
  saveCheck(kind, amt) {
    const s = player.savings;
    if (!(amt > 0)) return { ok: false, reason: '先輸入金額' };
    if (kind === 'depSav' || kind === 'depEmg') {
      return player.money >= amt ? { ok: true, reason: '' } : { ok: false, reason: '現金不足（只有 ' + bm(player.money) + '）' };
    }
    if (kind === 'wdSav') return s.balance >= amt ? { ok: true, reason: '' } : { ok: false, reason: '活存只有 ' + bm(s.balance) };
    return s.emergencyFund >= amt ? { ok: true, reason: '' } : { ok: false, reason: '預備金專戶只有 ' + bm(s.emergencyFund) };
  },

  saveAct(kind, amt) {
    if (UI.hasModal()) return;
    const c = this.saveCheck(kind, amt);
    if (!c.ok) { UI.toast(c.reason, { type: 'warn' }); return; }
    if (kind === 'wdEmg') {
      const left = player.savings.emergencyFund - amt, tgt = Player.monthlyFixedTotal() * BANK_RULES.emergencyMonths;
      UI.confirm({
        title: '動用緊急預備金', icon: '🛟', danger: true, okLabel: '確定提領', cancelLabel: '先不要',
        body: '要從預備金專戶提領 ' + bm(amt) + ' 嗎？\n\n預備金是留給「突發、必要、無法避免」的支出（醫療、失去收入、必要維修）。想買的東西，不是動用預備金的理由。\n\n提領後專戶剩 ' + bm(left) + (tgt > 0 ? '（目標 ' + bm(tgt) + '）' : '') + '，這次提領會記錄在期末回饋。',
        onOk: () => this._doSave(kind, amt)
      });
      return;
    }
    this._doSave(kind, amt);
  },

  _doSave(kind, amt) {
    const c = this.saveCheck(kind, amt);
    if (!c.ok) { UI.toast(c.reason, { type: 'warn' }); return; }
    if (kind === 'depSav') Finance.deposit(amt, 'savings');
    else if (kind === 'depEmg') Finance.deposit(amt, 'emergency');
    else if (kind === 'wdSav') Finance.withdraw(amt, 'savings');
    else Finance.withdraw(amt, 'emergency');
    const txt = { depSav: '已存入活存', depEmg: '已存入緊急預備金專戶', wdSav: '已從活存提領', wdEmg: '已從預備金專戶提領' }[kind];
    UI.toast(txt + ' ' + bm(amt), { type: 'good' });
  },

  /* ---- 信用卡 ---- */
  cardCheck(amt) {
    const d = player.debt;
    if (d.cardBalance <= 0) return { ok: false, reason: '目前沒有卡債 👍' };
    if (!(amt > 0)) return { ok: false, reason: '先輸入金額' };
    const avail = player.money + player.savings.balance;
    if (avail < Math.min(amt, d.cardBalance)) return { ok: false, reason: '現金＋活存只有 ' + bm(avail) };
    return { ok: true, reason: '' };
  },

  cardRepay(amt) {
    if (UI.hasModal()) return;
    amt = Math.min(Math.round(amt), player.debt.cardBalance);
    const c = this.cardCheck(amt);
    if (!c.ok) { UI.toast(c.reason, { type: 'warn' }); return; }
    const r = Finance.cardRepay(amt);
    if (!r.ok) { UI.toast('還款失敗：現金＋活存不夠', { type: 'warn' }); return; }
    UI.toast('已還款 ' + bm(r.paid) + '，剩餘卡債 ' + bm(player.debt.cardBalance), { type: 'good' });
  },

  /* ---- 帳單分期 ---- */
  convertCheck(amt) {
    const d = player.debt;
    if (d.cardBalance <= 0) return { ok: false, reason: '目前沒有卡債可以分期' };
    if (amt < BANK_RULES.minConvert) return { ok: false, reason: '帳單分期最低 ' + bm(BANK_RULES.minConvert) };
    if (amt > d.cardBalance) return { ok: false, reason: '金額超過卡債 ' + bm(d.cardBalance) };
    return { ok: true, reason: '' };
  },

  convert(amt, plan) {
    if (UI.hasModal()) return;
    const c = this.convertCheck(amt);
    if (!c.ok) { UI.toast(c.reason, { type: 'warn' }); return; }
    const q = bankQuote(amt, plan.months, plan.feeRate);
    const instNow = player.debt.installments.reduce((a, i) => a + (i.monthlyPay || 0), 0);
    const burden = Player.monthlyFixedTotal() + instNow + q.monthly;
    const lines = [
      '把 ' + bm(amt) + ' 的卡債改成 ' + plan.months + ' 期分期：',
      '・每月付款 ' + bm(q.monthly) + '，總付 ' + bm(q.total) + '（手續費 ' + bm(q.fee) + '）',
      '・實質年利率約 ' + (q.apr * 100).toFixed(1) + '%（循環利息是 ' + bankPct(CONFIG.CARD_APR) + '%）',
      '・從下次月初開始扣款；這筆卡債不再計循環利息',
      '', '加上去之後，每月固定支出＋分期共 ' + bm(burden) + '，每月生活費 ' + bm(player.income.allowance) + '。'
    ];
    if (burden > player.income.allowance) lines.push('⚠ 負擔超過生活費，付不出來會欠繳，連續 2 個月就會破產。');
    UI.confirm({ title: '確認帳單分期', icon: '📆', body: lines.join('\n'), okLabel: '確認分期', onOk: () => this._doConvert(amt, plan) });
  },

  _doConvert(amt, plan) {
    const c = this.convertCheck(amt);
    if (!c.ok) { UI.toast(c.reason, { type: 'warn' }); return; }
    Finance.installment('信用卡帳單分期', amt, plan.months, plan.feeRate);
    Finance._adjustCardBalance(-amt);               // 這筆消費當初刷卡時已計入支出，這裡只移動負債
    bankProg().converted++;
    UI.toast('已辦理帳單分期 ' + bm(amt) + '（' + plan.months + ' 期）', { type: 'good', ms: 2800 });
  },

  /* ---- 提前清償 ---- */
  prepayCheck(ins) {
    const q = bankPrepayQuote(ins), avail = player.money + player.savings.balance;
    return avail >= q.charge ? { ok: true, reason: '' } : { ok: false, reason: '現金＋活存只有 ' + bm(avail) + '，不夠 ' + bm(q.charge) };
  },

  prepay(ins) {
    if (UI.hasModal()) return;
    const q = bankPrepayQuote(ins), c = this.prepayCheck(ins);
    if (!c.ok) { UI.toast(c.reason, { type: 'warn' }); return; }
    UI.confirm({
      title: '提前清償', icon: '✅', okLabel: '清償', cancelLabel: '先不要',
      body: ins.name + '：還剩 ' + ins.monthsLeft + ' 期\n\n・剩餘本金 ' + bm(q.remainPrincipal) + '\n・剩餘手續費 ' + bm(q.remainFee) + '，要付 ' + Math.round(BANK_RULES.prepayFeeShare * 100) + '%（' + bm(q.penalty) + '），免除 ' + bm(q.waived) + '\n・合計 ' + bm(q.charge) + '（現金優先，不夠用活存）\n\n不提前清償的話，要付 ' + bm(q.owed) + '。',
      onOk: () => this._doPrepay(ins.id)
    });
  },

  _doPrepay(id) {
    const ins = player.debt.installments.find((i) => i.id === id);
    if (!ins) return;
    const q = bankPrepayQuote(ins), c = this.prepayCheck(ins);
    if (!c.ok) { UI.toast(c.reason, { type: 'warn' }); return; }
    Finance._take(q.charge, ['money', 'savings']);
    bankUnrecord(q.waived, 'fee', 'other');
    player.debt.installments.splice(player.debt.installments.indexOf(ins), 1);
    UI.toast('已清償「' + ins.name + '」，付出 ' + bm(q.charge) + '，省下 ' + bm(q.owed - q.charge), { type: 'good', ms: 3000 });
  }
};

/* =====================================================================
 * 每週結算 hook：累計「已領到的利息」（利息本身由 Settlement.run 計算）
 * ===================================================================== */
(function hookBankSettlement() {
  const base = Settlement.run;
  Settlement.run = function () {
    const rep = base.apply(this, arguments);
    try {
      const L = WEEKLY_TEXT.lines;
      let sum = 0;
      for (const l of ((rep && rep.lines) || [])) if (l.label === L.savingsInterest || l.label === L.emergencyInterest) sum += l.amount;
      if (sum > 0) bankProg().interestTotal += sum;
    } catch (e) { console.warn('[bank] 利息累計失敗', e); }
    return rep;
  };
})();

// 防卡死判斷：只要付得起 AP／時間／體力，就還有挑戰可以做
Day.actionProviders.push(() => bankChallengeCost().ok);

/* =====================================================================
 * financeTown — 理財鎮街景
 * ===================================================================== */
const FINANCE_TOWN_BUILDINGS = [
  { id: 'bank',      name: '銀行',     icon: '🏦', x: 230, y: 330, w: 220, h: 170, wall: '#dbe6f4', roof: '#3d6fa8', desc: '存提款、信用卡、分期、理財教室' },
  { id: 'antifraud', name: '防詐中心', icon: '🛡️', x: 600, y: 330, w: 220, h: 170, wall: '#f6dcd6', roof: '#b5532f', desc: '案例教學與防詐挑戰（建置中）' }
];

const FinanceTownScene = {
  hud: true, clockActive: true,

  onEnter() {
    this.hover = null;
    this.ui = [UI.button({ x: 24, y: CONFIG.HUD_H + 18, w: 150, h: 44, label: '← 返回地圖', style: 'secondary', onClick: () => changeScene('island') })];
  },

  _at(x, y) {
    for (const b of FINANCE_TOWN_BUILDINGS) if (x >= b.x - b.w / 2 && x <= b.x + b.w / 2 && y >= b.y - b.h && y <= b.y + 40) return b;
    return null;
  },

  update() {
    this.hover = UI.hasModal() ? null : this._at(mouseX, mouseY);
    if (this.hover) UI.hover = true;
  },

  draw() {
    const W = CONFIG.CANVAS_W, H = CONFIG.CANVAS_H;
    background('#cfe0f3');
    push();
    noStroke();
    fill('#a5d6a0'); rect(0, 400, W, H - 400);
    fill('#c9b79c'); rect(0, 470, W, 70);
    fill('#f6e8c6'); for (let x = 20; x < W; x += 80) rect(x, 502, 44, 6, 3);
    fill(255, 255, 255, 170); ellipse(200, 125, 130, 36); ellipse(760, 112, 150, 40);
    textAlign(CENTER, CENTER); textStyle(BOLD); textSize(34); fill(CONFIG.COLORS.text);
    text('🏦 理財鎮', W / 2, 108);
    pop();
    for (const b of FINANCE_TOWN_BUILDINGS) {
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
        rect(b.x - 150, b.y - b.h - 62, 300, 32, 10);
        fill(255); text(b.desc, b.x, b.y - b.h - 46);
      }
      pop();
    }
    UI.drawAll(this.ui);
  },

  mousePressed(x, y) {
    if (UI.clickAll(this.ui, x, y)) return true;
    const b = this._at(x, y);
    if (!b) return false;
    if (SceneManager.scenes[b.id]) changeScene(b.id);
    else UI.toast(b.name + '還在建置中，敬請期待', { type: 'warn' });
    return true;
  }
};

/* =====================================================================
 * bank — 銀行
 * ===================================================================== */
const BankScene = {
  hud: true, clockActive: true,

  onEnter(params) {
    params = params || {};
    this.mode = 'tabs';
    this.tab = BANK_TABS.some((t) => t.id === params.tab) ? params.tab : 'save';
    this.topic = null;
    this._buildTabs();
    if (params.lesson) this.openLesson(params.lesson); else this._refreshActive();
    this._firstVisit();
  },

  _firstVisit() {
    const tips = player.progress.tips;
    if (tips.bankFirstVisit) return;
    tips.bankFirstVisit = true;
    const tgt = Player.monthlyFixedTotal() * BANK_RULES.emergencyMonths;
    UI.dialog({
      title: '歡迎來到銀行', icon: '🏦',
      body: '💰 活存：隨時可領，每週結算複利（年利率 ' + bankPct(CONFIG.SAVINGS_APR) + '%）。\n🛟 緊急預備金專戶：建議存 ' + BANK_RULES.emergencyMonths + ' 個月的固定支出' + (tgt > 0 ? '（約 ' + bm(tgt) + '）' : '') + '，只在突發、必要時動用。\n💳 信用卡與 📆 分期：還款、帳單分期、提前清償。\n📚 理財教室：學完主題、挑戰五題全對可得獎金 ' + bm(CONFIG.HARD.QUIZ_REWARD) + '（每個主題只能領一次）。'
    });
  },

  /* ---------------- 建立按鈕 ---------------- */
  _buildTabs() {
    this.ui = [UI.button({ x: 24, y: 64, w: 130, h: 34, label: '← 理財鎮', style: 'secondary', size: 14, onClick: () => changeScene('financeTown') })];
    this.tabBtns = BANK_TABS.map((t, i) => UI.button({ x: 24 + i * 166, y: 104, w: 158, h: 36, size: 15, label: t.label,
      style: 'secondary', onClick: () => this._setTab(t.id) }));
    this.ui.push(...this.tabBtns);
    this.dyn = [];
    this.poolN = {};
    for (const t of BANK_TOPICS) this.poolN[t.id] = bankPool(t.id).length;
    this.pads = {
      save: makeBankPad(40, 360, () => Math.max(player.money, player.savings.balance, player.savings.emergencyFund)),
      card: makeBankPad(40, 416, () => player.debt.cardBalance),
      inst: makeBankPad(40, 256, () => player.debt.cardBalance)
    };
    this.planIdx = 1;
    this.lists = { save: [], card: [], inst: [], class: [] };
    const mk = (list, o, tipFn) => {
      const b = UI.button(Object.assign({ size: 15 }, o));
      if (tipFn) { b._tip = tipFn; this.dyn.push(b); }
      list.push(b);
      return b;
    };

    // 存提款
    const sp = this.pads.save;
    this.lists.save.push(...sp.btns);
    [['depSav', '存入活存', 'primary'], ['wdSav', '提領活存', 'secondary'], ['depEmg', '存入預備金', 'primary'], ['wdEmg', '提領預備金', 'secondary']]
      .forEach((a, i) => mk(this.lists.save, { x: 40 + i * 140, y: 416, w: 132, h: 44, label: a[1], style: a[2], size: 14,
        enabled: () => Bank.saveCheck(a[0], sp.get()).ok, onClick: () => Bank.saveAct(a[0], sp.get()) },
        () => Bank.saveCheck(a[0], sp.get()).reason));

    // 信用卡
    const cp = this.pads.card;
    this.lists.card.push(...cp.btns);
    mk(this.lists.card, { x: 40, y: 470, w: 170, h: 44, label: '還款', enabled: () => Bank.cardCheck(cp.get()).ok,
      onClick: () => Bank.cardRepay(cp.get()) }, () => Bank.cardCheck(cp.get()).reason);
    mk(this.lists.card, { x: 224, y: 470, w: 170, h: 44, label: '還最低應繳', style: 'secondary',
      enabled: () => Bank.cardCheck(bankCardMinDue(player.debt.cardBalance)).ok,
      onClick: () => Bank.cardRepay(bankCardMinDue(player.debt.cardBalance)) }, () => Bank.cardCheck(bankCardMinDue(player.debt.cardBalance)).reason);
    mk(this.lists.card, { x: 408, y: 470, w: 170, h: 44, label: '全額還清', style: 'secondary',
      enabled: () => Bank.cardCheck(player.debt.cardBalance).ok, onClick: () => Bank.cardRepay(player.debt.cardBalance) },
      () => Bank.cardCheck(player.debt.cardBalance).reason);

    // 分期
    const ip = this.pads.inst;
    this.instStatic = [];
    this.instStatic.push(...ip.btns);
    BANK_RULES.installPlans.forEach((pl, i) => mk(this.instStatic, { x: 40 + i * 184, y: 312, w: 176, h: 40, size: 15,
      label: pl.months + ' 期', style: 'secondary', onClick: () => { this.planIdx = i; } }));
    this.planBtns = this.instStatic.slice(-BANK_RULES.installPlans.length);
    mk(this.instStatic, { x: 40, y: 520, w: 260, h: 44, label: '確認辦理帳單分期',
      enabled: () => Bank.convertCheck(ip.get()).ok, onClick: () => Bank.convert(ip.get(), BANK_RULES.installPlans[this.planIdx]) },
      () => Bank.convertCheck(ip.get()).reason);
    this.instSig = null;
    this._rebuildInst();

    // 理財教室
    BANK_TOPICS.forEach((t, i) => mk(this.lists.class, { x: 24 + (i % 2) * 462 + 16, y: 150 + Math.floor(i / 2) * 216 + 158, w: 200, h: 38,
      label: '📖 進入教學', onClick: () => this.openLesson(t.id) }));
  },

  _instSignature() { return player.debt.installments.map((i) => i.id + ':' + i.monthsLeft).join('|'); },

  _rebuildInst() {
    this.instSig = this._instSignature();
    this.instRows = [];
    const list = player.debt.installments.slice(0, 4);
    this.instBtns = list.map((ins, i) => {
      const b = UI.button({ x: 640, y: 214 + i * 82 + 42, w: 276, h: 28, size: 13, label: '提前清償 ' + bm(bankPrepayQuote(ins).charge),
        style: 'secondary', enabled: () => Bank.prepayCheck(ins).ok, onClick: () => Bank.prepay(ins) });
      b._tip = () => Bank.prepayCheck(ins).reason;
      this.instRows.push({ ins, y: 214 + i * 82 });
      return b;
    });
    this.lists.inst = this.instStatic.concat(this.instBtns);
    this._refreshActive();
  },

  _setTab(id) { this.tab = id; this._refreshActive(); },

  _refreshActive() {
    if (this.mode === 'lesson') this.active = this.lessonUI;
    else this.active = this.ui.concat(this.lists[this.tab]);
  },

  /* ---------------- 教學頁 ---------------- */
  openLesson(id) {
    const t = BANK_TOPICS.find((x) => x.id === id);
    if (!t) return;
    const tp = bankTopic(id);
    this.mode = 'lesson';
    this.topic = t;
    this.cdef = BANK_CALCS[id];
    this.v = this.cdef.init();
    this.res = this.cdef.calc(this.v);
    this.touches = 0;
    this.need = tp.needReview ? BANK_RULES.reviewTouches : 1;
    push(); textStyle(NORMAL); textSize(14);
    this.pointLines = t.points().map((p) => UI.wrap(p, 340));
    pop();
    this._buildLesson();
  },

  closeLesson() {
    this.mode = 'tabs';
    this.tab = 'class';
    this.topic = null;
    this._refreshActive();
  },

  _touch() {
    this.touches++;
    const tp = bankTopic(this.topic.id);
    if (this.touches === this.need) {
      tp.learned = true;
      UI.toast('✔ 學習完成，可以挑戰了！', { type: 'good' });
    }
  },

  _buildLesson() {
    const cd = this.cdef, list = [];
    this.lessonDyn = [];
    list.push(UI.button({ x: 24, y: 64, w: 130, h: 34, label: '← 理財教室', style: 'secondary', size: 14, onClick: () => this.closeLesson() }));
    this.rowBtns = [];
    cd.rows.forEach((row, i) => {
      const y = 148 + i * 40;
      if (row.type === 'toggle') {
        row.options.forEach((o, k) => {
          const b = UI.button({ x: 600 + k * 160, y, w: 152, h: 30, size: 13, label: o[1], style: 'secondary',
            onClick: () => { this.v[row.key] = o[0]; this.res = cd.calc(this.v); this._touch(); } });
          b._row = row; b._val = o[0];
          list.push(b); this.rowBtns.push(b);
        });
      } else {
        const bump = (d) => () => {
          if (row.enabled && !row.enabled(this.v)) return;
          this.v[row.key] = Math.max(row.min, Math.min(row.max, this.v[row.key] + d));
          this.res = cd.calc(this.v);
          this._touch();
        };
        const en = () => !row.enabled || row.enabled(this.v);
        [['«', 590, -row.big], ['‹', 628, -row.step], ['›', 810, row.step], ['»', 848, row.big]].forEach((s) =>
          list.push(UI.button({ x: s[1], y, w: 34, h: 30, size: 16, label: s[0], style: 'secondary', enabled: en, onClick: bump(s[2]) })));
      }
    });
    const cb = UI.button({ x: 24, y: 540, w: 300, h: 46, size: 16, label: '', enabled: () => this.challengeCheck().ok, onClick: () => this.askChallenge() });
    cb._tip = () => this.challengeCheck().reason;
    list.push(cb);
    this.lessonDyn.push(cb);
    this.challengeBtn = cb;
    this.lessonUI = list;
    this._refreshActive();
  },

  challengeCheck() {
    const t = this.topic;
    if (this.touches < this.need) return { ok: false, reason: '先動手玩玩試算器（' + this.touches + '/' + this.need + '）' };
    if (!bankPool(t.id).length) return { ok: false, reason: '這個主題還沒有題目' };
    return bankChallengeCost();
  },

  askChallenge() {
    if (UI.hasModal()) return;
    const t = this.topic, c = this.challengeCheck(), a = CONFIG.ACTIONS.quiz;
    if (!c.ok) { UI.toast(c.reason, { type: 'warn' }); return; }
    const set = bankSet(t), pool = bankPool(t.id), pick = Math.min(set.pick || 5, pool.length);
    const rewarded = !!player.progress.quizCleared[t.id];
    UI.confirm({
      title: set.title, icon: '📝', okLabel: '開始挑戰', cancelLabel: '再看一下',
      body: '共 ' + pick + ' 題，要全部答對才算過關。\n' + (rewarded ? '這個主題的獎金已經領過，這次當作練習（沒有獎金）。' : '過關可得獎金 ' + bm(set.reward) + '（每個主題只能領一次）。') +
        '\n答錯不會扣錢，但需要重新看教學再挑戰。\n\n本次挑戰花費：' + a.ap + ' AP・' + a.hours + ' 小時・體力 ' + a.energy + '（中途放棄也會花掉）。',
      onOk: () => this.startChallenge()
    });
  },

  startChallenge() {
    const t = this.topic, c = this.challengeCheck(), a = CONFIG.ACTIONS.quiz;
    if (!c.ok) { UI.toast(c.reason, { type: 'warn' }); return; }
    const set = bankSet(t), pool = bankPool(t.id), pick = Math.min(set.pick || 5, pool.length);
    const rewarded = !!player.progress.quizCleared[t.id];
    Player.spendAp(a.ap);
    Player.add('energy', a.energy);
    bankAdvance(a.hours);
    player.stats.quizAttempts++;
    bankTopic(t.id).attempts++;
    UI.quiz({
      title: set.title, questions: pool, pick, passCorrect: pick, reward: rewarded ? 0 : set.reward,
      onFinish: (r) => this._quizDone(t, pool, rewarded, set, r)
    });
  },

  _quizDone(t, pool, rewarded, set, r) {
    const tp = bankTopic(t.id), pr = player.progress;
    if (r.aborted) { UI.toast('已放棄挑戰（AP 與時間已經花掉了）', { type: 'warn', ms: 2800 }); return; }
    if (r.passed) {
      tp.passes++; tp.needReview = false;
      player.stats.quizPassed++;
      if (!rewarded && r.reward > 0 && !pr.quizCleared[t.id]) {
        pr.quizCleared[t.id] = true;
        Finance.earn(r.reward, 'quiz');
        UI.dialog({ title: '挑戰成功', icon: '🎉', body: '五題全對！獎金 ' + bm(r.reward) + ' 已入帳。\n這個主題的獎金只能領一次，之後還是可以練習。' });
      } else UI.toast('練習全對！這個主題的獎金已經領過了', { type: 'good', ms: 2800 });
      this.touches = 0; this.need = 1;
      return;
    }
    tp.needReview = true;
    const tags = [];
    for (const a of r.answers) {
      if (a.correct) continue;
      const q = pool.find((x) => x.id === a.id);
      if (q) for (const g of (q.tags || [])) if (tags.indexOf(g) < 0) tags.push(g);
    }
    UI.dialog({
      title: '還差一點', icon: '📖',
      body: '答對 ' + r.correct + ' / ' + r.total + ' 題。這次沒有獎金，但也不會扣錢。\n' + (tags.length ? '建議複習：' + tags.join('、') + '\n' : '') +
        '\n請重新看一次教學，並再動手操作試算器 ' + BANK_RULES.reviewTouches + ' 次，就能再挑戰。',
      buttons: [{ label: '重看教學', primary: true, onClick: () => this.openLesson(t.id) }]
    });
  },

  /* ---------------- update ---------------- */
  update() {
    if (this.mode === 'lesson') {
      for (const b of this.lessonDyn) b.tip = b._tip();
      const rewarded = !!player.progress.quizCleared[this.topic.id];
      this.challengeBtn.label = rewarded ? '📝 開始練習（獎金已領）' : '📝 開始挑戰（全對得 ' + bm(bankSet(this.topic).reward) + '）';
      for (const b of this.rowBtns) b.style = this.v[b._row.key] === b._val ? 'primary' : 'secondary';
      return;
    }
    this.tabBtns.forEach((b, i) => { b.style = BANK_TABS[i].id === this.tab ? 'primary' : 'secondary'; });
    for (const b of this.dyn) b.tip = b._tip();
    if (this.tab === 'inst') {
      if (this._instSignature() !== this.instSig) this._rebuildInst();
      this.planBtns.forEach((b, i) => { b.style = i === this.planIdx ? 'primary' : 'secondary'; });
    }
  },

  /* ---------------- draw ---------------- */
  draw() {
    const C = CONFIG.COLORS, W = CONFIG.CANVAS_W;
    background('#e9eff7');
    push();
    noStroke(); fill('#3d6fa8'); rect(0, CONFIG.HUD_H, W, 6);
    textAlign(LEFT, CENTER); textStyle(BOLD); textSize(24); fill(C.text);
    text(this.mode === 'lesson' ? this.topic.icon + ' ' + this.topic.name : '🏦 銀行', 170, 82);
    if (this.mode === 'tabs') {
      textStyle(NORMAL); textSize(13); fill(C.textMuted); textAlign(RIGHT, CENTER);
      text('活存年利率 ' + bankPct(CONFIG.SAVINGS_APR) + '%・信用卡循環年息 ' + bankPct(CONFIG.CARD_APR) + '%', W - 24, 122);
    }
    pop();

    if (this.mode === 'lesson') this._drawLesson();
    else if (this.tab === 'save') this._drawSave();
    else if (this.tab === 'card') this._drawCard();
    else if (this.tab === 'inst') this._drawInst();
    else this._drawClass();

    UI.drawAll(this.active);
  },

  _drawSave() {
    const C = CONFIG.COLORS, s = player.savings, B = bankProg();
    UI.card(24, 150, 580, 430, 14);
    bankTitle('我的帳戶', 44, 172);
    [['👛 現金', player.money, '#eaf3ff'], ['💰 活存', s.balance, '#e8f7ee'], ['🛟 預備金專戶', s.emergencyFund, '#fff3dc']].forEach((b, i) => {
      const bx = 40 + i * 186;
      push(); noStroke(); fill(b[2]); rect(bx, 190, 176, 64, 10);
      textAlign(LEFT, CENTER); textStyle(NORMAL); textSize(13); fill(C.textMuted); text(b[0], bx + 12, 208);
      textStyle(BOLD); textSize(20); fill(C.text); text(bm(b[1]), bx + 12, 233);
      pop();
    });
    const fixed = Player.monthlyFixedTotal(), tgt = fixed * BANK_RULES.emergencyMonths;
    push(); textAlign(LEFT, CENTER); textSize(14); textStyle(BOLD); fill(C.text);
    text('🛟 預備金目標：' + BANK_RULES.emergencyMonths + ' 個月固定支出', 44, 274);
    textStyle(NORMAL); textSize(13); fill(C.textMuted); textAlign(RIGHT, CENTER);
    text(tgt > 0 ? bm(tgt) : '尚未設定固定支出', 584, 274);
    pop();
    bankBar(44, 290, 540, 14, tgt > 0 ? s.emergencyFund / tgt : 0, s.emergencyFund >= tgt && tgt > 0 ? C.good : '#f59e3d');
    push(); textAlign(LEFT, CENTER); textSize(13); textStyle(NORMAL); fill(C.textMuted);
    text(tgt > 0 ? '已有 ' + bm(s.emergencyFund) + '（約 ' + (s.emergencyFund / Math.max(1, fixed)).toFixed(1) + ' 個月）・' + (s.emergencyFund >= tgt ? '已達標 ✅' : '還差 ' + bm(tgt - s.emergencyFund)) : '', 44, 318);
    textStyle(BOLD); textSize(14); fill(C.text); text('金額', 44, 346);
    pop();
    this.pads.save.draw();
    push(); textAlign(LEFT, TOP); textSize(13); textStyle(NORMAL); fill(C.textMuted);
    ['・活存：隨時可領，利息每週結算一次。', '・預備金專戶：提領前會再確認，請留給醫療、失去收入、必要維修。', '・放在現金上的錢沒有利息；暫時用不到的錢就存起來。'].forEach((l, i) => text(l, 44, 480 + i * 22));
    pop();

    // 右：利息
    UI.card(620, 150, 316, 430, 14);
    bankTitle('📈 每週複利利息', 640, 172);
    const si = Math.floor(s.balance * CONFIG.SAVINGS_APR / 52), ei = Math.floor(s.emergencyFund * CONFIG.SAVINGS_APR / 52);
    bankRows([
      ['年利率', bankPct(CONFIG.SAVINGS_APR) + '%'],
      ['每週利率', (CONFIG.SAVINGS_APR / 52 * 100).toFixed(4) + '%'],
      ['本週預估利息（活存）', '+' + bm(si), C.good],
      ['本週預估利息（預備金）', '+' + bm(ei), C.good],
      ['累計已領到的利息', bm(B.interestTotal)],
      ['距離週結算', (CONFIG.DAYS_PER_WEEK - player.day + 1) + ' 天（含今天）']
    ], 640, 204, 276, 26);
    const weeks = Math.max(0, CONFIG.SEMESTER_WEEKS - player.week + 1), pts = bankProject(weeks);
    push(); textAlign(LEFT, CENTER); textStyle(BOLD); textSize(14); fill(C.text);
    text('放著不動，學期結束預估', 640, 384);
    textStyle(NORMAL); textSize(13); fill(C.good); textAlign(RIGHT, CENTER);
    text('+' + bm(pts[pts.length - 1] - pts[0]), 916, 384);
    pop();
    bankChart(640, 400, 276, 100, [{ pts: pts.length > 1 ? pts : [0, 0], col: '#2e9e5b', label: '存款總額' }]);
    push(); textAlign(LEFT, TOP); textSize(12); fill(C.textMuted); textStyle(NORMAL);
    text('每週利息會無條件捨去到整數元；餘額太少時，一週的利息可能不到 $1。', 640, 512, 276);
    pop();
  },

  _drawCard() {
    const C = CONFIG.COLORS, d = player.debt, K = CONFIG;
    UI.card(24, 150, 580, 430, 14);
    bankTitle('💳 我的信用卡', 44, 170);
    bankBar(44, 186, 540, 14, d.cardLimit > 0 ? d.cardBalance / d.cardLimit : 0, d.cardBalance / Math.max(1, d.cardLimit) > 0.8 ? C.danger : '#f59e3d');
    const minDue = bankCardMinDue(d.cardBalance), ci = Math.ceil(d.cardBalance * K.CARD_APR / 52);
    bankRows([
      ['目前欠款', bm(d.cardBalance), d.cardBalance > 0 ? C.danger : C.good],
      ['信用額度', bm(d.cardLimit)],
      ['可用額度', bm(Math.max(0, d.cardLimit - d.cardBalance))],
      ['循環利率', '年息 ' + bankPct(K.CARD_APR) + '%（每週 ' + (K.CARD_APR / 52 * 100).toFixed(3) + '%）'],
      ['本週預估利息', d.cardBalance > 0 ? '+' + bm(ci) : '—', d.cardBalance > 0 ? C.danger : C.textMuted],
      ['月初最低應繳', d.cardBalance > 0 ? bm(minDue) + '（' + bankWeeksToPayday() + ' 週後自動扣）' : '—'],
      ['累計付出的利息', bm(player.stats.cardInterestPaid)]
    ], 44, 224, 540, 26);
    push(); textAlign(LEFT, CENTER); textStyle(BOLD); textSize(14); fill(C.text); text('還款金額（現金優先，不夠用活存）', 44, 398); pop();
    this.pads.card.draw();
    push(); textAlign(LEFT, TOP); textSize(13); textStyle(NORMAL); fill(C.textMuted);
    text('最好的習慣：只刷付得起的金額，盡量全額繳清。', 44, 534);
    text('目前現金 ' + bm(player.money) + '・活存 ' + bm(player.savings.balance), 44, 556);
    pop();

    UI.card(620, 150, 316, 430, 14);
    bankTitle('📉 只繳最低會怎樣？', 640, 172);
    if (d.cardBalance <= 0) {
      push(); textAlign(LEFT, TOP); textSize(14); fill(C.textMuted); textStyle(NORMAL);
      UI.wrap('目前沒有卡債，太棒了！保持「只刷付得起的金額、全額繳清」就不會被收循環利息。\n\n到「理財教室」可以用試算器看看循環利息有多可怕。', 276).forEach((l, i) => text(l, 640, 200 + i * 22));
      pop();
      return;
    }
    const sim = bankCardSim(d.cardBalance, 'min', 0);
    bankRows([
      ['如果每月只繳最低', ''],
      ['還清需要', sim.done ? sim.months + ' 個月' : '超過 10 年', sim.done ? C.text : C.danger],
      ['多付的利息', bm(sim.interest), C.danger],
      ['總共還出去', bm(sim.paid)]
    ], 640, 204, 276, 26);
    bankChart(640, 322, 276, 110, [{ pts: sim.series, col: '#e5534b', label: '剩餘欠款' }]);
    push(); textAlign(LEFT, TOP); textSize(13); fill(C.textMuted); textStyle(NORMAL);
    UI.wrap('利息越高、拖越久，花的錢越多。覺得還不完時，到「分期」把帳單改成固定月付，並優先清掉利率最高的債。', 276).forEach((l, i) => text(l, 640, 448 + i * 20));
    pop();
  },

  _drawInst() {
    const C = CONFIG.COLORS, d = player.debt, ip = this.pads.inst, amt = ip.get();
    UI.card(24, 150, 580, 430, 14);
    bankTitle('💳 → 📆 信用卡帳單分期', 44, 172);
    push(); textAlign(LEFT, TOP); textSize(13); fill(C.textMuted); textStyle(NORMAL);
    UI.wrap('把卡債改成分期：每月固定還款，不再滾 ' + bankPct(CONFIG.CARD_APR) + '% 的循環利息，但要付手續費。目前卡債 ' + bm(d.cardBalance) + '，最低 ' + bm(BANK_RULES.minConvert) + ' 起辦。', 540).forEach((l, i) => text(l, 44, 190 + i * 20));
    textStyle(BOLD); textSize(14); fill(C.text); textAlign(LEFT, CENTER); text('分期金額', 44, 242);
    pop();
    ip.draw();
    const pl = BANK_RULES.installPlans[this.planIdx], q = bankQuote(Math.max(amt, 0), pl.months, pl.feeRate);
    push(); noStroke(); fill('#f4f7fb'); rect(40, 364, 540, 140, 10); pop();
    if (amt > 0) {
      const instNow = d.installments.reduce((a, i) => a + (i.monthlyPay || 0), 0);
      bankRows([
        ['每月付款', bm(q.monthly) + ' × ' + pl.months + ' 期'],
        ['手續費', bm(q.fee), C.danger],
        ['總付', bm(q.total)],
        ['實質年利率', (q.apr * 100).toFixed(1) + '%（循環利息 ' + bankPct(CONFIG.CARD_APR) + '%）'],
        ['辦完後每月固定支出＋分期', bm(Player.monthlyFixedTotal() + instNow + q.monthly), Player.monthlyFixedTotal() + instNow + q.monthly > player.income.allowance ? C.danger : C.text]
      ], 56, 384, 508, 24);
    } else {
      push(); textAlign(LEFT, CENTER); textSize(14); fill(C.textMuted); textStyle(NORMAL); text('先輸入要分期的金額（最大＝全部卡債）', 56, 434); pop();
    }

    UI.card(620, 150, 316, 430, 14);
    bankTitle('📋 目前的分期', 640, 172);
    const list = d.installments;
    if (!list.length) {
      push(); textAlign(LEFT, TOP); textSize(14); fill(C.textMuted); textStyle(NORMAL);
      UI.wrap('目前沒有分期。分期的錢會在每個月月初自動扣款，付不出來會欠繳。', 276).forEach((l, i) => text(l, 640, 204 + i * 22));
      pop();
      return;
    }
    const total = list.reduce((a, i) => a + (i.monthlyPay || 0), 0);
    push(); textAlign(LEFT, CENTER); textSize(13); fill(C.textMuted); textStyle(NORMAL); text('每月分期合計 ' + bm(total) + '（月初扣）', 640, 194); pop();
    for (const r of this.instRows) {
      const ins = r.ins;
      push(); noStroke(); fill('#f4f7fb'); rect(634, r.y + 2, 288, 76, 10);
      textAlign(LEFT, CENTER); textStyle(BOLD); textSize(14); fill(C.text); text(ins.name, 646, r.y + 18);
      textStyle(NORMAL); textSize(13); fill(C.textMuted);
      text('剩 ' + ins.monthsLeft + ' 期 × ' + bm(ins.monthlyPay) + '＝' + bm(ins.monthlyPay * ins.monthsLeft), 646, r.y + 38);
      pop();
    }
    if (list.length > 4) { push(); textAlign(LEFT, CENTER); textSize(12); fill(C.textMuted); text('…另有 ' + (list.length - 4) + ' 筆（先清償上面的就會顯示）', 640, 548); pop(); }
  },

  _drawClass() {
    const C = CONFIG.COLORS;
    BANK_TOPICS.forEach((t, i) => {
      const x = 24 + (i % 2) * 462, y = 150 + Math.floor(i / 2) * 216;
      const tp = bankTopic(t.id), cleared = !!player.progress.quizCleared[t.id], set = bankSet(t);
      UI.card(x, y, 450, 206, 14);
      push();
      noStroke(); fill(cleared ? '#e3f6ea' : '#eef4fb'); rect(x + 16, y + 16, 56, 56, 12);
      textAlign(CENTER, CENTER); textSize(32); fill(C.text); text(t.icon, x + 44, y + 45);
      textAlign(LEFT, CENTER); textStyle(BOLD); textSize(18); fill(C.text); text(t.name, x + 86, y + 32);
      textStyle(NORMAL); textSize(13); fill(C.textMuted); text(t.desc, x + 86, y + 56);
      fill(tp.learned ? C.good : C.textMuted); text(tp.learned ? '✅ 已學習' : '⬜ 還沒學習（先進入教學）', x + 16, y + 94);
      fill(cleared ? C.good : '#b36b00'); text(cleared ? '🏆 獎金 ' + bm(set.reward) + ' 已領取' : '🎯 五題全對可得 ' + bm(set.reward) + '（只能領一次）', x + 16, y + 114);
      fill(C.textMuted); text('挑戰 ' + tp.attempts + ' 次・通過 ' + tp.passes + ' 次', x + 16, y + 134);
      if (tp.needReview) { fill(C.danger); text('⚠ 上次答錯，請重新看教學再挑戰', x + 250, y + 174); }
      else { fill(C.textMuted); textSize(12); text('題庫 ' + this.poolN[t.id] + ' 題・每次抽 ' + Math.min(set.pick || 5, this.poolN[t.id]) + ' 題', x + 232, y + 174); }
      pop();
    });
  },

  _drawLesson() {
    const C = CONFIG.COLORS, t = this.topic, cd = this.cdef, tp = bankTopic(t.id);
    // 左：重點
    UI.card(24, 112, 400, 414, 14);
    bankTitle('📖 重點整理', 44, 134);
    let yy = 158;
    this.pointLines.forEach((ls, i) => {
      push(); noStroke(); fill(C.primary); circle(52, yy + 10, 20);
      fill(255); textAlign(CENTER, CENTER); textStyle(BOLD); textSize(12); text(i + 1, 52, yy + 10);
      fill(C.text); textAlign(LEFT, TOP); textStyle(NORMAL); textSize(14);
      ls.forEach((l, k) => text(l, 70, yy + k * 20));
      pop();
      yy += ls.length * 20 + 14;
    });
    // 右：試算器
    UI.card(436, 112, 500, 414, 14);
    bankTitle('🧮 試算器（動手玩玩看）', 456, 134);
    cd.rows.forEach((row, i) => {
      const y = 148 + i * 40;
      push(); textAlign(LEFT, CENTER); textStyle(NORMAL); textSize(14);
      const on = !row.enabled || row.enabled(this.v);
      fill(on ? C.text : '#9aa4b2'); text(row.label, 456, y + 15);
      if (row.type === 'step') {
        noStroke(); fill(on ? '#f4f7fb' : '#eef0f4'); rect(666, y, 140, 30, 8);
        fill(on ? C.text : '#9aa4b2'); textAlign(CENTER, CENTER); textStyle(BOLD); textSize(row.fmt(this.v[row.key]).length > 11 ? 12 : 14);
        text(row.fmt(this.v[row.key]), 736, y + 16);
      }
      pop();
    });
    this.cdef.draw(this.v, this.res, 456, 148 + cd.rows.length * 40 + 14, 460);

    // 底部：挑戰列
    const rewarded = !!player.progress.quizCleared[t.id], set = bankSet(t), n = this.poolN[t.id];
    UI.drawAll([]);
    push(); textAlign(LEFT, CENTER); textSize(12); textStyle(NORMAL);
    fill(rewarded ? C.good : '#b36b00'); text(rewarded ? '🏆 這個主題的獎金已領取（仍可練習，不再發獎金）' : '🎯 ' + Math.min(set.pick || 5, n) + ' 題全對可得獎金 ' + bm(set.reward) + '，每個主題只能領一次；答錯不扣錢', 340, 548);
    fill(this.touches >= this.need ? C.good : C.textMuted);
    text('🧮 試算器操作 ' + Math.min(this.touches, this.need) + '/' + this.need + (tp.needReview ? '　⚠ 上次答錯，請重新操作 ' + BANK_RULES.reviewTouches + ' 次再挑戰' : ''), 340, 566);
    fill(C.textMuted); text('挑戰花費 ' + CONFIG.ACTIONS.quiz.ap + ' AP・' + CONFIG.ACTIONS.quiz.hours + ' 小時・體力 ' + CONFIG.ACTIONS.quiz.energy, 340, 583);
    pop();
  },

  mousePressed(x, y) { return UI.clickAll(this.active, x, y); }
};

// 併入場景表：用真正的理財鎮與銀行取代 map.js 裡「建置中」的 financeTown
Object.assign(MapScenes, { financeTown: FinanceTownScene, bank: BankScene });

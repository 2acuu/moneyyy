'use strict';
/* =====================================================================
 * scenes/settlement.js — 學期結算：雷達圖、個人化建議、學期總結
 *
 * 提供：
 *   Scoring.calc()                 依 SPEC 第 3 節公式算四項分數、總分、評等（回傳 { saving, impulse, risk, emergency, total, grade, detail }）
 *   SemesterAdvice.build(sc)       四項指標各自的個人化建議（每項 4 個等級，風險承擔另依保守／過度集中分支）
 *   Semester.startNext(reason)     開始新學期（保留資產與負債，重算數值與統計）
 *   SemesterReportScene            場景 id：ending
 *        - 學期結束時由 Settlement.goEnding(reason) 自動進入（reason：graduated／delayed／bankrupt）
 *        - 結算屋（settlement）新增「學期總覽」按鈕，隨時以 { preview: true } 查看目前進度
 *
 * 三個分頁：📊 雷達圖與評等　💬 個人化建議　📋 學期總結（期末金錢、學業、心情、主要事件回顧）
 * 底部選項：開始新學期（學期結束後才能按；破產後不可用）、重新開始（雙重確認）
 *
 * 載入位置：home.js 之後（用到 SettlementScene、HOME_TOWN_BUILDINGS、showPaydayDialog、fillDefaults），main.js 之前。
 * 不修改既有檔案：結算屋的按鈕與住宅鎮的說明文字用「包一層」的方式加上去。
 * ===================================================================== */

// SPEC 3：雷達圖公式的常數（CONFIG.RADAR 已存在的欄位不覆蓋） 
fillDefaults(CONFIG, {
  RADAR: {
    SAVING_TARGET: 0.40,            // 儲蓄率 40% 以上滿分
    IMPULSE_FREE: 0.08,             // 允許 8% 收入花在享樂
    IMPULSE_RANGE: 0.20,
    RISK_LOW: 0.20, RISK_HIGH: 0.40,// 風險資產占比的理想區間
    CONCENTRATION_LIMIT: 0.50,      // 單一個股占風險資產超過 50% 要扣分（ETF 不計）
    CONCENTRATION_PENALTY: 15,
    EMERGENCY_TARGET_MONTHS: 3
  }
});

// 開始新學期的規則（改這裡就能調整，不用動邏輯）
const NEW_SEMESTER_RULES = {
  resetQuizRewards: true            // true：挑戰題獎金每學期各領一次；false：整個遊戲只領一次
};

/* =====================================================================
 * 資料區
 * ===================================================================== */
const SCORING_LEVELS = [
  { min: 85, label: '優秀',   col: '#2e9e5b', bg: '#e3f6ea' },
  { min: 65, label: '良好',   col: '#2f80ed', bg: '#eaf3ff' },
  { min: 40, label: '待加強', col: '#d9822b', bg: '#fff1d6' },
  { min: 0,  label: '需注意', col: '#e5534b', bg: '#fde7e5' }
];

const RADAR_AXES = [
  { key: 'saving',    name: '儲蓄率',     sub: '',         icon: '💰' },
  { key: 'impulse',   name: '衝動消費',   sub: '（控制）', icon: '🛍️' },
  { key: 'risk',      name: '風險承擔',   sub: '（適配）', icon: '📈' },
  { key: 'emergency', name: '緊急預備金', sub: '',         icon: '🛟' }
];

const GRADE_INFO = {
  S: { name: '理財高手', col: '#e0a526', blurb: '四項都很均衡，觀念與習慣都很成熟。' },
  A: { name: '穩健達人', col: '#2e9e5b', blurb: '整體表現穩健，補強最弱的一項就更完美。' },
  B: { name: '還不錯',   col: '#2f80ed', blurb: '基本功有了，還有幾個地方可以進步。' },
  C: { name: '需要努力', col: '#d9822b', blurb: '有幾項明顯偏弱，從最低分的那一項開始改。' },
  D: { name: '警鈴大響', col: '#e5534b', blurb: '錢的流向有些失控，先從記帳與預備金開始。' }
};

const OUTCOMES = {
  graduated: { icon: '🎓', title: '學期結束・順利畢業', col: '#2e9e5b' },
  delayed:   { icon: '📚', title: '學期結束・延畢',     col: '#d9822b' },
  bankrupt:  { icon: '💥', title: '破產了',             col: '#e5534b' },
  preview:   { icon: '⏳', title: '學期進行中',         col: '#2f80ed' }
};

const REPORT_TABS = [
  { id: 'radar',   label: '📊 雷達圖與評等' },
  { id: 'advice',  label: '💬 個人化建議' },
  { id: 'summary', label: '📋 學期總結' }
];

// 支出類別的顯示名稱（spendByCategory 的 key）
const SR_CAT = {
  rent: '房租', commute: '通勤', otherFixed: '其他固定花費', arrears: '補繳欠款', pet: '寵物飼料',
  interest: '信用卡利息', fee: '手續費與罰金', tax: '稅', retake: '重修費', tuition: '延畢費用',
  repair: '維修', medical: '醫療', utilities: '水電帳單', study: '學習', entertainment: '娛樂',
  shopping: '購物', dining: '餐飲', social: '社交', transport: '交通', tech: '3C', clothing: '服飾',
  furniture: '家具', petSupply: '寵物用品', food: '食物', fraud: '詐騙損失', loss: '遺失',
  housing: '搬家', remedial: '暑修', other: '其他', impulse: '衝動消費', accident: '意外', bill: '帳單'
};

/* =====================================================================
 * 小工具
 * ===================================================================== */
function scoringLevel(score) {
  for (let i = 0; i < SCORING_LEVELS.length; i++) if (score >= SCORING_LEVELS[i].min) return i;
  return SCORING_LEVELS.length - 1;
}
const srMoney = (n) => (n < 0 ? '−$' : '$') + UI.fmt(Math.abs(n));
const srPct = (v) => (Math.round(v * 1000) / 10) + '%';

function srBar(x, y, w, h, k, col) {
  push();
  noStroke();
  fill('#e6ebf3'); rect(x, y, w, h, h / 2);
  k = Math.max(0, Math.min(1, k));
  if (k > 0) { fill(col); rect(x, y, Math.max(h, w * k), h, h / 2); }
  pop();
}

/** 小標籤；align = 'right' 時 x 是右邊界。回傳寬度 */
function srPill(x, y, label, lv, align) {
  push();
  textSize(12); textStyle(BOLD);
  const w = textWidth(label) + 18, px = align === 'right' ? x - w : x;
  noStroke(); fill(lv.bg); rect(px, y, w, 22, 11);
  fill(lv.col); textAlign(CENTER, CENTER); text(label, px + w / 2, y + 12);
  pop();
  return w;
}

/* =====================================================================
 * Scoring — 雷達圖分數（SPEC 3.2–3.6）
 * 分數一律越高越好；總分用未四捨五入的四項平均再四捨五入。
 * ===================================================================== */
const Scoring = {
  /** 股價：優先用股市引擎（Market）的現價，沒有就退回成本價 */
  stockPrice(id) {
    try {
      if (typeof Market !== 'undefined') {
        if (typeof Market.price === 'function') { const v = Market.price(id); if (v > 0) return v; }
        if (Market.prices && Market.prices[id] > 0) return Market.prices[id];
      }
    } catch (e) { /* 股市介面不同時退回成本價 */ }
    const h = player.holdings[id];
    return h ? (h.avgCost || 0) : 0;
  },

  /** 單一個股（ETF 不計）占風險資產的比例 */
  stockConcentration() {
    let total = 0, maxStock = 0;
    for (const id of Object.keys(player.holdings || {})) {
      const h = player.holdings[id];
      const val = (h.shares || 0) * this.stockPrice(id);
      total += val;
      const def = (typeof STOCKS !== 'undefined') ? STOCKS.find((s) => s.id === id) : null;
      if (!def || def.type !== 'etf') maxStock = Math.max(maxStock, val);
    }
    return total > 0 ? maxStock / total : 0;
  },

  calc() {
    const R = CONFIG.RADAR, s = player.stats;
    const income = s.totalIncome, spend = s.totalSpend;

    // 3.2 儲蓄率
    const savingRate = (income - spend) / Math.max(1, income);
    const saving = Player.clamp(savingRate / R.SAVING_TARGET * 100, 0, 100);

    // 3.3 衝動消費（越高越好＝控制得好）
    const impulseRatio = s.impulseSpend / Math.max(1, income);
    const over = Math.max(0, impulseRatio - R.IMPULSE_FREE);
    const impulse = 100 * (1 - Math.min(1, over / R.IMPULSE_RANGE));

    // 3.4 風險承擔（適配度）：週快照平均；還沒有快照就用目前數字
    const snaps = s.weeklySnapshots || [];
    const mean = (f) => snaps.reduce((a, x) => a + f(x), 0) / snaps.length;
    const avgRisk = snaps.length ? mean((x) => x.riskRatio) : Player.riskRatio();
    let risk;
    if (avgRisk < R.RISK_LOW) risk = 40 + 60 * (avgRisk / R.RISK_LOW);
    else if (avgRisk <= R.RISK_HIGH) risk = 100;
    else risk = 100 * (1 - (avgRisk - R.RISK_HIGH) / (1 - R.RISK_HIGH));
    const maxShare = this.stockConcentration();
    const concentrated = maxShare > R.CONCENTRATION_LIMIT;
    if (concentrated) risk -= R.CONCENTRATION_PENALTY;
    risk = Player.clamp(risk, 0, 100);

    // 3.5 緊急預備金
    const avgLiquid = snaps.length ? mean((x) => x.liquidMonths) : Player.liquidMonths();
    const emergency = Player.clamp(avgLiquid / R.EMERGENCY_TARGET_MONTHS * 100, 0, 100);

    // 3.6 總分與評等
    const total = Math.round((saving + impulse + risk + emergency) / 4);
    const grade = total >= 85 ? 'S' : total >= 70 ? 'A' : total >= 55 ? 'B' : total >= 40 ? 'C' : 'D';
    const ev = s.events || {};
    return {
      saving: Math.round(saving), impulse: Math.round(impulse), risk: Math.round(risk), emergency: Math.round(emergency),
      total, grade,
      detail: {
        income, spend, savingRate, impulseSpend: s.impulseSpend, impulseRatio,
        gambleSpend: s.gambleSpend || 0, gambleWin: s.gambleWin || 0,
        resisted: (s.shop && s.shop.impulseResisted) || 0,
        avgRisk, maxShare, concentrated, avgLiquid, snaps: snaps.length,
        monthlyFixed: Player.monthlyFixedTotal(),
        fellIntoDebt: ev.fellIntoDebt || 0, emgWithdraw: s.emergencyWithdrawals || 0
      }
    };
  }
};

/* =====================================================================
 * SemesterAdvice — 個人化建議（每項 4 個等級：優秀／良好／待加強／需注意）
 * 每則 { body：現況與數字, tip：下一步 }；文字內會代入玩家的實際數字。
 * ===================================================================== */
const SemesterAdvice = {
  saving(sc) {
    const d = sc.detail, R = CONFIG.RADAR, lv = scoringLevel(sc.saving);
    const rate = srPct(d.savingRate), inc = srMoney(d.income), sp = srMoney(d.spend);
    if (lv === 0) return {
      body: `總收入 ${inc}、消費性支出 ${sp}，儲蓄率 ${rate}，達到 ${srPct(R.SAVING_TARGET)} 的目標。你很清楚「先留錢、再花錢」，這是累積財富的底子。`,
      tip: '多出來的錢先補滿預備金，再拿一小部分做長期投資。' };
    if (lv === 1) {
      const gap = Math.max(0, Math.round(R.SAVING_TARGET * d.income - (d.income - d.spend)));
      return {
        body: `儲蓄率 ${rate}，離 ${srPct(R.SAVING_TARGET)} 的目標只差一點。整學期再少花約 ${srMoney(gap)}，就能拿到滿分。`,
        tip: '檢查「想要」類的花費，通常有一兩筆可以延後或換成便宜的替代品。' };
    }
    if (lv === 2) return {
      body: `儲蓄率 ${rate}（收入 ${inc}、支出 ${sp}），每 100 元收入只留得住約 ${Math.max(0, Math.round(d.savingRate * 100))} 元，大部分的錢都花掉了。`,
      tip: '把儲蓄當固定支出：領到生活費當天先轉一部分進活存，剩下的才是預算。' };
    return {
      body: d.savingRate < 0
        ? `支出（${sp}）比收入（${inc}）還多，儲蓄率 ${rate}。多出來的部分只能靠刷卡、借款、欠繳或動用存款在撐。`
        : `儲蓄率只有 ${rate}，收入（${inc}）幾乎都花光了，遇到狀況完全沒有緩衝。`,
      tip: '先記帳找出最大的「想要」項目；固定支出太高就考慮換通勤方式或降低房租。' };
  },

  impulse(sc) {
    const d = sc.detail, R = CONFIG.RADAR, lv = scoringLevel(sc.impulse);
    const amt = srMoney(d.impulseSpend), ratio = srPct(d.impulseRatio), free = srPct(R.IMPULSE_FREE);
    const gamble = d.gambleSpend > 0 ? `其中刮刮樂／樂透投入 ${srMoney(d.gambleSpend)}、只拿回 ${srMoney(d.gambleWin)}。` : '';
    if (lv === 0) return {
      body: `享樂性消費共 ${amt}，占收入 ${ratio}，控制在 ${free} 的彈性額度內。` +
        (d.resisted > 0 ? `遇到衝動情境時你忍住了 ${d.resisted} 次，` : '') + '分得清「需要」和「想要」。',
      tip: '偶爾犒賞自己沒關係，記得先存、再花。' };
    if (lv === 1) return {
      body: `享樂性消費 ${amt}，占收入 ${ratio}，略高於 ${free} 的彈性額度。${gamble}`,
      tip: '想買「想要」的東西先放進清單等 24 小時，隔天還想要再買。' };
    if (lv === 2) return {
      body: `享樂性消費 ${amt}，占收入 ${ratio}，超過彈性額度不少，已經開始壓縮儲蓄。${gamble}`,
      tip: '每月替「想要」設預算上限，用完就停；二手、合購、自己煮也能很開心。' };
    return {
      body: `享樂性消費高達 ${amt}，占收入 ${ratio}，遠超過 ${free} 的彈性額度。${gamble}`,
      tip: '關掉購物推播；遇到「限時、限量、買二送一」先深呼吸，那是設計來讓你衝動的。' };
  },

  risk(sc) {
    const d = sc.detail, R = CONFIG.RADAR, lv = scoringLevel(sc.risk);
    const avg = srPct(d.avgRisk);
    const kind = d.avgRisk < 0.02 ? 'none' : d.avgRisk < R.RISK_LOW ? 'low' : d.avgRisk <= R.RISK_HIGH ? 'ideal' : 'high';
    const conc = d.concentrated ? `單一個股占了風險資產的 ${srPct(d.maxShare)}，過度集中，扣了 ${R.CONCENTRATION_PENALTY} 分。` : '';
    const range = `${Math.round(R.RISK_LOW * 100)}%–${Math.round(R.RISK_HIGH * 100)}%`;
    if (kind === 'none') return {
      body: `整學期幾乎沒有碰投資（平均風險資產占比 ${avg}）。錢放活存很安全，但年利率只有 ${srPct(CONFIG.SAVINGS_APR)}，長期可能跑不贏物價。`,
      tip: `預備金存夠後，用閒錢從指數型 ETF 小額開始，目標占資產 ${range}。` };
    if (kind === 'low') return {
      body: `平均風險資產占比 ${avg}，有開始投資，但低於 ${range} 的理想區間，偏保守。${conc}`,
      tip: '預備金夠的話，可以慢慢拉高比例；以分散的 ETF 為核心最穩。' };
    if (kind === 'ideal') return {
      body: `平均風險資產占比 ${avg}，落在 ${range} 的理想區間：讓錢有機會成長，也留足現金應付生活。${conc}`,
      tip: d.concentrated ? '把單一個股降到風險資產的一半以下，用 ETF 當核心。' : '維持分散：ETF 為主，個股只當小比例的嘗試。' };
    return {
      body: `平均風險資產占比 ${avg}，高於 ${range}，太多錢放在會波動的資產上。${conc}`,
      tip: lv >= 2 ? '股價下跌時可能被迫賣出或付不出生活費。先補預備金，再把比例降回 40% 內。'
                   : '再降一點比例，並確認預備金夠，才能承受股價下跌。' };
  },

  emergency(sc) {
    const d = sc.detail, R = CONFIG.RADAR, lv = scoringLevel(sc.emergency);
    const m = d.avgLiquid.toFixed(1), tgt = R.EMERGENCY_TARGET_MONTHS, tgtAmt = srMoney(d.monthlyFixed * tgt);
    if (lv === 0) return {
      body: `平均備有 ${m} 個月的緊急資金（預備金＋一半活存），達到 ${tgt} 個月的目標，遇到意外有底氣，不必借錢。` +
        (d.emgWithdraw > 0 ? `學期中動用過預備金 ${srMoney(d.emgWithdraw)}。` : ''),
      tip: '已達標，多出來的錢可以拿去增加儲蓄或做長期投資。' };
    if (lv === 1) return {
      body: `平均備有 ${m} 個月，接近 ${tgt} 個月的目標，大部分小意外都扛得住。`,
      tip: `再補一點，把預備金專戶拉到 ${tgtAmt} 左右。` };
    if (lv === 2) return {
      body: `平均只有 ${m} 個月，遇到生病、修車、失去收入這類較大的意外，可能得借錢。` +
        (d.fellIntoDebt > 0 ? `這學期有 ${d.fellIntoDebt} 件事件要靠刷卡、分期或欠繳解決。` : ''),
      tip: `每週固定存一筆進預備金專戶，目標 ${tgtAmt}（${tgt} 個月固定支出）。` };
    return {
      body: `平均只有 ${m} 個月，幾乎沒有緩衝，一個小意外就可能變成債務。` +
        (d.fellIntoDebt > 0 ? `這學期有 ${d.fellIntoDebt} 件事件被迫借錢或欠繳。` : ''),
      tip: '先從每週存 $200–$500 開始，放進預備金專戶，別和日常現金混在一起。' };
  },

  build(sc) {
    return RADAR_AXES.map((a) => {
      const v = sc[a.key], t = this[a.key](sc), lvIdx = scoringLevel(v);
      return { key: a.key, name: a.name, icon: a.icon, score: v, lv: SCORING_LEVELS[lvIdx], body: t.body, tip: t.tip };
    });
  }
};

/* =====================================================================
 * 主要事件回顧（整理 player.stats 內各系統記錄的資料；沒有資料的項目不顯示）
 * ===================================================================== */
function buildReview(reason) {
  const s = player.stats, pr = player.progress, d = player.debt, C = CONFIG.COLORS, items = [];
  const add = (icon, text, tone) => items.push({ icon, text, col: tone === 'good' ? '#1f6b3d' : tone === 'bad' ? '#a12a22' : C.text });

  if (reason === 'bankrupt') {
    add('💥', `連續 ${d.missedMonths} 個月付不出固定支出，目前還欠 ${srMoney(d.arrears)}，學期提前結束。`, 'bad');
    add('💡', '怎麼避免：固定支出不要超過生活費，先存預備金，刷卡與分期只留給必要支出。');
  }

  const cats = Object.keys(s.spendByCategory).map((k) => [k, s.spendByCategory[k]])
    .filter((x) => x[1] > 0).sort((a, b) => b[1] - a[1]).slice(0, 3);
  if (cats.length) {
    add('💸', '最大的三項支出：' + cats.map((c) => `${SR_CAT[c[0]] || c[0]} ${srMoney(c[1])}（${srPct(c[1] / Math.max(1, s.totalSpend))}）`).join('、') + '。');
  }

  const ev = s.events;
  if (ev && ev.total > 0) {
    const labels = (typeof EVENT_RULES !== 'undefined' && EVENT_RULES.typeLabel) ? EVENT_RULES.typeLabel : {};
    const types = Object.keys(ev.byType).map((k) => (labels[k] || k) + ' ' + ev.byType[k]).join('、');
    add('📌', `這學期遇到 ${ev.total} 件突發事件（${types}），事件支出 ${srMoney(ev.costTotal)}` +
      (ev.windfallTotal > 0 ? `、意外之財 +${srMoney(ev.windfallTotal)}` : '') + '。');
    add('🛟', `預備金扛下 ${ev.coveredByEmergency} 件、現金付清 ${ev.coveredByCash} 件；被迫刷卡／借款／欠繳 ${ev.fellIntoDebt} 件。`,
      ev.fellIntoDebt > ev.coveredByEmergency ? 'bad' : (ev.coveredByEmergency > 0 ? 'good' : undefined));
    const top = Object.keys(ev.byId).map((k) => [k, ev.byId[k]]).sort((a, b) => b[1] - a[1]).slice(0, 3)
      .map((x) => { const def = (typeof EVENTS !== 'undefined') ? EVENTS.find((e) => e.id === x[0]) : null; return (def ? def.name : x[0]) + (x[1] > 1 ? ' ×' + x[1] : ''); });
    if (top.length) add('🔖', '印象最深的事件：' + top.join('、') + '。');
  }

  const f = s.fraud;
  if (f && f.events > 0) {
    add('🛡️', `詐騙事件 ${f.events} 次：識破 ${f.avoided}、驚險 ${f.risky}、被騙 ${f.fallen}` +
      (f.fallen > 0 ? `（損失 ${srMoney(f.loss)}${f.recovered > 0 ? '，追回 ' + srMoney(f.recovered) : ''}）` : '') + '。',
      f.fallen === 0 ? 'good' : 'bad');
  }

  const sh = s.shop;
  if (sh && sh.purchases > 0) {
    add('🛍️', `百貨鎮購物 ${sh.purchases} 次；衝動消費情境 ${sh.scenarios} 次，忍住 ${sh.impulseResisted} 次、買下 ${sh.impulseBuys} 次。`);
  }
  if (s.gambleSpend > 0) {
    add('🎟️', `刮刮樂／樂透投入 ${srMoney(s.gambleSpend)}，中獎 ${srMoney(s.gambleWin)}（淨 ${srMoney(s.gambleWin - s.gambleSpend)}）。`,
      s.gambleWin < s.gambleSpend ? 'bad' : 'good');
  }

  if (s.quizAttempts > 0) {
    const cleared = Object.keys(pr.quizCleared || {}).length;
    add('📝', `理財／防詐挑戰：嘗試 ${s.quizAttempts} 次、通過 ${s.quizPassed} 次，領到 ${cleared} 組獎金。`, cleared > 0 ? 'good' : undefined);
  }

  const fees = s.cardInterestPaid + s.feesPaid + s.taxPaid;
  if (fees > 0) add('🧾', `利息與費用：信用卡利息 ${srMoney(s.cardInterestPaid)}、手續費與罰金 ${srMoney(s.feesPaid)}、稅 ${srMoney(s.taxPaid)}。`, 'bad');
  if (pr.bank && pr.bank.interestTotal > 0) add('🏦', `活存與預備金利息累計 +${srMoney(pr.bank.interestTotal)}。`, 'good');
  if (s.emergencyWithdrawals > 0) add('🛟', `動用預備金累計 ${srMoney(s.emergencyWithdrawals)}。`);

  if (pr.failedCourses > 0) add('📚', `被當 ${pr.failedCourses} 科` + (pr.delayedGraduation ? `，延畢費用 ${srMoney(s.delayCost)}（不足的部分轉為學貸）。` : '。'), 'bad');
  if (player.pets.length) add('🐾', `養了 ${player.pets.length} 隻寵物：${player.pets.map((p) => p.name).join('、')}。`);

  const hist = player.history || [];
  if (hist.length) add('🗂️', '前幾個學期：' + hist.map((h) => `第 ${h.semester} 學期 ${h.total} 分（${h.grade}）`).join('、') + '。');

  if (!items.length) add('🌱', '這學期還沒有發生特別的事件。');
  return items;
}

/* =====================================================================
 * Semester — 開始新學期
 * 保留：現金、活存、預備金、持股、物品、寵物、小屋、外觀、負債、每月生活費與固定支出設定
 * 重算：週數、體力／學業／心情、成績、雷達圖統計、挑戰進度；上一學期成績存進 player.history
 * ===================================================================== */
const Semester = {
  reason() {
    if (player.progress.bankrupt) return 'bankrupt';
    if (player.week > CONFIG.SEMESTER_WEEKS) return player.progress.delayedGraduation ? 'delayed' : 'graduated';
    return null;
  },

  startNext(reason) {
    const old = player, sc = Scoring.calc(), n = old.semester || 1;
    const copy = (o) => JSON.parse(JSON.stringify(o));
    const np = createDefaultPlayer();
    np.name = old.name;
    np.semester = n + 1;
    np.history = (old.history || []).concat([{
      semester: n, total: sc.total, grade: sc.grade, saving: sc.saving, impulse: sc.impulse, risk: sc.risk,
      emergency: sc.emergency, netWorth: Player.netWorth(), reason: reason || 'graduated'
    }]);
    np.money = old.money;
    np.income = copy(old.income);
    np.monthlyFixed = copy(old.monthlyFixed);
    np.pets = copy(old.pets);
    np.savings = copy(old.savings);
    np.debt = copy(old.debt);
    np.debt.missedMonths = 0;                       // 新學期重新計算連續欠繳月數
    np.holdings = copy(old.holdings);
    np.inventory = copy(old.inventory);
    np.house = copy(old.house);
    np.appearance = copy(old.appearance);
    np.progress.setupDone = true;
    np.progress.tips = Object.assign({}, old.progress.tips);
    if (!NEW_SEMESTER_RULES.resetQuizRewards) np.progress.quizCleared = copy(old.progress.quizCleared);

    player = np;
    world.events = createDefaultWorld().events;     // 事件冷卻是以週數記錄的，新學期要重置
    const start = Settlement.startGame();           // 本週起點、第一次月初帳務、第 1 天日效果
    changeScene('island');
    showPaydayDialog(start.payday, start.dayEffects);
    UI.toast('第 ' + np.semester + ' 學期開始！', { type: 'good', ms: 2600 });
  }
};

/* =====================================================================
 * ending — 學期結算場景
 *   params.reason：'graduated'｜'delayed'｜'bankrupt'（學期結束，無 HUD、時鐘暫停）
 *   params.preview：true（在結算屋隨時查看，保留 HUD，可返回結算屋）
 * ===================================================================== */
const SemesterReportScene = {
  get hud() { return !this.finalMode; },
  get clockActive() { return !this.finalMode; },

  onEnter(params) {
    params = params || {};
    const over = Semester.reason();
    this.reason = params.reason || over;
    this.finalMode = !params.preview && !!this.reason;
    if (!this.finalMode) this.reason = null;
    this.t0 = frameCount;
    this.page = 0;
    this._compute();
    this._buildUI();
  },

  _compute() {
    const R = CONFIG.RADAR, sc = Scoring.calc(), d = sc.detail;
    this.sc = sc;
    this.adv = SemesterAdvice.build(sc);
    this.figs = {
      saving: `儲蓄率 ${srPct(d.savingRate)}（目標 ${srPct(R.SAVING_TARGET)}）`,
      impulse: `享樂支出占收入 ${srPct(d.impulseRatio)}（彈性額度 ${srPct(R.IMPULSE_FREE)}）`,
      risk: `平均風險資產占比 ${srPct(d.avgRisk)}（理想 ${Math.round(R.RISK_LOW * 100)}–${Math.round(R.RISK_HIGH * 100)}%）` + (d.concentrated ? '・個股過度集中' : ''),
      emergency: `平均 ${d.avgLiquid.toFixed(1)} 個月（目標 ${R.EMERGENCY_TARGET_MONTHS} 個月）`
    };
    const sorted = RADAR_AXES.slice().sort((a, b) => sc[b.key] - sc[a.key]);
    this.strong = sorted[0]; this.weak = sorted[sorted.length - 1];
    this.mixed = sc[this.strong.key] !== sc[this.weak.key];

    const dt = player.debt;
    const instLeft = dt.installments.reduce((a, i) => a + (i.monthlyPay || 0) * (i.monthsLeft || 0), 0);
    this.hold = (typeof Market !== 'undefined' && Market.holdingsValue) ? Market.holdingsValue() : 0;
    this.debtTotal = dt.cardBalance + instLeft + dt.arrears + dt.studentLoan;
    this.net = Player.netWorth();
    this.weeksPlayed = this.reason === 'bankrupt' ? player.week : Math.min(CONFIG.SEMESTER_WEEKS, this.reason ? player.week - 1 : player.week);
    this.semNo = player.semester || 1;

    push();
    textStyle(NORMAL); textSize(13);
    this.advLines = this.adv.map((a) => ({
      body: UI.wrap(a.body, 418).slice(0, 5),
      tip: UI.wrap('👉 ' + a.tip, 400).slice(0, 2)
    }));
    // 事件回顧：排版先算好，draw 不再計算
    const items = buildReview(this.reason), out = [];
    let y = 178, cut = false;
    for (const it of items) {
      const ls = UI.wrap(it.icon + ' ' + it.text, 420), h = ls.length * 18;
      if (y + h > 500) { cut = true; break; }
      out.push({ y, lines: ls, col: it.col });
      y += h + 7;
    }
    this.reviewBlocks = out;
    this.reviewCut = cut;
    // 底部說明
    textSize(12);
    this.hintLines = UI.wrap(this.reason === 'bankrupt'
      ? '破產後不能續玩，只能重新開始。'
      : '新學期：保留現金、存款、持股、物品與負債；週數、數值與成績重新計算。', 300);
    pop();
  },

  _buildUI() {
    const T = CONFIG.HUD_H;
    this.tabBtns = REPORT_TABS.map((t, i) => UI.button({
      x: 24 + i * 176, y: T + 44, w: 168, h: 34, size: 15, label: t.label, style: 'secondary',
      onClick: () => { this.page = i; }
    }));
    this.ui = this.tabBtns.slice();
    const y = 540, h = 44;
    this.newBtn = UI.button({ x: 190, y, w: 220, h, label: '🎒 開始新學期', size: 16,
      enabled: () => this.finalMode && this.reason !== 'bankrupt', tip: '',
      onClick: () => this.askNext() });
    this.restartBtn = UI.button({ x: 424, y, w: 200, h, label: '🔄 重新開始', size: 16, style: 'danger',
      onClick: () => this.askRestart() });
    if (this.finalMode) {
      this.newBtn.x = 24;
      this.restartBtn.x = 258;
      this.titleBtn = UI.button({ x: 468, y, w: 150, h, label: '回標題', size: 16, style: 'secondary', onClick: () => this.askTitle() });
      if (this.reason === 'bankrupt') { this.newBtn.visible = false; this.restartBtn.x = 24; this.restartBtn.style = 'primary'; this.titleBtn.x = 238; }
      this.ui.push(this.newBtn, this.restartBtn, this.titleBtn);
    } else {
      this.backBtn = UI.button({ x: 24, y, w: 150, h, label: '← 結算屋', size: 16, style: 'secondary', onClick: () => changeScene('settlement') });
      this.ui.push(this.backBtn, this.newBtn, this.restartBtn);
    }
  },

  askNext() {
    if (UI.hasModal() || !this.finalMode) return;
    const n = this.semNo + 1, reason = this.reason;
    UI.confirm({
      title: '開始新學期', icon: '🎒', okLabel: '開始', cancelLabel: '再看一下',
      body: `進入第 ${n} 學期！\n\n保留：現金、活存、預備金、持股、物品、寵物、小屋，以及負債（卡債、分期、欠繳、學貸）。\n重新計算：週數、體力／學業／心情、成績與雷達圖統計。\n每月生活費與固定支出沿用目前設定。`,
      onOk: () => Semester.startNext(reason)
    });
  },

  askRestart() {
    if (UI.hasModal()) return;
    UI.confirm2({
      title: '重新開始', icon: '🔄', okLabel: '繼續',
      body: '目前的成績與進度都會清除，從頭開始（包含初始設定）。',
      body2: '這個動作無法復原，真的要放棄這一局嗎？', okLabel2: '重新開始',
      onOk: () => Game.newGame()
    });
  },

  askTitle() {
    if (UI.hasModal()) return;
    UI.confirm({ title: '回到標題', icon: '🏠', okLabel: '回標題', danger: true,
      body: '回到標題後，目前的進度不會保留。\n確定要離開嗎？', onOk: () => changeScene('title') });
  },

  update() {
    this.tabBtns.forEach((b, i) => { b.style = i === this.page ? 'primary' : 'secondary'; });
    if (!this.finalMode) {
      this.newBtn.tip = '學期還沒結束（第 ' + player.week + ' / ' + CONFIG.SEMESTER_WEEKS + ' 週）';
    }
  },

  /* ---------------- 繪製 ---------------- */
  draw() {
    const C = CONFIG.COLORS, W = CONFIG.CANVAS_W, T = CONFIG.HUD_H;
    background('#eaf1f8');
    // 學期結束時沒有 HUD，這裡畫一條標題列
    push();
    noStroke(); fill(C.hudBg); rect(0, 0, W, T);
    fill(255); textAlign(LEFT, CENTER); textStyle(BOLD); textSize(20);
    text('🏝️ 島嶼理財・學期結算', 20, T / 2 + 1);
    textAlign(RIGHT, CENTER); textSize(16); text('第 ' + this.semNo + ' 學期', W - 20, T / 2 + 1);
    pop();

    const oc = OUTCOMES[this.reason || 'preview'];
    push();
    textAlign(LEFT, CENTER); textStyle(BOLD); textSize(22); fill(oc.col);
    text(oc.icon + ' ' + oc.title, 24, T + 20);
    textStyle(NORMAL); textSize(13); fill(C.textMuted); textAlign(RIGHT, CENTER);
    text(this.finalMode ? '共 ' + this.weeksPlayed + ' 週・資料 ' + this.sc.detail.snaps + ' 週'
                        : '第 ' + player.week + ' / ' + CONFIG.SEMESTER_WEEKS + ' 週・目前累計資料 ' + this.sc.detail.snaps + ' 週', W - 24, T + 20);
    pop();

    if (this.page === 0) this._drawRadarPage();
    else if (this.page === 1) this._drawAdvicePage();
    else this._drawSummaryPage();

    // 底部說明
    push();
    textAlign(LEFT, TOP); textStyle(NORMAL); textSize(12); fill(C.textMuted);
    const hx = this.finalMode ? (this.reason === 'bankrupt' ? 460 : 648) : 648;
    this.hintLines.forEach((l, i) => text(l, hx, 544 + i * 16));
    pop();

    UI.drawAll(this.ui);
  },

  /* ---- 第 1 頁：雷達圖與評等 ---- */
  _drawRadarPage() {
    const C = CONFIG.COLORS, sc = this.sc;
    UI.card(24, 144, 470, 384, 14);
    push(); textAlign(LEFT, CENTER); textStyle(NORMAL); textSize(12); fill(C.textMuted);
    text('四項指標，分數越高越好（滿分 100）', 44, 162);
    pop();
    this._drawRadar(259, 330, 116);
    push(); textAlign(LEFT, CENTER); textSize(12); fill(C.textMuted); textStyle(NORMAL);
    text(this.finalMode ? '分數依 SPEC 第 3 節公式，整學期的週快照平均計算。'
                        : '⏳ 目前只有 ' + sc.detail.snaps + ' 週的資料，分數會隨學期變動。', 44, 514);
    pop();
    this._drawScoreboard();
  },

  _drawRadar(cx, cy, r) {
    const C = CONFIG.COLORS, sc = this.sc;
    const t = Math.min(1, (frameCount - this.t0) / 40), k = 1 - Math.pow(1 - t, 3);   // 展開動畫
    const ang = (i) => -Math.PI / 2 + i * Math.PI / 2;
    push();
    noFill(); stroke('#d5dce6'); strokeWeight(1);
    for (let g = 1; g <= 4; g++) {
      beginShape();
      for (let i = 0; i < 4; i++) vertex(cx + Math.cos(ang(i)) * r * g / 4, cy + Math.sin(ang(i)) * r * g / 4);
      endShape(CLOSE);
    }
    for (let i = 0; i < 4; i++) line(cx, cy, cx + Math.cos(ang(i)) * r, cy + Math.sin(ang(i)) * r);
    noStroke(); fill(C.textMuted); textSize(10); textAlign(LEFT, CENTER); textStyle(NORMAL);
    for (let g = 1; g <= 4; g++) text(g * 25, cx + 4, cy - r * g / 4 + 1);

    const pts = RADAR_AXES.map((a, i) => { const v = sc[a.key] / 100 * k; return [cx + Math.cos(ang(i)) * r * v, cy + Math.sin(ang(i)) * r * v]; });
    const fc = color(C.primary); fc.setAlpha(80);
    fill(fc); stroke(C.primary); strokeWeight(2.5); strokeJoin(ROUND);
    beginShape(); for (const p of pts) vertex(p[0], p[1]); endShape(CLOSE);
    noStroke(); fill(C.primary);
    for (const p of pts) circle(p[0], p[1], 9);
    fill(255); for (const p of pts) circle(p[0], p[1], 4);
    pop();

    // 軸名稱與分數
    const lp = [[cx, cy - r - 30], [cx + r + 46, cy], [cx, cy + r + 30], [cx - r - 46, cy]];
    RADAR_AXES.forEach((a, i) => {
      const v = sc[a.key], lv = SCORING_LEVELS[scoringLevel(v)];
      push();
      textAlign(CENTER, CENTER); noStroke();
      textStyle(BOLD); textSize(15); fill(C.text); text(a.icon + ' ' + a.name, lp[i][0], lp[i][1] - 9);
      textSize(20); fill(lv.col); text(v, lp[i][0], lp[i][1] + 12);
      pop();
    });
  },

  _drawScoreboard() {
    const C = CONFIG.COLORS, sc = this.sc, g = GRADE_INFO[sc.grade], x = 508, w = 428;
    UI.card(x, 144, w, 384, 14);
    push();
    noStroke(); fill(g.col); circle(x + 70, 206, 88);
    fill(255); textAlign(CENTER, CENTER); textStyle(BOLD); textSize(52); text(sc.grade, x + 70, 208);
    textAlign(LEFT, CENTER); textStyle(NORMAL); textSize(13); fill(C.textMuted); text('總分（四項平均）', x + 136, 176);
    textStyle(BOLD); textSize(40); fill(C.text); text(sc.total, x + 136, 208);
    const tw = textWidth(String(sc.total));
    textSize(16); fill(C.textMuted); text('/ 100', x + 144 + tw, 216);
    textSize(18); fill(g.col); text(g.name, x + 136, 244);
    textStyle(NORMAL); textSize(12); fill('#46556a'); text(g.blurb, x + 20, 266);
    if (this.mixed) {
      fill(C.good); text('✨ 最強：' + this.strong.name, x + 20, 286);
      fill('#b36b00'); text('⚠ 最需加強：' + this.weak.name, x + 170, 286);
    }
    stroke('#e1e7ef'); strokeWeight(1); line(x + 20, 300, x + w - 20, 300);
    pop();

    RADAR_AXES.forEach((a, i) => {
      const yy = 322 + i * 51, v = sc[a.key], lv = SCORING_LEVELS[scoringLevel(v)], nm = a.icon + ' ' + a.name + a.sub;
      push();
      textAlign(LEFT, CENTER); textStyle(BOLD); textSize(15); fill(C.text); text(nm, x + 20, yy);
      const nw = textWidth(nm);
      textAlign(RIGHT, CENTER); textSize(16); fill(lv.col); text(v + ' 分', x + w - 20, yy);
      pop();
      srPill(x + 20 + nw + 10, yy - 11, lv.label, lv);
      srBar(x + 20, yy + 14, w - 40, 10, v / 100, lv.col);
      push(); textAlign(LEFT, CENTER); textStyle(NORMAL); textSize(12); fill(C.textMuted); text(this.figs[a.key], x + 20, yy + 35); pop();
    });
  },

  /* ---- 第 2 頁：個人化建議 ---- */
  _drawAdvicePage() {
    const C = CONFIG.COLORS;
    this.adv.forEach((a, i) => {
      const x = 24 + (i % 2) * 462, y = 144 + Math.floor(i / 2) * 194, w = 450, h = 186, L = this.advLines[i];
      UI.card(x, y, w, h, 14);
      push();
      noStroke(); fill(a.lv.bg); rect(x + 14, y + 12, 6, 28, 3);
      textAlign(LEFT, CENTER); textStyle(BOLD); textSize(16); fill(C.text); text(a.icon + ' ' + a.name, x + 28, y + 26);
      textAlign(RIGHT, CENTER); textSize(16); fill(a.lv.col); text(a.score + ' 分', x + w - 16, y + 26);
      const sw = textWidth(a.score + ' 分');
      pop();
      srPill(x + w - 16 - sw - 10, y + 15, a.lv.label, a.lv, 'right');
      push();
      textAlign(LEFT, TOP); textStyle(NORMAL); textSize(13); fill(C.text);
      L.body.forEach((l, k) => text(l, x + 16, y + 46 + k * 17));
      const th = L.tip.length * 17 + 12, ty = y + h - th - 8;
      noStroke(); fill('#fff7e0'); rect(x + 12, ty, w - 24, th, 8);
      fill('#6a5316'); L.tip.forEach((l, k) => text(l, x + 22, ty + 6 + k * 17));
      pop();
    });
  },

  /* ---- 第 3 頁：學期總結 ---- */
  _drawSummaryPage() {
    const C = CONFIG.COLORS, K = CONFIG, pr = player.progress;
    // 左：期末狀態
    UI.card(24, 144, 440, 384, 14);
    push(); textAlign(LEFT, CENTER); textStyle(BOLD); textSize(16); fill(C.text);
    text(this.finalMode ? '📋 期末狀態' : '📋 目前狀態', 44, 166);
    pop();
    const rows = [
      ['現金', srMoney(player.money)],
      ['活存／預備金專戶', srMoney(player.savings.balance) + ' ／ ' + srMoney(player.savings.emergencyFund)]
    ];
    if (this.hold > 0) rows.push(['持股市值', srMoney(this.hold)]);
    rows.push(['負債合計（卡債＋分期＋欠繳＋學貸）', srMoney(this.debtTotal), this.debtTotal > 0 ? C.danger : C.good]);
    rows.push(['淨資產', srMoney(this.net), this.net >= 0 ? C.good : C.danger]);
    rows.push(['總收入／總支出', srMoney(player.stats.totalIncome) + ' ／ ' + srMoney(player.stats.totalSpend)]);
    let y = 196;
    push(); textSize(14);
    for (const r of rows) {
      textAlign(LEFT, CENTER); textStyle(NORMAL); fill(C.textMuted); text(r[0], 44, y);
      textAlign(RIGHT, CENTER); textStyle(BOLD); fill(r[2] || C.text); text(r[1], 444, y);
      y += 25;
    }
    pop();

    y += 10;
    const bx = 44, bw = 400;
    // 學業（標出 30／40／60）
    push(); textAlign(LEFT, CENTER); textStyle(BOLD); textSize(14); fill(C.text); text('🎓 學業', bx, y);
    textAlign(RIGHT, CENTER); text(player.academics + ' / 100', bx + bw, y); pop();
    srBar(bx, y + 14, bw, 12, player.academics / 100, player.academics < K.ACADEMICS_FAIL_LINE ? C.danger : (player.academics < K.ACADEMICS_WARN_LINE ? '#f59e3d' : C.academics));
    push(); stroke(255); strokeWeight(2);
    for (const v of [K.ACADEMICS_FAIL_LINE, K.ACADEMICS_WARN_LINE, K.EXAM_PASS_LINE]) line(bx + bw * v / 100, y + 14, bx + bw * v / 100, y + 26);
    noStroke(); textSize(11); fill(C.textMuted); textAlign(LEFT, CENTER); textStyle(NORMAL);
    text('被當 ' + K.ACADEMICS_FAIL_LINE + '　警戒 ' + K.ACADEMICS_WARN_LINE + '　及格 ' + K.EXAM_PASS_LINE, bx, y + 36);
    pop();
    y += 58;
    // 心情
    push(); textAlign(LEFT, CENTER); textStyle(BOLD); textSize(14); fill(C.text); text('😊 心情', bx, y);
    textAlign(RIGHT, CENTER); text(player.mood + ' / 100', bx + bw, y); pop();
    srBar(bx, y + 14, bw, 12, player.mood / 100, C.mood);
    y += 46;
    // 成績
    push(); textSize(14);
    const ex = [
      ['期中／期末考', (pr.midtermScore === null ? '—' : pr.midtermScore) + ' ／ ' + (pr.finalScore === null ? '—' : pr.finalScore)],
      ['被當科數', pr.failedCourses + ' 科' + (pr.delayedGraduation ? '（延畢）' : '')]
    ];
    for (const r of ex) {
      textAlign(LEFT, CENTER); textStyle(NORMAL); fill(C.textMuted); text(r[0], 44, y);
      textAlign(RIGHT, CENTER); textStyle(BOLD); fill(C.text); text(r[1], 444, y);
      y += 24;
    }
    pop();

    // 右：主要事件回顧
    UI.card(476, 144, 460, 384, 14);
    push(); textAlign(LEFT, CENTER); textStyle(BOLD); textSize(16); fill(C.text); text('📰 主要事件回顧', 496, 166); pop();
    push(); textAlign(LEFT, TOP); textStyle(NORMAL); textSize(13);
    for (const b of this.reviewBlocks) {
      fill(b.col);
      b.lines.forEach((l, i) => text(l, 496, b.y + i * 18));
    }
    if (this.reviewCut) { fill(C.textMuted); textSize(12); text('…還有更多紀錄', 496, 508); }
    pop();
  },

  mousePressed(x, y) { return UI.clickAll(this.ui, x, y); }
};

/* =====================================================================
 * 與其他檔案的整合（不修改既有檔案，用包一層的方式）
 * ===================================================================== */

// 1. 結算屋：加上「學期總覽」按鈕，隨時可查看目前的雷達圖與建議
(function addOverviewButton() {
  if (typeof SettlementScene === 'undefined') return;
  const base = SettlementScene.onEnter;
  SettlementScene.onEnter = function () {
    base.apply(this, arguments);
    this.ui.push(UI.button({ x: 428, y: 500, w: 240, h: 46, label: '📊 學期總覽（雷達圖）',
      onClick: () => changeScene('ending', { preview: true }) }));
  };
})();

// 2. 住宅鎮街景上，結算屋的說明文字
if (typeof HOME_TOWN_BUILDINGS !== 'undefined') {
  const hb = HOME_TOWN_BUILDINGS.find((b) => b.id === 'settlement');
  if (hb) hb.desc = '本週收支、週結算、學期雷達圖';
}

// 3. 註冊 ending 場景：Settlement.goEnding(reason) 偵測到 SceneManager.scenes.ending 存在，就會自動切過來
Object.assign(MapScenes, { ending: SemesterReportScene });

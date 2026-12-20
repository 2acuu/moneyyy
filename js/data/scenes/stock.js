'use strict';
/* =====================================================================
 * scenes/stock.js — 模擬股市（場景 id：stockMarket）＋市場引擎 Market
 *
 * 一、價格與新聞（每週結算時更新，掛在 Settlement.run 前面）
 *   - 每週結算時，每檔股票依「期望報酬＋波動＋新聞偏向」隨機漲跌（模型見 data/stocks.js 開頭）。
 *   - ETF：波動小、長期微升；個股：波動大。
 *   - 每週結算後可能出現新消息，影響「接下來幾週」的漲跌機率；傳聞可能不準。
 *   - 開局先模擬 12 週歷史，走勢圖一開始就有資料。亂數狀態存在 world.market，同一局可重現。
 * 二、交易
 *   - 買進／賣出皆收手續費（CONFIG.BROKER_FEE），賣出另收證交稅（個股 TAX_STOCK、ETF TAX_ETF）。
 *   - 買股票是「資產轉移」：只有手續費與稅計入 totalSpend（SPEC 3.1）；賣出收入不算 totalIncome。
 *   - 持股記在 player.holdings[id] = { shares, avgCost }（avgCost 含買進手續費）。
 * 三、統計（player.stats.stock，lazily 建立）
 *   - 已實現損益、手續費、稅、交易次數、每檔明細
 *   - risk：每週結算時記錄「個股占風險資產比例、最大單一個股占比、是否集中投資」，
 *     並寫進最新一筆 weeklySnapshots（stockShare、etfShare、maxSingleShare、concentrated）。
 *   - 雷達圖用到的 Market.price(id)／Market.holdingsValue()／Market.weekSummary() 都在這裡。
 *
 * 載入位置：weekly.js 之後（用到 fillDefaults、tpl、fmtSigned、Settlement、Finance），main.js 之前；
 *           data/stocks.js 要在本檔之前載入。
 * ===================================================================== */

fillDefaults(CONFIG, { BROKER_FEE: 0.001425, TAX_STOCK: 0.003, TAX_ETF: 0.001 });

/* =====================================================================
 * 小工具
 * ===================================================================== */
const stkMoney = (n) => '$' + UI.fmt(n);
const stkSigned = (n) => (n > 0 ? '+$' + UI.fmt(n) : (n < 0 ? '−$' + UI.fmt(Math.abs(n)) : '$0'));
const stkPx = (n) => '$' + Number(n).toFixed(2);
const stkPct = (r) => {
  const v = Math.round(r * 1000) / 10;
  return (v > 0 ? '+' : (v < 0 ? '−' : '±')) + Math.abs(v).toFixed(1) + '%';
};
const stkCol = (v) => (v > 0.00005 ? CONFIG.COLORS.good : (v < -0.00005 ? CONFIG.COLORS.danger : CONFIG.COLORS.textMuted));

function stkErf(x) {
  const s = x < 0 ? -1 : 1;
  x = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * x);
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
  return s * y;
}
const stkCdf = (x) => 0.5 * (1 + stkErf(x / Math.SQRT2));

/** 股市統計：player.stats.stock */
function stockStats() {
  const s = player.stats;
  if (!s.stock) {
    s.stock = {
      trades: 0, buys: 0, sells: 0, buyAmt: 0, sellAmt: 0,
      realized: 0, fees: 0, taxes: 0, wins: 0, losses: 0,
      byStock: {},                       // { id: { realized, fees, trades } }
      risk: { weeks: 0, investedWeeks: 0, concentratedWeeks: 0, sumStockShare: 0, maxSingleShare: 0 }
    };
  }
  return s.stock;
}
function stockStatsOf(id) {
  const st = stockStats();
  if (!st.byStock[id]) st.byStock[id] = { realized: 0, fees: 0, trades: 0 };
  return st.byStock[id];
}

/* =====================================================================
 * Market — 市場引擎
 * ===================================================================== */
const Market = {
  /* ---------- 狀態 ---------- */
  state() {
    if (!world.market || !world.market.prices) world.market = this._create();
    return world.market;
  },

  _create() {
    const R = STOCK_RULES;
    const seed = R.fixedSeed != null ? R.fixedSeed : Math.floor(Math.random() * 4294967296);
    const M = { rng: seed >>> 0, updates: 0, prices: {}, prev: {}, history: {}, log: {}, news: [], newsLast: {}, lastNews: [] };
    for (const s of STOCKS) {
      M.prices[s.id] = s.basePrice; M.prev[s.id] = s.basePrice; M.history[s.id] = [s.basePrice]; M.log[s.id] = 0;
    }
    for (let i = 0; i < R.warmupWeeks; i++) Market._step(M, false);   // 歷史走勢（不含新聞）
    return M;
  },

  /* ---------- 亂數（mulberry32，狀態存在 M.rng） ---------- */
  _rand(M) {
    M.rng = (M.rng + 0x6D2B79F5) >>> 0;
    let t = M.rng;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  },
  _gauss(M) {
    let u = 0;
    while (u === 0) u = Market._rand(M);
    const v = Market._rand(M);
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  },

  /* ---------- 查詢 ---------- */
  def(id) { return STOCKS.find((s) => s.id === id) || null; },
  price(id) { return this.state().prices[id] || 0; },
  get prices() { return this.state().prices; },
  change(id) {
    const M = this.state(), p = M.prev[id];
    return p > 0 ? M.prices[id] / p - 1 : 0;
  },
  /** 最近 n 週的價格（含起點，所以最多 n + 1 個點） */
  series(id, n) {
    const h = this.state().history[id] || [];
    return h.slice(-(n + 1));
  },

  position(id) {
    const h = player.holdings[id], price = this.price(id);
    if (!h || !(h.shares > 0)) return { shares: 0, avg: 0, value: 0, cost: 0, unreal: 0, pct: 0 };
    const value = h.shares * price, cost = h.shares * h.avgCost;
    return { shares: h.shares, avg: h.avgCost, value, cost, unreal: value - cost, pct: cost > 0 ? value / cost - 1 : 0 };
  },

  holdingsValue() {
    let v = 0;
    for (const id of Object.keys(player.holdings || {})) v += (player.holdings[id].shares || 0) * this.price(id);
    return Math.round(v);
  },

  /** 持股總覽：市值、成本、未實現、已實現、手續費與稅 */
  pnl() {
    let value = 0, cost = 0;
    for (const id of Object.keys(player.holdings || {})) {
      const p = this.position(id);
      value += p.value; cost += p.cost;
    }
    const st = stockStats();
    return { value: Math.round(value), cost: Math.round(cost), unrealized: Math.round(value - cost),
      realized: Math.round(st.realized), fees: st.fees, taxes: st.taxes };
  },

  /* ---------- 新聞 ---------- */
  _affects(n, s) {
    const t = n.targets;
    if (t.all) return 1;
    if (t.ids && t.ids.indexOf(s.id) >= 0) return 1;
    if (t.sectors) {
      if (t.sectors.indexOf(s.sector) >= 0) return 1;
      if (s.type === 'etf') return STOCK_RULES.etfSectorFactor;
    }
    return 0;
  },
  _cap(b) { return Math.max(-STOCK_RULES.biasCap, Math.min(STOCK_RULES.biasCap, b)); },

  newsAffecting(s) { return this.state().news.filter((n) => this._affects(n, s) > 0); },

  targetLabel(n) {
    const t = n.targets;
    if (t.all) return '全市場';
    if (t.ids) return t.ids.map((id) => { const d = this.def(id); return d ? d.name : id; }).join('、');
    if (t.sectors) return t.sectors.map((k) => STOCK_SECTORS[k] || k).join('、') + '類股';
    return '';
  },

  /** 目前（公告出來的）新聞下，下次結算上漲的機率；base 為沒有新聞時 */
  upProb(s) {
    let b = 0;
    for (const n of this.state().news) b += n.bias * this._affects(n, s);
    b = this._cap(b);
    const k = s.drift / s.vol;
    return { base: stkCdf(k), now: stkCdf(k + b), hasNews: Math.abs(b) > 1e-9 };
  },

  _issue(M, def) {
    const ok = Market._rand(M) < def.reliability;
    M.news.push({
      id: def.id, headline: def.headline, kind: def.kind, targets: JSON.parse(JSON.stringify(def.targets)),
      bias: def.bias,                                              // 公告的方向（玩家看得到）
      actual: ok ? def.bias : def.bias * STOCK_RULES.misfireFactor, // 實際影響（沒應驗時相反且較弱，玩家看不到）
      weeksLeft: def.durationWeeks
    });
    M.newsLast[def.id] = M.updates;
    M.lastNews.push(def.headline);
  },

  _rollNews(M) {
    const R = STOCK_RULES;
    if (M.news.length >= R.newsMaxActive) return;
    if (Market._rand(M) >= R.newsChancePerWeek) return;
    const pool = STOCK_NEWS.filter((n) => n.weight > 0 && !M.news.some((a) => a.id === n.id) &&
      (M.newsLast[n.id] === undefined || M.updates - M.newsLast[n.id] >= R.newsRepeatGapWeeks));
    if (!pool.length) return;
    let r = Market._rand(M) * pool.reduce((a, n) => a + n.weight, 0), pick = pool[pool.length - 1];
    for (const n of pool) { r -= n.weight; if (r < 0) { pick = n; break; } }
    Market._issue(M, pick);
  },

  /** 測試用：直接發布一則新聞 */
  forceNews(id) {
    const M = this.state(), def = STOCK_NEWS.find((n) => n.id === id);
    if (!def) return false;
    M.news = M.news.filter((n) => n.id !== id);
    this._issue(M, def);
    return true;
  },

  /* ---------- 價格更新 ---------- */
  _step(M, withNews) {
    const R = STOCK_RULES;
    for (const s of STOCKS) {
      const z = Market._gauss(M);
      let bias = 0;
      for (const n of M.news) bias += n.actual * Market._affects(n, s);
      bias = Market._cap(bias);
      let r = s.drift + s.vol * (z + bias);
      r = Math.max(-R.weeklyLimit, Math.min(R.weeklyLimit, r));
      const old = M.prices[s.id];
      const np = Math.max(1, Math.round(old * (1 + r) * 100) / 100);
      M.prev[s.id] = old;
      M.prices[s.id] = np;
      M.log[s.id] = np / old - 1;
      const h = M.history[s.id];
      h.push(np);
      if (h.length > R.historyMax) h.shift();
    }
    M.lastNews = [];
    if (withNews) {
      for (const n of M.news) n.weeksLeft--;           // 這週套用完畢，剩餘週數 −1
      M.news = M.news.filter((n) => n.weeksLeft > 0);
      Market._rollNews(M);                              // 新消息影響「接下來」的週數
    }
  },

  /** 每週結算呼叫一次（Settlement.run 前面） */
  weeklyUpdate() {
    const M = this.state();
    this._step(M, true);
    M.updates++;
    return { returns: Object.assign({}, M.log), news: M.lastNews.slice() };
  },

  /** 週結算報告「提醒」欄的一行摘要（weekly.js 的 Settlement.run 步驟 3 會呼叫） */
  weekSummary() {
    const M = this.state();
    if (M.updates <= 0) return null;
    const etf = STOCKS.find((s) => s.type === 'etf'), st = STOCKS.filter((s) => s.type !== 'etf');
    let best = st[0], worst = st[0];
    for (const s of st) {
      if (M.log[s.id] > M.log[best.id]) best = s;
      if (M.log[s.id] < M.log[worst.id]) worst = s;
    }
    let t = '📈 股市本週：' + (etf ? etf.name.replace(' 指數 ETF', '') + ' ' + stkPct(M.log[etf.id]) + '，' : '') +
      '最強 ' + best.name + ' ' + stkPct(M.log[best.id]) + '，最弱 ' + worst.name + ' ' + stkPct(M.log[worst.id]);
    const p = this.pnl();
    if (p.value > 0) t += '；持股未實現 ' + stkSigned(p.unrealized);
    if (M.lastNews.length) t += '。📰 有新消息';
    return t;
  },

  /* ---------- 風險承擔統計（給雷達圖） ---------- */
  riskProfile() {
    let stockV = 0, etfV = 0, maxStock = 0, count = 0;
    for (const id of Object.keys(player.holdings || {})) {
      const h = player.holdings[id], d = this.def(id);
      const v = (h.shares || 0) * this.price(id);
      if (!(v > 0)) continue;
      count++;
      if (d && d.type === 'etf') etfV += v; else { stockV += v; maxStock = Math.max(maxStock, v); }
    }
    const total = stockV + etfV;
    const limit = (CONFIG.RADAR && CONFIG.RADAR.CONCENTRATION_LIMIT) || 0.5;
    const maxShare = total > 0 ? maxStock / total : 0;
    return {
      total, stockV, etfV, count,
      stockShare: total > 0 ? stockV / total : 0,        // 個股占風險資產的比例
      etfShare: total > 0 ? etfV / total : 0,
      maxSingleShare: maxShare,                           // 最大單一個股占風險資產的比例（ETF 不計）
      concentrated: total > 0 && maxShare > limit         // 是否集中投資
    };
  },

  /** 每週結算後呼叫：把風險統計寫進最新一筆 weeklySnapshots 與 stats.stock.risk */
  recordRisk(week) {
    const rp = this.riskProfile(), r = stockStats().risk;
    const snaps = player.stats.weeklySnapshots, last = snaps[snaps.length - 1];
    if (last && last.week === week) {
      Object.assign(last, { stockShare: rp.stockShare, etfShare: rp.etfShare, maxSingleShare: rp.maxSingleShare, concentrated: rp.concentrated });
    }
    r.weeks++;
    if (rp.total > 0) {
      r.investedWeeks++;
      r.sumStockShare += rp.stockShare;
      if (rp.concentrated) r.concentratedWeeks++;
      r.maxSingleShare = Math.max(r.maxSingleShare, rp.maxSingleShare);
    }
  },

  riskSummary() {
    const r = stockStats().risk;
    return {
      weeks: r.weeks, investedWeeks: r.investedWeeks, concentratedWeeks: r.concentratedWeeks,
      avgStockShare: r.investedWeeks ? r.sumStockShare / r.investedWeeks : 0, maxSingleShare: r.maxSingleShare
    };
  },

  /* ---------- 開發檢查 ---------- */
  validate() {
    const errs = [], ids = {};
    for (const s of STOCKS) {
      if (ids[s.id]) errs.push('股票 id 重複：' + s.id);
      ids[s.id] = 1;
      if (!(s.basePrice > 0 && s.vol > 0)) errs.push(s.id + '：basePrice 或 vol 不合法');
      if (!STOCK_SECTORS[s.sector]) errs.push(s.id + '：sector 不在 STOCK_SECTORS（' + s.sector + '）');
      if (s.type !== 'etf' && s.type !== 'stock') errs.push(s.id + '：type 不合法');
    }
    const etfs = STOCKS.filter((s) => s.type === 'etf').length;
    if (etfs !== 1 || STOCKS.length !== 5) errs.push('預期 1 檔 ETF ＋ 4 檔個股，目前 ETF ' + etfs + '、共 ' + STOCKS.length + ' 檔');
    const nids = {};
    for (const n of STOCK_NEWS) {
      if (nids[n.id]) errs.push('新聞 id 重複：' + n.id);
      nids[n.id] = 1;
      const t = n.targets || {};
      for (const id of (t.ids || [])) if (!ids[id]) errs.push(n.id + '：找不到股票 ' + id);
      for (const k of (t.sectors || [])) if (!STOCK_SECTORS[k]) errs.push(n.id + '：找不到類股 ' + k);
      if (!t.all && !t.ids && !t.sectors) errs.push(n.id + '：targets 是空的');
      if (!(n.reliability > 0 && n.reliability <= 1)) errs.push(n.id + '：reliability 要在 0–1');
      if (!(n.durationWeeks >= 1)) errs.push(n.id + '：durationWeeks 要 ≥ 1');
    }
    console.info('[股市] ' + STOCKS.length + ' 檔標的、' + STOCK_NEWS.length + ' 則新聞');
    if (errs.length) console.error('[股市] 發現問題：\n' + errs.join('\n'));
    return errs.length === 0;
  },

  install() {
    if (this._installed) return;
    this._installed = true;
    if (typeof DEBUG !== 'undefined') {
      DEBUG.market = () => JSON.parse(JSON.stringify(Market.state()));
      DEBUG.marketStep = (n) => { for (let i = 0; i < (n || 1); i++) Market.weeklyUpdate(); return Object.assign({}, Market.state().prices); };
      DEBUG.marketNews = (id) => Market.forceNews(id);
      DEBUG.marketNewsList = () => STOCK_NEWS.map((n) => n.id);
      DEBUG.stockStats = () => JSON.parse(JSON.stringify(stockStats()));
    }
    if (CONFIG.DEV_TOOLS) this.validate();
  }
};

/* =====================================================================
 * 交易
 * ===================================================================== */
const StockTrade = {
  quote(id, shares, side) {
    const d = Market.def(id), price = Market.price(id);
    const gross = Math.round(shares * price), fee = Math.round(gross * CONFIG.BROKER_FEE);
    if (side === 'buy') return { gross, fee, tax: 0, total: gross + fee };
    const tax = Math.round(gross * (d && d.type === 'etf' ? CONFIG.TAX_ETF : CONFIG.TAX_STOCK));
    return { gross, fee, tax, net: gross - fee - tax };
  },

  maxBuy(id) {
    const price = Market.price(id);
    if (!(price > 0) || player.money <= 0) return 0;
    let q = Math.floor(player.money / (price * (1 + CONFIG.BROKER_FEE)));
    while (q > 0 && this.quote(id, q, 'buy').total > player.money) q--;
    while (this.quote(id, q + 1, 'buy').total <= player.money) q++;
    return q;
  },

  checkBuy(id, shares) {
    if (!(shares >= 1)) return { ok: false, reason: '至少買 1 股' };
    const q = this.quote(id, shares, 'buy');
    if (player.money < q.total) {
      return { ok: false, reason: '現金不足：需要 ' + stkMoney(q.total) + '，目前只有 ' + stkMoney(player.money) };
    }
    return { ok: true, reason: '' };
  },

  checkSell(id, shares) {
    const h = player.holdings[id];
    if (!h || !(h.shares > 0)) return { ok: false, reason: '你還沒有持有這檔' };
    if (!(shares >= 1)) return { ok: false, reason: '至少賣 1 股' };
    if (h.shares < shares) return { ok: false, reason: '持股只有 ' + h.shares + ' 股' };
    return { ok: true, reason: '' };
  },

  buy(id, shares) {
    shares = Math.floor(shares);
    const c = this.checkBuy(id, shares);
    if (!c.ok) return { ok: false, msg: c.reason };
    const d = Market.def(id), price = Market.price(id), q = this.quote(id, shares, 'buy');
    Finance._take(q.total, ['money']);
    Finance._record(q.fee, 'fee', 'other');                 // 只有手續費算消費；股票本金是資產轉移
    player.stats.feesPaid += q.fee;
    const h = player.holdings[id] || { shares: 0, avgCost: 0 };
    const ns = h.shares + shares;
    h.avgCost = Math.round(((h.shares * h.avgCost + q.total) / ns) * 10000) / 10000;   // 成本含買進手續費
    h.shares = ns;
    player.holdings[id] = h;
    const st = stockStats(), by = stockStatsOf(id);
    st.trades++; st.buys++; st.buyAmt += q.gross; st.fees += q.fee;
    by.trades++; by.fees += q.fee;
    return { ok: true, msg: '買進 ' + d.name + ' ' + shares + ' 股 @' + stkPx(price) + '，共付 ' + stkMoney(q.total) + '（含手續費 ' + stkMoney(q.fee) + '）' };
  },

  sell(id, shares) {
    shares = Math.floor(shares);
    const c = this.checkSell(id, shares);
    if (!c.ok) return { ok: false, msg: c.reason };
    const d = Market.def(id), price = Market.price(id), q = this.quote(id, shares, 'sell'), h = player.holdings[id];
    const realized = Math.round(q.net - h.avgCost * shares);
    Finance.receiveAsset(q.net);
    Finance._record(q.fee, 'fee', 'other');
    Finance._record(q.tax, 'tax', 'other');
    player.stats.feesPaid += q.fee;
    player.stats.taxPaid += q.tax;
    h.shares -= shares;
    if (h.shares <= 0) delete player.holdings[id];
    const st = stockStats(), by = stockStatsOf(id);
    st.trades++; st.sells++; st.sellAmt += q.gross; st.fees += q.fee; st.taxes += q.tax; st.realized += realized;
    if (realized > 0) st.wins++; else if (realized < 0) st.losses++;
    by.trades++; by.fees += q.fee + q.tax; by.realized += realized;
    return { ok: true, realized,
      msg: '賣出 ' + d.name + ' ' + shares + ' 股 @' + stkPx(price) + '，收入 ' + stkMoney(q.net) + '，實現損益 ' + stkSigned(realized) + '（已扣手續費與證交稅）' };
  }
};

/* =====================================================================
 * 每週結算 hook：價格先更新，Settlement 內的雷達快照與報告才會用新價格
 * ===================================================================== */
(function hookMarketSettlement() {
  if (typeof Settlement === 'undefined') return;
  const base = Settlement.run;
  Settlement.run = function () {
    const wk = player.week;
    try { Market.weeklyUpdate(); } catch (e) { console.error('[股市] 週更新失敗', e); }
    const rep = base.apply(this, arguments);
    try { Market.recordRisk(wk); } catch (e) { console.error('[股市] 風險統計失敗', e); }
    return rep;
  };
})();

/* =====================================================================
 * 繪圖小工具
 * ===================================================================== */
/** 小標籤；回傳寬度 */
function stkPill(x, y, label, bg, fg) {
  push();
  textSize(11); textStyle(BOLD);
  const w = textWidth(label) + 14;
  noStroke(); fill(bg); rect(x, y, w, 20, 10);
  fill(fg); textAlign(CENTER, CENTER); text(label, x + w / 2, y + 10.5);
  pop();
  return w;
}

function stkSpark(x, y, w, h, pts, col) {
  if (pts.length < 2) return;
  let lo = Infinity, hi = -Infinity;
  for (const p of pts) { if (p < lo) lo = p; if (p > hi) hi = p; }
  if (hi - lo < 0.01) hi = lo + 0.01;
  push();
  noFill(); stroke(col); strokeWeight(2); strokeJoin(ROUND);
  beginShape();
  for (let i = 0; i < pts.length; i++) vertex(x + w * i / (pts.length - 1), y + h - h * (pts[i] - lo) / (hi - lo));
  endShape();
  pop();
}

const STK_RISK = [null,
  { label: '風險：低', bg: '#e3f6ea', fg: '#1f6b3d' },
  { label: '風險：中', bg: '#fff1d6', fg: '#8a4b00' },
  { label: '風險：高', bg: '#fde7e5', fg: '#a12a22' }];

/* =====================================================================
 * stockMarket — 場景
 * ===================================================================== */
const StockScene = {
  hud: true, clockActive: true,

  onEnter(params) {
    params = params || {};
    const i = STOCKS.findIndex((s) => s.id === params.id);
    this.sel = i >= 0 ? i : (this._sel || 0);
    this.qty = 1;
    this.hoverRow = -1;
    this.tipLines = [];
    this._upd = -1;
    this._buildUI();
    this._refresh();
    this._firstVisit();
  },

  onExit() { this._sel = this.sel; },

  _id() { return STOCKS[this.sel].id; },

  _firstVisit() {
    const tips = player.progress.tips;
    if (tips.stockFirstVisit) return;
    tips.stockFirstVisit = true;
    UI.dialog({
      title: '歡迎來到模擬股市', icon: '📈',
      body: '📅 價格每週結算後更新一次，這一週內價格不會動，可以慢慢想。\n' +
        '💸 買進、賣出各收 ' + (CONFIG.BROKER_FEE * 100).toFixed(4).replace(/0+$/, '') + '% 手續費；賣出另有證交稅（個股 ' +
        (CONFIG.TAX_STOCK * 100).toFixed(1) + '%、ETF ' + (CONFIG.TAX_ETF * 100).toFixed(1) + '%）。\n' +
        '📰 偶爾會有新消息，它只會改變漲跌的「機率」，不保證結果。\n' +
        '⚠ 所有公司都是虛構的，只供遊戲學習，不是投資建議。'
    });
  },

  _buildUI() {
    this.ui = [UI.button({ x: 24, y: 64, w: 130, h: 34, label: '← 返回地圖', style: 'secondary', size: 14, onClick: () => changeScene('island') })];
    if (CONFIG.DEV_TOOLS) {
      this.ui.push(
        UI.button({ x: 706, y: 64, w: 130, h: 34, label: '🧪 模擬 1 週', style: 'secondary', size: 13,
          onClick: () => { Market.weeklyUpdate(); this._refresh(); UI.toast('只更新價格與新聞（週數不變）', { ms: 2000 }); } }),
        UI.button({ x: 846, y: 64, w: 90, h: 34, label: '＋$10,000', style: 'secondary', size: 13, onClick: () => { Finance.earn(10000, 'dev'); } })
      );
    }
    const mk = (label, x, w, fn) => UI.button({ x, y: 424, w, h: 30, size: 13, label, style: 'secondary', onClick: fn });
    this.ui.push(
      mk('−10', 496, 46, () => this._bump(-10)), mk('−1', 546, 46, () => this._bump(-1)),
      mk('+1', 684, 46, () => this._bump(1)), mk('+10', 734, 46, () => this._bump(10)),
      mk('買滿', 784, 66, () => { this.qty = Math.max(1, StockTrade.maxBuy(this._id())); }),
      mk('賣光', 854, 66, () => { const h = player.holdings[this._id()]; this.qty = Math.max(1, h ? h.shares : 1); })
    );
    this.buyBtn = UI.button({ x: 496, y: 494, w: 208, h: 32, size: 14, label: '',
      enabled: () => StockTrade.checkBuy(this._id(), this.qty).ok, onClick: () => this._trade('buy') });
    this.sellBtn = UI.button({ x: 712, y: 494, w: 208, h: 32, size: 14, label: '', style: 'secondary',
      enabled: () => StockTrade.checkSell(this._id(), this.qty).ok, onClick: () => this._trade('sell') });
    this.ui.push(this.buyBtn, this.sellBtn);
  },

  _bump(d) { this.qty = Math.max(1, Math.min(999999, this.qty + d)); },

  _trade(side) {
    if (UI.hasModal()) return;
    const id = this._id();
    const r = side === 'buy' ? StockTrade.buy(id, this.qty) : StockTrade.sell(id, this.qty);
    UI.toast(r.msg, { type: r.ok ? 'good' : 'warn', ms: 3600 });
    if (r.ok && side === 'sell') {
      const h = player.holdings[id];
      if (!h || h.shares < this.qty) this.qty = Math.max(1, h ? h.shares : 1);
    }
    this._refresh();
  },

  /* ---------- 教學提示（不說教：依情境挑一句） ---------- */
  _pickTip() {
    const T = STOCK_TIPS, M = Market.state(), s = STOCKS[this.sel];
    const rp = Market.riskProfile(), pos = Market.position(s.id), st = stockStats();
    if (rp.total > 1500 && Player.liquidMonths() < 1) return T.cashBuffer;
    if (rp.concentrated) return T.concentrate;
    if (rp.stockV > 0 && rp.etfV === 0) return T.noEtf;
    if (pos.shares > 0 && pos.pct <= -0.10) return T.loss;
    if (pos.shares > 0 && pos.pct >= 0.15) return T.gain;
    if (Market.newsAffecting(s).length) return T.news;
    if (st.trades >= 6 && st.fees + st.taxes >= 150) return T.manyTrades;
    return T.rotation[(M.updates + this.sel) % T.rotation.length];
  },

  _refresh() {
    this._upd = Market.state().updates;
    push(); textStyle(NORMAL); textSize(13);
    this.tipLines = UI.wrap(this._pickTip(), 396).slice(0, 2);
    pop();
  },

  /* ---------- update ---------- */
  update() {
    if (Market.state().updates !== this._upd) this._refresh();
    this.hoverRow = -1;
    if (!UI.hasModal()) {
      for (let i = 0; i < STOCKS.length; i++) {
        const y = 194 + i * 72;
        if (mouseX >= 34 && mouseX <= 454 && mouseY >= y && mouseY <= y + 66) { this.hoverRow = i; UI.hover = true; }
      }
    }
    const id = this._id();
    this.buyBtn.label = '買進 ' + this.qty + ' 股';
    this.sellBtn.label = '賣出 ' + this.qty + ' 股';
    this.buyBtn.tip = StockTrade.checkBuy(id, this.qty).reason;
    this.sellBtn.tip = StockTrade.checkSell(id, this.qty).reason;
  },

  _select(i) {
    if (i === this.sel) return;
    this.sel = i;
    this.qty = 1;
    this._refresh();
  },

  mousePressed(x, y) {
    if (UI.clickAll(this.ui, x, y)) return true;
    for (let i = 0; i < STOCKS.length; i++) {
      const ry = 194 + i * 72;
      if (x >= 34 && x <= 454 && y >= ry && y <= ry + 66) { this._select(i); return true; }
    }
    return false;
  },

  keyPressed(k, code) {
    if (code === UP_ARROW) this._select((this.sel + STOCKS.length - 1) % STOCKS.length);
    else if (code === DOWN_ARROW) this._select((this.sel + 1) % STOCKS.length);
  },

  /* ---------- draw ---------- */
  draw() {
    const C = CONFIG.COLORS, W = CONFIG.CANVAS_W;
    background('#e8f3ee');
    push();
    noStroke(); fill('#2e9e6b'); rect(0, CONFIG.HUD_H, W, 6);
    textAlign(LEFT, CENTER); textStyle(BOLD); textSize(24); fill(C.text);
    text('📈 模擬股市', 170, 82);
    textStyle(NORMAL); textSize(13); fill(C.textMuted);
    text('價格每週結算後更新・還有 ' + (CONFIG.DAYS_PER_WEEK - player.day + 1) + ' 天', 330, 83);
    pop();

    this._drawNews();
    this._drawList();
    this._drawDetail();
    UI.drawAll(this.ui);
  },

  _drawNews() {
    const C = CONFIG.COLORS, list = Market.state().news;
    UI.card(24, 106, 912, 44, 10);
    push();
    textAlign(LEFT, CENTER); textStyle(BOLD); textSize(13); fill(C.text);
    text('📰 本週消息', 40, 128);
    textStyle(NORMAL);
    if (!list.length) { fill(C.textMuted); text('目前沒有特別的消息，價格只是隨機漲跌。', 140, 128); }
    list.forEach((n, i) => {
      const y = list.length === 1 ? 128 : 117 + i * 21, up = n.bias > 0;
      textAlign(LEFT, CENTER); textSize(13);
      fill(up ? C.good : C.danger); textStyle(BOLD); text(up ? '▲' : '▼', 140, y);
      fill(C.text); textStyle(NORMAL); text((n.kind === 'rumor' ? '【傳聞】' : '') + n.headline, 158, y);
      fill(C.textMuted); textSize(12); textAlign(RIGHT, CENTER);
      text('影響：' + Market.targetLabel(n) + '・還剩 ' + n.weeksLeft + ' 週', 920, y);
    });
    pop();
  },

  _drawList() {
    const C = CONFIG.COLORS;
    UI.card(24, 156, 440, 424, 14);
    push(); textAlign(LEFT, CENTER); textStyle(BOLD); textSize(16); fill(C.text); text('📋 股票清單（點選查看，也可按 ↑ ↓）', 44, 177); pop();
    STOCKS.forEach((s, i) => this._drawRow(s, i));
    const p = Market.pnl();
    push();
    textAlign(LEFT, CENTER); textSize(13); textStyle(NORMAL); fill(C.textMuted);
    if (p.value > 0 || p.realized !== 0) {
      text('持股市值 ' + stkMoney(p.value), 44, 565);
      fill(stkCol(p.unrealized)); text('未實現 ' + stkSigned(p.unrealized), 190, 565);
      fill(stkCol(p.realized)); text('已實現 ' + stkSigned(p.realized), 320, 565);
    } else text('你還沒有持股。', 44, 565);
    pop();
  },

  _drawRow(s, i) {
    const C = CONFIG.COLORS, x = 34, y = 194 + i * 72, w = 420, h = 66;
    const sel = i === this.sel, hov = this.hoverRow === i;
    const chg = Market.change(s.id), pos = Market.position(s.id), px = Market.price(s.id);
    let nameW = 0;
    push();
    stroke(sel ? C.primary : '#d5dce6'); strokeWeight(sel ? 2.5 : 1);
    fill(sel ? '#eaf3ff' : (hov ? '#f6f9fe' : '#ffffff'));
    rect(x, y, w, h, 10);
    noStroke();
    fill(s.type === 'etf' ? '#e3f6ea' : '#fff2d9'); rect(x + 10, y + 11, 44, 44, 10);
    textAlign(CENTER, CENTER); textSize(26); fill(C.text); text(s.icon, x + 32, y + 34);
    textAlign(LEFT, CENTER); textStyle(BOLD); textSize(15); fill(C.text);
    text(s.name, x + 64, y + 21);
    nameW = textWidth(s.name);
    textStyle(NORMAL); textSize(12); fill(C.textMuted);
    text(s.id + '・' + STOCK_SECTORS[s.sector], x + 64, y + 46);
    if (pos.shares > 0) { fill(C.primary); text('持有 ' + pos.shares + ' 股', x + 64 + textWidth(s.id + '・' + STOCK_SECTORS[s.sector]) + 8, y + 46); }
    textAlign(RIGHT, CENTER); textStyle(BOLD); textSize(16); fill(C.text); text(stkPx(px), x + w - 12, y + 23);
    textSize(13); fill(stkCol(chg)); text(stkPct(chg), x + w - 12, y + 46);
    pop();
    const pw = stkPill(x + 64 + nameW + 8, y + 11, s.type === 'etf' ? 'ETF' : '個股', s.type === 'etf' ? '#e3f6ea' : '#fff1d6', s.type === 'etf' ? '#1f6b3d' : '#8a4b00');
    if (Market.newsAffecting(s).length) { push(); textSize(12); fill(C.text); textAlign(LEFT, CENTER); text('📰', x + 64 + nameW + 8 + pw + 4, y + 21); pop(); }
    const pts = Market.series(s.id, STOCK_RULES.chartWeeks);
    stkSpark(x + 236, y + 16, 70, 34, pts, pts[pts.length - 1] >= pts[0] ? C.good : C.danger);
  },

  _drawDetail() {
    const C = CONFIG.COLORS, s = STOCKS[this.sel], px = Market.price(s.id), chg = Market.change(s.id);
    const pos = Market.position(s.id), by = (stockStats().byStock[s.id]) || { realized: 0, fees: 0, trades: 0 };
    UI.card(480, 156, 456, 424, 14);

    // 標題列
    let tw = 0;
    push();
    textAlign(LEFT, CENTER); textStyle(BOLD); textSize(18); fill(C.text);
    const title = s.icon + ' ' + s.name;
    text(title, 496, 178); tw = textWidth(title);
    textStyle(NORMAL); textSize(12); fill(C.textMuted); textAlign(RIGHT, CENTER);
    text(s.id + '・' + STOCK_SECTORS[s.sector] + (s.type === 'etf' ? '・指數型 ETF' : '・個股'), 920, 178);
    pop();
    const rk = STK_RISK[s.riskLevel];
    stkPill(496 + tw + 8, 168, rk.label, rk.bg, rk.fg);

    // 價格列
    const up = Market.upProb(s);
    push();
    textAlign(LEFT, CENTER); textStyle(BOLD); textSize(28); fill(C.text);
    text(stkPx(px), 496, 212);
    const pw = textWidth(stkPx(px));
    textSize(15); fill(stkCol(chg)); text(stkPct(chg) + ' 較上週', 496 + pw + 10, 214);
    textAlign(RIGHT, CENTER); textStyle(BOLD); textSize(14); fill(C.text);
    text('本週結算上漲機率約 ' + Math.round(up.now * 100) + '%', 920, 204);
    textStyle(NORMAL); textSize(12); fill(up.hasNews ? '#b36b00' : C.textMuted);
    text(up.hasNews ? '（無消息時約 ' + Math.round(up.base * 100) + '%）' : '（目前沒有相關新聞）', 920, 222);
    pop();

    this._drawChart(496, 236, 424, 96, s, pos);

    // 持股資訊
    const rows = [
      [['持股', pos.shares ? pos.shares + ' 股' : '—', C.text],
       ['未實現損益', pos.shares ? stkSigned(Math.round(pos.unreal)) + '（' + stkPct(pos.pct) + '）' : '—', pos.shares ? stkCol(pos.unreal) : C.textMuted]],
      [['平均成本', pos.shares ? stkPx(pos.avg) : '—', C.text],
       ['已實現（此檔）', stkSigned(Math.round(by.realized)), stkCol(by.realized)]],
      [['目前市值', pos.shares ? stkMoney(Math.round(pos.value)) : '—', C.text],
       ['手續費＋稅（此檔）', stkMoney(by.fees), C.text]]
    ];
    push();
    textSize(13);
    rows.forEach((r, i) => {
      const y = 366 + i * 20;
      r.forEach((cell, k) => {
        const x0 = k === 0 ? 496 : 716;
        textAlign(LEFT, CENTER); textStyle(NORMAL); fill(C.textMuted); text(cell[0], x0, y);
        textAlign(RIGHT, CENTER); textStyle(BOLD); fill(cell[2]); text(cell[1], x0 + 204, y);
      });
    });
    pop();

    // 數量與試算
    const qb = StockTrade.quote(s.id, this.qty, 'buy'), qs = StockTrade.quote(s.id, this.qty, 'sell');
    push();
    stroke('#c5cedb'); strokeWeight(1.5); fill(255); rect(596, 424, 84, 30, 8);
    noStroke(); fill(C.text); textAlign(CENTER, CENTER); textStyle(BOLD); textSize(15); text(this.qty + ' 股', 638, 440);
    textAlign(LEFT, CENTER); textStyle(NORMAL); textSize(13); fill(C.textMuted);
    text('買進：' + stkMoney(qb.gross) + ' ＋手續費 ' + stkMoney(qb.fee) + ' ＝ ' + stkMoney(qb.total), 496, 466);
    text('賣出：' + stkMoney(qs.gross) + ' −手續費 ' + stkMoney(qs.fee) + ' −證交稅 ' + stkMoney(qs.tax) + ' ＝ ' + stkMoney(qs.net), 496, 482);
    textAlign(RIGHT, CENTER); fill(C.text); text('現金 ' + stkMoney(player.money), 920, 466);
    pop();

    // 教學提示
    push();
    noStroke(); fill('#fff7e0'); rect(496, 534, 424, 40, 10);
    fill('#6a5316'); textAlign(LEFT, TOP); textStyle(NORMAL); textSize(13);
    this.tipLines.forEach((l, i) => text(l, 508, 540 + i * 17));
    pop();
  },

  _drawChart(x, y, w, h, s, pos) {
    const C = CONFIG.COLORS, pts = Market.series(s.id, STOCK_RULES.chartWeeks), n = pts.length;
    let lo = Math.min.apply(null, pts), hi = Math.max.apply(null, pts);
    if (pos.shares > 0) { lo = Math.min(lo, pos.avg); hi = Math.max(hi, pos.avg); }
    const pad = (hi - lo) * 0.1 || 1;
    lo -= pad; hi += pad;
    const X = (i) => x + 14 + (w - 28) * i / Math.max(1, n - 1);
    const Y = (v) => y + h - 12 - (h - 24) * (v - lo) / (hi - lo);
    const upTrend = pts[n - 1] >= pts[0], col = upTrend ? C.good : C.danger;

    push();
    noStroke(); fill('#f4f7fb'); rect(x, y, w, h, 8);
    stroke('#e1e7ef'); strokeWeight(1);
    for (let g = 0; g < 3; g++) { const gy = y + 12 + (h - 24) * g / 2; line(x + 8, gy, x + w - 8, gy); }
    noStroke(); fill(C.textMuted); textSize(10); textAlign(LEFT, TOP); textStyle(NORMAL);
    text(hi.toFixed(1), x + 6, y + 2);
    textAlign(LEFT, BOTTOM); text(lo.toFixed(1), x + 6, y + h - 2);

    // 面積與折線
    fill(upTrend ? color(46, 158, 91, 40) : color(229, 83, 75, 40));
    beginShape();
    vertex(X(0), y + h - 12);
    for (let i = 0; i < n; i++) vertex(X(i), Y(pts[i]));
    vertex(X(n - 1), y + h - 12);
    endShape(CLOSE);
    noFill(); stroke(col); strokeWeight(2.5); strokeJoin(ROUND);
    beginShape(); for (let i = 0; i < n; i++) vertex(X(i), Y(pts[i])); endShape();

    // 平均成本線
    if (pos.shares > 0) {
      stroke('#b36b00'); strokeWeight(1.5);
      drawingContext.setLineDash([5, 4]);
      line(x + 10, Y(pos.avg), x + w - 10, Y(pos.avg));
      drawingContext.setLineDash([]);
      noStroke(); fill('#b36b00'); textSize(10); textAlign(RIGHT, BOTTOM);
      text('成本 ' + pos.avg.toFixed(2), x + w - 10, Y(pos.avg) - 1);
    }
    noStroke(); fill(col); circle(X(n - 1), Y(pts[n - 1]), 8);

    // 滑鼠指到的點
    if (!UI.hasModal() && mouseX >= x && mouseX <= x + w && mouseY >= y && mouseY <= y + h) {
      const idx = Math.max(0, Math.min(n - 1, Math.round((mouseX - (x + 14)) / ((w - 28) / Math.max(1, n - 1)))));
      const hx = X(idx), hy = Y(pts[idx]);
      stroke('#9aa4b2'); strokeWeight(1); line(hx, y + 6, hx, y + h - 6);
      noStroke(); fill(col); circle(hx, hy, 8);
      const ago = n - 1 - idx, label = (ago === 0 ? '本週' : ago + ' 週前') + '  ' + stkPx(pts[idx]);
      textSize(12); textStyle(BOLD);
      const tw = textWidth(label) + 16, tx = Math.max(x + 4, Math.min(x + w - tw - 4, hx - tw / 2)), ty = hy > y + 40 ? hy - 30 : hy + 10;
      fill(20, 30, 45, 232); rect(tx, ty, tw, 22, 6);
      fill(255); textAlign(CENTER, CENTER); text(label, tx + tw / 2, ty + 11.5);
    }
    pop();

    push();
    textSize(11); textStyle(NORMAL); fill(C.textMuted); textAlign(LEFT, CENTER);
    text((n - 1) + ' 週前', x + 4, y + h + 10);
    textAlign(CENTER, CENTER); text(Math.round((n - 1) / 2) + ' 週前', x + w / 2, y + h + 10);
    textAlign(RIGHT, CENTER); text('本週', x + w - 4, y + h + 10);
    pop();
  }
};

/* =====================================================================
 * 與其他檔案的整合
 * ===================================================================== */
// 島嶼地圖上的說明文字（map.js 的 TOWNS 還寫著舊的開盤時間）
if (typeof townById === 'function') {
  const t = townById('stockMarket');
  if (t) t.features = ['指數型 ETF 與 4 檔虛構個股', '價格每週結算後更新，偶爾有新聞'];
}

// 併入場景表：用真正的股市取代 map.js 裡「建置中」的 stockMarket
Object.assign(MapScenes, { stockMarket: StockScene });

// 等所有 script 載入完（DOMContentLoaded）再裝 DEBUG 與資料檢查，不受載入順序影響
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => Market.install());
else Market.install();

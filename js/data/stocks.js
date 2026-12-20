// ============================================================
// data/stocks.js — 模擬股市資料（SPEC 6.5 的 STOCKS / STOCK_NEWS，另加規則與教學提示）
// - 本檔只有資料，載入時不呼叫任何函式
// - 所有公司皆為虛構，只供遊戲學習，不是投資建議
// - 價格「每週結算時」更新一次（由 scenes/stock.js 的 Market.weeklyUpdate 處理）
//
// 價格模型（每週）：
//     報酬 r = drift + vol × ( z + 新聞偏向 )
//   z 是標準常態亂數；drift 是每週期望報酬；vol 是每週波動（標準差）。
//   「新聞偏向 bias」以標準差為單位：+0.8 代表這週比平常更容易漲，
//   所以新聞改變的是「漲跌的機率」，不是直接決定結果。
//   上漲機率 ≈ Φ(drift / vol + bias)，畫面上會顯示給玩家看。
//
// STOCKS 欄位：
//   id, name, icon, type('etf'|'stock'), sector, basePrice, drift, vol, riskLevel(1–3), desc
// STOCK_NEWS 欄位：
//   id, headline, kind('fact' 消息屬實機率高｜'rumor' 傳聞，常常不準), targets, bias(給玩家看到的方向與強度，單位 σ),
//   durationWeeks, weight, reliability(消息應驗的機率；沒應驗時實際走向會相反且較弱)
//   targets：{ all:true } 全市場｜{ sectors:[…] } 類股｜{ ids:[…] } 個股
// ============================================================

const STOCK_RULES = {
  warmupWeeks: 12,            // 開局先模擬 12 週歷史，讓走勢圖一開始就有資料
  historyMax: 80,             // 每檔最多保留幾週價格
  chartWeeks: 12,             // 走勢圖顯示近幾週
  weeklyLimit: 0.20,          // 單週漲跌幅上限 ±20%
  newsChancePerWeek: 0.60,    // 每週結算後出現新消息的機率
  newsMaxActive: 2,           // 同時最多幾則消息有效
  newsRepeatGapWeeks: 3,      // 同一則新聞至少隔幾週才會再出現
  biasCap: 2.0,               // 多則新聞疊加後，偏向的上限（單位 σ）
  etfSectorFactor: 0.3,       // ETF 受單一類股新聞的影響比例（全市場新聞為 1）
  misfireFactor: -0.6,        // 消息沒應驗時，實際偏向 = 公告偏向 × 此值
  fixedSeed: null             // 填數字＝每局股價都一樣；null＝每局隨機（同一局內仍可重現）
};

const STOCK_SECTORS = {
  index: '指數', tech: '科技', shipping: '航運', energy: '能源', food: '食品'
};

const STOCKS = [
  { id: 'ISL50', name: '島嶼50 指數 ETF', icon: '🏝️', type: 'etf', sector: 'index',
    basePrice: 50, drift: 0.0030, vol: 0.022, riskLevel: 1,
    desc: '追蹤島嶼上 50 家大型公司，一次分散持有；波動小，長期緩步向上。' },
  { id: 'CHIP', name: '晶芯科技', icon: '💾', type: 'stock', sector: 'tech',
    basePrice: 120, drift: 0.0040, vol: 0.090, riskLevel: 3,
    desc: '熱門的 AI 概念股，題材多、漲跌劇烈。（虛構公司）' },
  { id: 'WAVE', name: '浪潮航運', icon: '🚢', type: 'stock', sector: 'shipping',
    basePrice: 68, drift: 0.0030, vol: 0.080, riskLevel: 3,
    desc: '貨櫃航運公司，運價一變，股價跟著大起大落。（虛構公司）' },
  { id: 'GREN', name: '綠野能源', icon: '🌱', type: 'stock', sector: 'energy',
    basePrice: 85, drift: 0.0030, vol: 0.070, riskLevel: 2,
    desc: '太陽能與風力發電公司，受政策與補貼影響大。（虛構公司）' },
  { id: 'BITE', name: '島味食品', icon: '🍜', type: 'stock', sector: 'food',
    basePrice: 42, drift: 0.0025, vol: 0.050, riskLevel: 2,
    desc: '泡麵與冷凍食品大廠，生意穩定，但原物料漲價會吃掉獲利。（虛構公司）' }
];

const STOCK_NEWS = [
  { id: 'news_ai_boom', headline: 'AI 訂單大增，科技股受惠', kind: 'fact',
    targets: { sectors: ['tech'] }, bias: 0.8, durationWeeks: 2, weight: 5, reliability: 0.80 },
  { id: 'news_chip_glut', headline: '晶片庫存升高，科技股承壓', kind: 'fact',
    targets: { sectors: ['tech'] }, bias: -0.8, durationWeeks: 2, weight: 4, reliability: 0.80 },
  { id: 'news_recession', headline: '全球景氣疑慮升溫，股市普遍下挫', kind: 'fact',
    targets: { all: true }, bias: -0.9, durationWeeks: 2, weight: 4, reliability: 0.80 },
  { id: 'news_rally', headline: '景氣數據亮眼，資金回流股市', kind: 'fact',
    targets: { all: true }, bias: 0.7, durationWeeks: 2, weight: 4, reliability: 0.80 },
  { id: 'news_freight_up', headline: '貨櫃運價攀升，航運業接單滿載', kind: 'fact',
    targets: { sectors: ['shipping'] }, bias: 0.9, durationWeeks: 2, weight: 4, reliability: 0.80 },
  { id: 'news_port_strike', headline: '港口罷工，航運班表大亂', kind: 'fact',
    targets: { sectors: ['shipping'] }, bias: -0.8, durationWeeks: 1, weight: 3, reliability: 0.85 },
  { id: 'news_green_policy', headline: '政府加碼再生能源補貼', kind: 'fact',
    targets: { sectors: ['energy'] }, bias: 0.9, durationWeeks: 2, weight: 4, reliability: 0.80 },
  { id: 'news_subsidy_cut', headline: '能源補貼將縮減，業者擔憂獲利', kind: 'fact',
    targets: { sectors: ['energy'] }, bias: -0.8, durationWeeks: 2, weight: 3, reliability: 0.80 },
  { id: 'news_food_cost', headline: '原物料漲價，食品業成本升高', kind: 'fact',
    targets: { sectors: ['food'] }, bias: -0.8, durationWeeks: 2, weight: 4, reliability: 0.80 },
  { id: 'news_holiday_sales', headline: '連假消費旺，食品銷量創高', kind: 'fact',
    targets: { sectors: ['food'] }, bias: 0.7, durationWeeks: 1, weight: 3, reliability: 0.85 },
  { id: 'news_gren_earnings', headline: '綠野能源財報優於預期', kind: 'fact',
    targets: { ids: ['GREN'] }, bias: 1.0, durationWeeks: 2, weight: 3, reliability: 0.85 },
  { id: 'news_bite_scandal', headline: '島味食品爆出食安風波', kind: 'fact',
    targets: { ids: ['BITE'] }, bias: -1.2, durationWeeks: 2, weight: 2, reliability: 0.90 },
  { id: 'rumor_chip_order', headline: '傳聞：晶芯科技將拿下大單（未證實）', kind: 'rumor',
    targets: { ids: ['CHIP'] }, bias: 1.0, durationWeeks: 1, weight: 3, reliability: 0.50 },
  { id: 'rumor_wave_cut', headline: '網路傳言：浪潮航運將減資（未證實）', kind: 'rumor',
    targets: { ids: ['WAVE'] }, bias: -1.0, durationWeeks: 1, weight: 3, reliability: 0.50 }
];

// 教學提示：不說教，只在情境符合時輕輕提醒（每則請控制在約 56 字以內，畫面最多顯示兩行）
const STOCK_TIPS = {
  cashBuffer: '💡 預備金還不夠時，股價一跌可能被迫賣在低點。先備好 3 個月的固定支出，再用閒錢投資。',
  concentrate: '💡 一檔個股就占了大部分資金，它下跌時整體會很受傷。搭配 ETF 或多檔，可以分散風險。',
  noEtf: '💡 ETF 一次持有一籃子公司，波動比個股小，常被當作投資組合的核心。',
  news: '💡 新聞只代表「比較可能」漲或跌，不保證結果；傳聞更要打折看。',
  loss: '💡 帳面下跌還沒有實現。可以回頭想想：當初買進的理由還在嗎？',
  gain: '💡 賺到的可以分批賣出，不用追求賣在最高點。',
  manyTrades: '💡 進出越頻繁，手續費和證交稅越多，會一點一點吃掉報酬。',
  rotation: [
    '💡 短期漲跌很正常，投資要看長期，不用被一週的波動嚇到。',
    '💡 個股漲得快、跌得也快；ETF 的起伏比較平穩。',
    '💡 只用長期用不到的閒錢投資，生活費不要拿來冒險。',
    '💡 先搞懂這家公司靠什麼賺錢，再決定要不要買。',
    '💡 不確定時，可以小額分批買進，不必一次押上全部。'
  ]
};

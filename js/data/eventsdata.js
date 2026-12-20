// ============================================================
// data/events.js — 突發事件資料（SPEC 6.4 的 EVENTS；詐騙類 fraud 留到 Step 7B）
// - 本檔只有資料（可含 condition / cost 等函式，但載入時不呼叫任何函式）
// - 事件欄位：
//     id, name, icon, type(accident|windfall|social|health|bill|pet), text,
//     trigger{ scene('any'|id|[id…]), minWeek, weight, cooldownWeeks, once }，weight=0 代表只會由 followUp 連鎖觸發
//     condition(p)：回傳 false 就不會出現
//     roll：[{ var, options:[{v,p}] }]，觸發時抽出變數，文字可用 {var}、{varF}（千分位）
//     immediate：{ loseCash:{ pct, max } } 事件一開始就發生（例如掉錢包）
//     typicalCost：（選用）用來判斷「預備金夠不夠」的金額；沒填就取選項中最高費用
//     lesson：學習重點，字串，或 { emergency, cash, debt, default } 依付款方式不同
//     choices：2–3 個選項
// - 選項欄位：
//     label（按鈕字，≤ 5 字）、desc（一句說明，顯示在選單上）
//     cost（數字或 (p, ctx)=>數字）、kind(need|want|mixed)、category（統計用分類）
//     payMethods：['cash','emergency','card','installment','loan']（沒列的付款方式不會出現）
//     installment：{ months, feeRate } 商家分期方案（沒填用 EVENT_RULES.installmentDefault）
//     gain（數字／變數名稱）、gainTo：'cash'|'savings'|'emergency'|'split'|'card'
//     arrears：選「先欠著」時記入欠繳的金額（含罰金）
//     effects：{ energy, mood, academics, ap, social, petHappiness, rentDelta, loseItem }
//     effectsByMethod：依付款方式額外增減，key = emergency|cash|card|installment|loan|arrears|none|debt
//     result：字串，或依付款方式的物件（emergency|cash|card|installment|loan|arrears|debt|default）
//     special：'adoptPet'；followUp：{ id, afterWeeks }；condition(p, ctx)；lesson：覆蓋事件的學習重點
// ============================================================

const EVENT_RULES = {
  chancePerScene: null,          // null → 使用 CONFIG.HARD.EVENT_CHANCE_PER_SCENE（25%）
  maxPerWeek: null,              // null → 使用 CONFIG.HARD.EVENT_MAX_PER_WEEK（2）
  maxPerDay: 1,                  // 同一天最多 1 件
  minSceneGap: 2,                // 兩件事件之間，至少隔幾次切換場景
  typeCooldownWeeks: 2,          // 同一類型（type）事件至少隔幾週才會再出現
  newWeekPendingChance: 0.5,     // 每週第 1 天（週結算後）預先排入一件事件的機率
  dailyPendingChance: 0.12,      // 其他日子預先排入的機率
  pendingExpireWeeks: 2,         // 預先排入的事件超過幾週沒觸發就作廢
  armDelayFrames: 24,            // 進入場景後，等幾影格才彈出事件（讓畫面先出現）
  armTimeoutFrames: 1800,        // 等不到空檔（一直有對話框）就放棄這次
  excludeScenes: ['title', 'ending', 'weeklyReport'],
  maxDebtRatio: 0.5,             // 每月分期／借款還款總額上限 = 生活費 × 此比例（親友借款不受限）

  installmentDefault: { months: 6, feeRate: 0.05 },
  loanPlans: {
    friend: { key: 'friend', short: '向親友借', label: '向親友借', months: 3, feeRate: 0, mood: -3,
              maxAmount: 10000, exemptRatio: true, note: '免利息，但要向人開口，心理有負擔' },
    credit: { key: 'credit', short: '小額信貸', label: '小額信貸', months: 12, feeRate: 0.12, mood: -2,
              maxAmount: 60000, note: '分 12 期，利息不低' }
  },

  // 付款方式本身造成的心情變化（借錢、刷卡會讓人有壓力；預備金與現金沒有）
  methodMood: { cash: 0, emergency: 0, card: -2, installment: -1, arrears: -6, none: 0 },

  typeLabel: { accident: '意外', health: '健康', bill: '帳單', windfall: '意外之財', social: '社交', pet: '寵物' }
};

const EVENTS = [
  /* ═════════════ 意外（accident）═════════════ */
  { id: 'phone_broken', name: '手機摔壞了', icon: '📱', type: 'accident',
    trigger: { scene: 'any', minWeek: 2, weight: 10, cooldownWeeks: 6, once: false },
    condition: (p) => true,
    text: '手機從桌上滑落，螢幕摔出一片裂痕，觸控時好時壞。',
    typicalCost: 3500,
    choices: [
      { label: '送修', desc: '換螢幕，花一次小錢解決', cost: 3500, kind: 'need', category: 'repair',
        payMethods: ['cash', 'emergency', 'card', 'installment', 'loan'], installment: { months: 3, feeRate: 0.03 },
        result: {
          emergency: '你從預備金拿出錢送修，隔天就拿回修好的手機，生活完全沒受影響。',
          cash: '用手邊的錢付了維修費，手機修好了，只是荷包少了一塊。',
          debt: '手機修好了，但維修費是借來的，接下來每個月都得記得還款，心裡有點沉重。',
          arrears: '手機修好了，但錢不夠，維修費變成欠繳，下個月初要優先補繳。',
          default: '手機修好了。' } },
      { label: '買新機', desc: '一次換新，但價格不便宜', cost: 12000, kind: 'want', category: 'tech',
        payMethods: ['cash', 'card', 'installment'], installment: { months: 12, feeRate: 0.06 },
        effects: { mood: 5 },
        result: '新手機拿到手心情很好，不過這個問題原本只需要 3,500 元就能解決。',
        lesson: '分期讓每月負擔看起來很小，但「想要」的升級會讓總支出暴增，先問自己：修一修就夠用了嗎？' },
      { label: '先用裂的', desc: '不花錢，但每天都不方便', cost: 0,
        effects: { mood: -8, academics: -2 },
        result: '每次滑手機都怕割到手，找資料、收通知也常常出錯，這週過得很煩躁。',
        lesson: '省下眼前的小錢，常常要用時間與心情付出代價。' }
    ],
    lesson: { emergency: '意外支出出現時，預備金讓你不用借錢就能解決問題，用完記得補回來。',
              default: '沒有預備金時，一個小意外就可能變成債務；先存下 3 個月的固定支出。' },
    tags: ['emergency'] },

  { id: 'laptop_crash', name: '筆電當機', icon: '💻', type: 'accident',
    trigger: { scene: 'any', minWeek: 3, weight: 7, cooldownWeeks: 8, once: false },
    text: '趕報告的前一晚，筆電突然藍屏，檔案還沒備份。',
    typicalCost: 2800,
    choices: [
      { label: '送修', desc: '重灌系統、救回檔案', cost: 2800, kind: 'need', category: 'repair',
        payMethods: ['cash', 'emergency', 'card', 'installment', 'loan'], installment: { months: 3, feeRate: 0.03 },
        effects: { academics: -1 },
        result: { emergency: '預備金馬上派上用場，電腦修好、檔案救回，報告準時交出去。',
                  cash: '用現金付了維修費，電腦修好，報告只晚了一天。',
                  debt: '電腦修好了，但維修費是借來的，你在報告和還款之間兩頭煩惱。',
                  default: '電腦修好了。' } },
      { label: '買二手機', desc: '花大錢換台堪用的二手機', cost: 9000, kind: 'mixed', category: 'tech',
        payMethods: ['cash', 'card', 'installment'], installment: { months: 12, feeRate: 0.06 },
        effects: { mood: 2 },
        result: '新的二手筆電效能不錯，但這筆錢遠超過維修費。' },
      { label: '借電腦寫', desc: '去圖書館排隊借電腦', cost: 0,
        effects: { energy: -10, academics: -3, mood: -4 },
        result: '在圖書館熬到閉館才寫完，隔天整個人沒精神。',
        lesson: '重要的檔案要備份；沒錢時，時間與體力就是你付出的代價。' }
    ],
    lesson: { emergency: '有預備金才能在「壞掉的東西」出現時立刻處理，不用拿學業冒險。',
              default: '重要檔案要備份，再把預備金存起來，才能從容面對突發狀況。' },
    tags: ['emergency'] },

  { id: 'commute_accident', name: '通勤擦撞', icon: '🚑', type: 'accident',
    trigger: { scene: 'any', minWeek: 3, weight: 6, cooldownWeeks: 8, once: false },
    condition: (p) => ['bike', 'scooter', 'car'].indexOf(p.monthlyFixed.commuteMode) >= 0,
    text: '路口轉彎時被別的車擦撞，人沒有大礙，但手肘受傷、車也壞了。',
    typicalCost: 4000,
    choices: [
      { label: '掛急診修車', desc: '完整檢查，車子也一併送修', cost: 4000, kind: 'need', category: 'medical',
        payMethods: ['cash', 'emergency', 'card', 'installment', 'loan'], installment: { months: 6, feeRate: 0.04 },
        effects: { mood: -4, energy: -5 },
        result: { emergency: '你有預備金，馬上處理傷口、把車送修，休息兩天就恢復了。',
                  cash: '用手邊的錢處理好傷口與車子，雖然心疼，但很快恢復。',
                  debt: '傷口處理好了，但醫藥費與修車費都靠借貸，接下來幾個月要省著用。',
                  default: '傷口與車子都處理好了。' } },
      { label: '簡單處理', desc: '只買藥擦擦，車先不修', cost: 800, kind: 'need', category: 'medical',
        payMethods: ['cash', 'card'],
        effects: { mood: -8, energy: -12 },
        result: '傷口反覆發炎，車子也騎得很不安心，整週都不舒服。' },
      { label: '都不處理', desc: '省下全部花費，硬撐', cost: 0,
        effects: { mood: -10, energy: -20, academics: -3 },
        result: '手臂痛得睡不著，隔天上課完全無法專心。',
        lesson: '沒有預備金時，人常常「不敢」處理問題，結果代價更大。' }
    ],
    lesson: { emergency: '騎車通勤難免有意外，預備金讓你「敢」好好處理傷口。',
              default: '小事拖成大事常常更花錢，預備金的價值就是讓你不必在健康與錢之間二選一。' },
    tags: ['emergency'] },

  { id: 'wallet_lost', name: '錢包不見了', icon: '👛', type: 'accident',
    trigger: { scene: 'any', minWeek: 2, weight: 5, cooldownWeeks: 10, once: false },
    immediate: { loseCash: { pct: 0.25, max: 2000 } },
    text: '回到家才發現錢包不見了，裡面有學生證和提款卡，{lostText}。',
    typicalCost: 600,
    choices: [
      { label: '掛失補辦', desc: '補辦證件與提款卡', cost: 600, kind: 'need', category: 'other',
        payMethods: ['cash', 'emergency', 'card'],
        effects: { mood: -2 },
        result: { emergency: '你馬上掛失並補辦證件，沒有任何後續麻煩。',
                  default: '掛失補辦花了一點時間和錢，但帳戶安全保住了。' } },
      { label: '先拖著', desc: '省下補辦費，再說吧', cost: 0,
        effects: { mood: -4, academics: -1, ap: -1 },
        result: '少了學生證，什麼事都不方便，還一直擔心有人盜刷。',
        lesson: '遺失提款卡要立刻掛失，拖延的風險比補辦費高得多。' }
    ],
    lesson: '隨身帶的現金不要太多，證件遺失要立刻掛失；放在活存的錢才不會跟著錢包一起不見。',
    tags: ['emergency'] },

  { id: 'scooter_repair', name: '機車拋錨', icon: '🛵', type: 'accident',
    trigger: { scene: 'any', minWeek: 3, weight: 6, cooldownWeeks: 8, once: false },
    condition: (p) => Player.hasVehicle(['motor']),
    text: '機車騎到一半熄火，拖去車行才知道是皮帶斷了。',
    typicalCost: 4500,
    choices: [
      { label: '原廠維修', desc: '換新零件，保固半年', cost: 4500, kind: 'need', category: 'repair',
        payMethods: ['cash', 'emergency', 'card', 'installment', 'loan'], installment: { months: 6, feeRate: 0.04 },
        result: { emergency: '預備金讓你當天就修好車，外送與通勤都沒有中斷。',
                  debt: '車修好了，但維修費是借的，要靠之後的打工收入慢慢還。',
                  default: '車修好了，繼續上路。' } },
      { label: '二手零件', desc: '便宜一半，但保固短', cost: 2200, kind: 'need', category: 'repair',
        payMethods: ['cash', 'card'],
        effects: { mood: -2 },
        result: '省了錢，但騎起來總覺得聲音怪怪的。' },
      { label: '搭公車一週', desc: '不花錢，但通勤很累', cost: 0,
        effects: { mood: -4, energy: -6, ap: -1 },
        result: '這週每天擠公車、轉車，時間全浪費在路上。',
        lesson: '交通工具壞掉也是常見的突發支出，要算進預備金裡。' }
    ],
    lesson: { emergency: '有車就要有「維修預備金」，才不會因為車壞了連打工都去不了。',
              default: '車子的成本不只購買價，保養與維修都要事先準備。' },
    tags: ['emergency'] },

  { id: 'bike_stolen', name: '腳踏車被偷', icon: '🚲', type: 'accident',
    trigger: { scene: 'any', minWeek: 3, weight: 4, cooldownWeeks: 12, once: true },
    condition: (p) => (p.inventory.bike_basic || 0) > 0,
    text: '下課走到停車格，發現你的腳踏車不見了，只剩一截斷掉的鎖。',
    choices: [
      { label: '重新買一台', desc: '一次買斷，免月費', cost: 3500, kind: 'mixed', category: 'transport',
        payMethods: ['cash', 'card', 'installment'], installment: { months: 6, feeRate: 0.03 },
        effects: { mood: -2 },
        result: '買了一台新的，這次你記得加了一把好鎖。' },
      { label: '不買了', desc: '通勤改回步行', cost: 0,
        effects: { mood: -3, loseItem: 'bike_basic' },
        result: '你決定不再買車，之後跨鎮只能走路，通勤也會花更多時間。',
        lesson: '省錢的決定要想清楚代價：行動點與體力也是成本。' }
    ],
    lesson: '貴重物品要加強防護，意外損失的錢，常常是平常保養與預防花費的好幾倍。',
    tags: ['emergency'] },

  { id: 'glasses_broken', name: '眼鏡壓斷了', icon: '👓', type: 'accident',
    trigger: { scene: 'any', minWeek: 2, weight: 7, cooldownWeeks: 10, once: false },
    text: '眼鏡被你不小心壓斷了鏡腳，沒戴根本看不清黑板。',
    typicalCost: 2000,
    choices: [
      { label: '配新眼鏡', desc: '重新驗光、配新鏡片', cost: 2000, kind: 'need', category: 'medical',
        payMethods: ['cash', 'emergency', 'card', 'installment'], installment: { months: 3, feeRate: 0.03 },
        result: { emergency: '你用預備金配了新眼鏡，視線清晰、學習也不受影響。',
                  debt: '新眼鏡配好了，但是靠刷卡或借貸，下個月記得準時還。',
                  default: '新眼鏡配好了，世界又清楚了。' } },
      { label: '修鏡架', desc: '換鏡腳，便宜但撐不久', cost: 400, kind: 'need', category: 'medical',
        payMethods: ['cash', 'card'],
        effects: { mood: -1 },
        result: '用最便宜的方式修好，希望可以撐到學期結束。' },
      { label: '先不戴', desc: '省錢，但看不清楚', cost: 0,
        effects: { academics: -3, mood: -3, energy: -4 },
        result: '上課看不清楚、頭痛，學習效率大打折扣。',
        lesson: '健康與學習的基本需求，不應該用「省錢」來交換。' }
    ],
    lesson: { emergency: '預備金專門處理「不得不花」的必要支出，這就是它的價值。',
              default: '必要的支出不要硬省，但可以比價、找平價方案。' },
    tags: ['emergency'] },

  /* ═════════════ 健康（health）═════════════ */
  { id: 'sick_flu', name: '重感冒發燒', icon: '🤒', type: 'health',
    trigger: { scene: 'any', minWeek: 2, weight: 12, cooldownWeeks: 4, once: false },
    text: '連續熬夜加上天氣變冷，你燒到 38.5 度，喉嚨痛到吞口水都難受。',
    typicalCost: 1200,
    choices: [
      { label: '看醫生', desc: '掛號、檢查、拿藥', cost: 1200, kind: 'need', category: 'medical',
        payMethods: ['cash', 'emergency', 'card', 'installment', 'loan'], installment: { months: 3, feeRate: 0.03 },
        effects: { energy: 5, mood: -1 },
        result: { emergency: '你有預備金，馬上去看醫生，吃藥休息兩天就退燒，很快恢復狀態。',
                  cash: '用手邊的錢看了醫生，吃藥休息後退燒了。',
                  debt: '雖然看了醫生，但醫藥費靠借貸或刷卡，病好了還得想辦法還錢。',
                  default: '看了醫生，病情好轉。' } },
      { label: '買成藥', desc: '自己撐，便宜但好得慢', cost: 300, kind: 'need', category: 'medical',
        payMethods: ['cash', 'card'],
        effects: { energy: -8, mood: -3, academics: -1 },
        result: '症狀拖了一週才緩解，上課也一直昏昏沉沉。' },
      { label: '硬撐', desc: '不花錢，賭運氣', cost: 0,
        effects: { energy: -20, academics: -4, mood: -6, ap: -1 },
        result: '燒了三天才退，體力、成績與心情都受重創。',
        lesson: '捨不得花小錢看病，常常最後花更多時間與體力。' }
    ],
    lesson: { emergency: '生病是最典型的預備金情境：有備而來，才能毫不猶豫地就醫。',
              default: '沒有預備金時，人會不敢看病；健康是最不該省的支出。' },
    tags: ['emergency'] },

  { id: 'dental_pain', name: '蛀牙發作', icon: '🦷', type: 'health',
    trigger: { scene: 'any', minWeek: 3, weight: 6, cooldownWeeks: 10, once: false },
    text: '最近咬到冰的就痠痛，牙醫說有顆牙蛀得不淺，建議盡快治療。',
    typicalCost: 2500,
    choices: [
      { label: '馬上治療', desc: '補牙處理，一勞永逸', cost: 2500, kind: 'need', category: 'medical',
        payMethods: ['cash', 'emergency', 'card', 'installment', 'loan'], installment: { months: 3, feeRate: 0.03 },
        effects: { mood: 1 },
        result: { emergency: '預備金讓你放心治療，不用忍痛，也避免了日後的大麻煩。',
                  debt: '牙齒治好了，但帳單靠借貸支付，要記得每月還款。',
                  default: '牙齒治好了，不用再擔心。' } },
      { label: '吃止痛藥', desc: '先拖著，之後再說', cost: 200, kind: 'need', category: 'medical',
        payMethods: ['cash', 'card'],
        effects: { mood: -3, energy: -4 },
        followUp: { id: 'dental_worse', afterWeeks: 3 },
        result: '止痛藥暫時壓住疼痛，你告訴自己「下個月再去」…',
        lesson: '小毛病不處理，可能在幾週後以更貴的方式回來。' }
    ],
    lesson: { emergency: '健康問題越早處理越便宜，預備金讓你不用猶豫。',
              default: '拖延就醫是省不了錢的，沒預備金才更要早點準備。' },
    tags: ['emergency'] },

  { id: 'dental_worse', name: '蛀牙發炎了', icon: '😖', type: 'health',
    trigger: { scene: 'any', weight: 0, cooldownWeeks: 0, once: false },
    text: '拖了幾週的蛀牙發炎了，現在需要根管治療，痛到整晚睡不著。',
    typicalCost: 7000,
    choices: [
      { label: '根管治療', desc: '完整治療，費用不低', cost: 7000, kind: 'need', category: 'medical',
        payMethods: ['cash', 'emergency', 'card', 'installment', 'loan'], installment: { months: 6, feeRate: 0.05 },
        effects: { mood: -3, energy: -8 },
        result: { emergency: '雖然費用不低，但預備金撐住了，你不用借錢就把牙齒救回來。',
                  debt: '治療完成，但 7,000 元靠借貸或分期，接下來好幾個月都有還款壓力。',
                  default: '根管治療完成，終於不痛了。' } },
      { label: '先掛急診', desc: '只止痛消炎，問題還在', cost: 1500, kind: 'need', category: 'medical',
        payMethods: ['cash', 'card'],
        effects: { energy: -12, mood: -8, academics: -3 },
        followUp: { id: 'dental_worse', afterWeeks: 2 },
        result: '痛暫時緩解了，但醫生說根本問題還沒處理，遲早還要回診。' }
    ],
    lesson: '小病拖成大病，花的錢常常是當初的好幾倍，預防和及早處理最划算。',
    tags: ['emergency'] },

  { id: 'food_poison', name: '吃壞肚子', icon: '🤢', type: 'health',
    trigger: { scene: 'any', minWeek: 2, weight: 6, cooldownWeeks: 6, once: false },
    text: '昨晚的宵夜好像不太新鮮，半夜開始上吐下瀉，整個人虛脫。',
    typicalCost: 1800,
    choices: [
      { label: '掛急診', desc: '打點滴、檢查', cost: 1800, kind: 'need', category: 'medical',
        payMethods: ['cash', 'emergency', 'card', 'installment'], installment: { months: 3, feeRate: 0.03 },
        effects: { energy: 3 },
        result: { emergency: '預備金支付了急診費用，你很快就恢復精神，沒有影響課業。',
                  debt: '急診處理好了，但花費靠借貸，你開始後悔昨天的宵夜。',
                  default: '急診處理後好多了。' } },
      { label: '買藥休息', desc: '藥局買藥，在家躺著', cost: 300, kind: 'need', category: 'medical',
        payMethods: ['cash', 'card'],
        effects: { energy: -8, ap: -1, mood: -2 },
        result: '在家躺了一整天才慢慢恢復。' },
      { label: '硬撐', desc: '不花錢，也不休息', cost: 0,
        effects: { energy: -22, mood: -5, academics: -3 },
        result: '虛弱地撐著上課，結果整天都在昏沉中度過。' }
    ],
    lesson: { emergency: '食物中毒、急診這類突發支出，正是預備金存在的理由。',
              default: '突發的醫療費很難預測，所以才需要提前存好預備金。' },
    tags: ['emergency'] },

  { id: 'sport_injury', name: '運動扭傷', icon: '🤕', type: 'health',
    trigger: { scene: 'any', minWeek: 3, weight: 5, cooldownWeeks: 8, once: false },
    condition: (p) => (p.weekly.exerciseCount || 0) >= 1,
    text: '在操場運動時扭到腳踝，馬上腫了一大塊，走路都會痛。',
    typicalCost: 2000,
    choices: [
      { label: '看骨科復健', desc: '照 X 光、安排復健', cost: 2000, kind: 'need', category: 'medical',
        payMethods: ['cash', 'emergency', 'card', 'installment'], installment: { months: 3, feeRate: 0.03 },
        effects: { energy: -3, mood: 1 },
        result: { emergency: '預備金支付了復健費用，很快就能正常走路，也不用擔心留下後遺症。',
                  debt: '復健費用是靠借貸，雖然腳好了，荷包也瘦了。',
                  default: '復健幾次後腳踝好多了。' } },
      { label: '冰敷休息', desc: '買冰敷袋，在家靜養', cost: 150, kind: 'need', category: 'medical',
        payMethods: ['cash', 'card'],
        effects: { energy: -6, mood: -2, ap: -1 },
        result: '休息了幾天，但腳踝還是時不時隱隱作痛。' },
      { label: '照常活動', desc: '假裝沒事', cost: 0,
        effects: { energy: -12, mood: -5 },
        result: '傷勢拖了好久都沒好，連走路都小心翼翼。',
        lesson: '運動傷害不要硬撐，及早處理才能避免更大的問題。' }
    ],
    lesson: '運動是好習慣，但受傷時也要有錢能處理；預備金讓你可以安心保持健康。',
    tags: ['emergency'] },

  /* ═════════════ 帳單（bill）═════════════ */
  { id: 'electric_bill', name: '電費帳單暴增', icon: '⚡', type: 'bill',
    trigger: { scene: 'any', minWeek: 3, weight: 9, cooldownWeeks: 8, once: false },
    text: '這個月天氣太熱，冷氣開個不停，電費帳單一口氣漲到 1,800 元。',
    typicalCost: 1800,
    choices: [
      { label: '全額繳清', desc: '一次付清，不留尾巴', cost: 1800, kind: 'need', category: 'utilities',
        payMethods: ['cash', 'emergency', 'card'],
        result: { emergency: '預備金幫你付清了帳單，你有餘裕處理這種小意外。',
                  cash: '用現金繳清，雖然心痛但沒有負債。',
                  card: '你刷卡繳了電費，記得下期帳單要全額繳清，才不會被收利息。',
                  default: '電費繳清了。' } },
      { label: '分期繳', desc: '分 3 期，要多付手續費', cost: 1800, kind: 'need', category: 'utilities',
        payMethods: ['installment'], installment: { months: 3, feeRate: 0.02 },
        result: '帳單變成每月小額扣款，但總共多付了手續費，也多了一筆固定支出。' },
      { label: '先欠著', desc: '先不繳，被加收滯納金', cost: 0, arrears: 1800,
        effects: { mood: -4 },
        result: '帳單被加收滯納金，連同欠款會在下次月初優先補繳；連續欠繳會有破產風險。',
        lesson: '欠繳會被加罰金，而且連續欠繳會讓你破產，千萬不要拖延必要的帳單。' }
    ],
    lesson: { emergency: '水電這種必要支出，預備金可以讓你準時繳清、不被罰。',
              default: '先把必要帳單繳清，分期或借錢只是延後痛苦，欠繳更是最糟的選擇。' },
    tags: ['emergency'] },

  { id: 'textbook_fee', name: '教材與列印費', icon: '📚', type: 'bill',
    trigger: { scene: 'any', minWeek: 2, weight: 8, cooldownWeeks: 8, once: false },
    text: '這學期的專題要買指定教材，還要影印大量資料，費用比預期高。',
    typicalCost: 1200,
    choices: [
      { label: '買全新的', desc: '品質最好，最貴', cost: 1200, kind: 'need', category: 'study',
        payMethods: ['cash', 'card'],
        effects: { academics: 2 },
        result: '新書讀起來很順，學習效果也不錯。' },
      { label: '買二手書', desc: '便宜一半，內容一樣', cost: 600, kind: 'need', category: 'study',
        payMethods: ['cash', 'card'],
        effects: { academics: 1 },
        result: '二手書有點舊，但重點都在，還省下一半的錢。' },
      { label: '借同學的', desc: '省錢，但不方便', cost: 0,
        effects: { academics: -1, mood: -1 },
        result: '要配合同學時間，讀書計畫被打亂，有點不方便。' }
    ],
    lesson: '「需要」與「想要」之間有很多省錢的選項，比價、二手與借閱都是聰明的做法。' },

  { id: 'rent_up', name: '房東要漲租金', icon: '🏠', type: 'bill',
    trigger: { scene: 'any', minWeek: 5, weight: 5, cooldownWeeks: 20, once: true },
    condition: (p) => (p.monthlyFixed.rent || 0) > 0,
    text: '房東通知下個月起房租調漲 500 元，不接受就得搬家。',
    typicalCost: 3000,
    choices: [
      { label: '接受漲價', desc: '每月房租永久 +500', cost: 0,
        effects: { rentDelta: 500, mood: -2 },
        result: '房租變貴了，每個月固定支出都多了一筆，你得更用心規劃預算。',
        lesson: '固定支出是長期的負擔，調漲幾百元，一個學期就多了好幾千。' },
      { label: '找室友分租', desc: '房租不變，但要共享空間', cost: 0,
        effects: { mood: -5, energy: -3 },
        result: '房租沒變，但生活空間少了隱私，要花時間磨合。',
        lesson: '省錢常常要用生活品質或人際關係來交換。' },
      { label: '搬到別處', desc: '付搬家費，找同價位的房子', cost: 3000, kind: 'need', category: 'housing',
        payMethods: ['cash', 'emergency', 'card'],
        effects: { energy: -10, ap: -2, mood: -3 },
        result: { emergency: '你用預備金付了搬家費，換到同價位的新房子，房租不用再漲。',
                  default: '搬家雖然累，但房租保住了。' } }
    ],
    lesson: { emergency: '搬家押金與搬運費是常見的生活預備支出，有預備金才有選擇的自由。',
              default: '簽約前先算清整學期的總支出，固定費用越低，越有彈性。' },
    tags: ['emergency'] },

  { id: 'subscription_renew', name: '訂閱自動續約', icon: '📺', type: 'bill',
    trigger: { scene: 'any', minWeek: 2, weight: 7, cooldownWeeks: 10, once: false },
    text: '影音平台通知：年費 990 元即將自動續約，但你這學期其實很少看。',
    choices: [
      { label: '繼續訂閱', desc: '想看就續，總是有點用', cost: 990, kind: 'want', category: 'entertainment',
        payMethods: ['cash', 'card'],
        effects: { mood: 2 },
        result: '續約了，不過你其實一個月只打開一兩次。' },
      { label: '學生共享', desc: '跟同學合租，分攤費用', cost: 400, kind: 'mixed', category: 'entertainment',
        payMethods: ['cash', 'card'],
        effects: { mood: 2, social: 1 },
        result: '大家一起分攤，還順便約好一起追劇。' },
      { label: '取消訂閱', desc: '不花錢，少一個享受', cost: 0,
        effects: { mood: -1 },
        result: '少了一個娛樂，但你的固定支出又更輕了一點。' }
    ],
    lesson: '訂閱制很容易被忽略，定期檢查固定支出，把用不到的服務刪掉。' },

  { id: 'roommate_split', name: '室友分攤公共費用', icon: '🧾', type: 'bill',
    trigger: { scene: 'any', minWeek: 3, weight: 6, cooldownWeeks: 8, once: false },
    condition: (p) => (p.monthlyFixed.rent || 0) > 0,
    text: '室友把網路、瓦斯和公用清潔用品一起結帳，你要分攤 700 元。',
    typicalCost: 700,
    choices: [
      { label: '平均分攤', desc: '乾脆付錢，避免爭執', cost: 700, kind: 'need', category: 'utilities',
        payMethods: ['cash', 'emergency', 'card'],
        result: { emergency: '你用預備金付了公共費用，關係維持得很好。',
                  default: '你按時付清分攤，室友也很高興。' } },
      { label: '拆帳細算', desc: '只付自己用的部分', cost: 400, kind: 'need', category: 'utilities',
        payMethods: ['cash', 'card'],
        effects: { mood: -3 },
        result: '你省了 300 元，但氣氛有點尷尬。' },
      { label: '拖延不付', desc: '先欠著，之後再說', cost: 0, arrears: 700,
        effects: { mood: -5 },
        result: '室友開始催你，你的欠款也被記上，下次月初要優先補繳。',
        lesson: '拖延不會讓錢消失，只會讓罰金和人際壓力一起累積。' }
    ],
    lesson: '合租的共同費用要按時繳，信用與人際關係都很值錢。' },

  /* ═════════════ 意外之財（windfall）═════════════ */
  { id: 'invoice_win', name: '發票中獎了！', icon: '🧾', type: 'windfall',
    trigger: { scene: 'any', minWeek: 2, weight: 8, cooldownWeeks: 5, once: false },
    roll: [{ var: 'amount', options: [{ v: 200, p: 0.55 }, { v: 1000, p: 0.3 }, { v: 4000, p: 0.12 }, { v: 10000, p: 0.03 }] }],
    text: '整理發票時，你發現有一張中了 {amountF} 元！',
    choices: [
      { label: '存預備金', desc: '全部放進預備金專戶', gain: 'amount', gainTo: 'emergency',
        result: '{amountF} 元進了預備金專戶，離「撐得住 3 個月」又近了一步。',
        lesson: '意外之財優先放進預備金，讓未來的意外有人幫你扛。' },
      { label: '存活存', desc: '放進活存，需要時再用', gain: 'amount', gainTo: 'savings',
        result: '錢放進活存，要用時隨時能領。' },
      { label: '犒賞自己', desc: '拿一部分去慶祝，其餘留著',
        gain: 'amount', gainTo: 'cash',
        cost: (p, ctx) => Math.max(150, Math.round(ctx.vars.amount * 0.3 / 50) * 50),
        kind: 'want', category: 'dining', payMethods: ['cash'],
        effects: { mood: 5, social: 1 },
        result: '你找朋友大吃一頓，剩下的錢留在口袋裡。',
        lesson: '偶爾犒賞自己很好，但控制在中獎金額的一小部分，其餘留給未來。' }
    ],
    lesson: '意外之財先做分配：先存、再花，避免一次花光。' },

  { id: 'birthday_gift', name: '生日紅包', icon: '🎂', type: 'windfall',
    trigger: { scene: 'any', minWeek: 3, weight: 5, cooldownWeeks: 20, once: true },
    roll: [{ var: 'amount', options: [{ v: 1000, p: 0.5 }, { v: 1500, p: 0.3 }, { v: 2000, p: 0.2 }] }],
    text: '生日到了，爸媽和阿姨都包了紅包給你，總共 {amountF} 元。',
    choices: [
      { label: '全存預備金', desc: '當作未來的安全網', gain: 'amount', gainTo: 'emergency',
        result: '紅包全都進了預備金，你心裡踏實多了。' },
      { label: '一半一半', desc: '一半存、一半放口袋', gain: 'amount', gainTo: 'split',
        effects: { mood: 3 },
        result: '一半存起來、一半當零用錢，兩邊都顧到。' },
      { label: '買想要的', desc: '拿大部分去買喜歡的東西',
        gain: 'amount', gainTo: 'cash',
        cost: (p, ctx) => Math.round(ctx.vars.amount * 0.8 / 100) * 100,
        kind: 'want', category: 'shopping', payMethods: ['cash'],
        effects: { mood: 8 },
        result: '你買了一直想要的東西，開心一整週，但錢包又見底了。',
        lesson: '想要的東西可以買，但要想清楚是不是衝動。' }
    ],
    lesson: '收到禮金時，先決定「存多少、花多少」，才不會一下就花光。' },

  { id: 'scholarship', name: '獲頒獎學金', icon: '🏅', type: 'windfall',
    trigger: { scene: 'any', minWeek: 6, weight: 6, cooldownWeeks: 20, once: true },
    condition: (p) => p.academics >= 70,
    roll: [{ var: 'amount', options: [{ v: 3000, p: 1 }] }],
    text: '你的成績表現很好，學校頒發了 {amountF} 元的獎學金給你。',
    choices: [
      { label: '存預備金', desc: '把努力換來的錢存起來', gain: 'amount', gainTo: 'emergency',
        result: '獎學金讓預備金更厚實，你的努力有了回報。' },
      { label: '還卡債', desc: '拿去清償信用卡',
        condition: (p) => p.debt.cardBalance > 0, gain: 'amount', gainTo: 'card',
        result: '你把獎學金拿去還卡債，少付了不少循環利息。',
        lesson: '高利率的債務要優先還清，這等於穩賺一筆「不被收利息」的報酬。' },
      { label: '投資自己', desc: '買參考書或線上課程',
        gain: 'amount', gainTo: 'cash', cost: 1200, kind: 'need', category: 'study', payMethods: ['cash'],
        effects: { academics: 4, mood: 2 },
        result: '你買了好用的學習資源，期末考更有把握。' }
    ],
    lesson: '用錢投資自己的能力，常常是最划算的長期報酬。' },

  { id: 'work_bonus', name: '打工獎金', icon: '💵', type: 'windfall',
    trigger: { scene: 'any', minWeek: 3, weight: 6, cooldownWeeks: 8, once: false },
    condition: (p) => (p.weekly.workShifts || 0) >= 2,
    roll: [{ var: 'amount', options: [{ v: 500, p: 0.6 }, { v: 800, p: 0.4 }] }],
    text: '店長說你這幾週表現穩定，特別包了 {amountF} 元獎金給你。',
    choices: [
      { label: '存預備金', desc: '辛苦賺的錢，存起來', gain: 'amount', gainTo: 'emergency',
        result: '你把獎金放進預備金，打工的努力有了安全感。' },
      { label: '存活存', desc: '放活存，靈活運用', gain: 'amount', gainTo: 'savings',
        result: '錢放在活存，需要時隨時能用。' },
      { label: '吃頓大餐', desc: '犒賞自己的辛苦',
        gain: 'amount', gainTo: 'cash', cost: 300, kind: 'want', category: 'dining', payMethods: ['cash'],
        effects: { mood: 5, energy: 5 },
        result: '大吃一頓後精神滿滿，剩下的獎金留在口袋。' }
    ],
    lesson: '額外收入先存一部分再花，打工賺的是時間換來的錢，要珍惜。' },

  { id: 'second_hand_sale', name: '二手拍賣賺到了', icon: '🛍️', type: 'windfall',
    trigger: { scene: 'any', minWeek: 2, weight: 7, cooldownWeeks: 6, once: false },
    roll: [{ var: 'amount', options: [{ v: 400, p: 0.6 }, { v: 900, p: 0.4 }] }],
    text: '你把用不到的舊書和耳機放上二手平台，馬上被買走，賺進 {amountF} 元。',
    choices: [
      { label: '存預備金', desc: '把閒置物變現金存起來', gain: 'amount', gainTo: 'emergency',
        result: '閒置的東西變成預備金，一舉兩得。' },
      { label: '買想要的', desc: '拿一部分去買喜歡的',
        gain: 'amount', gainTo: 'cash',
        cost: (p, ctx) => Math.round(ctx.vars.amount * 0.7 / 10) * 10,
        kind: 'want', category: 'shopping', payMethods: ['cash'],
        effects: { mood: 5 },
        result: '用賣東西賺的錢買了新東西，心情很好，但家裡又多了一件新物品。',
        lesson: '賣掉閒置物是好習慣，但別讓賣出的錢又變成新的衝動消費。' }
    ],
    lesson: '減少不必要的物品，是最輕鬆的理財方式之一。' },

  /* ═════════════ 社交（social）═════════════ */
  { id: 'friends_dinner', name: '同學聚餐', icon: '🍲', type: 'social',
    trigger: { scene: 'any', minWeek: 2, weight: 12, cooldownWeeks: 3, once: false },
    text: '同學群組在揪團：「今晚吃到飽火鍋，一人 450！」大家都說要去。',
    choices: [
      { label: '一起去', desc: '吃得開心，花得也開心', cost: 450, kind: 'mixed', category: 'dining',
        payMethods: ['cash', 'card'],
        effects: { mood: 7, energy: 8, social: 1 },
        result: '大家聊得很開心，只是荷包瘦了一圈。' },
      { label: '只喝飲料', desc: '參加但控制預算', cost: 120, kind: 'mixed', category: 'dining',
        payMethods: ['cash', 'card'],
        effects: { mood: 3, social: 1 },
        result: '陪大家聊天、也顧到了預算，是個折衷的做法。' },
      { label: '婉拒', desc: '省下這筆錢', cost: 0,
        effects: { mood: -2 },
        result: '有點孤單，但荷包保住了。' }
    ],
    lesson: '社交很重要，但可以先決定「這週能花多少在聚會上」，再選合適的參加方式。' },

  { id: 'birthday_party_friend', name: '同學生日派對', icon: '🎁', type: 'social',
    trigger: { scene: 'any', minWeek: 2, weight: 8, cooldownWeeks: 6, once: false },
    text: '室友邀你參加同學的生日派對，大家約好合送一份禮物。',
    choices: [
      { label: '合資送禮', desc: '每人出 600，一起參加', cost: 600, kind: 'mixed', category: 'social',
        payMethods: ['cash', 'card'],
        effects: { mood: 4, social: 1 },
        result: '禮物很受歡迎，也多認識了新朋友。' },
      { label: '手寫卡片', desc: '花小錢，用心意取勝', cost: 100, kind: 'mixed', category: 'social',
        payMethods: ['cash', 'card'],
        effects: { mood: 2, social: 1 },
        result: '手寫卡片很溫馨，朋友說很有誠意。' },
      { label: '不參加', desc: '省錢也省時間', cost: 0,
        effects: { mood: -2 },
        result: '少了一次社交機會，但省下了時間與金錢。' }
    ],
    lesson: '心意不一定要靠金額表現，預算內的用心，比超支的禮物更讓人安心。' },

  { id: 'club_fee', name: '社團迎新營', icon: '⛺', type: 'social',
    trigger: { scene: 'any', minWeek: 2, weight: 6, cooldownWeeks: 10, once: false },
    text: '社團舉辦迎新露營，費用 800 元，名額快滿了。',
    choices: [
      { label: '報名參加', desc: '兩天一夜，費用最高', cost: 800, kind: 'mixed', category: 'social',
        payMethods: ['cash', 'card'],
        effects: { mood: 8, social: 1, energy: -5 },
        result: '玩得很開心、也結交了新朋友，但體力有點透支。' },
      { label: '只參加聚餐', desc: '最後一晚的聚餐', cost: 250, kind: 'mixed', category: 'social',
        payMethods: ['cash', 'card'],
        effects: { mood: 3, social: 1 },
        result: '融入了團隊，也沒有花太多。' },
      { label: '不參加', desc: '把錢和時間省下來', cost: 0,
        effects: { mood: -1 },
        result: '省下 800 元，但少了一次交朋友的機會。' }
    ],
    lesson: '可以先想想：這個活動的價值是什麼？用最少的花費換最多的收穫。' },

  { id: 'exam_stress', name: '考前焦慮', icon: '😰', type: 'social',
    trigger: { scene: 'any', minWeek: 6, weight: 8, cooldownWeeks: 6, once: false },
    condition: (p) => p.week >= 6 && p.week <= 16,
    text: '考試快到了，每次翻開課本都很焦慮，晚上也睡不太著。',
    choices: [
      { label: '找朋友宵夜', desc: '邊吃邊聊，放鬆一下', cost: 250, kind: 'mixed', category: 'dining',
        payMethods: ['cash', 'card'],
        effects: { mood: 5, social: 1, energy: -3 },
        result: '聊一聊覺得輕鬆多了，也釐清了讀書計畫。' },
      { label: '去操場跑步', desc: '免費紓壓', cost: 0,
        effects: { mood: 4, energy: -8, ap: -1 },
        result: '流汗後心情好多了，回家反而睡得更好。' },
      { label: '熬夜讀書', desc: '用時間硬撐', cost: 0,
        effects: { academics: 4, energy: -18, mood: -4 },
        result: '多讀了一點書，但整個人累垮，隔天狀態很差。' }
    ],
    lesson: '紓壓不一定要花錢，免費的運動和休息也很有效。' },

  /* ═════════════ 寵物（pet）═════════════ */
  { id: 'stray_animal', name: '撿到流浪動物', icon: '🐾', type: 'pet',
    trigger: { scene: 'any', minWeek: 2, weight: 8, cooldownWeeks: 8, once: false },
    condition: (p) => p.pets.length < CONFIG.PET_MAX,
    roll: [{ var: 'pet', options: [{ v: 'cat', p: 0.5 }, { v: 'dog', p: 0.5 }] }],
    text: '回家路上，你看到一隻瘦瘦的{petLabel}在你腳邊打轉，不肯離開。收養後每週飼料約 {weeklyF} 元。',
    typicalCost: 800,
    choices: [
      { label: '收養牠', desc: '付疫苗與用品費，每週都要飼料費', cost: 800, kind: 'mixed', category: 'pet',
        payMethods: ['cash', 'card'], special: 'adoptPet',
        effects: { mood: 6 },
        result: '你把牠帶回家，牠很快就黏上你；之後每週都要負擔飼料費。' },
      { label: '送收容所', desc: '確定牠有安全的去處', cost: 0,
        effects: { mood: 2 },
        result: '你把牠送到收容所，請工作人員幫牠找新家，心裡雖然不捨，但也安心。' },
      { label: '假裝沒看到', desc: '避免麻煩', cost: 0,
        effects: { mood: -4 },
        result: '你走開了，卻一整晚都想著那雙眼睛。' }
    ],
    lesson: '養寵物是長期的責任，先算清楚每週飼料與醫療費，再決定是否負擔得起。' },

  { id: 'pet_sick', name: '寵物生病了', icon: '🏥', type: 'pet',
    trigger: { scene: 'any', minWeek: 3, weight: 7, cooldownWeeks: 8, once: false },
    condition: (p) => p.pets.length > 0,
    text: '{petName}整天縮在角落不吃東西，精神很差，看起來生病了。',
    typicalCost: 2500,
    choices: [
      { label: '帶去獸醫', desc: '檢查、打針、拿藥', cost: 2500, kind: 'need', category: 'pet',
        payMethods: ['cash', 'emergency', 'card', 'installment', 'loan'], installment: { months: 4, feeRate: 0.04 },
        effects: { petHappiness: 25, mood: 2 },
        result: { emergency: '預備金讓你毫不猶豫帶牠就醫，很快就恢復活力。',
                  cash: '你用手邊的錢帶牠看醫生，牠很快就恢復了。',
                  debt: '牠治好了，但醫藥費靠借貸或刷卡，每個月都得記得還款。',
                  default: '看了醫生後，牠恢復了精神。' } },
      { label: '買成藥', desc: '便宜但不一定有效', cost: 300, kind: 'need', category: 'pet',
        payMethods: ['cash', 'card'],
        effects: { petHappiness: -5, mood: -2 },
        result: '成藥沒有明顯效果，牠仍然沒精神。' },
      { label: '先觀察', desc: '不花錢，碰碰運氣', cost: 0,
        effects: { petHappiness: -30, mood: -6 },
        result: '病情拖著沒好轉，牠的狀況越來越糟，你也很自責。',
        lesson: '寵物不會說話，不處理就是讓牠承受痛苦。' }
    ],
    lesson: { emergency: '養寵物就要同時準備預備金，因為牠的醫療費也是你的責任。',
              default: '沒有預備金，寵物生病只能靠借錢；養寵物前先確認能否負擔醫療費。' },
    tags: ['emergency'] }
];

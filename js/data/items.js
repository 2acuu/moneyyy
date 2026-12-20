// ============================================================
// data/items.js — 百貨鎮資料（SPEC 6.2 的 PRODUCTS，檔名依需求為 items.js）
// - 本檔只有資料，不呼叫任何函式
// - 商品 id 與 home.js 的 COMMUTE_MODES 對齊：bike_basic / scooter / car
// - 商品說明（note）刻意不透露「需要或想要」，讓玩家自己判斷
// 商品欄位：
//   id, name, icon, category, spendType(建議類型 id), kind(need|want|mixed), price,
//   effects{energy,mood,academics,social}, consumable, once(只能買一次),
//   weeklyLimit, apCost, hours, note
//   選用：vehicle, appearance, furniture{energyBonus,moodBonus}, houseLevel,
//        petEffect{happiness}, petOutfit{happiness}, pet{type,weeklyCost},
//        commuteDiscount{modes,amount}, requires{items,houseLevel},
//        lottery{kind,title,icon,prizes,moodWin,moodLose,loseText}
// ============================================================

// ── 分類頁籤：categories 對應 PRODUCTS.category；special 為該頁額外的功能卡片 ──
const MALL_TABS = [
  { id: 'food',      label: '🍱 食物',       categories: ['food'],        desc: '補充體力的餐點與飲料（每次吃飯 1 AP、1 小時）' },
  { id: 'transport', label: '🚲 通勤工具',   categories: ['transport'],   desc: '通勤工具升級與降低通勤成本；可在右下角切換通勤方式', special: 'commute' },
  { id: 'pet',       label: '🐾 寵物',       categories: ['petSupply'],   desc: '寵物用品、寵物打扮與領養；寵物快樂度會影響每週心情' },
  { id: 'home',      label: '🛋 家具小屋',   categories: ['furniture'],   desc: '家具與小屋升級：提升睡眠恢復與每週心情' },
  { id: 'outfit',    label: '👕 角色打扮',   categories: ['clothing'],    desc: '改變角色外觀的服飾與配件，買過的可以免費換穿' },
  { id: 'lottery',   label: '🎟 刮刮樂樂透', categories: ['entertainment'], desc: '期望值低於投入，只供體驗，請量力而為' }
];

// ── 消費類型（購買前由玩家選擇）──
const SPEND_TYPES = [
  { id: 'dining',        label: '餐飲' },
  { id: 'transport',     label: '交通' },
  { id: 'entertainment', label: '娛樂' },
  { id: 'social',        label: '社交' },
  { id: 'study',         label: '學習' },
  { id: 'other',         label: '其他' }
];

// ── 需要／想要（購買前由玩家標記）──
const NEED_WANT_OPTIONS = [
  { id: 'need', label: '需要', desc: '缺少了會影響生活或學業' },
  { id: 'want', label: '想要', desc: '讓生活更愉快，但可以延後或替代' }
];

// ── 百貨鎮規則參數 ──
const MALL_RULES = {
  kindSource: 'product',          // 'product'＝依商品實際性質計入雷達圖；'player'＝依玩家標記計入
  impulseChanceOnEnter: 0.45,     // 每次進入百貨鎮出現衝動消費情境的機率
  impulseDelayFrames: 40,         // 進入後延遲幾影格才跳出情境
  impulseMaxPerWeek: 2,           // 每週最多幾次情境
  cooldownDefault: 2              // 情境預設冷卻週數
};

// ── 車輛分期方案：feeRate ＝ 總手續費占本金比例（機車 12/24 期、汽車 36/48/60 期）──
const INSTALLMENT_PLANS = {
  scooter: [{ months: 12, feeRate: 0.04 }, { months: 24, feeRate: 0.08 }],
  car:     [{ months: 36, feeRate: 0.12 }, { months: 48, feeRate: 0.16 }, { months: 60, feeRate: 0.20 }]
};

// ── 商品 ──
const PRODUCTS = [
  /* ───────── 食物（apCost 1、1 小時）───────── */
  { id: 'meal_buffet', name: '自助餐便當', icon: '🍱', category: 'food', spendType: 'dining', kind: 'need', price: 90,
    effects: { energy: 15, mood: 1 }, consumable: true, weeklyLimit: 14, apCost: 1, hours: 1, note: '菜色豐富的學生午餐。' },
  { id: 'meal_onigiri', name: '超商飯糰＋茶', icon: '🍙', category: 'food', spendType: 'dining', kind: 'need', price: 55,
    effects: { energy: 10 }, consumable: true, weeklyLimit: 14, apCost: 1, hours: 1, note: '方便快速，份量比較小。' },
  { id: 'meal_homemade', name: '自己煮的晚餐食材', icon: '🥘', category: 'food', spendType: 'dining', kind: 'need', price: 80,
    effects: { energy: 14, mood: 2 }, consumable: true, weeklyLimit: 7, apCost: 1, hours: 2, note: '買菜自己煮，花時間但便宜。' },
  { id: 'meal_noodle', name: '牛肉麵', icon: '🍜', category: 'food', spendType: 'dining', kind: 'mixed', price: 150,
    effects: { energy: 18, mood: 3 }, consumable: true, weeklyLimit: 7, apCost: 1, hours: 1, note: '熱騰騰的一碗，吃完很滿足。' },
  { id: 'drink_energy', name: '提神飲料', icon: '🥤', category: 'food', spendType: 'dining', kind: 'mixed', price: 45,
    effects: { energy: 8, mood: -1 }, consumable: true, weeklyLimit: 7, apCost: 1, hours: 1, note: '喝了精神一振，但心情有點緊繃。' },
  { id: 'drink_bubble', name: '手搖珍珠奶茶', icon: '🧋', category: 'food', spendType: 'dining', kind: 'want', price: 70,
    effects: { energy: 2, mood: 4 }, consumable: true, weeklyLimit: 7, apCost: 1, hours: 1, note: '全糖微冰，大家都在喝。' },
  { id: 'snack_night', name: '宵夜：雞排＋奶茶', icon: '🍗', category: 'food', spendType: 'dining', kind: 'want', price: 120,
    effects: { energy: 8, mood: 4 }, consumable: true, weeklyLimit: 4, apCost: 1, hours: 1, note: '深夜的香氣很難抗拒。' },
  { id: 'meal_hotpot', name: '吃到飽火鍋', icon: '🍲', category: 'food', spendType: 'social', kind: 'want', price: 450,
    effects: { energy: 20, mood: 8 }, consumable: true, weeklyLimit: 2, apCost: 1, hours: 2, note: '大吃一頓，心情和體力都補滿。' },

  /* ───────── 通勤工具升級 ───────── */
  { id: 'bike_basic', name: '基本腳踏車', icon: '🚲', category: 'transport', spendType: 'transport', kind: 'mixed', price: 3500,
    effects: {}, consumable: false, once: true, apCost: 1, hours: 1, note: '一次買斷、免月費；騎車通勤心情 +1。' },
  { id: 'scooter', name: '機車', icon: '🛵', category: 'transport', spendType: 'transport', kind: 'mixed', price: 20000, vehicle: 'motor',
    effects: {}, consumable: false, once: true, apCost: 1, hours: 2, note: '通勤不耗 AP；可接外送。月費 $1,500，可分期。' },
  { id: 'car', name: '汽車', icon: '🚗', category: 'transport', spendType: 'transport', kind: 'want', price: 300000, vehicle: 'car',
    effects: {}, consumable: false, once: true, apCost: 1, hours: 2, note: '可接外送與 Uber。月費 $3,000，可分期。' },
  { id: 'bus_card', name: '悠遊卡常客優惠', icon: '🎫', category: 'transport', spendType: 'transport', kind: 'need', price: 400,
    effects: {}, consumable: false, once: true, apCost: 0, hours: 0, commuteDiscount: { modes: ['bus'], amount: 200 },
    note: '搭公車的月費變便宜，下次月初起生效。' },
  { id: 'scooter_tune', name: '機車省油保養組', icon: '🔧', category: 'transport', spendType: 'transport', kind: 'need', price: 800,
    effects: {}, consumable: false, once: true, apCost: 0, hours: 0, requires: { items: ['scooter'] },
    commuteDiscount: { modes: ['scooter'], amount: 300 }, note: '需先有機車；每月油錢與耗損變少。' },

  /* ───────── 寵物用品、打扮與領養（category: petSupply）───────── */
  { id: 'pet_food_can', name: '寵物罐頭', icon: '🥫', category: 'petSupply', spendType: 'other', kind: 'need', price: 120,
    effects: {}, consumable: true, weeklyLimit: 4, apCost: 0, hours: 0, petEffect: { happiness: 12 }, note: '所有寵物都吃得開心。' },
  { id: 'pet_treat', name: '寵物零食', icon: '🦴', category: 'petSupply', spendType: 'other', kind: 'want', price: 80,
    effects: {}, consumable: true, weeklyLimit: 4, apCost: 0, hours: 0, petEffect: { happiness: 8 }, note: '牠看到零食袋就會跑過來。' },
  { id: 'pet_toy', name: '寵物玩具組', icon: '🧸', category: 'petSupply', spendType: 'other', kind: 'mixed', price: 200,
    effects: {}, consumable: true, weeklyLimit: 2, apCost: 0, hours: 0, petEffect: { happiness: 15 }, note: '陪牠玩一整個下午。' },
  { id: 'pet_groom', name: '寵物美容', icon: '🛁', category: 'petSupply', spendType: 'other', kind: 'mixed', price: 600,
    effects: {}, consumable: true, weeklyLimit: 1, apCost: 0, hours: 0, petEffect: { happiness: 25 }, note: '洗香香、剪毛，整隻煥然一新。' },
  { id: 'pet_bed', name: '舒適寵物窩', icon: '🛏️', category: 'petSupply', spendType: 'other', kind: 'mixed', price: 900,
    effects: {}, consumable: false, once: true, apCost: 0, hours: 0, petEffect: { happiness: 20 }, note: '一次買斷，牠每天都睡得很熟。' },
  { id: 'pet_outfit_bow', name: '寵物蝴蝶結', icon: '🎀', category: 'petSupply', spendType: 'other', kind: 'want', price: 250,
    effects: {}, consumable: true, apCost: 0, hours: 0, petOutfit: { happiness: 8 }, note: '幫還沒打扮的寵物戴上。' },
  { id: 'pet_outfit_raincoat', name: '寵物小雨衣', icon: '🧥', category: 'petSupply', spendType: 'other', kind: 'want', price: 450,
    effects: {}, consumable: true, apCost: 0, hours: 0, petOutfit: { happiness: 10 }, note: '下雨天也能出門散步。' },
  { id: 'pet_outfit_dino', name: '恐龍造型裝', icon: '🦖', category: 'petSupply', spendType: 'other', kind: 'want', price: 800,
    effects: {}, consumable: true, apCost: 0, hours: 0, petOutfit: { happiness: 12 }, note: '路人都忍不住拍照。' },
  { id: 'adopt_hamster', name: '領養倉鼠', icon: '🐹', category: 'petSupply', spendType: 'other', kind: 'mixed', price: 300,
    effects: {}, consumable: true, weeklyLimit: 1, apCost: 0, hours: 0, pet: { type: 'hamster', weeklyCost: 60 }, note: '小小一隻，每週飼料 $60。' },
  { id: 'adopt_cat', name: '領養貓咪', icon: '🐱', category: 'petSupply', spendType: 'other', kind: 'mixed', price: 1500,
    effects: {}, consumable: true, weeklyLimit: 1, apCost: 0, hours: 0, pet: { type: 'cat', weeklyCost: 150 }, note: '獨立又黏人，每週飼料 $150。' },
  { id: 'adopt_dog', name: '領養小狗', icon: '🐶', category: 'petSupply', spendType: 'other', kind: 'mixed', price: 2000,
    effects: {}, consumable: true, weeklyLimit: 1, apCost: 0, hours: 0, pet: { type: 'dog', weeklyCost: 200 }, note: '忠心的好夥伴，每週飼料 $200。' },

  /* ───────── 家具與小屋升級（furniture 會計入 Day.furnitureBonus）───────── */
  { id: 'furn_mattress', name: '舒適床墊', icon: '🛏️', category: 'furniture', spendType: 'other', kind: 'mixed', price: 3500,
    effects: {}, consumable: false, once: true, apCost: 1, hours: 2, furniture: { energyBonus: 2 }, note: '睡得更好，每晚多恢復體力。' },
  { id: 'furn_curtain', name: '遮光窗簾', icon: '🪟', category: 'furniture', spendType: 'other', kind: 'mixed', price: 900,
    effects: {}, consumable: false, once: true, apCost: 1, hours: 1, furniture: { energyBonus: 1 }, note: '早上不再被陽光曬醒。' },
  { id: 'furn_lamp', name: '護眼檯燈', icon: '💡', category: 'furniture', spendType: 'study', kind: 'mixed', price: 800,
    effects: {}, consumable: false, once: true, apCost: 1, hours: 1, furniture: { moodBonus: 1 }, note: '夜裡看書不傷眼，心情也穩定。' },
  { id: 'furn_plant', name: '小盆栽', icon: '🪴', category: 'furniture', spendType: 'other', kind: 'want', price: 350,
    effects: {}, consumable: false, once: true, apCost: 1, hours: 1, furniture: { moodBonus: 1 }, note: '桌上有點綠色，看了舒服。' },
  { id: 'furn_sofa', name: '小沙發', icon: '🛋️', category: 'furniture', spendType: 'other', kind: 'want', price: 4500,
    effects: {}, consumable: false, once: true, apCost: 1, hours: 2, furniture: { moodBonus: 2, energyBonus: 1 }, note: '窩在上面就不想起來。' },
  { id: 'furn_ac', name: '冷氣機', icon: '❄️', category: 'furniture', spendType: 'other', kind: 'mixed', price: 7500,
    effects: {}, consumable: false, once: true, apCost: 1, hours: 2, furniture: { energyBonus: 2, moodBonus: 1 }, note: '夏天終於睡得著了。' },
  { id: 'house_lv2', name: '小屋升級 Lv2', icon: '🏠', category: 'furniture', spendType: 'other', kind: 'mixed', price: 8000,
    effects: {}, consumable: false, once: true, apCost: 1, hours: 2, houseLevel: 2, furniture: { moodBonus: 1 }, note: '重新粉刷、整理收納，住起來更舒適。' },
  { id: 'house_lv3', name: '小屋升級 Lv3', icon: '🏡', category: 'furniture', spendType: 'other', kind: 'want', price: 20000,
    effects: {}, consumable: false, once: true, apCost: 1, hours: 2, houseLevel: 3, requires: { houseLevel: 2 },
    furniture: { moodBonus: 2 }, note: '需先升到 Lv2；全套精裝修。' },

  /* ───────── 角色打扮（appearance 只用 drawCharacter 支援的欄位）───────── */
  { id: 'shirt_red', name: '紅色 T 恤', icon: '👕', category: 'clothing', spendType: 'other', kind: 'mixed', price: 400,
    effects: { mood: 2 }, consumable: false, once: true, apCost: 1, hours: 1, appearance: { top: '#e5534b' }, note: 'basic 款，百搭好穿。' },
  { id: 'hoodie_green', name: '綠色帽 T', icon: '🧥', category: 'clothing', spendType: 'other', kind: 'mixed', price: 900,
    effects: { mood: 4 }, consumable: false, once: true, apCost: 1, hours: 1, appearance: { top: '#2e9e5b' }, note: '厚實保暖，穿起來很自在。' },
  { id: 'jacket_purple', name: '紫色設計外套', icon: '🧥', category: 'clothing', spendType: 'other', kind: 'want', price: 1500,
    effects: { mood: 6 }, consumable: false, once: true, apCost: 1, hours: 1, appearance: { top: '#8e5bd9' }, note: '版型特別，走在路上很顯眼。' },
  { id: 'jeans_blue', name: '深藍牛仔褲', icon: '👖', category: 'clothing', spendType: 'other', kind: 'mixed', price: 800,
    effects: { mood: 3 }, consumable: false, once: true, apCost: 1, hours: 1, appearance: { bottom: '#2b3a67' }, note: '耐穿，什麼上衣都搭。' },
  { id: 'glasses', name: '圓框眼鏡', icon: '👓', category: 'clothing', spendType: 'other', kind: 'mixed', price: 1200,
    effects: { mood: 2 }, consumable: false, once: true, apCost: 1, hours: 1, appearance: { accessory: 'glasses' }, note: '戴上去有點書卷氣。' },
  { id: 'cap_red', name: '紅色棒球帽', icon: '🧢', category: 'clothing', spendType: 'other', kind: 'want', price: 500,
    effects: { mood: 4 }, consumable: false, once: true, apCost: 1, hours: 1, appearance: { accessory: 'cap' }, note: '帽簷一壓，帥氣出門。' },
  { id: 'shoes_limited', name: '聯名限量球鞋', icon: '👟', category: 'clothing', spendType: 'other', kind: 'want', price: 2800,
    effects: { mood: 10 }, consumable: false, once: true, weeklyLimit: 1, apCost: 1, hours: 1, note: '稀有聯名款，穿上很有自信。' },

  /* ───────── 刮刮樂與樂透（期望值皆低於投入；prizes 只列出有中獎的獎項，p 為機率）───────── */
  { id: 'scratch_50', name: '刮刮樂 50 元', icon: '🎟️', category: 'entertainment', spendType: 'entertainment', kind: 'want', price: 50,
    effects: {}, consumable: true, weeklyLimit: 8, apCost: 0, hours: 0, note: '刮開銀漆，看看有沒有中獎。',
    lottery: { kind: 'scratch', title: '刮刮樂結果', icon: '🎟️', moodWin: 3, moodLose: -1, loseText: '槓龜…這張沒有中獎。',
      prizes: [
        { prize: 50, p: 0.14, label: '小獎' }, { prize: 100, p: 0.06, label: '二獎' }, { prize: 200, p: 0.02, label: '三獎' },
        { prize: 500, p: 0.008, label: '四獎' }, { prize: 1000, p: 0.003, label: '五獎' },
        { prize: 5000, p: 0.0006, label: '大獎' }, { prize: 100000, p: 0.00004, label: '特大獎' }
      ] } },
  { id: 'scratch_200', name: '刮刮樂 200 元', icon: '🎫', category: 'entertainment', spendType: 'entertainment', kind: 'want', price: 200,
    effects: {}, consumable: true, weeklyLimit: 6, apCost: 0, hours: 0, note: '面額更大、獎金更高，輸得也更痛。',
    lottery: { kind: 'scratch', title: '刮刮樂結果', icon: '🎫', moodWin: 3, moodLose: -2, loseText: '這張也沒中，銀漆刮了一手。',
      prizes: [
        { prize: 200, p: 0.15, label: '小獎' }, { prize: 400, p: 0.06, label: '二獎' }, { prize: 1000, p: 0.025, label: '三獎' },
        { prize: 2000, p: 0.01, label: '四獎' }, { prize: 5000, p: 0.004, label: '五獎' },
        { prize: 20000, p: 0.0008, label: '大獎' }, { prize: 200000, p: 0.00001, label: '特大獎' }
      ] } },
  { id: 'lotto_50', name: '大樂透（電腦選號）', icon: '🎰', category: 'entertainment', spendType: 'entertainment', kind: 'want', price: 50,
    effects: {}, consumable: true, weeklyLimit: 6, apCost: 0, hours: 0, note: '一注 50 元，頭獎機率極低。',
    lottery: { kind: 'lotto', title: '樂透開獎', icon: '🎰', moodWin: 4, moodLose: 0, loseText: '這一注沒有中獎。',
      prizes: [
        { prize: 400, p: 0.035, label: '普獎' }, { prize: 2000, p: 0.004, label: '肆獎' }, { prize: 10000, p: 0.0003, label: '參獎' },
        { prize: 200000, p: 0.00001, label: '貳獎' }, { prize: 10000000, p: 0.00000005, label: '頭獎' }
      ] } }
];

// ── 衝動消費情境：進入百貨鎮時依機率出現；玩家的選擇會計入統計 ──
// choice：cost(0＝不花錢)、kind、spendType、itemName、icon、effects{mood,energy,social}、
//        resist(true＝忍住沒花)、impulse(false＝比較理性的替代方案，不算衝動消費次數)
const IMPULSE_SCENARIOS = [
  { id: 'flash_sale', title: '限時特價', icon: '🧥', weight: 10, cooldownWeeks: 2, minWeek: 1,
    text: '你經過一家服飾店，櫥窗貼著紅色大字：「限時 3 小時，外套 3 折！」原價 4,300 元，現在只要 1,290 元。店員熱情地說：「最後 2 件，錯過就沒有囉！」',
    choices: [
      { label: '買下', cost: 1290, kind: 'want', spendType: 'other', itemName: '限時特價外套', icon: '🧥', effects: { mood: 6 }, impulse: true,
        result: '外套到手，心情大好——不過衣櫃裡其實已經有外套了。' },
      { label: '先觀望', cost: 0, resist: true, effects: { mood: 1 }, result: '你告訴自己：「三天後還想要再來買。」' }
    ] },
  { id: 'friends_hotpot', title: '朋友揪團', icon: '🍲', weight: 10, cooldownWeeks: 2, minWeek: 1,
    text: '同學在群組喊：「今晚吃到飽火鍋，一人 450！缺一個，快來！」大家都說要去，你不去好像有點掃興。',
    choices: [
      { label: '一起去', cost: 450, kind: 'want', spendType: 'social', itemName: '吃到飽火鍋聚餐', icon: '🍲', effects: { mood: 8, energy: 10, social: 1 }, impulse: true,
        result: '大家聊得很開心，只是錢包瘦了一圈。' },
      { label: '只喝飲料', cost: 80, kind: 'mixed', spendType: 'social', itemName: '聚餐後的飲料', icon: '🧋', effects: { mood: 3, social: 1 }, impulse: false,
        result: '陪大家聊天，也顧到了預算。' },
      { label: '婉拒', cost: 0, resist: true, effects: { mood: -1 }, result: '有點孤單，但荷包保住了。' }
    ] },
  { id: 'buy2get1', title: '買二送一', icon: '🍪', weight: 8, cooldownWeeks: 2, minWeek: 1,
    text: '超市的零食區掛著大海報：「餅乾飲料，買二送一！」你原本只想買一包，但三包一起買看起來「很划算」。',
    choices: [
      { label: '三包都要', cost: 160, kind: 'want', spendType: 'dining', itemName: '零食買二送一', icon: '🍪', effects: { mood: 3, energy: 3 }, impulse: true,
        result: '買多了，吃不完又怕過期。' },
      { label: '只買一包', cost: 60, kind: 'mixed', spendType: 'dining', itemName: '一包零食', icon: '🍪', effects: { mood: 1 }, impulse: false,
        result: '省下的才是真的省下。' },
      { label: '不買', cost: 0, resist: true, effects: {}, result: '划算的前提是你本來就需要。' }
    ] },
  { id: 'concert', title: '演唱會揪團', icon: '🎤', weight: 5, cooldownWeeks: 4, minWeek: 2,
    text: '朋友興奮地說：「我們搶到演唱會的票了，還有一張！2,200 元，跟我們一起去吧，一生一次！」',
    choices: [
      { label: '買票', cost: 2200, kind: 'want', spendType: 'entertainment', itemName: '演唱會門票', icon: '🎤', effects: { mood: 12, social: 1 }, impulse: true,
        result: '現場氣氛超棒，但這個月的預算變得很緊。' },
      { label: '不去', cost: 0, resist: true, effects: { mood: -1 }, result: '有點可惜，不過你守住了預算。' }
    ] },
  { id: 'online_sale', title: '網購限時搶購', icon: '🎧', weight: 8, cooldownWeeks: 3, minWeek: 1,
    text: '手機跳出通知：「藍牙耳機限時 2 小時 6 折，只要 890 元！已有 312 人搶購。」你的耳機其實還能用。',
    choices: [
      { label: '下單', cost: 890, kind: 'want', spendType: 'entertainment', itemName: '特價藍牙耳機', icon: '🎧', effects: { mood: 5 }, impulse: true,
        result: '新耳機很好聽，舊耳機卻被丟在抽屜。' },
      { label: '不買', cost: 0, resist: true, effects: { mood: 1 }, result: '你關掉通知，繼續過日子。' }
    ] },
  { id: 'club_dinner', title: '社團聚餐', icon: '🍻', weight: 7, cooldownWeeks: 3, minWeek: 1,
    text: '社團學長邀請大家週末聚餐，AA 制一人 300 元。去了能多認識朋友，但這個月的錢也不太寬裕。',
    choices: [
      { label: '參加', cost: 300, kind: 'mixed', spendType: 'social', itemName: '社團聚餐', icon: '🍻', effects: { mood: 5, social: 1 }, impulse: false,
        result: '認識了新朋友，人脈和心情都有收穫。' },
      { label: '不參加', cost: 0, resist: true, effects: { mood: -1 }, result: '省下 300 元，但少了一次交朋友的機會。' }
    ] }
];

// ── 介面文字（{xxx} 由 tpl() 代入）──
const MALL_TEXT = {
  stat: { energy: '體力', mood: '心情', academics: '學業' },
  kindLabel: { need: '需要', want: '想要', mixed: '需要與想要兼具' },
  effect: {
    social: '聚會 +1 次', sleep: '睡眠體力 +{n}', weekMood: '每週心情 +{n}', house: '小屋升到 Lv{n}',
    petHappy: '寵物快樂度 +{n}', petWeekly: '每週飼料 ${cost}', discount: '{modes}月費 −${n}', look: '改變外觀',
    ev: '期望回收約 ${ev}（{pct}%）'
  },
  reason: {
    owned: '已經擁有了', needItem: '需要先擁有：{name}', needHouse: '需要先把小屋升級到 Lv{n}',
    noPet: '你還沒有寵物（先在這一頁領養一隻）', allWearing: '所有寵物都已經穿上這件了',
    petFull: '寵物已達上限（{max} 隻）', weekLimit: '本週已買 {n} 次，達到上限', noAp: 'AP 不夠了', noTime: '今天只剩 {h} 小時，來不及了'
  },
  mark: { title: '先想一想：需要還是想要？', body: '{icon} {name}　${price}\n\n{desc}' },
  type: { title: '這筆花費屬於哪一類？', body: '{icon} {name}　${price}\n你標記為「{mark}」。請選擇消費類型：' },
  pay: { title: '選擇付款方式', body: '{icon} {name}　現金價 ${price}\n要一次付清，還是分期？', cash: '現金付款', installment: '分期付款' },
  installment: {
    title: '分期付款方案', head: '{name}　現金價 ${price}',
    row: '・{months} 期：每月 ${monthly}，總付 ${total}（手續費 ${fee}，實質年利率約 {apr}%）',
    foot: '目前每月固定支出 ${fixed}，已有分期 ${inst}／月；每月生活費 ${allowance}。\n分期從下次月初開始扣款，付不出來會欠繳，連續 2 個月欠繳就會破產。'
  },
  card: { title: '現金不夠', body: '現金只有 ${cash}，還差 ${short}。\n可以用信用卡付差額（剩餘額度 ${avail}），但沒全額繳清要付循環利息（年息 {apr}%）。\n要刷卡嗎？', ok: '刷卡付差額', cancel: '算了' },
  msg: {
    noMoney: '金錢不足：還差 ${short}',
    noMoneyCard: '金錢不足：還差 ${short}，信用卡剩餘額度（${avail}）也不夠',
    noMoneyCash: '金錢不足：還差 ${short}（這項只能用現金）',
    done: '✅ 已購買 {name}{effects}',
    wear: '已換上「{name}」',
    petAdopt: '領養了 {name}（每週飼料 ${cost}）', petOutfit: '{pet} 穿上了「{item}」'
  },
  feedback: {
    markRight: '✔ 標記正確：這筆是「{kind}」。',
    markWrong: '小提醒：「{name}」通常屬於「{kind}」，統計已依實際性質計入。',
    markWrongPlayer: '小提醒：「{name}」通常屬於「{kind}」，和你的標記不同。',
    mixed: '這項同時有需要與想要的成分，統計上約一半算「衝動消費」。',
    typeHint: '小提醒：這類支出通常歸為「{type}」。'
  },
  lottery: {
    win: '🎉 {label}！獲得 ${prize}',
    total: '累計購買 {count} 張／注，投入 ${spend}，獲得 ${win}（淨 {net}）',
    ev: '提醒：這項商品的期望回收只有投入的 {pct}%，買越多虧越多。'
  },
  commute: {
    title: '切換通勤方式', now: '目前：{icon} {name}（月費 ${cost}）',
    row: '{icon} {name}：月費 ${cost}，跨鎮 AP −{ap}、體力 −{en}',
    foot: '新的月費從下次月初扣款。',
    changed: '通勤方式改為「{name}」，月費 ${cost}', same: '目前已經是「{name}」了',
    hint: '買了新交通工具或優惠後，可在這裡切換通勤方式。',
    overTitle: '固定支出超過生活費', overBody: '每月固定支出 ${fixed}，比每月生活費 ${allowance} 多 ${over}。\n每個月會有付不出來的錢，連續 2 個月欠繳就會破產。'
  },
  scenario: { hint: '（想一想：這是「需要」還是「想要」？）', aborted: '你決定不買了。' }
};

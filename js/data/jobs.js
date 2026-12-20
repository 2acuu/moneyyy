// ============================================================
// data/jobs.js — 打工資料（SPEC 6.3 的 JOBS，共 7 種）
// - 本檔只有資料，不呼叫任何函式
// - 欄位依 SPEC：id, name, icon, desc, wage, apCost, hours, energyCost, academicsCost,
//   moodDelta, maxPerWeek, unlock{minAcademics, requireVehicle}
//   選用：costPerShift（油錢與耗損）、shiftEvent（出車禍）
// - 本檔新增的選用欄位：
//   shortShift：短班（玩家可選的較短時數），只列出和標準班不同的欄位；每一個短班算 0.5 班
//   academicsCost 為負數＝打工同時有讀書時間（學業增加）
// - wage 可為數字，或 { base, variance }（實收 = base ± variance）
// ============================================================

const JOBS = [
  { id: 'convenience_store', name: '超商店員', icon: '🏪', desc: '站櫃檯、補貨，穩定但時薪不高。',
    wage: 700, apCost: 3, hours: 4, energyCost: 20, academicsCost: 2, moodDelta: -2, maxPerWeek: 3,
    unlock: { minAcademics: 0 },
    shortShift: { hours: 2, apCost: 2, wage: 380, energyCost: 10, academicsCost: 1 } },

  { id: 'tutor', name: '國中家教', icon: '📚', desc: '2 小時家教，時薪高，但需要學業基礎。',
    wage: 1000, apCost: 2, hours: 2, energyCost: 12, academicsCost: 0, moodDelta: 1, maxPerWeek: 2,
    unlock: { minAcademics: 60 } },

  { id: 'drink_shop', name: '飲料店店員', icon: '🧋', desc: '手搖飲料店顧櫃與備料，尖峰時段很忙。',
    wage: 840, apCost: 3, hours: 4, energyCost: 22, academicsCost: 2, moodDelta: -1, maxPerWeek: 3,
    unlock: { minAcademics: 0 },
    shortShift: { hours: 2, apCost: 2, wage: 420, energyCost: 11, academicsCost: 1 } },

  { id: 'restaurant', name: '餐廳外場', icon: '🍽️', desc: '點餐、送餐、收盤，站一整個晚上，小費不錯。',
    wage: 900, apCost: 3, hours: 4, energyCost: 26, academicsCost: 3, moodDelta: -2, maxPerWeek: 3,
    unlock: { minAcademics: 0 },
    shortShift: { hours: 2, apCost: 2, wage: 450, energyCost: 13, academicsCost: 1 } },

  { id: 'library', name: '圖書館工讀', icon: '📖', desc: '整理書架、顧櫃台，閒下來還能翻書。時薪低但不累。',
    wage: 480, apCost: 2, hours: 3, energyCost: 8, academicsCost: -1, moodDelta: 0, maxPerWeek: 3,
    unlock: { minAcademics: 0 } },

  { id: 'delivery', name: '外送員', icon: '🛵', desc: '3 小時外送，收入浮動，需有機車或汽車；有出車禍的風險（機車較高）。',
    wage: { base: 1000, variance: 300 }, costPerShift: 200,
    apCost: 2, hours: 3, energyCost: 25, academicsCost: 2, moodDelta: -2, maxPerWeek: 4,
    unlock: { minAcademics: 0, requireVehicle: ['motor', 'car'] },
    shiftEvent: { id: 'traffic_accident', chanceByVehicle: { motor: 0.06, car: 0.03 } } },

  { id: 'uber', name: 'Uber 司機', icon: '🚗', desc: '2 小時載客，收入高，需有汽車；有出車禍的風險。',
    wage: { base: 3000, variance: 1000 }, costPerShift: 500,
    apCost: 1, hours: 2, energyCost: 20, academicsCost: 2, moodDelta: -1, maxPerWeek: 3,
    unlock: { minAcademics: 0, requireVehicle: ['car'] },
    shiftEvent: { id: 'traffic_accident', chanceByVehicle: { car: 0.03 } } }
];

// 打工途中的事件（SPEC 6.3 的 shiftEvent.id 對應這裡）
// cost：醫療費（現金 → 活存 → 預備金 → 信用卡，仍不足記入欠繳）
const JOB_EVENTS = {
  traffic_accident: { name: '出車禍', icon: '🚑', cost: 3500, mood: -12, energy: -10,
    text: '路口轉彎時被擦撞，人沒有大礙，但要掛急診、車子也得送修。' }
};

// 車輛顯示名稱（對應 PRODUCTS.vehicle：'motor' | 'car'）
const JOB_VEHICLES = {
  motor: { name: '機車', icon: '🛵' },
  car:   { name: '汽車', icon: '🚗' }
};

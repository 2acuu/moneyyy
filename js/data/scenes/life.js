'use strict';
/* =====================================================================
 * scenes/life.js — 生活鎮：lifeTown（街景）、job（打工）、school（學校）
 *
 * 打工：每個工作有標準班與（部分）短班；時薪、體力、學業、心情、出車禍風險各不相同。
 * 學校：上課、作業、自習、操場運動、考試（第 8、16 週）；學業有警訊時提供補救選項。
 * 與週結算整合：
 *   - 所有行動都寫進 player.weekly（workShifts、jobUse、schoolActions、examTaken、exerciseCount…），
 *     Settlement.run()（weeklySettlement() 也會呼叫）直接讀這些欄位；
 *   - 本檔把 Settlement.run 包一層：結算前先算出「機會成本」提示，放在週報告「提醒」的第一行；
 *   - 當課、延畢、缺考的實際判定仍在 weekly.js，數值依 SPEC 7.6，本檔不重複判定。
 * 資料在 data/jobs.js；載入位置：home.js（與 mall.js）之後、main.js 之前。
 * ===================================================================== */

/* =====================================================================
 * 資料區
 * ===================================================================== */

// SPEC 7.7 單次行動數值（energy／mood／academics 為「變化量」；已存在的欄位不覆蓋）
fillDefaults(CONFIG.ACTIONS, {
  class:    { label: '上課',     ap: 2, hours: 4, energy: -10, academics: 4, mood: 0,  perWeek: 4 },
  homework: { label: '做作業',   ap: 1, hours: 2, energy: -8,  academics: 2, mood: -1, perWeek: 5 },
  study:    { label: '自習',     ap: 1, hours: 2, energy: -6,  academics: 3, mood: 0,  perWeek: 5 },
  exercise: { label: '操場運動', ap: 1, hours: 2, energy: -8,  academics: 0, mood: 6,  perWeek: 4 },
  exam:     { label: '參加考試', ap: 2, hours: 4, energy: -15 }
});

// 學校行動清單（顯示順序）
const SCHOOL_MENU = [
  { id: 'class',    icon: '📖', note: '坐進教室聽課' },
  { id: 'homework', icon: '✏️', note: '完成作業，也會累積考試加分' },
  { id: 'study',    icon: '📝', note: '在圖書館自己讀書' },
  { id: 'exercise', icon: '🏃', note: '到操場跑幾圈' },
  { id: 'exam',     icon: '🎓', note: '期中、期末考週才開放' }
];

// 本檔自訂的規則參數（SPEC 沒給常數的地方）
const LIFE_RULES = {
  lowMoodLine: 30, lowMoodFactor: 0.8,          // SPEC 7.7：心情 < 30，學業獲得量 ×0.8
  hwBonusPer: 3, hwBonusMax: 5,                 // 每完成 3 份作業，考試 +1，最多 +5
  examSwing: 8, examFailMood: -8,               // 考試 ±8 隨機；不及格心情 −8（SPEC 7.6）
  remedial: { cost: 1500, ap: 2, hours: 4, energy: -12, academics: 8,
              perWeek: 1, perSemester: 3, showBelow: 55 },   // 暑修補救班
  workPause: { studyBonus: 1 }                  // 請假減班：本週上課／作業／自習學業 +1
};

const LIFE_TEXT = {
  reason: {
    paused: '本週已請假減班，這週不能打工',
    needAcademics: '學業要達到 {n} 才能接（目前 {now}）',
    needVehicle: '需要持有{names}（百貨鎮購買）',
    weekLimit: '本週已達上限（{n} 次）',
    jobLimit: '本週已達上限（{n}/{max} 班）',
    noAp: 'AP 不夠了', noTime: '今天只剩 {h} 小時', noEnergy: '體力不足（需要 {n}）',
    notExamWeek: '第 {a}、{b} 週才有考試', examDone: '本週已經考過了'
  },
  job: {
    done: '{icon} {name}　+${wage}{cost}',
    chooseVehicle: '要騎／開哪一台？', chooseBody: '{name}：\n{rows}',
    vehicleRow: '・{icon} {name}：這一班出車禍機率 {pct}%',
    accidentTitle: '出車禍', accidentPay: '醫療費 ${cost}：{src}',
    accidentArrears: '還差 ${n} 付不出來，記為欠繳。', accidentFx: '心情 {mood}、體力 {energy}'
  },
  hint: {                                       // 週結算「機會成本」提示（一兩句）
    noSchool: '打工賺了 ${earned}，卻沒上學；這 {h} 小時改去上課，約能多 {gain} 學業。',
    both: '打工賺了 ${earned}；學業這週淨 {net}。',
    schoolOnly: '這週沒打工，學業 +{gain}；同樣 {h} 小時去打工，約能多賺 ${est}。'
  },
  warn: {
    failSoon: '學業 {a}，已連續低於 {line}。照目前狀況，本週結算會被當 1 科：重修費 ${fee}、心情 −10。',
    warnNow: '學業 {a}，低於警戒線 {line}。本週結算會記為連續第 {n} 週警示。',
    exam: '本週是考試週，還沒參加。沒考視同缺考：學業 −15、被當 1 科。',
    jobToast: '⚠ 學業警示中：學業 {a}（警戒線 {line}）'
  },
  school: {
    done: '{label}：{fx}', lowMood: '（心情低落，學業效果打 8 折）',
    examPass: '考試成績 {score}（及格線 {line}）\n及格了。',
    examFail: '考試成績 {score}（及格線 {line}）\n不及格。這一科被當 1 次（累計 {n} 科），心情 −8。',
    pauseTitle: '請假減班', pauseBody: '本週剩下的日子都不打工。\n上課、作業、自習的學業各 +{n}。\n確定嗎？',
    pauseDone: '已向店家請假，本週不打工',
    remedialDone: '暑修補救班：學業 +{a}、體力 −{e}（花了 ${cost}）',
    warnTitle: '學業警示', noRemedial: '學業低於 {n} 或有被當紀錄才開放',
    remedialLimit: '本週已上過（每週 {n} 次）', remedialTotal: '這學期已上滿 {n} 次', noMoney: '錢不夠（需要 ${n}）'
  }
};

// 小鎮街景的兩棟建築
const LIFE_TOWN_BUILDINGS = [
  { id: 'job',    name: '打工中心', icon: '💼', x: 230, y: 330, w: 220, h: 170, wall: '#f6d28b', roof: '#c8553d', desc: '選擇工作與班別，賺錢但耗體力' },
  { id: 'school', name: '學校',     icon: '🏫', x: 600, y: 330, w: 220, h: 170, wall: '#cfe3f7', roof: '#3d6fa8', desc: '上課、作業、考試、操場運動' }
];

/* =====================================================================
 * 小工具與每週紀錄
 * ===================================================================== */

function rollInt(a, b) { return Math.floor(Math.random() * (b - a + 1)) + a; }
function lifeHoursText(h) { return (Math.round(h * 10) / 10).toString(); }
function lifeMinutesLeft() { return CONFIG.CLOCK.DAY_LENGTH_MIN - (player.clock ? player.clock.elapsed : 0); }
function lifeAdvance(hours) {
  if (hours > 0 && typeof Clock !== 'undefined' && Clock.advance) Clock.advance(Math.round(hours * 60));
}
function lifeSigned(label, d) { return d ? label + ' ' + fmtSigned(d) : ''; }

/** 本週紀錄（掛在 player.weekly；週結算後整個 weekly 被重建，所以自動歸零） */
function lifeWeek() {
  const w = player.weekly;
  if (w.workEarned === undefined) {
    w.workEarned = 0; w.workHours = 0; w.schoolHours = 0;
    w.acadFromWork = 0; w.acadFromSchool = 0; w.workPaused = false; w.schoolUse = {};
  }
  return w;
}
/** 整局紀錄：作業完成數、暑修次數、提醒過的週 */
function lifeProg() {
  const pr = player.progress;
  if (!pr.life) pr.life = { homeworkDone: 0, remedialTotal: 0, warnedWeek: 0 };
  return pr.life;
}

function jobWageRange(w) {
  return typeof w === 'number' ? { min: w, max: w, avg: w } : { min: w.base - w.variance, max: w.base + w.variance, avg: w.base };
}
function rollWage(w) {
  const r = jobWageRange(w);
  return r.min === r.max ? r.min : Math.round(rollInt(r.min, r.max) / 10) * 10;
}
function isExamWeek() { return player.week === CONFIG.MIDTERM_WEEK || player.week === CONFIG.FINAL_WEEK; }

/** 預估下次週結算會不會學業警示／被當（邏輯對應 weekly.js 的 Settlement.run） */
function academicForecast() {
  const C = CONFIG, pr = player.progress;
  const decay = lifeWeek().schoolActions === 0 ? C.ACADEMICS_WEEKLY_DECAY : 0;
  const acad = player.academics - decay;
  const warn = acad < C.ACADEMICS_WARN_LINE;
  const n = warn ? pr.warnWeeks + 1 : 0;
  return { acad, warn, n, fail: acad < C.ACADEMICS_FAIL_LINE && n >= 2 };
}

/* =====================================================================
 * Jobs — 打工
 * ===================================================================== */
const Jobs = {
  spec(job, variant) {
    const s = { wage: job.wage, apCost: job.apCost, hours: job.hours, energyCost: job.energyCost,
      academicsCost: job.academicsCost, moodDelta: job.moodDelta, weight: 1, cost: job.costPerShift || 0 };
    if (variant === 'short' && job.shortShift) Object.assign(s, job.shortShift, { weight: 0.5 });
    return s;
  },

  /** 每小時實拿（平均薪水扣油錢） */
  hourly(job) {
    const s = this.spec(job, 'std');
    return Math.round((jobWageRange(s.wage).avg - s.cost) / s.hours);
  },

  /** 解鎖條件（學業、車輛）不符時回傳原因，否則空字串 */
  lockReason(job) {
    const R = LIFE_TEXT.reason, u = job.unlock || {};
    if (u.minAcademics && player.academics < u.minAcademics) return tpl(R.needAcademics, { n: u.minAcademics, now: player.academics });
    if (u.requireVehicle && !Player.hasVehicle(u.requireVehicle)) {
      return tpl(R.needVehicle, { names: u.requireVehicle.map((v) => JOB_VEHICLES[v] ? JOB_VEHICLES[v].name : v).join('或') });
    }
    return '';
  },

  check(job, variant) {
    const R = LIFE_TEXT.reason, s = this.spec(job, variant), w = lifeWeek();
    if (w.workPaused) return { ok: false, reason: R.paused };
    const lock = this.lockReason(job);
    if (lock) return { ok: false, reason: lock };
    const used = w.jobUse[job.id] || 0;
    if (used + s.weight > job.maxPerWeek) return { ok: false, reason: tpl(R.jobLimit, { n: used, max: job.maxPerWeek }) };
    if (player.ap < s.apCost) return { ok: false, reason: R.noAp };
    const left = lifeMinutesLeft();
    if (left < s.hours * 60) return { ok: false, reason: tpl(R.noTime, { h: lifeHoursText(Math.max(0, left) / 60) }) };
    if (player.energy < s.energyCost) return { ok: false, reason: tpl(R.noEnergy, { n: s.energyCost }) };
    return { ok: true, reason: '' };
  },

  start(job, variant) {
    if (UI.hasModal()) return;
    const c = this.check(job, variant);
    if (!c.ok) { UI.toast(c.reason, { type: 'warn' }); return; }
    const types = job.unlock && job.unlock.requireVehicle;
    if (!types) { this.perform(job, variant, null); return; }
    const owned = types.filter((t) => Player.hasVehicle([t]));
    if (owned.length <= 1) { this.perform(job, variant, owned[0] || null); return; }
    // 同時有機車與汽車：先選這一班用哪一台（顯示各自出車禍機率）
    const T = LIFE_TEXT.job, ch = job.shiftEvent ? job.shiftEvent.chanceByVehicle : {};
    const rows = owned.map((v) => tpl(T.vehicleRow, { icon: JOB_VEHICLES[v].icon, name: JOB_VEHICLES[v].name, pct: Math.round((ch[v] || 0) * 100) }));
    UI.dialog({
      title: T.chooseVehicle, icon: job.icon, body: tpl(T.chooseBody, { name: job.name, rows: rows.join('\n') }),
      buttons: owned.map((v) => ({ label: JOB_VEHICLES[v].name, primary: true, onClick: () => this.perform(job, variant, v) }))
        .concat([{ label: '取消', cancel: true }])
    });
  },

  perform(job, variant, vehicle) {
    const c = this.check(job, variant);                       // 選車對話框開著時狀態可能變了，再檢查一次
    if (!c.ok) { UI.toast(c.reason, { type: 'warn' }); return; }
    const s = this.spec(job, variant), w = lifeWeek(), T = LIFE_TEXT.job;
    Player.spendAp(s.apCost);
    const wage = rollWage(s.wage);
    Finance.earn(wage, 'job');
    if (s.cost > 0) Finance.pay(s.cost, 'transport', { kind: 'need', methods: ['cash', 'savings'] });
    const dE = Player.add('energy', -s.energyCost);
    const dA = Player.add('academics', -s.academicsCost);
    const dM = Player.add('mood', s.moodDelta);
    w.workShifts++;
    w.jobUse[job.id] = (w.jobUse[job.id] || 0) + s.weight;
    w.workEarned += wage - s.cost;
    w.workHours += s.hours;
    w.acadFromWork += dA;
    lifeAdvance(s.hours);
    const fx = [lifeSigned('體力', dE), lifeSigned('學業', dA), lifeSigned('心情', dM)].filter(Boolean).join('　');
    UI.toast(tpl(T.done, { icon: job.icon, name: job.name, wage: UI.fmt(wage), cost: s.cost ? '（油錢 −$' + UI.fmt(s.cost) + '）' : '' }) + '　' + fx,
      { type: 'good', ms: 3400 });
    // 出車禍：機率只決定「會不會發生」，結果由資金狀況決定
    const ev = job.shiftEvent;
    if (ev && vehicle && Math.random() < ((ev.chanceByVehicle || {})[vehicle] || 0)) this.accident(ev.id);
  },

  accident(id) {
    const ev = JOB_EVENTS[id], T = LIFE_TEXT.job, d = player.debt;
    if (!ev) return;
    const r = Finance._take(ev.cost, ['money', 'savings', 'emergency', 'card']);
    Finance._record(ev.cost, 'medical', 'other');
    if (r.shortfall > 0) d.arrears += r.shortfall;
    const dM = Player.add('mood', ev.mood), dE = Player.add('energy', ev.energy);
    const src = [];
    if (r.parts.money) src.push('現金 $' + UI.fmt(r.parts.money));
    if (r.parts.savings) src.push('活存 $' + UI.fmt(r.parts.savings));
    if (r.parts.emergency) src.push('預備金 $' + UI.fmt(r.parts.emergency));
    if (r.parts.card) src.push('信用卡 $' + UI.fmt(r.parts.card));
    const lines = [ev.text, '', tpl(T.accidentPay, { cost: UI.fmt(ev.cost), src: src.join('、') || '—' })];
    if (r.shortfall > 0) lines.push(tpl(T.accidentArrears, { n: UI.fmt(r.shortfall) }));
    lines.push(tpl(T.accidentFx, { mood: fmtSigned(dM), energy: fmtSigned(dE) }));
    UI.dialog({ title: T.accidentTitle, icon: ev.icon, body: lines.join('\n') });
  }
};

/* =====================================================================
 * School — 學校（行動、考試、補救）
 * ===================================================================== */
const School = {
  used(id) { return lifeWeek().schoolUse[id] || 0; },

  check(id) {
    const a = CONFIG.ACTIONS[id], R = LIFE_TEXT.reason, w = lifeWeek();
    if (id === 'exam') {
      if (!isExamWeek()) return { ok: false, reason: tpl(R.notExamWeek, { a: CONFIG.MIDTERM_WEEK, b: CONFIG.FINAL_WEEK }) };
      if (w.examTaken) return { ok: false, reason: R.examDone };
    } else if (a.perWeek != null && this.used(id) >= a.perWeek) {
      return { ok: false, reason: tpl(R.weekLimit, { n: this.used(id) }) };
    }
    if (player.ap < a.ap) return { ok: false, reason: R.noAp };
    const left = lifeMinutesLeft();
    if (left < a.hours * 60) return { ok: false, reason: tpl(R.noTime, { h: lifeHoursText(Math.max(0, left) / 60) }) };
    if (player.energy < -a.energy) return { ok: false, reason: tpl(R.noEnergy, { n: -a.energy }) };
    return { ok: true, reason: '' };
  },

  effectText(id) {
    const a = CONFIG.ACTIONS[id];
    const base = 'AP ' + a.ap + '・' + a.hours + ' 小時・' + ['體力 ' + fmtSigned(a.energy)]
      .concat(a.academics ? ['學業 ' + fmtSigned(a.academics)] : [], a.mood ? ['心情 ' + fmtSigned(a.mood)] : []).join('　');
    return id === 'exam' ? 'AP ' + a.ap + '・' + a.hours + ' 小時・體力 ' + fmtSigned(a.energy) + '・第 ' + CONFIG.MIDTERM_WEEK + '、' + CONFIG.FINAL_WEEK + ' 週' : base;
  },

  /** 學業獲得量：心情低落 ×0.8；請假減班本週 +1 */
  _gain(base) {
    if (!(base > 0)) return { v: 0, low: false };
    const low = player.mood < LIFE_RULES.lowMoodLine;
    let v = low ? Math.round(base * LIFE_RULES.lowMoodFactor) : base;
    if (lifeWeek().workPaused) v += LIFE_RULES.workPause.studyBonus;
    return { v, low };
  },

  act(id) {
    if (UI.hasModal()) return;
    if (id === 'exam') { this.exam(); return; }
    const c = this.check(id);
    if (!c.ok) { UI.toast(c.reason, { type: 'warn' }); return; }
    const a = CONFIG.ACTIONS[id], w = lifeWeek(), T = LIFE_TEXT.school;
    Player.spendAp(a.ap);
    const dE = Player.add('energy', a.energy);
    const g = this._gain(a.academics);
    const dA = g.v ? Player.add('academics', g.v) : 0;
    const dM = a.mood ? Player.add('mood', a.mood) : 0;
    w.schoolUse[id] = this.used(id) + 1;
    if (id === 'exercise') w.exerciseCount++;
    else { w.schoolActions++; w.schoolHours += a.hours; w.acadFromSchool += dA; }
    if (id === 'homework') lifeProg().homeworkDone++;
    lifeAdvance(a.hours);
    const fx = [lifeSigned('體力', dE), lifeSigned('學業', dA), lifeSigned('心情', dM)].filter(Boolean).join('　');
    UI.toast(tpl(T.done, { label: a.label, fx }) + (g.low ? T.lowMood : ''), { type: 'good', ms: 3000 });
  },

  exam() {
    const c = this.check('exam');
    if (!c.ok) { UI.toast(c.reason, { type: 'warn' }); return; }
    const a = CONFIG.ACTIONS.exam, w = lifeWeek(), pr = player.progress, LR = LIFE_RULES, T = LIFE_TEXT.school;
    Player.spendAp(a.ap);
    Player.add('energy', a.energy);
    const bonus = Math.min(LR.hwBonusMax, Math.floor(lifeProg().homeworkDone / LR.hwBonusPer));
    const score = Player.clamp(player.academics + bonus + rollInt(-LR.examSwing, LR.examSwing), 0, 100);
    const pass = score >= CONFIG.EXAM_PASS_LINE;
    w.examTaken = true; w.schoolActions++; w.schoolHours += a.hours;
    if (player.week === CONFIG.MIDTERM_WEEK) pr.midtermScore = score; else pr.finalScore = score;
    if (!pass) { pr.failedCourses++; Player.add('mood', LR.examFailMood); }
    lifeAdvance(a.hours);
    UI.dialog({
      title: player.week === CONFIG.MIDTERM_WEEK ? '期中考結果' : '期末考結果', icon: pass ? '🎓' : '📄',
      body: tpl(pass ? T.examPass : T.examFail, { score, line: CONFIG.EXAM_PASS_LINE, n: pr.failedCourses })
    });
  },

  /* ---- 補救選項 ---- */
  remedialCheck() {
    const R = LIFE_RULES.remedial, T = LIFE_TEXT.school, pr = player.progress, w = lifeWeek();
    if (!(player.academics < R.showBelow || pr.failedCourses > 0 || pr.warnWeeks > 0)) return { ok: false, reason: tpl(T.noRemedial, { n: R.showBelow }) };
    if (this.used('remedial') >= R.perWeek) return { ok: false, reason: tpl(T.remedialLimit, { n: R.perWeek }) };
    if (lifeProg().remedialTotal >= R.perSemester) return { ok: false, reason: tpl(T.remedialTotal, { n: R.perSemester }) };
    if (player.ap < R.ap) return { ok: false, reason: LIFE_TEXT.reason.noAp };
    const left = lifeMinutesLeft();
    if (left < R.hours * 60) return { ok: false, reason: tpl(LIFE_TEXT.reason.noTime, { h: lifeHoursText(Math.max(0, left) / 60) }) };
    if (player.energy < -R.energy) return { ok: false, reason: tpl(LIFE_TEXT.reason.noEnergy, { n: -R.energy }) };
    const avail = Finance._avail('money') + Finance._avail('savings') + Finance._avail('emergency');
    if (avail < R.cost) return { ok: false, reason: tpl(T.noMoney, { n: UI.fmt(R.cost) }) };
    return { ok: true, reason: '' };
  },

  remedial() {
    if (UI.hasModal()) return;
    const c = this.remedialCheck(), R = LIFE_RULES.remedial, w = lifeWeek();
    if (!c.ok) { UI.toast(c.reason, { type: 'warn' }); return; }
    const pay = Finance.pay(R.cost, 'remedial', { kind: 'need', methods: ['cash', 'savings', 'emergency'] });
    if (!pay.ok) { UI.toast(tpl(LIFE_TEXT.school.noMoney, { n: UI.fmt(R.cost) }), { type: 'warn' }); return; }
    Player.spendAp(R.ap);
    Player.add('energy', R.energy);
    const dA = Player.add('academics', R.academics);
    w.schoolUse.remedial = this.used('remedial') + 1;
    lifeProg().remedialTotal++;
    w.schoolActions++; w.schoolHours += R.hours; w.acadFromSchool += dA;
    lifeAdvance(R.hours);
    UI.toast(tpl(LIFE_TEXT.school.remedialDone, { a: dA, e: -R.energy, cost: UI.fmt(R.cost) }), { type: 'good', ms: 3400 });
  },

  askPause() {
    if (UI.hasModal()) return;
    const T = LIFE_TEXT.school;
    if (lifeWeek().workPaused) { UI.toast(LIFE_TEXT.reason.paused, { type: 'warn' }); return; }
    UI.confirm({ title: T.pauseTitle, icon: '🙏', body: tpl(T.pauseBody, { n: LIFE_RULES.workPause.studyBonus }),
      okLabel: '請假', onOk: () => { lifeWeek().workPaused = true; UI.toast(T.pauseDone, { type: 'good', ms: 2600 }); } });
  }
};

/* =====================================================================
 * 週結算整合：結算前先算好「機會成本」提示，結算後放到報告提醒的第一行
 * ===================================================================== */
function lifeWeekHint() {
  const w = lifeWeek(), T = LIFE_TEXT.hint, A = CONFIG.ACTIONS;
  const sa = w.schoolActions;
  if (w.workShifts >= 1 && sa === 0) {
    const gain = Math.round(w.workHours * (A.class.academics / A.class.hours));   // 上課每小時約換到的學業
    return tpl(T.noSchool, { earned: UI.fmt(w.workEarned), h: lifeHoursText(w.workHours), gain: '+' + gain });
  }
  if (w.workShifts >= 1) {
    return tpl(T.both, { earned: UI.fmt(w.workEarned), net: fmtSigned(w.acadFromSchool + w.acadFromWork) });
  }
  if (sa >= 1) {
    const open = JOBS.filter((j) => !Jobs.lockReason(j));
    if (!open.length) return null;
    const avg = open.reduce((a, j) => a + Jobs.hourly(j), 0) / open.length;
    return tpl(T.schoolOnly, { gain: fmtSigned(w.acadFromSchool), h: lifeHoursText(w.schoolHours), est: UI.fmt(Math.round(avg * w.schoolHours / 10) * 10) });
  }
  return null;
}

(function hookSettlement() {
  const base = Settlement.run;
  Settlement.run = function () {
    const hint = lifeWeekHint();                       // 要在 base 之前算：結算會重建 player.weekly
    const rep = base.apply(this, arguments);
    if (hint && rep && rep.warnings) rep.warnings.unshift(hint);
    return rep;
  };
})();

// 「今天還有沒有耗 AP 的行動可做」（防卡死判斷，SPEC 4.4）
Day.actionProviders.push(() =>
  JOBS.some((j) => Jobs.check(j, 'std').ok || (j.shortShift && Jobs.check(j, 'short').ok)) ||
  SCHOOL_MENU.some((m) => School.check(m.id).ok) || School.remedialCheck().ok);

/* =====================================================================
 * lifeTown — 生活鎮街景
 * ===================================================================== */
const LifeTownScene = {
  hud: true, clockActive: true,

  onEnter() {
    this.hover = null;
    this.ui = [UI.button({ x: 24, y: CONFIG.HUD_H + 18, w: 150, h: 44, label: '← 返回地圖', style: 'secondary',
      onClick: () => changeScene('island') })];
  },

  _at(x, y) {
    for (const b of LIFE_TOWN_BUILDINGS) if (x >= b.x - b.w / 2 && x <= b.x + b.w / 2 && y >= b.y - b.h && y <= b.y + 40) return b;
    return null;
  },

  update() {
    this.hover = UI.hasModal() ? null : this._at(mouseX, mouseY);
    if (this.hover) UI.hover = true;
  },

  draw() {
    const W = CONFIG.CANVAS_W, H = CONFIG.CANVAS_H;
    background('#cfe9f7');
    push();
    noStroke();
    fill('#9bd68f'); rect(0, 400, W, H - 400);
    fill('#c9b79c'); rect(0, 470, W, 70);
    fill('#f6e8c6'); for (let x = 20; x < W; x += 80) rect(x, 502, 44, 6, 3);
    fill(255, 255, 255, 170); ellipse(200, 125, 130, 36); ellipse(760, 112, 150, 40);
    textAlign(CENTER, CENTER); textStyle(BOLD); textSize(34); fill(CONFIG.COLORS.text);
    text('🎓 生活鎮', W / 2, 108);
    pop();
    for (const b of LIFE_TOWN_BUILDINGS) {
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
        rect(b.x - 140, b.y - b.h - 62, 280, 32, 10);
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
 * job — 打工中心
 * ===================================================================== */
const JOB_GRID = { x0: 24, y0: 112, cardW: 292, cardH: 138, gapX: 18, gapY: 8, cols: 3 };

const JobScene = {
  hud: true, clockActive: true,

  onEnter() {
    const G = JOB_GRID;
    this.ui = [UI.button({ x: 24, y: 64, w: 130, h: 34, label: '← 生活鎮', style: 'secondary', size: 14,
      onClick: () => changeScene('lifeTown') })];
    this.cardBtns = [];
    this.cards = JOBS.map((job, i) => {
      const x = G.x0 + (i % G.cols) * (G.cardW + G.gapX), y = G.y0 + Math.floor(i / G.cols) * (G.cardH + G.gapY);
      const mk = (variant, label, bx, bw) => {
        const b = UI.button({ x: bx, y: y + 106, w: bw, h: 26, size: 13, label,
          style: variant === 'short' ? 'secondary' : 'primary',
          enabled: () => Jobs.check(job, variant).ok, onClick: () => Jobs.start(job, variant) });
        b._job = job; b._variant = variant;
        this.cardBtns.push(b);
        return b;
      };
      const std = Jobs.spec(job, 'std');
      if (job.shortShift) {
        const sh = Jobs.spec(job, 'short');
        mk('std', '標準班 ' + std.hours + ' 小時', x + 14, 132);
        mk('short', '短班 ' + sh.hours + ' 小時', x + 154, 124);
      } else mk('std', '上一班（' + std.hours + ' 小時）', x + 14, G.cardW - 28);
      return { job, x, y };
    });
    // 第 8 格（第 3 列第 2 欄）放本週摘要
    this.summaryPos = { x: G.x0 + 1 * (G.cardW + G.gapX), y: G.y0 + 2 * (G.cardH + G.gapY) };
    const f = academicForecast();
    if (f.warn) UI.toast(tpl(LIFE_TEXT.warn.jobToast, { a: f.acad, line: CONFIG.ACADEMICS_WARN_LINE }), { type: 'warn', ms: 3000 });
  },

  update() {
    for (const b of this.cardBtns) b.tip = Jobs.check(b._job, b._variant).reason;
  },

  _wageText(job) {
    const r = jobWageRange(job.wage);
    return '每班 $' + (r.min === r.max ? UI.fmt(r.min) : UI.fmt(r.min) + '–' + UI.fmt(r.max)) +
      (job.costPerShift ? '（油錢 −$' + UI.fmt(job.costPerShift) + '）' : '');
  },

  draw() {
    const C = CONFIG.COLORS, W = CONFIG.CANVAS_W;
    background('#fbf3e0');
    push();
    noStroke();
    for (let i = 0; i < 16; i++) { fill(i % 2 ? '#ffffff' : '#f0c36d'); rect(i * 60, CONFIG.HUD_H, 60, 6); }
    textAlign(LEFT, CENTER); textStyle(BOLD); textSize(24); fill(C.text);
    text('💼 打工中心', 170, 82);
    textStyle(NORMAL); textSize(13); fill(C.textMuted); textAlign(RIGHT, CENTER);
    const ex = isExamWeek() && !lifeWeek().examTaken ? '　📝 本週是考試週，還沒參加' : '';
    text('一班打工 = 賺錢，也佔掉讀書的時間' + ex, W - 24, 82);
    pop();

    for (const c of this.cards) this._drawCard(c);
    this._drawSummary();
    UI.drawAll(this.ui);
    UI.drawAll(this.cardBtns);
  },

  _drawCard(c) {
    const C = CONFIG.COLORS, G = JOB_GRID, job = c.job, x = c.x, y = c.y, s = Jobs.spec(job, 'std');
    const lock = Jobs.lockReason(job), used = lifeWeek().jobUse[job.id] || 0;
    UI.card(x, y, G.cardW, G.cardH, 12);
    push();
    noStroke();
    fill(lock ? '#eceff3' : '#fff2d9'); rect(x + 14, y + 12, 44, 44, 10);
    textAlign(CENTER, CENTER); textSize(28); fill(C.text); text(job.icon, x + 36, y + 35);
    textAlign(LEFT, CENTER); textStyle(BOLD); textSize(16); fill(lock ? '#8a94a3' : C.text); text(job.name, x + 68, y + 24);
    textSize(14); fill(lock ? '#9aa4b2' : '#b36b00');
    text((job.costPerShift ? '實拿時薪約 $' : '時薪約 $') + UI.fmt(Jobs.hourly(job)), x + 68, y + 46);
    textStyle(NORMAL); textSize(12); fill(C.textMuted); textAlign(RIGHT, CENTER);
    text('本週 ' + lifeHoursText(used) + '/' + job.maxPerWeek + ' 班', x + G.cardW - 14, y + 24);
    textAlign(LEFT, CENTER); textSize(13); fill(C.text);
    text(this._wageText(job), x + 14, y + 66);
    fill(C.textMuted); text(s.hours + ' 小時・AP ' + s.apCost, x + 14, y + 82);
    if (lock) { fill('#b36b00'); text('🔒 ' + lock, x + 14, y + 98); }
    else {
      fill('#46556a');
      text([lifeSigned('體力', -s.energyCost), lifeSigned('學業', -s.academicsCost), lifeSigned('心情', s.moodDelta)].filter(Boolean).join('　'), x + 14, y + 98);
    }
    pop();
  },

  _drawSummary() {
    const C = CONFIG.COLORS, G = JOB_GRID, p = this.summaryPos, w = lifeWeek();
    UI.card(p.x, p.y, G.cardW, G.cardH, 12);
    push();
    textAlign(LEFT, CENTER); textStyle(BOLD); textSize(15); fill(C.text);
    text('📋 本週打工', p.x + 14, p.y + 22);
    textStyle(NORMAL); textSize(13);
    const rows = [
      ['班數／時數', w.workShifts + ' 班・' + lifeHoursText(w.workHours) + ' 小時'],
      ['淨收入', '$' + UI.fmt(w.workEarned)],
      ['學業變化（打工）', w.acadFromWork ? fmtSigned(w.acadFromWork) : '±0'],
      ['今日 AP', player.ap + ' / ' + player.apMax]
    ];
    rows.forEach((r, i) => {
      const yy = p.y + 46 + i * 20;
      textAlign(LEFT, CENTER); fill(C.textMuted); text(r[0], p.x + 14, yy);
      textAlign(RIGHT, CENTER); fill(C.text); text(r[1], p.x + G.cardW - 14, yy);
    });
    if (w.workPaused) { textAlign(LEFT, CENTER); fill('#b36b00'); textSize(12); text('🙏 本週已請假減班', p.x + 14, p.y + G.cardH - 10); }
    pop();
  },

  mousePressed(x, y) {
    if (UI.clickAll(this.ui, x, y)) return true;
    return UI.clickAll(this.cardBtns, x, y);
  }
};

/* =====================================================================
 * school — 學校
 * ===================================================================== */
const SchoolScene = {
  hud: true, clockActive: true,

  onEnter() {
    const R = LIFE_RULES.remedial;
    this._wc = {};
    this.ui = [UI.button({ x: 24, y: 64, w: 130, h: 34, label: '← 生活鎮', style: 'secondary', size: 14,
      onClick: () => changeScene('lifeTown') })];
    this.rowBtns = SCHOOL_MENU.map((m, i) => {
      const b = UI.button({ x: 502, y: 122 + i * 66 + 12, w: 110, h: 34, size: 15, label: CONFIG.ACTIONS[m.id].label,
        enabled: () => School.check(m.id).ok, onClick: () => School.act(m.id) });
      b._id = m.id;
      return b;
    });
    this.remBtn = UI.button({ x: 44, y: 500, w: 280, h: 36, size: 15, label: '📘暑修補救班 $' + UI.fmt(R.cost),
      enabled: () => School.remedialCheck().ok, onClick: () => School.remedial() });
    this.pauseBtn = UI.button({ x: 336, y: 500, w: 270, h: 36, size: 15, label: '🙏 請假減班（本週不打工）', style: 'secondary',
      enabled: () => !lifeWeek().workPaused, tip: LIFE_TEXT.reason.paused, onClick: () => School.askPause() });
    this.allBtns = this.rowBtns.concat([this.remBtn, this.pauseBtn]);
    this._warnOnce();
  },

  /** 學業有警訊或考試週還沒考：每週進學校時提醒一次，並提供補救選項 */
  _warnOnce() {
    const f = academicForecast(), lp = lifeProg(), T = LIFE_TEXT.warn, C = CONFIG;
    const examLeft = isExamWeek() && !lifeWeek().examTaken;
    if (!(f.warn || examLeft) || lp.warnedWeek === player.week) return;
    lp.warnedWeek = player.week;
    const lines = [];
    if (f.fail) lines.push(tpl(T.failSoon, { a: f.acad, line: C.ACADEMICS_WARN_LINE, fee: UI.fmt(C.RETAKE_FEE) }));
    else if (f.warn) lines.push(tpl(T.warnNow, { a: f.acad, line: C.ACADEMICS_WARN_LINE, n: f.n }));
    if (examLeft) lines.push(T.exam);
    const buttons = [];
    if (f.warn) {
      buttons.push({ label: '去暑修', onClick: () => School.remedial() });
      buttons.push({ label: '請假減班', onClick: () => School.askPause() });
    }
    buttons.push({ label: '知道了', primary: !f.warn, cancel: true });
    UI.dialog({ title: LIFE_TEXT.school.warnTitle, icon: '⚠️', body: lines.join('\n\n'), buttons });
  },

  update() {
    for (const b of this.rowBtns) b.tip = School.check(b._id).reason;
    this.remBtn.tip = School.remedialCheck().reason;
  },

  _wrap(s, w, size) {
    const k = size + '|' + w + '|' + s;
    if (!this._wc[k]) { push(); textStyle(NORMAL); textSize(size); this._wc[k] = UI.wrap(s, w); pop(); }
    return this._wc[k];
  },

  draw() {
    const C = CONFIG.COLORS, A = CONFIG.ACTIONS, R = LIFE_RULES.remedial, w = lifeWeek();
    background('#edf3e6');
    push();
    textAlign(LEFT, CENTER); textStyle(BOLD); textSize(24); fill(C.text);
    text('🏫 學校', 170, 82);
    pop();

    // 左：行動列表
    UI.card(24, 112, 600, 344, 14);
    SCHOOL_MENU.forEach((m, i) => {
      const a = A[m.id], y = 122 + i * 66, id = m.id, ok = School.check(id).ok;
      push();
      noStroke(); fill('#f6f8fc'); rect(36, y, 576, 58, 10);
      textAlign(CENTER, CENTER); textSize(26); fill(C.text); text(m.icon, 62, y + 29);
      textAlign(LEFT, CENTER); textStyle(BOLD); textSize(16); fill(ok || id === 'exam' ? C.text : '#8a94a3'); text(a.label, 90, y + 18);
      textStyle(NORMAL); textSize(12); fill(C.textMuted); text(m.note, 170, y + 18);
      textSize(13); fill('#46556a'); text(School.effectText(id), 90, y + 41);
      if (a.perWeek != null) { textAlign(RIGHT, CENTER); fill(C.textMuted); text('本週 ' + School.used(id) + '/' + a.perWeek, 488, y + 29); }
      pop();
    });

    // 左下：補救
    UI.card(24, 466, 600, 110, 14);
    push();
    textAlign(LEFT, CENTER); textStyle(BOLD); textSize(15); fill(C.text); text('補救選項', 44, 486);
    textStyle(NORMAL); textSize(12); fill(C.textMuted);
    text('暑修：AP ' + R.ap + '・' + R.hours + ' 小時・體力 ' + fmtSigned(R.energy) + '・學業 ' + fmtSigned(R.academics) +
      '（本學期 ' + lifeProg().remedialTotal + '/' + R.perSemester + '）', 44, 552);
    text('請假減班：本週不能打工，上課／作業／自習學業各 +' + LIFE_RULES.workPause.studyBonus, 44, 566);
    pop();

    this._drawStatus();
    UI.drawAll(this.ui);
    UI.drawAll(this.allBtns);
  },

  _drawStatus() {
    const C = CONFIG.COLORS, K = CONFIG, pr = player.progress, w = lifeWeek(), f = academicForecast(), lp = lifeProg();
    const x = 640, W = 296;
    UI.card(x, 112, W, 464, 14);
    push();
    textAlign(LEFT, CENTER); textStyle(BOLD); textSize(16); fill(C.text); text('📈 學業狀況', x + 18, 136);
    // 學業條（標出 30／40／60）
    const bx = x + 18, bw = W - 36;
    noStroke(); fill('#e6ebf3'); rect(bx, 154, bw, 14, 7);
    fill(player.academics < K.ACADEMICS_FAIL_LINE ? C.danger : (player.academics < K.ACADEMICS_WARN_LINE ? '#f59e3d' : C.academics));
    if (player.academics > 0) rect(bx, 154, Math.max(14, bw * player.academics / 100), 14, 7);
    stroke(255); strokeWeight(2);
    for (const v of [K.ACADEMICS_FAIL_LINE, K.ACADEMICS_WARN_LINE, K.EXAM_PASS_LINE]) line(bx + bw * v / 100, 154, bx + bw * v / 100, 168);
    noStroke(); textStyle(NORMAL); textSize(12); fill(C.textMuted);
    text('被當 ' + K.ACADEMICS_FAIL_LINE + '　警戒 ' + K.ACADEMICS_WARN_LINE + '　及格 ' + K.EXAM_PASS_LINE, bx, 182);
    textAlign(RIGHT, CENTER); textStyle(BOLD); textSize(14); fill(C.text); text(player.academics + ' / 100', bx + bw, 136);

    // 數字列
    textStyle(NORMAL); textSize(13);
    const rows = [
      ['連續低於警戒線', pr.warnWeeks + ' 週'], ['已被當', pr.failedCourses + ' 科'], ['作業完成', lp.homeworkDone + ' 份'],
      ['期中（第 ' + K.MIDTERM_WEEK + ' 週）', pr.midtermScore === null ? '—' : String(pr.midtermScore)],
      ['期末（第 ' + K.FINAL_WEEK + ' 週）', pr.finalScore === null ? '—' : String(pr.finalScore)]
    ];
    rows.forEach((r, i) => {
      const yy = 202 + i * 20;
      textAlign(LEFT, CENTER); fill(C.textMuted); text(r[0], bx, yy);
      textAlign(RIGHT, CENTER); fill(C.text); text(r[1], bx + bw, yy);
    });
    pop();

    // 結算預估（事實陳述，不給建議）
    let msg, col, bg;
    if (f.fail) { msg = tpl(LIFE_TEXT.warn.failSoon, { a: f.acad, line: K.ACADEMICS_WARN_LINE, fee: UI.fmt(K.RETAKE_FEE) }); col = '#a12a22'; bg = C.badBg; }
    else if (f.warn) { msg = tpl(LIFE_TEXT.warn.warnNow, { a: f.acad, line: K.ACADEMICS_WARN_LINE, n: f.n }); col = '#8a4b00'; bg = '#fff1d6'; }
    else { msg = '目前沒有學業警示。'; col = '#1f6b3d'; bg = C.goodBg; }
    if (isExamWeek() && !w.examTaken) { msg += '\n' + LIFE_TEXT.warn.exam; if (!f.warn) { col = '#8a4b00'; bg = '#fff1d6'; } }
    const lines = []; for (const para of msg.split('\n')) for (const l of this._wrap(para, W - 52, 13)) lines.push(l);
    const bh = Math.min(150, lines.length * 18 + 18);
    push();
    noStroke(); fill(bg); rect(x + 14, 312, W - 28, bh, 10);
    fill(col); textAlign(LEFT, TOP); textSize(13); textStyle(NORMAL);
    lines.slice(0, 7).forEach((l, i) => text(l, x + 26, 322 + i * 18));
    // 本週摘要
    const sy = 312 + bh + 18;
    fill(C.text); textStyle(BOLD); textSize(14); textAlign(LEFT, CENTER); text('📋 本週摘要', bx, sy);
    textStyle(NORMAL); textSize(13);
    const sum = [
      ['打工', w.workShifts + ' 班・淨收入 $' + UI.fmt(w.workEarned)],
      ['上學', w.schoolActions + ' 次・學業 ' + (w.acadFromSchool ? fmtSigned(w.acadFromSchool) : '±0')],
      ['運動', w.exerciseCount + ' 次']
    ];
    if (w.workPaused) sum.push(['本週', '已請假減班']);
    sum.forEach((r, i) => {
      const yy = sy + 24 + i * 20;
      textAlign(LEFT, CENTER); fill(C.textMuted); text(r[0], bx, yy);
      textAlign(RIGHT, CENTER); fill(C.text); text(r[1], bx + bw, yy);
    });
    pop();
  },

  mousePressed(x, y) {
    if (UI.clickAll(this.ui, x, y)) return true;
    return UI.clickAll(this.allBtns, x, y);
  }
};

// 併入場景表：用真正的生活鎮、打工、學校取代 map.js 裡「建置中」的 lifeTown
Object.assign(MapScenes, { lifeTown: LifeTownScene, job: JobScene, school: SchoolScene });

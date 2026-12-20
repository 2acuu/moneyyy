'use strict';
/* =====================================================================
 * events.js — 突發事件觸發引擎（SPEC 6.4、7.2 步驟 8、Step 10 的非詐騙部分）
 *
 * 觸發時機：
 *   1) 每次切換場景（SceneManager._enter 之後）依 CONFIG.HARD.EVENT_CHANCE_PER_SCENE 抽一次；
 *   2) 每天結束後（Day.end 步驟 8 會呼叫 EventEngine.rollDay()）：每週第 1 天（週結算之後）
 *      有 50% 預先排入一件事件，其他日子 12%；排入的事件會在「下一次進入場景」時彈出。
 * 避免連續觸發：每件事件有 cooldownWeeks／once；同類型至少隔 typeCooldownWeeks 週；
 *   每週最多 EVENT_MAX_PER_WEEK 件、每天最多 1 件、兩件之間至少隔 minSceneGap 次切換場景；
 *   有對話框開著時不會彈出（等對話框關閉）；開局設定、標題、結局、週報告畫面不觸發。
 * 付款（有沒有預備金，結果明顯不同）：
 *   現金／活存夠 → 直接付；不夠 → 讓玩家選「預備金（不負債）」「刷卡」「分期／借款」；
 *   刷卡、分期、借款都會產生負債與心情壓力；全部都不行才會變成欠繳。
 *   分期與借款一律寫成 player.debt.installments 的一筆，月初帳務（Payday.run）會自動扣款。
 * 統計：player.stats.events（總覽）＋既有欄位 totalIncome／totalSpend／spendByKind／
 *   impulseSpend／emergencyWithdrawals／feesPaid（金錢一律走 Finance，不直接改 player.money）。
 * 資料在 data/events.js；詐騙類（fraud）留到 Step 7B。
 * 載入位置：home.js 之後、main.js 之前（也可以放在 main.js 之後，掛鉤在 DOMContentLoaded 才安裝）。
 * ===================================================================== */

const EventEngine = {
  _armed: null,          // { scene, at, until }：已決定要觸發，等場景畫面出來且沒有對話框
  _installed: false,

  /* =====================================================================
   * 狀態
   * ===================================================================== */
  state() {
    if (!world.events) world.events = {};
    const s = world.events;
    if (!s.pending) s.pending = [];                 // [{ id, week }] 預先排入
    if (!s.cooldowns) s.cooldowns = {};
    if (!s.seen) s.seen = {};
    if (!s.scheduled) s.scheduled = [];             // [{ id, week }] 連鎖事件（followUp）
    if (!s.typeLast) s.typeLast = {};
    if (!s.weekCount) s.weekCount = { week: 0, n: 0 };
    if (!s.dayCount) s.dayCount = { key: '', n: 0 };
    if (s.sinceLast === undefined) s.sinceLast = 99;
    return s;
  },

  stats() {
    const st = player.stats;
    if (!st.events) {
      st.events = {
        total: 0, byType: {}, byId: {},
        costTotal: 0,                 // 事件造成的支出總額
        windfallTotal: 0,             // 事件帶來的收入
        coveredByEmergency: 0,        // 用預備金付掉的事件數
        coveredByCash: 0,             // 用現金／活存付掉的事件數
        fellIntoDebt: 0,              // 被迫刷卡／分期／借款／欠繳的事件數
        debtCreated: 0,               // 因事件產生的負債本金
        paid: { emergency: 0, cash: 0, card: 0, installment: 0, loan: 0, arrears: 0 },
        skipped: 0,                   // 選擇「不花錢」處理的次數
        lessons: []
      };
    }
    return st.events;
  },

  def(id) { return (typeof EVENTS !== 'undefined' ? EVENTS : []).find((e) => e.id === id) || null; },
  R() { return EVENT_RULES; },
  _maxPerWeek() { return this.R().maxPerWeek != null ? this.R().maxPerWeek : CONFIG.HARD.EVENT_MAX_PER_WEEK; },
  _chance() { return this.R().chancePerScene != null ? this.R().chancePerScene : CONFIG.HARD.EVENT_CHANCE_PER_SCENE; },

  /* =====================================================================
   * 安裝掛鉤：場景切換後抽事件、每幀檢查是否可以彈出
   * ===================================================================== */
  install() {
    if (this._installed) return;
    if (typeof SceneManager === 'undefined' || typeof EVENTS === 'undefined') return;
    this._installed = true;
    const self = this;
    const baseEnter = SceneManager._enter;
    SceneManager._enter = function (id, params) {
      baseEnter.call(this, id, params);
      try { self.onSceneChange(id); } catch (e) { console.error('[EventEngine] onSceneChange', e); }
    };
    const baseUpdate = SceneManager.update;
    SceneManager.update = function () {
      baseUpdate.apply(this, arguments);
      try { self.tick(); } catch (e) { console.error('[EventEngine] tick', e); self._armed = null; }
    };
    if (typeof DEBUG !== 'undefined') {
      DEBUG.event = (id) => self.trigger(id);
      DEBUG.eventList = () => EVENTS.map((e) => e.id);
      DEBUG.eventStats = () => JSON.parse(JSON.stringify(self.stats()));
    }
    if (typeof CONFIG !== 'undefined' && CONFIG.DEV_TOOLS) this.validate();
  },

  /* =====================================================================
   * 觸發：場景切換、每日預排、每幀檢查
   * ===================================================================== */
  _sceneAllowed(id) {
    if (this.R().excludeScenes.indexOf(id) >= 0) return false;
    if (id === 'home' && SceneManager._def && SceneManager._def.setupMode) return false;
    return true;
  },

  onSceneChange(id) {
    const S = this.state();
    S.sinceLast++;
    this._armed = null;
    if (!this._sceneAllowed(id) || !player.progress.setupDone || player.progress.bankrupt) return;
    const hasQueued = S.pending.length > 0 || S.scheduled.some((x) => player.week >= x.week);
    if (hasQueued || Math.random() < this._chance()) {
      this._armed = { scene: id, at: frameCount + this.R().armDelayFrames, until: frameCount + this.R().armTimeoutFrames };
    }
  },

  tick() {
    const a = this._armed;
    if (!a) return;
    if (SceneManager.current !== a.scene || frameCount > a.until) { this._armed = null; return; }
    if (SceneManager._tr || UI.hasModal() || frameCount < a.at) return;   // 等轉場結束、對話框關閉
    this._armed = null;
    this.fireNext(a.scene);
  },

  /** Day.end 步驟 8 呼叫：每週第 1 天（週結算後）較高機率預先排入一件事件 */
  rollDay() {
    const S = this.state(), R = this.R(), W = player.week;
    if (!player.progress.setupDone || player.progress.bankrupt) return;
    S.pending = S.pending.filter((x) => W - x.week < R.pendingExpireWeeks);
    if (S.pending.length) return;
    const chance = player.day === 1 ? R.newWeekPendingChance : R.dailyPendingChance;
    if (Math.random() >= chance) return;
    const ev = this._weighted(this._pool(null));
    if (ev) S.pending.push({ id: ev.id, week: W });
  },

  /** 全域條件：每週／每天上限、間隔、有沒有對話框 */
  _gatesOpen(relaxGap) {
    const S = this.state(), W = player.week, R = this.R();
    if (!player.progress.setupDone || player.progress.bankrupt) return false;
    if (UI.hasModal() || SceneManager._tr) return false;
    const wc = S.weekCount.week === W ? S.weekCount.n : 0;
    if (wc >= this._maxPerWeek()) return false;
    const key = W + '-' + player.day;
    const dc = S.dayCount.key === key ? S.dayCount.n : 0;
    if (dc >= R.maxPerDay) return false;
    if (!relaxGap && S.sinceLast < R.minSceneGap) return false;
    return true;
  },

  fireNext(scene) {
    const S = this.state(), W = player.week;
    // 1) 連鎖事件（followUp）到期：優先，不受場景間隔限制
    const due = S.scheduled.find((x) => W >= x.week && this.def(x.id));
    if (due && this._gatesOpen(true)) {
      const ev = this.def(due.id);
      S.scheduled.splice(S.scheduled.indexOf(due), 1);
      this.fire(ev);
      return true;
    }
    if (!this._gatesOpen(false)) return false;
    // 2) 預先排入的事件
    while (S.pending.length) {
      const q = S.pending.shift();
      const ev = this.def(q.id);
      if (ev && W - q.week < this.R().pendingExpireWeeks && this._eligible(ev, scene) && this._typeOk(ev)) { this.fire(ev); return true; }
    }
    if (typeof FraudCenter !== 'undefined' && Math.random() < FraudCenter.chance() && FraudCenter.fire(null)) {
  S.sinceLast = 0;
  if (S.weekCount.week !== W) S.weekCount = { week: W, n: 0 };
  S.weekCount.n++;
  const key = W + '-' + player.day;
  if (S.dayCount.key !== key) S.dayCount = { key, n: 0 };
  S.dayCount.n++;
  return true;
    }
    // 3) 隨機抽選
    const ev = this._weighted(this._pool(scene));
    if (!ev) return false;
    this.fire(ev);
    return true;
  },

  /** 測試用：直接觸發指定事件（DEBUG.event('phone_broken')），忽略機率、冷卻與條件 */
  trigger(id) {
    const ev = this.def(id);
    if (!ev) { console.warn('[EventEngine] 找不到事件：', id); return false; }
    if (UI.hasModal()) { console.warn('[EventEngine] 有對話框開著，稍後再試'); return false; }
    this.fire(ev);
    return true;
  },

  /* =====================================================================
   * 抽選：條件、冷卻、權重
   * ===================================================================== */
  _sceneOk(spec, scene) {
    if (scene === null) return !spec || spec === 'any';      // 預先排入：只挑「任何場景都可以」的
    if (!spec || spec === 'any') return true;
    return Array.isArray(spec) ? spec.indexOf(scene) >= 0 : spec === scene;
  },

  _typeOk(ev) {
    const last = this.state().typeLast[ev.type];
    return last === undefined || player.week - last >= this.R().typeCooldownWeeks;
  },

  _eligible(ev, scene) {
    const T = ev.trigger || {}, S = this.state(), W = player.week;
    if (T.minWeek && W < T.minWeek) return false;
    if (T.maxWeek && W > T.maxWeek) return false;
    if (!this._sceneOk(T.scene, scene)) return false;
    if (T.once && S.seen[ev.id]) return false;
    const last = S.cooldowns[ev.id];
    if (T.cooldownWeeks && last !== undefined && W - last < T.cooldownWeeks) return false;
    try { if (ev.condition && !ev.condition(player)) return false; } catch (e) { return false; }
    return this._visible(ev, this._makeCtx(ev)).length > 0;       // 至少要有一個玩家做得到的選項
  },

  _pool(scene) {
    return EVENTS.filter((ev) => ((ev.trigger && ev.trigger.weight !== undefined) ? ev.trigger.weight : 10) > 0 &&
      this._typeOk(ev) && this._eligible(ev, scene));
  },

  _weighted(list) {
    if (!list.length) return null;
    const w = (e) => (e.trigger && e.trigger.weight !== undefined ? e.trigger.weight : 10);
    let r = Math.random() * list.reduce((a, e) => a + w(e), 0);
    for (const e of list) { r -= w(e); if (r < 0) return e; }
    return list[list.length - 1];
  },

  /* =====================================================================
   * 事件開始：記帳、組出選單
   * ===================================================================== */
  fire(ev) {
    const S = this.state(), W = player.week, ST = this.stats();
    const ctx = this._makeCtx(ev);
    S.cooldowns[ev.id] = W;
    S.seen[ev.id] = (S.seen[ev.id] || 0) + 1;
    if (S.weekCount.week !== W) S.weekCount = { week: W, n: 0 };
    S.weekCount.n++;
    const key = W + '-' + player.day;
    if (S.dayCount.key !== key) S.dayCount = { key, n: 0 };
    S.dayCount.n++;
    S.sinceLast = 0;
    S.typeLast[ev.type] = W;
    ST.total++;
    ST.byType[ev.type] = (ST.byType[ev.type] || 0) + 1;
    ST.byId[ev.id] = (ST.byId[ev.id] || 0) + 1;
    this._applyImmediate(ev, ctx);
    this.show(ev, ctx);
    return ctx;
  },

  /** 事件變數：抽獎金額、流浪動物種類、寵物名字… */
  _makeCtx(ev) {
    const vars = {};
    for (const r of (ev.roll || [])) {
      let x = Math.random(), pick = r.options[r.options.length - 1].v;
      for (const o of r.options) { x -= o.p; if (x < 0) { pick = o.v; break; } }
      vars[r.var] = pick;
    }
    if (player.pets.length) vars.petName = player.pets[Math.floor(Math.random() * player.pets.length)].name;
    if (vars.pet) {
      vars.petLabel = { cat: '小貓', dog: '小狗', hamster: '小倉鼠' }[vars.pet] || '小動物';
      const types = typeof PET_TYPES !== 'undefined' ? PET_TYPES : [];
      const t = types.find((x) => x.id === vars.pet);
      vars.weekly = t ? t.weeklyCost : 150;
    }
    this._fmtVars(vars);
    return { ev, vars };
  },

  _fmtVars(vars) {
    for (const k of Object.keys(vars)) if (typeof vars[k] === 'number' && !/F$/.test(k)) vars[k + 'F'] = UI.fmt(vars[k]);
  },

  _applyImmediate(ev, ctx) {
    const im = ev.immediate;
    if (!im) return;
    if (im.loseCash) {
      let lost = Math.min(player.money, Math.round(player.money * im.loseCash.pct / 10) * 10, im.loseCash.max);
      lost = Math.max(0, lost);
      if (lost > 0) { Finance._take(lost, ['money']); Finance._record(lost, 'loss', 'other'); this.stats().costTotal += lost; }
      ctx.vars.lost = lost;
      ctx.vars.lostText = lost > 0 ? '現金 $' + UI.fmt(lost) + ' 也一起不見了' : '幸好裡面沒什麼現金';
      this._fmtVars(ctx.vars);
    }
  },

  /* =====================================================================
   * 選單
   * ===================================================================== */
  _val(x, ctx) {
    if (typeof x === 'function') { try { return Number(x(player, ctx)) || 0; } catch (e) { return 0; } }
    if (typeof x === 'string') return Number(ctx && ctx.vars ? ctx.vars[x] : 0) || 0;
    return Number(x) || 0;
  },
  _cost(c, ctx) { return Math.round(this._val(c.cost, ctx)); },

  _visible(ev, ctx) {
    return ev.choices.filter((c) => {
      try { if (c.condition && !c.condition(player, ctx)) return false; } catch (e) { return false; }
      const cost = this._cost(c, ctx);
      return cost <= 0 || this._methods(c, cost, ctx).some((m) => m.ok);
    });
  },

  /** 領到的錢會先落在現金的部分（用來判斷付得起） */
  _gainToCash(c, ctx) {
    const g = Math.round(this._val(c.gain, ctx));
    if (g <= 0) return 0;
    const to = c.gainTo || 'cash';
    return to === 'cash' ? g : (to === 'split' ? g - Math.floor(g / 2) : 0);
  },

  _quote(principal, months, feeRate) {
    const fee = Math.round(principal * feeRate), total = principal + fee, monthly = Math.ceil(total / months);
    let apr = 0;
    if (fee > 0) {
      let lo = 0, hi = 0.2;
      for (let i = 0; i < 50; i++) {
        const r = (lo + hi) / 2, pv = monthly * (1 - Math.pow(1 + r, -months)) / r;
        if (pv > principal) lo = r; else hi = r;
      }
      apr = ((lo + hi) / 2) * 12;
    }
    return { fee, total, monthly, apr };
  },

  _debtOk(newMonthly) {
    const exist = player.debt.installments.reduce((a, i) => a + (i.monthlyPay || 0), 0);
    return exist + newMonthly <= Math.max(1, player.income.allowance) * this.R().maxDebtRatio;
  },

  /** 這個選項可用的借款／分期方案（含試算） */
  _plans(c, cost) {
    const pm = c.payMethods || [], R = this.R(), cand = [];
    if (pm.indexOf('installment') >= 0) {
      cand.push(Object.assign({ key: 'installment', short: '商家分期', label: '商家分期' }, R.installmentDefault, c.installment || {}));
    }
    if (pm.indexOf('loan') >= 0) { cand.push(R.loanPlans.friend); cand.push(R.loanPlans.credit); }
    const out = [];
    for (const p of cand) {
      if (p.maxAmount && cost > p.maxAmount) continue;
      const q = this._quote(cost, p.months, p.feeRate);
      if (!p.exemptRatio && !this._debtOk(q.monthly)) continue;
      out.push(Object.assign({}, p, { quote: q }));
    }
    return out;
  },

  _methods(c, cost, ctx) {
    const pm = c.payMethods || ['cash'], out = [];
    if (pm.indexOf('emergency') >= 0) out.push({ id: 'emergency', ok: player.savings.emergencyFund >= cost, avail: player.savings.emergencyFund });
    if (pm.indexOf('cash') >= 0) {
      const a = player.money + player.savings.balance + this._gainToCash(c, ctx);
      out.push({ id: 'cash', ok: a >= cost, avail: a });
    }
    if (pm.indexOf('card') >= 0) { const a = Finance._avail('card'); out.push({ id: 'card', ok: a >= cost, avail: a }); }
    const plans = this._plans(c, cost);
    if (pm.indexOf('installment') >= 0 || pm.indexOf('loan') >= 0) out.push({ id: 'borrow', ok: plans.length > 0, plans });
    return out;
  },

  _statusLine(ev, ctx, chs) {
    const ef = player.savings.emergencyFund;
    const lines = ['💰 現金 $' + UI.fmt(player.money) + '｜預備金 $' + UI.fmt(ef)];
    const maxCost = ev.typicalCost || chs.reduce((a, c) => Math.max(a, this._cost(c, ctx)), 0);
    if (maxCost > 0) lines.push(ef >= maxCost ? '🛟 預備金足以應付這件事' : '⚠ 預備金不夠應付這件事');
    return lines;
  },

  show(ev, ctx) {
    const chs = this._visible(ev, ctx);
    if (!chs.length) return;
    const lines = [tpl(ev.text, ctx.vars), ''];
    for (const l of this._statusLine(ev, ctx, chs)) lines.push(l);
    lines.push('');
    for (const c of chs) {
      const cost = this._cost(c, ctx);
      lines.push('▸ ' + c.label + (cost > 0 ? '（$' + UI.fmt(cost) + '）' : '') + '：' + tpl(c.desc || '', ctx.vars));
    }
    ctx._canBack = chs.length > 1;
    UI.dialog({
      title: ev.name, icon: ev.icon || '📌', body: lines.join('\n'),
      buttons: chs.map((c) => ({ label: c.label, onClick: () => this.choose(ev, c, ctx) }))
    });
  },

  /* =====================================================================
   * 選擇 → 付款
   * ===================================================================== */
  choose(ev, c, ctx) {
    const cost = this._cost(c, ctx);
    if (cost <= 0) { this.commit(ev, c, ctx, { id: 'none' }); return; }
    const ms = this._methods(c, cost, ctx);
    const cash = ms.find((m) => m.id === 'cash');
    if (cash && cash.ok) { this.commit(ev, c, ctx, { id: 'cash' }); return; }   // 手邊的錢夠，直接付
    if (!ms.some((m) => m.ok)) { this.commit(ev, c, ctx, { id: 'arrears' }); return; }
    this.askPay(ev, c, ctx, cost, ms);
  },

  askPay(ev, c, ctx, cost, ms) {
    const lines = [c.label + '　需要 $' + UI.fmt(cost), '手邊現金與活存不夠付，要怎麼處理？', ''];
    const buttons = [];
    for (const m of ms) {
      if (m.id === 'emergency') {
        lines.push(m.ok ? '・預備金（剩 $' + UI.fmt(m.avail) + '）：不用負債' : '・預備金只有 $' + UI.fmt(m.avail) + '，不夠付');
        if (m.ok) buttons.push({ label: '預備金', onClick: () => this.commit(ev, c, ctx, { id: 'emergency' }) });
      } else if (m.id === 'card') {
        lines.push(m.ok ? '・刷信用卡（剩 $' + UI.fmt(m.avail) + '）：沒全額繳清要付年息 ' + Math.round(CONFIG.CARD_APR * 100) + '%' : '・信用卡額度不夠');
        if (m.ok) buttons.push({ label: '刷卡', onClick: () => this.commit(ev, c, ctx, { id: 'card' }) });
      } else if (m.id === 'borrow') {
        lines.push(m.ok ? '・分期／借款：每月扣款，付不出來會欠繳' : '・你目前的還款負擔太重，借不到錢');
        if (m.ok) buttons.push({ label: '借款分期', onClick: () => this.askPlan(ev, c, ctx, cost, ms, m.plans) });
      }
    }
    if (ctx._canBack) buttons.push({ label: '返回', cancel: true, onClick: () => this.show(ev, ctx) });
    UI.dialog({ title: '怎麼付款？', icon: '💳', body: lines.join('\n'), buttons });
  },

  askPlan(ev, c, ctx, cost, ms, plans) {
    const lines = ['借款／分期金額：$' + UI.fmt(cost), ''];
    for (const p of plans) {
      const q = p.quote;
      lines.push('・' + p.label + '：' + p.months + ' 期，每月 $' + UI.fmt(q.monthly) + '，總付 $' + UI.fmt(q.total) +
        (q.fee > 0 ? '（利息／手續費 $' + UI.fmt(q.fee) + '，年利率約 ' + (q.apr * 100).toFixed(1) + '%）' : '（免利息）') +
        (p.note ? '　' + p.note : ''));
    }
    lines.push('', '從下次月初開始扣款；付不出來會欠繳，連續 2 個月欠繳就會破產。');
    const buttons = plans.map((p) => ({ label: p.short, onClick: () => this.commit(ev, c, ctx, { id: p.key, plan: p }) }));
    buttons.push({ label: '返回', cancel: true, onClick: () => this.askPay(ev, c, ctx, cost, ms) });
    UI.dialog({ title: '借款／分期方案', icon: '📆', body: lines.join('\n'), buttons });
  },

  /* =====================================================================
   * 結果：領錢 → 付款 → 效果 → 統計 → 顯示結果與學習重點
   * ===================================================================== */
  commit(ev, c, ctx, method) {
    const ST = this.stats(), S = this.state();
    const cost = this._cost(c, ctx);
    const cat = c.category || ev.type, kind = c.kind || 'need';
    const sum = { group: 'none', debt: false, pay: [], notes: [], eff: [], moodExtra: 0, extraEff: {} };

    // A. 領錢（發票、紅包、獎學金…）
    const gain = Math.round(this._val(c.gain, ctx));
    if (gain > 0) this._applyGain(c, gain, sum);

    // B. 付款
    if (cost > 0) this._pay(ev, c, ctx, cost, cat, kind, method, sum);
    else if (c.arrears) this._arrears(c.arrears, cat, kind, sum);
    else ST.skipped += (ev.type === 'windfall' || ev.type === 'social') ? 0 : 1;

    // C. 效果（選項本身＋付款方式造成的差異）
    const effs = [c.effects || {}, (c.effectsByMethod || {})[sum.group] || {}];
    if (sum.debt) effs.push((c.effectsByMethod || {}).debt || {});
    const rm = this.R().methodMood[sum.group];
    sum.moodExtra += rm || 0;
    if (sum.moodExtra) effs.push({ mood: sum.moodExtra });
    this._applyEffects(this._mergeEffects(effs), sum);

    // D. 特殊動作
    if (c.special === 'adoptPet') this._adopt(ctx, sum);
    if (c.followUp && !S.scheduled.some((x) => x.id === c.followUp.id)) {
      S.scheduled.push({ id: c.followUp.id, week: player.week + c.followUp.afterWeeks });
    }

    // E. 統計
    if (cost > 0) ST.costTotal += cost;
    if (ST.lessons.indexOf(ev.id) < 0) ST.lessons.push(ev.id);

    // F. 結果畫面（含一句學習重點）
    this._showResult(ev, c, ctx, sum);
  },

  _applyGain(c, gain, sum) {
    const to = c.gainTo || 'cash', ST = this.stats();
    Finance.earn(gain, 'event');
    ST.windfallTotal += gain;
    const move = (amt, dest) => {
      if (amt <= 0) return;
      Finance.deposit(amt, dest);
    };
    if (to === 'emergency') { move(gain, 'emergency'); sum.pay.push('💰 獲得 $' + UI.fmt(gain) + '，存進預備金'); }
    else if (to === 'savings') { move(gain, 'savings'); sum.pay.push('💰 獲得 $' + UI.fmt(gain) + '，存進活存'); }
    else if (to === 'split') {
      const half = Math.floor(gain / 2);
      move(half, 'emergency');
      sum.pay.push('💰 獲得 $' + UI.fmt(gain) + '，其中 $' + UI.fmt(half) + ' 存進預備金');
    } else if (to === 'card') {
      const pay = Math.min(gain, player.debt.cardBalance);
      Finance.cardRepay(pay);
      sum.pay.push('💰 獲得 $' + UI.fmt(gain) + '，其中 $' + UI.fmt(pay) + ' 還了卡債');
    } else sum.pay.push('💰 獲得 $' + UI.fmt(gain));
  },

  _pay(ev, c, ctx, cost, cat, kind, method, sum) {
    const ST = this.stats(), id = method.id;
    const partsText = (p) => ['money:現金', 'savings:活存', 'emergency:預備金', 'card:信用卡']
      .filter((x) => p[x.split(':')[0]] > 0).map((x) => x.split(':')[1] + ' $' + UI.fmt(p[x.split(':')[0]])).join('、');
    if (id === 'cash' || id === 'emergency' || id === 'card') {
      const methods = id === 'cash' ? ['cash', 'savings'] : [id];
      const r = Finance.pay(cost, cat, { kind, methods });
      if (!r.ok) { this._arrears(cost, cat, kind, sum); return; }   // 狀態在對話中改變：保險起見記為欠繳
      sum.group = id;
      sum.pay.push('💳 付款：' + partsText(r.parts));
      if (id === 'emergency') { ST.paid.emergency++; ST.coveredByEmergency++; sum.notes.push('預備金剩 $' + UI.fmt(player.savings.emergencyFund) + '，記得補回來。'); }
      else if (id === 'cash') { ST.paid.cash++; ST.coveredByCash++; }
      else {
        ST.paid.card++; ST.fellIntoDebt++; ST.debtCreated += cost; sum.debt = true;
        sum.notes.push('卡債 $' + UI.fmt(player.debt.cardBalance) + '，沒全額繳清每週會滾利息。');
      }
    } else if (id === 'installment' || id === 'friend' || id === 'credit') {
      const p = method.plan, q = p.quote || this._quote(cost, p.months, p.feeRate);
      player.debt.installments.push({
        id: 'evt_' + player.week + '_' + player.day + '_' + player.debt.installments.length,
        name: ev.name + (id === 'installment' ? '（分期）' : '（' + p.label + '）'),
        principal: cost, months: p.months, monthsLeft: p.months, monthlyPay: q.monthly, totalFee: q.fee, source: 'event'
      });
      Finance._record(cost, cat, kind);
      if (q.fee > 0) { Finance._record(q.fee, 'fee', 'other'); player.stats.feesPaid += q.fee; }
      sum.group = id === 'installment' ? 'installment' : 'loan';
      sum.debt = true;
      sum.moodExtra += (id === 'installment' ? 0 : (p.mood || 0));
      ST.paid[sum.group]++; ST.fellIntoDebt++; ST.debtCreated += cost;
      sum.pay.push('📆 ' + p.label + '：' + p.months + ' 期，每月 $' + UI.fmt(q.monthly) + '（總付 $' + UI.fmt(q.total) + '）');
      sum.notes.push('從下次月初開始扣款，付不出來會欠繳。');
    } else {
      this._arrears(cost, cat, kind, sum);
    }
  },

  /** 付不出來（或選擇先欠著）：記為欠繳，含罰金；下次月初優先補繳 */
  _arrears(base, cat, kind, sum) {
    const ST = this.stats(), pen = Math.ceil(base * (1 + CONFIG.HARD.ARREARS_PENALTY_RATE));
    player.debt.arrears += pen;
    Finance._record(base, cat, kind);
    Finance._record(pen - base, 'fee', 'fixed');
    player.stats.feesPaid += pen - base;
    sum.group = 'arrears'; sum.debt = true;
    ST.paid.arrears++; ST.fellIntoDebt++; ST.debtCreated += pen;
    sum.pay.push('⚠ 記為欠繳 $' + UI.fmt(pen) + '（含 ' + Math.round(CONFIG.HARD.ARREARS_PENALTY_RATE * 100) + '% 罰金）');
    sum.notes.push('下次月初會優先補繳；連續 ' + CONFIG.HARD.BANKRUPT_MISSED_MONTHS + ' 個月欠繳就會破產。');
  },

  _mergeEffects(list) {
    const out = {};
    for (const e of list) for (const k of Object.keys(e)) {
      if (typeof e[k] === 'number') out[k] = (out[k] || 0) + e[k]; else out[k] = e[k];
    }
    return out;
  },

  _applyEffects(e, sum) {
    const L = { energy: '體力', mood: '心情', academics: '學業' };
    for (const k of ['energy', 'mood', 'academics']) {
      if (e[k]) { const d = Player.add(k, e[k]); if (d) sum.eff.push(L[k] + ' ' + fmtSigned(d)); }
    }
    if (e.ap) {
      const n = Math.min(player.ap, Math.abs(e.ap));
      if (n > 0 && Player.spendAp(n)) sum.eff.push('AP −' + n);
    }
    if (e.social) { player.weekly.socialCount += e.social; sum.eff.push('聚會 +' + e.social + ' 次'); }
    if (e.petHappiness) {
      for (const p of player.pets) p.happiness = Player.clamp(p.happiness + e.petHappiness, 0, 100);
      if (player.pets.length) sum.eff.push('寵物快樂度 ' + fmtSigned(e.petHappiness));
    }
    if (e.rentDelta) {
      player.monthlyFixed.rent = Math.max(0, (player.monthlyFixed.rent || 0) + e.rentDelta);
      sum.eff.push('每月房租 ' + fmtSigned(e.rentDelta));
    }
    if (e.loseItem) this._loseItem(e.loseItem, sum);
    if (e.hours && player.clock && typeof Clock !== 'undefined' && Clock.advance &&
        CONFIG.CLOCK.DAY_LENGTH_MIN - player.clock.elapsed >= e.hours * 60) Clock.advance(e.hours * 60);
  },

  _loseItem(id, sum) {
    if (!player.inventory[id]) return;
    delete player.inventory[id];
    const modes = typeof COMMUTE_MODES !== 'undefined' ? COMMUTE_MODES : {};
    for (const k of Object.keys(modes)) {
      if (modes[k].needsItem === id && player.monthlyFixed.commuteMode === k) {
        player.monthlyFixed.commuteMode = 'walk';
        player.monthlyFixed.commute = 0;
        sum.eff.push('通勤方式改回步行');
      }
    }
  },

  _adopt(ctx, sum) {
    if (player.pets.length >= CONFIG.PET_MAX) { sum.eff.push('寵物已達上限'); return; }
    const types = typeof PET_TYPES !== 'undefined' ? PET_TYPES
      : [{ id: 'cat', weeklyCost: 150, defaultName: '小花' }, { id: 'dog', weeklyCost: 200, defaultName: '旺財' }];
    const t = types.find((x) => x.id === ctx.vars.pet) || types[0];
    let nm = t.defaultName;
    if (player.pets.some((x) => x.name === nm)) nm += (player.pets.length + 1);
    player.pets.push({
      id: 'pet_e' + player.week + '_' + player.pets.length, type: t.id, name: nm, weeklyCost: t.weeklyCost,
      happiness: typeof PET_START_HAPPINESS !== 'undefined' ? PET_START_HAPPINESS : 50,
      outfit: null, adoptedWeek: player.week, source: 'event'
    });
    sum.eff.push('領養了 ' + nm + '（每週飼料 $' + UI.fmt(t.weeklyCost) + '）');
  },

  _pick(t, group, isDebt) {
    if (!t) return '';
    if (typeof t === 'string') return t;
    return t[group] || (isDebt && t.debt) || t.default || '';
  },

  _showResult(ev, c, ctx, sum) {
    const v = ctx.vars, lines = [];
    const res = this._pick(c.result, sum.group, sum.debt);
    if (res) lines.push(tpl(res, v), '');
    for (const s of sum.pay) lines.push(s);
    if (sum.eff.length) lines.push('📈 ' + sum.eff.join('　'));
    for (const s of sum.notes) lines.push('・' + s);
    const les = this._pick(c.lesson || ev.lesson, sum.group, sum.debt);
    if (les) lines.push('', '💡 學習重點：' + tpl(les, v));
    UI.dialog({ title: ev.name + '・結果', icon: ev.icon || '📌', body: lines.join('\n') });
  },

  /* =====================================================================
   * 開發檢查（CONFIG.DEV_TOOLS 時在開機後印在 Console）
   * ===================================================================== */
  validate() {
    const errs = [], ids = {}, types = Object.keys(this.R().typeLabel);
    for (const ev of EVENTS) {
      if (ids[ev.id]) errs.push('事件 id 重複：' + ev.id);
      ids[ev.id] = true;
      if (types.indexOf(ev.type) < 0) errs.push(ev.id + '：type 不在清單內（' + ev.type + '）');
      if (!ev.text || !ev.lesson) errs.push(ev.id + '：缺少 text 或 lesson');
      if (!Array.isArray(ev.choices) || ev.choices.length < 2 || ev.choices.length > 3) errs.push(ev.id + '：選項要 2–3 個');
      let safe = false;
      for (const c of (ev.choices || [])) {
        if (!c.label || !c.result) errs.push(ev.id + '：選項缺少 label 或 result');
        if (c.label && Array.from(c.label).length > 5) errs.push(ev.id + '：按鈕字太長（' + c.label + '）');
        if (!(typeof c.cost === 'number' ? c.cost > 0 : !!c.cost) || (c.payMethods || []).some((m) => m === 'installment' || m === 'loan')) safe = true;
        if (c.followUp && !this.def(c.followUp.id)) errs.push(ev.id + '：followUp 找不到 ' + c.followUp.id);
      }
      if (!safe) errs.push(ev.id + '：沒有「不花錢或可以借款」的選項，沒錢的玩家會被卡住');
    }
    const n = EVENTS.length;
    console.info('[事件] 共 ' + n + ' 件（' + types.map((t) => t + ' ' + EVENTS.filter((e) => e.type === t).length).join('／') + '）');
    if (errs.length) console.error('[事件] 發現問題：\n' + errs.join('\n'));
    return errs.length === 0;
  }
};

// 不論載入順序，等所有 script 載入完（DOMContentLoaded）、p5 setup 之前安裝掛鉤
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => EventEngine.install());
else EventEngine.install();

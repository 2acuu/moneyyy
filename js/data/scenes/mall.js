'use strict';
/* =====================================================================
 * scenes/mall.js — 百貨鎮（SPEC 4.1 的 mall 場景）
 *   六個分類頁籤、購買前標記「需要／想要」與消費類型、衝動消費情境、
 *   刮刮樂與樂透、車輛分期、通勤方式切換。
 * 資料在 data/items.js；本檔載入位置：home.js 之後、main.js 之前。
 * 本檔在 player.stats.shop、player.progress.mall 下記錄額外統計（第一次用到才建立）。
 * ===================================================================== */

// 版面常數（程式用）
const MALL_LAYOUT = { perPage: 6, cols: 3, x0: 24, y0: 156, cardW: 292, cardH: 186, gapX: 18, gapY: 10 };

/* ---------------- 統計與狀態 ---------------- */

/** 百貨鎮統計（雷達圖／期末回饋可讀取）：標記、消費類型、衝動情境、刮刮樂與樂透 */
function shopStats() {
  const s = player.stats;
  if (!s.shop) {
    s.shop = {
      purchases: 0,
      marks: { need: { n: 0, amt: 0 }, want: { n: 0, amt: 0 } },   // 玩家標記「需要／想要」
      markRight: 0, markWrong: 0,                                  // 標記和商品實際性質相符／不符
      types: {},                                                   // 玩家選的消費類型 { id: {n, amt} }
      scenarios: 0, impulseBuys: 0, impulseAmt: 0, impulseResisted: 0,
      scratchCount: 0, scratchSpend: 0, scratchWin: 0,
      lottoCount: 0, lottoSpend: 0, lottoWin: 0
    };
    for (const t of SPEND_TYPES) s.shop.types[t.id] = { n: 0, amt: 0 };
  }
  return s.shop;
}

/** 百貨鎮執行期狀態：情境冷卻、本週情境次數 */
function mallState() {
  const pr = player.progress;
  if (!pr.mall) pr.mall = { cooldowns: {}, impulseWeek: 0, impulseCount: 0 };
  return pr.mall;
}

/* ---------------- 小工具 ---------------- */

function mallOwned(p) {
  if (!p || !p.once) return false;
  return (player.inventory[p.id] || 0) > 0 || player.house.furniture.indexOf(p.id) >= 0;
}
function mallHours(p) { return p.hours != null ? p.hours : (p.apCost || 0) * CONFIG.CLOCK.HOURS_PER_AP; }
function mallMinutesLeft() { return player.clock ? CONFIG.CLOCK.DAY_LENGTH_MIN - player.clock.elapsed : CONFIG.CLOCK.DAY_LENGTH_MIN; }
function mallSpendTypeLabel(id) { const t = SPEND_TYPES.find((x) => x.id === id); return t ? t.label : id; }

/** 刮刮樂／樂透每單位投入的期望回收金額 */
function mallLotteryEv(p) { return p.lottery.prizes.reduce((a, pr) => a + pr.prize * pr.p, 0); }

/** 某種通勤方式的月費（扣掉已買的優惠商品） */
function mallCommuteCost(modeId) {
  const m = COMMUTE_MODES[modeId];
  if (!m) return 0;
  let c = m.monthlyCost;
  for (const p of PRODUCTS) {
    if (p.commuteDiscount && mallOwned(p) && p.commuteDiscount.modes.indexOf(modeId) >= 0) c -= p.commuteDiscount.amount;
  }
  return Math.max(0, c);
}
/** 把目前通勤方式的月費同步到 player.monthlyFixed（買了優惠後呼叫） */
function mallRefreshCommute() {
  player.monthlyFixed.commute = mallCommuteCost(player.monthlyFixed.commuteMode);
}

/** 分期試算：回傳手續費、總付款、每月付款與「實質年利率」（二分法解現值） */
function mallInstallmentQuote(principal, months, feeRate) {
  const fee = Math.round(principal * feeRate);
  const total = principal + fee;
  const monthly = Math.ceil(total / months);
  let lo = 0, hi = 0.2;
  for (let i = 0; i < 50; i++) {
    const r = (lo + hi) / 2;
    const pv = r < 1e-9 ? monthly * months : monthly * (1 - Math.pow(1 + r, -months)) / r;
    if (pv > principal) lo = r; else hi = r;
  }
  return { fee, total, monthly, apr: ((lo + hi) / 2) * 12 };
}

// SPEC 7.9 的 Finance.installment：專案裡還沒有時，在這裡補上（之後 finance.js 做好可刪）
if (typeof Finance.installment !== 'function') {
  Finance.installment = function (name, principal, months, feeRate) {
    const q = mallInstallmentQuote(principal, months, feeRate);
    const rec = { id: 'inst_' + player.week + '_' + player.day + '_' + player.debt.installments.length,
      name, principal, months, monthsLeft: months, monthlyPay: q.monthly, totalFee: q.fee };
    player.debt.installments.push(rec);
    if (q.fee > 0) { Finance._record(q.fee, 'fee', 'other'); player.stats.feesPaid += q.fee; }   // 手續費計入消費
    return rec;
  };
}

/* ---------------- 商品卡片文字 ---------------- */

function mallEffectText(p) {
  const X = MALL_TEXT.effect, S = MALL_TEXT.stat, out = [];
  const e = p.effects || {};
  for (const k of ['energy', 'mood', 'academics']) if (e[k]) out.push(S[k] + ' ' + fmtSigned(e[k]));
  if (e.social) out.push(X.social);
  if (p.furniture) {
    if (p.furniture.energyBonus) out.push(tpl(X.sleep, { n: p.furniture.energyBonus }));
    if (p.furniture.moodBonus) out.push(tpl(X.weekMood, { n: p.furniture.moodBonus }));
  }
  if (p.houseLevel) out.push(tpl(X.house, { n: p.houseLevel }));
  if (p.petEffect) out.push(tpl(X.petHappy, { n: p.petEffect.happiness }));
  if (p.petOutfit) out.push(tpl(X.petHappy, { n: p.petOutfit.happiness }));
  if (p.pet) out.push(tpl(X.petWeekly, { cost: UI.fmt(p.pet.weeklyCost) }));
  if (p.commuteDiscount) {
    const names = p.commuteDiscount.modes.map((id) => (COMMUTE_MODES[id] ? COMMUTE_MODES[id].name : id)).join('、');
    out.push(tpl(X.discount, { modes: names, n: UI.fmt(p.commuteDiscount.amount) }));
  }
  if (p.appearance) out.push(X.look);
  if (p.lottery) {
    const ev = mallLotteryEv(p);
    out.push(tpl(X.ev, { ev: UI.fmt(ev), pct: Math.round(ev / p.price * 100) }));
  }
  return out.join('　');
}

function mallCostText(p) {
  const ap = p.apCost || 0, h = mallHours(p);
  if (ap > 0) return '⏱ ' + ap + ' AP・' + h + ' 小時';
  return h > 0 ? '⏱ ' + h + ' 小時' : '⏱ 不耗 AP';
}

/* ---------------- 能不能買 ---------------- */

/** 回傳 { ok, reason }；金錢不夠不在這裡擋（購買時才提示，並詢問是否刷卡） */
function mallCanBuy(p) {
  const R = MALL_TEXT.reason;
  if (p.once && mallOwned(p)) return { ok: false, reason: R.owned };
  if (p.requires) {
    for (const id of (p.requires.items || [])) {
      if (!(player.inventory[id] > 0)) {
        const r = PRODUCTS.find((x) => x.id === id);
        return { ok: false, reason: tpl(R.needItem, { name: r ? r.name : id }) };
      }
    }
    if (p.requires.houseLevel && player.house.level < p.requires.houseLevel) {
      return { ok: false, reason: tpl(R.needHouse, { n: p.requires.houseLevel }) };
    }
  }
  if ((p.petEffect || p.petOutfit) && !player.pets.length) return { ok: false, reason: R.noPet };
  if (p.petOutfit && !player.pets.some((x) => x.outfit !== p.id)) return { ok: false, reason: R.allWearing };
  if (p.pet && player.pets.length >= CONFIG.PET_MAX) return { ok: false, reason: tpl(R.petFull, { max: CONFIG.PET_MAX }) };
  if (p.weeklyLimit != null) {
    const u = player.weekly.shopLimitUse[p.id] || 0;
    if (u >= p.weeklyLimit) return { ok: false, reason: tpl(R.weekLimit, { n: u }) };
  }
  const ap = p.apCost || 0;
  if (ap > 0 && player.ap < ap) return { ok: false, reason: R.noAp };
  const hrs = mallHours(p);
  if (hrs > 0) {
    const left = mallMinutesLeft();
    if (left < hrs * 60) return { ok: false, reason: tpl(R.noTime, { h: (Math.max(0, left) / 60).toFixed(1) }) };
  }
  return { ok: true, reason: '' };
}

/** 卡片按鈕狀態：購買／穿上／已擁有 */
function mallCardState(p) {
  if (p.once && mallOwned(p)) {
    if (p.appearance) {
      const worn = Object.keys(p.appearance).every((k) => player.appearance[k] === p.appearance[k]);
      return worn ? { label: '穿著中', enabled: false, tip: '已經穿在身上了', action: 'none' }
                  : { label: '穿上', enabled: true, tip: '', action: 'wear' };
    }
    return { label: '已擁有', enabled: false, tip: MALL_TEXT.reason.owned, action: 'none' };
  }
  const c = mallCanBuy(p);
  return { label: p.lottery ? '購買一張' : (p.pet ? '領養' : '購買'), enabled: c.ok, tip: c.reason, action: 'buy' };
}

/* =====================================================================
 * Mall — 購買流程（標記 → 類型 → 付款 → 套用效果）與衝動消費情境
 * 全部使用 UI.dialog（modal），所以時鐘暫停規則與輸入規則自動成立。
 * ===================================================================== */
const Mall = {
  /** 雷達圖計入的性質：預設依商品實際性質；刮刮樂一律視為想要 */
  effectiveKind(p, mark) {
    if (p.lottery) return 'want';
    return MALL_RULES.kindSource === 'player' ? mark : p.kind;
  },

  /* ---- 步驟 1：標記需要／想要 ---- */
  startPurchase(p, ctx) {
    ctx = ctx || {};
    if (UI.hasModal()) return;
    const abort = () => { if (ctx.onAbort) ctx.onAbort(); };
    const c = mallCanBuy(p);
    if (!c.ok) { UI.toast(c.reason, { type: 'warn' }); abort(); return; }
    const T = MALL_TEXT.mark;
    const desc = NEED_WANT_OPTIONS.map((o) => o.label + '：' + o.desc).join('\n');
    UI.dialog({
      title: T.title, icon: '🤔', body: tpl(T.body, { icon: p.icon, name: p.name, price: UI.fmt(p.price), desc }),
      buttons: NEED_WANT_OPTIONS.map((o) => ({ label: o.label, onClick: () => this.askType(p, ctx, o.id) }))
        .concat([{ label: '取消', cancel: true, onClick: abort }])
    });
  },

  /* ---- 步驟 2：選消費類型 ---- */
  askType(p, ctx, mark) {
    const T = MALL_TEXT.type, abort = () => { if (ctx.onAbort) ctx.onAbort(); };
    const markLabel = NEED_WANT_OPTIONS.find((o) => o.id === mark).label;
    UI.dialog({
      title: T.title, icon: '🏷️', body: tpl(T.body, { icon: p.icon, name: p.name, price: UI.fmt(p.price), mark: markLabel }),
      buttons: SPEND_TYPES.map((t) => ({ label: t.label, onClick: () => this.choosePay(p, ctx, mark, t.id) }))
        .concat([{ label: '取消', cancel: true, onClick: abort }])
    });
  },

  /* ---- 步驟 3：付款方式 ---- */
  choosePay(p, ctx, mark, typeId) {
    if (INSTALLMENT_PLANS[p.id] && !ctx.cashOnly) {
      const T = MALL_TEXT.pay;
      UI.dialog({
        title: T.title, icon: '💰', body: tpl(T.body, { icon: p.icon, name: p.name, price: UI.fmt(p.price) }),
        buttons: [
          { label: T.cash, onClick: () => this.payCash(p, ctx, mark, typeId) },
          { label: T.installment, onClick: () => this.askPlan(p, ctx, mark, typeId) },
          { label: '取消', cancel: true, onClick: ctx.onAbort }
        ]
      });
    } else this.payCash(p, ctx, mark, typeId);
  },

  /** 現金付款；現金不夠時：能刷卡就詢問，否則提示還差多少 */
  payCash(p, ctx, mark, typeId) {
    const M = MALL_TEXT.msg, price = p.price;
    const abort = () => { if (ctx.onAbort) ctx.onAbort(); };
    if (player.money >= price) { this.settle(p, ctx, mark, typeId, 'cash'); return; }
    const short = price - player.money;
    const cashOnly = ctx.cashOnly || !!p.lottery || !!INSTALLMENT_PLANS[p.id];
    const avail = Finance._avail('card');
    if (cashOnly) { UI.toast(tpl(M.noMoneyCash, { short: UI.fmt(short) }), { type: 'warn', ms: 3000 }); abort(); return; }
    if (avail < short) { UI.toast(tpl(M.noMoneyCard, { short: UI.fmt(short), avail: UI.fmt(avail) }), { type: 'warn', ms: 3200 }); abort(); return; }
    const T = MALL_TEXT.card;
    UI.confirm({
      title: T.title, icon: '💳', okLabel: T.ok, cancelLabel: T.cancel, danger: true,
      body: tpl(T.body, { cash: UI.fmt(player.money), short: UI.fmt(short), avail: UI.fmt(avail), apr: Math.round(CONFIG.CARD_APR * 100) }),
      onOk: () => this.settle(p, ctx, mark, typeId, 'card'), onCancel: abort
    });
  },

  settle(p, ctx, mark, typeId, method) {
    const kind = this.effectiveKind(p, mark);
    const res = Finance.pay(p.price, p.category, { kind, methods: method === 'card' ? ['cash', 'card'] : ['cash'] });
    if (!res.ok) {
      UI.toast(tpl(MALL_TEXT.msg.noMoney, { short: UI.fmt(res.shortfall) }), { type: 'warn' });
      if (ctx.onAbort) ctx.onAbort();
      return;
    }
    this.afterPurchase(p, ctx, mark, typeId, p.price);
  },

  /* ---- 車輛分期 ---- */
  askPlan(p, ctx, mark, typeId) {
    const T = MALL_TEXT.installment, plans = INSTALLMENT_PLANS[p.id];
    const rows = plans.map((pl) => {
      const q = mallInstallmentQuote(p.price, pl.months, pl.feeRate);
      return tpl(T.row, { months: pl.months, monthly: UI.fmt(q.monthly), total: UI.fmt(q.total), fee: UI.fmt(q.fee), apr: (q.apr * 100).toFixed(1) });
    });
    const inst = player.debt.installments.reduce((a, i) => a + (i.monthlyPay || 0), 0);
    const body = [tpl(T.head, { name: p.name, price: UI.fmt(p.price) }), ''].concat(rows, ['',
      tpl(T.foot, { fixed: UI.fmt(Player.monthlyFixedTotal()), inst: UI.fmt(inst), allowance: UI.fmt(player.income.allowance) })]).join('\n');
    UI.dialog({
      title: T.title, icon: '📆', body,
      buttons: plans.map((pl) => ({ label: pl.months + ' 期', onClick: () => this.settleInstallment(p, ctx, mark, typeId, pl) }))
        .concat([{ label: '取消', cancel: true, onClick: ctx.onAbort }])
    });
  },

  settleInstallment(p, ctx, mark, typeId, plan) {
    const kind = this.effectiveKind(p, mark);
    Finance.installment(p.name, p.price, plan.months, plan.feeRate);   // 建立分期（手續費計入消費）
    Finance._record(p.price, p.category, kind);                         // 本金在購買當下計入消費統計
    this.afterPurchase(p, ctx, mark, typeId, p.price);
  },

  /* ---- 付款完成：統計、AP、效果、回饋 ---- */
  afterPurchase(p, ctx, mark, typeId, price) {
    this.recordStats(p, ctx, mark, typeId, price);
    if (p.weeklyLimit != null) player.weekly.shopLimitUse[p.id] = (player.weekly.shopLimitUse[p.id] || 0) + 1;
    const ap = p.apCost || 0, hrs = mallHours(p);
    if (ap > 0) Player.spendAp(ap);
    const parts = this.applyProduct(p);
    if (hrs > 0 && typeof Clock !== 'undefined' && Clock.advance) Clock.advance(hrs * 60);
    UI.toast(tpl(MALL_TEXT.msg.done, { name: p.name, effects: parts.length ? '：' + parts.join('、') : '' }), { type: 'good', ms: 3200 });
    this.feedback(p, mark, typeId);
    if (p.lottery) this.drawLottery(p, price);
    if (ctx.onDone) ctx.onDone();
  },

  /** 玩家的標記與類型寫入 player.stats.shop */
  recordStats(p, ctx, mark, typeId, price) {
    const s = shopStats();
    s.purchases++;
    s.marks[mark].n++; s.marks[mark].amt += price;
    if (!s.types[typeId]) s.types[typeId] = { n: 0, amt: 0 };
    s.types[typeId].n++; s.types[typeId].amt += price;
    if (p.kind === 'mixed' || p.kind === mark) s.markRight++; else s.markWrong++;
    if (ctx.impulse) { s.impulseBuys++; s.impulseAmt += price; }
  },

  /** 依商品資料套用效果，回傳要顯示的文字片段 */
  applyProduct(p) {
    const parts = [], S = MALL_TEXT.stat, M = MALL_TEXT.msg, e = p.effects || {};
    for (const k of ['energy', 'mood', 'academics']) {
      if (e[k]) { const d = Player.add(k, e[k]); parts.push(S[k] + ' ' + (d >= 0 ? '+' : '−') + Math.abs(d)); }
    }
    if (e.social) { player.weekly.socialCount += e.social; parts.push(MALL_TEXT.effect.social); }
    if (p.once) player.inventory[p.id] = 1;
    if (p.appearance) Object.assign(player.appearance, p.appearance);
    if (p.furniture) {
      if (player.house.furniture.indexOf(p.id) < 0) player.house.furniture.push(p.id);
      if (p.furniture.energyBonus) parts.push(tpl(MALL_TEXT.effect.sleep, { n: p.furniture.energyBonus }));
      if (p.furniture.moodBonus) parts.push(tpl(MALL_TEXT.effect.weekMood, { n: p.furniture.moodBonus }));
    }
    if (p.houseLevel) player.house.level = Math.max(player.house.level, p.houseLevel);
    if (p.commuteDiscount) { mallRefreshCommute(); parts.push('通勤月費下降（下次月初起）'); }
    if (p.petEffect) {
      for (const pet of player.pets) pet.happiness = Player.clamp(pet.happiness + p.petEffect.happiness, 0, 100);
      parts.push(tpl(MALL_TEXT.effect.petHappy, { n: p.petEffect.happiness }));
    }
    if (p.petOutfit) {
      const pet = player.pets.find((x) => x.outfit !== p.id);
      if (pet) {
        pet.outfit = p.id;
        pet.happiness = Player.clamp(pet.happiness + p.petOutfit.happiness, 0, 100);
        parts.push(tpl(M.petOutfit, { pet: pet.name, item: p.name }));
      }
    }
    if (p.pet) {
      const t = PET_TYPES.find((x) => x.id === p.pet.type) || PET_TYPES[0];
      const n = player.pets.length + 1;
      let nm = t.defaultName;
      if (player.pets.some((x) => x.name === nm)) nm += n;
      player.pets.push({ id: 'pet_' + n, type: t.id, name: nm, weeklyCost: p.pet.weeklyCost, happiness: PET_START_HAPPINESS,
        outfit: null, adoptedWeek: player.week, source: 'mall' });
      parts.push(tpl(M.petAdopt, { name: nm, cost: UI.fmt(p.pet.weeklyCost) }));
    }
    return parts;
  },

  /** 標記與類型的回饋提示（讓玩家知道判斷對不對） */
  feedback(p, mark, typeId) {
    const F = MALL_TEXT.feedback, K = MALL_TEXT.kindLabel;
    if (p.kind === 'mixed') UI.toast(F.mixed, { ms: 3600 });
    else if (p.kind === mark) UI.toast(tpl(F.markRight, { kind: K[p.kind] }), { type: 'good', ms: 2600 });
    else UI.toast(tpl(MALL_RULES.kindSource === 'product' ? F.markWrong : F.markWrongPlayer, { name: p.name, kind: K[p.kind] }), { type: 'warn', ms: 4200 });
    if (p.spendType && typeId !== p.spendType) UI.toast(tpl(F.typeHint, { type: mallSpendTypeLabel(p.spendType) }), { ms: 3200 });
  },

  /* ---- 刮刮樂／樂透開獎（期望值為負，記錄次數與總支出）---- */
  drawLottery(p, price) {
    const L = p.lottery, S = shopStats(), T = MALL_TEXT.lottery;
    let roll = Math.random(), hit = null;
    for (const pr of L.prizes) { roll -= pr.p; if (roll < 0) { hit = pr; break; } }
    const prize = hit ? hit.prize : 0;
    S[L.kind + 'Count']++; S[L.kind + 'Spend'] += price; S[L.kind + 'Win'] += prize;
    player.stats.gambleSpend += price;
    player.stats.gambleWin += prize;
    if (prize > 0) Finance.earn(prize, 'lottery');
    Player.add('mood', prize > 0 ? L.moodWin : L.moodLose);
    const spend = S[L.kind + 'Spend'], win = S[L.kind + 'Win'];
    const lines = [
      prize > 0 ? tpl(T.win, { label: hit.label, prize: UI.fmt(prize) }) : L.loseText, '',
      tpl(T.total, { count: S[L.kind + 'Count'], spend: UI.fmt(spend), win: UI.fmt(win), net: fmtSigned(win - spend) }),
      tpl(T.ev, { pct: Math.round(mallLotteryEv(p) / p.price * 100) })
    ];
    UI.dialog({ title: L.title, icon: L.icon, body: lines.join('\n') });
  },

  /* ---- 穿上已擁有的服飾 ---- */
  wear(p) {
    Object.assign(player.appearance, p.appearance);
    UI.toast(tpl(MALL_TEXT.msg.wear, { name: p.name }), { type: 'good' });
  },

  /* ---- 通勤方式切換 ---- */
  openCommuteDialog() {
    if (UI.hasModal()) return;
    const T = MALL_TEXT.commute, mf = player.monthlyFixed;
    const avail = COMMUTE_ORDER.filter((id) => { const m = COMMUTE_MODES[id]; return !m.needsItem || (player.inventory[m.needsItem] || 0) > 0; });
    const cur = COMMUTE_MODES[mf.commuteMode] || COMMUTE_MODES.walk;
    const lines = [tpl(T.now, { icon: cur.icon, name: cur.name, cost: UI.fmt(mf.commute) }), ''];
    for (const id of avail) {
      const m = COMMUTE_MODES[id];
      lines.push(tpl(T.row, { icon: m.icon, name: m.name, cost: UI.fmt(mallCommuteCost(id)), ap: m.travelAp, en: m.travelEnergy }));
    }
    lines.push('', T.foot);
    UI.dialog({
      title: T.title, icon: '🚦', body: lines.join('\n'),
      buttons: avail.map((id) => ({ label: COMMUTE_MODES[id].name, onClick: () => this.setCommute(id) }))
        .concat([{ label: '取消', cancel: true }])
    });
  },

  setCommute(id) {
    const T = MALL_TEXT.commute, mf = player.monthlyFixed, m = COMMUTE_MODES[id];
    if (mf.commuteMode === id) { UI.toast(tpl(T.same, { name: m.name }), { type: 'warn' }); return; }
    mf.commuteMode = id;
    mf.commute = mallCommuteCost(id);
    UI.toast(tpl(T.changed, { name: m.name, cost: UI.fmt(mf.commute) }), { type: 'good', ms: 2600 });
    const fixed = Player.monthlyFixedTotal(), a = player.income.allowance;
    if (fixed > a) {
      UI.dialog({ title: T.overTitle, icon: '⚠️', body: tpl(T.overBody, { fixed: UI.fmt(fixed), allowance: UI.fmt(a), over: UI.fmt(fixed - a) }) });
    }
  },

  /* ---- 衝動消費情境 ---- */
  /** force=true 時忽略機率、冷卻與金錢條件（測試按鈕用） */
  rollImpulse(force) {
    if (UI.hasModal()) return false;
    const st = mallState(), R = MALL_RULES;
    if (!force && st.impulseWeek === player.week && st.impulseCount >= R.impulseMaxPerWeek) return false;
    const pool = IMPULSE_SCENARIOS.filter((s) => {
      if (force) return true;
      if (player.week < (s.minWeek || 1)) return false;
      const last = st.cooldowns[s.id];
      if (last !== undefined && player.week - last < (s.cooldownWeeks || R.cooldownDefault)) return false;
      return s.choices.some((c) => c.cost > 0 && c.cost <= player.money);   // 至少買得起一個選項才出現
    });
    if (!pool.length) return false;
    let r = Math.random() * pool.reduce((a, s) => a + (s.weight || 1), 0), pick = pool[0];
    for (const s of pool) { r -= (s.weight || 1); if (r <= 0) { pick = s; break; } }
    if (st.impulseWeek !== player.week) { st.impulseWeek = player.week; st.impulseCount = 0; }
    st.impulseCount++;
    st.cooldowns[pick.id] = player.week;
    shopStats().scenarios++;
    this.showScenario(pick, force);
    return true;
  },

  showScenario(s, force) {
    const choices = s.choices.filter((c) => force || !(c.cost > 0 && c.cost > player.money));   // 買不起的選項不顯示
    UI.dialog({
      title: s.title, icon: s.icon, body: s.text + '\n\n' + MALL_TEXT.scenario.hint,
      buttons: choices.map((c) => ({
        label: c.cost > 0 ? c.label + ' $' + UI.fmt(c.cost) : c.label, cancel: !!c.resist,
        onClick: () => this.onScenarioChoice(s, c)
      }))
    });
  },

  onScenarioChoice(s, c) {
    if (c.resist || !(c.cost > 0)) { this.resist(c); return; }
    // 想買：仍要走「標記需要／想要 → 消費類型 → 付款」流程；中途取消視為忍住
    const pseudo = { id: 'impulse_' + s.id, name: c.itemName || s.title, icon: c.icon || s.icon, category: 'impulse',
      spendType: c.spendType, kind: c.kind, price: c.cost, effects: c.effects || {}, consumable: true, apCost: 0 };
    this.startPurchase(pseudo, {
      impulse: c.impulse !== false, cashOnly: true,
      onAbort: () => this.resist(null),
      onDone: () => { if (c.result) UI.toast(c.result, { ms: 4200 }); }
    });
  },

  /** 玩家忍住沒買（c 為 null 代表中途取消） */
  resist(c) {
    shopStats().impulseResisted++;
    if (!c) { UI.toast(MALL_TEXT.scenario.aborted, { ms: 2200 }); return; }
    const e = c.effects || {};
    for (const k of ['energy', 'mood', 'academics']) if (e[k]) Player.add(k, e[k]);
    if (c.result) UI.toast(c.result, { type: 'good', ms: 4200 });
  }
};

/* =====================================================================
 * 百貨鎮場景
 * ===================================================================== */
const MallScene = {
  hud: true, clockActive: true,

  onEnter(params) {
    params = params || {};
    const ti = MALL_TABS.findIndex((t) => t.id === params.tab);
    this.tab = ti >= 0 ? ti : 0;
    this.page = 0;
    this.impulseAt = 0;
    this._buildStaticUI();
    this._rebuildPage();
    if (Math.random() < MALL_RULES.impulseChanceOnEnter) this.impulseAt = frameCount + MALL_RULES.impulseDelayFrames;
  },

  _buildStaticUI() {
    this.ui = [UI.button({ x: 24, y: 70, w: 130, h: 34, label: '← 返回地圖', style: 'secondary', size: 14,
      onClick: () => changeScene('island') })];
    this.tabBtns = MALL_TABS.map((t, i) => UI.button({
      x: 24 + i * 152, y: 112, w: 146, h: 36, label: t.label, size: 14,
      style: i === this.tab ? 'primary' : 'secondary', onClick: () => this._setTab(i)
    }));
    this.ui.push(...this.tabBtns);
    this.prevBtn = UI.button({ x: 260, y: 548, w: 96, h: 32, label: '◀ 上一頁', style: 'secondary', size: 14,
      enabled: () => this.page > 0, onClick: () => { this.page--; this._rebuildPage(); } });
    this.nextBtn = UI.button({ x: 460, y: 548, w: 96, h: 32, label: '下一頁 ▶', style: 'secondary', size: 14,
      enabled: () => this.page < this.pages - 1, onClick: () => { this.page++; this._rebuildPage(); } });
    this.ui.push(this.prevBtn, this.nextBtn);
    if (CONFIG.DEV_TOOLS) {   // 驗收用測試按鈕（正式版 DEV_TOOLS=false 即消失）
      this.ui.push(
        UI.button({ x: 700, y: 548, w: 112, h: 32, label: '🧪 衝動情境', style: 'secondary', size: 13, onClick: () => Mall.rollImpulse(true) }),
        UI.button({ x: 822, y: 548, w: 114, h: 32, label: '＋$10,000', style: 'secondary', size: 13, onClick: () => { Finance.earn(10000, 'dev'); } })
      );
    }
  },

  _setTab(i) { this.tab = i; this.page = 0; this._rebuildPage(); },

  /** 依目前頁籤與頁碼重建卡片（文字折行在這裡算好，draw 不再計算） */
  _rebuildPage() {
    const L = MALL_LAYOUT, tab = MALL_TABS[this.tab];
    const cells = PRODUCTS.filter((p) => tab.categories.indexOf(p.category) >= 0).map((p) => ({ p }));
    if (tab.special) cells.push({ special: tab.special });
    this.pages = Math.max(1, Math.ceil(cells.length / L.perPage));
    this.page = Math.min(this.page, this.pages - 1);
    this.cards = [];
    this.cardBtns = [];
    push();
    textStyle(NORMAL);
    cells.slice(this.page * L.perPage, (this.page + 1) * L.perPage).forEach((cell, i) => {
      const c = { p: cell.p, special: cell.special, x: L.x0 + (i % L.cols) * (L.cardW + L.gapX), y: L.y0 + Math.floor(i / L.cols) * (L.cardH + L.gapY) };
      if (c.p) {
        textSize(13); c.effLines = UI.wrap(mallEffectText(c.p), L.cardW - 28).slice(0, 2);
        textSize(12); c.noteLines = UI.wrap(c.p.note || '', L.cardW - 28).slice(0, 2);
        c.costText = mallCostText(c.p);
      } else {
        textSize(12); c.effLines = []; c.noteLines = UI.wrap(MALL_TEXT.commute.hint, L.cardW - 28).slice(0, 2);
      }
      c.state = { label: '', enabled: true, tip: '', action: 'none' };
      c.btn = UI.button({ x: c.x + 14, y: c.y + 148, w: L.cardW - 28, h: 30, size: 15, label: '',
        enabled: () => c.state.enabled, onClick: () => this._onCardClick(c) });
      this.cards.push(c);
      this.cardBtns.push(c.btn);
    });
    pop();
    this._refreshStates();
  },

  /** 每幀更新按鈕文字、可用狀態與原因提示 */
  _refreshStates() {
    for (const c of this.cards) {
      c.state = c.special ? { label: '切換通勤方式', enabled: true, tip: '', action: 'commute' } : mallCardState(c.p);
      c.btn.label = c.state.label;
      c.btn.tip = c.state.tip;
    }
  },

  _onCardClick(c) {
    if (c.special === 'commute') { Mall.openCommuteDialog(); return; }
    if (c.state.action === 'wear') Mall.wear(c.p);
    else if (c.state.action === 'buy') Mall.startPurchase(c.p, {});
  },

  update() {
    this.tabBtns.forEach((b, i) => { b.style = i === this.tab ? 'primary' : 'secondary'; });
    this._refreshStates();
    if (this.impulseAt && frameCount >= this.impulseAt && !UI.hasModal()) {
      this.impulseAt = 0;
      Mall.rollImpulse(false);
    }
  },

  /* ---------------- 繪製 ---------------- */
  draw() {
    const C = CONFIG.COLORS, W = CONFIG.CANVAS_W;
    background('#fdeef2');
    push();
    noStroke();
    for (let i = 0; i < 16; i++) { fill(i % 2 ? '#ffffff' : '#f4b6c6'); rect(i * 60, CONFIG.HUD_H, 60, 8); }   // 店面遮陽棚
    textAlign(LEFT, CENTER); textStyle(BOLD); textSize(26); fill(C.text);
    text('🛍️ 百貨鎮', 170, 88);
    textStyle(NORMAL); textSize(14); fill(C.textMuted); textAlign(RIGHT, CENTER);
    text(MALL_TABS[this.tab].desc, W - 24, 88);
    pop();

    for (const c of this.cards) this._drawCard(c);

    push();
    textAlign(CENTER, CENTER); textSize(14); fill(C.textMuted);
    text('第 ' + (this.page + 1) + ' / ' + this.pages + ' 頁', 408, 564);
    const d = player.debt;
    textAlign(LEFT, CENTER); textSize(13); fill(d.cardBalance > 0 ? C.danger : C.textMuted);
    text('💳 信用卡 $' + UI.fmt(d.cardBalance) + ' / $' + UI.fmt(d.cardLimit), 24, 564);
    pop();

    UI.drawAll(this.ui);
    UI.drawAll(this.cardBtns);
  },

  _drawCard(c) {
    const C = CONFIG.COLORS, L = MALL_LAYOUT, x = c.x, y = c.y, w = L.cardW, h = L.cardH;
    UI.card(x, y, w, h, 12);
    push();
    noStroke();
    if (c.special === 'commute') {
      const mf = player.monthlyFixed, m = COMMUTE_MODES[mf.commuteMode] || COMMUTE_MODES.walk;
      fill('#eaf3ff'); rect(x + 14, y + 14, 44, 44, 10);
      textAlign(CENTER, CENTER); textSize(28); fill(C.text); text('🚦', x + 36, y + 37);
      textAlign(LEFT, CENTER); textStyle(BOLD); textSize(16); text('通勤方式', x + 68, y + 26);
      textSize(15); fill('#2f6fb3'); text(m.icon + ' ' + m.name, x + 68, y + 48);
      textStyle(NORMAL); textSize(13); fill(C.text); textAlign(LEFT, TOP);
      text('每月通勤費：$' + UI.fmt(mf.commute), x + 14, y + 68);
      text('跨鎮：AP −' + m.travelAp + '　體力 −' + m.travelEnergy, x + 14, y + 86);
      fill(C.textMuted); textSize(12);
      c.noteLines.forEach((l, i) => text(l, x + 14, y + 110 + i * 15));
      pop();
      return;
    }
    const p = c.p, owned = p.once && mallOwned(p);
    fill(owned ? '#e3f6ea' : '#f6eef2'); rect(x + 14, y + 14, 44, 44, 10);
    textAlign(CENTER, CENTER); textSize(28); fill(C.text); text(p.icon, x + 36, y + 37);
    textAlign(LEFT, CENTER); textStyle(BOLD); textSize(16); fill(C.text); text(p.name, x + 68, y + 26);
    fill('#b36b00'); text('$' + UI.fmt(p.price), x + 68, y + 48);
    textStyle(NORMAL); textSize(12); textAlign(RIGHT, CENTER);
    if (owned) { fill(C.good); text('✔ 已擁有', x + w - 14, y + 48); }
    else if (p.weeklyLimit != null) { fill(C.textMuted); text('本週 ' + (player.weekly.shopLimitUse[p.id] || 0) + '/' + p.weeklyLimit, x + w - 14, y + 48); }
    textAlign(LEFT, TOP); textSize(13); fill(p.lottery ? '#c0392b' : '#2e7d4f');
    c.effLines.forEach((l, i) => text(l, x + 14, y + 66 + i * 16));
    fill(C.textMuted); textSize(12);
    const ny = y + 66 + c.effLines.length * 16 + 4;
    c.noteLines.forEach((l, i) => text(l, x + 14, ny + i * 14));
    textAlign(LEFT, CENTER); fill('#6b7685'); text(c.costText, x + 14, y + 138);
    pop();
  },

  mousePressed(x, y) {
    if (UI.clickAll(this.ui, x, y)) return true;
    if (UI.clickAll(this.cardBtns, x, y)) return true;
    return false;
  }
};

// 「今天還有沒有耗 AP 的行動可做」：百貨鎮有買得起且可買的耗 AP 商品就回傳 true（防卡死判斷）
Day.actionProviders.push(() =>
  PRODUCTS.some((p) => (p.apCost || 0) > 0 && p.price <= player.money && mallCanBuy(p).ok));

// 併入場景表：用真正的百貨鎮取代 map.js 裡的「建置中」mall
Object.assign(MapScenes, { mall: MallScene });

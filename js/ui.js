'use strict';
/* =====================================================================
 * ui.js — 共用 UI 元件（SPEC 第 5 節）
 *   按鈕 UI.button / drawAll / clickAll
 *   對話框 UI.dialog / confirm / confirm2（modal，排隊顯示）
 *   選擇題面板 UI.quiz
 *   HUD UI.drawHUD、提示訊息 UI.toast
 * 繪圖用 p5 即時模式；按鈕是「建立一次、重複繪製」的物件。
 * ===================================================================== */

const UI = {
  hover: false,          // 本幀是否有可點擊的東西被滑鼠指著（main.js 用來切換游標）
  _inModal: false,
  _queue: [],            // modal 佇列：第 0 個是目前顯示的
  _toasts: [],
  _tipHover: null,

  /* ---------------- 小工具 ---------------- */

  fmt(n) { return Math.round(n).toLocaleString('en-US'); },

  /** 依目前 textSize 把中文字串折行（支援 \n） */
  wrap(str, maxW) {
    const out = [];
    const paras = String(str === null || str === undefined ? '' : str).split('\n');
    for (const p of paras) {
      let line = '';
      for (const ch of Array.from(p)) {
        if (line && textWidth(line + ch) > maxW) { out.push(line); line = ch; }
        else line += ch;
      }
      out.push(line);
    }
    return out;
  },

  shuffle(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  },

  /** 白色圓角面板（含簡單陰影） */
  card(x, y, w, h, r) {
    r = r === undefined ? 14 : r;
    push();
    noStroke();
    fill(0, 0, 0, 40);
    rect(x + 3, y + 6, w, h, r);
    stroke(CONFIG.COLORS.panelBorder);
    strokeWeight(1);
    fill(CONFIG.COLORS.panel);
    rect(x, y, w, h, r);
    pop();
  },

  bar(x, y, w, h, value, max, col) {
    push();
    noStroke();
    fill(255, 255, 255, 38);
    rect(x, y, w, h, h / 2);
    const k = Math.max(0, Math.min(1, value / (max || 1)));
    if (k > 0) { fill(col); rect(x, y, Math.max(h, w * k), h, h / 2); }
    pop();
  },

  /* ---------------- 按鈕 ---------------- */

  /**
   * UI.button({ x, y, w, h, label, onClick, enabled, tip, style })
   * style：'primary'（預設）｜'secondary'｜'danger'｜'ghost'
   * enabled 可為布林或函式；disabled 時滑鼠停留會顯示 tip，點擊會跳 tip 提示
   */
  button(o) {
    return Object.assign({
      x: 0, y: 0, w: 160, h: 44, label: '', onClick: null,
      enabled: true, tip: '', style: 'primary', size: 16, visible: true
    }, o);
  },

  _enabled(b) { return typeof b.enabled === 'function' ? !!b.enabled() : b.enabled !== false; },
  _hit(b, mx, my) { return mx >= b.x && mx <= b.x + b.w && my >= b.y && my <= b.y + b.h; },
  _blocked() { return this._queue.length > 0 && !this._inModal; },   // 有 modal 時，背後的按鈕不顯示 hover

  drawButton(b) {
    if (b.visible === false) return;
    const C = CONFIG.COLORS;
    const en = this._enabled(b);
    const hov = !this._blocked() && this._hit(b, mouseX, mouseY);
    let bg, fg = C.textLight, border = null;
    switch (b.style) {
      case 'secondary': bg = hov && en ? '#e2e9f4' : '#f2f5fa'; fg = C.text; border = '#c5cedb'; break;
      case 'danger':    bg = hov && en ? C.dangerHover : C.danger; break;
      case 'ghost':     bg = hov && en ? 'rgba(255,255,255,0.28)' : 'rgba(255,255,255,0.14)'; border = 'rgba(255,255,255,0.55)'; break;
      default:          bg = hov && en ? C.primaryHover : C.primary;
    }
    if (!en) { bg = C.disabled; fg = C.disabledText; border = null; }

    push();
    if (border) { stroke(border); strokeWeight(1.5); } else noStroke();
    fill(bg);
    rect(b.x, b.y, b.w, b.h, 10);
    noStroke();
    fill(fg);
    textAlign(CENTER, CENTER);
    textSize(b.size || 16);
    textStyle(BOLD);
    text(b.label, b.x + b.w / 2, b.y + b.h / 2 + 1);
    pop();

    if (hov) {
      if (en) this.hover = true;
      else if (b.tip) this._tipHover = { text: b.tip, x: mouseX, y: mouseY };
    }
  },

  drawAll(list) {
    for (const b of list) this.drawButton(b);
    if (this._tipHover) {            // disabled 按鈕的原因提示
      const t = this._tipHover;
      this._tipHover = null;
      push();
      textSize(14);
      const w = textWidth(t.text) + 24, h = 30;
      const x = Math.min(CONFIG.CANVAS_W - w - 8, Math.max(8, t.x - w / 2));
      const y = Math.max(8, t.y - 44);
      noStroke();
      fill(20, 30, 45, 235);
      rect(x, y, w, h, 8);
      fill(255);
      textAlign(CENTER, CENTER);
      text(t.text, x + w / 2, y + h / 2 + 1);
      pop();
    }
  },

  /** 回傳 true 代表點擊被這份清單吃掉了（含 disabled 按鈕：會跳提示） */
  clickAll(list, mx, my) {
    for (let i = list.length - 1; i >= 0; i--) {
      const b = list[i];
      if (b.visible === false || !this._hit(b, mx, my)) continue;
      if (this._enabled(b)) { if (b.onClick) b.onClick(b); }
      else if (b.tip) this.toast(b.tip, { type: 'warn' });
      return true;
    }
    return false;
  },

  /* ---------------- 對話框（modal） ---------------- */

  hasModal() { return this._queue.length > 0; },

  /**
   * UI.dialog({ title, body, icon, buttons: [{ label, onClick, primary, danger, cancel }] })
   * 多個對話框會排隊依序顯示；按鈕按下後先關閉，再執行 onClick（所以 onClick 內可以再開新對話框或切場景）
   */
  dialog(o) {
    const buttons = (o.buttons && o.buttons.length ? o.buttons : [{ label: '確定', primary: true }])
      .map(b => Object.assign({}, b));
    const m = { type: 'dialog', title: o.title || '', body: o.body || '', icon: o.icon || '', buttons, _btns: null };
    this._queue.push(m);
    return m;
  },

  confirm(o) {
    return this.dialog({
      title: o.title || '確認', icon: o.icon || '❓', body: o.body || '',
      buttons: [
        { label: o.cancelLabel || '取消', cancel: true, onClick: o.onCancel },
        { label: o.okLabel || '確定', primary: !o.danger, danger: !!o.danger, onClick: o.onOk }
      ]
    });
  },

  /** 雙重確認（清除存檔、重新開始用）：第二次確認通過才會執行 onOk */
  confirm2(o) {
    return this.confirm({
      title: o.title, icon: o.icon, body: o.body,
      okLabel: o.okLabel || '繼續', cancelLabel: o.cancelLabel, onCancel: o.onCancel,
      onOk: () => this.confirm({
        title: '再確認一次', icon: '⚠️', body: o.body2 || '這個動作無法復原，真的要執行嗎？',
        okLabel: o.okLabel2 || '確定執行', danger: true, onOk: o.onOk, onCancel: o.onCancel
      })
    });
  },

  _close(m, cb) {
    const i = this._queue.indexOf(m);
    if (i >= 0) this._queue.splice(i, 1);
    if (cb) cb();
  },

  _layoutDialog(m) {
    push();
    textSize(16);
    const W = 540;
    m._lines = this.wrap(m.body, W - 72);
    pop();
    const lh = 26;
    m.w = W;
    m.h = Math.max(196, 48 + 36 + m._lines.length * lh + 30 + 42 + 24);
    m.x = (CONFIG.CANVAS_W - m.w) / 2;
    m.y = (CONFIG.CANVAS_H - m.h) / 2;
    const n = m.buttons.length, gap = 14, bh = 42;
    const bw = Math.min(160, (m.w - 64 - (n - 1) * gap) / n);
    let bx = m.x + (m.w - (n * bw + (n - 1) * gap)) / 2;
    const by = m.y + m.h - bh - 24;
    m._btns = m.buttons.map(bd => {
      const btn = this.button({
        x: bx, y: by, w: bw, h: bh, label: bd.label,
        style: bd.danger ? 'danger' : (bd.primary ? 'primary' : 'secondary'),
        onClick: () => this._close(m, bd.onClick)
      });
      bx += bw + gap;
      return btn;
    });
  },

  _drawDialog(m) {
    if (!m._btns) this._layoutDialog(m);
    const C = CONFIG.COLORS;
    this.card(m.x, m.y, m.w, m.h);
    push();
    fill(C.text);
    textAlign(LEFT, CENTER);
    textStyle(BOLD);
    textSize(22);
    text((m.icon ? m.icon + ' ' : '') + m.title, m.x + 36, m.y + 44);
    textStyle(NORMAL);
    textSize(16);
    fill('#3b4654');
    textAlign(LEFT, TOP);
    for (let i = 0; i < m._lines.length; i++) text(m._lines[i], m.x + 36, m.y + 84 + i * 26);
    pop();
    this.drawAll(m._btns);
  },

  /* ---------------- 選擇題面板（modal） ---------------- */

  /**
   * UI.quiz({ title, questions | questionIds, pick, passCorrect | passRate, reward, shuffle, onFinish })
   * 題目格式同 questions.js：{ id, scenario, question, options[], answer(索引), explanation }
   * 選項顯示順序會隨機打亂，判分仍依原本的 answer 索引。
   * onFinish({ aborted, passed, correct, total, answers, reward })（面板關閉後才呼叫）
   */
  quiz(o) {
    let qs = [];
    if (Array.isArray(o.questions)) qs = o.questions.slice();
    else if (Array.isArray(o.questionIds) && typeof QUESTIONS !== 'undefined') {
      qs = o.questionIds.map(id => QUESTIONS.find(q => q.id === id)).filter(Boolean);
    }
    qs = qs.filter(q => q && Array.isArray(q.options) && q.options.length >= 2);
    if (!qs.length) {
      this.toast('沒有可用的題目', { type: 'warn' });
      if (o.onFinish) o.onFinish({ aborted: true, passed: false, correct: 0, total: 0, answers: [], reward: 0 });
      return null;
    }
    if (o.shuffle !== false) qs = this.shuffle(qs);
    if (o.pick) qs = qs.slice(0, o.pick);
    const total = qs.length;
    const need = o.passCorrect != null ? o.passCorrect
      : Math.ceil(total * (o.passRate != null ? o.passRate : 0.8));
    const m = {
      type: 'quiz', title: o.title || '挑戰題', qs, total, need,
      reward: o.reward || 0, onFinish: o.onFinish,
      idx: 0, correct: 0, answers: [], phase: 'question',
      picked: -1, order: [], _layout: null, _rects: {}, _abortArmed: false
    };
    this._prepQuestion(m);
    this._queue.push(m);
    return m;
  },

  /**
   * 依題組 id（QUIZ_SETS）開始挑戰：從 QUESTIONS 中 set 相同的題目隨機抽 pick 題。
   * onFinish 的參數同 UI.quiz；獎金／一學期只能領一次的判斷由呼叫端負責。
   */
  quizSet(setId, onFinish) {
    if (typeof QUIZ_SETS === 'undefined' || typeof QUESTIONS === 'undefined') {
      this.toast('找不到題庫', { type: 'warn' });
      return null;
    }
    const s = QUIZ_SETS.find(x => x.id === setId);
    if (!s) { this.toast('找不到題組：' + setId, { type: 'warn' }); return null; }
    return this.quiz({
      title: s.title, questions: QUESTIONS.filter(q => q.set === s.id),
      pick: s.pick, passCorrect: s.passCorrect, reward: s.reward, onFinish
    });
  },

  _prepQuestion(m) {
    const q = m.qs[m.idx];
    m.order = this.shuffle(q.options.map((_, i) => i));   // 顯示位置 → 原始選項索引
    m.picked = -1;
    m._layout = null;
    m._abortArmed = false;
  },

  _layoutQuiz(m) {
    const q = m.qs[m.idx];
    const W = 800, pad = 32, innerW = W - pad * 2;
    push();
    textSize(15);
    const sc = q.scenario ? this.wrap(q.scenario, innerW - 28) : [];
    const ex = q.explanation ? this.wrap('💡 ' + q.explanation, innerW - 28) : [];
    textSize(19);
    textStyle(BOLD);
    const ql = this.wrap(q.question, innerW);
    textStyle(NORMAL);
    textSize(16);
    const ol = m.order.map(i => this.wrap(q.options[i], innerW - 64));
    pop();
    const oh = ol.map(l => Math.max(44, l.length * 22 + 20));
    const scH = sc.length ? sc.length * 21 + 22 : 0;
    const qH = ql.length * 27 + 8;
    const exH = ex.length ? ex.length * 21 + 22 : 0;
    const optsH = oh.reduce((a, b) => a + b, 0) + (oh.length - 1) * 8;
    const h = Math.min(CONFIG.CANVAS_H - 16, 66 + scH + (scH ? 10 : 0) + qH + 10 + optsH + 12 + exH + 18 + 44 + 22);
    m._layout = { W, pad, innerW, sc, ex, ql, ol, oh, scH, qH, exH, h };
  },

  _drawQuiz(m) {
    const C = CONFIG.COLORS;
    if (m.phase === 'result') { this._drawQuizResult(m); return; }
    if (!m._layout) this._layoutQuiz(m);
    const q = m.qs[m.idx], L = m._layout;
    const x = (CONFIG.CANVAS_W - L.W) / 2, y = (CONFIG.CANVAS_H - L.h) / 2;
    const ix = x + L.pad;
    this.card(x, y, L.W, L.h);
    m._rects = { opts: [] };

    push();
    // 標題列
    fill(C.text); textAlign(LEFT, CENTER); textStyle(BOLD); textSize(18);
    text('📝 ' + m.title, ix, y + 30);
    textStyle(NORMAL); textSize(14); fill(C.textMuted); textAlign(RIGHT, CENTER);
    text('第 ' + (m.idx + 1) + ' / ' + m.total + ' 題', x + L.W - L.pad - 104, y + 30);
    noStroke(); fill('#e6ebf3'); rect(ix, y + 50, L.innerW, 6, 3);
    fill(C.primary); rect(ix, y + 50, L.innerW * (m.idx + (m.picked >= 0 ? 1 : 0)) / m.total, 6, 3);
    pop();
    // 放棄（需點兩次）
    const ab = { x: x + L.W - L.pad - 92, y: y + 14, w: 92, h: 30 };
    m._rects.abort = ab;
    this.drawButton(this.button({ x: ab.x, y: ab.y, w: ab.w, h: ab.h, size: 13,
      label: m._abortArmed ? '確定放棄？' : '放棄', style: m._abortArmed ? 'danger' : 'secondary' }));

    let cy = y + 66;
    push();
    if (L.sc.length) {
      noStroke(); fill('#f1f5fb'); rect(ix, cy, L.innerW, L.scH, 10);
      fill('#46556a'); textSize(15); textAlign(LEFT, TOP);
      for (let i = 0; i < L.sc.length; i++) text(L.sc[i], ix + 14, cy + 11 + i * 21);
      cy += L.scH + 10;
    }
    fill(C.text); textStyle(BOLD); textSize(19); textAlign(LEFT, TOP);
    for (let i = 0; i < L.ql.length; i++) text(L.ql[i], ix, cy + i * 27);
    cy += L.qH + 10;
    pop();

    // 選項
    const answered = m.picked >= 0;
    for (let p = 0; p < L.ol.length; p++) {
      const orig = m.order[p], h = L.oh[p];
      const rect_ = { x: ix, y: cy, w: L.innerW, h };
      m._rects.opts.push(rect_);
      const hov = !answered && mouseX >= ix && mouseX <= ix + L.innerW && mouseY >= cy && mouseY <= cy + h;
      let bg = hov ? '#e8f0fd' : '#f6f8fc', bd = '#cfd8e6', mark = String.fromCharCode(65 + p);
      if (answered) {
        if (orig === q.answer) { bg = C.goodBg; bd = C.good; mark = '✔'; }
        else if (p === m.picked) { bg = C.badBg; bd = C.danger; mark = '✘'; }
      }
      push();
      stroke(bd); strokeWeight(answered && (orig === q.answer || p === m.picked) ? 2 : 1.2);
      fill(bg); rect(ix, cy, L.innerW, h, 10);
      noStroke(); fill(answered && orig === q.answer ? C.good : (answered && p === m.picked ? C.danger : C.primary));
      textAlign(CENTER, CENTER); textStyle(BOLD); textSize(16);
      text(mark, ix + 26, cy + h / 2 + 1);
      fill(C.text); textStyle(NORMAL); textAlign(LEFT, TOP);
      for (let i = 0; i < L.ol[p].length; i++) text(L.ol[p][i], ix + 52, cy + 10 + i * 22);
      pop();
      if (hov) this.hover = true;
      cy += h + 8;
    }
    cy += 4;

    // 解析與下一題
    if (answered) {
      push();
      noStroke(); fill('#fff7e0'); rect(ix, cy, L.innerW, L.exH || 0, 10);
      fill('#6a5316'); textSize(15); textAlign(LEFT, TOP);
      for (let i = 0; i < L.ex.length; i++) text(L.ex[i], ix + 14, cy + 11 + i * 21);
      pop();
      const nb = { x: x + L.W - L.pad - 150, y: y + L.h - 22 - 44, w: 150, h: 44 };
      m._rects.next = nb;
      this.drawButton(this.button({ x: nb.x, y: nb.y, w: nb.w, h: nb.h,
        label: m.idx < m.total - 1 ? '下一題 →' : '看結果' }));
    } else {
      push();
      const allOrNothing = m.reward > 0 && m.need >= m.total;
      fill(allOrNothing ? '#b36b00' : C.textMuted); textSize(13); textAlign(LEFT, CENTER);
      text((allOrNothing ? '🎯 全部答對才能獲得獎金 $' + this.fmt(m.reward) + '　｜　' : '') + '點選答案，或按鍵盤 1–' + L.ol.length, ix, y + L.h - 44);
      pop();
    }
  },

  _drawQuizResult(m) {
    const C = CONFIG.COLORS;
    const passed = m.correct >= m.need;
    const W = 520, H = 340, x = (CONFIG.CANVAS_W - W) / 2, y = (CONFIG.CANVAS_H - H) / 2;
    this.card(x, y, W, H);
    push();
    textAlign(CENTER, CENTER);
    fill(C.text); textStyle(BOLD); textSize(22);
    text('📝 ' + m.title + '・結果', x + W / 2, y + 44);
    textSize(52); fill(passed ? C.good : C.danger);
    text(m.correct + ' / ' + m.total, x + W / 2, y + 128);
    textSize(24);
    text(passed ? '🎉 挑戰成功！' : '再接再厲', x + W / 2, y + 190);
    textStyle(NORMAL); textSize(16); fill(C.textMuted);
    let sub = m.need >= m.total ? '需要全部答對才算通過，這次沒有獎金' : '需答對 ' + m.need + ' 題才算通過';
    if (passed && m.reward) sub = '全部答對！獲得獎金 NT$ ' + this.fmt(m.reward);
    text(sub, x + W / 2, y + 226);
    pop();
    const db = { x: x + (W - 180) / 2, y: y + H - 44 - 28, w: 180, h: 44 };
    m._rects = { done: db };
    this.drawButton(this.button({ x: db.x, y: db.y, w: db.w, h: db.h, label: '完成' }));
  },

  _finishQuiz(m, aborted) {
    const passed = !aborted && m.correct >= m.need;
    const result = { aborted: !!aborted, passed, correct: m.correct, total: m.total,
      answers: m.answers, reward: passed ? m.reward : 0 };
    this._close(m, () => { if (m.onFinish) m.onFinish(result); });
  },

  _quizMouse(m, x, y) {
    const r = m._rects || {};
    const inR = (b) => b && x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h;
    if (m.phase === 'result') { if (inR(r.done)) this._finishQuiz(m, false); return; }
    if (inR(r.abort)) {
      if (m._abortArmed) this._finishQuiz(m, true); else m._abortArmed = true;
      return;
    }
    m._abortArmed = false;
    if (m.picked < 0) {
      (r.opts || []).forEach((b, p) => { if (inR(b)) this._quizPick(m, p); });
    } else if (inR(r.next)) this._quizNext(m);
  },

  _quizPick(m, p) {
    if (m.picked >= 0 || p < 0 || p >= m.order.length) return;
    const q = m.qs[m.idx];
    m.picked = p;
    const ok = m.order[p] === q.answer;
    if (ok) m.correct++;
    m.answers.push({ id: q.id, picked: m.order[p], correct: ok });
  },

  _quizNext(m) {
    if (m.idx < m.total - 1) { m.idx++; this._prepQuestion(m); }
    else m.phase = 'result';
  },

  /* ---------------- modal 總入口（由 SceneManager / InputRouter 呼叫） ---------------- */

  drawModal() {
    const m = this._queue[0];
    if (!m) return;
    push();
    noStroke();
    fill(CONFIG.COLORS.overlay);
    rect(0, 0, CONFIG.CANVAS_W, CONFIG.CANVAS_H);
    pop();
    this._inModal = true;
    if (m.type === 'dialog') this._drawDialog(m);
    else if (m.type === 'quiz') this._drawQuiz(m);
    this._inModal = false;
  },

  modalMousePressed(x, y) {
    const m = this._queue[0];
    if (!m) return false;
    if (m.type === 'dialog') { if (m._btns) this.clickAll(m._btns, x, y); }
    else if (m.type === 'quiz') this._quizMouse(m, x, y);
    return true;   // modal 開著時，點擊一律被吃掉
  },

  modalKeyPressed(k, code) {
    const m = this._queue[0];
    if (!m) return false;
    if (m.type === 'dialog' && m._btns) {
      if (code === ENTER || code === RETURN) {
  const bd = m.buttons.find(b => b.primary || b.danger) || (m.buttons.length === 1 ? m.buttons[0] : null);
  if (bd) this._close(m, bd.onClick);
      } else if (code === ESCAPE) {
        const bd = m.buttons.find(b => b.cancel);
        if (bd) this._close(m, bd.onClick);
      }
    } else if (m.type === 'quiz') {
      if (m.phase === 'question' && /^[1-9]$/.test(k)) this._quizPick(m, parseInt(k, 10) - 1);
      else if (code === ENTER || code === RETURN) {
        if (m.phase === 'result') this._finishQuiz(m, false);
        else if (m.picked >= 0) this._quizNext(m);
      }
    }
    return true;
  },

  /* ---------------- 提示訊息 ---------------- */

  toast(msg, o) {
    o = o || {};
    this._toasts.push({ msg: String(msg), t0: millis(), ms: o.ms || 1800, type: o.type || 'info' });
    if (this._toasts.length > 4) this._toasts.shift();
  },

  drawToasts() {
    if (!this._toasts.length) return;
    const now = millis();
    this._toasts = this._toasts.filter(t => now - t.t0 < t.ms + 300);
    push();
    textSize(15);
    textAlign(CENTER, CENTER);
    for (let i = 0; i < this._toasts.length; i++) {
      const t = this._toasts[this._toasts.length - 1 - i];
      const age = now - t.t0;
      const a = age > t.ms ? 1 - (age - t.ms) / 300 : Math.min(1, age / 120);
      const w = Math.min(CONFIG.CANVAS_W - 40, textWidth(t.msg) + 44), h = 38;
      const x = (CONFIG.CANVAS_W - w) / 2, y = CONFIG.CANVAS_H - 70 - i * 46;
      const bg = t.type === 'warn' ? [200, 70, 60] : t.type === 'good' ? [38, 138, 80] : [24, 40, 62];
      noStroke();
      fill(bg[0], bg[1], bg[2], 235 * a);
      rect(x, y, w, h, 10);
      fill(255, 255, 255, 255 * a);
      text(t.msg, x + w / 2, y + h / 2 + 1);
    }
    pop();
  },

  /* ---------------- HUD ---------------- */

  /** 頂部列：金錢、體力、學業、心情、週數 */
  drawHUD() {
    const C = CONFIG.COLORS, H = CONFIG.HUD_H, W = CONFIG.CANVAS_W;
    push();
    noStroke();
    fill(C.hudBg);
    rect(0, 0, W, H);
    fill(255, 255, 255, 22);
    rect(0, H - 1, W, 1);

    textAlign(LEFT, CENTER);
    textStyle(BOLD);
    textSize(21);
    fill(C.money);
    text('💰 $' + this.fmt(player.money), 20, H / 2 + 1);

    const items = [['體力', 'energy', C.energy], ['學業', 'academics', C.academics], ['心情', 'mood', C.mood]];
  let x = 210;                                   // 原本 236
for (const it of items) {
  textStyle(BOLD); textSize(14); fill(255,255,255,220); textAlign(LEFT, CENTER);
  text(it[0], x, H/2+1);
  this.bar(x+34, H/2-5, 80, 10, player[it[1]], 100, it[2]);   // 原本 36 / 96
  textStyle(NORMAL); fill(255); text(String(player[it[1]]), x+120, H/2+1);
  x += 146;                                    // 原本 190
}
    textStyle(BOLD); textSize(14); fill(255); textAlign(LEFT, CENTER);
    text('AP ' + player.ap + '/' + player.apMax, 656, H / 2 + 1);
    textStyle(NORMAL); textSize(13); fill(255, 255, 255, 220);
    text('第 ' + player.week + ' 週・' + Player.dayName(), 846, H / 2 + 1);
    pop();                                   // 與開頭 push() 成對，後面不要再有 push()
    if (!this._endBtn) this._endBtn = this.button({ x: 742, y: 12, w: 92, h: 32, size: 13,
      label: '結束今天', style: 'ghost', enabled: () => Player.canEndDay(), onClick: () => Day.requestEnd() });
    this._endBtn.tip = Player.endDayBlockedReason();
    this.drawAll([this._endBtn]);
  },

  /** 只處理 HUD 的按鈕；回傳 true 代表點擊已被吃掉 */
  hudMousePressed(x, y) { return this._endBtn ? this.clickAll([this._endBtn], x, y) : false; }
};
function wrapTextP5(str, maxWidth, fontSize) {
  push();
  textSize(fontSize);
  const lines = [];
  let current = '';
  for (const ch of str) {
    const next = current + ch;
    if (textWidth(next) > maxWidth && current.length > 0) {
      lines.push(current);
      current = ch;
    } else {
      current = next;
    }
  }
  if (current) lines.push(current);
  pop();
  return lines;
}
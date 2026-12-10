/*
 * 橘子蘋果程式學苑｜課後問卷前台
 * 資料格式照 ~/oa-survey/API約定_v2.md：
 *   讀：GET  EXEC_URL?a=get&t=代碼（不加自訂標頭、不帶登入資料）
 *   寫：POST EXEC_URL，Content-Type 一定是 text/plain（避免瀏覽器先送預檢請求）
 * 畫面文字照「家長課後問卷_流程定案.md」第 2、3 步逐字，不改寫。
 * 預覽模式：網址加 ?mock=…（ok、filled、nochange、mid（期中短版）、offline、used、expired、invalid、incomplete、error、loading、
 *           thanks-high、thanks-low、thanks-short、thanks-online、thanks-noq2、thanks-none），不連後台。
 * 安全：家長輸入一律用 textContent 放進畫面，不用 innerHTML。
 */
(function () {
  'use strict';

  var CFG = window.OA_SURVEY_CONFIG || {};
  var EXEC_URL = CFG.EXEC_URL || '';
  var LINE_URL = CFG.LINE_URL || 'https://lin.ee/ZAqUzzy';
  var NONE_OPTION = '還看不太出來';            // 前台固定加在最後，跟其他選項互斥
  var ALL_GOOD = '目前都很好';                 // 第 3 題「可以再好一點」的互斥選項（後台給的選項清單最後一項）
  var TOKEN_RE = /^[A-Za-z0-9_-]{16,64}$/;
  var TIMEOUT_MS = 20000;

  var params = new URLSearchParams(location.search);
  var MOCK = params.get('mock');
  var TOKEN = params.get('t') || '';
  var PRESET = Number(params.get('s')) || 0;

  var state = { score: 0, engage: '', sending: false, data: null, hasChanges: false, mid: false };
  var $ = function (id) { return document.getElementById(id); };
  var reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ───────── 嵌在官網 iframe 時，回報高度 ───────── */
  var inFrame = window.parent && window.parent !== window;
  var lastH = 0;
  function reportHeight() {
    if (!inFrame) return;
    // 量內容本身的高度；不用 documentElement.scrollHeight（它至少等於視窗高，iframe 越撐越高）
    var h = Math.ceil(document.body.getBoundingClientRect().height);
    if (h === lastH) return;
    lastH = h;
    try { window.parent.postMessage({ oaSurvey: 'height', h: h }, '*'); } catch (e) { /* 忽略 */ }
  }
  if (window.ResizeObserver) new ResizeObserver(reportHeight).observe(document.body);
  window.addEventListener('load', reportHeight);
  window.addEventListener('resize', reportHeight);
  document.addEventListener('transitionend', reportHeight, true);

  /* ───────── 呼叫後台 ───────── */
  function withTimeout(promise) {
    return new Promise(function (resolve, reject) {
      var timer = setTimeout(function () { reject(new Error('timeout')); }, TIMEOUT_MS);
      promise.then(function (v) { clearTimeout(timer); resolve(v); }, function (e) { clearTimeout(timer); reject(e); });
    });
  }
  function apiGet(query) {
    var qs = Object.keys(query).map(function (k) { return encodeURIComponent(k) + '=' + encodeURIComponent(query[k]); }).join('&');
    return withTimeout(fetch(EXEC_URL + '?' + qs, { method: 'GET', credentials: 'omit', cache: 'no-store' })
      .then(function (r) { if (!r.ok) throw new Error('http ' + r.status); return r.json(); }));
  }
  function apiPost(body, keepalive) {
    return withTimeout(fetch(EXEC_URL, {
      method: 'POST',
      credentials: 'omit',
      keepalive: !!keepalive,
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(body)
    }).then(function (r) { if (!r.ok) throw new Error('http ' + r.status); return r.json(); }));
  }

  /* ───────── 預覽模式（假資料，不連後台） ───────── */
  var MOCK_OPTIONS = [
    '會主動說想去上課，很期待',
    '回家會跟家人分享作品或學到的東西',
    '不只玩現成的遊戲，會想自己做做看',
    '做出作品很有成就感，比較有自信',
    '卡住時，比較願意自己再試試看',
    '對程式越來越有興趣，會說以後想做什麼'
  ];
  var MOCK_IMPROVE = ['老師的教法', '課程難度或進度', '孩子的學習動機', '上課時間或調課', '上課平台與連線', '作業與練習', '和老師或顧問的聯絡', '費用', '其他', '目前都很好'];
  var MOCK_Q2 = '他回家把自己做的小遊戲拿給阿嬤玩，還一步一步教阿嬤怎麼過關。';
  function wait(ms, v) { return new Promise(function (res) { setTimeout(function () { res(v); }, ms); }); }
  function mockGet() {
    var base = { name: '小安', course: 'Minecraft 程式設計', kind: '第4次', online: true, changeOptions: MOCK_OPTIONS.slice(), improveOptions: MOCK_IMPROVE.slice() };
    if (MOCK === 'loading') return new Promise(function () {});
    if (MOCK === 'used') return wait(700, { status: 'used', name: '小安' });
    if (MOCK === 'expired') return wait(700, { status: 'expired', name: '小安' });
    if (MOCK === 'invalid') return wait(700, { status: 'invalid' });
    if (MOCK === 'error') return wait(700, { status: 'error' });
    if (MOCK === 'nochange') { base.changeOptions = []; base.course = '麥思數學'; }
    if (MOCK === 'mid') { base.changeOptions = []; base.kind = '期中15'; base.mid = true; }
    if (MOCK === 'offline') { base.online = false; base.improveOptions = MOCK_IMPROVE.filter(function (o) { return o !== '上課平台與連線'; }); }
    base.status = 'ok';
    return wait(700, base);
  }
  function mockSubmit(body) {
    return wait(1400, {
      status: 'ok', name: '小安', low: body.q1 <= 2, online: false,
      placeName: '', reviewUrl: '#mock', invite: MOCK === 'mid' ? 'none' : 'full', q2: body.q2
    });
  }
  function mockThanks() {
    var r = { status: 'ok', name: '小安', low: false, online: false, placeName: '', reviewUrl: '#mock', invite: 'full', q2: MOCK_Q2 };
    if (MOCK === 'thanks-low') { r.low = true; r.q2 = ''; }
    if (MOCK === 'thanks-short') r.invite = 'short';
    if (MOCK === 'thanks-online') { r.online = true; r.placeName = '古亭教室（示意名稱）'; }
    if (MOCK === 'thanks-noq2') r.q2 = '';
    if (MOCK === 'thanks-none') r.invite = 'none';
    return r;
  }

  /* ───────── 畫面切換 ───────── */
  var VIEWS = ['v-loading', 'v-status', 'v-form', 'v-thanks'];
  function show(id, focusEl) {
    VIEWS.forEach(function (v) { $(v).classList.toggle('hidden', v !== id); });
    // 換畫面時把新畫面帶到可視範圍（嵌在 iframe 時，瀏覽器會一併捲動外層頁面）
    var target = $(id);
    if (inFrame) { try { target.scrollIntoView({ block: 'start', behavior: reduceMotion ? 'auto' : 'smooth' }); } catch (e) {} }
    else window.scrollTo(0, 0);
    if (focusEl) setTimeout(function () { try { focusEl.focus({ preventScroll: true }); } catch (e) {} }, 60);
    reportHeight();
  }
  function fill(sel, text) {
    Array.prototype.forEach.call(document.querySelectorAll(sel), function (el) { el.textContent = text; });
  }
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function svgIcon(paths, size) {
    var NS = 'http://www.w3.org/2000/svg';
    var s = document.createElementNS(NS, 'svg');
    s.setAttribute('width', size || 32); s.setAttribute('height', size || 32);
    s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('fill', 'none');
    s.setAttribute('stroke', 'currentColor'); s.setAttribute('stroke-width', '2');
    s.setAttribute('stroke-linecap', 'round'); s.setAttribute('stroke-linejoin', 'round');
    s.setAttribute('aria-hidden', 'true');
    paths.forEach(function (d) {
      var p = document.createElementNS(NS, d.charAt(0) === 'c' ? 'circle' : 'path');
      if (d.charAt(0) === 'c') { var a = d.slice(1).split(','); p.setAttribute('cx', a[0]); p.setAttribute('cy', a[1]); p.setAttribute('r', a[2]); }
      else p.setAttribute('d', d);
      s.appendChild(p);
    });
    return s;
  }
  var ICONS = {
    check: ['M5 12.5l4.2 4.2L19 7'],
    clock: ['c12,12,9', 'M12 7.5V12l3 2'],
    link: ['M9 15l6-6', 'M11 6l.9-.9a4.2 4.2 0 0 1 6 6L17 12', 'M13 18l-.9.9a4.2 4.2 0 0 1-6-6L7 12'],
    cloud: ['M7 18h10a4 4 0 0 0 .6-7.95A6 6 0 0 0 6.2 9.2 4.5 4.5 0 0 0 7 18z', 'M12 11v3', 'M12 16.5v.01']
  };

  /* 狀態頁：已填過、已過期、連結無效、連結不完整、系統忙碌 */
  function status(kind, name) {
    var box = $('v-status');
    box.textContent = '';
    var card = el('div', 'card status');
    var mark = el('div', 'status-mark');
    var title = el('h1', 'status-title');
    title.tabIndex = -1;
    var body = null;
    var actions = el('div', 'status-actions');

    if (kind === 'used') {
      mark.classList.add('t-ok'); mark.appendChild(svgIcon(ICONS.check, 34));
      title.textContent = (name || '') + '這次的問卷您已經填過了，謝謝您。';
      showUnsub();
    } else if (kind === 'expired') {
      mark.classList.add('t-calm'); mark.appendChild(svgIcon(ICONS.clock, 32));
      title.textContent = '這份問卷已經超過填寫期限，謝謝您。';
    } else if (kind === 'invalid') {
      mark.classList.add('t-calm'); mark.appendChild(svgIcon(ICONS.link, 32));
      title.textContent = '這個問卷連結不正確，請確認是從我們傳給您的訊息打開的。';
    } else if (kind === 'incomplete') {
      mark.classList.add('t-calm'); mark.appendChild(svgIcon(ICONS.link, 32));
      title.textContent = '這個問卷連結不完整';
      body = el('p', 'status-body', '請從我們傳給您的 LINE、簡訊或 email 重新打開；找不到原本的訊息，可以直接點下方「官方 LINE 諮詢」跟我們說。');
      var line = el('a', 'btn btn-secondary btn-line');
      line.href = LINE_URL; line.target = '_blank'; line.rel = 'noopener noreferrer';
      line.setAttribute('aria-label', '官方 LINE 諮詢（另開新視窗）');
      var lm = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      lm.setAttribute('class', 'line-mark'); lm.setAttribute('width', '22'); lm.setAttribute('height', '22');
      lm.setAttribute('viewBox', '0 0 24 24'); lm.setAttribute('aria-hidden', 'true');
      var lp = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      lp.setAttribute('fill', 'currentColor');
      lp.setAttribute('d', 'M12 3C6.5 3 2 6.6 2 11.1c0 4 3.6 7.4 8.4 8 .3.1.8.2.9.5.1.3.1.7 0 1l-.1.9c0 .3-.2 1 .9.5 1.1-.5 5.9-3.5 8-6C21.4 14.4 22 12.8 22 11.1 22 6.6 17.5 3 12 3z');
      lm.appendChild(lp); line.appendChild(lm);
      line.appendChild(el('span', null, '官方 LINE 諮詢'));
      actions.appendChild(line);
    } else {
      mark.classList.add('t-warm'); mark.appendChild(svgIcon(ICONS.cloud, 32));
      title.textContent = '系統忙碌，請稍後再試';
      var retry = el('button', 'btn btn-secondary', '重試');
      retry.type = 'button';
      retry.addEventListener('click', function () { show('v-loading'); load(); });
      actions.appendChild(retry);
    }

    card.appendChild(mark);
    card.appendChild(title);
    if (body) card.appendChild(body);
    if (actions.childNodes.length) card.appendChild(actions);
    box.appendChild(card);
    show('v-status', title);
  }

  /* ───────── 1. 打開：查代碼 ───────── */
  function load() {
    var p = MOCK ? mockGet() : apiGet({ a: 'get', t: TOKEN });
    p.then(function (r) {
      if (!r || r.status === 'invalid') return status('invalid');
      if (r.status === 'used') return status('used', r.name);
      if (r.status === 'expired') return status('expired');
      if (r.status !== 'ok') return status('error');
      renderForm(r);
    }).catch(function () { status('error'); });
  }

  function renderForm(r) {
    state.data = r;
    fill('.js-name', r.name || '');
    fill('.js-course', r.course || '');
    buildChips(Array.isArray(r.changeOptions) ? r.changeOptions : []);
    buildImprove(Array.isArray(r.improveOptions) ? r.improveOptions : []);
    var eg0 = document.querySelector('input[name="engage"]:checked');  // 瀏覽器還原的勾選，同步回 state
    state.engage = eg0 ? eg0.value : '';
    // 期中短版（12-09）：後台不給「孩子的改變」選項，也拿掉「其他想說的」→ 共 3 題、約 30 秒
    state.mid = !!r.mid;
    $('q-other').classList.toggle('hidden', state.mid);
    fill('.js-dur', state.mid ? '大約 30 秒' : '大約 1 分鐘');
    fill('.js-qcount', state.mid ? '3' : (state.hasChanges ? '5' : '4'));
    fill('.js-qn-other', state.hasChanges ? '5' : '4');
    showUnsub();
    if (PRESET >= 1 && PRESET <= 5) pick(PRESET, true);
    if (MOCK === 'filled') prefillDemo();
    show('v-form');
  }

  /* ───────── 第 1 題：分數 ───────── */
  var scoreBtns = Array.prototype.slice.call(document.querySelectorAll('.score'));
  function pick(v, silent) {
    state.score = v;
    scoreBtns.forEach(function (b) { b.setAttribute('aria-pressed', String(Number(b.getAttribute('data-v')) === v)); });
    $('scores').classList.add('has-pick');
    clearErr('q1-err', $('q1-box'));
    setOpen($('why-wrap'), v <= 3);  // 給 1～3 分才跳出「哪件事讓您不夠滿意」
    reportHeight();
  }
  scoreBtns.forEach(function (b, i) {
    b.addEventListener('click', function () { pick(Number(b.getAttribute('data-v'))); });
    // 左右方向鍵在 5 顆分數之間移動
    b.addEventListener('keydown', function (e) {
      var next = null;
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = scoreBtns[Math.min(i + 1, 4)];
      if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = scoreBtns[Math.max(i - 1, 0)];
      if (next) { e.preventDefault(); next.focus(); }
    });
  });

  /* ───────── 第 2 題：孩子喜歡來上課嗎（必填單選，12-09 起） ───────── */
  var engageInputs = Array.prototype.slice.call(document.querySelectorAll('input[name="engage"]'));
  engageInputs.forEach(function (r) {
    r.addEventListener('change', function () {
      state.engage = r.value;
      clearErr('engage-err', $('q-engage'));
    });
  });

  /* ───────── 第 3 題：可以再好一點（複選，「目前都很好」互斥；選項由後台給） ───────── */
  var improveInputs = [];
  function makeChip(text, id, extraClass) {
    var label = el('label', 'chip' + (extraClass ? ' ' + extraClass : ''));
    var input = document.createElement('input');
    input.type = 'checkbox';
    input.value = text;
    input.id = id;
    var face = el('span', 'chip-face');
    var boxEl = el('span', 'box');
    boxEl.setAttribute('aria-hidden', 'true');
    var ck = svgIcon(ICONS.check, 14);
    ck.setAttribute('stroke-width', '3');
    ck.style.color = 'var(--ink)';
    boxEl.appendChild(ck);
    face.appendChild(boxEl);
    face.appendChild(el('span', 'chip-text', text));
    label.appendChild(input);
    label.appendChild(face);
    return { label: label, input: input };
  }
  function buildImprove(options) {
    var box = $('improve-chips');
    box.textContent = '';
    improveInputs = [];
    $('q-improve').classList.toggle('hidden', options.length === 0);
    options.forEach(function (text, i) {
      var c = makeChip(text, 'imp-' + i, text === ALL_GOOD ? 'chip-none' : '');
      box.appendChild(c.label);
      improveInputs.push(c.input);
      c.input.addEventListener('change', function () {
        if (c.input.checked) {
          var allGood = c.input.value === ALL_GOOD;
          improveInputs.forEach(function (o) {
            if (o !== c.input && (allGood || o.value === ALL_GOOD)) o.checked = false;
          });
        }
        clearErr('improve-err', $('q-improve'));
        syncQ3More();
      });
    });
    syncQ3More();
  }
  /** 第 3 題追問：勾了「目前都很好」以外的項目才跳出打字格，標題帶出勾的項目（12-09 晚，原本是獨立的第 4 題）。 */
  function realImprove() { return improveInputs.filter(function (c) { return c.checked && c.value !== ALL_GOOD; }).map(function (c) { return c.value; }); }
  function syncQ3More() {
    var picked = realImprove();
    var t = '可以多說一點是什麼情況嗎？';
    if (picked.length === 1) t = '您勾的「' + picked[0] + '」，可以多說一點是什麼情況嗎？';
    else if (picked.length > 1) t = '您勾的「' + picked[0] + '」等 ' + picked.length + ' 項，可以多說一點是什麼情況嗎？';
    $('q3-title').textContent = t;
    setOpen($('imp-more-wrap'), picked.length > 0);
    reportHeight();
  }

  /* ───────── 第 4 題：孩子的改變（有選項的課程才有，複選，「還看不太出來」互斥） ───────── */
  var chipInputs = [];
  function buildChips(options) {
    var box = $('chips');
    box.textContent = '';
    chipInputs = [];
    state.hasChanges = options.length > 0;
    $('q-change').classList.toggle('hidden', !state.hasChanges);
    if (!state.hasChanges) return;
    options.concat([NONE_OPTION]).forEach(function (text, i) {
      var c = makeChip(text, 'chg-' + i, text === NONE_OPTION ? 'chip-none' : '');
      var input = c.input;
      box.appendChild(c.label);
      chipInputs.push(input);
      input.addEventListener('change', function () { clearErr('chg-err', $('q-change')); syncChips(input); });
    });
  }
  function isNone(input) { return input.value === NONE_OPTION; }
  function realChecked() { return chipInputs.filter(function (c) { return c.checked && !isNone(c); }); }
  function setOpen(wrap, open) {
    wrap.classList.toggle('open', open);
    if (open) wrap.removeAttribute('inert'); else wrap.setAttribute('inert', '');
  }
  function syncChips(changed) {
    if (changed && changed.checked) {
      if (isNone(changed)) chipInputs.forEach(function (c) { if (c !== changed) c.checked = false; });
      else chipInputs.forEach(function (c) { if (isNone(c)) c.checked = false; });
    }
    var any = realChecked().length > 0;
    var none = chipInputs.some(function (c) { return c.checked && isNone(c); });
    setOpen($('story-wrap'), any);
    setOpen($('none-note-wrap'), none);
    syncConsent();
  }
  function syncConsent() {
    var show = realChecked().length > 0 && $('q2').value.trim().length > 0;
    setOpen($('consent-wrap'), show);
    if (!show) clearErr('q4-err', $('q4-box'));
    reportHeight();
  }
  $('q2').addEventListener('input', syncConsent);
  ['q1why', 'q3', 'qother'].forEach(function (id) { $(id).addEventListener('input', reportHeight); });
  Array.prototype.forEach.call(document.querySelectorAll('input[name="q4"]'), function (r) {
    r.addEventListener('change', function () { clearErr('q4-err', $('q4-box')); });
  });
  // 一開始先收合
  ['story-wrap', 'none-note-wrap', 'consent-wrap', 'why-wrap', 'imp-more-wrap'].forEach(function (id) { setOpen($(id), false); });

  function prefillDemo() {
    pick(5);
    var eg = engageInputs[0]; if (eg) { eg.checked = true; state.engage = eg.value; }
    var ag = improveInputs.filter(function (c) { return c.value === ALL_GOOD; })[0]; if (ag) ag.checked = true;
    $('qother').value = '老師很有耐心，謝謝。';
    if (chipInputs[1]) chipInputs[1].checked = true;
    if (chipInputs[3]) chipInputs[3].checked = true;
    $('q2').value = MOCK_Q2;
    syncChips(null);
  }

  /* ───────── 驗證與送出 ───────── */
  function setErr(id, box, text) {
    var e = $(id);
    e.textContent = text;
    e.classList.remove('shake'); void e.offsetWidth; e.classList.add('shake');
    if (box) box.classList.add('is-err');
  }
  function clearErr(id, box) { $(id).textContent = ''; if (box) box.classList.remove('is-err'); }

  function setLoading(btn, loading, label) {
    btn.disabled = loading;
    btn.classList.toggle('is-loading', loading);
    btn.setAttribute('aria-busy', String(loading));
    if (label) btn.querySelector('.btn-label').textContent = label;
  }

  $('submit').addEventListener('click', function () {
    if (state.sending) return;
    var changes = chipInputs.filter(function (c) { return c.checked; }).map(function (c) { return c.value; });
    var real = realChecked().length > 0;
    var q2 = real ? $('q2').value.trim() : '';
    var q4el = document.querySelector('input[name="q4"]:checked');
    var engageEl = document.querySelector('input[name="engage"]:checked');  // 讀畫面上的勾選（瀏覽器還原表單時 state 會是空的）
    var improve = improveInputs.filter(function (c) { return c.checked; }).map(function (c) { return c.value; });
    var first = null;

    // 選擇題一律必填（12-09 保旭定）；打字格（第 1 題追問、第 3 題追問、改變補充、最後一題）選填。照畫面由上到下檢查，捲到第一個沒填的。
    if (!state.score) { setErr('q1-err', $('q1-box'), '請選一個分數。'); first = first || scoreBtns[0]; }
    if (!engageEl) { setErr('engage-err', $('q-engage'), '請選一個。'); first = first || engageInputs[0]; }
    if (improveInputs.length && !improve.length) { setErr('improve-err', $('q-improve'), '請至少選一項；都沒問題就選「目前都很好」。'); first = first || improveInputs[0]; }
    if (state.hasChanges && !changes.length) { setErr('chg-err', $('q-change'), '請至少選一項；還沒看到也沒關係，選「還看不太出來」。'); first = first || chipInputs[0]; }
    if (q2 && !q4el) { setErr('q4-err', $('q4-box'), '請選同意或不同意。'); first = first || document.querySelector('input[name="q4"]'); }
    if (first) {
      try { first.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'center' }); } catch (e) {}
      setTimeout(function () { try { first.focus({ preventScroll: true }); } catch (e) {} }, 300);
      reportHeight();
      return;
    }

    var body = {
      a: 'submit',
      t: TOKEN,
      q1: state.score,
      engage: engageEl.value,
      improve: improve,
      q1why: state.score <= 3 ? $('q1why').value.trim().slice(0, 2000) : '',   // 只送畫面上有跳出來的格子
      q3: realImprove().length ? $('q3').value.trim().slice(0, 2000) : '',
      qother: state.mid ? '' : $('qother').value.trim().slice(0, 2000),
      changes: changes,
      q2: q2.slice(0, 1000),
      q4: q2 ? q4el.value : ''
    };

    state.sending = true;
    setLoading($('submit'), true, '送出中…');
    clearErr('submit-err');

    (MOCK ? mockSubmit(body) : apiPost(body)).then(function (r) {
      state.sending = false;
      if (r && r.status === 'used') return status('used', r.name || (state.data && state.data.name));
      if (r && r.status === 'expired') return status('expired');
      if (r && r.status === 'invalid') return status('invalid');
      if (!r || r.status !== 'ok') return submitFailed();
      thanks(r, r.q2 != null ? String(r.q2) : q2);
    }).catch(function () { state.sending = false; submitFailed(); });
  });

  function submitFailed() {
    setLoading($('submit'), false, '送出');
    setErr('submit-err', null, '系統忙碌，請稍後再試');
    reportHeight();
  }

  /* ───────── 感謝畫面（文字照流程定案第 3 步） ───────── */
  var reviewUrl = '';
  function thanks(r, q2) {
    $('low-note').classList.toggle('hidden', !r.low);
    var invite = $('invite');
    var showInvite = r.invite === 'full' || r.invite === 'short';
    if (showInvite && r.reviewUrl) {
      var shortMode = r.invite === 'short';
      reviewUrl = r.reviewUrl;
      $('inv-title').textContent = shortMode ? '這期上完了，想補上孩子這段時間的變化嗎？' : (q2 ? '願意把您寫的分享到 Google 嗎？' : '願意到 Google 分享孩子的上課經驗嗎？');
      $('how-steps').textContent = q2 ? '到了 Google 之後，選星等、貼上文字、按送出就完成了。給幾顆星、寫什麼都由您決定。' : '到了 Google 之後，選星等、寫下想說的話、按送出就完成了。給幾顆星、寫什麼都由您決定。';
      $('inv-sub').textContent = shortMode ? '之前寫過的，也可以直接更新原本那則。' : '您的分享，能幫其他家長在選課前多一分了解。';
      if (r.online && r.placeName) {
        $('online-note').textContent = '線上班的評論，會留在 Google 上「' + r.placeName + '」這一頁。';
        $('online-note').classList.remove('hidden');
      } else {
        $('online-note').classList.add('hidden');
      }
      var go = $('go-google');
      go.href = MOCK ? '#' : (/^https:\/\//.test(r.reviewUrl) ? r.reviewUrl : '#');
      $('go-label').textContent = q2 ? '複製我寫的內容，前往 Google' : (shortMode ? '前往 Google 更新評論' : '前往 Google 留評論');
      go.setAttribute('aria-label', $('go-label').textContent + '（另開新視窗）');
      $('quote').textContent = q2 || '';
      $('quote-box').classList.toggle('hidden', !q2);
      $('how').classList.toggle('hidden', shortMode);
      invite.classList.remove('hidden');
    } else {
      invite.classList.add('hidden');
    }
    show('v-thanks', $('thanks-title'));
  }

  $('go-google').addEventListener('click', function (e) {
    var text = $('quote').textContent;
    if (text) copy(text);
    if (MOCK) { e.preventDefault(); return; }
    // 先記下「按過分享」，不等回應，直接開 Google（瀏覽器照連結另開新分頁）
    apiPost({ a: 'share', t: TOKEN }, true).catch(function () {});
  });

  function copy(text) {
    var msg = $('copied');
    var done = function () {
      msg.classList.remove('warn');
      $('quote').classList.remove('flash');
      msg.textContent = '已複製您寫的內容，到 Google 後長按輸入框貼上就好。';
      reportHeight();
    };
    var ta = document.createElement('textarea');
    ta.value = text; ta.setAttribute('readonly', '');
    ta.style.position = 'fixed'; ta.style.top = '0'; ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select(); ta.setSelectionRange(0, text.length);
    var ok = false;
    try { ok = document.execCommand('copy'); } catch (err) { ok = false; }
    document.body.removeChild(ta);
    if (ok) done();
    else {
      msg.textContent = '沒辦法自動複製，請先長按上方框裡的文字複製，再按按鈕。';
      msg.classList.add('warn');
      $('quote').classList.add('flash');
      reportHeight();
    }
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, function () {});
  }

  $('no-thanks').addEventListener('click', function () {
    setOpen($('invite-wrap'), false);
    $('bye').classList.remove('hidden');
    setTimeout(reportHeight, 500);
  });

  /* ───────── 退訂 ───────── */
  function showUnsub() { if (MOCK || TOKEN_RE.test(TOKEN)) $('unsub-area').classList.remove('hidden'); }
  $('unsub').addEventListener('click', function () {
    $('unsub').classList.add('hidden');
    $('unsub-confirm').classList.remove('hidden');
    $('unsub-yes').focus();
    reportHeight();
  });
  $('unsub-yes').addEventListener('click', function () {
    var btn = $('unsub-yes');
    setLoading(btn, true);
    clearErr('unsub-err');
    (MOCK ? wait(1000, { status: 'ok' }) : apiPost({ a: 'unsub', t: TOKEN })).then(function (r) {
      if (!r || r.status !== 'ok') throw new Error('unsub');
      $('unsub-confirm').classList.add('hidden');
      $('unsub-done').classList.remove('hidden');
      reportHeight();
    }).catch(function () {
      setLoading(btn, false);
      setErr('unsub-err', null, '系統忙碌，請稍後再試');
      reportHeight();
    });
  });

  /* ───────── 開始 ───────── */
  if (MOCK && MOCK.indexOf('thanks') === 0) {
    state.data = { name: '小安', course: 'Minecraft 程式設計' };
    showUnsub();
    var r = mockThanks();
    thanks(r, r.q2);
  } else if (MOCK === 'incomplete') {
    status('incomplete');
  } else if (!MOCK && !TOKEN_RE.test(TOKEN)) {
    status('incomplete');
  } else if (!MOCK && !EXEC_URL) {
    status('error');
  } else {
    load();
  }
})();

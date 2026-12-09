/*
 * 橘子蘋果程式學苑｜課後問卷「填處理紀錄」頁（給內部顧問）
 * 資料格式照 ~/oa-survey/API約定_v2.md 第 5 節：
 *   讀：GET  EXEC_URL?a=case_get&k=處理代碼
 *   寫：POST EXEC_URL（text/plain）{ a:'case_save', k, handler, result, reasons, note, call1, call2, msg, closed }
 * 驗證規則同後台 saveCase()：已解決要寫備註；聯絡不到要兩次撥打＋一次傳訊息；時間格式 2026-11-10 14:30。
 * 預覽模式：?mock=ok／closed／invalid／error／loading，不連後台。
 */
(function () {
  'use strict';

  var CFG = window.OA_SURVEY_CONFIG || {};
  var EXEC_URL = CFG.EXEC_URL || '';
  var TIMEOUT_MS = 20000;
  var params = new URLSearchParams(location.search);
  var MOCK = params.get('mock');
  var KEY = params.get('k') || '';
  var KEY_RE = /^[A-Za-z0-9_-]{16,64}$/;
  var TIME_RE = /^\d{4}-\d{2}-\d{2}( \d{1,2}:\d{2})?$/;

  var $ = function (id) { return document.getElementById(id); };
  var info = null;
  var saving = false;

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  /* ───────── 呼叫後台 ───────── */
  function withTimeout(p) {
    return new Promise(function (res, rej) {
      var t = setTimeout(function () { rej(new Error('timeout')); }, TIMEOUT_MS);
      p.then(function (v) { clearTimeout(t); res(v); }, function (e) { clearTimeout(t); rej(e); });
    });
  }
  function apiGet(k) {
    return withTimeout(fetch(EXEC_URL + '?a=case_get&k=' + encodeURIComponent(k), { credentials: 'omit', cache: 'no-store' })
      .then(function (r) { if (!r.ok) throw new Error('http'); return r.json(); }));
  }
  function apiPost(body) {
    return withTimeout(fetch(EXEC_URL, {
      method: 'POST', credentials: 'omit',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(body)
    }).then(function (r) { if (!r.ok) throw new Error('http'); return r.json(); }));
  }

  /* ───────── 預覽模式 ───────── */
  function wait(ms, v) { return new Promise(function (res) { setTimeout(function () { res(v); }, ms); }); }
  var MOCK_LISTS = {
    results: ['已解決', '需後續追蹤', '聯絡不到', '已轉教學部'],
    reasons: ['教學內容', '輔導老師', '進度跟不上', '排課時間', '設備網路', '價格退費', '顧問服務', '其他']
  };
  function mockGet() {
    if (MOCK === 'loading') return new Promise(function () {});
    if (MOCK === 'invalid') return wait(600, { status: 'invalid' });
    if (MOCK === 'error') return wait(600, { status: 'error' });
    var i = {
      name: '小安', course: 'Minecraft 程式設計', score: 2, kind: '第4次', deadline: '2026-12-10 21:00',
      result: '', closed: '', handler: '', reasons: [], note: '', call1: '', call2: '', msg: '',
      q1why: '孩子說最近聽不太懂，回家也不太想練習。',
      q3: '最近上課時間跟學校社團撞到，孩子常常趕不上開頭，有點跟不上進度。',
      q2: '', changes: ['還看不太出來'], qother: '',
      engage: '不太想上', improve: ['課程難度或進度', '上課時間或調課']
    };
    if (MOCK === 'closed') {
      i.result = '已解決'; i.closed = '2026-12-09'; i.handler = '王顧問';
      i.reasons = ['排課時間']; i.note = '已與家長通話，協助改到週六上午班，家長同意。';
    }
    return wait(600, { status: 'ok', info: i, results: MOCK_LISTS.results, reasons: MOCK_LISTS.reasons });
  }

  /* ───────── 畫面切換 ───────── */
  function show(id, focusEl) {
    ['v-loading', 'v-status', 'v-form'].forEach(function (v) { $(v).classList.toggle('hidden', v !== id); });
    window.scrollTo(0, 0);
    if (focusEl) setTimeout(function () { try { focusEl.focus({ preventScroll: true }); } catch (e) {} }, 60);
  }
  function statusView(kind) {
    var box = $('v-status');
    box.textContent = '';
    var card = el('div', 'card status');
    var mark = el('div', 'status-mark ' + (kind === 'error' ? 't-warm' : 't-calm'));
    mark.setAttribute('aria-hidden', 'true');
    var NS = 'http://www.w3.org/2000/svg';
    var s = document.createElementNS(NS, 'svg');
    s.setAttribute('width', '32'); s.setAttribute('height', '32'); s.setAttribute('viewBox', '0 0 24 24');
    s.setAttribute('fill', 'none'); s.setAttribute('stroke', 'currentColor'); s.setAttribute('stroke-width', '2');
    s.setAttribute('stroke-linecap', 'round'); s.setAttribute('stroke-linejoin', 'round');
    (kind === 'error'
      ? ['M7 18h10a4 4 0 0 0 .6-7.95A6 6 0 0 0 6.2 9.2 4.5 4.5 0 0 0 7 18z', 'M12 11v3', 'M12 16.5v.01']
      : ['M9 15l6-6', 'M11 6l.9-.9a4.2 4.2 0 0 1 6 6L17 12', 'M13 18l-.9.9a4.2 4.2 0 0 1-6-6L7 12']
    ).forEach(function (d) { var p = document.createElementNS(NS, 'path'); p.setAttribute('d', d); s.appendChild(p); });
    mark.appendChild(s);
    var title = el('h1', 'status-title');
    title.tabIndex = -1;
    card.appendChild(mark);
    card.appendChild(title);
    if (kind === 'error') {
      title.textContent = '系統忙碌，請稍後再試';
      var actions = el('div', 'status-actions');
      var retry = el('button', 'btn btn-secondary', '重試');
      retry.type = 'button';
      retry.addEventListener('click', function () { show('v-loading'); load(); });
      actions.appendChild(retry);
      card.appendChild(actions);
    } else {
      title.textContent = '找不到這筆紀錄';
      card.appendChild(el('p', 'status-body', '請從低分通知訊息裡的連結重新打開。'));
    }
    box.appendChild(card);
    show('v-status', title);
  }

  /* ───────── 讀取 ───────── */
  function load() {
    var p = MOCK ? mockGet() : apiGet(KEY);
    p.then(function (r) {
      if (!r || r.status === 'invalid') return statusView('invalid');
      if (r.status !== 'ok' || !r.info) return statusView('error');
      render(r);
    }).catch(function () { statusView('error'); });
  }

  function optionPill(type, name, value, checked) {
    var label = el('label', 'opt');
    var input = document.createElement('input');
    input.type = type; input.name = name; input.value = value; input.checked = !!checked;
    var face = el('span', 'opt-face');
    var mark = el('span', type === 'radio' ? 'radio' : 'box');
    mark.setAttribute('aria-hidden', 'true');
    if (type === 'checkbox') {
      var NS = 'http://www.w3.org/2000/svg';
      var s = document.createElementNS(NS, 'svg');
      s.setAttribute('width', '12'); s.setAttribute('height', '12'); s.setAttribute('viewBox', '0 0 24 24');
      s.setAttribute('fill', 'none'); s.setAttribute('stroke', '#2D2E32'); s.setAttribute('stroke-width', '3.4');
      s.setAttribute('stroke-linecap', 'round'); s.setAttribute('stroke-linejoin', 'round');
      var p = document.createElementNS(NS, 'path'); p.setAttribute('d', 'M5 12.5l4.2 4.2L19 7');
      s.appendChild(p); mark.appendChild(s);
    }
    face.appendChild(mark);
    face.appendChild(el('span', null, value));
    label.appendChild(input);
    label.appendChild(face);
    return label;
  }

  function render(r) {
    info = r.info;
    $('c-name').textContent = info.name || '';
    $('c-course').textContent = info.course || '';
    $('c-score').textContent = String(info.score || '');
    $('c-score-box').classList.toggle('is-low', Number(info.score) <= 2);
    $('c-score-box').setAttribute('aria-label', (info.score || '') + ' 分');
    $('c-kind').textContent = info.kind || '';
    $('c-deadline').textContent = info.deadline || '';
    var st = $('c-state');
    st.textContent = info.result ? (info.result + (info.closed ? '，' + info.closed + ' 結案' : '')) : '尚未填寫';
    st.classList.toggle('is-open', !info.closed);

    setSaid($('c-q1why'), info.q1why);
    setSaid($('c-engage'), info.engage);
    setTags($('c-improve'), info.improve);
    setSaid($('c-q3'), info.q3);
    setSaid($('c-q2'), info.q2);
    setTags($('c-changes'), info.changes);
    setSaid($('c-qother'), info.qother);

    $('handler').value = info.handler || '';
    $('note').value = info.note || '';
    $('call1').value = info.call1 || '';
    $('call2').value = info.call2 || '';
    $('msg').value = info.msg || '';
    $('closed').value = /^\d{4}-\d{2}-\d{2}$/.test(info.closed || '') ? info.closed : '';

    var rs = $('results'); rs.textContent = '';
    (r.results || []).forEach(function (v) {
      var p = optionPill('radio', 'result', v, v === info.result);
      p.querySelector('input').addEventListener('change', toggleUnreach);
      rs.appendChild(p);
    });
    var rn = $('reasons'); rn.textContent = '';
    var picked = Array.isArray(info.reasons) ? info.reasons : [];
    (r.reasons || []).forEach(function (v) { rn.appendChild(optionPill('checkbox', 'reason', v, picked.indexOf(v) >= 0)); });

    toggleUnreach();
    show('v-form', $('case-title'));
  }
  function setSaid(node, text) {
    var t = (text || '').trim();
    node.textContent = t || '未填';
    node.classList.toggle('is-empty', !t);
  }
  /** 複選題答案：有勾就排成標籤，沒勾寫「未填」。 */
  function setTags(node, items) {
    node.textContent = '';
    var list = Array.isArray(items) ? items.filter(String) : [];
    if (!list.length) { node.appendChild(el('p', 'said-text is-empty', '未填')); return; }
    var box = el('div', 'tag-list');
    list.forEach(function (c) { box.appendChild(el('span', 'tag', c)); });
    node.appendChild(box);
  }

  function selectedResult() {
    var r = document.querySelector('input[name=result]:checked');
    return r ? r.value : '';
  }
  function toggleUnreach() {
    var open = selectedResult() === '聯絡不到';
    var w = $('unreach');
    w.classList.toggle('open', open);
    if (open) w.removeAttribute('inert'); else w.setAttribute('inert', '');
  }

  /* ───────── 儲存 ───────── */
  function out(text, ok) {
    var o = $('out');
    o.textContent = text;
    o.className = 'out ' + (ok ? 'ok' : 'bad');
  }
  function validate(form) {
    var has = function (v, old) { return TIME_RE.test(v) || !!old; };
    if (!form.handler) return { msg: '請填處理人。', field: $('handler') };
    if (!form.result) return { msg: '請選處理結果。', field: document.querySelector('input[name=result]') };
    if (form.result === '已解決' && !form.note && !info.note) return { msg: '選「已解決」請在備註寫怎麼處理的。', field: $('note') };
    if (form.result === '聯絡不到' && !(has(form.call1, info.call1) && has(form.call2, info.call2) && has(form.msg, info.msg))) {
      return { msg: '選「聯絡不到」請填兩次撥打時間和一次傳訊息時間（格式：2026-11-10 14:30）。', field: $('call1') };
    }
    var bad = ['call1', 'call2', 'msg'].filter(function (k) { return form[k] && !TIME_RE.test(form[k]); });
    if (bad.length) return { msg: '時間格式請寫成：2026-11-10 14:30', field: $(bad[0]) };
    return null;
  }
  function setLoading(loading) {
    var b = $('save');
    b.disabled = loading;
    b.classList.toggle('is-loading', loading);
    b.setAttribute('aria-busy', String(loading));
    b.querySelector('.btn-label').textContent = loading ? '儲存中…' : '儲存';
  }

  $('save').addEventListener('click', function () {
    if (saving || !info) return;
    var form = {
      handler: $('handler').value.trim(),
      result: selectedResult(),
      reasons: Array.prototype.map.call(document.querySelectorAll('input[name=reason]:checked'), function (c) { return c.value; }),
      note: $('note').value.trim(),
      call1: $('call1').value.trim(),
      call2: $('call2').value.trim(),
      msg: $('msg').value.trim(),
      closed: $('closed').value
    };
    Array.prototype.forEach.call(document.querySelectorAll('.input.is-err'), function (n) { n.classList.remove('is-err'); });
    var err = validate(form);
    if (err) {
      out(err.msg, false);
      if (err.field) {
        if (err.field.classList.contains('input')) err.field.classList.add('is-err');
        try { err.field.focus(); } catch (e) {}
      }
      return;
    }
    saving = true;
    setLoading(true);
    $('out').textContent = '';
    var body = { a: 'case_save', k: KEY };
    Object.keys(form).forEach(function (k) { body[k] = form[k]; });

    (MOCK ? wait(1200, { ok: true, msg: '已記錄，謝謝。' }) : apiPost(body)).then(function (r) {
      saving = false;
      setLoading(false);
      if (r && r.ok) {
        out(r.msg || '已記錄，謝謝。', true);
        info.handler = form.handler; info.result = form.result;
        if (form.note) info.note = form.note;
        if (form.call1) info.call1 = form.call1;
        if (form.call2) info.call2 = form.call2;
        if (form.msg) info.msg = form.msg;
        if (form.closed) info.closed = form.closed;
        var st = $('c-state');
        st.textContent = form.result + (info.closed ? '，' + info.closed + ' 結案' : '');
        st.classList.toggle('is-open', !info.closed);
      } else {
        out((r && r.msg) || '沒有儲存成功，請再按一次。', false);
      }
    }).catch(function () {
      saving = false;
      setLoading(false);
      out('沒有儲存成功，請再按一次。', false);
    });
  });

  /* ───────── 開始 ───────── */
  if (!MOCK && !KEY_RE.test(KEY)) statusView('invalid');
  else if (!MOCK && !EXEC_URL) statusView('error');
  else load();
})();

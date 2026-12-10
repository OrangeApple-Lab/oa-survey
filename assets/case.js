/*
 * 橘子蘋果程式學苑｜課後問卷「低分處理紀錄」頁（給內部顧問）
 * 資料格式照 ~/oa-survey/API約定_v2.md 第 5 節：
 *   讀：GET  EXEC_URL?a=case_get&k=處理代碼
 *   寫：POST EXEC_URL（text/plain）{ a:'case_save', k, handler, result, track, next, reasons, note }
 * 12-09 晚起三種狀態：待處理／追蹤中／已解決，只有已解決算完成。
 *   追蹤中要選追蹤原因、填下次聯絡日（明天起、最晚 14 天內）；兩種都要寫這次的內容。每次儲存加一行處理歷程。
 * 預覽模式：?mock=ok／tracking／closed／invalid／error／loading，不連後台。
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
  var DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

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
    results: ['追蹤中', '已解決'],
    tracks: ['還要再談', '已轉教學部，等回訪', '這次沒聯絡到'],
    reasons: ['教學內容', '輔導老師', '進度跟不上', '排課時間', '設備網路', '價格退費', '顧問服務', '其他']
  };
  function mockGet() {
    if (MOCK === 'loading') return new Promise(function () {});
    if (MOCK === 'invalid') return wait(600, { status: 'invalid' });
    if (MOCK === 'error') return wait(600, { status: 'error' });
    var i = {
      name: '小安', course: 'Minecraft 程式設計', score: 2, kind: '第4次', deadline: '2026-12-10 21:00',
      state: '待處理', result: '', track: '', next: '', closed: '', handler: '王顧問', windows: '王顧問', reasons: [], history: [],
      today: '2026-12-09', nextMax: '2026-12-23',
      student: { attended: '4／16 堂', absent: '最近沒有缺席', term: '新生第一期', cooling: true, history: '這是第一份', slot: '週六 10:00–11:30', place: '線上課', corp: 'https://corp.orangeapple.co/' },
      q1why: '孩子說最近聽不太懂，回家也不太想練習。',
      q3: '最近上課時間跟學校社團撞到，孩子常常趕不上開頭，有點跟不上進度。',
      q2: '', changes: ['還看不太出來'], qother: '',
      engage: '不太想上', improve: ['課程難度或進度', '上課時間或調課']
    };
    if (MOCK === 'tracking') {
      i.state = '追蹤中'; i.result = '追蹤中'; i.track = '已轉教學部，等回訪'; i.next = '2026-12-15';
      i.history = ['12/9 15:30｜王顧問｜追蹤中（已轉教學部，等回訪），下次聯絡 12/15｜家長希望換時段，已請教學部找週六上午班。'];
    }
    if (MOCK === 'closed') {
      i.state = '已解決'; i.result = '已解決'; i.closed = '2026-12-15'; i.reasons = ['排課時間'];
      i.history = ['12/9 15:30｜王顧問｜追蹤中（已轉教學部，等回訪），下次聯絡 12/15｜家長希望換時段，已請教學部找週六上午班。',
                   '12/15 10:05｜王顧問｜已解決｜已改到週六上午班，家長說孩子比較跟得上了。'];
    }
    return wait(600, { status: 'ok', info: i, results: MOCK_LISTS.results, tracks: MOCK_LISTS.tracks, reasons: MOCK_LISTS.reasons });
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

  function fmtDate(ymd) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd || '');
    if (!m) return ymd || '';
    var d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    return Number(m[2]) + '/' + Number(m[3]) + '（' + '日一二三四五六'.charAt(d.getDay()) + '）';
  }
  function renderState() {
    var st = $('c-state');
    st.className = 'state-banner';
    if (info.state === '已解決') {
      st.classList.add('is-done');
      st.textContent = '🟢 已解決' + (info.closed ? '｜' + fmtDate(info.closed) + ' 結案' : '') + '。不會再提醒任何人。';
    } else if (info.state === '追蹤中') {
      st.classList.add('is-track');
      st.textContent = '🟡 追蹤中｜下次聯絡 ' + fmtDate(info.next) + (info.track ? '（' + info.track + '）' : '') + '。當天系統會提醒你。';
    } else {
      st.classList.add('is-open');
      st.textContent = '🔴 待處理｜請在 ' + (info.deadline || '期限') + ' 前打電話給家長。';
    }
    $('form-title').textContent = info.state === '已解決' ? '要補充或重新打開這筆，也可以再儲存一次' : '這次聯絡的結果';
    var h = Array.isArray(info.history) ? info.history : [];
    $('history-card').classList.toggle('hidden', !h.length);
    var ol = $('c-history'); ol.textContent = '';
    h.forEach(function (line) {
      var parts = String(line).split('｜');
      var li = el('li');
      li.appendChild(el('p', 'h-when', parts.slice(0, 3).join('｜')));
      if (parts.length > 3) li.appendChild(el('p', 'h-note', parts.slice(3).join('｜')));
      ol.appendChild(li);
    });
  }
  function kvRow(table, label, value, opts) {
    var tr = el('tr');
    tr.appendChild(el('th', null, label));
    var td = el('td');
    var t = (value || '').toString().trim();
    if (!t) { td.textContent = '沒寫'; td.className = 'is-empty'; }
    else if (opts && opts.quote) { td.appendChild(el('span', 'kv-quote', '「' + t + '」')); }
    else td.textContent = t;
    if (opts && opts.warn) td.appendChild(el('span', 'warn-chip', opts.warn));
    tr.appendChild(td);
    table.appendChild(tr);
  }

  function render(r) {
    info = r.info;
    $('c-name').textContent = info.name || '';
    $('c-course').textContent = info.course || '';
    $('c-score').textContent = String(info.score || '');
    $('c-score-box').classList.toggle('is-low', Number(info.score) <= 2);
    $('c-score-box').setAttribute('aria-label', (info.score || '') + ' 分');
    var k = String(info.kind || '');
    $('c-kind').textContent = k === '第4次' ? '第 4 堂問卷' : (/^期中/.test(k) ? '期中短版問卷（第 ' + k.replace(/^期中/, '') + ' 堂）' : '最後一堂問卷');
    $('c-windows').textContent = info.windows || '（未知）';
    $('c-deadline').textContent = info.deadline || '';

    var said = $('c-said'); said.textContent = '';
    if (Number(info.score) <= 3) kvRow(said, '不滿意的原因', info.q1why, { quote: true });
    kvRow(said, '可以再好一點', (info.improve || []).join('、'));
    if (info.q3) kvRow(said, '補充', info.q3, { quote: true });
    kvRow(said, '孩子喜歡上課嗎', info.engage);
    var real = (info.changes || []).filter(function (c) { return c && c !== '還看不太出來'; });
    if (real.length) kvRow(said, '家長看到的改變', real.join('、'));
    if (info.q2) kvRow(said, '想跟其他家長說', info.q2, { quote: true });
    if (!/^期中/.test(String(info.kind || ''))) kvRow(said, '其他想說的', info.qother, { quote: true });  // 期中短版沒有這題

    var s = info.student || {};
    var stu = $('c-student'); stu.textContent = '';
    kvRow(stu, '出席', [s.attended, s.absent].filter(Boolean).join('，'));
    kvRow(stu, '報名', s.term, s.cooling ? { warn: '還在猶豫期內' } : null);
    kvRow(stu, '歷次分數', s.history === '這是第一份' ? '第一次填問卷' : s.history);
    kvRow(stu, '班級', [s.slot, s.place].filter(Boolean).join('｜'));
    if (s.corp) $('c-corp').href = s.corp; else $('c-corp-wrap').textContent = '家長電話請到 corp 看（這裡不放電話）。';

    renderState();
    $('handler').value = info.handler || '';
    $('note').value = '';
    $('next').min = nextMin();
    $('next').max = info.nextMax || '';
    $('next').value = info.state === '追蹤中' && info.next > (info.today || '') ? info.next : '';
    Array.prototype.forEach.call(document.querySelectorAll('input[name=result]'), function (n) {
      n.checked = n.value === info.result && info.state === '追蹤中';
      n.addEventListener('change', toggleTrack);
    });
    var tk = $('tracks'); tk.textContent = '';
    (r.tracks || []).forEach(function (v) { tk.appendChild(optionPill('radio', 'track', v, v === info.track && info.state === '追蹤中')); });
    var rn = $('reasons'); rn.textContent = '';
    var picked = Array.isArray(info.reasons) ? info.reasons : [];
    (r.reasons || []).forEach(function (v) { rn.appendChild(optionPill('checkbox', 'reason', v, picked.indexOf(v) >= 0)); });

    toggleTrack();
    show('v-form', $('case-title'));
  }
  function nextMin() {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(info.today || '');
    if (!m) return '';
    var d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + 1);
    var p = function (n) { return (n < 10 ? '0' : '') + n; };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  }

  function selected(name) {
    var r = document.querySelector('input[name=' + name + ']:checked');
    return r ? r.value : '';
  }
  function toggleTrack() {
    var res = selected('result');
    var open = res === '追蹤中';
    var w = $('track-more');
    w.classList.toggle('open', open);
    if (open) w.removeAttribute('inert'); else w.setAttribute('inert', '');
    $('note-label').textContent = res === '已解決' ? '怎麼解決的' : '這次談了什麼';
    $('note').placeholder = res === '已解決' ? '例：已改到週六上午班，家長說孩子比較跟得上了。' : '例：家長希望換時段，已請教學部找週六上午班。';
  }

  /* ───────── 儲存 ───────── */
  function out(text, ok) {
    var o = $('out');
    o.textContent = text;
    o.className = 'out ' + (ok ? 'ok' : 'bad');
  }
  function validate(form) {
    if (!form.handler) return { msg: '請填處理人。', field: $('handler') };
    if (!form.result) return { msg: '請選結果：追蹤中或已解決。', field: document.querySelector('input[name=result]') };
    if (form.result === '追蹤中') {
      if (!form.track) return { msg: '請選為什麼還要追蹤。', field: document.querySelector('input[name=track]') };
      if (!DATE_RE.test(form.next) || form.next < nextMin() || (info.nextMax && form.next > info.nextMax)) {
        return { msg: '下次聯絡日請選明天到 ' + fmtDate(info.nextMax) + ' 之間的日期。', field: $('next') };
      }
    }
    if (!form.note) return { msg: form.result === '已解決' ? '請寫怎麼解決的。' : '請寫這次談了什麼。', field: $('note') };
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
    var res = selected('result');
    var form = {
      handler: $('handler').value.trim(),
      result: res,
      track: res === '追蹤中' ? selected('track') : '',
      next: res === '追蹤中' ? $('next').value : '',
      reasons: Array.prototype.map.call(document.querySelectorAll('input[name=reason]:checked'), function (c) { return c.value; }),
      note: $('note').value.trim()
    };
    Array.prototype.forEach.call(document.querySelectorAll('.is-err'), function (n) { n.classList.remove('is-err'); });
    var err = validate(form);
    if (err) {
      out(err.msg, false);
      if (err.field) {
        if (err.field.classList.contains('input') || err.field.classList.contains('field')) err.field.classList.add('is-err');
        try { err.field.focus(); } catch (e) {}
      }
      return;
    }
    saving = true;
    setLoading(true);
    $('out').textContent = '';
    var body = { a: 'case_save', k: KEY };
    Object.keys(form).forEach(function (k) { body[k] = form[k]; });

    var mockRes = function () {
      var h = (info.history || []).slice();
      h.push('剛剛｜' + form.handler + '｜' + (res === '已解決' ? '已解決' : '追蹤中（' + form.track + '），下次聯絡 ' + fmtDate(form.next)) + '｜' + form.note);
      return { ok: true, msg: res === '已解決' ? '已記錄，這筆結案了。謝謝！' : '已記錄。' + fmtDate(form.next) + ' 當天系統會提醒你再聯絡。', state: res, history: h };
    };
    (MOCK ? wait(1000, mockRes()) : apiPost(body)).then(function (r) {
      saving = false;
      setLoading(false);
      if (r && r.ok) {
        out(r.msg || '已記錄，謝謝。', true);
        info.handler = form.handler; info.result = res; info.state = r.state || res;
        info.track = form.track; info.next = form.next;
        if (res === '已解決') info.closed = info.today || '';
        if (Array.isArray(r.history)) info.history = r.history;
        $('note').value = '';
        renderState();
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

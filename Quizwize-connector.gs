/* Quizwize connector for Google Sheets – version 1.0
   Surveys, quizzes and exams for medicine and public health. A WizeLabs initiative of WizeLabs Health.
   Created and compiled by Dr Surendran Venkataraman. (c) 2026 WizeLabs Health.

   What it does: stores your Quizwize forms and every response in THIS Google Sheet, in your own Google Drive.
   Respondents never sign in. Answer keys for exams stay in this Sheet; scoring happens here, not on students' phones.
   Photos and signatures are saved in your Drive folder "Quizwize uploads". WizeLabs never receives your data.

   SET UP (about 5 minutes, once):
   1. Open https://sheets.google.com and create a blank spreadsheet. Name it "Quizwize data".
   2. In the spreadsheet: Extensions > Apps Script. Delete everything in the editor, paste this whole file, click Save.
   3. In the toolbar drop-down choose the function "setup", then click Run.
      Google asks for permission: Review permissions > choose your account > Advanced > Go to (project) (unsafe) > Allow.
      ("Unsafe" only means Google has not reviewed this script; it is your own copy running in your own account.)
      The log shows your ADMIN KEY. It is also written in the new "Settings" tab of the Sheet.
   4. Deploy > New deployment > gear icon > Web app.
      Execute as: Me.   Who has access: Anyone.   Click Deploy and copy the Web app URL (it ends in /exec).
   5. In Quizwize open Settings > Connect Google Drive. Paste the Web app URL and the admin key. Click Test connection.

   Keep the admin key private: with it and the web-app address, a person can edit your forms and read responses.
   The web-app address alone only lets people open your published forms and submit answers.

   AFTER UPDATING THIS CODE (for a new Quizwize version): Deploy > Manage deployments > pencil icon >
   Version: New version > Deploy. The /exec address stays the same.

   Limits to know: Google lets about 30 copies of this script run at the same moment. When many students submit
   together, Quizwize keeps each answer sheet on the student's device and retries automatically until it is saved.
   Ask students not to close the page until it says "Submitted". A Google Sheet holds up to 10 million cells.
   Google's current quotas: https://developers.google.com/apps-script/guides/services/quotas
   Do not run doGet or doPost from the editor; Quizwize calls them. */

/* Quizwize core – question types, logic, calculations, scoring, item analysis, import/export.
   Shared by the app and by the Google Apps Script connector (no DOM; plain ES2017).
   A WizeLabs initiative of WizeLabs Health. Created and compiled by Dr Surendran Venkataraman. */
var QW = (function () {
  'use strict';
  var VERSION = '1.0';
  var AR_OPTS = [
    { id: 'a', t: 'Both Assertion and Reason are true, and the Reason is the correct explanation of the Assertion' },
    { id: 'b', t: 'Both Assertion and Reason are true, but the Reason is NOT the correct explanation of the Assertion' },
    { id: 'c', t: 'Assertion is true, but Reason is false' },
    { id: 'd', t: 'Assertion is false, but Reason is true' },
    { id: 'e', t: 'Both Assertion and Reason are false' }];
  var TF_OPTS = [{ id: 't', t: 'True' }, { id: 'f', t: 'False' }];
  // g: group; q: answerable; s: can be scored (quiz/exam); auto: scored automatically
  var TYPES = {
    section: { l: 'Section / page break', g: 'layout' },
    info: { l: 'Text or image block', g: 'layout' },
    short: { l: 'Short answer', g: 'text', q: 1, s: 1 },
    long: { l: 'Paragraph / essay', g: 'text', q: 1, s: 1 },
    number: { l: 'Number', g: 'text', q: 1 },
    date: { l: 'Date', g: 'text', q: 1 },
    time: { l: 'Time', g: 'text', q: 1 },
    single: { l: 'Multiple choice (one answer)', g: 'choice', q: 1, o: 1 },
    multi: { l: 'Checkboxes (many answers)', g: 'choice', q: 1, o: 1 },
    dropdown: { l: 'Dropdown', g: 'choice', q: 1, o: 1 },
    scale: { l: 'Linear scale', g: 'scale', q: 1 },
    rating: { l: 'Star rating', g: 'scale', q: 1 },
    slider: { l: 'Slider', g: 'scale', q: 1 },
    nps: { l: 'Net Promoter Score (0–10)', g: 'scale', q: 1 },
    grid: { l: 'Likert / matrix grid (one per row)', g: 'scale', q: 1 },
    checkgrid: { l: 'Checkbox grid', g: 'scale', q: 1 },
    rank: { l: 'Ranking', g: 'scale', q: 1, o: 1 },
    gps: { l: 'GPS location', g: 'field', q: 1 },
    file: { l: 'Photo / file upload', g: 'field', q: 1 },
    signature: { l: 'Signature', g: 'field', q: 1 },
    calc: { l: 'Calculated field (formula)', g: 'field' },
    mcq: { l: 'MCQ – single best answer', g: 'assess', q: 1, s: 1, auto: 1, o: 1 },
    mcqm: { l: 'MCQ – multiple correct', g: 'assess', q: 1, s: 1, auto: 1, o: 1 },
    truefalse: { l: 'True / False', g: 'assess', q: 1, s: 1, auto: 1 },
    ar: { l: 'Assertion–Reason', g: 'assess', q: 1, s: 1, auto: 1 },
    match: { l: 'Match the following / EMQ', g: 'assess', q: 1, s: 1, auto: 1 },
    order: { l: 'Arrange in order (sequencing)', g: 'assess', q: 1, s: 1, auto: 1, o: 1 },
    fill: { l: 'Fill in the blanks', g: 'assess', q: 1, s: 1, auto: 1 },
    numeric: { l: 'Numerical answer (with tolerance)', g: 'assess', q: 1, s: 1, auto: 1 },
    hotspot: { l: 'Image spotter (click the spot)', g: 'assess', q: 1, s: 1, auto: 1 }
  };
  var GROUPS = [['text', 'Text and numbers'], ['choice', 'Choices'], ['scale', 'Scales, grids and ranking'], ['field', 'Field data'],
    ['assess', 'Quiz and exam questions'], ['layout', 'Layout']];

  function uid(n) { var s = '', c = 'abcdefghijkmnpqrstuvwxyz23456789'; for (var i = 0; i < (n || 8); i++) s += c[Math.floor(Math.random() * c.length)]; return s; }
  function num(v) { if (v === '' || v == null || typeof v === 'boolean') return NaN; var n = Number(v); return isFinite(n) ? n : NaN; }
  function isEmpty(v) {
    if (v == null || v === '') return true;
    if (Array.isArray(v)) return v.length === 0 || v.every(function (x) { return x == null || String(x).trim() === ''; });
    if (typeof v === 'object') return Object.keys(v).length === 0;
    return false;
  }
  function norm(s) { return String(s == null ? '' : s).toLowerCase().replace(/\s+/g, ' ').replace(/[.,;:!?]+$/, '').trim(); }
  function hash(s) { s = String(s); var h = 2166136261; for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
  function rng(seed) { var a = hash(seed); return function () { a = (a + 0x6D2B79F5) | 0; var t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  function shuffled(arr, seed) { var a = arr.slice(), r = rng(seed); for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(r() * (i + 1)); var t = a[i]; a[i] = a[j]; a[j] = t; } return a; }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }

  function newItem(type) {
    var it = { id: uid(6), type: type, text: '', req: false };
    var T = TYPES[type] || {};
    if (T.o) it.opts = [{ id: uid(4), t: 'Option 1' }, { id: uid(4), t: 'Option 2' }];
    if (type === 'mcq' || type === 'mcqm') it.opts = ['A', 'B', 'C', 'D'].map(function (x) { return { id: uid(4), t: 'Option ' + x }; });
    if (type === 'order') it.opts = ['First', 'Second', 'Third', 'Fourth'].map(function (x) { return { id: uid(4), t: x }; });
    if (type === 'truefalse') it.key = 't';
    if (type === 'ar') { it.assert = ''; it.reason = ''; it.key = 'a'; }
    if (type === 'scale') { it.min = 1; it.max = 5; it.lo = 'Strongly disagree'; it.hi = 'Strongly agree'; }
    if (type === 'rating') it.max = 5;
    if (type === 'slider') { it.min = 0; it.max = 100; it.step = 1; }
    if (type === 'grid' || type === 'checkgrid') {
      it.rows = [{ id: uid(4), t: 'Statement 1' }, { id: uid(4), t: 'Statement 2' }];
      it.cols = ['Strongly disagree', 'Disagree', 'Neutral', 'Agree', 'Strongly agree'].map(function (t, i) { return { id: uid(4), t: t, v: i + 1 }; });
    }
    if (type === 'match') {
      it.left = [{ id: uid(4), t: 'Item 1' }, { id: uid(4), t: 'Item 2' }];
      it.right = [{ id: uid(4), t: 'Answer 1' }, { id: uid(4), t: 'Answer 2' }, { id: uid(4), t: 'Distractor' }];
      it.key = {}; it.key[it.left[0].id] = it.right[0].id; it.key[it.left[1].id] = it.right[1].id;
    }
    if (type === 'fill') it.text = 'The ___ is filled with [[answer|alternative answer]].';
    if (type === 'numeric') { it.key = 0; it.tol = 0; }
    if (type === 'hotspot') it.regions = [];
    if (type === 'calc') { it.formula = ''; it.dp = 1; it.bands = []; }
    if (type === 'section') it.text = 'New section';
    if (T.s) { it.marks = 1; }
    return it;
  }

  function newForm(kind) {
    var f = { id: uid(10), v: 1, kind: kind || 'survey', title: '', desc: '', items: [], created: Date.now(), updated: Date.now(),
      settings: { collectName: kind !== 'survey', collectRoll: kind === 'exam', consent: '', shuffleQ: false, shuffleOpt: kind !== 'survey', time: 0,
        neg: 0, showScore: kind === 'exam' ? 'after' : 'instant', review: kind === 'quiz', feedback: 'end', pass: 50, oneAttempt: kind === 'exam',
        code: '', openAt: '', closeAt: '', maxResp: 0, thanks: 'Thank you. Your response has been recorded.', progress: true, back: true, accept: true } };
    return f;
  }

  /* ---------- labels and options ---------- */
  function optsOf(it) {
    if (it.type === 'truefalse') return TF_OPTS;
    if (it.type === 'ar') return AR_OPTS;
    return it.opts || [];
  }
  function optText(it, id) {
    if (id === 'other') return 'Other';
    var o = optsOf(it).filter(function (x) { return x.id === id; })[0];
    return o ? o.t : String(id);
  }
  function plain(s) { return String(s || '').replace(/\[\[[^\]]*\]\]/g, '___').replace(/\*\*([^*]+)\*\*/g, '$1').replace(/\*([^*\n]+)\*/g, '$1').replace(/\^([^^\s]+)\^/g, '$1').replace(/~([^~\s]+)~/g, '$1').replace(/\[([^\]]+)\]\((https?:[^)]+)\)/g, '$1').replace(/\s+/g, ' ').trim(); }
  function label(it, i) { var t = it.type === 'ar' ? 'Assertion: ' + (it.assert || '') : plain(it.text); return (i != null ? 'Q' + i + '. ' : '') + (t || TYPES[it.type].l); }
  function blanks(it) { var out = [], re = /\[\[([^\]]*)\]\]/g, m; while ((m = re.exec(String(it.text || '')))) out.push(m[1].split('|').map(function (x) { return x.trim(); }).filter(Boolean)); return out; }
  function questions(form) { return form.items.filter(function (it) { return TYPES[it.type] && TYPES[it.type].q; }); }
  function scored(form) { return form.kind !== 'survey'; }
  function isScoredItem(form, it) { return scored(form) && TYPES[it.type] && TYPES[it.type].s && !(num(it.marks) === 0); }

  /* ---------- pages (sections) ---------- */
  function pages(form) {
    var out = [{ sec: null, items: [] }];
    form.items.forEach(function (it) {
      if (it.type === 'section') { out.push({ sec: it, items: [] }); return; }
      out[out.length - 1].items.push(it);
    });
    if (out.length > 1 && !out[0].items.length) out.shift();
    return out;
  }

  /* ---------- numeric value of an answer (for formulas and logic) ---------- */
  function valueOf(form, id, answers) {
    var it = byId(form, id); var a = answers[id];
    if (!it) return NaN;
    if (it.type === 'calc') return num(a);
    if (a == null || a === '') return NaN;
    if (['number', 'numeric', 'scale', 'rating', 'slider', 'nps'].indexOf(it.type) >= 0) return num(a);
    if (['single', 'dropdown', 'mcq', 'truefalse', 'ar'].indexOf(it.type) >= 0) {
      var o = optsOf(it).filter(function (x) { return x.id === a; })[0];
      if (!o) return NaN; if (o.v != null && o.v !== '') return num(o.v);
      return optsOf(it).indexOf(o) + 1;
    }
    if (it.type === 'multi' || it.type === 'mcqm') {
      if (!Array.isArray(a)) return NaN; var s = 0;
      a.forEach(function (x) { var o = optsOf(it).filter(function (y) { return y.id === x; })[0]; if (o) s += (o.v != null && o.v !== '') ? num(o.v) || 0 : 1; });
      return s;
    }
    if (it.type === 'grid' && a && typeof a === 'object') {
      var t = 0, any = false;
      Object.keys(a).forEach(function (r) { var c = (it.cols || []).filter(function (y) { return y.id === a[r]; })[0]; if (c) { any = true; t += num(c.v) || 0; } });
      return any ? t : NaN;
    }
    if (it.type === 'date') { var d = Date.parse(a + 'T00:00:00Z'); return isFinite(d) ? d / 86400000 : NaN; }
    return num(a);
  }
  function byId(form, id) { for (var i = 0; i < form.items.length; i++) if (form.items[i].id === id) return form.items[i]; return null; }

  /* ---------- formula evaluator (no eval) ----------
     {id} refers to a question; + - * / ^ ( ) < > <= >= == != ; functions: round(x,d) min max abs sqrt ln log10 exp floor ceil if(c,a,b) sum avg */
  var FN = {
    round: function (x, d) { var p = Math.pow(10, d || 0); return Math.round(x * p) / p; }, min: Math.min, max: Math.max, abs: Math.abs, sqrt: Math.sqrt,
    ln: Math.log, log: Math.log10, log10: Math.log10, exp: Math.exp, floor: Math.floor, ceil: Math.ceil,
    if: function (c, a, b) { return c ? a : b; },
    sum: function () { var s = 0; for (var i = 0; i < arguments.length; i++) s += arguments[i]; return s; },
    avg: function () { var s = 0; for (var i = 0; i < arguments.length; i++) s += arguments[i]; return arguments.length ? s / arguments.length : NaN; }
  };
  function tokenize(src) {
    var t = [], i = 0, s = String(src || '');
    while (i < s.length) {
      var c = s[i];
      if (/\s/.test(c)) { i++; continue; }
      if (c === '{') { var j = s.indexOf('}', i); if (j < 0) throw new Error('Missing }'); t.push({ k: 'ref', v: s.slice(i + 1, j).trim() }); i = j + 1; continue; }
      var m = /^(\d+\.?\d*|\.\d+)(e[+-]?\d+)?/i.exec(s.slice(i)); if (m) { t.push({ k: 'n', v: Number(m[0]) }); i += m[0].length; continue; }
      m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(s.slice(i)); if (m) { t.push({ k: 'id', v: m[0].toLowerCase() }); i += m[0].length; continue; }
      m = /^(<=|>=|==|!=|[-+*/^(),<>])/.exec(s.slice(i)); if (m) { t.push({ k: 'op', v: m[0] }); i += m[0].length; continue; }
      throw new Error('Unexpected "' + c + '"');
    }
    return t;
  }
  function evaluate(src, get) {
    var t = tokenize(src), p = 0;
    function peek(v) { return p < t.length && t[p].k === 'op' && t[p].v === v; }
    function take(v) { if (!peek(v)) throw new Error('Expected ' + v); p++; }
    function cmp() {
      var a = add();
      if (p < t.length && t[p].k === 'op' && ['<', '>', '<=', '>=', '==', '!='].indexOf(t[p].v) >= 0) {
        var o = t[p++].v, b = add();
        return ({ '<': a < b, '>': a > b, '<=': a <= b, '>=': a >= b, '==': a === b, '!=': a !== b })[o] ? 1 : 0;
      }
      return a;
    }
    function add() { var a = mul(); while (peek('+') || peek('-')) { var o = t[p++].v, b = mul(); a = o === '+' ? a + b : a - b; } return a; }
    function mul() { var a = un(); while (peek('*') || peek('/')) { var o = t[p++].v, b = un(); a = o === '*' ? a * b : a / b; } return a; }
    function un() { if (peek('-')) { p++; return -un(); } if (peek('+')) { p++; return un(); } return pow(); }
    function pow() { var a = prim(); if (peek('^')) { p++; return Math.pow(a, un()); } return a; }
    function prim() {
      var k = t[p]; if (!k) throw new Error('Formula ends too early');
      if (k.k === 'n') { p++; return k.v; }
      if (k.k === 'ref') { p++; return get(k.v); }
      if (k.k === 'id') {
        p++; if (k.v === 'pi') return Math.PI; var f = FN[k.v]; if (!f) throw new Error('Unknown function ' + k.v);
        take('('); var args = []; if (!peek(')')) { args.push(cmp()); while (peek(',')) { p++; args.push(cmp()); } } take(')');
        return f.apply(null, args);
      }
      if (peek('(')) { p++; var v = cmp(); take(')'); return v; }
      throw new Error('Unexpected ' + k.v);
    }
    var v = cmp(); if (p < t.length) throw new Error('Unexpected ' + t[p].v);
    return v;
  }
  function formulaRefs(src) { try { return tokenize(src).filter(function (x) { return x.k === 'ref'; }).map(function (x) { return x.v; }); } catch (e) { return []; } }
  function computeCalcs(form, answers) {
    form.items.forEach(function (it) {
      if (it.type !== 'calc') return;
      var v = NaN;
      try { v = evaluate(it.formula, function (id) { var it2 = byId(form, id) || byLabelId(form, id); return it2 ? valueOf(form, it2.id, answers) : NaN; }); } catch (e) { v = NaN; }
      if (isFinite(v)) { var d = it.dp == null ? 2 : Number(it.dp); answers[it.id] = Math.round(v * Math.pow(10, d)) / Math.pow(10, d); }
      else delete answers[it.id];
    });
    return answers;
  }
  function byLabelId(form, name) { for (var i = 0; i < form.items.length; i++) if (form.items[i].name && form.items[i].name === name) return form.items[i]; return null; }
  function band(it, v) {
    if (!isFinite(v)) return '';
    var b = (it.bands || []).filter(function (x) { var lo = num(x.min), hi = num(x.max); return (isNaN(lo) || v >= lo) && (isNaN(hi) || v < hi); })[0];
    return b ? b.label : '';
  }

  /* ---------- skip logic ---------- */
  function ruleTrue(form, r, answers) {
    var it = byId(form, r.q); if (!it) return true;
    var a = answers[r.q], v = r.v;
    switch (r.op) {
      case 'answered': return !isEmpty(a);
      case 'empty': return isEmpty(a);
      case 'eq': return Array.isArray(a) ? a.indexOf(v) >= 0 : String(a) === String(v);
      case 'ne': return Array.isArray(a) ? a.indexOf(v) < 0 : String(a == null ? '' : a) !== String(v);
      case 'any': var list = Array.isArray(v) ? v : [v]; return Array.isArray(a) ? a.some(function (x) { return list.indexOf(x) >= 0; }) : list.indexOf(a) >= 0;
      case 'contains': return norm(Array.isArray(a) ? a.join(' ') : a).indexOf(norm(v)) >= 0;
      case 'gt': return valueOf(form, r.q, answers) > num(v);
      case 'ge': return valueOf(form, r.q, answers) >= num(v);
      case 'lt': return valueOf(form, r.q, answers) < num(v);
      case 'le': return valueOf(form, r.q, answers) <= num(v);
    }
    return true;
  }
  function condTrue(form, c, answers) {
    if (!c || !c.rules || !c.rules.length) return true;
    var res = c.rules.map(function (r) { return ruleTrue(form, r, answers); });
    return c.any ? res.some(Boolean) : res.every(Boolean);
  }
  // visible ids, respecting section logic (a hidden section hides its items)
  function visibleIds(form, answers) {
    var out = {}, secOn = true;
    form.items.forEach(function (it) {
      if (it.type === 'section') { secOn = condTrue(form, it.showIf, answers); out[it.id] = secOn; return; }
      out[it.id] = secOn && condTrue(form, it.showIf, answers);
    });
    return out;
  }
  // remove answers to hidden questions (so hidden answers are never stored or scored)
  function prune(form, answers) {
    var a = clone(answers || {}), changed = true, n = 0;
    while (changed && n++ < 6) {
      changed = false; computeCalcs(form, a); var vis = visibleIds(form, a);
      Object.keys(a).forEach(function (k) { var base = k.replace(/_other$/, ''); if (byId(form, base) && !vis[base]) { delete a[k]; changed = true; } });
    }
    computeCalcs(form, a);
    return a;
  }

  /* ---------- validation ---------- */
  function validate(it, a) {
    var T = TYPES[it.type]; if (!T || !T.q) return '';
    if (isEmpty(a)) return it.req ? 'This question needs an answer.' : '';
    if (it.type === 'number' || it.type === 'numeric') {
      var n = num(a); if (isNaN(n)) return 'Enter a number.';
      if (it.int && n !== Math.round(n)) return 'Enter a whole number.';
      if (it.min !== '' && it.min != null && n < num(it.min)) return 'The smallest allowed value is ' + it.min + '.';
      if (it.max !== '' && it.max != null && n > num(it.max)) return 'The largest allowed value is ' + it.max + '.';
    }
    if (it.type === 'short') {
      var s = String(a).trim();
      if (it.valid === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s)) return 'Enter a valid e-mail address.';
      if (it.valid === 'phone' && !/^\+?[0-9][0-9 -]{6,14}$/.test(s)) return 'Enter a valid phone number.';
      if (it.valid === 'pin' && !/^[1-9][0-9]{5}$/.test(s)) return 'Enter a 6-digit PIN code.';
      if (it.maxLen && s.length > num(it.maxLen)) return 'Keep it within ' + it.maxLen + ' characters.';
    }
    if (it.type === 'long' && it.maxLen && String(a).trim().split(/\s+/).length > num(it.maxLen)) return 'Keep it within ' + it.maxLen + ' words.';
    if ((it.type === 'multi' || it.type === 'mcqm') && Array.isArray(a)) {
      if (it.minSel && a.length < num(it.minSel)) return 'Choose at least ' + it.minSel + '.';
      if (it.maxSel && a.length > num(it.maxSel)) return 'Choose at most ' + it.maxSel + '.';
    }
    if ((it.type === 'single' || it.type === 'multi') && (a === 'other' || (Array.isArray(a) && a.indexOf('other') >= 0))) return '';
    if (it.type === 'grid' && it.req && Object.keys(a).length < (it.rows || []).length) return 'Answer every row.';
    if (it.type === 'match' && it.req && Object.keys(a).filter(function (k) { return a[k]; }).length < (it.left || []).length) return 'Match every item.';
    return '';
  }

  /* ---------- scoring ---------- */
  function marksOf(form, it) { var m = num(it.marks); return isNaN(m) ? 1 : m; }
  function negOf(form, it) { var n = num(it.neg); if (isNaN(n)) n = num(form.settings && form.settings.neg) || 0; return n; }
  // returns {s: score, m: max, c: 1 correct | 0 wrong | 0.5 partial | null not attempted | 'manual'}
  function scoreItem(form, it, a, manual) {
    var M = marksOf(form, it), N = negOf(form, it), res = { s: 0, m: M, c: null };
    if (!isScoredItem(form, it)) return { s: 0, m: 0, c: null };
    if (manual != null && manual !== '' && isFinite(num(manual))) { res.s = Math.max(-M, Math.min(M, num(manual))); res.c = res.s >= M ? 1 : res.s > 0 ? 0.5 : 0; res.manual = true; return res; }
    if (!TYPES[it.type].auto) { res.c = isEmpty(a) ? null : 'manual'; return res; }
    if (isEmpty(a)) return res;
    function right() { res.s = M; res.c = 1; return res; }
    function wrong(neg) { res.s = neg ? -N * M : 0; res.c = 0; return res; }
    switch (it.type) {
      case 'mcq': var ok = (it.opts || []).filter(function (o) { return o.ok; }).map(function (o) { return o.id; }); return ok.indexOf(a) >= 0 ? right() : wrong(true);
      case 'truefalse': case 'ar': return a === it.key ? right() : wrong(true);
      case 'mcqm':
        var keys = (it.opts || []).filter(function (o) { return o.ok; }).map(function (o) { return o.id; }), sel = Array.isArray(a) ? a : [a];
        var hit = sel.filter(function (x) { return keys.indexOf(x) >= 0; }).length, miss = sel.length - hit;
        if (it.scoring === 'partial') {
          var s = keys.length ? (hit - miss) / keys.length * M : 0; res.s = Math.max(0, Math.round(s * 100) / 100);
          res.c = res.s >= M ? 1 : res.s > 0 ? 0.5 : 0; return res;
        }
        return hit === keys.length && miss === 0 ? right() : wrong(true);
      case 'match':
        var L = it.left || [], k = it.key || {}, good = L.filter(function (l) { return a[l.id] && a[l.id] === k[l.id]; }).length;
        if (it.scoring === 'all') return good === L.length ? right() : wrong(false);
        res.s = L.length ? Math.round(good / L.length * M * 100) / 100 : 0; res.c = good === L.length ? 1 : good ? 0.5 : 0; return res;
      case 'order':
        var want = (it.opts || []).map(function (o) { return o.id; }), got = Array.isArray(a) ? a : [];
        var pos = want.filter(function (id, i) { return got[i] === id; }).length;
        if (it.scoring === 'partial') { res.s = want.length ? Math.round(pos / want.length * M * 100) / 100 : 0; res.c = pos === want.length ? 1 : pos ? 0.5 : 0; return res; }
        return pos === want.length ? right() : wrong(false);
      case 'fill':
        var B = blanks(it), arr = Array.isArray(a) ? a : [a], g = 0;
        B.forEach(function (acc, i) {
          var v = arr[i]; if (v == null || String(v).trim() === '') return;
          if (acc.some(function (x) { var nx = num(x), nv = num(v); return (!isNaN(nx) && !isNaN(nv)) ? Math.abs(nx - nv) <= (num(it.tol) || 0) : norm(x) === norm(v); })) g++;
        });
        if (it.scoring === 'all') return g === B.length ? right() : wrong(false);
        res.s = B.length ? Math.round(g / B.length * M * 100) / 100 : 0; res.c = g === B.length ? 1 : g ? 0.5 : 0; return res;
      case 'numeric':
        var v = num(a), key = num(it.key), tol = Math.abs(num(it.tol) || 0);
        if (isNaN(v)) return wrong(false);
        return Math.abs(v - key) <= tol + 1e-9 ? right() : wrong(true);
      case 'hotspot':
        var ar = num(it.aspect) || 1;   // height / width of the image
        var inside = (it.regions || []).some(function (r) { var dx = a.x - r.x, dy = (a.y - r.y) * ar; return Math.sqrt(dx * dx + dy * dy) <= r.r; });
        return inside ? right() : wrong(false);
    }
    return res;
  }
  // a random N of the scored questions for each student (question bank); same seed gives the same set everywhere
  function seedOf(form, roll, rid) { return form.id + '|' + (form.settings.collectRoll && roll ? String(roll).trim().toUpperCase() : String(rid || '')); }
  function picked(form, seed) {
    var n = Math.round(num(form.settings && form.settings.pick)); if (!(n > 0)) return null;
    var pool = form.items.filter(function (it) { return isScoredItem(form, it); }); if (n >= pool.length) return null;
    var out = {}; shuffled(pool, seed + '|pick').slice(0, n).forEach(function (it) { out[it.id] = true; });
    form.items.forEach(function (it) { if (!isScoredItem(form, it)) out[it.id] = true; });
    return out;
  }
  function scoreResponse(form, answers, manual, seed) {
    manual = manual || {}; var vis = visibleIds(form, answers), out = { score: 0, max: 0, items: {}, pending: 0 };
    var pk = seed != null ? picked(form, seed) : null;
    form.items.forEach(function (it) {
      if (!isScoredItem(form, it) || !vis[it.id] || (pk && !pk[it.id])) return;
      var r = scoreItem(form, it, answers[it.id], manual[it.id]); out.items[it.id] = r;
      out.score += r.s; out.max += r.m; if (r.c === 'manual') out.pending++;
    });
    out.score = Math.round(out.score * 100) / 100;
    out.pct = out.max ? Math.round(out.score / out.max * 1000) / 10 : 0;
    var pass = num(form.settings && form.settings.pass);
    out.pass = isNaN(pass) || !out.max ? null : out.pct >= pass;
    return out;
  }

  /* ---------- the form respondents receive: no answer keys unless instant feedback is on ---------- */
  function publicForm(form) {
    var f = clone(form), keep = form.kind === 'quiz' && form.settings.feedback === 'each';
    delete f.settings.code;
    f.items.forEach(function (it) {
      if (it.type === 'order') it.opts = shuffled(it.opts || [], form.id + it.id + 'o');
      if (keep) return;
      (it.opts || []).forEach(function (o) { delete o.ok; });
      if (it.type !== 'calc') delete it.key;
      delete it.regions; delete it.expl; delete it.tol;
      if (it.type === 'fill') it.text = String(it.text || '').replace(/\[\[[^\]]*\]\]/g, '[[ ]]');
    });
    f.public = true;
    return f;
  }
  // order in which a respondent sees questions (sections stay in place; questions shuffle within a section)
  function orderFor(form, seed) {
    var pg = pages(form), out = [], pk = picked(form, seed);
    pg.forEach(function (p) {
      if (p.sec) out.push(p.sec);
      var its = p.items;
      if (form.settings.shuffleQ) {
        var fixed = its.filter(function (x) { return x.type === 'info' || x.type === 'calc' || (x.showIf && x.showIf.rules && x.showIf.rules.length); });
        if (!fixed.length) its = shuffled(its, seed + (p.sec ? p.sec.id : 'p0'));
      }
      out = out.concat(pk ? its.filter(function (x) { return pk[x.id]; }) : its);
    });
    return out;
  }
  function optionOrder(form, it, seed) {
    var o = optsOf(it);
    if (it.type === 'order' || it.type === 'truefalse' || it.type === 'ar' || it.fix || !form.settings.shuffleOpt) return o;
    if (['mcq', 'mcqm', 'single', 'multi'].indexOf(it.type) < 0) return o;
    return shuffled(o, seed + it.id);
  }

  /* ---------- formatting answers ---------- */
  function fmt(form, it, a) {
    if (a == null || a === '') return '';
    switch (it.type) {
      case 'single': case 'dropdown': case 'mcq': case 'truefalse': case 'ar': return optText(it, a);
      case 'multi': case 'mcqm': return (Array.isArray(a) ? a : [a]).map(function (x) { return optText(it, x); }).join('; ');
      case 'rank': case 'order': return (Array.isArray(a) ? a : []).map(function (x, i) { return (i + 1) + '. ' + optText(it, x); }).join('; ');
      case 'grid': return (it.rows || []).map(function (r) { var c = (it.cols || []).filter(function (x) { return x.id === a[r.id]; })[0]; return c ? r.t + ': ' + c.t : ''; }).filter(Boolean).join('; ');
      case 'checkgrid': return (it.rows || []).map(function (r) { var cs = (a[r.id] || []).map(function (id) { var c = (it.cols || []).filter(function (x) { return x.id === id; })[0]; return c ? c.t : ''; }); return cs.length ? r.t + ': ' + cs.join('/') : ''; }).filter(Boolean).join('; ');
      case 'match': return (it.left || []).map(function (l) { var r = (it.right || []).filter(function (x) { return x.id === a[l.id]; })[0]; return l.t + ' → ' + (r ? r.t : '—'); }).join('; ');
      case 'fill': return (Array.isArray(a) ? a : [a]).join(' | ');
      case 'gps': return a && a.lat != null ? Number(a.lat).toFixed(6) + ', ' + Number(a.lng).toFixed(6) + (a.acc ? ' (±' + Math.round(a.acc) + ' m)' : '') : '';
      case 'file': case 'signature': return typeof a === 'string' ? a : (a.url || a.name || '[attached]');
      case 'hotspot': return a && a.x != null ? 'x ' + Math.round(a.x * 100) + '%, y ' + Math.round(a.y * 100) + '%' : '';
      case 'calc': var b = band(it, num(a)); return String(a) + (it.unit ? ' ' + it.unit : '') + (b ? ' (' + b + ')' : '');
    }
    return typeof a === 'object' ? JSON.stringify(a) : String(a);
  }

  /* ---------- descriptive statistics ---------- */
  function stats(xs) {
    xs = xs.filter(function (x) { return isFinite(x); }).sort(function (a, b) { return a - b; });
    var n = xs.length; if (!n) return { n: 0 };
    var mean = xs.reduce(function (s, x) { return s + x; }, 0) / n;
    var sd = n > 1 ? Math.sqrt(xs.reduce(function (s, x) { return s + (x - mean) * (x - mean); }, 0) / (n - 1)) : 0;
    function q(p) { var h = (n - 1) * p, lo = Math.floor(h); return xs[lo] + (h - lo) * ((xs[Math.min(n - 1, lo + 1)]) - xs[lo]); }
    return { n: n, mean: mean, sd: sd, min: xs[0], max: xs[n - 1], median: q(0.5), q1: q(0.25), q3: q(0.75) };
  }
  function summarize(form, responses) {
    var out = {};
    form.items.forEach(function (it) {
      if (!TYPES[it.type] || (!TYPES[it.type].q && it.type !== 'calc')) return;
      var vals = responses.map(function (r) { return r.answers ? r.answers[it.id] : undefined; }), ans = vals.filter(function (v) { return !isEmpty(v); });
      var s = { n: ans.length, of: responses.length };
      if (['single', 'dropdown', 'multi', 'mcq', 'mcqm', 'truefalse', 'ar'].indexOf(it.type) >= 0) {
        var c = {}; optsOf(it).forEach(function (o) { c[o.id] = 0; }); if (it.other) c.other = 0;
        ans.forEach(function (v) { (Array.isArray(v) ? v : [v]).forEach(function (x) { c[x] = (c[x] || 0) + 1; }); });
        s.counts = c;
        if (it.other) s.others = responses.map(function (r) { return r.answers && r.answers[it.id + '_other']; }).filter(Boolean);
      } else if (['number', 'numeric', 'scale', 'rating', 'slider', 'nps', 'calc'].indexOf(it.type) >= 0) {
        s.stats = stats(ans.map(num));
        if (it.type !== 'number' && it.type !== 'numeric' && it.type !== 'calc') { var d = {}; ans.forEach(function (v) { d[v] = (d[v] || 0) + 1; }); s.dist = d; }
        if (it.type === 'nps' && ans.length) { var pr = ans.filter(function (v) { return v >= 9; }).length, de = ans.filter(function (v) { return v <= 6; }).length; s.nps = Math.round((pr - de) / ans.length * 100); s.pro = pr; s.det = de; }
        if (it.type === 'calc' && (it.bands || []).length) { var b = {}; ans.forEach(function (v) { var k = band(it, num(v)) || 'Outside the bands'; b[k] = (b[k] || 0) + 1; }); s.bands = b; }
      } else if (it.type === 'grid' || it.type === 'checkgrid') {
        var g = {}; (it.rows || []).forEach(function (r) { g[r.id] = {}; (it.cols || []).forEach(function (c) { g[r.id][c.id] = 0; }); });
        ans.forEach(function (v) { Object.keys(v).forEach(function (r) { if (!g[r]) return; (Array.isArray(v[r]) ? v[r] : [v[r]]).forEach(function (c) { if (g[r][c] != null) g[r][c]++; }); }); });
        s.grid = g;
        if (it.type === 'grid') { s.rowMeans = {}; (it.rows || []).forEach(function (r) { s.rowMeans[r.id] = stats(ans.map(function (v) { var c = (it.cols || []).filter(function (x) { return x.id === v[r.id]; })[0]; return c ? num(c.v) : NaN; })); }); }
      } else if (it.type === 'rank') {
        var m = {}; optsOf(it).forEach(function (o) { m[o.id] = []; });
        ans.forEach(function (v) { v.forEach(function (id, i) { if (m[id]) m[id].push(i + 1); }); });
        s.rankMean = {}; Object.keys(m).forEach(function (k) { s.rankMean[k] = stats(m[k]).mean; });
      } else if (it.type === 'match') {
        var mm = {}; (it.left || []).forEach(function (l) { mm[l.id] = {}; });
        ans.forEach(function (v) { Object.keys(v).forEach(function (l) { if (mm[l]) mm[l][v[l]] = (mm[l][v[l]] || 0) + 1; }); });
        s.match = mm;
      } else if (it.type === 'gps') { s.points = ans;
      } else if (it.type === 'hotspot') { s.points = ans;
      } else { s.texts = ans.map(function (v) { return fmt(form, it, v); }); }
      out[it.id] = s;
    });
    return out;
  }

  /* ---------- item analysis (classical test theory) ----------
     Difficulty index p = mean item score / max; discrimination D = p(upper 27%) − p(lower 27%) (Kelley 1939);
     corrected point-biserial r; distractor efficiency (functional distractor: chosen by ≥5% – Haladyna & Downing 1993; Tarrant et al. 2009);
     reliability: KR-20 for dichotomous items, Cronbach's alpha otherwise; SEM = SD·√(1 − reliability). */
  function pearson(x, y) {
    var n = x.length; if (n < 3) return NaN;
    var mx = x.reduce(function (s, v) { return s + v; }, 0) / n, my = y.reduce(function (s, v) { return s + v; }, 0) / n, sxy = 0, sx = 0, sy = 0;
    for (var i = 0; i < n; i++) { sxy += (x[i] - mx) * (y[i] - my); sx += (x[i] - mx) * (x[i] - mx); sy += (y[i] - my) * (y[i] - my); }
    return sx && sy ? sxy / Math.sqrt(sx * sy) : NaN;
  }
  function itemAnalysis(form, responses) {
    var items = form.items.filter(function (it) { return isScoredItem(form, it); });
    var rows = responses.map(function (r) { var sc = scoreResponse(form, r.answers || {}, r.manual, seedOf(form, r.roll, r.rid)); return { r: r, sc: sc }; });
    var n = rows.length, totals = rows.map(function (x) { return x.sc.score; });
    var order = rows.map(function (x, i) { return i; }).sort(function (a, b) { return totals[b] - totals[a]; });
    var g = Math.max(1, Math.round(n * 0.27)), up = order.slice(0, g), lo = order.slice(n - g);
    var res = { n: n, items: [], test: {} };
    var dich = true, itemVars = [], kr = 0;
    items.forEach(function (it) {
      var M = marksOf(form, it);
      var given = rows.filter(function (x) { return x.sc.items[it.id]; }).length || n;
      var sc = rows.map(function (x) { var r = x.sc.items[it.id]; return r ? Math.max(0, r.s) : 0; });
      var att = rows.filter(function (x) { var r = x.sc.items[it.id]; return r && r.c !== null; }).length;
      var p = given && M ? sc.reduce(function (s, v) { return s + v; }, 0) / (given * M) : NaN;
      var pu = M ? up.reduce(function (s, i) { return s + sc[i]; }, 0) / (g * M) : NaN, pl = M ? lo.reduce(function (s, i) { return s + sc[i]; }, 0) / (g * M) : NaN;
      var rest = totals.map(function (t, i) { return t - sc[i]; });
      var o = { id: it.id, type: it.type, n: given, att: att, p: p, d: n >= 4 ? pu - pl : NaN, rpb: pearson(sc, rest), max: M };
      if (sc.some(function (v) { return v > 0 && v < M; })) dich = false;
      var st = stats(sc); itemVars.push(st.n > 1 ? st.sd * st.sd : 0); kr += (p * (1 - p)) * M * M;
      if (['mcq', 'truefalse', 'ar', 'mcqm'].indexOf(it.type) >= 0) {
        var keys = it.type === 'truefalse' || it.type === 'ar' ? [it.key] : (it.opts || []).filter(function (x) { return x.ok; }).map(function (x) { return x.id; });
        var dist = optsOf(it).map(function (op) {
          var cnt = rows.filter(function (x) { var a = x.r.answers && x.r.answers[it.id]; return Array.isArray(a) ? a.indexOf(op.id) >= 0 : a === op.id; }).length;
          var cu = up.filter(function (i) { var a = rows[i].r.answers && rows[i].r.answers[it.id]; return Array.isArray(a) ? a.indexOf(op.id) >= 0 : a === op.id; }).length;
          var cl = lo.filter(function (i) { var a = rows[i].r.answers && rows[i].r.answers[it.id]; return Array.isArray(a) ? a.indexOf(op.id) >= 0 : a === op.id; }).length;
          return { id: op.id, t: op.t, key: keys.indexOf(op.id) >= 0, n: cnt, pct: n ? cnt / n * 100 : 0, up: cu, lo: cl };
        });
        var distract = dist.filter(function (x) { return !x.key; });
        if (it.type !== 'truefalse' && distract.length) {
          var nfd = distract.filter(function (x) { return x.pct < 5; }).length;
          o.nfd = nfd; o.de = Math.round((distract.length - nfd) / distract.length * 100);
        }
        o.dist = dist; o.omit = n - att;
      }
      o.pLabel = !isFinite(p) ? '' : p < 0.3 ? 'Difficult' : p > 0.7 ? 'Easy' : 'Acceptable';
      o.dLabel = !isFinite(o.d) ? '' : o.d >= 0.4 ? 'Very good' : o.d >= 0.3 ? 'Good' : o.d >= 0.2 ? 'Marginal – revise' : o.d >= 0 ? 'Poor – revise or drop' : 'Negative – check the key';
      o.flag = (isFinite(o.d) && o.d < 0.2) || (isFinite(p) && (p < 0.2 || p > 0.9)) || o.d < 0;
      res.items.push(o);
    });
    var ts = stats(totals), k = items.length, varT = ts.n > 1 ? ts.sd * ts.sd : 0;
    res.test = ts; res.test.k = k; res.test.maxScore = items.reduce(function (s, it) { return s + marksOf(form, it); }, 0);
    if (k > 1 && varT > 0 && n > 2) {
      var rel = dich ? (k / (k - 1)) * (1 - kr / (varT * (n - 1) / n)) :(k / (k - 1)) * (1 - itemVars.reduce(function (s, v) { return s + v; }, 0) / varT);
      res.test.rel = rel; res.test.relName = dich ? 'KR-20' : "Cronbach's alpha"; res.test.sem = ts.sd * Math.sqrt(Math.max(0, 1 - rel));
    }
    var pass = num(form.settings.pass); if (!isNaN(pass) && n) res.test.passN = rows.filter(function (x) { return x.sc.pct >= pass; }).length;
    return res;
  }

  /* ---------- CSV ---------- */
  function csvCell(v) { var s = String(v == null ? '' : v); if (/^[=+\-@]/.test(s)) s = "'" + s; return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }
  function toCSV(form, responses, opt) {
    opt = opt || {}; var qs = form.items.filter(function (it) { return TYPES[it.type] && (TYPES[it.type].q || it.type === 'calc'); });
    var head = ['Submitted', 'Response ID'], sc = scored(form);
    if (form.settings.collectRoll) head.push('Roll no'); if (form.settings.collectName) head.push('Name');
    if (sc) head.push('Score', 'Max', 'Percent');
    var qi = 0; qs.forEach(function (it) { qi++; head.push(label(it, qi)); if (it.other) head.push('Q' + qi + ' other'); if (it.type === 'calc' && (it.bands || []).length) head.push('Q' + qi + ' category'); if (sc && opt.itemScores && isScoredItem(form, it)) head.push('Q' + qi + ' marks'); });
    var lines = [head.map(csvCell).join(',')];
    responses.forEach(function (r) {
      var a = r.answers || {}, s = sc ? scoreResponse(form, a, r.manual, seedOf(form, r.roll, r.rid)) : null;
      var row = [r.at ? new Date(r.at).toISOString().replace('T', ' ').slice(0, 19) : '', r.rid || ''];
      if (form.settings.collectRoll) row.push(r.roll || ''); if (form.settings.collectName) row.push(r.name || '');
      if (sc) row.push(s.score, s.max, s.pct);
      qs.forEach(function (it) {
        row.push(opt.codes && ['single', 'dropdown'].indexOf(it.type) >= 0 && a[it.id] ? (isFinite(valueOf(form, it.id, a)) ? valueOf(form, it.id, a) : a[it.id]) : fmt(form, it, a[it.id]));
        if (it.other) row.push(a[it.id + '_other'] || '');
        if (it.type === 'calc' && (it.bands || []).length) row.push(band(it, num(a[it.id])));
        if (sc && opt.itemScores && isScoredItem(form, it)) row.push(s.items[it.id] ? s.items[it.id].s : '');
      });
      lines.push(row.map(csvCell).join(','));
    });
    return '﻿' + lines.join('\r\n');
  }
  function codebook(form) {
    var lines = ['Variable,Question,Type,Values'], i = 0;
    form.items.forEach(function (it) {
      if (!TYPES[it.type] || (!TYPES[it.type].q && it.type !== 'calc')) return; i++;
      var vals = optsOf(it).map(function (o, j) { return ((o.v != null && o.v !== '') ? o.v : j + 1) + ' = ' + o.t; }).join('; ');
      if (it.type === 'grid') vals = (it.cols || []).map(function (c) { return c.v + ' = ' + c.t; }).join('; ');
      if (it.type === 'calc') vals = 'Formula: ' + it.formula + ((it.bands || []).length ? '; bands: ' + it.bands.map(function (b) { return b.label + ' [' + (b.min === '' ? '' : b.min) + ', ' + (b.max === '' ? '' : b.max) + ')'; }).join('; ') : '');
      lines.push(['Q' + i, label(it), TYPES[it.type].l, vals].map(csvCell).join(','));
    });
    return '﻿' + lines.join('\r\n');
  }

  /* ---------- import: Aiken text, or a table pasted from Excel / CSV ---------- */
  function parseCSV(text) {
    var rows = [], row = [], cell = '', q = false, i = 0, t = String(text || '');
    var delim = t.split('\n')[0].indexOf('\t') >= 0 ? '\t' : ',';
    for (; i < t.length; i++) {
      var c = t[i];
      if (q) { if (c === '"') { if (t[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; continue; }
      if (c === '"' && cell === '') { q = true; continue; }
      if (c === delim) { row.push(cell); cell = ''; continue; }
      if (c === '\n' || c === '\r') { if (c === '\r' && t[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; continue; }
      cell += c;
    }
    if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
    return rows.filter(function (r) { return r.some(function (x) { return String(x).trim() !== ''; }); });
  }
  var TYPE_ALIASES = { mcq: 'mcq', sba: 'mcq', 'single best answer': 'mcq', mcqm: 'mcqm', mrq: 'mcqm', 'multiple correct': 'mcqm', 'multiple response': 'mcqm',
    tf: 'truefalse', 'true/false': 'truefalse', truefalse: 'truefalse', 'true false': 'truefalse', short: 'short', text: 'short', long: 'long', paragraph: 'long', essay: 'long',
    single: 'single', radio: 'single', choice: 'single', checkbox: 'multi', checkboxes: 'multi', multi: 'multi', dropdown: 'dropdown', number: 'number', numeric: 'numeric',
    fill: 'fill', blank: 'fill', 'fill in the blank': 'fill', scale: 'scale', likert: 'scale', rating: 'rating', date: 'date', section: 'section', ar: 'ar', 'assertion reason': 'ar' };
  function letterIdx(s) { s = String(s).trim().toUpperCase(); return /^[A-J]$/.test(s) ? s.charCodeAt(0) - 65 : /^[1-9]$/.test(s) ? Number(s) - 1 : -1; }
  function fromTable(text) {
    var rows = parseCSV(text); if (!rows.length) return { items: [], errors: ['Nothing to import.'] };
    var h = rows[0].map(function (x) { return norm(x); }), has = h.some(function (x) { return /question|stem|type/.test(x); });
    function col(re) { for (var i = 0; i < h.length; i++) if (re.test(h[i])) return i; return -1; }
    var C = has ? { type: col(/^type/), q: col(/question|stem/), opts: col(/^options?$/), ans: col(/^(answer|key|correct)/), marks: col(/^marks?|^points?|^score/), neg: col(/^neg/),
      expl: col(/^(explanation|feedback|rationale)/), req: col(/^required/), sec: col(/^section/) } : { type: -1, q: 0, opts: -1, ans: -1, marks: -1, neg: -1, expl: -1, req: -1, sec: -1 };
    var optCols = []; h.forEach(function (x, i) { if (has && /^(option|choice|opt)\s*[a-j1-9]$/.test(x)) optCols.push(i); });
    if (!has) { optCols = [1, 2, 3, 4, 5, 6].filter(function (i) { return i < rows[0].length - 1; }); C.ans = rows[0].length - 1; }
    var items = [], errors = [], lastSec = '';
    rows.slice(has ? 1 : 0).forEach(function (r, ri) {
      var g = function (i) { return i >= 0 && r[i] != null ? String(r[i]).trim() : ''; };
      var text = g(C.q); if (!text) return;
      if (C.sec >= 0 && g(C.sec) && g(C.sec) !== lastSec) { lastSec = g(C.sec); var s = newItem('section'); s.text = lastSec; items.push(s); }
      var opts = C.opts >= 0 && g(C.opts) ? g(C.opts).split('|').map(function (x) { return x.trim(); }).filter(Boolean) : optCols.map(g).filter(Boolean);
      var ans = g(C.ans), tname = norm(g(C.type)), type = TYPE_ALIASES[tname] || (tname ? '' : (opts.length ? (/[,;]/.test(ans) && ans.split(/[,;]/).length > 1 ? 'mcqm' : 'mcq') : (ans ? 'short' : 'long')));
      if (!type) { errors.push('Row ' + (ri + 2) + ': unknown type "' + g(C.type) + '" – imported as short answer.'); type = 'short'; }
      var it = newItem(type); it.text = text;
      if (TYPES[type].o) {
        if (opts.length) it.opts = opts.map(function (t) { return { id: uid(4), t: t }; });
        if (type === 'mcq' || type === 'mcqm') {
          var keys = ans.split(/[,;]/).map(function (x) { return x.trim(); }).filter(Boolean);
          keys.forEach(function (k) { var j = letterIdx(k); var o = j >= 0 ? it.opts[j] : it.opts.filter(function (x) { return norm(x.t) === norm(k); })[0]; if (o) o.ok = true; });
          if (!it.opts.some(function (o) { return o.ok; })) errors.push('Row ' + (ri + 2) + ': answer "' + ans + '" not found among the options.');
        }
      }
      if (type === 'truefalse') it.key = /^(t|true|yes|1)$/i.test(ans) ? 't' : 'f';
      if (type === 'ar') { var parts = text.split(/\s*reason\s*[:\-]\s*/i); it.assert = parts[0].replace(/^assertion\s*[:\-]\s*/i, ''); it.reason = parts[1] || ''; it.text = ''; var kk = letterIdx(ans); it.key = kk >= 0 ? 'abcde'[kk] : 'a'; }
      if (type === 'numeric') { var nn = String(ans).split(/±|\+\/-/); it.key = num(nn[0]); it.tol = num(nn[1]) || 0; }
      if (type === 'fill' && !/\[\[/.test(text) && ans) it.text = text.replace(/_{2,}/, '[[' + ans + ']]');
      if (TYPES[type].s) { var mk = num(g(C.marks)); if (!isNaN(mk)) it.marks = mk; var ng = num(g(C.neg)); if (!isNaN(ng)) it.neg = ng; }
      if (g(C.expl)) it.expl = g(C.expl);
      if (C.req >= 0) it.req = /^(y|yes|true|1)$/i.test(g(C.req)); else it.req = !!TYPES[type].s;
      items.push(it);
    });
    return { items: items, errors: errors };
  }
  function fromAiken(text) {
    var blocks = String(text || '').replace(/\r/g, '').split(/\n\s*\n/), items = [], errors = [];
    blocks.forEach(function (b, bi) {
      var lines = b.split('\n').map(function (x) { return x.trim(); }).filter(Boolean); if (!lines.length) return;
      var q = [], opts = [], ans = '';
      lines.forEach(function (l) {
        var m = /^([A-J])[.)]\s+(.*)$/.exec(l), a = /^ANSWER\s*:\s*(.+)$/i.exec(l);
        if (a) ans = a[1].trim(); else if (m && (opts.length || q.length)) opts.push(m[2]); else if (!opts.length) q.push(l); else opts[opts.length - 1] += ' ' + l;
      });
      if (!opts.length) { errors.push('Question ' + (bi + 1) + ': no options (A. B. C.) found.'); return; }
      var keys = ans.split(/[,;\s]+/).filter(Boolean), it = newItem(keys.length > 1 ? 'mcqm' : 'mcq');
      it.text = q.join(' '); it.opts = opts.map(function (t) { return { id: uid(4), t: t }; }); it.req = true;
      keys.forEach(function (k) { var j = letterIdx(k); if (it.opts[j]) it.opts[j].ok = true; });
      if (!it.opts.some(function (o) { return o.ok; })) errors.push('Question ' + (bi + 1) + ': ANSWER line missing or not a letter.');
      items.push(it);
    });
    return { items: items, errors: errors };
  }
  function importText(text) { return /^\s*ANSWER\s*:/im.test(text) ? fromAiken(text) : fromTable(text); }

  /* ---------- checks before publishing ---------- */
  function lint(form) {
    var w = [], ids = {};
    if (!String(form.title || '').trim()) w.push('Give the form a title.');
    if (!questions(form).length) w.push('Add at least one question.');
    form.items.forEach(function (it, i) {
      var n = 'Item ' + (i + 1) + ' (' + TYPES[it.type].l + ')';
      if (ids[it.id]) w.push(n + ': duplicate id.'); ids[it.id] = 1;
      if (TYPES[it.type].q && it.type !== 'ar' && !plain(it.text) && !it.img) w.push(n + ': question text is empty.');
      if (it.type === 'ar' && (!it.assert || !it.reason)) w.push(n + ': write both the Assertion and the Reason.');
      if (scored(form) && it.type === 'mcq' && (it.opts || []).filter(function (o) { return o.ok; }).length !== 1) w.push(n + ': mark exactly one correct option.');
      if (scored(form) && it.type === 'mcqm' && !(it.opts || []).some(function (o) { return o.ok; })) w.push(n + ': mark the correct options.');
      if (it.type === 'fill' && !blanks(it).length) w.push(n + ': put each answer inside [[ ]] in the text.');
      if (it.type === 'hotspot' && (!it.img || !(it.regions || []).length)) w.push(n + ': add an image and click on it to mark the correct spot.');
      if (it.type === 'match' && (it.left || []).some(function (l) { return !(it.key || {})[l.id]; })) w.push(n + ': choose the correct match for every item.');
      if (it.type === 'calc') { try { tokenize(it.formula); if (!it.formula) throw new Error('empty'); formulaRefs(it.formula).forEach(function (r) { if (!byId(form, r) && !byLabelId(form, r)) w.push(n + ': formula refers to {' + r + '}, which is not a question.'); }); } catch (e) { w.push(n + ': formula – ' + e.message); } }
      if (it.showIf && it.showIf.rules) it.showIf.rules.forEach(function (r) { var j = form.items.map(function (x) { return x.id; }).indexOf(r.q); if (j < 0) w.push(n + ': its display condition refers to a deleted question.'); else if (j >= i) w.push(n + ': its display condition must refer to an earlier question.'); });
    });
    return w;
  }

  return { VERSION: VERSION, TYPES: TYPES, GROUPS: GROUPS, AR_OPTS: AR_OPTS, TF_OPTS: TF_OPTS, uid: uid, num: num, isEmpty: isEmpty, norm: norm, hash: hash, rng: rng, shuffled: shuffled,
    clone: clone, newItem: newItem, newForm: newForm, optsOf: optsOf, optText: optText, plain: plain, label: label, blanks: blanks, questions: questions, scored: scored,
    isScoredItem: isScoredItem, seedOf: seedOf, picked: picked, pages: pages, valueOf: valueOf, byId: byId, evaluate: evaluate, formulaRefs: formulaRefs, computeCalcs: computeCalcs, band: band,
    condTrue: condTrue, visibleIds: visibleIds, prune: prune, validate: validate, marksOf: marksOf, scoreItem: scoreItem, scoreResponse: scoreResponse, publicForm: publicForm,
    orderFor: orderFor, optionOrder: optionOrder, fmt: fmt, stats: stats, summarize: summarize, itemAnalysis: itemAnalysis, toCSV: toCSV, codebook: codebook,
    parseCSV: parseCSV, fromTable: fromTable, fromAiken: fromAiken, importText: importText, lint: lint, pearson: pearson };
})();
if (typeof module !== 'undefined') module.exports = QW;

/* ===================== Quizwize connector – server part =====================
   Runs in Google Apps Script as the form creator. Stores forms in the hidden tab "_store", a readable list in "Forms",
   and each form's responses in its own tab. Uploaded photos and signatures go to the Drive folder "Quizwize uploads".
   Exams are scored here, so answer keys never leave the creator's Sheet. */
var APP = 'Quizwize', TZ = 'Asia/Kolkata', CHUNK = 40000;
var R_HEAD = ['Submitted', 'Response ID', 'Roll no', 'Name', 'Score', 'Max', 'Percent', 'Result', 'Time taken (min)', 'Status'];
var HEAD = R_HEAD.concat(['_data', '_manual']);   // columns K and L (hidden) keep the full answers and manual marks; question columns follow from M

function book_() {
  var b = null; try { b = SpreadsheetApp.getActiveSpreadsheet(); } catch (e) { b = null; }
  if (b) return b;
  var p = PropertiesService.getScriptProperties(), id = p.getProperty('SHEET_ID');
  if (id) { try { return SpreadsheetApp.openById(id); } catch (e) { } }
  b = SpreadsheetApp.create('Quizwize data'); p.setProperty('SHEET_ID', b.getId()); return b;
}
function tab_(name, head, hidden) {
  var b = book_(), s = b.getSheetByName(name);
  if (!s) { s = b.insertSheet(name); if (head) { s.appendRow(head); s.setFrozenRows(1); s.getRange(1, 1, 1, head.length).setFontWeight('bold').setBackground('#e4e8fb'); } if (hidden) s.hideSheet(); }
  return s;
}
function props_() { return PropertiesService.getScriptProperties(); }
function secret_(name) { var p = props_(), v = p.getProperty(name); if (!v) { v = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '').slice(0, 8); p.setProperty(name, v); } return v; }
function adminKey_() { return secret_('ADMIN_KEY'); }

/* Run once from the editor: makes the tabs and shows your admin key. */
function setup() {
  var key = adminKey_(); secret_('TOKEN_SECRET');
  var f = tab_('Forms', ['Form ID', 'Title', 'Type', 'Accepting responses', 'Last published', 'Responses tab', 'Questions']);
  tab_('_store', ['Form ID', 'Part', 'Data'], true);
  var st = tab_('Settings', ['Setting', 'Value']);
  if (st.getLastRow() < 2) {
    st.appendRow(['Admin key (paste into Quizwize > Settings > Connect Google Drive)', key]);
    st.appendRow(['Keep this private', 'Anyone with this key and your web-app address can edit your forms and read responses. To change it, delete the ADMIN_KEY script property and run setup again.']);
  } else { st.getRange(2, 2).setValue(key); }
  st.setColumnWidth(1, 420); st.setColumnWidth(2, 380); f.setColumnWidth(2, 300);
  var first = book_().getSheets()[0]; if (['Forms', 'Settings', '_store'].indexOf(first.getName()) < 0 && first.getLastRow() === 0) { try { book_().deleteSheet(first); } catch (e) { } }
  Logger.log('Quizwize is ready. Your admin key: ' + key + '   (also in the Settings tab). Next: Deploy > New deployment > Web app.');
  return key;
}

function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function clean_(v, max) {
  var t = String(v == null ? '' : v).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim().slice(0, max || 200);
  return /^[=+\-@\t\r]/.test(t) ? "'" + t : t;
}
function eq_(a, b) { a = String(a || ''); b = String(b || ''); if (a.length !== b.length || !a) return false; var r = 0; for (var i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i); return r === 0; }

/* ---------- form storage (chunked, cached) ---------- */
function loadForm_(id) {
  var c = CacheService.getScriptCache(), n = c.get('fn_' + id);
  if (n) { var keys = []; for (var i = 0; i < Number(n); i++) keys.push('f_' + id + '_' + i); var got = c.getAll(keys), s = '', okc = true;
    keys.forEach(function (k) { if (got[k] == null) okc = false; else s += got[k]; }); if (okc) { try { return JSON.parse(s); } catch (e) { } } }
  var rows = tab_('_store', ['Form ID', 'Part', 'Data'], true).getDataRange().getValues().slice(1).filter(function (r) { return String(r[0]) === id; });
  if (!rows.length) return null;
  rows.sort(function (a, b) { return Number(a[1]) - Number(b[1]); });
  var str = rows.map(function (r) { return String(r[2]); }).join('');
  cacheForm_(id, str);
  return JSON.parse(str);
}
function cacheForm_(id, str) {
  var c = CacheService.getScriptCache(), parts = {}, n = Math.ceil(str.length / 90000);
  for (var i = 0; i < n; i++) parts['f_' + id + '_' + i] = str.slice(i * 90000, (i + 1) * 90000);
  try { c.putAll(parts, 21600); c.put('fn_' + id, String(n), 21600); } catch (e) { }
}
function storeForm_(form) {
  var s = tab_('_store', ['Form ID', 'Part', 'Data'], true), data = s.getDataRange().getValues();
  for (var r = data.length - 1; r >= 1; r--) if (String(data[r][0]) === form.id) s.deleteRow(r + 1);
  var str = JSON.stringify(form), rows = [];
  for (var i = 0; i * CHUNK < str.length; i++) rows.push([form.id, i, str.slice(i * CHUNK, (i + 1) * CHUNK)]);
  s.getRange(s.getLastRow() + 1, 1, rows.length, 3).setValues(rows);
  CacheService.getScriptCache().remove('fn_' + form.id);
  cacheForm_(form.id, str);
}
function formRow_(id) {
  var s = tab_('Forms', null), v = s.getDataRange().getValues();
  for (var r = 1; r < v.length; r++) if (String(v[r][0]) === id) return { sheet: s, row: r + 1, vals: v[r] };
  return { sheet: s, row: 0, vals: null };
}
function respTab_(form) {
  var fr = formRow_(form.id), name = fr.vals ? String(fr.vals[5]) : '', b = book_(), s = name ? b.getSheetByName(name) : null;
  if (!s) {
    name = (String(form.title || 'Form').replace(/[\[\]\*\?\/\\:']/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40) || 'Form') + ' [' + form.id + ']';
    s = b.getSheetByName(name) || b.insertSheet(name);
    if (s.getLastRow() === 0) { s.appendRow(HEAD); s.setFrozenRows(1); try { s.hideColumns(11, 2); } catch (e) { } }
  }
  return s;
}
// question columns: kept in order of first appearance so old responses stay aligned
function columns_(form, s) {
  var prev = []; try { prev = JSON.parse(props_().getProperty('cols_' + form.id) || '[]'); } catch (e) { prev = []; }
  var ids = form.items.filter(function (it) { return QW.TYPES[it.type] && (QW.TYPES[it.type].q || it.type === 'calc'); }).map(function (it) { return it.id; });
  ids.forEach(function (id) { if (prev.indexOf(id) < 0) prev.push(id); });
  props_().setProperty('cols_' + form.id, JSON.stringify(prev));
  var head = HEAD.concat(prev.map(function (id, i) { var it = QW.byId(form, id); return it ? QW.label(it, i + 1).slice(0, 120) : '(deleted question)'; }));
  var lastCol = s.getLastColumn();
  if (lastCol > head.length) s.getRange(1, head.length + 1, 1, lastCol - head.length).clearContent();
  s.getRange(1, 1, 1, head.length).setValues([head]).setFontWeight('bold').setBackground('#e4e8fb');
  return prev;
}

/* ---------- open / closed ---------- */
function status_(form, count) {
  var st = form.settings || {}, now = Date.now();
  if (st.accept === false) return { open: false, reason: 'This form is not accepting responses.' };
  if (st.openTs && now < st.openTs) return { open: false, reason: 'This form opens on ' + Utilities.formatDate(new Date(st.openTs), TZ, 'd MMM yyyy, h:mm a') + '.', opensAt: st.openTs };
  if (st.closeTs && now > st.closeTs + 120000) return { open: false, reason: 'This form closed on ' + Utilities.formatDate(new Date(st.closeTs), TZ, 'd MMM yyyy, h:mm a') + '.' };
  if (st.maxResp && count != null && count >= st.maxResp) return { open: false, reason: 'This form has reached its response limit.' };
  return { open: true };
}
function count_(form) { var s = respTab_(form); return Math.max(0, s.getLastRow() - 1); }
function rollTaken_(form, roll) {
  if (!roll) return false; var s = respTab_(form), n = s.getLastRow() - 1; if (n < 1) return false;
  var want = String(roll).trim().toUpperCase();
  return s.getRange(2, 3, n, 1).getValues().some(function (r) { return String(r[0]).trim().toUpperCase() === want; });
}
function sign_(txt) { return Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(txt, secret_('TOKEN_SECRET'))).slice(0, 22); }

/* ---------- public actions ---------- */
function getForm_(d) {
  var form = loadForm_(String(d.f || '')); if (!form) return { error: 'notfound', message: 'This form was not found. Check the link with the person who sent it.' };
  var st = status_(form, form.settings.maxResp ? count_(form) : null);
  var needCode = !!form.settings.code;
  if (needCode && !eq_(String(d.code || '').trim().toUpperCase(), String(form.settings.code).trim().toUpperCase())) return { needCode: true, title: form.title, kind: form.kind, status: st, error: d.code ? 'code' : undefined };
  if (!st.open && form.kind === 'exam') return { title: form.title, kind: form.kind, status: st };
  return { form: QW.publicForm(form), status: st, now: Date.now() };
}
function start_(d) {
  var form = loadForm_(String(d.f || '')); if (!form) return { error: 'notfound' };
  var st = status_(form, form.settings.maxResp ? count_(form) : null); if (!st.open) return { error: 'closed', message: st.reason };
  if (form.settings.code && !eq_(String(d.code || '').trim().toUpperCase(), String(form.settings.code).trim().toUpperCase())) return { error: 'code' };
  var roll = clean_(d.roll, 40);
  if (form.settings.collectRoll && !roll) return { error: 'roll', message: 'Enter your roll number.' };
  if (form.settings.oneAttempt && rollTaken_(form, roll)) return { error: 'taken', message: 'A response has already been submitted for roll number ' + roll + '.' };
  var ts = Date.now(), tok = [form.id, roll.toUpperCase(), ts].join('|');
  return { ok: true, token: ts + '.' + sign_(tok), now: ts, time: Number(form.settings.time) || 0 };
}
function saveFiles_(form, answers) {
  var folder = null;
  form.items.forEach(function (it) {
    var a = answers[it.id];
    if ((it.type !== 'file' && it.type !== 'signature') || !a || typeof a !== 'object' || !a.data) return;
    try {
      if (!folder) {
        var it0 = DriveApp.getFoldersByName('Quizwize uploads'), root = it0.hasNext() ? it0.next() : DriveApp.createFolder('Quizwize uploads');
        var nm = String(form.title || 'Form').slice(0, 60) + ' [' + form.id + ']', it1 = root.getFoldersByName(nm); folder = it1.hasNext() ? it1.next() : root.createFolder(nm);
      }
      var m = /^data:([^;]+);base64,(.*)$/.exec(a.data); if (!m) { answers[it.id] = ''; return; }
      var blob = Utilities.newBlob(Utilities.base64Decode(m[2]), m[1], clean_(a.name || (it.type + '.png'), 100));
      var file = folder.createFile(blob);
      answers[it.id] = { url: file.getUrl(), name: file.getName() };
    } catch (e) { answers[it.id] = { name: String(a.name || ''), error: 'upload failed' }; }
  });
}
function review_(form, sc, answers) {
  var out = {};
  form.items.forEach(function (it) {
    var r = sc.items[it.id]; if (!r) return;
    var k = null;
    if (it.type === 'mcq' || it.type === 'mcqm') k = (it.opts || []).filter(function (o) { return o.ok; }).map(function (o) { return o.id; });
    else if (it.type === 'truefalse' || it.type === 'ar' || it.type === 'numeric') k = it.key;
    else if (it.type === 'match') k = it.key;
    else if (it.type === 'order') k = (it.opts || []).map(function (o) { return o.id; });
    else if (it.type === 'fill') k = QW.blanks(it).map(function (b) { return b[0]; });
    else if (it.type === 'hotspot') k = it.regions;
    out[it.id] = { s: r.s, m: r.m, c: r.c, key: k, expl: it.expl || '' };
  });
  return out;
}
function submit_(d) {
  var form = loadForm_(String(d.f || '')); if (!form) return { error: 'notfound' };
  if (d.website) return { ok: true };
  var rid = /^[A-Za-z0-9_-]{6,40}$/.test(String(d.rid || '')) ? String(d.rid) : Utilities.getUuid();
  var cache = CacheService.getScriptCache(), prior = cache.get('rid_' + rid); if (prior) return JSON.parse(prior);
  if (form.settings.code && !eq_(String(d.code || '').trim().toUpperCase(), String(form.settings.code).trim().toUpperCase())) return { error: 'code' };
  var roll = clean_(d.roll, 40), name = clean_(d.name, 80), status = 'OK', now = Date.now(), started = 0;
  if (form.settings.collectRoll && !roll) return { error: 'roll', message: 'Roll number missing.' };
  var st = status_(form, null);
  if (!st.open && !(form.settings.closeTs && now <= form.settings.closeTs + 15 * 60000 && d.token)) return { error: 'closed', message: st.reason };
  if (d.token) {
    var p = String(d.token).split('.'), ts = Number(p[0]);
    if (p.length === 2 && eq_(p[1], sign_([form.id, roll.toUpperCase(), ts].join('|')))) {
      started = ts; var lim = Number(form.settings.time) || 0;
      if (lim && now - ts > lim * 60000 + 3 * 60000) status = 'Late by ' + Math.round((now - ts - lim * 60000) / 60000) + ' min';
    } else status = 'Start token invalid';
  } else if (Number(form.settings.time) > 0) status = 'No start record';
  var answers = d.answers && typeof d.answers === 'object' ? d.answers : {};
  answers = QW.prune(form, answers);
  saveFiles_(form, answers);
  var sc = QW.scored(form) ? QW.scoreResponse(form, answers, {}, QW.seedOf(form, roll, rid)) : null;
  var data = { answers: answers, started: started, client: clean_(d.client, 60), dur: d.dur };
  var dataStr = JSON.stringify(data);
  if (dataStr.length > 49000) { Object.keys(answers).forEach(function (k) { if (typeof answers[k] === 'string' && answers[k].length > 3000) answers[k] = answers[k].slice(0, 3000) + ' …[cut]'; }); dataStr = JSON.stringify(data).slice(0, 49000); }
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(25000)) return { error: 'busy' };
  var result;
  try {
    var again = cache.get('rid_' + rid); if (again) return JSON.parse(again);
    var s = respTab_(form);
    if (d.retry) { var n0 = s.getLastRow() - 1; if (n0 > 0 && s.getRange(2, 2, n0, 1).getValues().some(function (r) { return String(r[0]) === rid; })) return { ok: true, rid: rid, duplicate: true }; }
    if (form.settings.oneAttempt && roll && rollTaken_(form, roll)) return { error: 'taken', message: 'A response for roll number ' + roll + ' was already submitted.' };
    if (form.settings.maxResp && s.getLastRow() - 1 >= form.settings.maxResp) return { error: 'closed', message: 'This form has reached its response limit.' };
    var cols = []; try { cols = JSON.parse(props_().getProperty('cols_' + form.id) || '[]'); } catch (e) { cols = []; }
    if (!cols.length) cols = columns_(form, s);
    var row = [new Date(now), rid, roll, name, sc ? sc.score : '', sc ? sc.max : '', sc ? sc.pct : '', sc ? (sc.pending ? 'Marking pending' : sc.pass == null ? '' : sc.pass ? 'Pass' : 'Fail') : '',
      started ? Math.round((now - started) / 6000) / 10 : '', status, dataStr, ''];
    cols.forEach(function (id) { var it = QW.byId(form, id); row.push(it ? clean_(QW.fmt(form, it, answers[id]) + (it.other && answers[id + '_other'] ? ' – ' + answers[id + '_other'] : ''), 5000) : ''); });
    s.getRange(s.getLastRow() + 1, 1, 1, row.length).setValues([row]);
    result = { ok: true, rid: rid };
    var show = form.settings.showScore === 'instant' && sc;
    if (show) { result.score = sc.score; result.max = sc.max; result.pct = sc.pct; result.pass = sc.pending ? null : sc.pass; result.pending = sc.pending; }
    if (show && form.settings.review) result.review = review_(form, sc, answers);
    try { cache.put('rid_' + rid, JSON.stringify(result), 21600); } catch (e) { }
  } finally { lock.releaseLock(); }
  return result;
}

/* ---------- creator (admin) actions ---------- */
function list_() {
  var v = tab_('Forms', null).getDataRange().getValues().slice(1), b = book_();
  return { ok: true, sheet: b.getUrl(), forms: v.filter(function (r) { return r[0]; }).map(function (r) {
    var s = b.getSheetByName(String(r[5])); return { id: String(r[0]), title: String(r[1]), kind: String(r[2]), accepting: String(r[3]) !== 'No', updated: r[4] instanceof Date ? r[4].getTime() : r[4], responses: s ? Math.max(0, s.getLastRow() - 1) : 0 };
  }) };
}
function save_(d) {
  var form = d.form; if (!form || !/^[a-z0-9]{6,16}$/.test(String(form.id || ''))) return { error: 'bad form' };
  form.title = clean_(form.title, 200); form.updated = Date.now();
  var lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    storeForm_(form);
    var s = respTab_(form); columns_(form, s);
    var fr = formRow_(form.id), vals = [form.id, form.title, form.kind, form.settings.accept === false ? 'No' : 'Yes', new Date(), s.getName(), QW.questions(form).length];
    if (fr.row) fr.sheet.getRange(fr.row, 1, 1, vals.length).setValues([vals]); else fr.sheet.appendRow(vals);
  } finally { lock.releaseLock(); }
  return { ok: true, id: form.id, tab: respTab_(form).getName(), sheet: book_().getUrl() };
}
function results_(d) {
  var form = loadForm_(String(d.f || '')); if (!form) return { error: 'notfound' };
  var s = respTab_(form), n = s.getLastRow() - 1, lc = s.getLastColumn(), out = [];
  if (n > 0) {
    var v = s.getRange(2, 1, n, lc).getValues(), di = 10, mi = 11;
    v.forEach(function (r) {
      var data = {}; try { data = JSON.parse(String(r[di])); } catch (e) { data = {}; }
      var man = {}; if (mi >= 0 && r[mi]) { try { man = JSON.parse(String(r[mi])); } catch (e) { } }
      out.push({ rid: String(r[1]), at: r[0] instanceof Date ? r[0].getTime() : Date.parse(r[0]) || 0, roll: String(r[2]), name: String(r[3]), status: String(r[9]),
        answers: data.answers || {}, started: data.started || 0, manual: man });
    });
  }
  return { ok: true, form: form, responses: out, sheet: book_().getUrl(), tab: s.getName() };
}
function mark_(d) {
  var form = loadForm_(String(d.f || '')); if (!form) return { error: 'notfound' };
  var lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    var s = respTab_(form);
    var n = s.getLastRow() - 1, ids = n > 0 ? s.getRange(2, 2, n, 1).getValues() : [], r = -1;
    for (var i = 0; i < ids.length; i++) if (String(ids[i][0]) === String(d.rid)) { r = i + 2; break; }
    if (r < 0) return { error: 'notfound' };
    var data = JSON.parse(String(s.getRange(r, 11).getValue()) || '{}'), man = {};
    Object.keys(d.manual || {}).forEach(function (k) { var x = Number(d.manual[k]); if (QW.byId(form, k) && isFinite(x)) man[k] = x; });
    var sc = QW.scoreResponse(form, data.answers || {}, man, QW.seedOf(form, String(s.getRange(r, 3).getValue()), String(d.rid)));
    s.getRange(r, 5, 1, 4).setValues([[sc.score, sc.max, sc.pct, sc.pending ? 'Marking pending' : sc.pass == null ? '' : sc.pass ? 'Pass' : 'Fail']]);
    s.getRange(r, 12).setValue(JSON.stringify(man));
    return { ok: true, score: sc.score, max: sc.max, pct: sc.pct };
  } finally { lock.releaseLock(); }
}
function accept_(d) {
  var form = loadForm_(String(d.f || '')); if (!form) return { error: 'notfound' };
  form.settings.accept = !!d.accept; return save_({ form: form });
}
function remove_(d) {
  var id = String(d.f || ''), lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    var s = tab_('_store', null), v = s.getDataRange().getValues();
    for (var r = v.length - 1; r >= 1; r--) if (String(v[r][0]) === id) s.deleteRow(r + 1);
    var fr = formRow_(id); if (fr.row) fr.sheet.deleteRow(fr.row);
    CacheService.getScriptCache().remove('fn_' + id);
  } finally { lock.releaseLock(); }
  return { ok: true, note: 'The form was removed. Its responses tab was kept in your Sheet.' };
}
function liveSave_(d) {
  var name = ('Live ' + String(d.title || 'quiz').replace(/[\[\]\*\?\/\\:']/g, ' ').slice(0, 40) + ' ' + Utilities.formatDate(new Date(), TZ, 'd MMM HH-mm')).trim();
  var rows = Array.isArray(d.rows) ? d.rows.slice(0, 5000) : []; if (!rows.length) return { error: 'empty' };
  var s = book_().insertSheet(name), w = rows[0].length;
  s.getRange(1, 1, rows.length, w).setValues(rows.map(function (r) { return r.slice(0, w).map(function (x) { return typeof x === 'number' ? x : clean_(x, 500); }); }));
  s.setFrozenRows(1); s.getRange(1, 1, 1, w).setFontWeight('bold').setBackground('#e4e8fb');
  return { ok: true, tab: name };
}

function doGet(e) {
  try {
    var a = (e && e.parameter && e.parameter.a) || '';
    if (a === 'form') return json_(getForm_({ f: e.parameter.f }));
    return json_({ ok: true, service: APP, ver: QW.VERSION });
  } catch (err) { return json_({ error: 'server', message: String(err && err.message || err) }); }
}
function doPost(e) {
  try {
    if (!e || !e.postData) return json_({ error: 'Run "setup" from the editor. doPost runs only when Quizwize sends data.' });
    var d = JSON.parse(e.postData.contents || '{}'), a = String(d.a || '');
    if (a === 'form') return json_(getForm_(d));
    if (a === 'start') return json_(start_(d));
    if (a === 'submit') return json_(submit_(d));
    if (!eq_(d.key, adminKey_())) return json_({ error: 'key', message: 'The admin key does not match. Copy it again from the Settings tab of your Quizwize Sheet.' });
    if (a === 'whoami') return json_({ ok: true, service: APP, ver: QW.VERSION, sheet: book_().getUrl(), name: book_().getName() });
    if (a === 'list') return json_(list_());
    if (a === 'save') return json_(save_(d));
    if (a === 'results') return json_(results_(d));
    if (a === 'mark') return json_(mark_(d));
    if (a === 'accept') return json_(accept_(d));
    if (a === 'delete') return json_(remove_(d));
    if (a === 'livesave') return json_(liveSave_(d));
    return json_({ error: 'unknown action' });
  } catch (err) { return json_({ error: 'server', message: String(err && err.message || err) }); }
}

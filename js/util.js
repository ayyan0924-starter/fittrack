// Small DOM + date helpers. Dates are stored as local 'YYYY-MM-DD' strings.

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

/** Element builder: h('div', {class:'x', onclick: fn}, 'text', childEl, [more]) */
export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'html') el.innerHTML = v;
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k in el && typeof v !== 'string') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  append(el, children);
  return el;
}
function append(el, children) {
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
}

export function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

// ---------- dates ----------
const pad = (n) => String(n).padStart(2, '0');
export function toDateStr(d) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
export function parseDate(s) {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d, 12); // noon avoids DST edge cases
}
export const todayStr = () => toDateStr(new Date());
export function addDays(s, n) {
  const d = parseDate(s);
  d.setDate(d.getDate() + n);
  return toDateStr(d);
}
export function startOfWeek(s) { // Monday
  const d = parseDate(s);
  const dow = (d.getDay() + 6) % 7; // Mon=0..Sun=6
  d.setDate(d.getDate() - dow);
  return toDateStr(d);
}
export const endOfWeek = (s) => addDays(startOfWeek(s), 6);
export const startOfMonth = (s) => s.slice(0, 8) + '01';
export function endOfMonth(s) {
  const d = parseDate(s);
  return toDateStr(new Date(d.getFullYear(), d.getMonth() + 1, 0, 12));
}
export function addMonths(s, n) {
  const d = parseDate(startOfMonth(s));
  d.setMonth(d.getMonth() + n);
  return toDateStr(d);
}
export function daysBetween(a, b) { // b - a in days
  return Math.round((parseDate(b) - parseDate(a)) / 86400000);
}
const MONTHS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const DAYS = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
export function fmtDate(s, opts = {}) {
  if (!s) return '';
  const d = parseDate(s);
  const base = `${d.getDate()} ${MONTHS[d.getMonth()]}`;
  const withYear = opts.year || d.getFullYear() !== new Date().getFullYear();
  return (opts.weekday ? DAYS[d.getDay()] + ' ' : '') + base + (withYear ? ' ' + d.getFullYear() : '');
}
export function fmtMonth(s) {
  const d = parseDate(s);
  return `${['January','February','March','April','May','June','July','August','September','October','November','December'][d.getMonth()]} ${d.getFullYear()}`;
}
export function relDay(s) {
  const t = todayStr();
  if (s === t) return 'Today';
  if (s === addDays(t, -1)) return 'Yesterday';
  return fmtDate(s, { weekday: true });
}

// ---------- numbers ----------
export function fmtNum(n, dp = 1) {
  if (n == null || Number.isNaN(n)) return '–';
  const r = Math.round(n * 10 ** dp) / 10 ** dp;
  return r.toLocaleString(undefined, { maximumFractionDigits: dp });
}
/** minutes (decimal) -> "1h 05m" / "42m" / "42m 10s" */
export function fmtDuration(min) {
  if (!min) return '0m';
  const totalSec = Math.round(min * 60);
  const hrs = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (hrs) return `${hrs}h ${pad(m)}m`;
  return s ? `${m}m ${pad(s)}s` : `${m}m`;
}
/** pace min/km -> "5:32 /km" */
export function fmtPace(min, km) {
  if (!min || !km) return '';
  const p = min / km;
  const m = Math.floor(p);
  const s = Math.round((p - m) * 60);
  return s === 60 ? `${m + 1}:00 /km` : `${m}:${pad(s)} /km`;
}
export function num(v) {
  if (v === '' || v == null) return null;
  const n = Number(String(v).replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

// ---------- UI feedback ----------
export function toast(msg, ms = 2200) {
  let t = $('#toast');
  if (!t) { t = h('div', { id: 'toast', role: 'status' }); document.body.append(t); }
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(t._timer);
  t._timer = setTimeout(() => t.classList.remove('show'), ms);
}

/** Bottom sheet modal. Returns { el, close }. */
export function openSheet(title, body, { onClose } = {}) {
  const backdrop = h('div', { class: 'sheet-backdrop' });
  const close = () => {
    backdrop.classList.remove('open');
    setTimeout(() => backdrop.remove(), 200);
    document.removeEventListener('keydown', onKey);
    onClose && onClose();
  };
  const onKey = (e) => { if (e.key === 'Escape' && [...document.querySelectorAll('.sheet-backdrop')].pop() === backdrop) close(); };
  const sheet = h('div', { class: 'sheet', role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
    h('div', { class: 'sheet-head' },
      h('h2', {}, title),
      h('button', { class: 'icon-btn', 'aria-label': 'Close', onclick: close }, '✕')),
    h('div', { class: 'sheet-body' }, body));
  backdrop.append(sheet);
  backdrop.addEventListener('click', (e) => { if (e.target === backdrop) close(); });
  document.addEventListener('keydown', onKey);
  document.body.append(backdrop);
  requestAnimationFrame(() => backdrop.classList.add('open'));
  return { el: sheet, close };
}

export function field(label, input, hint) {
  return h('label', { class: 'field' }, h('span', { class: 'field-label' }, label), input,
    hint ? h('span', { class: 'field-hint' }, hint) : null);
}

export function segmented(options, value, onChange, { name = 'seg', scroll = false } = {}) {
  const wrap = h('div', { class: 'segmented' + (scroll ? ' scroll' : ''), role: 'tablist' });
  for (const o of options) {
    const b = h('button', {
      type: 'button', role: 'tab', class: o.value === value ? 'active' : '',
      'aria-selected': String(o.value === value), dataset: { value: o.value },
      onclick: () => {
        $$('button', wrap).forEach((x) => { x.classList.toggle('active', x === b); x.setAttribute('aria-selected', String(x === b)); });
        onChange(o.value);
      },
    }, o.label);
    wrap.append(b);
  }
  return wrap;
}

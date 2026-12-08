import { h, todayStr, addDays, fmtDate, fmtNum, fmtDuration, segmented, field } from './util.js';
import { state, byNewest, exerciseById } from './state.js';
import { setsOf, UNITS } from './strength.js';
import { filterEntries, dailyTotals, bucket, bucketMode, activityName, normEx } from './calc.js';
import { lineChart, barChart } from './charts.js';
import { topbar, summary, editEntrySheet } from './log.js';
import { saveFile, activityCSV } from './settings.js';

const PRESETS = { '7d': 7, '30d': 30, '90d': 90, '1y': 365 };
const f = { preset: '30d', from: null, to: null, activity: 'any', exercise: '', measure: 'waist' };
let tableLimit = 50;

function range() {
  const today = todayStr();
  if (f.preset === 'custom' && f.from && f.to) return f.from <= f.to ? { from: f.from, to: f.to } : { from: f.to, to: f.from };
  if (f.preset === 'all') {
    const dates = [...state.entries, ...state.body].map((x) => x.date).sort();
    return { from: dates[0] && dates[0] < today ? dates[0] : addDays(today, -29), to: today };
  }
  return { from: addDays(today, -(PRESETS[f.preset] || 30) + 1), to: today };
}

export function render(main, ctx) {
  if (!state.settings.measurements.some((m) => m.key === f.measure)) f.measure = state.settings.measurements[0]?.key;
  const r = range();
  if (f.exercise && !exerciseById(f.exercise)) f.exercise = '';
  let entries = filterEntries(state.entries, { from: r.from, to: r.to, activity: f.activity === 'any' ? null : f.activity });
  if (f.exercise) entries = entries.filter((e) => e.type === 'gym' && e.exerciseId === f.exercise);

  main.replaceChildren(topbar('Stats'),
    h('section', { class: 'stack' }, filtersCard(ctx, r), ...chartCards(entries, r), historyCard(ctx, entries), bodyTableCard(r)));
}

// ---------- filters ----------
function filtersCard(ctx, r) {
  const presets = segmented(
    [{ value: '7d', label: '7D' }, { value: '30d', label: '30D' }, { value: '90d', label: '90D' }, { value: '1y', label: '1Y' }, { value: 'all', label: 'All' }, { value: 'custom', label: 'Custom' }],
    f.preset, (v) => { f.preset = v; if (v === 'custom') { f.from = f.from || r.from; f.to = f.to || r.to; } tableLimit = 50; ctx.rerender(); }, { scroll: true });
  const activity = h('select', { id: 'f-activity', 'aria-label': 'Activity' },
    [['any', 'All activities'], ['gym', 'Gym'], ['walk', 'Walk'], ['run', 'Run'], ['steps', 'Steps'], ...state.types.map((t) => ['custom:' + t.id, t.name])]
      .map(([v, l]) => h('option', { value: v, selected: f.activity === v }, l)));
  activity.addEventListener('change', () => { f.activity = activity.value; if (f.activity !== 'gym' && f.activity !== 'any') f.exercise = ''; tableLimit = 50; ctx.rerender(); });
  const logged = new Set(state.entries.filter((e) => e.type === 'gym').map((e) => e.exerciseId));
  const exs = state.exercises.filter((x) => logged.has(x.id)).sort((a, b) => a.name.localeCompare(b.name));
  const exercise = h('select', { id: 'f-exercise', 'aria-label': 'Exercise', disabled: !['any', 'gym'].includes(f.activity) },
    h('option', { value: '' }, 'All exercises'),
    exs.map((x) => h('option', { value: x.id, selected: x.id === f.exercise }, x.name)));
  exercise.addEventListener('change', () => { f.exercise = exercise.value; tableLimit = 50; ctx.rerender(); });
  const card = h('div', { class: 'card', id: 'filters' }, presets);
  if (f.preset === 'custom') {
    const from = h('input', { type: 'date', id: 'f-from', value: r.from }), to = h('input', { type: 'date', id: 'f-to', value: r.to });
    from.addEventListener('change', () => { if (from.value) { f.from = from.value; ctx.rerender(); } });
    to.addEventListener('change', () => { if (to.value) { f.to = to.value; ctx.rerender(); } });
    card.append(h('div', { class: 'row2', style: 'margin-top:10px' }, field('From', from), field('To', to)));
  }
  card.append(h('div', { class: 'filters', style: 'margin-top:10px' }, h('div', { class: 'wide' }, activity), h('div', { class: 'wide' }, exercise)),
    h('p', { class: 'muted small', style: 'margin:8px 0 0' }, `${fmtDate(r.from, { year: true })} – ${fmtDate(r.to, { year: true })}`));
  return card;
}

// ---------- charts ----------
function chartCard(id, title, chart, extra) {
  return h('div', { class: 'card', id }, h('div', { class: 'card-head' }, h('h2', { class: 'card-title' }, title), extra || null), chart);
}

function chartCards(entries, r) {
  const mode = bucketMode(r.from, r.to);
  const per = { day: 'per day', week: 'per week', month: 'per month' }[mode];
  const bars = (list, fieldName) => bucket(dailyTotals(list, fieldName, r.from, r.to), mode);
  const a = f.activity;
  const out = [];
  const goals = state.settings.bodyGoals || { m: {} };
  const bodyIn = [...state.body].filter((b) => b.date >= r.from && b.date <= r.to).sort((x, y) => x.date.localeCompare(y.date));

  out.push(chartCard('chart-weight', 'Weight (kg)', lineChart({
    title: 'Weight over time', unit: 'kg', from: r.from, to: r.to, goal: goals.weight,
    points: bodyIn.filter((b) => b.weight != null).map((b) => ({ date: b.date, value: b.weight })),
  })));

  const ms = state.settings.measurements;
  const msel = h('select', { 'aria-label': 'Measurement', id: 'f-measure', style: 'width:auto;min-height:40px;font-size:15px' },
    ms.map((m) => h('option', { value: m.key, selected: m.key === f.measure }, m.label)));
  const mhost = h('div');
  const drawM = () => {
    const label = ms.find((m) => m.key === f.measure)?.label || '';
    mhost.replaceChildren(lineChart({
      title: `${label} over time`, unit: 'cm', from: r.from, to: r.to, goal: goals.m?.[f.measure],
      points: bodyIn.filter((b) => b.m?.[f.measure] != null).map((b) => ({ date: b.date, value: b.m[f.measure] })),
    }));
  };
  msel.addEventListener('change', () => { f.measure = msel.value; drawM(); });
  drawM();
  out.push(chartCard('chart-measure', 'Measurements (cm)', mhost, msel));

  if (f.exercise) {
    const x = exerciseById(f.exercise), unit = x.unit;
    const label = { kg: 'kg', plates: 'plates', stack: 'extra plates on full stack', minus: 'plates removed from full stack; lower is heavier' }[unit];
    const best = new Map();
    for (const e of entries) {
      if ((e.unit || 'kg') !== unit) continue; // never mix units
      for (const s of setsOf(e)) if (s.w != null) best.set(e.date, unit === 'minus' ? Math.min(best.get(e.date) ?? Infinity, s.w) : Math.max(best.get(e.date) ?? -Infinity, s.w));
    }
    const other = entries.some((e) => (e.unit || 'kg') !== unit);
    out.push(chartCard('chart-top', `${x.name}: top weight (${label})`, h('div', {}, lineChart({
      title: `${x.name} top weight`, unit: unit === 'kg' ? 'kg' : 'plates', from: r.from, to: r.to,
      points: [...best].sort().map(([date, value]) => ({ date, value })),
    }), other ? h('p', { class: 'muted small' }, `Only ${UNITS[unit].label} logs are shown; logs in other units are never mixed in.`) : null)));
  }
  if (!['gym', 'steps'].includes(a) && !f.exercise) {
    out.push(chartCard('chart-distance', `Distance (km ${per})`, barChart({ title: 'Distance', bars: bars(entries, 'distance'), mode, unit: 'km', dp: 2 })));
  }
  if (a === 'any' || a === 'gym') {
    out.push(chartCard('chart-sets', `Sets (${per})`, barChart({ title: 'Gym sets', bars: bars(entries.filter((e) => e.type === 'gym'), 'sets'), mode, unit: 'sets' })));
  }
  if ((a === 'any' || a === 'steps') && !f.exercise) {
    out.push(chartCard('chart-steps', `Steps (${per})`, barChart({ title: 'Steps', bars: bars(entries.filter((e) => e.type === 'steps'), 'steps'), mode, unit: 'steps' })));
  }
  return out;
}

// ---------- tables ----------
function historyCard(ctx, entries) {
  const list = [...entries].sort(byNewest);
  const tot = (k, t) => list.filter((e) => !t || e.type === t).reduce((s, e) => s + (Number(e[k]) || 0), 0);
  const totals = h('div', { class: 'tiles', style: 'margin-bottom:10px' },
    [[list.filter((e) => e.type !== 'steps').length, 'workouts'], [fmtNum(tot('sets', 'gym'), 0), 'sets'], [fmtNum(tot('distance'), 1), 'km'],
      [fmtDuration(tot('duration')), 'time'], [fmtNum(tot('steps', 'steps'), 0), 'steps']]
      .map(([v, l]) => h('div', { class: 'tile' }, h('strong', {}, String(v)), h('span', {}, l))));
  const card = h('div', { class: 'card', id: 'history' },
    h('div', { class: 'card-head' }, h('h2', { class: 'card-title' }, 'Activity history'),
      h('button', {
        class: 'btn small', type: 'button', disabled: !list.length,
        onclick: () => saveFile(`myfitnesstracker-activities-filtered-${todayStr()}.csv`, activityCSV(list), 'text/csv'),
      }, 'CSV')),
    totals);
  if (!list.length) { card.append(h('p', { class: 'muted' }, 'No activities match these filters.')); return card; }
  card.append(h('div', { class: 'table-wrap' }, h('table', {},
    h('thead', {}, h('tr', {}, h('th', {}, 'Date'), h('th', {}, 'Activity'), h('th', {}, 'Details'))),
    h('tbody', {}, list.slice(0, tableLimit).map((e) => h('tr', {
      class: 'clickable', dataset: { id: e.id }, tabindex: '0',
      onclick: () => editEntrySheet(e, ctx.rerender),
      onkeydown: (ev) => { if (ev.key === 'Enter') editEntrySheet(e, ctx.rerender); },
    }, h('td', {}, fmtDate(e.date)), h('td', {}, activityName(e, state.types)),
      h('td', {}, summary(e))))))));
  if (list.length > tableLimit) {
    card.append(h('button', { class: 'btn ghost', type: 'button', onclick: () => { tableLimit += 50; ctx.rerender(); } }, `Show more (${list.length - tableLimit} left)`));
  }
  return card;
}

function bodyTableCard(r) {
  const ms = state.settings.measurements;
  const rows = state.body.filter((b) => b.date >= r.from && b.date <= r.to).sort(byNewest);
  const card = h('div', { class: 'card', id: 'body-table' }, h('h2', { class: 'card-title' }, 'Body history'));
  if (!rows.length) { card.append(h('p', { class: 'muted' }, 'No body records in this range.')); return card; }
  const cell = (v) => h('td', { class: 'num' }, v != null ? fmtNum(v, 1) : '–');
  card.append(h('div', { class: 'table-wrap' }, h('table', {},
    h('thead', {}, h('tr', {}, h('th', {}, 'Date'), h('th', { class: 'num' }, 'kg'), ms.map((m) => h('th', { class: 'num' }, m.label)))),
    h('tbody', {}, rows.map((b) => h('tr', {}, h('td', {}, fmtDate(b.date)), cell(b.weight), ms.map((m) => cell(b.m?.[m.key]))))))));
  return card;
}

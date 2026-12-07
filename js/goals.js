import { h, todayStr, fmtDate, fmtMonth, num, toast, openSheet, field, segmented } from './util.js';
import { state, save, remove, exerciseNames } from './state.js';
import { METRICS, PERIODS, goalProgress, normEx, tidyName } from './calc.js';
import { goalRingCard } from './rings.js';
import { topbar } from './log.js';

const ORDER = ['daily', 'weekly', 'monthly'];
const SUGGESTIONS = [
  { period: 'daily', metric: 'steps', target: 10000 },
  { period: 'weekly', metric: 'gymDays', target: 3 },
  { period: 'weekly', metric: 'km', target: 15 },
  { period: 'monthly', metric: 'sets', target: 200 },
];

export function render(main, ctx) {
  const today = todayStr();
  const sections = [];
  for (const period of ORDER) {
    const goals = state.goals.filter((g) => g.period === period);
    if (!goals.length) continue;
    const first = goalProgress(goals[0], state.entries, today);
    const when = period === 'daily' ? 'Today' : period === 'weekly'
      ? `${fmtDate(first.range.start)} – ${fmtDate(first.range.end)}` : fmtMonth(first.range.start);
    sections.push(h('div', { class: 'card', dataset: { period } },
      h('div', { class: 'card-head' }, h('h2', { class: 'card-title' }, PERIODS[period].replace(/ \(.*\)/, '')), h('span', { class: 'muted small' }, when)),
      h('div', { class: 'rings' }, goals.map((g) =>
        goalRingCard(g, goalProgress(g, state.entries, today, { stepsActive: state.settings.stepsActive }), () => goalSheet(ctx, g))))));
  }
  if (!sections.length) {
    sections.push(h('div', { class: 'card' },
      h('h2', { class: 'card-title' }, 'No goals yet'),
      h('p', { class: 'muted' }, 'Set daily, weekly (Mon–Sun) or monthly targets. Tap a suggestion to start:'),
      h('div', { class: 'btn-col' }, SUGGESTIONS.map((s) => h('button', {
        class: 'btn', type: 'button', onclick: async () => { await save('goals', s); toast('Goal added'); ctx.rerender(); },
      }, `${PERIODS[s.period].replace(/ \(.*\)/, '')}: ${s.target.toLocaleString()} ${METRICS[s.metric].unit === 'days' ? METRICS[s.metric].label.toLowerCase() : METRICS[s.metric].unit}`)))));
  }
  main.replaceChildren(
    topbar('Goals', h('button', { class: 'btn small primary', type: 'button', id: 'add-goal', onclick: () => goalSheet(ctx) }, '+ Goal')),
    h('section', { class: 'stack' }, sections));
}

function activityOptions(metric) {
  const custom = state.types.map((t) => ({ value: 'custom:' + t.id, label: t.name, distance: t.distance !== false }));
  if (metric === 'km') return [{ value: 'any', label: 'All activities' }, { value: 'walk', label: 'Walk' }, { value: 'run', label: 'Run' }, ...custom.filter((c) => c.distance)];
  if (metric === 'duration') return [{ value: 'any', label: 'All activities' }, { value: 'walk', label: 'Walk' }, { value: 'run', label: 'Run' }, ...custom];
  return null;
}

export function goalSheet(ctx, existing) {
  const g = existing || { period: 'weekly', metric: 'km' };
  let period = g.period;
  const metricSel = h('select', { name: 'metric' },
    Object.entries(METRICS).map(([k, m]) => h('option', { value: k, selected: k === g.metric }, m.label)));
  const activityHost = h('div');
  const target = h('input', { name: 'target', type: 'text', inputmode: 'decimal', value: g.target ?? '' });
  const unitLabel = h('span', { class: 'field-label' });
  const err = h('p', { class: 'form-error', role: 'alert' });
  let activitySel = null;
  // Sets goals can target one exercise (blank = all exercises).
  const names = exerciseNames();
  const exInput = h('input', { name: 'exercise', type: 'text', list: 'goal-ex-list', autocomplete: 'off', autocapitalize: 'words',
    placeholder: 'All exercises', value: g.exercise || '' });
  const exHint = h('span', { class: 'field-hint' });
  const exField = h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'Exercise — optional'), exInput,
    h('datalist', { id: 'goal-ex-list' }, names.map((n) => h('option', { value: n }))), exHint);
  const syncExHint = () => {
    const k = normEx(exInput.value);
    exHint.textContent = !k ? 'Leave blank to count sets from every exercise.'
      : names.some((n) => normEx(n) === k) ? 'Counts every entry with this name, ignoring capitals and extra spaces.'
        : 'No past entries with this name yet. Sets will count once you log it.';
  };
  exInput.addEventListener('input', syncExHint);
  syncExHint();

  const sync = () => {
    const m = metricSel.value;
    unitLabel.textContent = `Target (${METRICS[m].unit === 'min' ? 'minutes' : METRICS[m].unit})`;
    const opts = activityOptions(m);
    activitySel = opts ? h('select', { name: 'activity' }, opts.map((o) => h('option', { value: o.value, selected: o.value === (g.activity || 'any') }, o.label))) : null;
    activityHost.replaceChildren(activitySel ? field('Counts', activitySel) : m === 'sets' ? exField : '');
    const hints = { gymDays: 'Days with at least one gym entry.', activeDays: 'Days with any activity (or enough steps — see Settings).', sets: 'Total gym sets, for all exercises or just one.', duration: 'Total minutes of walks, runs and custom activities.' };
    hint.textContent = hints[m] || '';
  };
  const hint = h('p', { class: 'muted small' });
  metricSel.addEventListener('change', sync);

  const form = h('form', { class: 'form', novalidate: true },
    h('div', { class: 'field' }, h('span', { class: 'field-label' }, 'Period'),
      segmented(ORDER.map((p) => ({ value: p, label: PERIODS[p].replace(/ \(.*\)/, '') })), period, (v) => { period = v; })),
    field('Measure', metricSel), hint, activityHost,
    h('label', { class: 'field' }, unitLabel, target), err,
    h('div', { class: 'btn-row' },
      h('button', { class: 'btn primary', type: 'submit' }, existing ? 'Save goal' : 'Add goal'),
      existing ? h('button', {
        class: 'btn danger', type: 'button', onclick: async () => {
          if (!confirm('Delete this goal?')) return;
          await remove('goals', existing.id); sheet.close(); toast('Goal deleted'); ctx.rerender();
        },
      }, 'Delete') : null));
  sync();

  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const t = num(target.value);
    if (!(t > 0)) { err.textContent = 'Enter a target above 0.'; return; }
    const metric = metricSel.value;
    if (['gymDays', 'activeDays'].includes(metric)) {
      const max = { daily: 1, weekly: 7, monthly: 31 }[period];
      if (t > max) { err.textContent = `A ${period} goal can have at most ${max} day${max > 1 ? 's' : ''}.`; return; }
    }
    const rec = { ...(existing || {}), period, metric, target: t };
    const act = activitySel?.value;
    if (act && act !== 'any') rec.activity = act; else delete rec.activity;
    const exKey = metric === 'sets' ? normEx(exInput.value) : '';
    if (exKey) { // use the spelling from past entries when the name matches one
      rec.exercise = names.find((n) => normEx(n) === exKey) || tidyName(exInput.value);
    } else delete rec.exercise;
    await save('goals', rec);
    sheet.close(); toast(existing ? 'Goal saved' : 'Goal added'); ctx.rerender();
  });
  const sheet = openSheet(existing ? 'Edit goal' : 'New goal', form);
}

import { h, todayStr, fmtDate, fmtMonth, toast, openSheet, segmented, uid, addDays } from './util.js';
import { state, save, remove } from './state.js';
import { PERIODS, periodRange } from './calc.js';
import { evalTarget, goalActiveOn } from './strength.js';
import { goalRingCard } from './rings.js';
import { targetEditor } from './targets.js';
import { topbar } from './log.js';
import * as plans from './plans.js';

const ORDER = ['daily', 'weekly', 'monthly'];
const SUGGESTIONS = [
  { period: 'daily', metric: 'steps', target: 10000, label: 'Daily: 10,000 steps' },
  { period: 'weekly', metric: 'gymDays', target: 3, label: 'Weekly: 3 gym days' },
  { period: 'weekly', metric: 'km', target: 15, label: 'Weekly: 15 km' },
  { period: 'monthly', metric: 'sets', target: 200, label: 'Monthly: 200 sets' },
];
let tab = sessionStorage.getItem('goalsTab') || 'goals';

export const goalsOn = (date) => state.goals.filter((g) => goalActiveOn(g, date));
export const progressOf = (g, ref, asOf) => {
  const r = periodRange(g.period, ref);
  return evalTarget(g, state.entries, { start: r.start, end: asOf && asOf < r.end ? asOf : r.end }, { stepsActive: state.settings.stepsActive });
};

export function render(main, ctx) {
  const tabs = segmented([{ value: 'goals', label: 'Goals' }, { value: 'schedule', label: 'Week plan' }, { value: 'templates', label: 'Templates' }],
    tab, (v) => { tab = v; sessionStorage.setItem('goalsTab', v); ctx.rerender(); });
  const content = tab === 'schedule' ? plans.scheduleView(ctx) : tab === 'templates' ? plans.templatesView(ctx) : goalsView(ctx);
  const action = tab === 'goals' ? h('button', { class: 'btn small primary', type: 'button', id: 'add-goal', onclick: () => goalSheet(ctx) }, '+ Goal')
    : tab === 'templates' ? h('button', { class: 'btn small primary', type: 'button', id: 'add-template', onclick: () => plans.templateSheet(ctx) }, '+ Template') : null;
  main.replaceChildren(topbar('Goals', action), h('section', { class: 'stack' }, tabs, ...content));
}

function goalsView(ctx) {
  const today = todayStr();
  const sections = [];
  sections.push(h('a', { class: 'btn', href: `#/day/${today}`, id: 'today-plan' }, 'Today’s plan & history →'));
  for (const period of ORDER) {
    const goals = goalsOn(today).filter((g) => g.period === period);
    if (!goals.length) continue;
    const r = periodRange(period, today);
    const when = period === 'daily' ? 'Today' : period === 'weekly' ? `${fmtDate(r.start)} – ${fmtDate(r.end)}` : fmtMonth(r.start);
    sections.push(h('div', { class: 'card', dataset: { period } },
      h('div', { class: 'card-head' }, h('h2', { class: 'card-title' }, PERIODS[period].replace(/ \(.*\)/, '')), h('span', { class: 'muted small' }, when)),
      h('div', { class: 'rings' }, goals.map((g) => goalRingCard(g, progressOf(g, today), () => goalSheet(ctx, g))))));
  }
  if (sections.length === 1) {
    sections.push(h('div', { class: 'card' },
      h('h2', { class: 'card-title' }, 'No goals yet'),
      h('p', { class: 'muted' }, 'Set daily, weekly (Mon–Sun) or monthly targets for muscle groups, exercises (sets × reps × weight) or cardio. Tap a suggestion to start:'),
      h('div', { class: 'btn-col' }, SUGGESTIONS.map(({ label, ...s }) => h('button', {
        class: 'btn', type: 'button', onclick: async () => { await save('goals', { ...s, from: today }); toast('Goal added'); ctx.rerender(); },
      }, label)))));
  }
  sections.push(h('p', { class: 'muted small center' }, 'Changing or deleting a goal applies from today. Past days keep the goal they had.'));
  return sections;
}

const GOAL_FIELDS = ['metric', 'target', 'groupId', 'exerciseId', 'reps', 'w', 'unit', 'list', 'activity'];
const sameGoal = (a, b) => a.period === b.period && GOAL_FIELDS.every((k) => JSON.stringify(a[k] ?? null) === JSON.stringify(b[k] ?? null));

export function goalSheet(ctx, existing) {
  const today = todayStr();
  let period = existing?.period || 'weekly';
  const opts = { period, multiGroup: !existing }; // shared object: the editor sees period changes
  const editor = targetEditor(existing || {}, opts);
  const err = h('p', { class: 'form-error', role: 'alert' });
  const form = h('form', { class: 'form', novalidate: true },
    h('div', { class: 'field' }, h('span', { class: 'field-label' }, 'Period'),
      segmented(ORDER.map((p) => ({ value: p, label: PERIODS[p].replace(/ \(.*\)/, '') })), period, (v) => { period = v; opts.period = v; })),
    editor.el, err,
    existing && (existing.from || '') < today ? h('p', { class: 'muted small' }, `Changes apply from today. Days before ${fmtDate(today)} keep the old goal.`) : null,
    h('div', { class: 'btn-row' },
      h('button', { class: 'btn primary', type: 'submit' }, existing ? 'Save goal' : 'Add goal'),
      existing ? h('button', {
        class: 'btn danger', type: 'button', id: 'delete-goal', onclick: async () => {
          if (!confirm('Delete this goal? Past days keep showing it.')) return;
          if ((existing.from || '0000-01-01') >= today) await remove('goals', existing.id);
          else await save('goals', { ...existing, to: addDays(today, -1) });
          sheet.close(); toast('Goal deleted'); ctx.rerender();
        },
      }, 'Delete') : null));

  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    let all;
    try { all = editor.readAll(); } catch (e) { err.textContent = e.message; return; }
    if (!existing) {
      for (const t of all) await save('goals', { period, ...t, from: today });
      sheet.close(); toast(all.length > 1 ? `${all.length} goals added` : 'Goal added'); ctx.rerender(); return;
    }
    const next = { period, ...all[0] };
    if (sameGoal(existing, next)) { sheet.close(); return; }
    else if ((existing.from || '0000-01-01') >= today) {
      await save('goals', { id: existing.id, createdAt: existing.createdAt, from: existing.from, lineage: existing.lineage, ...next });
    } else { // keep history: close the old version yesterday, start a new one today
      await save('goals', { ...existing, to: addDays(today, -1) });
      await save('goals', { ...next, id: uid(), from: today, lineage: existing.lineage || existing.id });
    }
    sheet.close(); toast(existing ? 'Goal saved' : 'Goal added'); ctx.rerender();
  });
  const sheet = openSheet(existing ? 'Edit goal' : 'New goal', form);
}

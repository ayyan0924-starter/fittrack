// Day view (#/day/YYYY-MM-DD or #/day/today): that day's plan, goals as they were on that day
// (target · done · remaining), and everything logged. Works for past, today and future dates.
import { h, todayStr, fmtDate, addDays, fmtMonth } from './util.js';
import { state, byNewest } from './state.js';
import { periodRange, PERIODS } from './calc.js';
import { evalTarget, planFor, dayStatus } from './strength.js';
import { targetTitle, targetSpec, fmtTargetValue, fmtDone } from './targets.js';
import { goalsOn, progressOf, goalSheet } from './goals.js';
import { typeBadge, dayPlanSheet, dayTypeSheet, label } from './plans.js';
import { entryRow, editEntrySheet, topbar } from './log.js';

export const STATUS = {
  planned: { sym: '○', text: 'Planned' }, completed: { sym: '✓', text: 'Completed' },
  partial: { sym: '◐', text: 'Partly done' }, missed: { sym: '✕', text: 'Missed' }, rest: { sym: '', text: 'Rest day' },
};
const opts = () => ({ stepsActive: state.settings.stepsActive });

/** One target with explicit target / done / remaining. */
export function targetLine(t, p, { future = false } = {}) {
  const left = future ? 'Planned' : p.met ? 'Done ✓' : `${fmtTargetValue(t, p.remaining)} left`;
  const ticks = p.detail ? h('span', { class: 'ticks', 'aria-label': `${p.done} of ${p.target} target sets done` },
    p.detail.map((d) => h('span', { class: d.done ? 'tick on' : 'tick' }, d.done ? '✓' : '○'))) : null;
  return h('div', { class: 'progress-line' + (p.met && !future ? ' met' : ''), dataset: { target: targetTitle(t) } },
    h('div', { class: 'pl-head' }, h('strong', {}, targetTitle(t)), h('span', { class: 'pl-left' }, left)),
    h('div', { class: 'pl-sub muted small' },
      `Target ${targetSpec(t)}`, future ? '' : ` · Done ${fmtDone(t, p.done)}${t.metric === 'sets' ? '' : ' ' + unitWord(t)} · Remaining ${fmtTargetValue(t, p.remaining)}`),
    future ? null : h('div', { class: 'bar-track', 'aria-hidden': 'true' }, h('div', { class: 'bar-fill', style: `width:${Math.round(p.pct * 100)}%` })),
    ticks);
}
const unitWord = (t) => ({ km: 'km', steps: 'steps', calories: 'kcal', duration: '', gymDays: 'days', activeDays: 'days' })[t.metric] || '';

export function render(main, ctx) {
  const today = todayStr();
  let date = ctx.params[0] === 'today' || !/^\d{4}-\d{2}-\d{2}$/.test(ctx.params[0] || '') ? today : ctx.params[0];
  const future = date > today;
  const plan = planFor(date, state.plans);
  const st = dayStatus(date, today, plan, state.entries, opts());
  const own = state.plans.find((p) => p.kind === 'day' && p.date === date);

  const nav = h('div', { class: 'day-nav' },
    h('a', { class: 'icon-btn', href: `#/day/${addDays(date, -1)}`, 'aria-label': 'Previous day', id: 'prev-day' }, '‹'),
    h('div', { class: 'center' }, h('h1', { class: 'day-title' }, fmtDate(date, { weekday: true })),
      h('span', { class: 'muted small' }, date === today ? 'Today' : future ? 'Upcoming' : 'Past day')),
    h('a', { class: 'icon-btn', href: `#/day/${addDays(date, 1)}`, 'aria-label': 'Next day', id: 'next-day' }, '›'));

  // Plan
  const planCard = h('div', { class: 'card', id: 'day-plan' },
    h('div', { class: 'card-head' }, h('h2', { class: 'card-title' }, 'Plan'),
      date >= today ? h('button', { class: 'btn small', type: 'button', id: 'edit-day-plan', onclick: () => dayPlanSheet(ctx, date) }, 'Change')
        : h('button', { class: 'btn small', type: 'button', id: 'set-day-type', onclick: () => dayTypeSheet(ctx, date) }, 'Set day type')),
    h('div', { class: 'day-status' }, typeBadge(plan?.type || (st?.type === 'gym' && !st.planned ? 'gym' : null)),
      st ? h('span', { class: `status-pill s-${st.status}`, id: 'day-status' }, `${STATUS[st.status].sym} ${st.planned ? STATUS[st.status].text : 'Unplanned gym day'}`.trim()) : null,
      plan ? h('span', { class: 'muted small' }, own ? (own.template ? `from template “${own.template}”` : 'changed for this date') : 'from weekly schedule') : null),
    plan?.items?.length
      ? h('div', {}, (st?.items || []).map((it) => targetLine(it.item, it, { future })))
      : h('p', { class: 'muted small' }, plan?.type === 'rest' ? 'Rest day.' : plan ? 'No targets planned for this day.' : 'Nothing planned. ' + (date >= today ? 'Tap Change to plan this date.' : '')));

  // Goals as they were on this date
  const goalCards = [];
  for (const period of ['daily', 'weekly', 'monthly']) {
    const gs = goalsOn(date).filter((g) => g.period === period);
    if (!gs.length) continue;
    const r = periodRange(period, date);
    const when = period === 'daily' ? '' : period === 'weekly' ? `${fmtDate(r.start)} – ${fmtDate(r.end)}${date < r.end ? ', so far' : ''}` : `${fmtMonth(r.start)}${date < r.end ? ', so far' : ''}`;
    goalCards.push(h('div', { class: 'goal-block', dataset: { period } },
      h('h3', { class: 'list-day' }, PERIODS[period].replace(/ \(.*\)/, ''), when ? h('span', { class: 'muted small' }, ` · ${when}`) : null),
      ...gs.map((g) => {
        const line = targetLine(g, progressOf(g, date, date), { future });
        if (date >= today) { line.classList.add('tappable'); line.addEventListener('click', () => goalSheet(ctx, g)); }
        return line;
      })));
  }
  const goalsCard = h('div', { class: 'card', id: 'day-goals' }, h('h2', { class: 'card-title' }, 'Goals on this day'),
    goalCards.length ? goalCards : h('p', { class: 'muted small' }, 'No goals were set for this day.'));

  // Logs
  const list = state.entries.filter((e) => e.date === date).sort(byNewest);
  const logCard = h('div', { class: 'card', id: 'day-log' }, h('h2', { class: 'card-title' }, 'Logged'),
    list.length ? h('div', {}, list.map((e) => entryRow(e, () => editEntrySheet(e, ctx.rerender)))) : h('p', { class: 'muted small' }, future ? 'Nothing yet — this day is in the future.' : 'Nothing logged.'),
    future ? null : h('a', { class: 'btn small', href: `#/log/${date}`, id: 'log-for-date', style: 'margin-top:8px' }, '+ Log for this date'));

  main.replaceChildren(topbar('Day', date !== today ? h('a', { class: 'btn small', href: '#/day/today', id: 'go-today' }, 'Today') : null,
    h('a', { class: 'btn small', href: '#/home', id: 'back-home' }, 'Calendar')),
  h('section', { class: 'stack' }, nav, planCard, goalsCard, logCard,
    h('p', { class: 'muted small center' }, 'Goals and plans show what was set on that day. Later edits don’t change past days.')));
}

export { label };

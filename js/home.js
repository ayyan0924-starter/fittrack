import { h, toDateStr, todayStr, fmtDate, fmtMonth, fmtNum, fmtDuration, addMonths, startOfMonth, endOfMonth, addDays, parseDate, relDay, segmented, daysBetween } from './util.js';
import { state } from './state.js';
import { periodRange, metricValue, activeDates, streaks, PERIODS } from './calc.js';
import { goalRingCard } from './rings.js';
import { goalSheet, goalsOn, progressOf } from './goals.js';
import { topbar } from './log.js';
import { planFor, dayStatus, typeFamily } from './strength.js';
import { typeBadge, label } from './plans.js';
import { STATUS, targetLine } from './day.js';

let period = sessionStorage.getItem('homePeriod') || 'daily';
let calMonth = null;

export function render(main, ctx) {
  const today = todayStr();
  calMonth = calMonth || startOfMonth(today);
  const progressHost = h('div');
  const drawProgress = () => progressHost.replaceChildren(progressCard(ctx, today));
  drawProgress();

  main.replaceChildren(
    topbar(h('span', { class: 'brand' }, h('img', { src: 'icons/icon-192.png', alt: '', width: 36, height: 36 }), h('span', {}, 'My', h('b', {}, 'Fitness'), 'Tracker')), h('a', { class: 'btn small primary', href: '#/log' }, '+ Log')),
    h('section', { class: 'stack' },
      backupReminder(),
      segmented([{ value: 'daily', label: 'Today' }, { value: 'weekly', label: 'This week' }, { value: 'monthly', label: 'This month' }],
        period, (v) => { period = v; sessionStorage.setItem('homePeriod', v); drawProgress(); }),
      todayPlanCard(ctx, today),
      progressHost,
      streakCard(today),
      calendarCard(ctx, today)));
}

function progressCard(ctx, today) {
  const range = periodRange(period, today);
  const opt = { stepsActive: state.settings.stepsActive };
  const v = (m) => metricValue(state.entries, m, range, opt);
  const sub = period === 'daily' ? fmtDate(today, { weekday: true }) : period === 'weekly'
    ? `${fmtDate(range.start)} – ${fmtDate(range.end)}` : fmtMonth(range.start);
  const tiles = [
    [fmtNum(v('sets'), 0), 'sets'], [fmtNum(v('km'), 2), 'km'], [fmtNum(v('steps'), 0), 'steps'], [fmtDuration(v('duration')), 'duration'], [fmtNum(v('calories'), 0), 'kcal'],
  ];
  if (period !== 'daily') tiles.push([v('gymDays'), 'gym days'], [v('activeDays'), 'active days']);
  const goals = goalsOn(today).filter((g) => g.period === period);
  return h('div', { class: 'card', id: 'progress' },
    h('div', { class: 'card-head' }, h('h2', { class: 'card-title' }, 'Progress'), h('span', { class: 'muted small' }, sub)),
    h('div', { class: 'tiles' }, tiles.map(([val, label]) => h('div', { class: 'tile' }, h('strong', {}, String(val)), h('span', {}, label)))),
    goals.length
      ? h('div', { class: 'rings', style: 'margin-top:14px' }, goals.map((g) => goalRingCard(g, progressOf(g, today), () => goalSheet(ctx, g))))
      : h('p', { class: 'muted small', style: 'margin:12px 0 0' }, `No ${PERIODS[period].replace(/ \(.*\)/, '').toLowerCase()} goals yet. `, h('a', { href: '#/goals' }, 'Add one')));
}

function streakCard(today) {
  const active = activeDates(state.entries, state.settings.stepsActive);
  const { current, longest } = streaks(active, today);
  const last30 = [...active].filter((d) => d > addDays(today, -30) && d <= today).length;
  return h('div', { class: 'card', id: 'streaks' },
    h('h2', { class: 'card-title' }, 'Streaks'),
    h('div', { class: 'tiles' },
      h('div', { class: 'tile' }, h('strong', {}, `${current} 🔥`), h('span', {}, `current day${current === 1 ? '' : 's'}`)),
      h('div', { class: 'tile' }, h('strong', {}, String(longest)), h('span', {}, 'longest streak')),
      h('div', { class: 'tile' }, h('strong', {}, String(last30)), h('span', {}, 'active, last 30 days'))),
    current && !active.has(today) ? h('p', { class: 'muted small', style: 'margin:10px 0 0' }, 'Log something today to keep your streak going.') : null);
}

function calendarCard(ctx, today) {
  const active = activeDates(state.entries, state.settings.stepsActive);
  const start = calMonth, end = endOfMonth(start);
  const lead = (parseDate(start).getDay() + 6) % 7; // Monday-first
  const grid = h('div', { class: 'cal v3', role: 'grid', 'aria-label': fmtMonth(start) },
    ['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d) => h('div', { class: 'dow', 'aria-hidden': 'true' }, d)));
  for (let i = 0; i < lead; i++) grid.append(h('div'));
  const counts = { completed: 0, partial: 0, missed: 0 };
  for (let d = start; d <= end; d = addDays(d, 1)) {
    const st = dayStatus(d, today, planFor(d, state.plans), state.entries, { stepsActive: state.settings.stepsActive });
    const isActive = active.has(d);
    if (st && counts[st.status] != null && st.planned) counts[st.status]++;
    const fam = st ? typeFamily(st.type) : null;
    const lbl = st ? (st.planned ? label(st.type) : 'Gym') : '';
    const statusTxt = st ? (st.planned ? STATUS[st.status].text : 'Unplanned gym day') : isActive ? 'Active, nothing planned' : d > today ? 'Nothing planned' : 'Nothing logged';
    const cls = ['day', fam && 't-' + fam, st && 's-' + (st.planned ? st.status : 'completed'), d === today && 'today', d > today && 'future'].filter(Boolean).join(' ');
    grid.append(h('a', {
      class: cls, href: `#/day/${d}`, dataset: { date: d, status: st ? (st.planned ? st.status : 'unplanned') : '' },
      'aria-label': `${fmtDate(d, { weekday: true })}: ${lbl ? lbl + ', ' : ''}${statusTxt}`,
    },
    h('span', { class: 'cal-num' }, String(parseDate(d).getDate())),
    h('span', { class: 'cal-type', 'aria-hidden': 'true' }, lbl),
    h('span', { class: 'cal-sym', 'aria-hidden': 'true' }, st && st.status !== 'planned' && st.status !== 'rest' ? (st.planned ? STATUS[st.status].sym : '✓') : isActive ? '•' : '')));
  }
  const legend = h('div', { class: 'cal-legend', 'aria-hidden': 'true' },
    h('div', { class: 'legend-row' }, ...['push', 'pull', 'legs', 'upper', 'lower', 'gym', 'rest'].map((t) => typeBadge(t, ' small'))),
    h('div', { class: 'legend-row' },
      h('span', { class: 'lg s-planned' }, h('i'), 'Planned'), h('span', { class: 'lg s-completed' }, h('i'), '✓ Done'),
      h('span', { class: 'lg s-partial' }, h('i'), '◐ Partly'), h('span', { class: 'lg s-missed' }, h('i'), '✕ Missed')));
  return h('div', { class: 'card', id: 'calendar' },
    h('div', { class: 'cal-head' },
      h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Previous month', onclick: () => { calMonth = addMonths(calMonth, -1); ctx.rerender(); } }, '‹'),
      h('div', { class: 'center' }, h('h2', {}, fmtMonth(start)),
        h('span', { class: 'muted small', id: 'cal-summary' }, `${counts.completed} done · ${counts.partial} partly · ${counts.missed} missed`)),
      h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Next month', onclick: () => { calMonth = addMonths(calMonth, 1); ctx.rerender(); } }, '›')),
    calMonth !== startOfMonth(today) ? h('button', { class: 'btn small', type: 'button', id: 'cal-today', style: 'margin:0 auto 8px;display:block', onclick: () => { calMonth = startOfMonth(today); ctx.rerender(); } }, 'Back to this month') : null,
    grid, legend,
    h('p', { class: 'muted small', style: 'margin:8px 0 0' }, 'Tap any date to see its plan, goals and log. • = active day with nothing planned.'));
}

/** Today's plan at a glance. */
function todayPlanCard(ctx, today) {
  const plan = planFor(today, state.plans);
  const st = dayStatus(today, today, plan, state.entries, { stepsActive: state.settings.stepsActive });
  return h('a', { class: 'card today-plan', href: `#/day/${today}`, id: 'today-plan-card' },
    h('div', { class: 'card-head' }, h('h2', { class: 'card-title' }, 'Today’s plan'), h('span', { class: 'chev', 'aria-hidden': 'true' }, '›')),
    h('div', { class: 'day-status' }, typeBadge(plan?.type || null),
      st && st.planned && st.status !== 'rest' ? h('span', { class: `status-pill s-${st.status}` }, `${STATUS[st.status].sym} ${STATUS[st.status].text}`) : null),
    st?.items?.length ? h('div', {}, st.items.map((it) => targetLine(it.item, it))) : h('p', { class: 'muted small', style: 'margin:6px 0 0' },
      plan?.type === 'rest' ? 'Rest day — recover well.' : plan ? 'No targets planned.' : 'Nothing planned. Set up a weekly schedule in Goals → Week plan.'));
}

function backupReminder() {
  if (state.entries.length + state.body.length < 5) return null;
  const last = state.settings.lastBackup && toDateStr(new Date(state.settings.lastBackup));
  if (last && daysBetween(last, todayStr()) < 14) return null;
  return h('div', { class: 'card', id: 'backup-reminder' },
    h('p', { style: 'margin:0 0 10px' }, last ? `Your last backup was ${fmtDate(last)}.` : 'You haven’t backed up yet. Data lives only on this phone.'),
    h('a', { class: 'btn small', href: '#/settings' }, 'Back up now'));
}

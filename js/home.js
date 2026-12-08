import { h, toDateStr, todayStr, fmtDate, fmtMonth, fmtNum, fmtDuration, addMonths, startOfMonth, endOfMonth, addDays, parseDate, relDay, segmented, daysBetween } from './util.js';
import { state, byNewest } from './state.js';
import { periodRange, metricValue, goalProgress, activeDates, streaks, PERIODS } from './calc.js';
import { goalRingCard } from './rings.js';
import { goalSheet, goalsOn, progressOf } from './goals.js';
import { topbar, entryRow, editEntrySheet } from './log.js';

let period = sessionStorage.getItem('homePeriod') || 'daily';
let calMonth = null;
let selDay = null;

const TYPE_DOT = { gym: 'G', walk: 'W', run: 'R', custom: '★' };

export function render(main, ctx) {
  const today = todayStr();
  calMonth = calMonth || startOfMonth(today);
  const progressHost = h('div');
  const drawProgress = () => progressHost.replaceChildren(progressCard(ctx, today));
  drawProgress();

  main.replaceChildren(
    topbar('Home', h('a', { class: 'btn small primary', href: '#/log' }, '+ Log')),
    h('section', { class: 'stack' },
      backupReminder(),
      segmented([{ value: 'daily', label: 'Today' }, { value: 'weekly', label: 'This week' }, { value: 'monthly', label: 'This month' }],
        period, (v) => { period = v; sessionStorage.setItem('homePeriod', v); drawProgress(); }),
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
  const byDay = new Map();
  for (const e of state.entries) {
    if (e.type === 'steps') continue;
    if (!byDay.has(e.date)) byDay.set(e.date, new Set());
    byDay.get(e.date).add(e.type);
  }
  const start = calMonth, end = endOfMonth(start);
  const lead = (parseDate(start).getDay() + 6) % 7; // Monday-first
  const grid = h('div', { class: 'cal', role: 'grid', 'aria-label': fmtMonth(start) },
    ['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d) => h('div', { class: 'dow', 'aria-hidden': 'true' }, d)));
  for (let i = 0; i < lead; i++) grid.append(h('div'));
  const detail = h('div', { id: 'day-detail' });
  for (let d = start; d <= end; d = addDays(d, 1)) {
    const types = byDay.get(d);
    const isActive = active.has(d);
    const cls = [isActive && 'active', d === today && 'today', d > today && 'future', d === selDay && 'sel'].filter(Boolean).join(' ');
    const day = d;
    grid.append(h('button', {
      type: 'button', class: cls, dataset: { date: d },
      'aria-label': `${fmtDate(d, { weekday: true })}${isActive ? ', active' : ''}`,
      onclick: () => { selDay = selDay === day ? null : day; ctx.rerender(); },
    }, String(parseDate(d).getDate()), h('span', { class: 'dots', 'aria-hidden': 'true' }, types ? [...types].map((t) => TYPE_DOT[t]).join('') : '')));
  }
  if (selDay && selDay >= start && selDay <= end) {
    const list = state.entries.filter((e) => e.date === selDay).sort(byNewest);
    detail.append(h('h3', { class: 'list-day' }, relDay(selDay)),
      ...(list.length ? list.map((e) => entryRow(e, () => editEntrySheet(e, ctx.rerender))) : [h('p', { class: 'muted small' }, 'Nothing logged.')]),
      h('a', { class: 'btn small', href: '#/log', style: 'margin-top:8px' }, '+ Log activity'));
  }
  const monthActive = [...active].filter((d) => d >= start && d <= end).length;
  return h('div', { class: 'card', id: 'calendar' },
    h('div', { class: 'cal-head' },
      h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Previous month', onclick: () => { calMonth = addMonths(calMonth, -1); selDay = null; ctx.rerender(); } }, '‹'),
      h('div', { class: 'center' }, h('h2', {}, fmtMonth(start)), h('span', { class: 'muted small' }, `${monthActive} active day${monthActive === 1 ? '' : 's'}`)),
      h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Next month', disabled: addMonths(calMonth, 1) > today, onclick: () => { calMonth = addMonths(calMonth, 1); selDay = null; ctx.rerender(); } }, '›')),
    grid,
    h('p', { class: 'muted small', style: 'margin:8px 0 0' }, 'Filled = active day · G gym · W walk · R run · ★ custom. Tap a day for details.'),
    detail);
}

function backupReminder() {
  if (state.entries.length + state.body.length < 5) return null;
  const last = state.settings.lastBackup && toDateStr(new Date(state.settings.lastBackup));
  if (last && daysBetween(last, todayStr()) < 14) return null;
  return h('div', { class: 'card', id: 'backup-reminder' },
    h('p', { style: 'margin:0 0 10px' }, last ? `Your last backup was ${fmtDate(last)}.` : 'You haven’t backed up yet. Data lives only on this phone.'),
    h('a', { class: 'btn small', href: '#/settings' }, 'Back up now'));
}

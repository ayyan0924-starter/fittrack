import { h, toDateStr, todayStr, fmtDate, fmtMonth, fmtNum, fmtDuration, addMonths, startOfMonth, endOfMonth, addDays, parseDate, relDay, segmented, daysBetween } from './util.js';
import { state, groupName } from './state.js';
import { periodRange, activeDates, streaks, PERIODS, periodSummary, previousRange, activityName } from './calc.js';
import { goalRingCard } from './rings.js';
import { goalSheet, goalsOn, progressOf } from './goals.js';
import { topbar } from './log.js';
import { planFor, dayStatus, typeFamily, splitType } from './strength.js';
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
  const sum = periodSummary(state.entries, range, opt);
  const prev = periodSummary(state.entries, previousRange(period, range, today), opt);
  const sub = period === 'daily' ? fmtDate(today, { weekday: true }) : period === 'weekly'
    ? `${fmtDate(range.start)} – ${fmtDate(range.end)}` : fmtMonth(range.start);
  const goals = goalsOn(today).filter((g) => g.period === period);
  return h('div', { class: 'card', id: 'progress' },
    h('div', { class: 'card-head' }, h('h2', { class: 'card-title' }, 'Progress'), h('span', { class: 'muted small' }, sub)),
    period !== 'daily' ? activeStrip(range, today, sum.active) : null,
    h('div', { class: 'cats' }, gymCat(sum.gym, prev.gym), cardioCat(sum.cardio, prev.cardio), stepsCat(sum.steps, prev.steps, range, today)),
    goals.length
      ? h('div', { class: 'goal-sub' }, h('h3', { class: 'sub-title' }, 'Goals'),
        h('div', { class: 'rings' }, goals.map((g) => goalRingCard(g, progressOf(g, today), () => goalSheet(ctx, g)))))
      : h('p', { class: 'muted small', style: 'margin:12px 0 0' }, `No ${PERIODS[period].replace(/ \(.*\)/, '').toLowerCase()} goals yet. `, h('a', { href: '#/goals' }, 'Add one')));
}

const VS = { daily: 'vs yesterday', weekly: 'vs this point last week', monthly: 'vs this point last month' };
/** "▲ 6 sets vs …" — neutral ink; arrows carry direction. */
function delta(cur, before, fmt) {
  if (!cur && !before) return null;
  const d = cur - before;
  const txt = d === 0 ? `Same as ${VS[period].slice(3)}` : `${d > 0 ? '▲' : '▼'} ${fmt(Math.abs(d))} ${VS[period]}`;
  return h('p', { class: 'cat-delta' + (d > 0 ? ' up' : '') }, txt);
}
function catBlock(key, icon, name, meta, total, unit, extra) {
  return h('section', { class: 'cat' + (total == null ? ' empty' : ''), dataset: { cat: key } },
    h('div', { class: 'cat-head' },
      h('span', { class: 'cat-ico', 'aria-hidden': 'true' }, icon),
      h('div', { class: 'cat-title' }, h('span', { class: 'cat-name' }, name), h('span', { class: 'cat-meta' }, meta)),
      total != null ? h('div', { class: 'cat-total' }, h('strong', {}, total), h('span', {}, unit)) : null),
    ...extra);
}
/** Ranked single-hue bars; the value is always written next to its bar. */
function rows(items) {
  const max = Math.max(...items.map((r) => r.v), 0) || 1;
  return h('ul', { class: 'cat-rows' }, items.map((r) => h('li', { class: 'cat-row', 'aria-label': `${r.name}: ${r.label}` },
    h('span', { class: 'row-name' }, r.name),
    h('span', { class: 'row-bar', 'aria-hidden': 'true' }, h('i', { style: `width:${Math.max(3, Math.round((r.v / max) * 100))}%` })),
    h('span', { class: 'row-val' }, r.label))));
}
function gymCat(g, p) {
  if (!g.sets) return catBlock('gym', '🏋️', 'Gym', period === 'daily' ? 'No sets logged today' : 'No gym sessions yet', null, '', []);
  const days = period === 'daily' ? '' : `${g.days.size} day${g.days.size === 1 ? '' : 's'} · `;
  const items = [...g.byGroup].map(([id, v]) => ({ name: id ? groupName(id) : 'Other', v, label: `${v} set${v === 1 ? '' : 's'}` })).sort((a, b) => b.v - a.v);
  return catBlock('gym', '🏋️', 'Gym', `${days}${g.exercises.size} exercise${g.exercises.size === 1 ? '' : 's'}`, fmtNum(g.sets, 0), 'sets',
    [rows(items), delta(g.sets, p.sets, (n) => `${n} set${n === 1 ? '' : 's'}`)]);
}
function cardioCat(c, p) {
  if (!c.sessions) return catBlock('cardio', '🏃', 'Cardio', 'No walks, runs or other cardio yet', null, '', []);
  const meta = [`${c.sessions} session${c.sessions === 1 ? '' : 's'}`, c.min ? fmtDuration(c.min) : null, c.kcal ? `${fmtNum(c.kcal, 0)} kcal` : null].filter(Boolean).join(' · ');
  const byKm = c.km > 0;
  const items = [...c.byActivity.values()].map((a) => ({
    name: activityName(a.entry, state.types), v: byKm ? a.km : a.min,
    label: [a.km ? `${fmtNum(a.km, 1)} km` : null, a.min ? fmtDuration(a.min) : null].filter(Boolean).join(' · ') || `${a.n}×`,
  })).sort((a, b) => b.v - a.v);
  return catBlock('cardio', '🏃', 'Cardio', meta, byKm ? fmtNum(c.km, 1) : fmtDuration(c.min), byKm ? 'km' : 'time',
    [rows(items), byKm ? delta(+c.km.toFixed(1), +p.km.toFixed(1), (n) => `${fmtNum(n, 1)} km`) : delta(c.min, p.min, fmtDuration)]);
}
function stepsCat(s, p, range, today) {
  const goal = state.settings.stepsActive || 10000;
  if (!s.days) return catBlock('steps', '👟', 'Steps', period === 'daily' ? 'Not logged today' : 'No steps logged yet', null, '', []);
  if (period === 'daily') {
    const pct = Math.min(1, s.total / goal);
    return catBlock('steps', '👟', 'Steps', s.total >= goal ? 'Daily target reached ✓' : `${fmtNum(goal - s.total, 0)} to go · goal ${fmtNum(goal, 0)}`, fmtNum(s.total, 0), 'steps',
      [h('div', { class: 'meter', role: 'img', 'aria-label': `${Math.round(pct * 100)}% of ${fmtNum(goal, 0)} steps` }, h('i', { style: `width:${Math.round(pct * 100)}%` })),
        delta(s.total, p.total, (n) => fmtNum(n, 0))]);
  }
  const avg = Math.round(s.total / s.days);
  return catBlock('steps', '👟', 'Steps', `${fmtNum(s.total, 0)} total · goal hit ${s.hit}/${s.days} days`, fmtNum(avg, 0), 'avg / day',
    [delta(s.total, p.total, (n) => `${fmtNum(n, 0)} steps`)]);
}
/** Week: one dot per day (filled = active). Month: count + thin meter. */
function activeStrip(range, today, active) {
  if (period === 'weekly') {
    const days = [];
    for (let i = 0; i < 7; i++) {
      const d = addDays(range.start, i);
      days.push(h('span', { class: 'ad' + (active.has(d) ? ' on' : '') + (d === today ? ' today' : '') + (d > today ? ' future' : ''), title: fmtDate(d, { weekday: true }) },
        h('i', { 'aria-hidden': 'true' }), 'MTWTFSS'[i]));
    }
    return h('div', { class: 'active-strip', role: 'img', 'aria-label': `${active.size} of 7 days active this week` },
      h('span', { class: 'as-label' }, h('strong', {}, `${active.size}`), ' of 7 days active'), h('div', { class: 'ad-row' }, days));
  }
  const total = daysBetween(range.start, range.end) + 1;
  return h('div', { class: 'active-strip', role: 'img', 'aria-label': `${active.size} of ${total} days active this month` },
    h('span', { class: 'as-label' }, h('strong', {}, `${active.size}`), ` of ${total} days active`),
    h('div', { class: 'meter thin' }, h('i', { style: `width:${Math.round((active.size / total) * 100)}%` })));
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

/** Short names so several types fit in one calendar cell (full names stay in the aria-label). */
const SHORT = { shoulders: 'Shldr', triceps: 'Tris', forearms: 'Forearm', hamstrings: 'Hams', abdominals: 'Abs', glutes: 'Glutes' };
const calShort = (name) => SHORT[name.toLowerCase()] || (name.length > 7 ? name.slice(0, 6) + '.' : name);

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
    const full = st ? (st.planned ? label(st.type) : 'Gym') : '';
    const parts = st?.planned ? splitType(st.type) : [];
    const lbl = full;
    const statusTxt = st ? (st.planned ? STATUS[st.status].text : 'Unplanned gym day') : isActive ? 'Active, nothing planned' : d > today ? 'Nothing planned' : 'Nothing logged';
    const cls = ['day', fam && 't-' + fam, st && 's-' + (st.planned ? st.status : 'completed'), d === today && 'today', d > today && 'future'].filter(Boolean).join(' ');
    grid.append(h('a', {
      class: cls, href: `#/day/${d}`, dataset: { date: d, status: st ? (st.planned ? st.status : 'unplanned') : '' },
      'aria-label': `${fmtDate(d, { weekday: true })}: ${full ? full + ', ' : ''}${statusTxt}`,
    },
    h('span', { class: 'cal-num' }, String(parseDate(d).getDate())),
    parts.length > 1
      // Several types: one short line each (up to 3; more fold into "+N more"). Colour dots only when the colours differ.
      ? h('span', { class: 'cal-types' + (new Set(parts.map(typeFamily)).size > 1 ? ' dots' : ''), 'aria-hidden': 'true' },
        (parts.length > 3 ? parts.slice(0, 2) : parts).map((p) => h('span', { class: `cal-tl t-${typeFamily(p)}` }, calShort(label(p)))),
        parts.length > 3 ? h('span', { class: 'cal-tl more' }, `+${parts.length - 2} more`) : null)
      : h('span', { class: 'cal-type' + (lbl.length > 7 ? ' long' : ''), 'aria-hidden': 'true' }, lbl),
    h('span', { class: 'cal-sym', 'aria-hidden': 'true' }, st && st.status !== 'planned' && st.status !== 'rest' ? (st.planned ? STATUS[st.status].sym : '✓') : isActive ? '•' : '')));
  }
  const legend = h('div', { class: 'cal-legend', 'aria-hidden': 'true' },
    h('div', { class: 'legend-row' }, ...['push', 'pull', 'legs', 'upper', 'lower', 'cardio', 'gym', 'rest'].map((t) => typeBadge(t, ' small'))),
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

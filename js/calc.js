// Pure calculations (no DOM, no IndexedDB) so they can be unit-tested in Node.
import { addDays, startOfWeek, endOfWeek, startOfMonth, endOfMonth, daysBetween } from './util.js';

export const BUILTIN = [
  { key: 'gym', name: 'Gym' },
  { key: 'walk', name: 'Walk' },
  { key: 'run', name: 'Run' },
  { key: 'steps', name: 'Steps' },
];

/** 'gym' | 'walk' | 'run' | 'steps' | 'custom:<typeId>' */
export function activityKey(e) {
  return e.type === 'custom' ? `custom:${e.typeId}` : e.type;
}
export function activityName(e, types = []) {
  if (e.type !== 'custom') return BUILTIN.find((b) => b.key === e.type)?.name || e.type;
  return types.find((t) => t.id === e.typeId)?.name || e.name || 'Custom';
}

export const METRICS = {
  sets: { label: 'Sets', unit: 'sets', dp: 0 },
  km: { label: 'Distance', unit: 'km', dp: 2 },
  steps: { label: 'Steps', unit: 'steps', dp: 0 },
  gymDays: { label: 'Gym days', unit: 'days', dp: 0 },
  duration: { label: 'Duration', unit: 'min', dp: 0 },
  calories: { label: 'Calories', unit: 'kcal', dp: 0 },
  activeDays: { label: 'Active days', unit: 'days', dp: 0 },
};
export const PERIODS = { daily: 'Daily', weekly: 'Weekly (Mon–Sun)', monthly: 'Monthly' };

export function periodRange(period, ref) {
  if (period === 'daily') return { start: ref, end: ref };
  if (period === 'weekly') return { start: startOfWeek(ref), end: endOfWeek(ref) };
  return { start: startOfMonth(ref), end: endOfMonth(ref) };
}

export const inRange = (e, r) => e.date >= r.start && e.date <= r.end;

/** Which entries count toward a metric given an optional activity filter. */
function matches(e, activity) {
  return !activity || activity === 'any' || activityKey(e) === activity;
}

export function metricValue(entries, metric, range, { activity, exercise, stepsActive = 10000 } = {}) {
  const list = entries.filter((e) => inRange(e, range) && matches(e, activity));
  switch (metric) {
    case 'sets': {
      const key = normEx(exercise); // blank = all exercises
      return sum(list.filter((e) => e.type === 'gym' && (!key || normEx(e.exercise) === key)), 'sets');
    }
    case 'km': return sum(list, 'distance');
    case 'steps': return sum(list.filter((e) => e.type === 'steps'), 'steps');
    case 'duration': return sum(list, 'duration');
    case 'calories': return sum(list, 'calories');
    case 'gymDays': return new Set(list.filter((e) => e.type === 'gym').map((e) => e.date)).size;
    case 'activeDays': return activeDates(list, stepsActive).size;
    default: return 0;
  }
}
function sum(list, field) {
  return list.reduce((a, e) => a + (Number(e[field]) || 0), 0);
}

/** Progress for a goal in the period containing `ref`. */
export function goalProgress(goal, entries, ref, opts = {}) {
  const range = periodRange(goal.period, ref);
  const done = metricValue(entries, goal.metric, range, {
    ...opts, activity: goal.activity, exercise: goal.metric === 'sets' ? goal.exercise : undefined,
  });
  const target = Number(goal.target) || 0;
  return {
    range, done, target,
    remaining: Math.max(0, target - done),
    pct: target > 0 ? Math.min(1, done / target) : 0,
    met: target > 0 && done >= target,
  };
}

/** A day is active if it has any gym/walk/run/custom entry, or steps >= threshold. */
export function activeDates(entries, stepsActive = 10000) {
  const set = new Set();
  for (const e of entries) {
    if (e.type === 'steps') { if ((e.steps || 0) >= stepsActive) set.add(e.date); }
    else set.add(e.date);
  }
  return set;
}

/** Current streak counts back from today (or yesterday if today isn't logged yet). */
export function streaks(active, today) {
  let current = 0;
  let d = active.has(today) ? today : addDays(today, -1);
  while (active.has(d)) { current++; d = addDays(d, -1); }
  const sorted = [...active].sort();
  let longest = 0, run = 0, prev = null;
  for (const s of sorted) {
    run = prev && daysBetween(prev, s) === 1 ? run + 1 : 1;
    longest = Math.max(longest, run);
    prev = s;
  }
  return { current, longest };
}

export function filterEntries(entries, { from, to, activity, exercise } = {}) {
  return entries.filter((e) =>
    (!from || e.date >= from) && (!to || e.date <= to) &&
    matches(e, activity) &&
    (!exercise || (e.type === 'gym' && normEx(e.exercise) === normEx(exercise))));
}
/** Exercise-name key: ignores capitals and extra spaces ("  Bench   PRESS " = "bench press"). */
export const normEx = (s) => String(s ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
/** Tidy a typed name for display/storage: trim and collapse inner spaces, keep capitals. */
export const tidyName = (s) => String(s ?? '').trim().replace(/\s+/g, ' ');

/** Per-day totals for a field between from..to (inclusive), zero-filled. */
export function dailyTotals(entries, field, from, to) {
  const map = new Map();
  for (const e of entries) if (e[field] != null) map.set(e.date, (map.get(e.date) || 0) + Number(e[field]));
  const out = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push({ date: d, value: map.get(d) || 0 });
  return out;
}
/** Group daily points into Mon-start weeks when the range is long. */
export function bucket(points, mode) {
  if (mode === 'day') return points.map((p) => ({ ...p, label: p.date }));
  const map = new Map();
  for (const p of points) {
    const k = mode === 'week' ? startOfWeek(p.date) : startOfMonth(p.date);
    map.set(k, (map.get(k) || 0) + p.value);
  }
  return [...map].map(([date, value]) => ({ date, value }));
}
export function bucketMode(from, to) {
  const n = daysBetween(from, to) + 1;
  return n <= 45 ? 'day' : n <= 370 ? 'week' : 'month';
}

/** Latest value for each body field across dated records. */
export function latestBody(records) {
  const sorted = [...records].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : (b.createdAt || 0) - (a.createdAt || 0)));
  const out = { weight: null, m: {} };
  for (const r of sorted) {
    if (out.weight == null && r.weight != null) out.weight = { value: r.weight, date: r.date };
    for (const [k, v] of Object.entries(r.m || {})) {
      if (v != null && out.m[k] == null) out.m[k] = { value: v, date: r.date };
    }
  }
  return out;
}

// ---------- CSV ----------
function csvCell(v) {
  if (v == null) return '';
  let s = String(v);
  // Neutralise spreadsheet formula injection in free-text fields.
  if (typeof v === 'string' && /^[=+\-@\t]/.test(s)) s = "'" + s;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
export function toCSV(rows, columns) {
  const head = columns.map((c) => csvCell(c.label)).join(',');
  const body = rows.map((r) => columns.map((c) => csvCell(typeof c.get === 'function' ? c.get(r) : r[c.key])).join(','));
  return [head, ...body].join('\r\n');
}

// ---------- period summary for the Home dashboard ----------
/**
 * Everything logged in a date range, grouped by category:
 * gym (sets by muscle group), cardio (per activity: km, minutes, kcal), steps, active days.
 */
export function periodSummary(entries, range, { stepsActive = 10000 } = {}) {
  const list = entries.filter((e) => inRange(e, range));
  const gym = { sets: 0, days: new Set(), exercises: new Set(), byGroup: new Map() };
  const cardio = { km: 0, min: 0, kcal: 0, sessions: 0, byActivity: new Map() };
  const steps = { total: 0, days: 0, hit: 0 };
  for (const e of list) {
    if (e.type === 'gym') {
      const n = Array.isArray(e.setList) ? e.setList.length : Number(e.sets) || 0;
      gym.sets += n; gym.days.add(e.date); gym.exercises.add(e.exerciseId || e.exercise);
      const g = e.groupId || '';
      gym.byGroup.set(g, (gym.byGroup.get(g) || 0) + n);
    } else if (e.type === 'steps') {
      steps.total += e.steps || 0; steps.days++; if ((e.steps || 0) >= stepsActive) steps.hit++;
    } else {
      const k = activityKey(e);
      const a = cardio.byActivity.get(k) || { key: k, entry: e, km: 0, min: 0, kcal: 0, n: 0 };
      a.km += e.distance || 0; a.min += e.duration || 0; a.kcal += e.calories || 0; a.n++;
      cardio.byActivity.set(k, a);
      cardio.km += e.distance || 0; cardio.min += e.duration || 0; cardio.kcal += e.calories || 0; cardio.sessions++;
    }
  }
  return { gym, cardio, steps, active: activeDates(list, stepsActive) };
}
/** The same stretch of the previous period (e.g. Mon–Wed last week when today is Wed). */
export function previousRange(period, range, today) {
  const end = today < range.end ? today : range.end;
  const len = daysBetween(range.start, end);
  const start = period === 'daily' ? addDays(range.start, -1) : period === 'weekly' ? addDays(range.start, -7) : addMonthsStr(range.start, -1);
  return { start, end: addDays(start, len) };
}
function addMonthsStr(s, n) {
  const [y, m] = s.split('-').map(Number);
  const d = new Date(y, m - 1 + n, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
}

// Pure strength / planning logic (no DOM) — unit-tested in Node.
// Exercise library, weight units, PRs, set matching, goal targets, goal versions,
// weekly schedule + single-date plans, day status, and the v2 -> v3 data upgrade.
import { addDays, fmtNum } from './util.js';
import { normEx, tidyName, metricValue, inRange } from './calc.js';

// ---------- weight units ----------
// kg: weight in kg (null = bodyweight). plates: total plates selected on the stack.
// stack: full stack, w = extra plates added on top (0 = just the stack).
// minus: full stack, w = plates taken OFF (0 = full stack) — fewer plates off = heavier.
// Values in different units are NEVER converted or compared.
export const UNITS = {
  kg: { label: 'kg', field: 'Weight (kg)' },
  plates: { label: 'Plates (total in stack)', field: 'Plates' },
  stack: { label: 'Full stack + extra plates', field: 'Extra plates' },
  minus: { label: 'Full stack − plates', field: 'Plates removed', lower: true },
};
export const STACK_UNITS = ['stack', 'minus'];
export const unitOf = (e) => e?.unit || 'kg';

export function fmtW(unit, w) {
  if (unit === 'stack') return w ? `Stack +${fmtNum(w, 1)}` : 'Stack';
  if (unit === 'minus') return w ? `Stack −${fmtNum(w, 1)}` : 'Stack';
  if (w == null) return unit === 'kg' ? 'bodyweight' : '–';
  if (unit === 'plates') return `${fmtNum(w, 1)} plate${w === 1 ? '' : 's'}`;
  return `${fmtNum(w, 2)} kg`;
}
export const fmtSet = (unit, s) => `${s.reps} × ${fmtW(unit, s.w)}`;

/** Sets of a gym entry as [{reps, w}] (handles entries written before v3). */
export function setsOf(e) {
  if (Array.isArray(e.setList)) return e.setList;
  const n = Number(e.sets) || 0;
  return Array.from({ length: n }, () => ({ reps: e.reps ?? null, w: e.weight ?? null }));
}
const wv = (w) => (w == null ? 0 : Number(w));
/** How heavy a weight is within ONE unit (for "full stack − plates", fewer plates off is heavier). */
export const heavy = (unit, w) => (unit === 'minus' ? -wv(w) : wv(w));
/** Heavier wins; at equal weight more reps wins. Both sets must be in the same unit. */
export const beats = (a, b, unit) => heavy(unit, a.w) > heavy(unit, b.w) || (heavy(unit, a.w) === heavy(unit, b.w) && (a.reps || 0) > (b.reps || 0));

/** Compact description of an entry's sets: "3 × 8 × 60 kg" or "8 × 60 kg, 6 × 62.5 kg". */
export function fmtSets(unit, sets) {
  if (!sets.length) return '';
  const same = sets.every((s) => s.reps === sets[0].reps && wv(s.w) === wv(sets[0].w) && (s.w == null) === (sets[0].w == null));
  if (same) return `${sets.length} × ${fmtSet(unit, sets[0])}`;
  return sets.map((s) => fmtSet(unit, s)).join(', ');
}

// ---------- PRs ----------
/**
 * PR for one exercise in one unit: heaviest weight, then most reps at that weight.
 * A manual PR {w, reps, date, setAt} stands until a LATER log (date after it, or same
 * date but saved after it) beats it.
 */
export function computePR(entries, exerciseId, unit, manual) {
  let best = null;
  for (const e of entries) {
    if (e.type !== 'gym' || e.exerciseId !== exerciseId || unitOf(e) !== unit) continue;
    for (const s of setsOf(e)) {
      if (!(s.reps > 0)) continue;
      const c = { w: s.w ?? null, reps: s.reps, date: e.date, entryId: e.id, at: e.createdAt || 0 };
      if (manual && !(c.date > manual.date || (c.date === manual.date && c.at > (manual.setAt || 0)))) continue;
      if (!best || beats(c, best, unit)) best = c;
    }
  }
  if (manual && (!best || !beats(best, manual, unit))) return { w: manual.w ?? null, reps: manual.reps, date: manual.date, manual: true };
  return best;
}

// ---------- matching logged sets to target sets ----------
export const meets = (s, t, unit) => (t.reps == null || (s.reps || 0) >= t.reps) && (t.w == null || heavy(unit, s.w) >= heavy(unit, t.w));

/** Maximum matching: each target set needs its own logged set that is at or above it. */
export function matchSets(sets, targets, unit) {
  const owner = new Array(sets.length).fill(-1);
  const matchOf = new Array(targets.length).fill(-1);
  const tryT = (ti, seen) => {
    for (let si = 0; si < sets.length; si++) {
      if (seen[si] || !meets(sets[si], targets[ti], unit)) continue;
      seen[si] = true;
      if (owner[si] < 0 || tryT(owner[si], seen)) { owner[si] = ti; matchOf[ti] = si; return true; }
    }
    return false;
  };
  for (let ti = 0; ti < targets.length; ti++) tryT(ti, new Array(sets.length).fill(false));
  return matchOf.map((m) => m >= 0);
}

// ---------- targets (shared by recurring goals and day plans) ----------
// { metric:'sets', target, groupId? | exerciseId?, reps?, w?, unit?, list?:[{reps,w}] }
// { metric:'km'|'duration'|'steps'|'calories'|'gymDays'|'activeDays', target, activity? }
export const isDetailed = (t) => t.metric === 'sets' && !!t.exerciseId && (t.list?.length > 0 || t.reps != null || t.w != null);
export function targetSets(t) {
  if (t.list?.length) return t.list;
  return Array.from({ length: Number(t.target) || 0 }, () => ({ reps: t.reps ?? null, w: t.w ?? null }));
}

export function evalTarget(t, entries, range, { stepsActive = 10000 } = {}) {
  let done, target = Number(t.target) || 0, detail = null;
  if (t.metric === 'sets') {
    let gym = entries.filter((e) => e.type === 'gym' && inRange(e, range));
    if (t.exerciseId) gym = gym.filter((e) => e.exerciseId === t.exerciseId);
    else if (t.groupId) gym = gym.filter((e) => e.groupId === t.groupId);
    if (isDetailed(t)) {
      const targets = targetSets(t);
      const needsW = targets.some((x) => x.w != null);
      const sets = gym.filter((e) => !needsW || unitOf(e) === (t.unit || 'kg')).flatMap(setsOf);
      const ok = matchSets(sets, targets, t.unit || 'kg');
      done = ok.filter(Boolean).length; target = targets.length;
      detail = targets.map((x, i) => ({ ...x, done: ok[i] }));
    } else {
      done = gym.reduce((a, e) => a + setsOf(e).length, 0);
    }
  } else {
    done = metricValue(entries, t.metric, range, { activity: t.activity, stepsActive });
  }
  return { done, target, remaining: Math.max(0, target - done), met: target > 0 && done >= target, pct: target > 0 ? Math.min(1, done / target) : 0, detail };
}

// ---------- goal versions (so editing never rewrites history) ----------
export const goalActiveOn = (g, date) => (g.from || '0000-01-01') <= date && (!g.to || date <= g.to);
/**
 * Editing a goal: if it started before today the old version is closed yesterday and a new
 * version starts today. Returns {close, create, update} records to write.
 */
export function editGoalPlan(old, changes, today, newId) {
  const from = old.from || '0000-01-01';
  if (from >= today) return { update: { ...old, ...changes } };
  return {
    close: { ...old, to: addDays(today, -1) },
    create: { ...old, ...changes, id: newId, from: today, to: undefined, lineage: old.lineage || old.id, createdAt: undefined },
  };
}
export function deleteGoalPlan(old, today) {
  return (old.from || '0000-01-01') >= today ? { remove: old.id } : { close: { ...old, to: addDays(today, -1) } };
}

// ---------- day types, schedule and single-date plans ----------
export const DAY_TYPES = [
  { key: 'push', label: 'Push' }, { key: 'pull', label: 'Pull' }, { key: 'legs', label: 'Legs' },
  { key: 'upper', label: 'Upper' }, { key: 'lower', label: 'Lower' },
  { key: 'cardio', label: 'Cardio' }, { key: 'rest', label: 'Rest' },
];
/** A day can have several types (e.g. Chest + Triceps), stored joined with "+". */
export const splitType = (type) => (type ? String(type).split('+').filter(Boolean) : []);
export const joinTypes = (list) => [...new Set(list.filter(Boolean))].join('+') || null;
/** Colour family for a type (the first one for combined days): custom types (and older "Other gym" plans) share the "gym" colour. */
export const typeFamily = (type) => { const t = splitType(type)[0]; return ['push', 'pull', 'legs', 'upper', 'lower', 'cardio', 'rest'].includes(t) ? t : 'gym'; };
export function typeLabel(type, customTypes = [], groups = []) {
  if (!type) return '';
  const parts = splitType(type);
  if (parts.length > 1) return parts.map((p) => typeLabel(p, customTypes, groups)).join(' + ');
  if (type.startsWith('custom:')) return customTypes.find((c) => 'custom:' + c.id === type)?.name || 'Gym';
  if (type.startsWith('group:')) return groups.find((g) => 'group:' + g.id === type)?.name || 'Gym';
  if (type === 'gym') return 'Gym'; // older plans made with "Other gym", and unplanned gym days
  return DAY_TYPES.find((d) => d.key === type)?.label || type;
}
/** Short label for calendar cells. */
export const typeShort = (type, customTypes) => (type === 'gym' ? 'Gym' : typeLabel(type, customTypes));

export function weekdayIndex(date) { // Mon = 1 … Sun = 7
  const [y, m, d] = date.split('-').map(Number);
  return ((new Date(y, m - 1, d, 12).getDay() + 6) % 7) + 1;
}

/** Plan for a date: a single-date plan wins, else the schedule version in force that day. */
export function planFor(date, plans) {
  const o = plans.find((p) => p.kind === 'day' && p.date === date);
  if (o) return o.type ? { type: o.type, items: o.items || [], source: 'date', record: o } : null;
  const sched = scheduleOn(date, plans);
  const d = sched?.days?.[weekdayIndex(date)];
  return d?.type ? { type: d.type, items: d.items || [], source: 'schedule' } : null;
}
export function scheduleOn(date, plans) {
  return plans.filter((p) => p.kind === 'schedule' && p.from <= date).sort((a, b) => (a.from < b.from ? 1 : -1))[0] || null;
}
/** The schedule as of today (or the earliest future version). */
export function currentSchedule(plans, today) {
  return scheduleOn(today, plans) || plans.filter((p) => p.kind === 'schedule').sort((a, b) => (a.from < b.from ? -1 : 1))[0] || null;
}

/**
 * Status of a date: {type, status, items}. status: 'planned' | 'completed' | 'partial' | 'missed' | 'rest'.
 * Days without a plan but with gym logs count as completed "other gym" days. Null = nothing to show.
 */
export function dayStatus(date, today, plan, entries, opts = {}) {
  const hasGym = entries.some((e) => e.type === 'gym' && e.date === date);
  const hasCardio = entries.some((e) => e.date === date && e.type !== 'gym' && e.type !== 'steps');
  // Without targets, each day type counts as done when it was trained: cardio by any cardio, a muscle group by its sets, the rest by any gym log.
  const doneParts = splitType(plan?.type).map((t) => (t === 'cardio' ? hasCardio
    : t.startsWith('group:') ? entries.some((e) => e.type === 'gym' && e.date === date && e.groupId === t.slice(6)) : hasGym));
  const didIt = doneParts.length > 0 && doneParts.every(Boolean), didSome = doneParts.some(Boolean);
  if (!plan) return hasGym ? { type: 'gym', status: 'completed', items: [], planned: false } : null;
  if (plan.type === 'rest') return { type: 'rest', status: 'rest', items: [], planned: true };
  const range = { start: date, end: date };
  const items = plan.items.map((it) => ({ item: it, ...evalTarget(it, entries, range, opts) }));
  let status;
  if (date > today) status = 'planned';
  else if (!items.length) status = didIt ? 'completed' : didSome ? 'partial' : date < today ? 'missed' : 'planned';
  else if (items.every((i) => i.met)) status = 'completed';
  else if (items.some((i) => i.done > 0)) status = 'partial';
  else status = date < today ? 'missed' : 'planned';
  return { type: plan.type, status, items, planned: true };
}

// ---------- v2 -> v3 data upgrade ----------
export const DEFAULT_GROUPS = ['Chest', 'Back', 'Shoulders', 'Biceps', 'Triceps', 'Legs', 'Core']; // calves are part of Legs

/**
 * Upgrade data in place-safe way. Idempotent: running it on already-upgraded data changes nothing.
 * Returns { groups, exercises, entries, goals, changed: {store: [records to write]}, needed }.
 */
export function migrate(data, { uid }) {
  const groups = [...(data.groups || [])];
  const exercises = [...(data.exercises || [])];
  const changed = { groups: [], exercises: [], entries: [], goals: [] };
  if (!groups.length) {
    for (const [i, name] of DEFAULT_GROUPS.entries()) { const g = { id: uid(), name, order: i }; groups.push(g); changed.groups.push(g); }
  }
  let unassigned = groups.find((g) => g.unassigned);
  const unassignedId = () => {
    if (!unassigned) {
      unassigned = { id: uid(), name: 'Unassigned', order: 999, unassigned: true };
      groups.push(unassigned); changed.groups.push(unassigned);
    }
    return unassigned.id;
  };
  // Most-used spelling of each legacy name becomes the library name.
  const spell = new Map();
  for (const e of data.entries || []) {
    if (e.type !== 'gym' || e.exerciseId || !normEx(e.exercise)) continue;
    const k = normEx(e.exercise), n = tidyName(e.exercise);
    if (!spell.has(k)) spell.set(k, new Map());
    spell.get(k).set(n, (spell.get(k).get(n) || 0) + 1);
  }
  const byKey = new Map(exercises.map((x) => [normEx(x.name), x]));
  const ensureEx = (name) => {
    const k = normEx(name);
    if (byKey.has(k)) return byKey.get(k);
    const best = spell.has(k) ? [...spell.get(k)].sort((a, b) => b[1] - a[1])[0][0] : tidyName(name);
    const ex = { id: uid(), name: best, groupId: unassignedId(), unit: 'kg' };
    exercises.push(ex); byKey.set(k, ex); changed.exercises.push(ex);
    return ex;
  };

  const entries = (data.entries || []).map((e) => {
    if (e.type !== 'gym') return e;
    if (e.exerciseId && Array.isArray(e.setList)) return e;
    const ex = e.exerciseId ? exercises.find((x) => x.id === e.exerciseId) : ensureEx(e.exercise || 'Unnamed exercise');
    const setList = setsOf(e).map((s) => ({ reps: s.reps, w: s.w }));
    const up = { ...e, exerciseId: ex?.id ?? e.exerciseId, exercise: ex?.name ?? e.exercise, groupId: e.groupId ?? ex?.groupId, unit: e.unit || 'kg', setList, sets: setList.length };
    delete up.reps; delete up.weight;
    changed.entries.push(up);
    return up;
  });
  const goals = (data.goals || []).map((g) => {
    let up = g;
    if (!g.from) up = { ...up, from: '0000-01-01' };
    if (g.metric === 'sets' && g.exercise && !g.exerciseId) {
      up = { ...up, exerciseId: ensureEx(g.exercise).id };
      delete up.exercise;
    }
    if (up !== g) changed.goals.push(up);
    return up;
  });
  const needed = Object.values(changed).some((a) => a.length > 0);
  return { groups, exercises, entries, goals, changed, needed };
}

// ---------- duplicate repair ----------
/**
 * Merge muscle groups / exercises that share a name (ignoring capitals and spaces), e.g. after
 * merging a backup into a fresh install that already had the default groups. The copy with the
 * most history wins; every log, goal, plan, template and PR is pointed at it. Pure; idempotent.
 * Returns {needed, put: {store: [records]}, del: {store: [ids]}, data}.
 */
export function dedupeLibrary(data) {
  const entries = data.entries || [], goals = data.goals || [], plans = data.plans || [], templates = data.templates || [];
  const items = () => [...goals, ...plans.flatMap((p) => (p.kind === 'schedule' ? Object.values(p.days || {}).flatMap((d) => d?.items || []) : p.items || [])), ...templates.flatMap((t) => t.items || [])];
  const pick = (list, uses) => {
    const keyOf = (x) => (x.unassigned ? '\u0000unassigned' : normEx(x.name));
    const by = new Map();
    for (const x of list) { const k = keyOf(x); if (!by.has(k)) by.set(k, []); by.get(k).push(x); }
    const map = new Map();
    for (const same of by.values()) {
      if (same.length < 2) continue;
      const keep = [...same].sort((a, b) => uses(b.id) - uses(a.id) || (a.order ?? 0) - (b.order ?? 0) || (a.createdAt || 0) - (b.createdAt || 0))[0];
      for (const x of same) if (x !== keep) map.set(x.id, keep.id);
    }
    return map;
  };
  const its = items();
  const gUses = (id) => (data.exercises || []).filter((x) => x.groupId === id).length * 1000 + entries.filter((e) => e.groupId === id).length + its.filter((t) => t.groupId === id).length;
  const gMap = pick(data.groups || [], gUses);
  const xUses = (id) => entries.filter((e) => e.exerciseId === id).length * 1000 + its.filter((t) => t.exerciseId === id).length + (data.prs || []).filter((p) => p.exerciseId === id).length;
  const xMap = pick(data.exercises || [], xUses);
  return remapLibrary(data, gMap, xMap);
}

/** Calves become part of Legs: calf exercises, logs, goals, plans and templates move to Legs. */
export function mergeCalvesIntoLegs(data) {
  const live = (data.groups || []).filter((g) => !g.unassigned);
  const calves = live.filter((g) => normEx(g.name) === 'calves');
  const legs = live.find((g) => normEx(g.name) === 'legs');
  if (!calves.length) return remapLibrary(data, new Map(), new Map());
  if (!legs) { // no Legs group: rename Calves instead
    const [first, ...rest] = calves;
    const r = remapLibrary(data, new Map(rest.map((g) => [g.id, first.id])), new Map());
    const renamed = { ...first, name: 'Legs' };
    r.put.groups.push(renamed); r.data.groups = r.data.groups.map((g) => (g.id === first.id ? renamed : g)); r.needed = true;
    return r;
  }
  return remapLibrary(data, new Map(calves.map((g) => [g.id, legs.id])), new Map());
}

/** Point every reference at the kept group / exercise and drop the merged ones. Same-group set targets in one list are added together. */
export function remapLibrary(data, gMap, xMap) {
  const put = { groups: [], exercises: [], entries: [], goals: [], plans: [], templates: [], prs: [] };
  const del = { groups: [], exercises: [], prs: [] };
  const entries = data.entries || [], goals = data.goals || [], plans = data.plans || [], templates = data.templates || [];
  if (!gMap.size && !xMap.size) return { needed: false, put, del, data };

  const fix = (o) => {
    let n = o;
    if (o.groupId && gMap.has(o.groupId)) n = { ...n, groupId: gMap.get(o.groupId) };
    if (o.exerciseId && xMap.has(o.exerciseId)) n = { ...n, exerciseId: xMap.get(o.exerciseId) };
    return n;
  };
  const fixItems = (arr) => {
    let ch = false; const out = [];
    for (const t of arr || []) {
      const n = fix(t); if (n !== t) ch = true;
      const twin = n !== t && n.metric === 'sets' && !n.exerciseId && out.find((o) => o.metric === 'sets' && !o.exerciseId && o.groupId === n.groupId);
      if (twin) { out[out.indexOf(twin)] = { ...twin, target: (Number(twin.target) || 0) + (Number(n.target) || 0) }; continue; }
      out.push(n);
    }
    return [out, ch];
  };

  const groups = (data.groups || []).filter((g) => { if (gMap.has(g.id)) { del.groups.push(g.id); return false; } return true; });
  const exercises = (data.exercises || []).filter((x) => { if (xMap.has(x.id)) { del.exercises.push(x.id); return false; } return true; })
    .map((x) => { const n = fix(x); if (n !== x) put.exercises.push(n); return n; });
  const outEntries = entries.map((e) => { const n = fix(e); if (n !== e) put.entries.push(n); return n; });
  const outGoals = goals.map((g) => { const n = fix(g); if (n !== g) put.goals.push(n); return n; });
  // A plan/template whose day type is a merged muscle group follows it too.
  const fixPart = (t) => (t.startsWith('group:') && gMap.has(t.slice(6)) ? 'group:' + gMap.get(t.slice(6)) : t);
  const fixType = (t) => { if (typeof t !== 'string' || !t.includes('group:')) return t; const n = joinTypes(splitType(t).map(fixPart)); return n === t ? t : n; };
  const fixDay = (d) => { const [it, c] = fixItems(d.items); const ty = fixType(d.type); return c || ty !== d.type ? { ...d, items: it, type: ty } : d; };
  const outPlans = plans.map((p) => {
    if (p.kind === 'schedule') {
      let ch = false; const days = {};
      for (const [k, d] of Object.entries(p.days || {})) { if (!d) { days[k] = d; continue; } days[k] = fixDay(d); ch ||= days[k] !== d; }
      if (!ch) return p; const n = { ...p, days }; put.plans.push(n); return n;
    }
    const n = fixDay(p); if (n !== p) put.plans.push(n); return n;
  });
  const outTemplates = templates.map((t) => { const n = fixDay(t); if (n !== t) put.templates.push(n); return n; });
  // PRs are keyed "exerciseId:unit"; when two collide keep the one set most recently.
  const prBy = new Map();
  for (const p of data.prs || []) {
    const n = fix(p), id = `${n.exerciseId}:${n.unit}`;
    const cur = prBy.get(id);
    if (!cur || (n.setAt || 0) > (cur.setAt || 0)) prBy.set(id, n.id === id ? n : { ...n, id });
  }
  const prs = [...prBy.values()];
  const before = new Map((data.prs || []).map((p) => [p.id, JSON.stringify(p)]));
  for (const p of prs) if (before.get(p.id) !== JSON.stringify(p)) put.prs.push(p);
  for (const id of before.keys()) if (!prBy.has(id)) del.prs.push(id);
  return { needed: true, put, del, data: { ...data, groups, exercises, entries: outEntries, goals: outGoals, plans: outPlans, templates: outTemplates, prs } };
}

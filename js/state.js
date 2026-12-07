// In-memory mirror of IndexedDB, loaded once at start-up and kept in sync on every write.
import * as db from './db.js';
import { uid } from './util.js';
import { normEx, tidyName } from './calc.js';

export const DEFAULT_MEASUREMENTS = [
  { key: 'chest', label: 'Chest' },
  { key: 'waist', label: 'Waist' },
  { key: 'hips', label: 'Hips' },
  { key: 'arms', label: 'Arms' },
  { key: 'thighs', label: 'Thighs' },
];
const DEFAULT_SETTINGS = {
  theme: 'auto',            // auto | light | dark
  stepsActive: 10000,       // steps needed for a steps-only day to count as active
  measurements: DEFAULT_MEASUREMENTS,
  bodyGoals: { weight: null, m: {} },
};

export const state = { entries: [], types: [], goals: [], body: [], settings: { ...DEFAULT_SETTINGS } };

export async function load() {
  const [entries, types, goals, body, settingsRows] = await Promise.all(
    ['entries', 'types', 'goals', 'body', 'settings'].map((s) => db.all(s)));
  Object.assign(state, { entries, types, goals, body });
  state.settings = { ...DEFAULT_SETTINGS };
  for (const r of settingsRows) state.settings[r.key] = r.value;
}

export async function save(store, obj) {
  const now = Date.now();
  const rec = { ...obj, id: obj.id || uid(), createdAt: obj.createdAt || now, updatedAt: now };
  await db.put(store, rec);
  const list = state[store];
  const i = list.findIndex((x) => x.id === rec.id);
  if (i >= 0) list[i] = rec; else list.push(rec);
  return rec;
}

export async function remove(store, id) {
  await db.del(store, id);
  state[store] = state[store].filter((x) => x.id !== id);
}

export async function setSetting(key, value) {
  await db.setSetting(key, value);
  state.settings[key] = value;
}

/**
 * Exercise names, most recently used first, one per exercise (matched ignoring
 * capitals/extra spaces). Each is shown in its most-used spelling; ties go to the newest.
 */
export function exerciseNames() {
  const groups = new Map(); // key -> Map(spelling -> count), insertion order = recency
  const gym = state.entries.filter((e) => e.type === 'gym' && e.exercise).sort(byNewest);
  for (const e of gym) {
    const k = normEx(e.exercise);
    if (!k) continue;
    if (!groups.has(k)) groups.set(k, new Map());
    const g = groups.get(k), name = tidyName(e.exercise);
    g.set(name, (g.get(name) || 0) + 1);
  }
  return [...groups.values()].map((g) => [...g].reduce((best, cur) => (cur[1] > best[1] ? cur : best))[0]);
}

export const byNewest = (a, b) => (a.date === b.date ? (b.createdAt || 0) - (a.createdAt || 0) : a.date < b.date ? 1 : -1);

/** Build a backup object from the in-memory state (synchronous, so the share sheet keeps its user gesture). */
export function snapshot() {
  const settings = Object.entries(state.settings).map(([key, value]) => ({ key, value }));
  return {
    app: 'fittrack', schema: 1, exportedAt: new Date().toISOString(),
    data: { entries: state.entries, types: state.types, goals: state.goals, body: state.body, settings },
  };
}

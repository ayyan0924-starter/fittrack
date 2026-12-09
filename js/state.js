// In-memory mirror of IndexedDB, loaded once at start-up and kept in sync on every write.
import * as db from './db.js';
import { uid } from './util.js';
import { normEx } from './calc.js';
import { migrate, dedupeLibrary, mergeCalvesIntoLegs } from './strength.js';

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
  dayTypes: [],             // custom day types [{id, name}] (share the "other gym" colour)
};
const DATA_STORES = ['entries', 'types', 'goals', 'body', 'groups', 'exercises', 'templates', 'plans', 'prs'];

export const state = {
  entries: [], types: [], goals: [], body: [], groups: [], exercises: [], templates: [], plans: [], prs: [],
  settings: { ...DEFAULT_SETTINGS }, upgraded: null,
};

export async function load() {
  const rows = await Promise.all([...DATA_STORES, 'settings'].map((s) => db.all(s)));
  DATA_STORES.forEach((s, i) => { state[s] = rows[i]; });
  state.settings = { ...DEFAULT_SETTINGS };
  for (const r of rows[rows.length - 1]) state.settings[r.key] = r.value;
  state.repaired = null;
  await upgradeIfNeeded();
  await repairDuplicates();
  await foldCalves();
}

/** Calves are trained as part of Legs: fold any Calves group (e.g. from an older backup) into Legs. */
async function foldCalves() {
  const m = mergeCalvesIntoLegs(state);
  if (!m.needed) return;
  await db.saveSnapshot('Before moving Calves into Legs', backupData());
  await db.putMany(m.put);
  for (const [store, ids] of Object.entries(m.del)) for (const id of ids) await db.del(store, id);
  for (const k of ['groups', 'exercises', 'entries', 'goals', 'plans', 'templates', 'prs']) state[k] = m.data[k];
}

/**
 * Bring older data (v1/v2 app, or an old backup that was just imported) up to the v3 shape.
 * A full copy is saved on the device first. Safe to run on every start: it only writes what changed.
 */
async function upgradeIfNeeded() {
  const m = migrate(state, { uid });
  if (!m.needed) return;
  const legacy = m.changed.entries.length + m.changed.goals.length > 0;
  if (legacy) await db.saveSnapshot('Before upgrading to FitTrack v3', backupData());
  await db.putMany(m.changed);
  Object.assign(state, { groups: m.groups, exercises: m.exercises, entries: m.entries, goals: m.goals });
  if (legacy) state.upgraded = { exercises: m.changed.exercises.length, entries: m.changed.entries.length, goals: m.changed.goals.length };
}

/** Merge same-named muscle groups / exercises (e.g. after merging a backup into a fresh install). */
async function repairDuplicates() {
  const d = dedupeLibrary(state);
  if (!d.needed) return;
  await db.saveSnapshot('Before merging duplicate muscle groups / exercises', backupData());
  await db.putMany(d.put);
  for (const [store, ids] of Object.entries(d.del)) for (const id of ids) await db.del(store, id);
  for (const k of ['groups', 'exercises', 'entries', 'goals', 'plans', 'templates', 'prs']) state[k] = d.data[k];
  state.repaired = { groups: d.del.groups.length, exercises: d.del.exercises.length };
}

export async function save(store, obj) {
  const now = Date.now();
  const rec = { ...obj, id: obj.id || uid(), createdAt: obj.createdAt || now, updatedAt: now };
  for (const k of Object.keys(rec)) if (rec[k] === undefined) delete rec[k];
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

// ---------- library lookups ----------
export const groupById = (id) => state.groups.find((g) => g.id === id);
export const exerciseById = (id) => state.exercises.find((x) => x.id === id);
export const groupName = (id) => groupById(id)?.name || 'Deleted group';
/** Current name of an entry's exercise (falls back to the name saved on the entry). */
export const exerciseName = (e) => exerciseById(e.exerciseId)?.name || e.exercise || 'Exercise';
export const sortedGroups = () => [...state.groups].sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || a.name.localeCompare(b.name));
export const findExerciseByName = (name) => state.exercises.find((x) => normEx(x.name) === normEx(name));

/** Exercise names, most recently used first (used by the stats filter). */
export function exerciseNames() {
  const used = [...new Set(state.entries.filter((e) => e.type === 'gym').sort(byNewest).map((e) => e.exerciseId))];
  return used.map((id) => exerciseById(id)?.name).filter(Boolean);
}

export const byNewest = (a, b) => (a.date === b.date ? (b.createdAt || 0) - (a.createdAt || 0) : a.date < b.date ? 1 : -1);

function backupData() {
  const settings = Object.entries(state.settings).map(([key, value]) => ({ key, value }));
  const data = { settings };
  for (const s of DATA_STORES) data[s] = state[s];
  return data;
}
/** Build a backup object from the in-memory state (synchronous, so the share sheet keeps its user gesture). */
export function snapshot() {
  return { app: 'fittrack', schema: db.BACKUP_SCHEMA, exportedAt: new Date().toISOString(), data: backupData() };
}

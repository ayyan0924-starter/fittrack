// Unit tests for v3 strength/plan logic: node tests/strength.test.mjs
import assert from 'node:assert/strict';
import * as s from '../js/strength.js';
let n = 0; const t = (name, fn) => { fn(); n++; console.log('  ✓ ' + name); };
let next = 0; const uid = () => 'id' + (++next);

// ---------- migration ----------
const v2 = {
  entries: [
    { id: 'a', type: 'gym', date: '2026-12-01', exercise: 'Bench press', sets: 3, reps: 8, weight: 60, createdAt: 1 },
    { id: 'b', type: 'gym', date: '2026-12-02', exercise: 'bench  PRESS', sets: 2, reps: 5, weight: 70, createdAt: 2 },
    { id: 'c', type: 'gym', date: '2026-12-02', exercise: 'Bench press', sets: 1, reps: 10, createdAt: 3 },
    { id: 'd', type: 'gym', date: '2026-12-03', exercise: 'Pull-up', sets: 4, reps: 6, createdAt: 4 },
    { id: 'r', type: 'run', date: '2026-12-03', distance: 5, duration: 30 },
  ],
  goals: [
    { id: 'g1', period: 'daily', metric: 'steps', target: 10000 },
    { id: 'g2', period: 'weekly', metric: 'sets', target: 14, exercise: 'BENCH press' },
    { id: 'g3', period: 'monthly', metric: 'sets', target: 10, exercise: 'Overhead press' },
  ],
};
const m = s.migrate(v2, { uid });
t('migration: default muscle groups + Unassigned', () => {
  assert.deepEqual(m.groups.map((g) => g.name), [...s.DEFAULT_GROUPS, 'Unassigned']);
  assert.ok(m.groups.find((g) => g.name === 'Legs'));
});
t('migration: exercises merged ignoring case/spaces, most-used spelling, kg, Unassigned', () => {
  assert.deepEqual(m.exercises.map((x) => x.name).sort(), ['Bench press', 'Overhead press', 'Pull-up']);
  const un = m.groups.find((g) => g.unassigned).id;
  assert.ok(m.exercises.every((x) => x.unit === 'kg' && x.groupId === un));
});
t('migration: gym entries become set lists with identical totals', () => {
  const a = m.entries.find((e) => e.id === 'a');
  assert.deepEqual(a.setList, [{ reps: 8, w: 60 }, { reps: 8, w: 60 }, { reps: 8, w: 60 }]);
  assert.equal(a.sets, 3); assert.equal(a.reps, undefined); assert.equal(a.weight, undefined);
  assert.equal(m.entries.find((e) => e.id === 'c').setList[0].w, null); // bodyweight preserved
  const bench = m.exercises.find((x) => x.name === 'Bench press').id;
  assert.deepEqual(m.entries.filter((e) => e.exerciseId === bench).map((e) => e.id), ['a', 'b', 'c']);
  assert.equal(m.entries.find((e) => e.id === 'r'), v2.entries[4]); // non-gym untouched
  const before = v2.entries.filter((e) => e.type === 'gym').reduce((x, e) => x + e.sets, 0);
  assert.equal(m.entries.filter((e) => e.type === 'gym').reduce((x, e) => x + e.sets, 0), before);
});
t('migration: goals get a start date and exercise names become library links', () => {
  assert.ok(m.goals.every((g) => g.from === '0000-01-01'));
  const g2 = m.goals.find((g) => g.id === 'g2');
  assert.equal(g2.exerciseId, m.exercises.find((x) => x.name === 'Bench press').id); assert.equal(g2.exercise, undefined);
  assert.ok(m.exercises.find((x) => x.id === m.goals.find((g) => g.id === 'g3').exerciseId)); // goal-only exercise created
});
t('migration is idempotent and does not touch the input', () => {
  const again = s.migrate({ ...m }, { uid });
  assert.equal(again.needed, false);
  assert.equal(v2.entries[0].weight, 60);
});
t('migration of brand-new install only creates groups (no Unassigned)', () => {
  const fresh = s.migrate({ entries: [], goals: [] }, { uid });
  assert.equal(fresh.groups.length, 7); assert.ok(!fresh.groups.some((g) => g.name === 'Calves')); assert.ok(!fresh.groups.some((g) => g.unassigned));
});

// ---------- units & formatting ----------
t('unit formatting never mixes units', () => {
  assert.equal(s.fmtW('kg', 62.5), '62.5 kg'); assert.equal(s.fmtW('kg', null), 'bodyweight');
  assert.equal(s.fmtW('plates', 7), '7 plates'); assert.equal(s.fmtW('plates', 1), '1 plate');
  assert.equal(s.fmtW('stack', 0), 'Stack'); assert.equal(s.fmtW('stack', 2), 'Stack +2');
  assert.equal(s.fmtSets('kg', [{ reps: 8, w: 60 }, { reps: 8, w: 60 }]), '2 × 8 × 60 kg');
  assert.equal(s.fmtSets('plates', [{ reps: 10, w: 6 }, { reps: 8, w: 7 }]), '10 × 6 plates, 8 × 7 plates');
});

// ---------- PRs ----------
const G = (id, date, unit, sets, at) => ({ id, type: 'gym', date, exerciseId: 'X', unit, setList: sets, sets: sets.length, createdAt: at });
const logs = [
  G('1', '2026-11-01', 'kg', [{ reps: 8, w: 60 }, { reps: 5, w: 70 }], 1),
  G('2', '2026-11-05', 'kg', [{ reps: 7, w: 70 }, { reps: 12, w: 50 }], 2),
  G('3', '2026-11-06', 'plates', [{ reps: 10, w: 9 }], 3),
  G('4', '2026-11-07', 'stack', [{ reps: 6, w: 0 }, { reps: 4, w: 2 }], 4),
];
t('PR: heaviest weight, then most reps at that weight', () => {
  const pr = s.computePR(logs, 'X', 'kg');
  assert.deepEqual([pr.w, pr.reps, pr.date], [70, 7, '2026-11-05']);
});
t('PR: units are separate (plates 9 never compared with 70 kg)', () => {
  assert.equal(s.computePR(logs, 'X', 'plates').w, 9);
  assert.deepEqual([s.computePR(logs, 'X', 'stack').w, s.computePR(logs, 'X', 'stack').reps], [2, 4]);
  assert.equal(s.computePR(logs, 'X', 'kg').w, 70);
  assert.equal(s.computePR(logs, 'Y', 'kg'), null);
});
t('manual PR stays until a later log beats it', () => {
  const manual = { w: 65, reps: 3, date: '2026-11-10', setAt: 100 };
  assert.ok(s.computePR(logs, 'X', 'kg', manual).manual, 'lower manual PR wins over earlier heavier logs');
  const later = [...logs, G('5', '2026-11-12', 'kg', [{ reps: 2, w: 65 }], 200)];
  assert.ok(s.computePR(later, 'X', 'kg', manual).manual, 'later log that ties weight with fewer reps does not beat');
  const beat = [...later, G('6', '2026-11-13', 'kg', [{ reps: 4, w: 65 }], 300)];
  const pr = s.computePR(beat, 'X', 'kg', manual);
  assert.ok(!pr.manual); assert.deepEqual([pr.w, pr.reps], [65, 4]);
  const sameDayEarlier = [...logs, G('7', '2026-11-10', 'kg', [{ reps: 1, w: 100 }], 50)];
  assert.ok(s.computePR(sameDayEarlier, 'X', 'kg', manual).manual, 'same-date log saved before the edit does not count');
  const sameDayLater = [...logs, G('8', '2026-11-10', 'kg', [{ reps: 1, w: 100 }], 150)];
  assert.equal(s.computePR(sameDayLater, 'X', 'kg', manual).w, 100);
});

// ---------- matching ----------
t('matching: at-or-above target, each target needs its own set', () => {
  assert.deepEqual(s.matchSets([{ reps: 8, w: 60 }, { reps: 10, w: 65 }], [{ reps: 8, w: 60 }, { reps: 8, w: 60 }, { reps: 8, w: 60 }]), [true, true, false]);
  // greedy would fail here: heavy target must take the only heavy set
  assert.deepEqual(s.matchSets([{ reps: 5, w: 100 }, { reps: 8, w: 60 }], [{ reps: 5, w: 60 }, { reps: 5, w: 100 }]), [true, true]);
  assert.deepEqual(s.matchSets([{ reps: 7, w: 60 }], [{ reps: 8, w: null }]), [false]);
});
const E2 = [
  { id: 'e1', type: 'gym', date: '2026-12-07', exerciseId: 'B', groupId: 'chest', unit: 'kg', setList: [{ reps: 8, w: 60 }, { reps: 8, w: 60 }, { reps: 6, w: 60 }], sets: 3 },
  { id: 'e2', type: 'gym', date: '2026-12-07', exerciseId: 'F', groupId: 'chest', unit: 'plates', setList: [{ reps: 12, w: 5 }, { reps: 12, w: 5 }], sets: 2 },
  { id: 'e3', type: 'gym', date: '2026-12-08', exerciseId: 'S', groupId: 'legs', unit: 'kg', setList: [{ reps: 5, w: 100 }], sets: 1 },
  { id: 'c1', type: 'run', date: '2026-12-07', distance: 5, duration: 30, calories: 350 },
  { id: 'c2', type: 'walk', date: '2026-12-08', distance: 2, duration: 20, calories: 90 },
];
const day7 = { start: '2026-12-07', end: '2026-12-07' };
t('target: muscle-group sets include every exercise in the group', () => {
  const r = s.evalTarget({ metric: 'sets', groupId: 'chest', target: 6 }, E2, day7);
  assert.deepEqual([r.done, r.remaining, r.met], [5, 1, false]);
});
t('target: exercise sets × reps × weight (same for all sets)', () => {
  const r = s.evalTarget({ metric: 'sets', exerciseId: 'B', target: 3, reps: 8, w: 60, unit: 'kg' }, E2, day7);
  assert.deepEqual([r.done, r.target, r.remaining], [2, 3, 1]);
  assert.deepEqual(r.detail.map((d) => d.done), [true, true, false]);
});
t('target: set-by-set list', () => {
  const r = s.evalTarget({ metric: 'sets', exerciseId: 'B', unit: 'kg', list: [{ reps: 6, w: 60 }, { reps: 8, w: 60 }, { reps: 8, w: 65 }] }, E2, day7);
  assert.deepEqual(r.detail.map((d) => d.done), [true, true, false]); assert.equal(r.remaining, 1);
});
t('target: weight in plates only matched against plates sets', () => {
  const r = s.evalTarget({ metric: 'sets', exerciseId: 'F', target: 2, reps: 10, w: 5, unit: 'plates' }, E2, day7);
  assert.equal(r.done, 2);
  const wrong = s.evalTarget({ metric: 'sets', exerciseId: 'F', target: 2, reps: 10, w: 5, unit: 'kg' }, E2, day7);
  assert.equal(wrong.done, 0);
});
t('target: cardio calories / km / duration', () => {
  const wk = { start: '2026-12-07', end: '2026-12-13' };
  assert.equal(s.evalTarget({ metric: 'calories', target: 500 }, E2, wk).done, 440);
  assert.equal(s.evalTarget({ metric: 'calories', target: 500, activity: 'run' }, E2, wk).done, 350);
  assert.equal(s.evalTarget({ metric: 'km', target: 10 }, E2, wk).done, 7);
});

// ---------- goal versions ----------
t('editing an old goal closes it yesterday and starts a new version today', () => {
  const g = { id: 'g', period: 'daily', metric: 'steps', target: 8000, from: '0000-01-01' };
  const r = s.editGoalPlan(g, { target: 12000 }, '2026-12-08', 'g2');
  assert.equal(r.close.to, '2026-12-07'); assert.equal(r.create.from, '2026-12-08'); assert.equal(r.create.target, 12000);
  assert.equal(r.create.lineage, 'g');
  assert.ok(s.goalActiveOn(r.close, '2026-12-07') && !s.goalActiveOn(r.close, '2026-12-08'));
  assert.ok(s.goalActiveOn(r.create, '2026-12-08') && !s.goalActiveOn(r.create, '2026-12-07'));
  const fresh = { ...g, from: '2026-12-08' };
  assert.ok(s.editGoalPlan(fresh, { target: 1 }, '2026-12-08', 'x').update);
  assert.equal(s.deleteGoalPlan(g, '2026-12-08').close.to, '2026-12-07');
  assert.equal(s.deleteGoalPlan(fresh, '2026-12-08').remove, 'g');
});

// ---------- plans ----------
const plans = [
  { id: 's1', kind: 'schedule', from: '2026-11-01', days: { 1: { type: 'push', items: [{ metric: 'sets', groupId: 'chest', target: 6 }] }, 3: { type: 'legs', items: [] }, 7: { type: 'rest' } } },
  { id: 's2', kind: 'schedule', from: '2026-12-08', days: { 1: { type: 'pull', items: [] } } },
  { id: 'd1', kind: 'day', date: '2026-12-09', type: 'custom:c1', items: [] },
  { id: 'd2', kind: 'day', date: '2026-12-16', type: null },
];
t('plan: schedule version in force on each date; single-date plan wins', () => {
  assert.equal(s.weekdayIndex('2026-12-07'), 1); assert.equal(s.weekdayIndex('2026-12-13'), 7);
  assert.equal(s.planFor('2026-12-07', plans).type, 'push'); // Monday under old schedule
  assert.equal(s.planFor('2026-12-14', plans).type, 'pull'); // Monday under new schedule
  assert.equal(s.planFor('2026-12-09', plans).type, 'custom:c1');
  assert.equal(s.planFor('2026-12-16', plans), null); // single date cleared
  assert.equal(s.planFor('2026-10-05', plans), null); // before any schedule
  assert.equal(s.typeLabel('custom:c1', [{ id: 'c1', name: 'Upper' }]), 'Upper');
  assert.equal(s.typeFamily('custom:c1'), 'gym');
  assert.equal(s.typeFamily('cardio'), 'cardio'); assert.equal(s.typeLabel('cardio'), 'Cardio');
  assert.equal(s.typeLabel('gym'), 'Gym'); // older "Other gym" plans still read sensibly
  assert.ok(!s.DAY_TYPES.some((d) => d.key === 'gym'), 'Other gym replaced by Cardio');
});
t('day status: completed / partial / missed / planned / rest / unplanned gym', () => {
  const today = '2026-12-08';
  const P = (items, type = 'push') => ({ type, items });
  assert.equal(s.dayStatus('2026-12-07', today, P([{ metric: 'sets', groupId: 'chest', target: 5 }]), E2).status, 'completed');
  assert.equal(s.dayStatus('2026-12-07', today, P([{ metric: 'sets', groupId: 'chest', target: 6 }]), E2).status, 'partial');
  assert.equal(s.dayStatus('2026-12-06', today, P([{ metric: 'sets', groupId: 'chest', target: 6 }]), E2).status, 'missed');
  assert.equal(s.dayStatus('2026-12-08', today, P([{ metric: 'sets', groupId: 'chest', target: 6 }]), E2).status, 'planned');
  assert.equal(s.dayStatus('2026-12-20', today, P([]), E2).status, 'planned');
  assert.equal(s.dayStatus('2026-12-06', today, P([], 'rest'), E2).status, 'rest');
  const W = [{ type: 'walk', date: '2026-12-05', distance: 2 }, { type: 'gym', date: '2026-12-04', setList: [{}] }];
  assert.equal(s.dayStatus('2026-12-05', today, P([], 'cardio'), W).status, 'completed'); // a walk completes a cardio day
  assert.equal(s.dayStatus('2026-12-04', today, P([], 'cardio'), W).status, 'missed'); // gym alone does not
  assert.equal(s.dayStatus('2026-12-05', today, P([]), E2).status, 'missed');
  assert.deepEqual([s.dayStatus('2026-12-08', today, null, E2).type, s.dayStatus('2026-12-08', today, null, E2).status], ['gym', 'completed']);
  assert.equal(s.dayStatus('2026-12-05', today, null, E2), null);
});
t('full stack − plates: fewer plates removed is heavier (PRs, targets)', () => {
  assert.equal(s.fmtW('minus', 0), 'Stack'); assert.equal(s.fmtW('minus', 2), 'Stack −2');
  const E = [{ id: 'm1', type: 'gym', date: '2026-12-01', exerciseId: 'tp', unit: 'minus', setList: [{ reps: 12, w: 3 }, { reps: 10, w: 1 }, { reps: 15, w: 3 }], createdAt: 1 },
    { id: 'm2', type: 'gym', date: '2026-12-02', exerciseId: 'tp', unit: 'plates', setList: [{ reps: 20, w: 0 }], createdAt: 2 }];
  const pr = s.computePR(E, 'tp', 'minus');
  assert.deepEqual([pr.w, pr.reps], [1, 10]); // stack −1 beats stack −3, plates log ignored
  assert.ok(s.beats({ w: 0, reps: 1 }, { w: 1, reps: 20 }, 'minus'));
  assert.ok(!s.beats({ w: 0, reps: 1 }, { w: 1, reps: 20 }, 'plates'));
  const manual = { w: 2, reps: 8, date: '2026-12-03', setAt: 5 };
  assert.ok(s.computePR(E, 'tp', 'minus', manual).manual);
  // target "plates removed ≤ 2": −1 and −0 count, −3 doesn't
  assert.deepEqual(s.matchSets([{ reps: 10, w: 3 }, { reps: 10, w: 1 }], [{ reps: 10, w: 2 }, { reps: 10, w: 2 }], 'minus'), [true, false]);
  const r = s.evalTarget({ metric: 'sets', exerciseId: 'tp', unit: 'minus', target: 3, reps: 10, w: 3 }, E, { start: '2026-12-01', end: '2026-12-31' });
  assert.equal(r.done, 3);
  const r2 = s.evalTarget({ metric: 'sets', exerciseId: 'tp', unit: 'minus', target: 3, reps: 10, w: 1 }, E, { start: '2026-12-01', end: '2026-12-31' });
  assert.equal(r2.done, 1);
});
t('duplicate groups/exercises (merge into fresh install) are combined; history re-pointed', () => {
  const data = {
    groups: [{ id: 'gA', name: 'Chest', order: 0 }, { id: 'gB', name: 'chest ', order: 0 }, { id: 'gC', name: 'Back', order: 1 }, { id: 'gD', name: 'Back', order: 1 }],
    exercises: [{ id: 'x1', name: 'Bench Press', groupId: 'gB', unit: 'kg' }, { id: 'x2', name: 'bench press', groupId: 'gA', unit: 'kg' }],
    entries: [{ id: 'e1', type: 'gym', exerciseId: 'x1', groupId: 'gB', date: '2026-12-07', setList: [{ reps: 8, w: 60 }] },
      { id: 'e2', type: 'gym', exerciseId: 'x1', groupId: 'gB', date: '2026-12-07', setList: [{ reps: 8, w: 60 }] },
      { id: 'e3', type: 'gym', exerciseId: 'x2', groupId: 'gA', date: '2026-12-08', setList: [{ reps: 5, w: 80 }] }],
    goals: [{ id: 'g1', metric: 'sets', groupId: 'gA', target: 5 }],
    plans: [{ id: 'day:x', kind: 'day', items: [{ metric: 'sets', groupId: 'gD', target: 8 }] },
      { id: 'sched:x', kind: 'schedule', days: { 1: { type: 'push', items: [{ metric: 'sets', exerciseId: 'x2', target: 3 }] }, 2: null } }],
    templates: [{ id: 't1', name: 'Push', items: [{ metric: 'sets', groupId: 'gA', target: 4 }] }],
    prs: [{ id: 'x1:kg', exerciseId: 'x1', unit: 'kg', w: 70, reps: 5, setAt: 1 }, { id: 'x2:kg', exerciseId: 'x2', unit: 'kg', w: 90, reps: 1, setAt: 9 }],
  };
  const d = s.dedupeLibrary(data);
  assert.ok(d.needed);
  assert.deepEqual(d.data.groups.map((g) => g.id).sort(), ['gA', 'gD']); // the copies with more history win
  assert.deepEqual(d.data.exercises.map((x) => x.id), ['x1']);
  assert.ok(d.data.entries.every((e) => e.exerciseId === 'x1' && e.groupId === 'gA'));
  assert.equal(d.data.goals[0].groupId, 'gA');
  assert.equal(d.data.plans[0].items[0].groupId, 'gD');
  assert.equal(d.data.plans[1].days[1].items[0].exerciseId, 'x1');
  assert.equal(d.data.templates[0].items[0].groupId, 'gA');
  assert.deepEqual(d.data.prs.map((p) => [p.id, p.w]), [['x1:kg', 90]]); // most recently set PR kept
  assert.deepEqual(d.del, { groups: ['gB', 'gC'], exercises: ['x2'], prs: ['x2:kg'] });
  assert.ok(!s.dedupeLibrary(d.data).needed, 'idempotent');
  assert.ok(!s.dedupeLibrary({ groups: [{ id: 'a', name: 'Chest' }], exercises: [] }).needed);
});
t('Calves fold into Legs: exercises, logs, goals, plans, templates; set targets added together', () => {
  const data = {
    groups: [{ id: 'legs', name: 'Legs' }, { id: 'calf', name: 'Calves' }, { id: 'chest', name: 'Chest' }],
    exercises: [{ id: 'cr', name: 'Calf Raise', groupId: 'calf' }],
    entries: [{ id: 'e', type: 'gym', date: '2026-12-01', exerciseId: 'cr', groupId: 'calf', setList: [{}] }],
    goals: [{ id: 'g', metric: 'sets', groupId: 'calf', target: 4 }],
    plans: [{ id: 'p', kind: 'day', date: '2026-12-01', type: 'group:calf', items: [{ metric: 'sets', groupId: 'legs', target: 8 }, { metric: 'sets', groupId: 'calf', target: 4 }] },
      { id: 's', kind: 'schedule', from: '2026-01-01', days: { 3: { type: 'legs', items: [{ metric: 'sets', groupId: 'calf', target: 3 }] } } }],
    templates: [{ id: 't', name: 'Legs', items: [{ metric: 'sets', groupId: 'calf', target: 5 }, { metric: 'sets', groupId: 'chest', target: 2 }] }],
    prs: [],
  };
  const m = s.mergeCalvesIntoLegs(data);
  assert.ok(m.needed); assert.deepEqual(m.del.groups, ['calf']);
  assert.deepEqual(m.data.groups.map((g) => g.name), ['Legs', 'Chest']);
  assert.equal(m.data.exercises[0].groupId, 'legs'); assert.equal(m.data.entries[0].groupId, 'legs'); assert.equal(m.data.goals[0].groupId, 'legs');
  assert.deepEqual(m.data.plans[0].items, [{ metric: 'sets', groupId: 'legs', target: 12 }]);
  assert.equal(m.data.plans[0].type, 'group:legs');
  assert.equal(m.data.plans[1].days[3].items[0].groupId, 'legs');
  assert.equal(m.data.templates[0].items.length, 2);
  assert.ok(!s.mergeCalvesIntoLegs(m.data).needed, 'idempotent');
  const solo = s.mergeCalvesIntoLegs({ groups: [{ id: 'calf', name: 'Calves' }], exercises: [], entries: [], goals: [], plans: [], templates: [], prs: [] });
  assert.deepEqual(solo.data.groups.map((g) => [g.id, g.name]), [['calf', 'Legs']]);
});
t('muscle-group day types: label and completion', () => {
  assert.equal(s.typeLabel('group:c', [], [{ id: 'c', name: 'Chest' }]), 'Chest'); assert.equal(s.typeFamily('group:c'), 'gym');
  const E = [{ type: 'gym', date: '2026-12-05', groupId: 'c', setList: [{}] }, { type: 'gym', date: '2026-12-04', groupId: 'b', setList: [{}] }];
  assert.equal(s.dayStatus('2026-12-05', '2026-12-08', { type: 'group:c', items: [] }, E).status, 'completed');
  assert.equal(s.dayStatus('2026-12-04', '2026-12-08', { type: 'group:c', items: [] }, E).status, 'missed'); // back work isn't a chest day
  // several types on one day
  assert.equal(s.typeLabel('group:c+cardio', [], [{ id: 'c', name: 'Chest' }]), 'Chest + Cardio');
  assert.equal(s.typeFamily('cardio+group:c'), 'cardio');
  assert.deepEqual(s.splitType('push+cardio'), ['push', 'cardio']); assert.equal(s.joinTypes(['push', 'push', 'cardio']), 'push+cardio');
  assert.equal(s.dayStatus('2026-12-05', '2026-12-08', { type: 'group:c+group:b', items: [] }, E).status, 'partial'); // chest yes, back no
  assert.equal(s.dayStatus('2026-12-05', '2026-12-08', { type: 'group:c+gym', items: [] }, E).status, 'completed');
  const m = s.remapLibrary({ groups: [], plans: [{ id: 'p', kind: 'day', type: 'group:old+cardio', items: [] }] }, new Map([['old', 'new']]), new Map());
  assert.equal(m.data.plans[0].type, 'group:new+cardio');
});
console.log(`\n${n} strength unit tests passed`);

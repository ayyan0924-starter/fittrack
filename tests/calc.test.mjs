// Unit tests for pure calculations: node tests/calc.test.mjs
import assert from 'node:assert/strict';
import * as c from '../js/calc.js';
import * as u from '../js/util.js';
let n = 0; const t = (name, fn) => { fn(); n++; console.log('  ✓ ' + name); };

t('week runs Monday–Sunday', () => {
  assert.deepEqual(c.periodRange('weekly', '2026-12-07'), { start: '2026-12-07', end: '2026-12-13' }); // Monday
  assert.deepEqual(c.periodRange('weekly', '2026-12-13'), { start: '2026-12-07', end: '2026-12-13' }); // Sunday
  assert.deepEqual(c.periodRange('weekly', '2027-01-01'), { start: '2026-12-28', end: '2027-01-03' });
});
t('month range handles Feb + leap year', () => {
  assert.deepEqual(c.periodRange('monthly', '2028-02-10'), { start: '2028-02-01', end: '2028-02-29' });
  assert.deepEqual(c.periodRange('daily', '2026-05-05'), { start: '2026-05-05', end: '2026-05-05' });
});
const E = [
  { type: 'gym', date: '2026-12-07', exercise: 'Squat', sets: 3, reps: 5, weight: 100 },
  { type: 'gym', date: '2026-12-07', exercise: 'Bench', sets: 4, reps: 8 },
  { type: 'gym', date: '2026-12-09', exercise: 'Squat', sets: 5, reps: 5 },
  { type: 'run', date: '2026-12-08', distance: 5, duration: 30 },
  { type: 'walk', date: '2026-12-10', distance: 2.5, duration: 40 },
  { type: 'custom', typeId: 'x', date: '2026-12-11', duration: 60, distance: 20 },
  { type: 'steps', date: '2026-12-12', steps: 12000 },
  { type: 'steps', date: '2026-12-13', steps: 3000 },
  { type: 'run', date: '2026-11-30', distance: 10, duration: 60 },
];
const week = c.periodRange('weekly', '2026-12-09');
t('metrics: sets / km / steps / gym days / duration', () => {
  assert.equal(c.metricValue(E, 'sets', week), 12);
  assert.equal(c.metricValue(E, 'km', week), 27.5);
  assert.equal(c.metricValue(E, 'km', week, { activity: 'run' }), 5);
  assert.equal(c.metricValue(E, 'km', week, { activity: 'custom:x' }), 20);
  assert.equal(c.metricValue(E, 'steps', week), 15000);
  assert.equal(c.metricValue(E, 'gymDays', week), 2);
  assert.equal(c.metricValue(E, 'duration', week), 130);
  assert.equal(c.metricValue(E, 'activeDays', week, { stepsActive: 10000 }), 6); // 13th has only 3000 steps
});
t('goal progress: done, remaining, capped pct', () => {
  const p = c.goalProgress({ period: 'weekly', metric: 'km', target: 20 }, E, '2026-12-09');
  assert.equal(p.done, 27.5); assert.equal(p.remaining, 0); assert.equal(p.pct, 1); assert.equal(p.met, true);
  const q = c.goalProgress({ period: 'daily', metric: 'sets', target: 10 }, E, '2026-12-07');
  assert.equal(q.done, 7); assert.equal(q.remaining, 3); assert.equal(q.met, false);
});
t('streaks: current tolerates today not yet logged; longest across gaps', () => {
  const a = c.activeDates(E, 10000);
  assert.deepEqual(c.streaks(a, '2026-12-13'), { current: 6, longest: 6 });
  assert.deepEqual(c.streaks(a, '2026-12-14'), { current: 0, longest: 6 });
  const b = new Set(['2026-01-01', '2026-01-02', '2026-01-03', '2026-01-10', '2026-01-11']);
  assert.deepEqual(c.streaks(b, '2026-01-12'), { current: 2, longest: 3 });
  assert.deepEqual(c.streaks(new Set(), '2026-01-12'), { current: 0, longest: 0 });
});
t('streak across a DST change and month end', () => {
  const s = new Set(); for (let d = '2026-03-25'; d <= '2026-04-03'; d = u.addDays(d, 1)) s.add(d);
  assert.equal(s.size, 10); assert.equal(c.streaks(s, '2026-04-03').current, 10);
});
t('filters: date range, activity, exercise (case-insensitive)', () => {
  assert.equal(c.filterEntries(E, { from: '2026-12-08', to: '2026-12-10' }).length, 3);
  assert.equal(c.filterEntries(E, { exercise: 'squat ' }).length, 2);
  assert.equal(c.filterEntries(E, { activity: 'steps' }).length, 2);
});
t('daily totals zero-fill and bucket by week/month', () => {
  const d = c.dailyTotals(E.filter((e) => e.type === 'gym'), 'sets', '2026-12-06', '2026-12-10');
  assert.deepEqual(d.map((p) => p.value), [0, 7, 0, 5, 0]);
  assert.deepEqual(c.bucket(d, 'week'), [{ date: '2026-11-30', value: 0 }, { date: '2026-12-07', value: 12 }]);
  assert.equal(c.bucketMode('2026-01-01', '2026-01-31'), 'day');
  assert.equal(c.bucketMode('2026-01-01', '2026-06-30'), 'week');
  assert.equal(c.bucketMode('2024-01-01', '2026-06-30'), 'month');
});
t('latest body values per field', () => {
  const r = [
    { date: '2026-01-01', weight: 80, m: { waist: 90, chest: 100 } },
    { date: '2026-02-01', weight: 78, m: { waist: 88 } },
    { date: '2026-01-15', m: { chest: 101 } },
  ];
  const l = c.latestBody(r);
  assert.equal(l.weight.value, 78); assert.equal(l.m.waist.value, 88); assert.equal(l.m.chest.value, 101);
});
t('CSV quoting and formula-injection guard', () => {
  const csv = c.toCSV([{ a: 'x,y', b: '=SUM(A1)', n: -5 }, { a: 'say "hi"', b: null, n: 2.5 }],
    [{ label: 'a', key: 'a' }, { label: 'b', key: 'b' }, { label: 'n', key: 'n' }]);
  assert.equal(csv, 'a,b,n\r\n"x,y",\'=SUM(A1),-5\r\n"say ""hi""",,2.5');
});
t('formatting helpers', () => {
  assert.equal(u.fmtDuration(30.5), '30m 30s');
  assert.equal(u.fmtDuration(75), '1h 15m');
  assert.equal(u.fmtPace(30, 5), '6:00 /km');
  assert.equal(u.fmtPace(31.99, 5), '6:24 /km');
  assert.equal(u.num('7,5'), 7.5); assert.equal(u.num(''), null); assert.equal(u.num('abc'), null);
});
console.log(`\n${n} unit tests passed`);

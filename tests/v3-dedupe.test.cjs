// Re-install scenario: a fresh install creates the default muscle groups, then a backup is MERGED
// in. Groups/exercises with the same name must be combined (each shown once), history kept.
const { setup, check, finish, day } = require('./helpers.cjs');
(async () => {
  const { page, url, errors, close } = await setup();
  await page.goto(url + '#/'); await page.waitForSelector('#calendar'); // fresh install → default groups
  const names = ['Chest', 'Back', 'Shoulders', 'Biceps', 'Triceps', 'Legs', 'Calves', 'Core'];
  const groups = names.map((n, i) => ({ id: 'old-' + n, name: n, order: i }));
  const backup = { app: 'fittrack', schema: 3, exportedAt: new Date().toISOString(), data: {
    settings: [], types: [], body: [], templates: [{ id: 't1', name: 'Push A', items: [{ metric: 'sets', groupId: 'old-Chest', target: 10 }] }],
    groups,
    exercises: [{ id: 'bp', name: 'Bench Press', groupId: 'old-Chest', unit: 'kg' }, { id: 'cr', name: 'Calf Raise', groupId: 'old-Calves', unit: 'kg' }],
    entries: [{ id: 'e1', type: 'gym', date: day(-1), exerciseId: 'bp', exercise: 'Bench Press', groupId: 'old-Chest', unit: 'kg', setList: [{ reps: 8, w: 60 }], sets: 1, createdAt: 1 }],
    goals: [{ id: 'g1', period: 'daily', metric: 'sets', groupId: 'old-Chest', target: 4, from: '0000-01-01' }],
    plans: [{ id: 'day:' + day(0), kind: 'day', date: day(0), type: 'pull', items: [{ metric: 'sets', groupId: 'old-Back', target: 8 }] }],
    prs: [],
  } };
  const st = () => page.evaluate(async () => { const s = (await import('./js/state.js')).state; return { groups: s.groups.map((g) => g.name), entries: s.entries.length, snaps: (await (await import('./js/db.js')).all('snapshots')).length }; });
  check((await st()).groups.length === 7 && !(await st()).groups.includes('Calves'), 'fresh install has the 7 default groups (no Calves)');
  await page.goto(url + '#/settings'); await page.waitForSelector('#import-file', { state: 'attached' });
  await page.setInputFiles('#import-file', { name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)) });
  await page.click('#import-merge'); await page.waitForTimeout(600);
  check(/duplicate groups\/exercises combined/.test(await page.textContent('#toast')), 'merge reports combined duplicates');
  const s = await st();
  check(s.groups.length === 7 && new Set(s.groups).size === 7 && !s.groups.includes('Calves'), `each group once after merge, Calves folded into Legs (${s.groups.join(', ')})`);
  const cr = await page.evaluate(async () => { const s = (await import('./js/state.js')).state; const x = s.exercises.find((e) => e.name === 'Calf Raise'); return s.groups.find((g) => g.id === x.groupId)?.name; });
  check(cr === 'Legs', 'Calf Raise now sits under Legs');
  check(s.entries === 1 && s.snaps >= 1, 'log kept; safety copy saved before combining');

  await page.goto(url + '#/goals'); await page.click('.segmented button[data-value=templates]'); await page.waitForSelector('.tpl-row');
  await page.click('#add-template'); await page.click('.sheet #add-item'); await page.waitForTimeout(300);
  const rows = await page.locator('.sheet-backdrop:last-child .group-pick').allTextContents();
  check(rows.length === 7 && new Set(rows).size === 7, 'template target picker lists each muscle group once');
  await page.goto(url + '#/settings'); await page.goto(url + '#/goals'); await page.waitForSelector('.tpl-row');
  check(/Chest sets 10 sets/.test(await page.textContent('.tpl-row')), 'template still points at Chest');
  await page.click('.segmented button[data-value=goals]'); await page.waitForSelector('.ring-card');
  check(await page.locator('.ring-card', { hasText: 'Chest sets' }).count() === 1, 'goal still points at Chest');
  await page.goto(url + '#/day/' + day(0)); await page.waitForSelector('#day-plan');
  check(/Back sets/.test(await page.textContent('#day-plan')), 'today’s plan still points at Back');
  await page.goto(url + '#/library'); await page.waitForSelector('[data-group]');
  check(await page.locator('[data-group]').count() === 7 && /Bench Press/.test(await page.textContent('#main')), 'library: 7 groups, exercise kept');
  finish(errors); await close();
})();

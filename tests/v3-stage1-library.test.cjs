// v3 stage 1: upgrade real v2 data in IndexedDB, exercise library, muscle groups, PRs.
const { check, finish, day, serveRoots, extractRelease, launch, importBackup, ROOT } = require('./helpers.cjs');
const SHOTS = process.env.SHOTS;
(async () => {
  const { srv, url, setRoot } = await serveRoots();
  const { browser, page, errors } = await launch();
  // ---- run the released v2 app with old-format data ----
  setRoot(extractRelease());
  await importBackup(page, url, {
    entries: [
      { id: 'a', type: 'gym', date: day(-3), exercise: 'Bench press', sets: 3, reps: 8, weight: 60, createdAt: 1 },
      { id: 'b', type: 'gym', date: day(-2), exercise: 'bench  PRESS', sets: 2, reps: 5, weight: 70, createdAt: 2 },
      { id: 'c', type: 'gym', date: day(-1), exercise: 'Pull-up', sets: 4, reps: 6, createdAt: 3 },
      { id: 'r', type: 'run', date: day(-1), distance: 5, duration: 30, createdAt: 4 },
    ],
    goals: [{ id: 'g1', period: 'weekly', metric: 'sets', target: 14, exercise: 'Bench Press' }],
    body: [{ id: 'w', date: day(-5), weight: 80, m: { waist: 90 } }],
  });
  await page.goto(url + '#/log'); await page.waitForSelector('.list-row');
  const oldRows = await page.locator('.list-row').count();

  // ---- deploy v3 working tree ----
  setRoot(ROOT);
  await page.goto(url + '#/library'); await page.reload(); await page.waitForSelector('#ex-search');
  check(/3 exercises added|2 exercises added/.test(await page.textContent('#toast')), 'upgrade notice shown: ' + await page.textContent('#toast'));
  const st = await page.evaluate(() => window.__fittrack.state);
  check(st.exercises.length === 2 && st.exercises.some((x) => x.name === 'Bench press'), 'old names merged into 2 library exercises');
  check(st.entries.filter((e) => e.type === 'gym').every((e) => e.exerciseId && Array.isArray(e.setList)), 'every old gym log linked to a library exercise with a set list');
  check(st.entries.filter((e) => e.type === 'gym').reduce((s, e) => s + e.sets, 0) === 9, 'total sets unchanged (9)');
  check(st.goals[0].exerciseId === st.exercises.find((x) => x.name === 'Bench press').id && st.goals[0].from, 'old exercise goal linked to library');
  check(st.body.length === 1 && st.entries.some((e) => e.type === 'run'), 'body records and cardio untouched');
  const snaps = await page.evaluate(() => new Promise((res) => { const r = indexedDB.open('fittrack'); r.onsuccess = () => { const q = r.result.transaction('snapshots').objectStore('snapshots').getAll(); q.onsuccess = () => res(q.result); }; }));
  check(snaps.length === 1 && snaps[0].data.entries.find((e) => e.id === 'a').weight === 60, 'pre-upgrade copy of old data saved on device');
  await page.reload(); await page.waitForSelector('#ex-search');
  const snaps2 = await page.evaluate(() => new Promise((res) => { const r = indexedDB.open('fittrack'); r.onsuccess = () => { const q = r.result.transaction('snapshots').objectStore('snapshots').getAll(); q.onsuccess = () => res(q.result.length); }; }));
  check(snaps2 === 1, 'upgrade runs once (no second copy on reload)');

  console.log('Assign groups');
  check(await page.locator('#assign-groups [data-ex]').count() === 2, 'Unassigned exercises listed for assignment');
  const chest = await page.evaluate(() => window.__fittrack.state.groups.find((g) => g.name === 'Chest').id);
  await page.selectOption('#assign-groups [data-ex] select >> nth=0', chest); await page.waitForTimeout(300);
  const back = await page.evaluate(() => window.__fittrack.state.groups.find((g) => g.name === 'Back').id);
  await page.selectOption('#assign-groups [data-ex] select >> nth=0', back); await page.waitForTimeout(300);
  check(await page.locator('#assign-groups').count() === 0, 'assignment card disappears when done');
  const st2 = await page.evaluate(() => window.__fittrack.state);
  const bench = st2.exercises.find((x) => x.name === 'Bench press');
  check(bench.groupId === chest && st2.entries.filter((e) => e.exerciseId === bench.id).every((e) => e.groupId === chest), 'assigning moves past logs to the group');
  check(await page.locator(`.card[data-group="${chest}"] .list-row`, { hasText: 'Bench press' }).count() === 1, 'Bench press listed under Chest');
  check(/PR 70 kg × 5/.test(await page.textContent(`[data-ex="${bench.id}"]`)), 'PR computed from logs (70 kg × 5)');
  check(await page.evaluate(() => window.__fittrack.state.groups.map((g) => g.name).join()).then((s) => s.includes('Legs') && !s.includes('Quads')), 'Legs is one group (quads/hamstrings/glutes)');

  console.log('Add / edit exercise');
  await page.click('#add-exercise'); await page.waitForSelector('.sheet [name=ex_name]');
  await page.fill('.sheet [name=ex_name]', '  bench   press '); await page.click('.sheet button[type=submit]');
  check(/already in your library/.test(await page.textContent('.sheet .form-error')), 'duplicate name (case/space-insensitive) rejected');
  await page.fill('.sheet [name=ex_name]', 'Leg press');
  const legs = await page.evaluate(() => window.__fittrack.state.groups.find((g) => g.name === 'Legs').id);
  await page.selectOption('.sheet [name=ex_group]', legs); await page.selectOption('.sheet [name=ex_unit]', 'plates');
  await page.click('.sheet button[type=submit]'); await page.waitForTimeout(300);
  check(await page.locator(`.card[data-group="${legs}"] .list-row`, { hasText: 'Leg press' }).count() === 1, 'new exercise under Legs with plates unit');
  check(/Plates \(total in stack\)/.test(await page.textContent(`.card[data-group="${legs}"]`)), 'unit shown');
  await page.click('#add-exercise'); await page.fill('.sheet [name=ex_name]', 'Lat pulldown');
  await page.selectOption('.sheet [name=ex_group]', back); await page.selectOption('.sheet [name=ex_unit]', 'stack');
  await page.click('.sheet button[type=submit]'); await page.waitForTimeout(300);

  console.log('Manual PR');
  await page.locator('.list-row', { hasText: 'Bench press' }).click(); await page.waitForSelector('#pr-box');
  await page.click('#edit-pr'); await page.fill('.sheet [name=pr_w] >> nth=-1', '72.5'); await page.fill('.sheet [name=pr_reps] >> nth=-1', '3');
  await page.locator('.sheet button[type=submit]').last().click(); await page.waitForTimeout(300);
  check(/72.5 kg × 3/.test(await page.textContent('#pr-box')) && /Set by you/.test(await page.textContent('#pr-box')), 'manual PR saved and shown');
  await page.click('#clear-pr'); await page.waitForTimeout(200);
  check(/70 kg × 5/.test(await page.textContent('#pr-box')), 'clearing manual PR returns to logs');

  console.log('Blocked deletes');
  await page.click('#delete-exercise'); await page.waitForTimeout(200);
  check(/has 2 logs/.test(await page.textContent('.sheet .form-error')), 'delete blocked for exercise with logs');
  await page.locator('.sheet [aria-label=Close]').click(); await page.waitForTimeout(250);
  await page.locator('.list-row', { hasText: 'Lat pulldown' }).click(); await page.waitForSelector('#delete-exercise');
  await page.click('#delete-exercise'); await page.waitForTimeout(300);
  check(await page.locator('.list-row', { hasText: 'Lat pulldown' }).count() === 0, 'exercise without logs can be deleted');

  console.log('Move exercise group (history choice)');
  await page.locator('.list-row', { hasText: 'Bench press' }).click(); await page.waitForSelector('.sheet [name=ex_group]');
  const sh = await page.evaluate(() => window.__fittrack.state.groups.find((g) => g.name === 'Shoulders').id);
  page.removeAllListeners('dialog'); page.once('dialog', (d) => d.dismiss()); // keep past history
  await page.selectOption('.sheet [name=ex_group]', sh); await page.click('.sheet button[type=submit]'); await page.waitForTimeout(400);
  page.on('dialog', (d) => d.accept());
  const st3 = await page.evaluate(() => window.__fittrack.state);
  check(st3.exercises.find((x) => x.name === 'Bench press').groupId === sh && st3.entries.filter((e) => e.exerciseId === bench.id).every((e) => e.groupId === chest), 'moving group without "move past logs" keeps history');

  console.log('Muscle groups');
  await page.click('#manage-groups'); await page.waitForSelector('.sheet .group-row');
  await page.fill('.sheet [name=new_group]', 'Forearms'); await page.click('.sheet button[type=submit]'); await page.waitForTimeout(250);
  check(await page.locator('.sheet .group-row').count() === 9, 'group added');
  const fore = page.locator('.sheet .group-row').last();
  await fore.locator('input').fill('Grip'); await fore.locator('input').dispatchEvent('change'); await page.waitForTimeout(250);
  check(await page.evaluate(() => window.__fittrack.state.groups.some((g) => g.name === 'Grip')), 'group renamed');
  await page.locator('.sheet .group-row').last().locator('[aria-label="Move up"]').click(); await page.waitForTimeout(250);
  const order = await page.locator('.sheet .group-row input').evaluateAll((els) => els.map((e) => e.value));
  check(order[7] === 'Grip' && order[8] === 'Core', 'group reordered');
  await page.locator('.sheet .group-row', { has: page.locator('input[value="Grip"]') }).locator('[aria-label^=Delete]').click(); await page.waitForTimeout(250);
  check(!(await page.evaluate(() => window.__fittrack.state.groups.some((g) => g.name === 'Grip'))), 'empty group deleted');
  await page.locator('.sheet .group-row').filter({ has: page.locator('input[value="Shoulders"]') }).locator('[aria-label^=Delete]').click();
  await page.waitForSelector('.sheet [name=move_to]');
  await page.selectOption('.sheet [name=move_to]', chest); await page.locator('.sheet button[type=submit]').last().click(); await page.waitForTimeout(400);
  const st4 = await page.evaluate(() => window.__fittrack.state);
  check(!st4.groups.some((g) => g.name === 'Shoulders') && st4.exercises.find((x) => x.name === 'Bench press').groupId === chest, 'deleting a group moves its exercises');

  console.log('Backups');
  await page.locator('.sheet [aria-label=Close]').last().click(); await page.waitForTimeout(250);
  await page.goto(url + '#/settings'); await page.waitForSelector('#export-json');
  const fs = require('fs');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#export-json')]);
  const b = JSON.parse(fs.readFileSync(await dl.path(), 'utf8'));
  check(b.schema === 3 && b.data.exercises.length === 3 && b.data.groups.length >= 8 && !b.data.snapshots, 'v3 backup contains library (no on-device copies)');
  await importBackup(page, url, { entries: [{ id: 'z', type: 'gym', date: day(0), exercise: 'Squat', sets: 5, reps: 5, weight: 100 }], goals: [] });
  const st5 = await page.evaluate(() => window.__fittrack.state);
  check(st5.exercises.some((x) => x.name === 'Squat') && st5.entries[0].setList?.length === 5, 'importing an old v1/v2 backup upgrades it too');
  await page.click('text=Delete all data').catch(() => {});
  if (SHOTS) { await importBackup(page, url, b.data); await page.goto(url + '#/library'); await page.waitForTimeout(300); await page.screenshot({ path: SHOTS + '/v3-library.png', fullPage: true }); }
  finish(errors); await browser.close(); srv.close();
})();

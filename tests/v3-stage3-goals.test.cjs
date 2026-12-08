// v3 stage 3: daily / weekly / monthly goals by muscle group, exercise (sets × reps × weight,
// uniform or set by set), cardio (km, duration, calories), steps; versioned edits keep history.
const { setup, check, finish, seed, day } = require('./helpers.cjs');
const fs = require('fs');
const SHOTS = process.env.SHOTS;
(async () => {
  const { page, url, errors, close } = await setup();
  await seed(page, url, {
    groups: [{ id: 'chest', name: 'Chest', order: 0 }, { id: 'legs', name: 'Legs', order: 1 }],
    exercises: [
      { id: 'bench', name: 'Bench press', groupId: 'chest', unit: 'kg' },
      { id: 'fly', name: 'Cable fly', groupId: 'chest', unit: 'stack' },
      { id: 'lp', name: 'Leg press', groupId: 'legs', unit: 'plates' },
    ],
    entries: [
      { id: 'b1', type: 'gym', date: day(0), exerciseId: 'bench', exercise: 'Bench press', groupId: 'chest', unit: 'kg', setList: [{ reps: 8, w: 60 }, { reps: 8, w: 60 }, { reps: 6, w: 60 }], sets: 3, createdAt: 1 },
      { id: 'f1', type: 'gym', date: day(0), exerciseId: 'fly', exercise: 'Cable fly', groupId: 'chest', unit: 'stack', setList: [{ reps: 12, w: 0 }], sets: 1, createdAt: 2 },
      { id: 'l1', type: 'gym', date: day(0), exerciseId: 'lp', exercise: 'Leg press', groupId: 'legs', unit: 'plates', setList: [{ reps: 12, w: 8 }, { reps: 12, w: 8 }, { reps: 12, w: 8 }], sets: 3, createdAt: 3 },
      { id: 'r1', type: 'run', date: day(0), distance: 5, duration: 30, calories: 300, createdAt: 4 },
      { id: 's1', type: 'steps', date: day(0), steps: 8000, createdAt: 5 },
    ],
    goals: [{ id: 'old', period: 'daily', metric: 'sets', groupId: 'chest', target: 5, from: '0000-01-01', createdAt: 1 }],
  });
  const goals = () => page.evaluate(async () => (await import('./js/state.js')).state.goals);
  await page.goto(url + '#/goals'); await page.waitForSelector('.ring-card');
  const card = (t) => page.locator('#main .ring-card', { hasText: t });
  const openNew = async () => { await page.click('#add-goal'); await page.waitForSelector('.sheet form'); };
  const submit = async () => { await page.locator('.sheet button[type=submit]').last().click(); await page.waitForTimeout(300); };
  const kind = (k) => page.selectOption('.sheet [name=t_kind]', k);
  const period = (p) => page.click(`.sheet .segmented button[data-value=${p}]`);
  const err = () => page.textContent('.sheet .form-error');

  console.log('Muscle-group goal counts sets from every exercise in the group');
  check(/Chest sets/.test(await card('Chest sets').textContent()) && /1 set to go/.test(await card('Chest sets').textContent()), 'existing Chest goal: 4 of 5 (bench 3 + fly 1)');
  await openNew(); await period('monthly'); await kind('group');
  await page.fill('.sheet [name=t_gsets_legs]', '10'); await submit();
  check(/7 sets to go/.test(await page.locator('[data-period=monthly] .ring-card', { hasText: 'Legs sets' }).textContent()), 'monthly Legs goal: 3 of 10');

  console.log('Exercise goal: sets × reps × weight (same for all sets)');
  await openNew(); await period('daily'); await kind('exercise');
  await page.fill('.sheet [name=t_target]', '3'); await submit();
  check(/Choose an exercise/.test(await err()), 'exercise required');
  await page.click('.sheet #t-pick-exercise'); await page.fill('.sheet [name=pick_search]', 'Bench');
  await page.locator('.sheet .list-row', { hasText: 'Bench press' }).click(); await page.waitForTimeout(200);
  await page.fill('.sheet [name=t_reps]', '8'); await page.fill('.sheet [name=t_w]', '60'); await submit();
  let c = card('3 × 8 × 60 kg');
  check(await c.count() === 1 && /1 set to go/.test(await c.textContent()), 'bench 3 × 8 × 60: the 6-rep set does not count (2 of 3)');
  check(await c.locator('.tick.on').count() === 2 && await c.locator('.tick').count() === 3, 'ticks ✓ ✓ ○');

  console.log('Exercise goal: set by set');
  await openNew(); await period('weekly'); await kind('exercise');
  await page.click('.sheet #t-pick-exercise'); await page.fill('.sheet [name=pick_search]', 'Bench');
  await page.locator('.sheet .list-row', { hasText: 'Bench press' }).last().click(); await page.waitForTimeout(200);
  await page.check('.sheet [name=t_perset]');
  await page.fill('.sheet [name=t_reps_0]', '8'); await page.fill('.sheet [name=t_w_0]', '60');
  check(await page.locator('.sheet [data-tset]').count() === 3, 'set-by-set starts with 3 rows');
  await page.click('.sheet #t-add-set'); await page.click('.sheet [aria-label="Remove target set 4"]');
  await page.fill('.sheet [name=t_reps_1]', '8'); await page.fill('.sheet [name=t_w_1]', '65');
  await page.fill('.sheet [name=t_reps_2]', '6');
  await submit();
  c = card('8 × 60 kg · 8 × 65 kg · 6 × any');
  check(await c.count() === 1, 'set-by-set target saved: 8 × 60 · 8 × 65 · 6 × any');
  check(/1 set to go/.test(await c.textContent()) && await c.locator('.tick.on').count() === 2, '8×60 and 6×any matched; 8×65 not (heavier than logged)');

  console.log('Units are never mixed');
  await openNew(); await period('daily'); await kind('exercise');
  await page.click('.sheet #t-pick-exercise'); await page.fill('.sheet [name=pick_search]', 'Leg');
  await page.locator('.sheet .list-row', { hasText: 'Leg press' }).click(); await page.waitForTimeout(200);
  check(/Plates/.test(await page.textContent('.sheet form')), 'plates exercise asks for plates, not kg');
  await page.fill('.sheet [name=t_target]', '3'); await page.fill('.sheet [name=t_reps]', '10'); await page.fill('.sheet [name=t_w]', '8'); await submit();
  c = card('3 × 10 × 8 plates');
  check(await c.count() === 1 && /Goal met/.test(await c.textContent()), 'leg press 3 × 10 × 8 plates met');

  console.log('Cardio + steps');
  await openNew(); await period('daily'); await kind('calories'); await page.fill('.sheet [name=t_target]', '250'); await submit();
  check(/Goal met/.test(await card('Calories').textContent()), 'daily calories 250: met with 300 kcal');
  await openNew(); await period('weekly'); await kind('km'); await page.fill('.sheet [name=t_target]', '12'); await submit();
  check(/7 km to go/.test(await card('Distance').textContent()), 'weekly 12 km: 7 km to go');
  await openNew(); await period('daily'); await kind('duration'); await page.fill('.sheet [name=t_target]', '45'); await submit();
  check(/15m to go|15 min to go/.test(await card('Duration').textContent()), 'daily 45 min: 15 min to go');
  await openNew(); await period('daily'); await kind('steps'); await page.fill('.sheet [name=t_target]', '10000'); await submit();
  check(/2,000 steps to go/.test(await card('Steps').textContent()), 'daily 10,000 steps: 2,000 to go');
  await openNew(); await period('daily'); await kind('gymDays'); await page.fill('.sheet [name=t_target]', '2'); await submit();
  check(/at most 1 day/.test(await err()), 'daily gym-days goal capped at 1');
  await page.keyboard.press('Escape'); await page.goto(url + '#/settings'); await page.goto(url + '#/goals'); await page.waitForSelector('.ring-card');

  console.log('Home shows the same goals');
  await page.goto(url + '#/'); await page.waitForSelector('#main .ring-card');
  check(await page.locator('#main .ring-card', { hasText: 'Chest sets' }).count() === 1, 'home rings use the same goals');
  check(/300/.test(await page.textContent('#main')) && /kcal/.test(await page.textContent('#main')), 'home tiles include calories');

  console.log('Editing an older goal keeps past history');
  await page.goto(url + '#/goals'); await page.waitForSelector('.ring-card');
  await card('Chest sets').click(); await page.waitForSelector('.sheet form');
  check(/Changes apply from today/.test(await page.textContent('.sheet')), 'explains changes apply from today');
  await page.fill('.sheet [name=t_target]', '6'); await submit();
  let g = await goals();
  const oldV = g.find((x) => x.id === 'old'), newV = g.find((x) => x.lineage === 'old');
  check(oldV && oldV.to === day(-1) && oldV.target === 5, 'old version closed yesterday with target 5');
  check(newV && newV.from === day(0) && newV.target === 6, 'new version from today with target 6');
  check(/2 sets to go/.test(await card('Chest sets').textContent()), 'today shows the new target (4 of 6)');
  const past = await page.evaluate(async (d) => (await import('./js/goals.js')).goalsOn(d).filter((x) => x.groupId === 'chest').map((x) => x.target), day(-1));
  check(past.length === 1 && past[0] === 5, 'yesterday still has the old Chest target (5)');

  console.log('Editing a goal made today changes it in place');
  const before = (await goals()).length;
  await card('Calories').click(); await page.waitForSelector('.sheet form');
  await page.fill('.sheet [name=t_target]', '400'); await submit();
  check((await goals()).length === before && /100 kcal to go/.test(await card('Calories').textContent()), 'same-day edit: no extra version');

  console.log('Delete');
  await card('Calories').click(); await page.waitForSelector('.sheet #delete-goal'); await page.click('.sheet #delete-goal'); await page.waitForTimeout(300);
  check((await goals()).length === before - 1 && await card('Calories').count() === 0, 'goal made today is removed completely');
  // A goal that existed before today is closed, not erased.
  await page.evaluate(async (from) => { const s = await import('./js/state.js'); await s.save('goals', { id: 'wk', period: 'weekly', metric: 'gymDays', target: 3, from }); }, day(-3));
  await page.goto(url + '#/settings'); await page.goto(url + '#/goals'); await page.waitForSelector('.ring-card');
  await card('Gym days').click(); await page.waitForSelector('.sheet #delete-goal'); await page.click('.sheet #delete-goal'); await page.waitForTimeout(300);
  g = await goals();
  check(g.find((x) => x.id === 'wk')?.to === day(-1) && await card('Gym days').count() === 0, 'older goal is ended yesterday (history kept), gone from today');
  if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: SHOTS + '/v3-goals.png', fullPage: true }); }

  console.log('Several muscle groups in one go');
  await openNew(); await period('daily');
  check(await page.inputValue('.sheet [name=t_kind]') === 'group', 'new goals start on “Muscle group — sets”');
  await submit();
  check(/Tick at least one/.test(await err()), 'needs at least one group');
  await page.check('.sheet [name=t_gpick_legs]'); await submit();
  check(/Legs: target sets/.test(await err()), 'ticked group needs its sets');
  await page.fill('.sheet [name=t_gsets_legs]', '12');
  await page.fill('.sheet [name=t_gsets_chest]', '8');
  check(await page.isChecked('.sheet [name=t_gpick_chest]'), 'typing sets ticks the group');
  await submit();
  check(/2 goals added/.test(await page.textContent('#toast')), 'one save adds 2 goals');
  const daily = page.locator('[data-period=daily] .ring-card');
  check(await daily.filter({ hasText: 'Legs sets' }).count() === 1 && /9 sets to go/.test(await daily.filter({ hasText: 'Legs sets' }).textContent()), 'daily Legs 12: 3 done, 9 to go');
  check(await daily.filter({ hasText: 'Chest sets' }).count() === 2, 'daily Chest 8 added next to the existing Chest goal');
  await daily.filter({ hasText: 'Legs sets' }).click(); await page.waitForSelector('.sheet [name=t_group]');
  check(await page.inputValue('.sheet [name=t_group]') === 'legs' && await page.locator('.sheet [name=t_gpick_chest]').count() === 0, 'editing one shows just its own group');
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);

  console.log('Empty state suggestions');
  await page.evaluate(async () => { const s = await import('./js/state.js'); for (const x of [...s.state.goals]) await s.remove('goals', x.id); });
  await page.goto(url + '#/settings'); await page.goto(url + '#/goals'); await page.waitForSelector('text=No goals yet');
  await page.click('text=Daily: 10,000 steps'); await page.waitForTimeout(300);
  check(/2,000 steps to go/.test(await card('Steps').textContent()), 'suggestion adds a working goal');

  await finish(errors); await close();
})();

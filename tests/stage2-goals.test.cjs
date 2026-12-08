// Stage 2: goals (daily / weekly Mon–Sun / monthly), targets, rings, edit/delete.
const { setup, check, finish, seed, day, weekStartOffset } = require('./helpers.cjs');
const SHOTS = process.env.SHOTS;
(async () => {
  const { page, url, errors, close } = await setup();
  const mon = weekStartOffset();
  await seed(page, url, {
    types: [{ id: 'sw', name: 'Swim', distance: true }],
    entries: [
      { id: 'a', type: 'gym', date: day(0), exercise: 'Squat', sets: 5, reps: 5, weight: 100 },
      { id: 'b', type: 'gym', date: day(0), exercise: 'Bench', sets: 3, reps: 8, weight: 60 },
      { id: 'c', type: 'gym', date: day(mon - 2), exercise: 'Row', sets: 4, reps: 10 }, // last week
      { id: 'd', type: 'run', date: day(0), distance: 5, duration: 30 },
      { id: 'e', type: 'walk', date: day(0), distance: 2, duration: 25 },
      { id: 'f', type: 'custom', typeId: 'sw', name: 'Swim', date: day(0), distance: 1, duration: 45 },
      { id: 'g', type: 'steps', date: day(0), steps: 6500 },
    ],
  });
  await page.goto(url + '#/goals'); await page.waitForSelector('.topbar');
  check(await page.locator('text=No goals yet').count() === 1, 'empty state with suggestions');
  await page.click('text=Daily: 10,000 steps');
  await page.waitForTimeout(200);
  const ring = (id) => page.locator(`.ring-card[data-goal]`).filter({ hasText: id });
  const daily = page.locator('.card[data-period=daily] .ring-card');
  check(await daily.count() === 1, 'suggested goal added under Daily');
  check(/6,500/.test(await daily.textContent()) && /3,500 steps to go/.test(await daily.textContent()), 'steps ring shows 6,500 done, 3,500 remaining');

  const addGoal = async (period, metric, target, activity) => {
    await page.click('#add-goal'); await page.waitForSelector('.sheet form');
    await page.click(`.sheet .segmented button[data-value=${period}]`);
    await page.selectOption('.sheet select[name=t_kind]', metric === 'sets' ? 'allsets' : metric);
    if (activity) await page.selectOption('.sheet select[name=t_activity]', activity);
    await page.fill('.sheet [name=t_target]', String(target));
    await page.click('.sheet button[type=submit]');
    await page.waitForTimeout(300);
  };
  // activity selector visibility
  await page.click('#add-goal'); await page.waitForSelector('.sheet form');
  await page.selectOption('.sheet select[name=t_kind]', 'allsets');
  check(await page.locator('.sheet select[name=t_activity]').count() === 0, 'no activity filter for sets');
  await page.selectOption('.sheet select[name=t_kind]', 'km');
  const opts = await page.locator('.sheet select[name=t_activity] option').allTextContents();
  check(opts.join() === 'All activities,Walk,Run,Swim', 'km goal can be limited to walk/run/custom distance types');
  await page.click('.sheet [aria-label=Close]'); await page.waitForTimeout(250);

  await addGoal('weekly', 'km', 20, 'run');
  const runRing = page.locator('.card[data-period=weekly] .ring-card', { hasText: 'Distance · Run' });
  check(/15 km to go/.test(await runRing.textContent()), 'weekly run km: 5 of 20 → 15 km to go');
  await addGoal('weekly', 'km', 5);
  check(/Goal met/.test(await page.locator('.card[data-period=weekly] .ring-card', { hasText: /^.*Distance(?! ·)/ }).last().textContent()), 'all-activity km (8 km) meets 5 km target');
  await addGoal('weekly', 'gymDays', 8);
  check(/at most 7 days/.test(await page.textContent('.sheet .form-error')), 'weekly gym days > 7 rejected');
  await page.fill('.sheet [name=t_target]', '3'); await page.click('.sheet button[type=submit]'); await page.waitForTimeout(300);
  const gd = await page.locator('.ring-card', { hasText: 'Gym days' }).textContent();
  check(/2 days to go/.test(gd), 'gym days counts only this week (1 of 3) — last week excluded');
  await addGoal('daily', 'sets', 10);
  check(/2 sets to go/.test(await page.locator('.card[data-period=daily] .ring-card', { hasText: 'Sets' }).textContent()), 'daily sets: 8 of 10 → 2 sets to go');
  await addGoal('monthly', 'duration', 120);
  const dur = await page.locator('.card[data-period=monthly] .ring-card').textContent();
  check(/100/.test(dur) && /20m to go/.test(dur), 'monthly duration 100 of 120 min → 20m to go');

  console.log('Edit / delete');
  await page.locator('.ring-card', { hasText: 'Distance · Run' }).click(); await page.waitForSelector('.sheet form');
  check(await page.inputValue('.sheet select[name=t_activity]') === 'run', 'edit sheet pre-fills activity');
  await page.fill('.sheet [name=t_target]', '4'); await page.click('.sheet button[type=submit]'); await page.waitForTimeout(300);
  check(/Goal met/.test(await page.locator('.ring-card', { hasText: 'Distance · Run' }).textContent()), 'edited target re-evaluates (5 ≥ 4 met)');
  const n = await page.locator('.ring-card').count();
  await page.locator('.ring-card', { hasText: 'Gym days' }).click(); await page.waitForSelector('.sheet form');
  await page.click('.sheet .btn.danger'); await page.waitForTimeout(300);
  check(await page.locator('.ring-card').count() === n - 1, 'goal deleted');
  await page.reload(); await page.waitForSelector('.ring-card');
  check(await page.locator('.ring-card').count() === n - 1, 'goals persist across reload');
  if (SHOTS) await page.screenshot({ path: SHOTS + '/stage2-goals.png', fullPage: true });
  finish(errors); await close();
})();

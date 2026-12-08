// Exercise-specific sets goals; old data/goals/backups still work.
const { setup, check, finish, seed, day, weekStartOffset } = require('./helpers.cjs');
const fs = require('fs');
const SHOTS = process.env.SHOTS;
(async () => {
  const { page, url, errors, close } = await setup();
  const mon = weekStartOffset();
  // A backup exactly as version 1 wrote it: goals have no "exercise" field.
  await seed(page, url, {
    entries: [
      { id: 'a', type: 'gym', date: day(0), exercise: 'Bench press', sets: 1, reps: 8, weight: 60, createdAt: 1 },
      { id: 'b', type: 'gym', date: day(0), exercise: 'bench  PRESS', sets: 1, reps: 8, weight: 60, createdAt: 2 },
      { id: 'c', type: 'gym', date: day(0), exercise: 'Squat', sets: 5, reps: 5, createdAt: 3 },
      { id: 'd', type: 'gym', date: day(mon - 1), exercise: 'Bench press', sets: 6, reps: 8, createdAt: 4 }, // last week
    ],
    goals: [{ id: 'old1', period: 'daily', metric: 'sets', target: 10, createdAt: 1 }],
  });
  await page.goto(url + '#/goals'); await page.waitForSelector('.ring-card');
  const card = (t) => page.locator('.ring-card', { hasText: t });
  check(await card('Sets').count() === 1 && /3 sets to go/.test(await card('Sets').textContent()), 'old all-exercise goal still works (7 of 10)');

  const openNew = async () => { await page.click('#add-goal'); await page.waitForSelector('.sheet form'); };
  const submit = async () => { await page.click('.sheet button[type=submit]'); await page.waitForTimeout(300); };

  console.log('Form');
  await openNew();
  await page.selectOption('.sheet select[name=metric]', 'km');
  check(await page.locator('.sheet [name=exercise]').count() === 0, 'no exercise field for non-sets goals');
  await page.selectOption('.sheet select[name=metric]', 'sets');
  check(await page.locator('.sheet [name=exercise]').count() === 1, 'exercise field shown for sets goals');
  const sugg = await page.locator('.sheet datalist#goal-ex-list option').evaluateAll((o) => o.map((x) => x.value));
  check(sugg.length === 2 && sugg.includes('Squat') && sugg.filter((s) => /bench/i.test(s)).length === 1, `suggestions from past entries, de-duplicated (${sugg.join(', ')})`);
  check(/Leave blank/.test(await page.textContent('.sheet .field-hint')), 'blank hint = all exercises');

  console.log('Daily: 3 sets of bench press');
  await page.click('.sheet .segmented button[data-value=daily]');
  await page.fill('.sheet [name=exercise]', '  bench   PRESS ');
  check(/ignoring capitals/.test(await page.locator('.sheet .field-hint').last().textContent()), 'typed name recognised as existing exercise');
  await page.fill('.sheet [name=target]', '3'); await submit();
  const bench = card('Sets · Bench press');
  check(await bench.count() === 1, 'goal titled with the name as spelled in past entries');
  const bt = await bench.textContent();
  check(/2of 3 sets/.test(bt.replace(/\s+/g, ' ').replace('2 of', '2of')) && /1 set to go/.test(bt), `ring shows 2 done of 3 and "1 set to go" (got: ${bt})`);

  console.log('Weekly: 14 sets, all exercises');
  await openNew();
  await page.click('.sheet .segmented button[data-value=weekly]');
  await page.selectOption('.sheet select[name=metric]', 'sets');
  await page.fill('.sheet [name=target]', '14'); await submit();
  const wk = page.locator('.card[data-period=weekly] .ring-card');
  check(/^Sets$/.test(await wk.locator('.ring-title').textContent()) && /7 sets to go/.test(await wk.textContent()), 'weekly all-exercise: 7 of 14 (last week excluded)');

  console.log('Monthly: unknown exercise');
  await openNew();
  await page.click('.sheet .segmented button[data-value=monthly]');
  await page.selectOption('.sheet select[name=metric]', 'sets');
  await page.fill('.sheet [name=exercise]', 'overhead press');
  check(/No past entries/.test(await page.locator('.sheet .field-hint').last().textContent()), 'warns that no entries match yet');
  await page.fill('.sheet [name=target]', '10'); await submit();
  const ohp = card('Sets · overhead press');
  check(await ohp.count() === 1 && /10 sets to go/.test(await ohp.textContent()), 'new-exercise goal starts at 0 of 10');

  console.log('Logging updates rings');
  await page.goto(url + '#/log'); await page.waitForSelector('[name=exercise]');
  await page.click('.segmented button[data-value=gym]');
  await page.fill('[name=exercise]', 'BENCH press'); await page.fill('[name=sets]', '1'); await page.fill('[name=reps]', '5');
  await page.click('form button[type=submit]'); await page.waitForTimeout(200);
  await page.fill('[name=exercise]', 'Overhead Press'); await page.fill('[name=sets]', '4'); await page.fill('[name=reps]', '5');
  await page.click('form button[type=submit]'); await page.waitForTimeout(200);
  await page.goto(url + '#/goals'); await page.waitForSelector('.ring-card');
  check(/Goal met/.test(await card('Sets · Bench press').textContent()), 'bench press goal met after logging "BENCH press"');
  check(/6 sets to go/.test(await card('Sets · overhead press').textContent()), 'overhead press: 4 of 10 → 6 to go');

  console.log('Home');
  await page.goto(url + '#/home'); await page.click('.segmented button[data-value=daily]');
  check(await page.locator('#progress .ring-card', { hasText: 'Bench press' }).count() === 1, 'exercise goal ring on Home');

  console.log('Edit');
  await page.goto(url + '#/goals'); await page.waitForSelector('.ring-card');
  await card('Sets · Bench press').click(); await page.waitForSelector('.sheet form');
  check(await page.inputValue('.sheet [name=exercise]') === 'Bench press', 'edit pre-fills exercise');
  await page.fill('.sheet [name=exercise]', ''); await submit();
  check(await card('Sets · Bench press').count() === 0 && await page.locator('.card[data-period=daily] .ring-title', { hasText: /^Sets$/ }).count() === 2, 'clearing exercise turns it into an all-exercise goal');
  await page.locator('.card[data-period=monthly] .ring-card').click(); await page.waitForSelector('.sheet form');
  await page.selectOption('.sheet select[name=metric]', 'gymDays'); await page.fill('.sheet [name=target]', '8'); await submit();
  check(/Gym days/.test(await page.locator('.card[data-period=monthly] .ring-title').textContent()), 'changing metric away from sets drops the exercise');

  console.log('Backup round-trip');
  await page.goto(url + '#/goals'); await page.waitForSelector('.ring-card');
  await page.click('#add-goal'); await page.waitForSelector('.sheet form');
  await page.selectOption('.sheet select[name=metric]', 'sets'); await page.fill('.sheet [name=exercise]', 'Squat');
  await page.fill('.sheet [name=target]', '20'); await submit();
  await page.goto(url + '#/settings'); await page.waitForSelector('#export-json');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#export-json')]);
  const backup = JSON.parse(fs.readFileSync(await dl.path(), 'utf8'));
  check(backup.data.goals.some((g) => g.exercise === 'Squat' && g.metric === 'sets'), 'backup contains the exercise goal');
  check(backup.data.goals.find((g) => g.metric === 'gymDays').exercise === undefined, 'non-sets goal stored without exercise');
  await page.click('text=Delete all data'); await page.waitForTimeout(300);
  await page.setInputFiles('#import-file', await dl.path()); await page.click('#import-replace'); await page.waitForTimeout(300);
  await page.goto(url + '#/goals'); await page.waitForSelector('.ring-card');
  check(/15 sets to go/.test(await card('Sets · Squat').textContent()), 'restored exercise goal works (5 of 20)');
  if (SHOTS) await page.screenshot({ path: SHOTS + '/stage5-goals.png' });
  finish(errors); await close();
})();

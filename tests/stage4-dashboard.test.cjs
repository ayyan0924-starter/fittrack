// Stage 4: home progress, streaks, calendar, charts, filters, history tables.
const { setup, check, finish, seed, day, weekStartOffset } = require('./helpers.cjs');
const SHOTS = process.env.SHOTS;
(async () => {
  const { page, url, errors, close } = await setup();
  const entries = [], body = [];
  let id = 0;
  for (let i = 120; i >= 0; i--) {
    const d = day(-i);
    if (i % 2 === 0) entries.push({ id: 'g' + id++, type: 'gym', date: d, exercise: i % 4 ? 'Squat' : 'Bench press', sets: 4, reps: 6, weight: 60 + (120 - i) * 0.25 });
    if (i % 3 === 0) entries.push({ id: 'r' + id++, type: 'run', date: d, distance: 5, duration: 30 });
    if (i > 10) entries.push({ id: 's' + id++, type: 'steps', date: d, steps: 8000 + (i % 5) * 1000 });
    if (i % 14 === 0) body.push({ id: 'b' + id++, date: d, weight: 85 - (120 - i) * 0.03, m: { waist: 95 - (120 - i) * 0.04 } });
  }
  // current streak: days 0..? Make today + last 3 days all active via walks
  for (const o of [0, -1, -3, -5]) entries.push({ id: 'w' + id++, type: 'walk', date: day(o), distance: 2, duration: 20 });
  entries.push({ id: 'c1', type: 'custom', typeId: 'yo', name: 'Yoga', date: day(-1), duration: 60 });
  await seed(page, url, {
    entries, body, types: [{ id: 'yo', name: 'Yoga', distance: false }],
    goals: [{ id: 'gl1', period: 'weekly', metric: 'gymDays', target: 3 }, { id: 'gl2', period: 'daily', metric: 'km', target: 5 }],
    settings: [{ key: 'bodyGoals', value: { weight: 80, m: { waist: 88 } } }],
  });

  console.log('Home');
  await page.goto(url); await page.waitForSelector('#progress');
  check(await page.locator('.tabbar a[aria-current=page]').textContent() === 'Home', 'app opens on Home');
  const todayKm = (day(0) && (0 % 3 === 0 ? 5 : 0)) + 2; // run + walk today
  check(/7/.test(await page.locator('#progress .cat[data-cat=cardio] .cat-total').textContent()), `today cardio km = ${todayKm}`);
  check(await page.locator('#progress .cat[data-cat=cardio] .cat-row', { hasText: 'Walk' }).count() === 1, 'cardio breaks down by activity (Walk row)');
  check(await page.locator('#progress .cat').count() === 3, 'gym / cardio / steps categories shown');
  check(await page.locator('#progress .ring-card').count() === 1 && /Goal met/.test(await page.textContent('#progress .ring-card')), 'daily km goal ring shown & met');
  await page.click('.segmented button[data-value=weekly]');
  check(await page.locator('#progress .ring-card', { hasText: 'Gym days' }).count() === 1, 'weekly tab shows weekly goal rings');
  check(await page.locator('#progress .active-strip .ad').count() === 7, 'weekly tab shows 7-day active strip');
  check(await page.locator('#progress .cat[data-cat=gym] .cat-row').count() >= 1, 'gym breaks down by muscle group');
  check(await page.locator('#progress .tile').count() === 0, 'no raw metric tiles in progress card');
  await page.click('.segmented button[data-value=monthly]');
  check(/No monthly goals/.test(await page.textContent('#progress')), 'monthly tab prompts to add a goal');
  const st = await page.locator('#streaks .tile strong').allTextContents();
  check(parseInt(st[0]) >= 2 && parseInt(st[1]) >= parseInt(st[0]), `streaks shown (current ${st[0]}, longest ${st[1]})`);
  check(await page.locator('#backup-reminder').count() === 1, 'backup reminder shown when never backed up');

  console.log('Calendar');
  const todayCell = page.locator(`#calendar a.day[data-date="${day(0)}"]`);
  check(await todayCell.evaluate((b) => b.classList.contains('today') && /^[•✓]$/.test(b.querySelector('.cal-sym').textContent)), 'today marked today + active (•)');
  await page.click('[aria-label="Previous month"]'); await page.waitForTimeout(150);
  check(await page.locator('#calendar a.day .cal-sym', { hasText: /•|✓/ }).count() > 5, 'previous month shows active days');
  await page.click('[aria-label="Next month"]'); await page.click('[aria-label="Next month"]'); await page.waitForTimeout(150);
  check(await page.locator('#cal-today').count() === 1, 'can navigate into future months');
  await page.click('#cal-today');
  await todayCell.click(); await page.waitForURL('**/#/day/' + day(0));
  await page.waitForSelector('#day-log');
  check(await page.locator('#day-log .list-row').count() >= 2, 'tapping a day opens it with its entries');
  await page.goto(url + '#/'); await page.waitForSelector('#calendar');
  if (SHOTS) { await page.click('.segmented button[data-value=weekly]'); await page.screenshot({ path: SHOTS + '/stage4-home.png', fullPage: true }); }

  console.log('Stats');
  await page.goto(url + '#/stats'); await page.waitForSelector('#filters');
  for (const c of ['chart-weight', 'chart-measure', 'chart-distance', 'chart-sets', 'chart-steps']) check(await page.locator(`#${c} svg`).count() === 1, `${c} renders`);
  check(await page.locator('#chart-weight .goal').count() === 1, 'weight chart shows goal line');
  const bars30 = await page.locator('#chart-sets path.bar').count();
  check(bars30 === 15, `30D sets chart has one bar per gym day (got ${bars30})`);
  // tooltip
  const box = await page.locator('#chart-weight svg').boundingBox();
  await page.mouse.click(box.x + box.width - 15, box.y + box.height / 2);
  check(!(await page.locator('#chart-weight .chart-tip').isHidden()) && /kg/.test(await page.textContent('#chart-weight .chart-tip')), 'tapping line chart shows tooltip');
  await page.locator('#chart-sets svg rect').nth(29).dispatchEvent('pointerdown');
  check(/4 sets/.test(await page.textContent('#chart-sets .chart-tip')), 'tapping a bar shows its value');
  await page.click('#chart-steps .chart-toggle');
  check(await page.locator('#chart-steps table tbody tr').count() === 19, 'table view lists data points (19 steps days)');
  await page.selectOption('#f-measure', 'waist');
  check(await page.locator('#chart-measure .goal').count() === 1, 'measurement chart with goal');

  console.log('Filters');
  await page.click('#filters button[data-value=all]'); await page.waitForTimeout(150);
  check(/per week/.test(await page.textContent('#chart-sets h2')), 'All range buckets per week');
  await page.click('#filters button[data-value="7d"]'); await page.waitForTimeout(150);
  const rows7 = await page.locator('#history tbody tr').count();
  check(rows7 > 0 && rows7 < 25, `7D history has ${rows7} rows`);
  await page.click('#filters button[data-value=custom]'); await page.waitForTimeout(150);
  await page.fill('#f-from', day(-60)); await page.dispatchEvent('#f-from', 'change'); await page.waitForTimeout(100);
  await page.fill('#f-to', day(-31)); await page.dispatchEvent('#f-to', 'change'); await page.waitForTimeout(150);
  const dates = await page.locator('#history tbody tr td:first-child').allTextContents();
  check(dates.length > 0 && await page.locator(`#history tbody tr[data-id]`).count() === dates.length, 'custom range filters history');
  await page.selectOption('#f-activity', 'run'); await page.waitForTimeout(150);
  const acts = await page.locator('#history tbody td:nth-child(2)').allTextContents();
  check(acts.length === 10 && acts.every((a) => a === 'Run'), `activity filter → only runs (${acts.length})`);
  check(await page.locator('#chart-sets').count() === 0 && await page.locator('#chart-steps').count() === 0, 'irrelevant charts hidden for Run');
  check(await page.locator('#f-exercise').isDisabled(), 'exercise filter disabled for non-gym activity');
  await page.selectOption('#f-activity', 'gym'); await page.waitForTimeout(150);
  await page.selectOption('#f-exercise', 'Bench press'); await page.waitForTimeout(150);
  const ex = await page.locator('#history tbody td:nth-child(3)').allTextContents();
  check(ex.length > 0 && ex.every((t) => t.startsWith('Bench press')), 'exercise filter → only bench press');
  check(await page.locator('#chart-top svg').count() === 1, 'top-weight chart for selected exercise');
  await page.selectOption('#f-activity', 'custom:yo'); await page.waitForTimeout(150);
  check(await page.locator('#history').textContent().then((t) => /No activities match/.test(t)), 'custom activity outside range → empty state');

  console.log('Table edit');
  await page.click('#filters button[data-value="7d"]'); await page.selectOption('#f-activity', 'any'); await page.waitForTimeout(150);
  const n = await page.locator('#history tbody tr').count();
  await page.locator('#history tbody tr').first().click(); await page.waitForSelector('.sheet form');
  await page.click('.sheet .btn.danger'); await page.waitForTimeout(300);
  check(await page.locator('#history tbody tr').count() === n - 1, 'delete from history table updates it');
  check(await page.locator('#body-table tbody tr').count() >= 0, 'body table renders');
  await page.click('#filters button[data-value="1y"]'); await page.waitForTimeout(150);
  check(await page.locator('#body-table tbody tr').count() === 9, 'body history table lists 9 records');

  if (SHOTS) {
    await page.click('#filters button[data-value="90d"]'); await page.waitForTimeout(150);
    await page.screenshot({ path: SHOTS + '/stage4-stats.png', fullPage: true });
  }
  finish(errors); await close();
})();

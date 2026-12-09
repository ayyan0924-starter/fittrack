// v3 stage 5: calendar (past + future, type colour AND label, planned/completed/partial/missed)
// and the day view (plan, goals as they were that day: target · done · remaining, log).
const { setup, check, finish, seed, day } = require('./helpers.cjs');
const fs = require('fs');
const SHOTS = process.env.SHOTS;
(async () => {
  const { page, url, errors, close } = await setup();
  const chest = (n) => ({ metric: 'sets', groupId: 'chest', target: n });
  const gym = (id, date, sets) => ({ id, type: 'gym', date, exerciseId: 'bench', exercise: 'Bench press', groupId: 'chest', unit: 'kg',
    setList: Array.from({ length: sets }, () => ({ reps: 8, w: 60 })), sets, createdAt: 1 });
  await seed(page, url, {
    groups: [{ id: 'chest', name: 'Chest', order: 0 }, { id: 'legs', name: 'Legs', order: 1 }],
    exercises: [{ id: 'bench', name: 'Bench press', groupId: 'chest', unit: 'kg' }],
    settings: [{ key: 'dayTypes', value: [{ id: 'up', name: 'Arms' }] }],
    plans: [
      { id: 'sched:a', kind: 'schedule', from: day(-60), days: { 1: { type: 'rest' }, 2: { type: 'rest' }, 3: { type: 'rest' }, 4: { type: 'rest' }, 5: { type: 'rest' }, 6: { type: 'rest' }, 7: { type: 'rest' } } },
      { id: 'day:1', kind: 'day', date: day(-1), type: 'push', items: [chest(6)] },
      { id: 'day:2', kind: 'day', date: day(-2), type: 'push', items: [chest(6)] },
      { id: 'day:3', kind: 'day', date: day(-3), type: 'pull', items: [{ metric: 'sets', groupId: 'legs', target: 5 }] },
      { id: 'day:5', kind: 'day', date: day(-5), type: null, items: [] },
      { id: 'day:+1', kind: 'day', date: day(1), type: 'legs', items: [{ metric: 'sets', groupId: 'legs', target: 9 }] },
      { id: 'day:+2', kind: 'day', date: day(2), type: 'custom:up', items: [] },
      { id: 'day:+3', kind: 'day', date: day(3), type: 'upper', items: [] },
      { id: 'day:+4', kind: 'day', date: day(4), type: 'lower', items: [] },
    ],
    entries: [gym('e1', day(-1), 6), gym('e2', day(-2), 3), gym('e5', day(-5), 2), { id: 'r', type: 'run', date: day(-1), distance: 4, duration: 25, createdAt: 2 }],
    goals: [
      { id: 'g1', period: 'daily', metric: 'sets', groupId: 'chest', target: 4, from: '0000-01-01', to: day(-2) },
      { id: 'g2', period: 'daily', metric: 'sets', groupId: 'chest', target: 8, from: day(-1), lineage: 'g1' },
      { id: 'g3', period: 'weekly', metric: 'km', target: 10, from: '0000-01-01' },
    ],
  });
  await page.goto(url + '#/'); await page.waitForSelector('#calendar');
  const month = (d) => d.slice(0, 7);
  const goMonth = async (d) => {
    for (let i = 0; i < 3; i++) {
      const cur = await page.locator('#calendar .cal a.day').first().getAttribute('data-date');
      if (month(cur) === month(d)) return;
      await page.click(`#calendar [aria-label="${month(d) < month(cur) ? 'Previous' : 'Next'} month"]`); await page.waitForTimeout(150);
    }
  };
  const cell = (d) => page.locator(`#calendar a.day[data-date="${d}"]`);
  const cellInfo = async (d) => { await goMonth(d); const c = cell(d); return { cls: await c.getAttribute('class'), type: await c.locator('.cal-type').textContent(), sym: await c.locator('.cal-sym').textContent(), aria: await c.getAttribute('aria-label') }; };

  console.log('Calendar: colour + label + status');
  let c = await cellInfo(day(-1));
  check(/t-push/.test(c.cls) && /s-completed/.test(c.cls) && c.type === 'Push' && c.sym === '✓' && /Push, Completed/.test(c.aria), `completed Push day (${c.cls})`);
  c = await cellInfo(day(-2));
  check(/s-partial/.test(c.cls) && c.sym === '◐' && /Partly done/.test(c.aria), 'partly done day ◐');
  c = await cellInfo(day(-3));
  check(/t-pull/.test(c.cls) && /s-missed/.test(c.cls) && c.type === 'Pull' && c.sym === '✕' && /Missed/.test(c.aria), 'missed Pull day ✕');
  c = await cellInfo(day(-4));
  check(/t-rest/.test(c.cls) && c.type === 'Rest', 'rest day (grey + “Rest”)');
  c = await cellInfo(day(-5));
  check(/t-gym/.test(c.cls) && c.type === 'Gym' && /Unplanned gym day/.test(c.aria), 'unplanned gym day shows as “Gym”');
  c = await cellInfo(day(1));
  check(/t-legs/.test(c.cls) && /s-planned/.test(c.cls) && c.type === 'Legs' && /Planned/.test(c.aria), 'future Legs day planned');
  c = await cellInfo(day(2));
  check(/t-gym/.test(c.cls) && c.type === 'Arms', 'custom day type: own name, shared gym colour');
  c = await cellInfo(day(3));
  check(/t-upper/.test(c.cls) && c.type === 'Upper' && /Upper, Planned/.test(c.aria), 'Upper day: own colour + label');
  c = await cellInfo(day(4));
  check(/t-lower/.test(c.cls) && c.type === 'Lower', 'Lower day: own colour + label');
  await goMonth(day(40)); check(await cell(day(40)).count() === 1, 'future months reachable');
  check(/Rest/.test(await cell(day(40)).textContent()), 'future dates show the weekly schedule');
  await goMonth(day(-45)); check(await cell(day(-45)).count() === 1, 'past months reachable');
  check(await page.locator('#cal-today').count() === 1, '“Back to this month” shown');
  await page.click('#cal-today');
  const colors = await page.evaluate(() => ['push', 'pull', 'legs', 'upper', 'lower', 'cardio', 'gym', 'rest'].map((t) => getComputedStyle(document.querySelector(`.cal-legend .t-${t}`)).getPropertyValue('--tc')));
  check(new Set(colors).size === 8, 'eight distinct type colours in the legend');

  console.log('Home: today’s plan');
  check(await page.locator('#today-plan-card .type-badge').textContent() === 'Rest', 'today’s plan card shows Rest');
  if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await goMonth(day(0)); await page.locator('#calendar').screenshot({ path: SHOTS + '/v3-calendar.png' }); }

  console.log('Tap a past date → day view');
  await goMonth(day(-1)); await cell(day(-1)).click(); await page.waitForSelector('#day-plan');
  check(page.url().endsWith('#/day/' + day(-1)), 'opened #/day/' + day(-1));
  check(/Push/.test(await page.textContent('#day-plan .type-badge')) && /Completed/.test(await page.textContent('#day-status')), 'plan: Push, completed');
  check(/Target 6 sets · Done 6 · Remaining 0 sets/.test(await page.textContent('#day-plan')), 'plan target · done · remaining');
  const goalTxt = await page.textContent('#day-goals');
  check(/Chest sets/.test(goalTxt) && /Target 8 sets · Done 6 · Remaining 2 sets/.test(goalTxt), 'daily goal as it was that day (8): done 6, remaining 2');
  check(/Weekly/.test(goalTxt) && /Distance/.test(goalTxt), 'weekly goal shown (week so far)');
  check(/Bench press/.test(await page.textContent('#day-log')) && /4/.test(await page.textContent('#day-log')), 'that day’s logs listed');
  check(await page.getAttribute('#log-for-date', 'href') === '#/log/' + day(-1), '“Log for this date” links to that date');
  check(await page.locator('#edit-day-plan').count() === 0, 'past plan targets cannot be changed');
  check(await page.locator('#set-day-type').count() === 1, 'past day offers “Set day type”');
  if (SHOTS) await page.screenshot({ path: SHOTS + '/v3-day.png', fullPage: true });

  console.log('Earlier day keeps the old goal');
  await page.click('#prev-day'); await page.waitForURL('**/#/day/' + day(-2)); await page.waitForTimeout(100);
  check(page.url().endsWith(day(-2)) && /Target 4 sets · Done 3 · Remaining 1 set(?!s)/.test(await page.textContent('#day-goals')), 'two days ago: old target 4 (done 3, 1 left)');
  check(/Partly done/.test(await page.textContent('#day-status')), 'partly done status');
  await page.click('#prev-day'); await page.waitForURL('**/#/day/' + day(-3)); await page.waitForTimeout(100);
  check(/Missed/.test(await page.textContent('#day-status')) && /Target 5 sets · Done 0 · Remaining 5 sets/.test(await page.textContent('#day-plan')), 'missed day shows nothing done');

  console.log('Logging for a past date from the day view');
  await page.click('#log-for-date'); await page.waitForSelector('#pick-exercise');
  await page.click('.segmented button[data-value=gym]').catch(() => {});
  await page.click('#pick-exercise'); await page.locator('.sheet .list-row', { hasText: 'Legs' }).count();
  await page.fill('.sheet [name=pick_search]', 'Bench'); await page.locator('.sheet .list-row', { hasText: 'Bench press' }).click(); await page.waitForTimeout(200);
  await page.fill('[name=sets]', '2'); await page.fill('[name=reps]', '8'); await page.fill('[name=weight]', '60');
  await page.click('#main form button[type=submit]'); await page.waitForTimeout(300);
  const st = await page.evaluate(async (d) => (await import('./js/state.js')).state.entries.filter((e) => e.date === d).length, day(-3));
  check(st === 1, 'entry saved on the chosen past date');

  console.log('Relabel a past day');
  await page.goto(url + '#/day/' + day(-5)); await page.waitForSelector('#day-plan');
  await page.click('#set-day-type'); await page.waitForSelector('.sheet [name=past_type]');
  await page.selectOption('.sheet [name=past_type]', 'push'); await page.click('.sheet button[type=submit]'); await page.waitForTimeout(300);
  check(/Push/.test(await page.textContent('#day-plan .type-badge')) && /Completed/.test(await page.textContent('#day-status')), 'past unplanned gym day relabelled Push, still completed');
  await page.goto(url + '#/'); await page.waitForSelector('#calendar');
  c = await cellInfo(day(-5));
  check(/t-push/.test(c.cls) && c.type === 'Push', 'calendar shows the past day as Push');

  console.log('Future date');
  await page.goto(url + '#/day/' + day(1)); await page.waitForSelector('#day-plan');
  check(/Planned/.test(await page.textContent('#day-status')) && /Target 9 sets/.test(await page.textContent('#day-plan')), 'future plan with target');
  check(await page.locator('#log-for-date').count() === 0, 'no logging in the future');
  await page.click('#edit-day-plan'); await page.waitForSelector('.sheet [name=plan_type]');
  await page.selectOption('.sheet [name=plan_type]', 'rest'); await page.click('.sheet button[type=submit]'); await page.waitForTimeout(300);
  check(/Rest/.test(await page.textContent('#day-plan .type-badge')), 'future date changed from its day view');
  await page.goto(url + '#/day/today'); await page.waitForSelector('#day-plan');
  check(await page.locator('#go-today').count() === 0 && /Today/.test(await page.textContent('.day-nav')), '#/day/today works');
  await page.goto(url + '#/goals'); await page.click('#today-plan'); await page.waitForSelector('#day-plan');
  check(page.url().endsWith('#/day/' + day(0)), 'Goals → “Today’s plan & history” opens the day view');

  console.log('Dark mode');
  await page.evaluate(async () => { const s = await import('./js/state.js'); await s.setSetting('theme', 'dark'); });
  await page.goto(url + '#/settings'); await page.goto(url + '#/'); await page.reload(); await page.waitForSelector('#calendar');
  const dark = await page.evaluate(() => getComputedStyle(document.querySelector('.cal-legend .t-push')).getPropertyValue('--tc').trim());
  check(dark === '#338ced', 'dark palette in use (' + dark + ')');
  if (SHOTS) await page.locator('#calendar').screenshot({ path: SHOTS + '/v3-calendar-dark.png' });

  finish(errors); await close();
})();

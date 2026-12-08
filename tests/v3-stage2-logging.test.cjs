// v3 stage 2: gym logging from the library, per-set values, units, PRs (auto + manual), calories.
const { setup, check, finish, seed, day } = require('./helpers.cjs');
const fs = require('fs');
const SHOTS = process.env.SHOTS;
(async () => {
  const { page, url, errors, close } = await setup();
  await seed(page, url, {
    groups: [{ id: 'chest', name: 'Chest', order: 0 }, { id: 'legs', name: 'Legs', order: 1 }, { id: 'back', name: 'Back', order: 2 }],
    exercises: [
      { id: 'bench', name: 'Bench press', groupId: 'chest', unit: 'kg' },
      { id: 'lp', name: 'Leg press', groupId: 'legs', unit: 'plates' },
      { id: 'lat', name: 'Lat pulldown', groupId: 'back', unit: 'stack' },
    ],
    entries: [{ id: 'old', type: 'gym', date: day(-7), exerciseId: 'bench', exercise: 'Bench press', groupId: 'chest', unit: 'kg', setList: [{ reps: 8, w: 60 }, { reps: 8, w: 60 }, { reps: 8, w: 60 }], sets: 3, createdAt: 1 }],
  });
  await page.goto(url + '#/log'); await page.waitForSelector('#pick-exercise');
  await page.click('.segmented button[data-value=gym]');
  const pick = async (name) => { await page.click('#pick-exercise'); await page.waitForSelector('.sheet [name=pick_search]'); await page.fill('.sheet [name=pick_search]', name.slice(0, 4)); await page.locator('.sheet .list-row', { hasText: name }).click(); await page.waitForTimeout(250); };
  const saveF = async () => { await page.click('#main form button[type=submit]'); await page.waitForTimeout(250); };
  const recent = () => page.locator('#main .list-row .list-sub').allTextContents();

  console.log('Picker + prefill');
  await saveF();
  check(/Choose an exercise/.test(await page.textContent('#main .form-error')), 'must choose an exercise');
  await pick('Bench press');
  check(/Chest · kg/.test(await page.textContent('#ex-info')) && /PR: 60 kg × 8/.test(await page.textContent('#ex-info')), 'shows group, unit and PR');
  check(await page.inputValue('[name=sets]') === '3' && await page.inputValue('[name=weight]') === '60', 'pre-filled from last session');

  console.log('Same for all sets');
  await page.fill('[name=weight]', '62.5'); await saveF();
  check((await recent()).includes('Bench press · 3 × 8 × 62.5 kg'), 'uniform sets saved: 3 × 8 × 62.5 kg');
  check(/New PR: 62.5 kg × 8/.test(await page.textContent('#toast')), 'new PR announced');

  console.log('Set by set');
  await page.click('#main .segmented button[data-value=each]');
  await page.fill('[name=reps_0]', '10'); await page.fill('[name=w_0]', '60');
  await page.click('#copy-set'); await page.fill('[name=reps_1]', '8'); await page.fill('[name=w_1]', '65');
  await page.click('#add-set'); await page.fill('[name=reps_2]', '6'); await page.fill('[name=w_2]', '65');
  await page.click('#add-set'); await page.click('[aria-label="Remove set 4"]');
  check(await page.locator('.set-row[data-set]').count() === 3, 'add / copy / remove set rows');
  await page.fill('[name=reps_2]', 'x'); await saveF();
  check(/Set 3: reps/.test(await page.textContent('#main .form-error')), 'per-set validation names the set');
  await page.fill('[name=reps_2]', '6'); await saveF();
  check((await recent()).includes('Bench press · 10 × 60 kg, 8 × 65 kg, 6 × 65 kg'), 'different values per set saved');
  check(/New PR: 65 kg × 8/.test(await page.textContent('#toast')), 'PR = heaviest, then most reps at that weight (65 × 8)');

  console.log('Plates / full stack units');
  await pick('Leg press');
  check(/Plates \(total in stack\)/.test(await page.textContent('#ex-info')), 'plates unit shown');
  await page.click('#main .segmented button[data-value=same]');
  await page.fill('[name=sets]', '3'); await page.fill('[name=reps]', '12'); await saveF();
  check(/number of plates/.test(await page.textContent('#main .form-error')), 'plates are required for plates exercises');
  await page.fill('[name=weight]', '8'); await saveF();
  check((await recent()).includes('Leg press · 3 × 12 × 8 plates'), 'plates logged as plates (no kg)');
  await pick('Lat pulldown');
  await page.fill('[name=sets]', '2'); await page.fill('[name=reps]', '10'); await saveF();
  check((await recent()).includes('Lat pulldown · 2 × 10 × Stack'), 'full stack with no extra plates');
  await page.fill('[name=sets]', '1'); await page.fill('[name=reps]', '6'); await page.fill('[name=weight]', '2'); await saveF();
  check((await recent()).includes('Lat pulldown · 1 × 6 × Stack +2'), 'full stack + 2 extra plates');

  console.log('Manual PR then a later log beats it');
  await page.goto(url + '#/library'); await page.waitForSelector('[data-ex=lp]');
  await page.click('[data-ex=lp]'); await page.click('#edit-pr');
  await page.fill('.sheet [name=pr_w] >> nth=-1', '10'); await page.fill('.sheet [name=pr_reps] >> nth=-1', '5');
  await page.locator('.sheet button[type=submit]').last().click(); await page.waitForTimeout(300);
  check(/10 plates × 5/.test(await page.textContent('#pr-box')), 'manual PR (10 plates × 5) stands over logged 8 plates');
  await page.goto(url + '#/log'); await page.waitForSelector('#pick-exercise');
  await pick('Leg press');
  await page.fill('[name=sets]', '1'); await page.fill('[name=reps]', '5'); await page.fill('[name=weight]', '10'); await saveF();
  check(!/New PR/.test(await page.textContent('#toast')), 'tying the manual PR is not a new PR');
  await page.fill('[name=sets]', '1'); await page.fill('[name=reps]', '6'); await page.fill('[name=weight]', '10'); await saveF();
  check(/New PR: 10 plates × 6/.test(await page.textContent('#toast')), 'later log beating manual PR replaces it');

  console.log('Edit keeps unit; changing exercise unit never converts');
  await page.goto(url + '#/library'); await page.click('[data-ex=lp]');
  await page.selectOption('.sheet [name=ex_unit]', 'kg'); await page.click('.sheet button[type=submit]'); await page.waitForTimeout(300);
  check(/No PR yet/.test(await page.textContent('[data-ex=lp]')), 'after switching to kg, plates PR is not shown as kg');
  await page.goto(url + '#/log'); await page.waitForSelector('#main .list-row');
  check((await recent()).some((t) => t === 'Leg press · 3 × 12 × 8 plates'), 'old plates logs still show plates');
  await page.locator('#main .list-row', { hasText: '3 × 12 × 8 plates' }).click(); await page.waitForSelector('.sheet form');
  check(/Plates/.test(await page.textContent('.sheet #ex-info')), 'editing an old log keeps its own unit');
  await page.locator('.sheet [aria-label=Close]').click(); await page.waitForTimeout(250);

  console.log('Full stack − plates (fewer plates off = heavier)');
  await page.goto(url + '#/library'); await page.waitForSelector('#add-exercise'); await page.click('#add-exercise');
  await page.fill('.sheet [name=ex_name]', 'Tricep pushdown');
  check((await page.locator('.sheet [name=ex_unit] option').allTextContents()).includes('Full stack − plates'), 'unit option offered');
  await page.selectOption('.sheet [name=ex_unit]', 'minus'); await page.click('.sheet button[type=submit]'); await page.waitForTimeout(300);
  await page.goto(url + '#/log'); await page.waitForSelector('#pick-exercise'); await page.click('.segmented button[data-value=gym]');
  await pick('Tricep pushdown');
  check(/Plates removed/.test(await page.textContent('#main form')), 'asks for plates removed');
  await page.click('#main .segmented button[data-value=same]');
  await page.fill('[name=sets]', '3'); await page.fill('[name=reps]', '12'); await page.fill('[name=weight]', '3'); await saveF();
  check((await recent()).includes('Tricep pushdown · 3 × 12 × Stack −3'), 'logged as Stack −3');
  await page.fill('[name=sets]', '1'); await page.fill('[name=reps]', '8'); await page.fill('[name=weight]', '4'); await saveF();
  check(!/New PR/.test(await page.textContent('#toast')), 'more plates removed (−4) is lighter: no PR');
  await page.fill('[name=sets]', '1'); await page.fill('[name=reps]', '6'); await page.fill('[name=weight]', ''); await saveF();
  check((await recent()).includes('Tricep pushdown · 1 × 6 × Stack') && /New PR: Stack × 6/.test(await page.textContent('#toast')), 'blank = full stack, and it is a new PR');

  console.log('Calories');
  await page.click('.segmented button[data-value=run]');
  await page.fill('#main [name=distance]', '5'); await page.fill('#main [name=dm]', '30'); await page.fill('#main [name=calories]', '-3'); await saveF();
  check(/Calories/.test(await page.textContent('#main .form-error')), 'negative calories rejected');
  await page.fill('#main [name=calories]', '380'); await saveF();
  check((await recent()).some((t) => t.includes('380 kcal')), 'calories logged on a run');

  console.log('Stats + CSV');
  await page.goto(url + '#/stats'); await page.waitForSelector('#f-exercise');
  await page.selectOption('#f-exercise', 'bench'); await page.waitForTimeout(200);
  check(/Bench press: top weight \(kg\)/.test(await page.textContent('#chart-top')), 'top-weight chart for library exercise');
  await page.selectOption('#f-exercise', 'lp'); await page.waitForTimeout(200);
  check(/Only kg logs are shown/.test(await page.textContent('#chart-top')), 'plates logs never mixed into kg chart');
  await page.goto(url + '#/settings'); await page.waitForSelector('#export-csv');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#export-csv')]);
  const csv = fs.readFileSync(await dl.path(), 'utf8');
  check(/muscle_group,unit,sets,set_detail/.test(csv) && /Legs,plates,3,12x8 12x8 12x8/.test(csv) && /calories_kcal/.test(csv) && /,380,/.test(csv), 'CSV has group, unit, set detail and calories');
  if (SHOTS) {
    await page.goto(url + '#/log'); await page.click('.segmented button[data-value=gym]'); await pick('Bench press');
    await page.click('#main .segmented button[data-value=each]'); await page.waitForTimeout(200);
    await page.screenshot({ path: SHOTS + '/v3-log.png', fullPage: true });
  }
  finish(errors); await close();
})();

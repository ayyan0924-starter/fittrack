// v3 stage 4: weekly schedule (Push/Pull/Legs/Other/custom/Rest + planned targets), versioned from
// today; changing a single date; templates (create/edit/duplicate/delete/apply/load into weekday).
const { setup, check, finish, seed, pickType, day } = require('./helpers.cjs');
const fs = require('fs');
const SHOTS = process.env.SHOTS;
(async () => {
  const { page, url, errors, close } = await setup();
  const all = (type, items) => Object.fromEntries([1, 2, 3, 4, 5, 6, 7].map((n) => [n, { type, items }]));
  await seed(page, url, {
    groups: [{ id: 'chest', name: 'Chest', order: 0 }, { id: 'back', name: 'Back', order: 1 }, { id: 'legs', name: 'Legs', order: 2 }],
    exercises: [{ id: 'bench', name: 'Bench press', groupId: 'chest', unit: 'kg' }],
    plans: [{ id: 'sched:old', kind: 'schedule', from: day(-20), days: all('push', [{ metric: 'sets', groupId: 'chest', target: 10 }]) }],
  });
  const S = (fn, ...a) => page.evaluate(async ([src, args]) => {
    const st = await import('./js/state.js'); const sx = await import('./js/strength.js');
    return new Function('st', 'sx', 'args', src)(st, sx, args);
  }, [fn, a]);
  const planOn = (d) => S('return sx.planFor(args[0], st.state.plans)', d);
  const wd = (d) => S('return sx.weekdayIndex(args[0])', d);
  const submit = async () => { await page.locator('.sheet-backdrop:last-child button[type=submit]').click(); await page.waitForTimeout(300); };
  const top = '.sheet-backdrop:last-child ';
  await page.goto(url + '#/goals'); await page.waitForSelector('#add-goal');
  await page.click('.segmented button[data-value=schedule]'); await page.waitForSelector('#weekly-schedule');

  console.log('Week plan shows the schedule');
  check(await page.locator('#weekly-schedule [data-weekday] .type-badge.t-push').count() === 7, 'every weekday shows a Push badge (colour + label)');
  check(/Chest sets 10 sets/.test(await page.textContent('#weekly-schedule')), 'planned target shown');

  console.log('Change one weekday (new version from today)');
  const tmr = day(1), n = await wd(tmr);
  await page.click(`#weekly-schedule [data-weekday="${n}"]`); await page.waitForSelector(top + '.type-picker');
  await pickType(page, top, 'pull');
  await page.click(top + '[aria-label="Remove Chest sets"]');
  await page.click(top + '#add-item'); await page.waitForSelector(top + '[name=t_kind]');
  await page.selectOption(top + '[name=t_kind]', 'group'); await page.fill(top + '[name=t_gsets_back]', '12');
  await submit();
  check(/Back sets/.test(await page.textContent(top + '#plan-items')), 'target added inside the weekday sheet (stacked sheet)');
  await submit();
  let p = await planOn(tmr);
  check(p.type === 'pull' && p.items.length === 1 && p.items[0].groupId === 'back', 'tomorrow is Pull with Back 12 sets');
  check((await planOn(day(-1))).type === 'push' && (await planOn(day(-7 + 1))).type === 'push', 'past days keep Push (old schedule version)');
  const versions = await S("return st.state.plans.filter((x) => x.kind === 'schedule').map((x) => x.from)");
  check(versions.length === 2 && versions.includes(day(0)), 'new schedule version from today; old one kept');
  check(await page.locator(`#weekly-schedule [data-weekday="${n}"] .type-badge.t-pull`).count() === 1, 'weekday row shows Pull');

  console.log('Custom day types');
  await page.click('#day-types'); await page.waitForSelector(top + '[name=dt_new]');
  await page.fill(top + '[name=dt_new]', 'Arms'); await page.click(top + 'form.group-row button[type=submit]'); await page.waitForTimeout(250);
  await page.fill(top + '[name=dt_new]', 'push'); await page.click(top + 'form.group-row button[type=submit]'); await page.waitForTimeout(250);
  check((await S('return st.state.settings.dayTypes.length')) === 1, 'duplicate of built-in “Push” refused');
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  const n2 = await wd(day(2));
  await page.click(`#weekly-schedule [data-weekday="${n2}"]`); await page.waitForSelector(top + '.type-picker');
  const opts = await page.locator(top + '.type-chip').allTextContents();
  check(['No plan', 'Push', 'Pull', 'Legs', 'Upper', 'Lower', 'Cardio', 'Arms', 'Rest'].every((o) => opts.includes(o)) && !opts.includes('Other gym'), 'all day types + custom offered: ' + opts.join(', '));
  check(await page.locator(top + '.chip-sec[data-sec="Muscle group"] .type-chip').count() >= 1, 'muscle groups offered as day types');
  const upId = await S('return "custom:" + st.state.settings.dayTypes[0].id');
  await pickType(page, top, upId); await submit();
  const upRow = page.locator(`#weekly-schedule [data-weekday="${n2}"] .type-badge`);
  check(await upRow.textContent() === 'Arms' && /t-gym/.test(await upRow.getAttribute('class')), 'custom type shows its name in the shared gym colour');
  // Rest day
  const n3 = await wd(day(3));
  await page.click(`#weekly-schedule [data-weekday="${n3}"]`); await page.waitForSelector(top + '.type-picker');
  await pickType(page, top, 'rest');
  check(await page.locator(top + '#plan-items').isHidden(), 'rest day has no targets');
  await submit();
  check((await planOn(day(3))).type === 'rest', 'rest day saved');
  check(await S('return st.state.plans.filter((x) => x.kind === "schedule").length') === 2, 'more edits today update the same version');

  console.log('Change a single date without changing the schedule');
  await page.click(`[data-week="This week"] [data-date="${day(0)}"]`); await page.waitForSelector(top + '.type-picker');
  check(/From the weekly schedule/.test(await page.textContent(top)), 'explains where the plan comes from');
  await pickType(page, top, 'legs');
  await page.click(top + '[aria-label="Remove Chest sets"]');
  await page.click(top + '#add-item'); await page.selectOption(top + '[name=t_kind]', 'group'); await page.fill(top + '[name=t_gsets_legs]', '9'); await submit();
  await submit();
  p = await planOn(day(0));
  check(p.type === 'legs' && p.source === 'date' && p.items[0].target === 9, 'today changed to Legs, 9 sets');
  check((await planOn(day(7))).type === 'push', 'same weekday next week still from the schedule (Push)');
  check(/changed for this date/.test(await page.textContent(`[data-week="This week"] [data-date="${day(0)}"]`)), 'changed date is marked');
  check(await page.locator(`#date-changes [data-date="${day(0)}"]`).count() === 1, 'listed under single-date changes');
  await page.click(`#date-changes [data-date="${day(0)}"]`); await page.click(top + '#reset-date'); await page.waitForTimeout(300);
  check((await planOn(day(0))).type === 'push', 'reset: back to the weekly schedule');
  // A future date via the date picker; "No plan" on one date
  await page.click('#change-date'); await page.fill(top + '[name=plan_date]', day(10)); await submit();
  await pickType(page, top, ''); await submit();
  check((await planOn(day(10))) === null && (await S('return st.state.plans.some((x) => x.date === args[0] && x.type === null)', day(10))), 'one date can be set to “No plan”');
  await page.click('#change-date'); await page.fill(top + '[name=plan_date]', day(-2)); await submit();
  check(/today or a later date/.test(await page.textContent(top + '.form-error')), 'past dates cannot be re-planned');
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);

  console.log('Templates');
  await page.click('.segmented button[data-value=templates]'); await page.waitForSelector('text=No templates yet');
  await page.click('#add-template'); await page.waitForSelector(top + '[name=tpl_name]');
  await submit();
  check(/name/.test(await page.textContent(top + '.form-error')), 'name required');
  await page.fill(top + '[name=tpl_name]', 'Push A'); await submit();
  check(/at least one target/.test(await page.textContent(top + '.form-error')), 'at least one target required');
  await pickType(page, top, 'push');
  await page.click(top + '#add-item'); await page.selectOption(top + '[name=t_kind]', 'group'); await page.fill(top + '[name=t_gsets_chest]', '8'); await page.fill(top + '[name=t_gsets_back]', '6'); await submit();
  check(await page.locator(top + '.plan-item').count() === 2, 'two muscle groups added to the template at once');
  await page.click(top + '[aria-label="Remove Back sets"]');
  await page.click(top + '#add-item'); await page.selectOption(top + '[name=t_kind]', 'exercise');
  await page.click(top + '#t-pick-exercise'); await page.locator(top + '.list-row', { hasText: 'Bench press' }).click(); await page.waitForTimeout(200);
  await page.fill(top + '[name=t_target]', '3'); await page.fill(top + '[name=t_reps]', '8'); await page.fill(top + '[name=t_w]', '60'); await submit();
  await submit();
  const row = page.locator('.tpl-row', { hasText: 'Push A' });
  check(await row.count() === 1 && /Chest sets 8 sets · Bench press 3 × 8 × 60 kg/.test(await row.textContent()), 'template created with group + exercise targets');

  await row.locator('.list-main').click(); await page.click(top + '#dup-template'); await page.waitForTimeout(300);
  check(await page.locator('.tpl-row', { hasText: 'Push A copy' }).count() === 1, 'duplicate');
  await page.locator('.tpl-row', { hasText: 'Push A copy' }).locator('.list-main').click();
  await page.fill(top + '[name=tpl_name]', 'push a'); await submit();
  check(/already exists/.test(await page.textContent(top + '.form-error')), 'duplicate names refused');
  await page.fill(top + '[name=tpl_name]', 'Push B'); await submit();
  check(await page.locator('.tpl-row', { hasText: 'Push B' }).count() === 1, 'edit (rename)');
  await page.locator('.tpl-row', { hasText: 'Push B' }).locator('.list-main').click(); await page.click(top + '#delete-template'); await page.waitForTimeout(300);
  check(await page.locator('.tpl-row').count() === 1, 'delete');

  console.log('Apply template to a date');
  await page.locator('.tpl-row', { hasText: 'Push A' }).locator('button[aria-label="Apply Push A"]').click();
  await page.fill(top + '[name=apply_date]', day(1)); await submit();
  p = await planOn(day(1));
  check(p.type === 'push' && p.items.length === 2 && p.items[1].exerciseId === 'bench', 'tomorrow replaced with Push A (type + targets)');
  await page.locator('.tpl-row', { hasText: 'Push A' }).locator('button[aria-label="Apply Push A"]').click();
  await page.fill(top + '[name=apply_date]', day(1)); await page.selectOption(top + '[name=apply_mode]', 'add'); await submit();
  check((await planOn(day(1))).items.length === 4, 'apply again with “add”: targets appended');
  // Editing the template afterwards does not change the applied day.
  await page.locator('.tpl-row', { hasText: 'Push A' }).locator('.list-main').click();
  await page.click(top + '[aria-label="Remove Chest sets"]'); await submit();
  check((await planOn(day(1))).items.length === 4 && (await S('return st.state.templates[0].items.length')) === 1, 'editing a template leaves applied days unchanged');

  console.log('Load template into a weekday');
  await page.click('.segmented button[data-value=schedule]'); await page.waitForSelector('#weekly-schedule');
  const n4 = await wd(day(4));
  await page.click(`#weekly-schedule [data-weekday="${n4}"]`); await page.click(top + '#load-template');
  await page.locator(top + '[data-tpl]').click(); await page.waitForTimeout(200); // confirm() → add
  check(await page.locator(top + '.plan-item').count() === 2, 'template targets loaded into weekday');
  await submit();
  check((await planOn(day(4))).items.some((i) => i.exerciseId === 'bench'), 'weekday saved with template targets');
  if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: SHOTS + '/v3-weekplan.png', fullPage: true }); }

  console.log('Backup round-trip keeps plans, templates and day types');
  const snap = await S('return { plans: st.state.plans.length, templates: st.state.templates.length, dt: st.state.settings.dayTypes.length }');
  await page.goto(url + '#/settings'); await page.waitForSelector('#import-file', { state: 'attached' });
  const bk = await S("return JSON.stringify(st.snapshot())");
  await page.setInputFiles('#import-file', { name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(bk) });
  await page.click('#import-replace'); await page.waitForTimeout(500);
  const after = await S('return { plans: st.state.plans.length, templates: st.state.templates.length, dt: st.state.settings.dayTypes.length }');
  check(JSON.stringify(snap) === JSON.stringify(after), `restored: ${JSON.stringify(after)}`);

  console.log('Muscle-group day type for today');
  await page.goto(url + '#/day/today'); await page.waitForSelector('#edit-day-plan');
  await page.click('#edit-day-plan'); await page.waitForSelector(top + '.type-picker');
  const mg = await page.locator(top + '.chip-sec[data-sec="Muscle group"] .type-chip').allTextContents();
  check(mg.includes('Chest') && mg.includes('Back') && !mg.includes('Legs'), 'each muscle group listed (Legs stays a split): ' + mg.join(', '));
  await pickType(page, top, 'group:chest'); await submit();
  check(await page.textContent('#day-plan .type-badge') === 'Chest', 'today planned as a Chest day');
  await page.goto(url + '#/'); await page.waitForSelector('#calendar');
  check(/Chest/.test(await page.textContent(`#calendar a.day[data-date="${day(0)}"]`)), 'calendar shows “Chest” for today');

  console.log('Several day types on one day');
  await page.goto(url + '#/day/today'); await page.waitForSelector('#edit-day-plan');
  await page.click('#edit-day-plan'); await page.waitForSelector(top + '.type-picker');
  await page.click(top + '.type-chip[data-type="group:back"]'); await page.click(top + '.type-chip[data-type="cardio"]');
  check(/Chest \+ Back \+ Cardio/.test(await page.textContent(top + '.type-summary')), 'picker adds types (Chest + Back + Cardio)');
  await page.click(top + '.type-chip[data-type="rest"]');
  check(await page.textContent(top + '.type-summary') === 'Selected: Rest', 'Rest stands alone (clears the others)');
  await pickType(page, top, 'group:chest+group:back'); await submit();
  const pt = await S(`return st.state.plans.find((p) => p.date === '${day(0)}').type`);
  check(pt === 'group:chest+group:back', 'saved as combined type: ' + pt);
  check(await page.locator('#day-plan .type-badge').allTextContents().then((t) => t.join(',')) === 'Chest,Back', 'day view shows a badge per type');
  await page.goto(url + '#/'); await page.waitForSelector('#calendar');
  const cellTxt = await page.textContent(`#calendar a.day[data-date="${day(0)}"]`);
  const cellAria = await page.getAttribute(`#calendar a.day[data-date="${day(0)}"]`, 'aria-label');
  check(await page.locator(`#calendar a.day[data-date="${day(0)}"] .cal-tl`).allTextContents().then((t) => t.join(',')) === 'Chest,Back' && /Chest \+ Back/.test(cellAria), `calendar cell lists each type (${cellAria})`);
  finish(errors); await close();
})();

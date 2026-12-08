// Stage 1: logging (gym, walk/run, steps, custom types, edit/delete, persistence, backup).
const { setup, check, finish } = require('./helpers.cjs');
const fs = require('fs');
const SHOTS = process.env.SHOTS;

(async () => {
  const { page, url, errors, close } = await setup();
  await page.goto(url + '#/log');
  await page.waitForSelector('form.form');
  const seg = (name) => page.locator('.segmented button', { hasText: new RegExp('^' + name.replace('+', '\\+') + '$') }).click();
  const fill = async (o) => { for (const [k, v] of Object.entries(o)) await page.fill(`.card form [name="${k}"]`, String(v)); };
  const save = () => page.click('.card form button[type=submit]');
  const recent = () => page.locator('.list-row .list-sub').allTextContents();

  console.log('Gym');
  // v3: exercises come from the library; "+ New exercise" from the picker creates one.
  const newEx = async (name) => {
    await page.click('#pick-exercise'); await page.waitForSelector('#pick-new'); await page.fill('.sheet [name=pick_search]', name);
    await page.click('#pick-new'); await page.waitForSelector('.sheet [name=ex_name]');
    await page.locator('.sheet button[type=submit]').last().click(); await page.waitForTimeout(300);
  };
  await newEx('Bench press');
  check(/Bench press/.test(await page.textContent('#pick-exercise')), 'new exercise created from the picker and selected');
  await fill({ sets: 3 });
  await save();
  check(/reps/.test(await page.textContent('.form-error')), 'validation: missing reps is rejected');
  await fill({ reps: 8, weight: '60' });
  await save();
  await page.waitForTimeout(100);
  check((await recent()).includes('Bench press · 3 × 8 × 60 kg'), 'gym entry saved and listed');
  check(/Bench press/.test(await page.textContent('#pick-exercise')) && await page.inputValue('[name=sets]') === '', 'form keeps exercise, clears numbers for next entry');
  await newEx('Squat');
  await fill({ sets: 5, reps: 5 }); await save(); await page.waitForTimeout(100);
  check((await recent()).includes('Squat · 5 × 5 × bodyweight'), 'bodyweight/no-weight gym entry allowed');
  // prefill from last
  await page.click('#pick-exercise'); await page.locator('.sheet .list-row', { hasText: 'Bench press' }).click(); await page.waitForTimeout(200);
  check(await page.inputValue('[name=weight]') === '60' && await page.inputValue('[name=reps]') === '8', 'choosing a past exercise pre-fills last sets/reps/weight');

  console.log('Run / walk');
  await seg('Run');
  await fill({ distance: '5,2', dm: 31, ds: 12 }); await save(); await page.waitForTimeout(100);
  check((await recent()).includes('5.2 km · 31m 12s · 6:00 /km'), 'run saved with comma decimal, duration and pace');
  await seg('Walk');
  await fill({ distance: 3, dh: 0, dm: 0 }); await save();
  check(/duration/i.test(await page.textContent('.form-error')), 'walk without duration rejected');
  await fill({ dh: 1, dm: 5 }); await save(); await page.waitForTimeout(100);
  check((await recent()).some((s) => s.startsWith('3 km · 1h 05m')), 'walk saved with hours');

  console.log('Steps');
  await seg('Steps');
  await fill({ steps: 8000 }); await save(); await page.waitForTimeout(100);
  await fill({ steps: 11500 }); await save(); await page.waitForTimeout(100);
  const stepsRows = (await recent()).filter((s) => s.endsWith('steps'));
  check(stepsRows.length === 1 && stepsRows[0] === '11,500 steps', 'steps: one total per day, second save replaces');

  console.log('Custom type');
  await seg('+ Type');
  await page.fill('.sheet input[type=text]', 'Swim');
  await page.click('.sheet button[type=submit]');
  await page.waitForTimeout(300);
  check(await page.locator('.segmented button.active').textContent() === 'Swim', 'new custom type created and selected');
  await fill({ distance: 1.5, dm: 40 }); await save(); await page.waitForTimeout(100);
  check((await recent()).includes('1.5 km · 40m'), 'custom activity entry saved');
  check(await page.locator('.list-title', { hasText: 'Swim' }).count() === 1, 'custom entry shows its type name');

  console.log('Edit / delete');
  await page.locator('.list-row', { hasText: 'Squat' }).click();
  await page.waitForSelector('.sheet form');
  await page.fill('.sheet [name=weight]', '80');
  await page.click('.sheet button[type=submit]');
  await page.waitForTimeout(300);
  check((await recent()).includes('Squat · 5 × 5 × 80 kg'), 'edit updates entry');
  const before = (await recent()).length;
  await page.locator('.list-row', { hasText: 'Walk' }).click();
  await page.click('.sheet .btn.danger');
  await page.waitForTimeout(300);
  check((await recent()).length === before - 1, 'delete removes entry');
  // change date of an entry in edit sheet
  await page.locator('.list-row', { hasText: 'Run' }).click();
  await page.fill('.sheet [name=date]', '2026-01-15');
  await page.click('.sheet button[type=submit]');
  await page.waitForTimeout(300);
  check(await page.locator('.list-day', { hasText: '15 Jan' }).count() === 1, 'editing the date moves the entry');

  console.log('Persistence');
  await page.reload(); await page.waitForSelector('.list-row');
  check((await recent()).length === 5, 'entries survive reload (IndexedDB)');

  console.log('Backup');
  await page.goto(url + '#/settings'); await page.waitForSelector('#export-json');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#export-json')]);
  const backup = JSON.parse(fs.readFileSync(await dl.path(), 'utf8'));
  check(backup.app === 'fittrack' && backup.data.entries.length === 5 && backup.data.types.length === 1, 'JSON backup contains all entries + types');
  const [dl2] = await Promise.all([page.waitForEvent('download'), page.click('#export-csv')]);
  const csv = fs.readFileSync(await dl2.path(), 'utf8').split('\r\n');
  check(csv.length === 6 && csv[0].startsWith('date,activity,exercise'), 'activities CSV has header + 5 rows');
  check(csv.some((l) => l.includes(',Swim,')), 'CSV names custom activity');
  // wipe then restore
  await page.click('text=Delete all data');
  await page.waitForTimeout(300);
  await page.goto(url + '#/log'); await page.waitForSelector('form.form');
  check(await page.locator('.list-row').count() === 0, 'delete all data empties the app');
  await page.goto(url + '#/settings'); await page.waitForSelector('#import-file', { state: 'attached' });
  await page.setInputFiles('#import-file', await dl.path());
  await page.click('#import-replace');
  await page.waitForTimeout(400);
  await page.goto(url + '#/log'); await page.waitForSelector('.list-row');
  check((await recent()).length === 5, 'import restores all entries');
  // bad import file
  await page.goto(url + '#/settings');
  await page.waitForSelector('#import-file', { state: 'attached' });
  await page.setInputFiles('#import-file', { name: 'x.json', mimeType: 'application/json', buffer: Buffer.from('{"foo":1}') });
  await page.waitForTimeout(200);
  await page.waitForTimeout(300);
  check(/isn.t a MyFitnessTracker backup/.test(await page.textContent('#toast')), 'non-backup JSON is refused');

  if (SHOTS) {
    await page.goto(url + '#/log'); await page.waitForTimeout(300);
    await page.screenshot({ path: SHOTS + '/stage1-log-light.png' });
  }
  finish(errors);
  await close();
})();

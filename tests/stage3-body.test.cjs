// Stage 3: body weight + measurements, goals, custom measurements, dated history.
const { setup, check, finish, day } = require('./helpers.cjs');
const fs = require('fs');
const SHOTS = process.env.SHOTS;
(async () => {
  const { page, url, errors, close } = await setup({ colorScheme: 'dark' });
  await page.goto(url + '#/body'); await page.waitForSelector('#log-body');
  check(/No weight logged/.test(await page.textContent('#weight-card')), 'empty state');
  const logBody = async (vals, date) => {
    await page.click('#log-body'); await page.waitForSelector('.sheet form');
    if (date) await page.fill('.sheet [name=date]', date);
    for (const [k, v] of Object.entries(vals)) await page.fill(`.sheet [name=${k}]`, String(v));
    await page.click('.sheet button[type=submit]'); await page.waitForTimeout(300);
  };
  await logBody({});
  check(/weight or at least one/.test(await page.textContent('.sheet .form-error')), 'empty record rejected');
  await page.click('.sheet [aria-label=Close]'); await page.waitForTimeout(250);
  await logBody({ weight: '84,5', m_waist: 92, m_chest: 104 }, day(-30));
  await logBody({ weight: 82.1, m_waist: 89.5 }, day(-1));
  await logBody({ m_arms: 37 }); // today, measurements only
  const wc = await page.textContent('#weight-card');
  check(/82\.1/.test(wc) && /−2\.4 kg/.test(wc), 'current weight = latest record; change since first = −2.4 kg');
  const row = async (k) => (await page.locator(`tr[data-m=${k}] td`).allTextContents());
  check((await row('waist'))[1] === '89.5' && (await row('chest'))[1] === '104' && (await row('arms'))[1] === '37', 'each measurement uses its latest value');
  check(await page.locator('#main .list-row').count() === 3, 'three dated history records');

  console.log('Merge same-date');
  await logBody({ m_hips: 100 }); // today again -> merges into today's record
  check(await page.locator('#main .list-row').count() === 3 && (await row('hips'))[1] === '100' && (await row('arms'))[1] === '37', 'second log on same date merges into one record');

  console.log('Goals');
  await page.click('#body-goals'); await page.waitForSelector('.sheet form');
  await page.fill('.sheet [name=goal_weight]', '78'); await page.fill('.sheet [name=goal_waist]', '84');
  await page.click('.sheet button[type=submit]'); await page.waitForTimeout(300);
  check(/4\.1 kgto lose/.test(await page.textContent('#weight-card')), 'weight goal: 4.1 kg to lose');
  check((await row('waist'))[2] === '84' && /5\.5 ↓/.test((await row('waist'))[3]), 'waist goal 84, 5.5 to go');
  const since = async () => ({ cls: await page.getAttribute('#since-start', 'class'), txt: await page.textContent('#since-start') });
  let sc = await since();
  check(/\bgood\b/.test(sc.cls) && /On track/.test(sc.txt), 'losing 2.4 kg toward a 78 kg goal shows green “On track”');
  await page.click('#body-goals'); await page.waitForSelector('.sheet form');
  await page.fill('.sheet [name=goal_weight]', '90'); await page.click('.sheet button[type=submit]'); await page.waitForTimeout(300);
  sc = await since();
  check(/\bbad\b/.test(sc.cls) && /Off track/.test(sc.txt), 'same change with a 90 kg goal shows red “Off track”');
  check(await page.evaluate(() => getComputedStyle(document.querySelector('#since-start strong')).color) !== await page.evaluate(() => getComputedStyle(document.querySelector('.tile strong')).color), 'change value is coloured');
  await page.click('#body-goals'); await page.waitForSelector('.sheet form');
  await page.fill('.sheet [name=goal_weight]', '78'); await page.click('.sheet button[type=submit]'); await page.waitForTimeout(300);

  console.log('Custom measurement');
  await page.click('#manage-meas'); await page.waitForSelector('.sheet [name=new_measure]');
  await page.fill('.sheet [name=new_measure]', 'Neck'); await page.click('.sheet button[type=submit]'); await page.waitForTimeout(200);
  await page.fill('.sheet [name=new_measure]', 'neck'); await page.click('.sheet button[type=submit]'); await page.waitForTimeout(200);
  check(/Already/.test(await page.textContent('.sheet .form-error')), 'duplicate measurement name rejected');
  await page.click('.sheet [aria-label=Close]'); await page.waitForTimeout(250);
  check(await page.locator('td', { hasText: 'Neck' }).count() === 1, 'custom measurement appears in table');
  const neckKey = await page.locator('tr', { hasText: 'Neck' }).getAttribute('data-m');
  await logBody({ ['m_' + neckKey]: 39 }, day(-1));
  check((await row(neckKey))[1] === '39', 'custom measurement can be logged');

  console.log('Edit / delete');
  await page.locator('#main .list-row').last().click(); await page.waitForSelector('.sheet form');
  await page.fill('.sheet [name=weight]', '85'); await page.click('.sheet button[type=submit]'); await page.waitForTimeout(300);
  check(/−2\.9 kg/.test(await page.textContent('#weight-card')), 'editing oldest weight updates change (−2.9)');
  await page.locator('#main .list-row').nth(1).click(); await page.waitForSelector('.sheet form');
  await page.click('.sheet .btn.danger'); await page.waitForTimeout(300);
  check(/85/.test(await page.textContent('#weight-card')) && await page.locator('#main .list-row').count() === 2, 'deleting latest weight falls back to previous');

  await page.reload(); await page.waitForSelector('#weight-card');
  check(await page.locator('#main .list-row').count() === 2 && (await row(neckKey)) .length === 4, 'body data, goals and custom measurements persist');

  await page.goto(url + '#/settings'); await page.waitForSelector('#export-body-csv');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#export-body-csv')]);
  const csv = fs.readFileSync(await dl.path(), 'utf8').split('\r\n');
  check(csv[0] === 'date,weight_kg,chest_cm,waist_cm,hips_cm,arms_cm,thighs_cm,neck_cm,notes' && csv.length === 3, 'body CSV export with custom column');
  if (SHOTS) { await page.goto(url + '#/body'); await page.waitForTimeout(300); await page.screenshot({ path: SHOTS + '/stage3-body-dark.png', fullPage: true }); }
  finish(errors); await close();
})();

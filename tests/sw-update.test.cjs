// Upgrade path: a phone running the previous release (git HEAD) updates to this working tree.
// Data, goals and settings must survive; the "new version" banner must appear.
const { chromium, devices } = require('playwright');
const { check, finish, ROOT } = require('./helpers.cjs');
const fs = require('fs'), path = require('path'), http = require('http'), os = require('os');
const { execSync } = require('child_process');
(async () => {
  const OLD = fs.mkdtempSync(path.join(os.tmpdir(), 'fittrack-old-'));
  // Previous release = newest git tag whose sw.js VERSION differs from the working tree (override with OLD_REF).
  const verOf = (ref) => execSync(`git -C "${ROOT}" show ${ref}:sw.js`).toString().match(/VERSION = '([^']+)'/)[1];
  const cur = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8').match(/VERSION = '([^']+)'/)[1];
  const tags = execSync(`git -C "${ROOT}" tag --sort=-creatordate`).toString().split('\n').filter(Boolean);
  const ref = process.env.OLD_REF || tags.find((t) => verOf(t) !== cur);
  if (!ref) throw new Error('No earlier tagged release to upgrade from');
  console.log(`Upgrading from ${ref}`);
  execSync(`git -C "${ROOT}" archive ${ref} | tar -x -C "${OLD}"`);
  const oldVer = fs.readFileSync(path.join(OLD, 'sw.js'), 'utf8').match(/VERSION = '([^']+)'/)[1];
  const newVer = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8').match(/VERSION = '([^']+)'/)[1];
  check(oldVer !== newVer, `VERSION bumped (${oldVer} → ${newVer})`);
  let root = OLD;
  const srv = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/^\/fittrack/, '');
    if (p.endsWith('/')) p += 'index.html';
    const f = path.join(root, p);
    if (!fs.existsSync(f)) { res.writeHead(404); return res.end(); }
    const t = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.png': 'image/png' }[path.extname(f)] || 'application/octet-stream';
    res.writeHead(200, { 'content-type': t, 'cache-control': 'no-cache' }); fs.createReadStream(f).pipe(res);
  }).listen(0);
  const url = `http://localhost:${srv.address().port}/fittrack/`;
  const browser = await chromium.launch();
  const { defaultBrowserType, ...iphone } = devices['iPhone 13'];
  const ctx = await browser.newContext(iphone);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('dialog', (d) => d.accept());

  // --- old release: install, add data ---
  await page.goto(url); await page.waitForSelector('#progress');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.goto(url + '#/log'); await page.waitForSelector('[name=exercise]');
  await page.fill('[name=exercise]', 'Bench press'); await page.fill('[name=sets]', '3'); await page.fill('[name=reps]', '8');
  await page.click('form button[type=submit]'); await page.waitForTimeout(200);
  await page.goto(url + '#/goals'); await page.click('text=Daily: 10,000 steps'); await page.waitForTimeout(200);
  await page.goto(url + '#/body'); await page.click('#log-body'); await page.fill('.sheet [name=weight]', '80');
  await page.click('.sheet button[type=submit]'); await page.waitForTimeout(200);

  // --- deploy new release ---
  root = ROOT;
  await page.reload(); await page.waitForSelector('.topbar');
  await page.evaluate(() => navigator.serviceWorker.getRegistration().then((r) => r.update()));
  await page.waitForSelector('#update-banner', { timeout: 10000 }).catch(() => {});
  check(await page.locator('#update-banner').count() === 1, 'update banner shown to running app');
  await page.click('#update-banner'); await page.waitForSelector('.topbar');
  check(await page.evaluate(async (v) => (await caches.keys()).join() === v, newVer), 'old cache removed, only new cache remains');
  const swText = await page.evaluate(() => fetch('sw.js').then((r) => r.text()));
  check(swText.includes(newVer), 'new service worker active');

  // --- data survived ---
  await page.goto(url + '#/log'); await page.waitForSelector('.list-row');
  check(/Bench press · 3×8/.test(await page.textContent('.list-row')), 'gym entry survived the update');
  await page.goto(url + '#/body'); await page.waitForSelector('#weight-card');
  check(/80/.test(await page.textContent('#weight-card')), 'body record survived');
  await page.goto(url + '#/goals'); await page.waitForSelector('.ring-card');
  check(/Steps/.test(await page.textContent('.ring-card')), 'old goal survived and still renders');

  // --- new feature available after update ---
  await page.click('#add-goal'); await page.waitForSelector('.sheet form');
  await page.click('.sheet .segmented button[data-value=daily]');
  await page.selectOption('.sheet select[name=metric]', 'sets');
  await page.fill('.sheet [name=exercise]', 'BENCH  press'); await page.fill('.sheet [name=target]', '3');
  await page.click('.sheet button[type=submit]'); await page.waitForTimeout(300);
  check(/Goal met/.test(await page.locator('.ring-card', { hasText: 'Bench press' }).textContent()), 'exercise goal works on upgraded install with old entries');

  // --- offline after update ---
  await ctx.setOffline(true);
  await page.reload(); await page.waitForSelector('.ring-card');
  check(await page.locator('.ring-card', { hasText: 'Bench press' }).count() === 1, 'updated app works offline');
  await browser.close(); srv.close(); fs.rmSync(OLD, { recursive: true, force: true });
  finish(errors);
})();

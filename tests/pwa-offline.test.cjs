// PWA: manifest, service worker install, full offline reload with data intact.
const { chromium, devices } = require('playwright');
const { check, finish, ROOT } = require('./helpers.cjs');
const fs = require('fs'), path = require('path'), http = require('http');
(async () => {
  const man = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.webmanifest'), 'utf8'));
  check(man.display === 'standalone' && man.icons.some((i) => i.sizes === '512x512'), 'manifest valid: standalone + 512 icon');
  const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  const assets = [...sw.matchAll(/'\.\/([^']*)'/g)].map((m) => m[1]).filter(Boolean);
  check(assets.every((a) => fs.existsSync(path.join(ROOT, a))), 'every service-worker asset exists');
  const jsFiles = fs.readdirSync(path.join(ROOT, 'js')).map((f) => 'js/' + f);
  check(jsFiles.every((f) => assets.includes(f)), 'every JS module is precached');
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  check(!/https?:\/\//.test(html.replace(/xmlns="[^"]*"/g, '')) && !/https?:\/\//.test(fs.readFileSync(path.join(ROOT, 'css/app.css'), 'utf8')), 'no external URLs (fully self-contained)');

  // Serve under a sub-path like GitHub Pages: /fittrack/
  const srv = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (!p.startsWith('/fittrack/')) { res.writeHead(404); return res.end(); }
    p = p.slice('/fittrack'.length); if (p.endsWith('/')) p += 'index.html';
    const f = path.join(ROOT, p);
    if (!fs.existsSync(f)) { res.writeHead(404); return res.end(); }
    const t = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.png': 'image/png', '.webmanifest': 'application/manifest+json' }[path.extname(f)] || 'application/octet-stream';
    res.writeHead(200, { 'content-type': t }); fs.createReadStream(f).pipe(res);
  }).listen(0);
  const url = `http://localhost:${srv.address().port}/fittrack/`;
  const browser = await chromium.launch();
  const { defaultBrowserType, ...iphone } = devices['iPhone 13'];
  const ctx = await browser.newContext(iphone);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url); await page.waitForSelector('#progress');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload(); await page.waitForSelector('#progress');
  check(await page.evaluate(() => !!navigator.serviceWorker.controller), 'service worker controls the page (sub-path scope works)');
  await page.waitForTimeout(600);
  check(await page.locator('#update-banner').count() === 0, 'first install does not show a false “new version” banner');
  // log something
  await page.goto(url + '#/log'); await page.waitForSelector('.segmented');
  await page.click('.segmented button[data-value=run]');
  await page.fill('[name=distance]', '4.2'); await page.fill('[name=dm]', '25'); await page.fill('[name=notes]', 'Deadlift day run');
  await page.click('form button[type=submit]'); await page.waitForTimeout(200);

  await ctx.setOffline(true);
  await page.reload(); await page.waitForSelector('.list-row');
  check(/4.2 km/.test(await page.textContent('.list-row')), 'offline reload works and data is intact');
  for (const r of ['home', 'stats', 'goals', 'body', 'settings']) {
    await page.goto(url + '#/' + r); await page.waitForSelector('.topbar');
  }
  check(true, 'every screen renders offline');
  const page2 = await ctx.newPage();
  await page2.goto(url); await page2.waitForSelector('#progress');
  check(true, 'cold start of a new tab offline works');
  const ok = await page2.evaluate(async () => (await (await fetch('icons/apple-touch-icon.png')).blob()).size > 1000);
  check(ok, 'icons served from cache offline');
  await browser.close(); srv.close();
  finish(errors);
})();

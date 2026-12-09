// Shared Playwright helpers: static server + iPhone-sized page with console error capture.
const { chromium, devices } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json', '.json': 'application/json' };

function serve() {
  return new Promise((res) => {
    const srv = http.createServer((req, resp) => {
      let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      if (p.endsWith('/')) p += 'index.html';
      const f = path.join(ROOT, p);
      if (!f.startsWith(ROOT) || !fs.existsSync(f)) { resp.writeHead(404); return resp.end('nf'); }
      resp.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' });
      fs.createReadStream(f).pipe(resp);
    }).listen(0, () => res({ srv, url: `http://localhost:${srv.address().port}/` }));
  });
}

async function setup({ colorScheme = 'light' } = {}) {
  const { srv, url } = await serve();
  const browser = await chromium.launch();
  const { defaultBrowserType, ...iphone } = devices['iPhone 13'];
  const context = await browser.newContext({ ...iphone, colorScheme, acceptDownloads: true, serviceWorkers: 'block' });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  page.on('dialog', (d) => d.accept());
  const close = async () => { await browser.close(); srv.close(); };
  return { page, context, browser, url, errors, close };
}

let failures = 0;
function check(cond, msg) {
  if (cond) console.log('  ✓ ' + msg); else { failures++; console.log('  ✗ ' + msg); }
}
function finish(errors) {
  check(errors.length === 0, 'no console/page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED');
  process.exitCode = failures ? 1 : 0;
}
module.exports = { setup, check, finish, ROOT };

// Seed data by importing a backup through the real UI.
async function seed(page, url, data) {
  await page.goto(url + '#/settings');
  await page.waitForSelector('#import-file', { state: 'attached' });
  const backup = { app: 'fittrack', schema: 1, exportedAt: new Date().toISOString(), data: { entries: [], types: [], goals: [], body: [], settings: [], ...data } };
  await page.setInputFiles('#import-file', { name: 'seed.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)) });
  await page.click('#import-replace');
  await page.waitForTimeout(300);
}
const pad = (n) => String(n).padStart(2, '0');
const ds = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
function day(offset = 0) { const d = new Date(); d.setHours(12); d.setDate(d.getDate() + offset); return ds(d); }
function weekStartOffset() { return -((new Date().getDay() + 6) % 7); } // days back to Monday
module.exports.seed = seed; module.exports.day = day; module.exports.weekStartOffset = weekStartOffset;

// Serve a switchable root (e.g. an old release extracted from git, then the working tree).
function serveRoots() {
  let root = module.exports.ROOT;
  const T = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
  return new Promise((res) => {
    const srv = http.createServer((req, resp) => {
      let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      if (p.endsWith('/')) p += 'index.html';
      const f = path.join(root, p);
      if (!f.startsWith(root) || !fs.existsSync(f)) { resp.writeHead(404); return resp.end(); }
      resp.writeHead(200, { 'content-type': T[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-store' });
      fs.createReadStream(f).pipe(resp);
    }).listen(0, () => res({ srv, url: `http://localhost:${srv.address().port}/`, setRoot: (r) => { root = r; } }));
  });
}
/** Extract a git ref (default: the released main on GitHub, else tag v2) into a temp dir. */
function extractRelease(ref) {
  const { execSync } = require('child_process');
  const os = require('os');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fittrack-rel-'));
  const r = ref || (() => { try { execSync(`git -C "${ROOT}" rev-parse --verify -q v2`); return 'v2'; } catch { return 'origin/main'; } })();
  execSync(`git -C "${ROOT}" archive ${r} | tar -x -C "${dir}"`);
  return dir;
}
async function launch({ colorScheme = 'light', serviceWorkers = 'block' } = {}) {
  const browser = await chromium.launch();
  const { defaultBrowserType, ...iphone } = devices['iPhone 13'];
  const context = await browser.newContext({ ...iphone, colorScheme, acceptDownloads: true, serviceWorkers });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  page.on('dialog', (d) => d.accept());
  return { browser, context, page, errors };
}
/** Import a backup through the UI (works in every release). */
async function importBackup(page, url, data, mode = 'replace') {
  await page.goto(url + '#/settings');
  await page.waitForSelector('#import-file', { state: 'attached' });
  const backup = { app: 'fittrack', schema: 1, exportedAt: new Date().toISOString(), data };
  await page.setInputFiles('#import-file', { name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)) });
  await page.click(mode === 'replace' ? '#import-replace' : '#import-merge');
  await page.waitForTimeout(400);
}
Object.assign(module.exports, { serveRoots, extractRelease, launch, importBackup });

/** Pick day types in a type picker (value: "" for none, or types joined with "+"). */
async function pickType(page, scope, value) {
  const base = `${scope} .type-picker`;
  await page.click(`${base} .type-chip[data-type=""]`);
  for (const v of String(value).split('+').filter(Boolean)) await page.click(`${base} .type-chip[data-type="${v}"]`);
}
module.exports.pickType = pickType;

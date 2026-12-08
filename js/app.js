import { $, $$, h, toast } from './util.js';
import { state, load } from './state.js';
import * as log from './log.js';
import * as settings from './settings.js';
import * as goals from './goals.js';
import * as body from './body.js';
import * as home from './home.js';
import * as stats from './stats.js';
import * as library from './library.js';
import * as day from './day.js';

const ROUTES = {
  home, log, stats, goals, body, settings, library, day,
};
const DEFAULT_ROUTE = 'home';

const main = () => $('#main');
let current = null;

function route() {
  const [name, ...params] = location.hash.replace(/^#\/?/, '').split('/');
  const key = ROUTES[name] ? name : DEFAULT_ROUTE;
  document.querySelectorAll('.sheet-backdrop').forEach((b) => b.remove()); // sheets belong to the screen they opened on
  const prev = current;
  current = key;
  const ctx = { params, rerender: () => draw(key, ctx) };
  draw(key, ctx);
  $$('.tabbar a').forEach((a) => a.setAttribute('aria-current', a.dataset.route === key ? 'page' : 'false'));
  if (prev !== key) window.scrollTo(0, 0);
}
function draw(key, ctx) {
  try { ROUTES[key].render(main(), ctx); }
  catch (e) { console.error(e); main().replaceChildren(h('p', { class: 'card' }, 'Something went wrong: ' + e.message)); }
}

export function applyTheme() {
  const t = state.settings.theme;
  const dark = t === 'dark' || (t === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  $('meta[name="theme-color"]').setAttribute('content', dark ? '#000000' : '#ffffff');
}

async function start() {
  try { await load(); }
  catch (e) {
    main().replaceChildren(h('div', { class: 'card' }, h('h2', {}, 'Storage unavailable'),
      h('p', {}, 'MyFitnessTracker could not open on-device storage. On iPhone, make sure you are not in Private Browsing. Details: ' + e.message)));
    return;
  }
  applyTheme();
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);
  window.addEventListener('hashchange', route);
  route();
  if (state.repaired) toast(`Merged ${state.repaired.groups + state.repaired.exercises} duplicate muscle groups / exercises`, 4000);
  if (state.upgraded) toast(`Upgraded: ${state.upgraded.exercises} exercises added to your library`, 4000);

  // Ask the browser to keep our data (Safari grants this to Home Screen apps).
  if (navigator.storage?.persist) navigator.storage.persist().catch(() => {});

  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    const hadController = !!navigator.serviceWorker.controller; // false on first install: nothing to "update"
    navigator.serviceWorker.register('./sw.js').then((reg) => {
      reg.addEventListener('updatefound', () => {
        const w = reg.installing;
        w?.addEventListener('statechange', () => {
          if (w.state === 'activated' && navigator.serviceWorker.controller) showUpdateBanner();
        });
      });
    }).catch((e) => console.warn('SW registration failed', e));
  }
}

function showUpdateBanner() {
  if ($('#update-banner')) return;
  document.body.append(h('button', { id: 'update-banner', class: 'update-banner', type: 'button', onclick: () => location.reload() },
    'A new version is ready — tap to reload'));
}

window.__fittrack = { state, toast }; // handy for debugging in the console
start();

// Tiny dependency-free SVG charts: single series, tap/drag tooltip, table view toggle.
import { h, fmtNum, fmtDate, parseDate, daysBetween } from './util.js';

const NS = 'http://www.w3.org/2000/svg';
const W = 340, H = 190, PAD = { l: 40, r: 10, t: 12, b: 24 };
const PW = W - PAD.l - PAD.r, PH = H - PAD.t - PAD.b;

function s(tag, attrs = {}, text) {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v != null) el.setAttribute(k, v);
  if (text != null) el.textContent = text;
  return el;
}

/** "Nice" axis ticks covering [min, max]. */
export function niceTicks(min, max, count = 4) {
  if (min === max) { const d = Math.abs(min) * 0.1 || 1; min -= d; max += d; }
  const raw = (max - min) / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((x) => raw <= x);
  const lo = Math.floor(min / step) * step, hi = Math.ceil(max / step) * step;
  const ticks = [];
  for (let v = lo; v <= hi + step / 2; v += step) ticks.push(Math.round(v * 1e6) / 1e6);
  return ticks;
}
const short = (v, k) => (k ? fmtNum(v / 1000, 1) + 'k' : fmtNum(v, Math.abs(v) < 10 ? 1 : 0));

export function bucketLabel(date, mode) {
  if (mode === 'week') return 'Week of ' + fmtDate(date);
  if (mode === 'month') { const d = parseDate(date); return d.toLocaleString(undefined, { month: 'short', year: 'numeric' }); }
  return fmtDate(date, { weekday: true });
}

function frame(svg, ticks, y) {
  const g = s('g', { class: 'grid' }), ax = s('g', { class: 'axis' });
  const k = Math.max(...ticks.map(Math.abs)) >= 10000; // one format per axis
  for (const t of ticks) {
    g.append(s('line', { x1: PAD.l, x2: W - PAD.r, y1: y(t), y2: y(t) }));
    ax.append(s('text', { x: PAD.l - 6, y: y(t) + 4, 'text-anchor': 'end' }, short(t, k)));
  }
  svg.append(g, ax);
  return ax;
}

function shell(title, svg, tableRows, unit) {
  const tip = h('div', { class: 'chart-tip', hidden: true });
  const wrap = h('div', { class: 'chart' }, svg, tip);
  const table = h('div', { class: 'table-wrap', hidden: true },
    h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Date'), h('th', { class: 'num' }, unit))),
      h('tbody', {}, tableRows.map(([d, v]) => h('tr', {}, h('td', {}, d), h('td', { class: 'num' }, v))))));
  const toggle = h('button', {
    class: 'btn small chart-toggle', type: 'button', 'aria-expanded': 'false',
    onclick: () => { table.hidden = !table.hidden; toggle.textContent = table.hidden ? 'Show table' : 'Hide table'; toggle.setAttribute('aria-expanded', String(!table.hidden)); },
  }, 'Show table');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', title);
  return { el: h('div', {}, wrap, toggle, table), tip, wrap };
}

function showTip(tip, xPct, label, value) {
  tip.hidden = false;
  tip.replaceChildren(h('strong', {}, value), h('span', {}, label));
  tip.style.left = `clamp(60px, ${xPct}%, calc(100% - 60px))`;
}

/**
 * Line chart over time. points: [{date, value}] (sorted), range: {from, to}.
 * goal: optional horizontal target line.
 */
export function lineChart({ title, points, from, to, unit = '', dp = 1, goal = null }) {
  if (!points.length) return h('p', { class: 'chart-empty' }, 'No data in this range');
  const vals = points.map((p) => p.value).concat(goal != null ? [goal] : []);
  const ticks = niceTicks(Math.min(...vals), Math.max(...vals));
  const y0 = ticks[0], y1 = ticks[ticks.length - 1];
  const span = Math.max(1, daysBetween(from, to));
  const x = (d) => PAD.l + (daysBetween(from, d) / span) * PW;
  const y = (v) => PAD.t + PH - ((v - y0) / (y1 - y0)) * PH;

  const svg = s('svg', { viewBox: `0 0 ${W} ${H}` });
  const ax = frame(svg, ticks, y);
  for (const [d, anchor] of [[from, 'start'], [to, 'end']]) ax.append(s('text', { x: x(d), y: H - 6, 'text-anchor': anchor }, fmtDate(d)));
  if (goal != null) {
    svg.append(s('line', { class: 'goal', x1: PAD.l, x2: W - PAD.r, y1: y(goal), y2: y(goal) }),
      s('text', { class: 'goal-label', x: W - PAD.r, y: y(goal) - 5, 'text-anchor': 'end' }, `Goal ${fmtNum(goal, dp)}`));
  }
  svg.append(s('path', { class: 'line', d: points.map((p, i) => `${i ? 'L' : 'M'}${x(p.date).toFixed(1)},${y(p.value).toFixed(1)}`).join('') }));
  if (points.length <= 60) for (const p of points) svg.append(s('circle', { class: 'dot', cx: x(p.date), cy: y(p.value), r: 4 }));
  const cross = s('line', { class: 'cross', y1: PAD.t, y2: PAD.t + PH, visibility: 'hidden' });
  const focus = s('circle', { class: 'dot', r: 6, visibility: 'hidden' });
  svg.append(cross, focus);

  const fmt = (v) => `${fmtNum(v, dp)} ${unit}`.trim();
  const { el, tip } = shell(title, svg, [...points].reverse().map((p) => [fmtDate(p.date, { year: true }), fmt(p.value)]), unit || 'Value');
  const onMove = (ev) => {
    const r = svg.getBoundingClientRect();
    const px = ((ev.clientX - r.left) / r.width) * W;
    let best = points[0];
    for (const p of points) if (Math.abs(x(p.date) - px) < Math.abs(x(best.date) - px)) best = p;
    const cx = x(best.date);
    cross.setAttribute('x1', cx); cross.setAttribute('x2', cx); cross.setAttribute('visibility', 'visible');
    focus.setAttribute('cx', cx); focus.setAttribute('cy', y(best.value)); focus.setAttribute('visibility', 'visible');
    showTip(tip, (cx / W) * 100, fmtDate(best.date, { weekday: true }), fmt(best.value));
  };
  svg.addEventListener('pointerdown', onMove);
  svg.addEventListener('pointermove', onMove);
  svg.addEventListener('pointerleave', (ev) => {
    if (ev.pointerType === 'mouse') { tip.hidden = true; cross.setAttribute('visibility', 'hidden'); focus.setAttribute('visibility', 'hidden'); }
  });
  return el;
}

/** Bar chart. bars: [{date, value}] already bucketed by `mode` (day|week|month). */
export function barChart({ title, bars, mode = 'day', unit = '', dp = 0 }) {
  if (!bars.some((b) => b.value > 0)) return h('p', { class: 'chart-empty' }, 'No data in this range');
  const ticks = niceTicks(0, Math.max(...bars.map((b) => b.value)));
  const top = ticks[ticks.length - 1];
  const y = (v) => PAD.t + PH - (v / top) * PH;
  const n = bars.length, slot = PW / n;
  const bw = Math.max(1, Math.min(24, slot - 2)); // 2px surface gap between bars

  const svg = s('svg', { viewBox: `0 0 ${W} ${H}` });
  const ax = frame(svg, ticks, y);
  const lbl = (d) => (mode === 'month' ? bucketLabel(d, 'month') : fmtDate(d));
  ax.append(s('text', { x: PAD.l, y: H - 6, 'text-anchor': 'start' }, lbl(bars[0].date)),
    s('text', { x: W - PAD.r, y: H - 6, 'text-anchor': 'end' }, lbl(bars[n - 1].date)));
  const fmt = (v) => `${fmtNum(v, dp)} ${unit}`.trim();
  const rects = [];
  const { el, tip } = shell(title, svg, bars.filter((b) => b.value > 0).reverse().map((b) => [bucketLabel(b.date, mode), fmt(b.value)]), unit || 'Value');
  bars.forEach((b, i) => {
    const cx = PAD.l + slot * i + slot / 2;
    let bar = null;
    if (b.value > 0) {
      const x0 = cx - bw / 2, yt = y(b.value), r = Math.min(4, bw / 2, (PAD.t + PH - yt));
      // rounded data-end, square baseline
      bar = s('path', { class: 'bar', d: `M${x0},${PAD.t + PH}V${yt + r}Q${x0},${yt} ${x0 + r},${yt}H${x0 + bw - r}Q${x0 + bw},${yt} ${x0 + bw},${yt + r}V${PAD.t + PH}Z` });
      svg.append(bar);
    }
    rects.push(bar);
    const hit = s('rect', { x: PAD.l + slot * i, y: PAD.t, width: slot, height: PH, fill: 'transparent' });
    const on = () => {
      rects.forEach((r2) => r2?.classList.remove('hl')); bar?.classList.add('hl');
      showTip(tip, (cx / W) * 100, bucketLabel(b.date, mode), fmt(b.value));
    };
    hit.addEventListener('pointerdown', on); hit.addEventListener('pointerenter', on);
    svg.append(hit);
  });
  svg.addEventListener('pointerleave', (ev) => { if (ev.pointerType === 'mouse') { tip.hidden = true; rects.forEach((r2) => r2?.classList.remove('hl')); } });
  return el;
}

import { h, fmtNum, fmtDuration } from './util.js';
import { METRICS, BUILTIN } from './calc.js';
import { state } from './state.js';

const SVG = 'http://www.w3.org/2000/svg';
const svg = (tag, attrs) => {
  const el = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  return el;
};

/** Progress ring: done/target in the centre, remaining underneath. */
export function ring({ pct, met, center, centerSub, label }) {
  const r = 46, c = 2 * Math.PI * r;
  const s = svg('svg', { viewBox: '0 0 112 112', role: 'img', 'aria-label': label });
  s.append(
    svg('circle', { class: 'track', cx: 56, cy: 56, r, fill: 'none', 'stroke-width': 12 }),
    svg('circle', { class: 'bar', cx: 56, cy: 56, r, fill: 'none', 'stroke-width': 12, 'stroke-linecap': 'round',
      'stroke-dasharray': c, 'stroke-dashoffset': c * (1 - Math.max(0, Math.min(1, pct))), opacity: pct > 0 ? 1 : 0 }));
  return h('div', { class: 'ring' + (met ? ' met' : '') }, s,
    h('div', { class: 'ring-label', 'aria-hidden': 'true' }, h('strong', {}, center), h('span', {}, centerSub)));
}

/** 12500 -> "12.5k" so the label fits inside the ring. */
export function compact(n, dp = 0) {
  return n >= 10000 ? fmtNum(n / 1000, 1) + 'k' : fmtNum(n, dp);
}

export function fmtMetric(metric, v) {
  if (metric === 'duration') return fmtDuration(v);
  return fmtNum(v, METRICS[metric]?.dp ?? 1);
}

export function activityLabel(key) {
  if (!key || key === 'any') return '';
  if (key.startsWith('custom:')) return state.types.find((t) => 'custom:' + t.id === key)?.name || 'Custom';
  return BUILTIN.find((b) => b.key === key)?.name || key;
}

export function goalTitle(g) {
  const a = g.metric === 'sets' && g.exercise ? g.exercise : activityLabel(g.activity);
  return METRICS[g.metric].label + (a ? ` · ${a}` : '');
}

const SINGULAR = { sets: 'set', steps: 'step', days: 'day' };

/** A tappable card with ring + title + remaining text for one goal's progress. */
export function goalRingCard(g, p, onTap) {
  const unit = METRICS[g.metric].unit;
  const centerVal = g.metric === 'duration' ? fmtNum(p.done, 0) : fmtMetric(g.metric, p.done);
  const left = g.metric === 'duration' ? '' : ' ' + (p.remaining === 1 ? SINGULAR[unit] || unit : unit);
  const sub = p.met ? 'Goal met ✓' : `${fmtMetric(g.metric, p.remaining)}${left} to go`;
  const label = `${goalTitle(g)}: ${fmtMetric(g.metric, p.done)} of ${fmtMetric(g.metric, p.target)} ${unit}. ${p.met ? 'Goal met.' : sub + '.'}`;
  return h('button', { class: 'ring-card', type: 'button', onclick: onTap, 'aria-label': label, dataset: { goal: g.id } },
    ring({ pct: p.pct, met: p.met, center: centerVal, centerSub: `of ${compact(p.target, METRICS[g.metric].dp)} ${unit}`, label }),
    h('span', { class: 'ring-title' }, goalTitle(g)),
    h('span', { class: 'ring-sub' + (p.met ? ' met' : '') }, sub));
}

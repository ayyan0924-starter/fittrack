import { h, fmtNum } from './util.js';
import { METRICS } from './calc.js';
import { targetTitle, targetSpec, fmtTargetValue, fmtDone } from './targets.js';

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

/** A tappable card with ring + title + remaining text for one goal (or plan target). p = evalTarget result. */
export function goalRingCard(g, p, onTap) {
  const unit = g.metric === 'sets' ? 'sets' : METRICS[g.metric].unit;
  const center = g.metric === 'duration' ? fmtNum(p.done, 0) : compact(p.done, METRICS[g.metric]?.dp ?? 0);
  const sub = p.met ? 'Goal met ✓' : `${fmtTargetValue(g, p.remaining)} to go`;
  const title = targetTitle(g);
  const spec = targetSpec(g);
  const label = `${title}: ${fmtDone(g, p.done)} of ${spec}. ${p.met ? 'Goal met.' : sub + '.'}`;
  return h('button', { class: 'ring-card', type: 'button', onclick: onTap, 'aria-label': label, dataset: { goal: g.id || '' } },
    ring({ pct: p.pct, met: p.met, center, centerSub: `of ${compact(p.target, METRICS[g.metric]?.dp ?? 0)} ${unit}`, label }),
    h('span', { class: 'ring-title' }, title),
    p.detail ? h('span', { class: 'ring-spec' }, spec) : null,
    p.detail ? h('span', { class: 'ticks', 'aria-hidden': 'true' }, p.detail.map((d) => h('span', { class: d.done ? 'tick on' : 'tick' }, d.done ? '✓' : '○'))) : null,
    h('span', { class: 'ring-sub' + (p.met ? ' met' : '') }, sub));
}

// Shared target editor + labels. A "target" is used by recurring goals, templates, the weekly
// schedule and single-date plans:  {metric, target, groupId?, exerciseId?, reps?, w?, unit?, list?, activity?}
import { h, fmtNum, fmtDuration, num, field } from './util.js';
import { state, sortedGroups, exerciseById, groupName } from './state.js';
import { METRICS, BUILTIN } from './calc.js';
import { UNITS, fmtW, isDetailed, targetSets } from './strength.js';
import { pickExercise } from './gymform.js';

export const KINDS = [
  { k: 'group', label: 'Muscle group — sets' },
  { k: 'exercise', label: 'Exercise — sets × reps × weight' },
  { k: 'allsets', label: 'All gym sets' },
  { k: 'km', label: 'Cardio — distance (km)' },
  { k: 'duration', label: 'Cardio — duration (min)' },
  { k: 'steps', label: 'Steps' },
  { k: 'calories', label: 'Cardio — calories (kcal)' },
  { k: 'gymDays', label: 'Gym days' },
  { k: 'activeDays', label: 'Active days' },
];
export const STRENGTH_KINDS = ['group', 'exercise'];
export const kindOf = (t) => (t.metric === 'sets' ? (t.exerciseId ? 'exercise' : t.groupId ? 'group' : 'allsets') : t.metric);

function activityName(key) {
  if (!key || key === 'any') return '';
  if (key.startsWith('custom:')) return state.types.find((t) => 'custom:' + t.id === key)?.name || 'Custom';
  return BUILTIN.find((b) => b.key === key)?.name || key;
}
export function exerciseLabel(id) { return exerciseById(id)?.name || 'Deleted exercise'; }

/** "Chest", "Bench press", "Distance · Run", "Sets" … */
export function targetTitle(t) {
  const k = kindOf(t);
  if (k === 'group') return `${groupName(t.groupId)} sets`;
  if (k === 'exercise') return exerciseLabel(t.exerciseId);
  if (k === 'allsets') return 'Sets (all exercises)';
  const a = activityName(t.activity);
  return METRICS[t.metric].label + (a ? ` · ${a}` : '');
}
/** Target description: "3 × 8 × 60 kg", "8 × 60 kg · 6 × 65 kg", "12 sets", "10,000 steps". */
export function targetSpec(t) {
  const unit = t.unit || exerciseById(t.exerciseId)?.unit || 'kg';
  if (kindOf(t) === 'exercise' && isDetailed(t)) {
    if (t.list?.length) return t.list.map((s) => `${s.reps ?? 'any'} × ${s.w == null ? 'any' : fmtW(unit, s.w)}`).join(' · ');
    return `${t.target} × ${t.reps ?? 'any reps'}${t.w != null ? ' × ' + fmtW(unit, t.w) : ''}`;
  }
  return fmtTargetValue(t, t.target);
}
export function fmtTargetValue(t, v) {
  if (t.metric === 'sets') return `${fmtNum(v, 0)} set${v === 1 ? '' : 's'}`;
  if (t.metric === 'duration') return fmtDuration(v);
  const m = METRICS[t.metric];
  const unit = v === 1 && m.unit.endsWith('s') ? m.unit.slice(0, -1) : m.unit;
  return `${fmtNum(v, m.dp)} ${unit}`;
}

/**
 * Editor for one target. Returns { el, read } where read() gives a target object or throws an Error.
 * opts.kinds limits the choices; opts.period ('daily'|'weekly'|'monthly') bounds day-count targets.
 * opts.multiGroup (new targets only): "Muscle group — sets" lists every group with its own sets
 * field, so several groups can be set at once; readAll() then returns one target per ticked group.
 */
export function targetEditor(init = {}, opts = {}) {
  const kinds = KINDS.filter((k) => !opts.kinds || opts.kinds.includes(k.k));
  let kind = init.metric ? kindOf(init) : kinds[0].k;
  let ex = init.exerciseId ? exerciseById(init.exerciseId) : null;
  let perSet = !!init.list?.length;
  let rows = init.list?.length ? init.list.map((s) => ({ ...s })) : [];
  const kindSel = h('select', { name: 't_kind' }, kinds.map((k) => h('option', { value: k.k, selected: k.k === kind }, k.label)));
  const body = h('div', { class: 'form' });
  const target = h('input', { name: 't_target', type: 'text', inputmode: 'decimal', autocomplete: 'off', value: init.target ?? '' });
  const groupSel = h('select', { name: 't_group' }, sortedGroups().filter((g) => !g.unassigned || g.id === init.groupId)
    .map((g) => h('option', { value: g.id, selected: g.id === init.groupId }, g.name)));
  const multi = !!opts.multiGroup && !init.metric;
  const groupRows = multi ? sortedGroups().filter((g) => !g.unassigned).map((g) => {
    const box = h('input', { type: 'checkbox', name: `t_gpick_${g.id}`, 'aria-label': g.name });
    const sets = h('input', { type: 'text', inputmode: 'numeric', name: `t_gsets_${g.id}`, placeholder: 'sets', 'aria-label': `${g.name} target sets`, autocomplete: 'off' });
    sets.addEventListener('input', () => { box.checked = sets.value.trim() !== ''; });
    box.addEventListener('change', () => { if (box.checked && !sets.value.trim()) sets.focus(); });
    return { g, box, sets, el: h('label', { class: 'group-pick', dataset: { group: g.id } }, box, h('span', {}, g.name), sets) };
  }) : null;
  const reps = h('input', { name: 't_reps', type: 'text', inputmode: 'numeric', placeholder: 'any', value: init.reps ?? '' });
  const w = h('input', { name: 't_w', type: 'text', inputmode: 'decimal', placeholder: 'any', value: init.w ?? '' });
  const actSel = h('select', { name: 't_activity' });
  const perSetBox = h('input', { type: 'checkbox', name: 't_perset', checked: perSet });
  perSetBox.addEventListener('change', () => {
    perSet = perSetBox.checked;
    if (perSet && !rows.length) {
      const n = Math.max(1, Math.min(20, Number(num(target.value)) || 3));
      rows = Array.from({ length: n }, () => ({ reps: num(reps.value), w: num(w.value) }));
    }
    draw();
  });
  const unitOfEx = () => (init.exerciseId === ex?.id && init.unit) || ex?.unit || 'kg';

  function activityOptions() {
    const custom = state.types.filter((t) => kind !== 'km' || t.distance !== false).map((t) => ['custom:' + t.id, t.name]);
    const opts2 = [['any', 'All activities'], ['walk', 'Walk'], ['run', 'Run'], ...custom];
    actSel.replaceChildren(...opts2.map(([v, l]) => h('option', { value: v, selected: v === (init.activity || 'any') }, l)));
  }
  function setRows() {
    const unit = unitOfEx();
    return h('div', { class: 'stack tight' },
      h('div', { class: 'set-row head', 'aria-hidden': 'true' }, h('span', {}, '#'), h('span', {}, 'Reps ≥'), h('span'), h('span', {}, UNITS[unit].field + (UNITS[unit].lower ? ' ≤' : ' ≥')), h('span')),
      ...rows.map((r, i) => {
        const ri = h('input', { type: 'text', inputmode: 'numeric', name: `t_reps_${i}`, value: r.reps ?? '', placeholder: 'any', 'aria-label': `Target set ${i + 1} reps` });
        const wi = h('input', { type: 'text', inputmode: 'decimal', name: `t_w_${i}`, value: r.w ?? '', placeholder: 'any', 'aria-label': `Target set ${i + 1} weight` });
        ri.addEventListener('input', () => { r.reps = ri.value; }); wi.addEventListener('input', () => { r.w = wi.value; });
        return h('div', { class: 'set-row', dataset: { tset: i } }, h('span', { class: 'set-n' }, `${i + 1}`), ri, h('span', { class: 'muted' }, '×'), wi,
          h('button', { class: 'icon-btn danger', type: 'button', 'aria-label': `Remove target set ${i + 1}`, disabled: rows.length === 1, onclick: () => { rows.splice(i, 1); draw(); } }, '✕'));
      }),
      h('div', { class: 'btn-row' },
        h('button', { class: 'btn small', type: 'button', id: 't-add-set', onclick: () => { rows.push({ ...(rows[rows.length - 1] || {}) }); draw(); } }, '+ Add target set')));
  }
  function draw() {
    const parts = [];
    if (kind === 'group' && multi) {
      parts.push(h('div', { class: 'field' }, h('span', { class: 'field-label' }, 'Muscle groups & target sets'),
        h('div', { class: 'group-picks' }, groupRows.map((r) => r.el)),
        h('span', { class: 'field-hint' }, 'Tick as many groups as you like, each with its own sets. Each becomes its own goal. Sets of every exercise whose primary group it is count.')));
    } else if (kind === 'group') parts.push(field('Muscle group', groupSel), field('Target sets', target, 'Sets of every exercise whose primary group this is.'));
    else if (kind === 'exercise') {
      const exBtn = h('button', { class: 'btn picker', type: 'button', id: 't-pick-exercise', onclick: () => pickExercise((x) => { ex = x; draw(); }) },
        ex ? h('span', {}, h('strong', {}, ex.name), h('span', { class: 'muted' }, ` · ${UNITS[unitOfEx()].label} · change`)) : 'Choose exercise…');
      parts.push(h('div', { class: 'field' }, h('span', { class: 'field-label' }, 'Exercise'), exBtn));
      parts.push(h('label', { class: 'check' }, perSetBox, h('span', {}, 'Set by set (different reps / weight per set)')));
      if (perSet) parts.push(setRows());
      else {
        w.placeholder = 'any';
        parts.push(h('div', { class: 'row3' }, field('Sets', target), field('Reps ≥', reps), field(UNITS[unitOfEx()].field + (UNITS[unitOfEx()].lower ? ' ≤' : ' ≥'), w)));
      }
      parts.push(h('p', { class: 'muted small' }, UNITS[unitOfEx()].lower
        ? 'A logged set counts when its reps are at or above the target and it had the same or fewer plates removed. Leave blank for “any”.'
        : 'A logged set counts when its reps and weight are at or above the target. Leave reps or weight blank for “any”.'));
    } else if (kind === 'allsets') parts.push(field('Target sets', target));
    else {
      const labels = { km: 'Target distance (km)', duration: 'Target duration (minutes)', steps: 'Target steps', calories: 'Target calories (kcal)', gymDays: 'Target gym days', activeDays: 'Target active days' };
      parts.push(field(labels[kind], target));
      if (['km', 'duration', 'calories'].includes(kind)) { activityOptions(); parts.push(field('Counts', actSel)); }
    }
    body.replaceChildren(...parts);
  }
  kindSel.addEventListener('change', () => { kind = kindSel.value; draw(); });
  draw();

  function read() {
    const t = { metric: ['group', 'exercise', 'allsets'].includes(kind) ? 'sets' : kind };
    if (kind === 'exercise') {
      if (!ex) throw new Error('Choose an exercise.');
      t.exerciseId = ex.id; t.unit = unitOfEx();
      if (perSet) {
        const list = rows.map((r) => ({ reps: num(r.reps), w: num(r.w) }));
        for (const [i, s] of list.entries()) {
          if (s.reps != null && !(Number.isInteger(s.reps) && s.reps > 0)) throw new Error(`Target set ${i + 1}: reps must be a whole number above 0.`);
          if (s.w != null && s.w < 0) throw new Error(`Target set ${i + 1}: weight can’t be negative.`);
        }
        t.list = list; t.target = list.length;
        return t;
      }
      const r = num(reps.value), wv = num(w.value);
      if (reps.value.trim() && !(Number.isInteger(r) && r > 0)) throw new Error('Reps must be a whole number above 0.');
      if (w.value.trim() && !(wv >= 0)) throw new Error('Weight can’t be negative.');
      if (r != null) t.reps = r;
      if (wv != null) t.w = wv;
    }
    if (kind === 'group') t.groupId = groupSel.value;
    const v = num(target.value);
    if (!(v > 0)) throw new Error('Enter a target above 0.');
    if (t.metric === 'sets' && !Number.isInteger(v)) throw new Error('Sets must be a whole number.');
    if (['gymDays', 'activeDays'].includes(kind) && opts.period) {
      const max = { daily: 1, weekly: 7, monthly: 31 }[opts.period];
      if (v > max) throw new Error(`A ${opts.period} goal can have at most ${max} day${max > 1 ? 's' : ''}.`);
    }
    t.target = v;
    if (['km', 'duration', 'calories'].includes(kind) && actSel.value && actSel.value !== 'any') t.activity = actSel.value;
    return t;
  }
  /** All targets: several when muscle groups were ticked, otherwise just read(). */
  function readAll() {
    if (!(multi && kind === 'group')) return [read()];
    const picked = groupRows.filter((r) => r.box.checked);
    if (!picked.length) throw new Error('Tick at least one muscle group.');
    return picked.map((r) => {
      const v = num(r.sets.value);
      if (!(Number.isInteger(v) && v > 0)) throw new Error(`${r.g.name}: target sets must be a whole number above 0.`);
      return { metric: 'sets', groupId: r.g.id, target: v };
    });
  }
  return { el: h('div', { class: 'form' }, field('Target', kindSel), body), read, readAll };
}

export const fmtDone = (t, v) => (t.metric === 'duration' ? fmtDuration(v) : fmtNum(v, METRICS[t.metric]?.dp ?? 0));

/** Compact progress line for one evaluated target, with set-by-set ticks. */
export function progressLine(t, p) {
  const left = p.met ? 'Done ✓' : `${fmtTargetValue(t, p.remaining)} to go`;
  const ticks = p.detail ? h('span', { class: 'ticks', 'aria-label': `${p.done} of ${p.target} target sets done` },
    p.detail.map((d) => h('span', { class: d.done ? 'tick on' : 'tick' }, d.done ? '✓' : '○'))) : null;
  return h('div', { class: 'progress-line' + (p.met ? ' met' : '') },
    h('div', { class: 'pl-head' }, h('strong', {}, targetTitle(t)), h('span', { class: 'pl-left' }, left)),
    h('div', { class: 'pl-sub muted small' }, `${fmtDone(t, p.done)} of ${targetSpec(t)}`),
    h('div', { class: 'bar-track', 'aria-hidden': 'true' }, h('div', { class: 'bar-fill', style: `width:${Math.round(p.pct * 100)}%` })),
    ticks);
}

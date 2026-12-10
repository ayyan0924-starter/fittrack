import { h, todayStr, fmtDate, fmtNum, num, uid, toast, openSheet, field } from './util.js';
import { state, save, remove, setSetting, byNewest } from './state.js';
import { latestBody } from './calc.js';
import { topbar } from './log.js';

export const extras = []; // hook for the dashboard stage to add charts to this page

export function render(main, ctx) {
  const ms = state.settings.measurements;
  const goals = state.settings.bodyGoals || { weight: null, m: {} };
  const latest = latestBody(state.body);
  const records = [...state.body].sort(byNewest);

  // ---- weight ----
  const w = latest.weight;
  const first = [...state.body].filter((r) => r.weight != null).sort((a, b) => a.date.localeCompare(b.date))[0];
  const weightCard = h('div', { class: 'card', id: 'weight-card' },
    h('div', { class: 'card-head' }, h('h2', { class: 'card-title' }, 'Weight'),
      w ? h('span', { class: 'muted small' }, 'as of ' + fmtDate(w.date)) : null),
    w ? h('div', { class: 'big-stat' }, h('strong', {}, fmtNum(w.value, 1)), h('span', { class: 'muted' }, 'kg'))
      : h('p', { class: 'muted' }, 'No weight logged yet.'),
    h('div', { class: 'tiles' },
      tile(goals.weight != null ? fmtNum(goals.weight, 1) + ' kg' : '–', 'Goal'),
      ...[w && goals.weight != null ? weightToGo(w.value, goals.weight) : ['–', 'To goal']].map(([v, l]) => tile(v, l)),
      sinceTile(w, first, goals.weight)));

  // ---- measurements ----
  const table = h('table', {},
    h('thead', {}, h('tr', {}, h('th', {}, 'cm'), h('th', { class: 'num' }, 'Current'), h('th', { class: 'num' }, 'Goal'), h('th', { class: 'num' }, 'To goal'))),
    h('tbody', {}, ms.map((m) => {
      const cur = latest.m[m.key]?.value, goal = goals.m?.[m.key];
      return h('tr', { dataset: { m: m.key } },
        h('td', {}, m.label),
        h('td', { class: 'num' }, cur != null ? fmtNum(cur, 1) : '–'),
        h('td', { class: 'num' }, goal != null ? fmtNum(goal, 1) : '–'),
        h('td', { class: 'num' }, cur != null && goal != null ? toGo(cur, goal, '') : '–'));
    })));
  const measCard = h('div', { class: 'card' },
    h('div', { class: 'card-head' }, h('h2', { class: 'card-title' }, 'Measurements'),
      h('button', { class: 'btn small', type: 'button', id: 'manage-meas', onclick: () => manageSheet(ctx) }, 'Edit list')),
    h('div', { class: 'table-wrap' }, table));

  // ---- history ----
  const hist = h('div', { class: 'card' }, h('h2', { class: 'card-title' }, 'History'));
  if (!records.length) hist.append(h('p', { class: 'muted' }, 'Log your weight and measurements to build a dated history.'));
  for (const r of records) {
    const parts = [];
    if (r.weight != null) parts.push(`${fmtNum(r.weight, 1)} kg`);
    for (const m of ms) if (r.m?.[m.key] != null) parts.push(`${m.label} ${fmtNum(r.m[m.key], 1)}`);
    hist.append(h('button', { class: 'list-row', type: 'button', dataset: { id: r.id }, onclick: () => logSheet(ctx, r) },
      h('span', { class: 'list-main' }, h('span', { class: 'list-title' }, fmtDate(r.date, { weekday: true })),
        h('span', { class: 'list-sub' }, parts.join(' · ') || r.notes || '')),
      h('span', { class: 'chev', 'aria-hidden': 'true' }, '›')));
  }

  main.replaceChildren(
    topbar('Body', h('button', { class: 'btn small primary', type: 'button', id: 'log-body', onclick: () => logSheet(ctx) }, '+ Log')),
    h('section', { class: 'stack' }, weightCard, measCard,
      h('button', { class: 'btn', type: 'button', id: 'body-goals', onclick: () => goalsSheet(ctx) }, 'Set weight & measurement goals'),
      ...extras.map((fn) => fn(ctx)), hist));
}

/** Change since the first weigh-in: green when it brought you closer to your goal, red when further away (said in words too). */
function sinceTile(w, first, goal) {
  if (!w || !first || first.date === w.date) return tile('–', first ? 'Since ' + fmtDate(first.date) : 'Change');
  const t = tile([signed(w.value - first.weight), h('small', {}, ' kg')], 'Since ' + fmtDate(first.date));
  t.id = 'since-start';
  if (goal == null) return t;
  const before = Math.abs(first.weight - goal), now = Math.abs(w.value - goal);
  if (Math.abs(before - now) < 0.05) return t;
  const good = now < before;
  t.classList.add(good ? 'good' : 'bad');
  t.append(h('em', { class: 'tile-note' }, good ? '✓ On track' : '✕ Off track'));
  return t;
}
const tile = (v, label) => h('div', { class: 'tile' }, h('strong', {}, v), h('span', {}, label));
const signed = (d) => (d > 0 ? '+' : d < 0 ? '−' : '±') + fmtNum(Math.abs(d), 1);
function weightToGo(cur, goal) {
  const d = goal - cur;
  if (Math.abs(d) < 0.05) return ['✓', 'At goal'];
  return [`${fmtNum(Math.abs(d), 1)} kg`, `to ${d < 0 ? 'lose' : 'gain'}`];
}
function toGo(cur, goal, unit) {
  const d = goal - cur;
  if (Math.abs(d) < 0.05) return 'At goal ✓';
  return `${fmtNum(Math.abs(d), 1)}${unit ? ' ' + unit : ''} ${d < 0 ? '↓' : '↑'}`;
}

function measureInput(name, value) {
  return h('input', { name, type: 'text', inputmode: 'decimal', autocomplete: 'off', value: value ?? '' });
}

/** Add or edit a dated body record. Adding on a date that already has a record merges into it. */
export function logSheet(ctx, existing) {
  const ms = state.settings.measurements;
  const r = existing || {};
  const date = h('input', { name: 'date', type: 'date', value: r.date || todayStr(), required: true });
  const weight = measureInput('weight', r.weight);
  const inputs = Object.fromEntries(ms.map((m) => [m.key, measureInput('m_' + m.key, r.m?.[m.key])]));
  const notes = h('input', { name: 'notes', type: 'text', placeholder: 'optional', value: r.notes || '' });
  const err = h('p', { class: 'form-error', role: 'alert' });
  const pairs = [];
  for (let i = 0; i < ms.length; i += 2) pairs.push(h('div', { class: 'row2' }, ms.slice(i, i + 2).map((m) => field(m.label + ' (cm)', inputs[m.key]))));

  const form = h('form', { class: 'form', novalidate: true },
    field('Date', date), field('Weight (kg)', weight),
    h('p', { class: 'muted small' }, 'Leave blank anything you didn’t measure.'),
    pairs, field('Notes', notes), err,
    h('div', { class: 'btn-row' },
      h('button', { class: 'btn primary', type: 'submit' }, existing ? 'Save changes' : 'Save'),
      existing ? h('button', {
        class: 'btn danger', type: 'button', onclick: async () => {
          if (!confirm('Delete this record?')) return;
          await remove('body', existing.id); sheet.close(); toast('Deleted'); ctx.rerender();
        },
      }, 'Delete') : null));

  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    if (!date.value) { err.textContent = 'Pick a date.'; return; }
    const wv = num(weight.value);
    if (weight.value.trim() && !(wv > 0)) { err.textContent = 'Weight must be a positive number.'; return; }
    const m = { ...(existing?.m || {}) };
    for (const meas of ms) {
      const raw = inputs[meas.key].value.trim();
      if (!raw) { delete m[meas.key]; continue; }
      const v = num(raw);
      if (!(v > 0)) { err.textContent = `${meas.label} must be a positive number.`; return; }
      m[meas.key] = v;
    }
    if (wv == null && !Object.keys(m).length) { err.textContent = 'Enter a weight or at least one measurement.'; return; }
    let rec = { ...r, date: date.value, weight: wv ?? undefined, m, notes: notes.value.trim() || undefined };
    if (!existing) {
      const same = state.body.find((x) => x.date === rec.date);
      if (same) rec = { ...same, weight: wv ?? same.weight, m: { ...same.m, ...m }, notes: rec.notes || same.notes };
    }
    if (rec.weight == null) delete rec.weight;
    await save('body', rec);
    sheet.close(); toast(existing ? 'Updated' : 'Saved ✓'); ctx.rerender();
  });
  const sheet = openSheet(existing ? 'Edit body record' : 'Log body', form);
}

function goalsSheet(ctx) {
  const ms = state.settings.measurements;
  const g = state.settings.bodyGoals || { weight: null, m: {} };
  const weight = measureInput('goal_weight', g.weight);
  const inputs = Object.fromEntries(ms.map((m) => [m.key, measureInput('goal_' + m.key, g.m?.[m.key])]));
  const err = h('p', { class: 'form-error', role: 'alert' });
  const pairs = [];
  for (let i = 0; i < ms.length; i += 2) pairs.push(h('div', { class: 'row2' }, ms.slice(i, i + 2).map((m) => field(m.label + ' (cm)', inputs[m.key]))));
  const form = h('form', { class: 'form', novalidate: true },
    field('Goal weight (kg)', weight), pairs,
    h('p', { class: 'muted small' }, 'Leave blank for no goal.'), err,
    h('button', { class: 'btn primary', type: 'submit' }, 'Save goals'));
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const out = { weight: null, m: {} };
    const all = [['Goal weight', weight, (v) => { out.weight = v; }],
      ...ms.map((m) => [m.label, inputs[m.key], (v) => { out.m[m.key] = v; }])];
    for (const [label, el, set] of all) {
      if (!el.value.trim()) continue;
      const v = num(el.value);
      if (!(v > 0)) { err.textContent = `${label} must be a positive number.`; return; }
      set(v);
    }
    await setSetting('bodyGoals', out);
    sheet.close(); toast('Goals saved'); ctx.rerender();
  });
  const sheet = openSheet('Body goals', form);
}

function manageSheet(ctx) {
  const list = h('div');
  const draw = () => {
    list.replaceChildren(...state.settings.measurements.map((m) => h('div', { class: 'list-row static' },
      h('span', { class: 'list-main' }, h('span', { class: 'list-title' }, m.label),
        h('span', { class: 'list-sub' }, m.custom ? 'Custom' : 'Built-in')),
      m.custom ? h('button', {
        class: 'btn small danger', type: 'button', 'aria-label': 'Remove ' + m.label, onclick: async () => {
          if (!confirm(`Remove “${m.label}”? Values already logged stay in your backups but are hidden.`)) return;
          await setSetting('measurements', state.settings.measurements.filter((x) => x.key !== m.key));
          draw(); ctx.rerender();
        },
      }, 'Remove') : null)));
  };
  draw();
  const name = h('input', { type: 'text', name: 'new_measure', autocapitalize: 'words', placeholder: 'e.g. Neck, Calves, Forearm' });
  const err = h('p', { class: 'form-error', role: 'alert' });
  const form = h('form', { class: 'form' }, field('Add a measurement', name), err,
    h('button', { class: 'btn primary', type: 'submit' }, 'Add'));
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const n = name.value.trim();
    if (!n) { err.textContent = 'Enter a name.'; return; }
    if (state.settings.measurements.some((m) => m.label.toLowerCase() === n.toLowerCase())) { err.textContent = 'Already in the list.'; return; }
    err.textContent = '';
    await setSetting('measurements', [...state.settings.measurements, { key: 'c_' + uid(), label: n, custom: true }]);
    name.value = ''; draw(); ctx.rerender(); toast(`Added “${n}”`);
  });
  openSheet('Measurements', h('div', { class: 'stack' }, list, form));
}

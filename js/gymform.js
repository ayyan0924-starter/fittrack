// Gym logging: pick an exercise from the library, log sets (same for all, or set by set) in the
// exercise's unit (kg / plates / full stack + extra plates), detect new PRs.
import { h, todayStr, fmtDate, num, toast, openSheet, field, segmented } from './util.js';
import { state, save, remove, sortedGroups, exerciseById, groupName, byNewest } from './state.js';
import { normEx } from './calc.js';
import { UNITS, setsOf, fmtSets, beats } from './strength.js';
import { prFor, fmtPR, exerciseSheet } from './library.js';

/** Searchable exercise picker grouped by muscle group. */
export function pickExercise(onPick) {
  const search = h('input', { type: 'search', name: 'pick_search', placeholder: 'Search exercises', autocomplete: 'off' });
  const list = h('div', { class: 'pick-list' });
  const draw = () => {
    const q = normEx(search.value);
    const parts = [];
    for (const g of sortedGroups()) {
      const xs = state.exercises.filter((x) => x.groupId === g.id && (!q || normEx(x.name).includes(q))).sort((a, b) => a.name.localeCompare(b.name));
      if (!xs.length) continue;
      parts.push(h('h3', { class: 'list-day' }, g.name), ...xs.map((x) => h('button', {
        class: 'list-row', type: 'button', dataset: { ex: x.id }, onclick: () => { sheet.close(); onPick(x); },
      }, h('span', { class: 'list-main' }, h('span', { class: 'list-title' }, x.name), h('span', { class: 'list-sub' }, UNITS[x.unit].label)))));
    }
    if (!parts.length) parts.push(h('p', { class: 'muted' }, q ? 'No exercise with that name.' : 'Your library is empty.'));
    list.replaceChildren(...parts);
  };
  search.addEventListener('input', draw);
  draw();
  const add = h('button', {
    class: 'btn', type: 'button', id: 'pick-new',
    onclick: () => { sheet.close(); exerciseSheet({ rerender: () => {} }, null, { name: search.value }, onPick); },
  }, '+ New exercise');
  const sheet = openSheet('Choose exercise', h('div', { class: 'stack' }, search, add, list));
  setTimeout(() => search.focus(), 250);
}

const lastLog = (exId, notId) => state.entries.filter((e) => e.type === 'gym' && e.exerciseId === exId && e.id !== notId).sort(byNewest)[0];
const isUniform = (sets) => sets.length > 0 && sets.every((s) => s.reps === sets[0].reps && (s.w ?? null) === (sets[0].w ?? null));

export function gymForm(entry, { onSaved, onDeleted, date } = {}) {
  const e = entry || {};
  let ex = e.exerciseId ? exerciseById(e.exerciseId) : null;
  if (!entry && sessionStorage.getItem('lastExercise')) ex = exerciseById(sessionStorage.getItem('lastExercise')) || null;
  // An entry keeps the unit it was logged in; new logs use the exercise's unit.
  const unitNow = () => (entry && ex?.id === e.exerciseId ? e.unit || 'kg' : ex?.unit || 'kg');
  let mode = entry && !isUniform(setsOf(e)) ? 'each' : 'same';
  let rows = entry ? setsOf(e).map((s) => ({ ...s })) : [];

  const dateIn = h('input', { name: 'date', type: 'date', value: e.date || date || todayStr(), required: true });
  const exBtn = h('button', { class: 'btn picker', type: 'button', id: 'pick-exercise', onclick: () => pickExercise((x) => { ex = x; onExerciseChange(true); }) });
  const exInfo = h('div', { class: 'muted small', id: 'ex-info' });
  const setsHost = h('div', { class: 'stack tight' });
  const notes = h('input', { name: 'notes', type: 'text', placeholder: 'optional', value: e.notes || '' });
  const err = h('p', { class: 'form-error', role: 'alert' });
  const uniform = {
    sets: h('input', { name: 'sets', type: 'text', inputmode: 'numeric', autocomplete: 'off' }),
    reps: h('input', { name: 'reps', type: 'text', inputmode: 'numeric', autocomplete: 'off' }),
    w: h('input', { name: 'weight', type: 'text', inputmode: 'decimal', autocomplete: 'off' }),
  };
  if (entry && mode === 'same') {
    const s0 = setsOf(e)[0] || {};
    uniform.sets.value = setsOf(e).length; uniform.reps.value = s0.reps ?? ''; uniform.w.value = s0.w ?? '';
  }
  const modeSeg = segmented([{ value: 'same', label: 'Same for all sets' }, { value: 'each', label: 'Set by set' }], mode, (v) => {
    if (v === mode) return;
    if (v === 'each') rows = readUniform(true);
    else { const r = readRows(true); if (r.length) { uniform.sets.value = r.length; uniform.reps.value = r[0].reps ?? ''; uniform.w.value = r[0].w ?? ''; } }
    mode = v; drawSets();
  });

  function wPlaceholder() { return { kg: 'blank = bodyweight', plates: 'plates', stack: '0 = stack', minus: '0 = full stack' }[unitNow()]; }
  function onExerciseChange(fromPicker) {
    exBtn.replaceChildren(ex ? h('span', {}, h('strong', {}, ex.name), h('span', { class: 'muted' }, ' · change')) : 'Choose exercise…');
    if (!ex) { exInfo.textContent = 'Pick from your exercise library, or add a new one.'; drawSets(); return; }
    const pr = prFor(ex.id, unitNow());
    const last = lastLog(ex.id, e.id);
    exInfo.replaceChildren(`${groupName(ex.groupId)} · ${UNITS[unitNow()].label}`, h('br'),
      `PR: ${fmtPR(unitNow(), pr)}`, last ? ` · Last: ${fmtSets(last.unit || 'kg', setsOf(last))} (${fmtDate(last.date)})` : '');
    if (fromPicker && !entry && last && (last.unit || 'kg') === unitNow()) { // pre-fill from last time
      const ls = setsOf(last);
      if (isUniform(ls)) { mode = 'same'; uniform.sets.value = ls.length; uniform.reps.value = ls[0].reps ?? ''; uniform.w.value = ls[0].w ?? ''; }
      else { mode = 'each'; rows = ls.map((s) => ({ ...s })); }
      modeSeg.querySelectorAll('button').forEach((b) => { b.classList.toggle('active', b.dataset.value === mode); });
      toast(`Filled from last ${ex.name} (${fmtDate(last.date)})`);
    }
    drawSets();
  }

  function drawSets() {
    const wl = UNITS[unitNow()].field;
    uniform.w.placeholder = wPlaceholder();
    if (mode === 'same') {
      setsHost.replaceChildren(h('div', { class: 'row3' }, field('Sets', uniform.sets), field('Reps', uniform.reps), field(wl, uniform.w)));
      return;
    }
    if (!rows.length) rows = [{ reps: null, w: null }];
    const list = rows.map((r, i) => {
      const reps = h('input', { type: 'text', inputmode: 'numeric', name: `reps_${i}`, value: r.reps ?? '', 'aria-label': `Set ${i + 1} reps`, autocomplete: 'off' });
      const w = h('input', { type: 'text', inputmode: 'decimal', name: `w_${i}`, value: r.w ?? '', placeholder: wPlaceholder(), 'aria-label': `Set ${i + 1} ${wl}`, autocomplete: 'off' });
      reps.addEventListener('input', () => { r.reps = reps.value; });
      w.addEventListener('input', () => { r.w = w.value; });
      return h('div', { class: 'set-row', dataset: { set: i } }, h('span', { class: 'set-n' }, `${i + 1}`), reps, h('span', { class: 'muted' }, '×'), w,
        h('button', { class: 'icon-btn danger', type: 'button', 'aria-label': `Remove set ${i + 1}`, disabled: rows.length === 1, onclick: () => { rows.splice(i, 1); drawSets(); } }, '✕'));
    });
    setsHost.replaceChildren(
      h('div', { class: 'set-row head', 'aria-hidden': 'true' }, h('span', {}, '#'), h('span', {}, 'Reps'), h('span'), h('span', {}, wl), h('span')),
      ...list,
      h('div', { class: 'btn-row' },
        h('button', { class: 'btn small', type: 'button', id: 'add-set', onclick: () => { rows.push({ reps: null, w: null }); drawSets(); } }, '+ Add set'),
        h('button', { class: 'btn small', type: 'button', id: 'copy-set', onclick: () => { rows.push({ ...rows[rows.length - 1] }); drawSets(); } }, 'Copy last set')));
  }
  function readUniform(loose) {
    const n = num(uniform.sets.value);
    const s = { reps: num(uniform.reps.value), w: num(uniform.w.value) };
    if (loose) return Array.from({ length: Number.isInteger(n) && n > 0 && n <= 50 ? n : 1 }, () => ({ ...s }));
    return { n, s };
  }
  function readRows(loose) {
    const out = rows.map((r) => ({ reps: num(r.reps), w: num(r.w) }));
    return loose ? out : out;
  }

  const form = h('form', { class: 'form', novalidate: true },
    field('Date', dateIn), h('div', { class: 'field' }, h('span', { class: 'field-label' }, 'Exercise'), exBtn, exInfo),
    modeSeg, setsHost, field('Notes', notes), err,
    h('div', { class: 'btn-row' },
      h('button', { class: 'btn primary', type: 'submit' }, entry ? 'Save changes' : 'Save'),
      entry ? h('button', {
        class: 'btn danger', type: 'button', onclick: async () => {
          if (!confirm('Delete this entry?')) return;
          await remove('entries', entry.id); toast('Deleted'); onDeleted && onDeleted();
        },
      }, 'Delete') : null));

  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    err.textContent = '';
    if (!dateIn.value) { err.textContent = 'Pick a date.'; return; }
    if (!ex) { err.textContent = 'Choose an exercise.'; return; }
    const unit = unitNow();
    let sets;
    if (mode === 'same') {
      const { n, s } = readUniform(false);
      if (!(Number.isInteger(n) && n > 0)) { err.textContent = 'Sets must be a whole number above 0.'; return; }
      if (n > 50) { err.textContent = 'That’s a lot of sets — 50 at most per entry.'; return; }
      sets = Array.from({ length: n }, () => ({ ...s }));
    } else sets = readRows();
    for (const [i, s] of sets.entries()) {
      const label = mode === 'each' ? `Set ${i + 1}: ` : '';
      if (!(Number.isInteger(s.reps) && s.reps > 0)) { err.textContent = label + 'reps must be a whole number above 0.'; return; }
      if (s.w != null && s.w < 0) { err.textContent = label + 'weight can’t be negative.'; return; }
      if ((unit === 'stack' || unit === 'minus') && s.w == null) s.w = 0;
      if (unit === 'plates' && s.w == null) { err.textContent = label + 'enter the number of plates.'; return; }
    }
    const before = prFor(ex.id, unit);
    const sameEx = entry && e.exerciseId === ex.id;
    const rec = {
      ...e, type: 'gym', date: dateIn.value, exerciseId: ex.id, exercise: ex.name,
      groupId: sameEx ? e.groupId : ex.groupId, unit, setList: sets, sets: sets.length, notes: notes.value.trim() || undefined,
    };
    delete rec.reps; delete rec.weight;
    const saved = await save('entries', rec);
    sessionStorage.setItem('lastExercise', ex.id);
    const after = prFor(ex.id, unit);
    if (before && after && after.entryId === saved.id && beats(after, before, unit)) toast(`🏆 New PR: ${fmtPR(unit, after)}`, 3500);
    else toast(entry ? 'Updated' : 'Saved ✓');
    if (!entry) { uniform.sets.value = ''; uniform.reps.value = ''; uniform.w.value = ''; rows = []; notes.value = ''; onExerciseChange(false); }
    onSaved && onSaved(saved);
  });
  onExerciseChange(false);
  return form;
}

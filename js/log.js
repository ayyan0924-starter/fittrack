import { h, $, todayStr, relDay, fmtNum, fmtDuration, fmtPace, num, toast, openSheet, field, segmented } from './util.js';
import { state, save, remove, exerciseNames, byNewest } from './state.js';
import { activityName } from './calc.js';

const ICONS = { gym: '🏋️', walk: '🚶', run: '🏃', steps: '👣', custom: '⭐' };
let selected = sessionStorage.getItem('logType') || 'gym';
let recentLimit = 30;

export function render(main, ctx) {
  if (selected.startsWith('custom:') && !state.types.some((t) => 'custom:' + t.id === selected)) selected = 'gym';
  const options = [
    { value: 'gym', label: 'Gym' }, { value: 'walk', label: 'Walk' }, { value: 'run', label: 'Run' },
    { value: 'steps', label: 'Steps' },
    ...state.types.map((t) => ({ value: 'custom:' + t.id, label: t.name })),
    { value: '__new', label: '+ Type' },
  ];
  const formHost = h('div', { class: 'card' });
  const recentHost = h('div', {}, recentList(ctx));
  const showForm = () => {
    formHost.replaceChildren(entryForm(typeFromKey(selected), null, {
      // only refresh the list so the form keeps its date/exercise for the next entry
      onSaved: () => recentHost.replaceChildren(recentList(ctx)),
    }));
  };
  const seg = segmented(options, selected, (v) => {
    if (v === '__new') { newTypeSheet(ctx); return; }
    selected = v; sessionStorage.setItem('logType', v); showForm();
  }, { scroll: true });
  showForm();

  main.replaceChildren(
    topbar('Log activity'),
    h('section', { class: 'stack' }, seg, formHost, recentHost));
}

export function topbar(title, ...actions) {
  const gear = location.hash.startsWith('#/settings') ? null
    : h('a', { class: 'icon-btn', href: '#/settings', 'aria-label': 'Settings',
      html: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>' });
  return h('header', { class: 'topbar' }, h('h1', {}, title), h('div', { class: 'topbar-actions' }, actions, gear));
}

function typeFromKey(key) {
  if (key.startsWith('custom:')) return { type: 'custom', typeId: key.slice(7) };
  return { type: key };
}

// ---------- form ----------
export function entryForm({ type, typeId }, entry, { onSaved, onDeleted } = {}) {
  const e = entry || {};
  const customType = type === 'custom' ? state.types.find((t) => t.id === typeId) : null;
  const err = h('p', { class: 'form-error', role: 'alert' });
  const inputs = {};
  const numInput = (name, opts = {}) => (inputs[name] = h('input', {
    name, type: 'text', inputmode: opts.int ? 'numeric' : 'decimal', autocomplete: 'off',
    placeholder: opts.placeholder || '', value: e[name] ?? '',
  }));

  inputs.date = h('input', { name: 'date', type: 'date', value: e.date || todayStr(), max: '9999-12-31', required: true });
  const rows = [field('Date', inputs.date)];

  if (type === 'gym') {
    const listId = 'ex-list';
    inputs.exercise = h('input', { name: 'exercise', type: 'text', list: listId, autocomplete: 'off', autocapitalize: 'words', placeholder: 'e.g. Bench press', value: e.exercise || '' });
    const dl = h('datalist', { id: listId }, exerciseNames().map((n) => h('option', { value: n })));
    inputs.exercise.addEventListener('change', () => prefillFromLast(inputs));
    rows.push(field('Exercise', inputs.exercise), dl,
      h('div', { class: 'row3' },
        field('Sets', numInput('sets', { int: true })),
        field('Reps', numInput('reps', { int: true })),
        field('Weight (kg)', numInput('weight', { placeholder: 'optional' }))));
  } else if (type === 'walk' || type === 'run' || type === 'custom') {
    const showDistance = type !== 'custom' || customType?.distance !== false;
    if (showDistance) rows.push(field('Distance (km)' + (type === 'custom' ? ' — optional' : ''), numInput('distance')));
    rows.push(durationField(inputs, e.duration, type === 'custom'));
  } else if (type === 'steps') {
    rows.push(field('Steps', numInput('steps', { int: true, placeholder: 'e.g. 8500' }),
      'One total per day — saving again for the same date replaces it.'));
  }
  inputs.notes = h('input', { name: 'notes', type: 'text', placeholder: 'optional', value: e.notes || '' });
  if (type !== 'steps') rows.push(field('Notes', inputs.notes));

  const form = h('form', { class: 'form', novalidate: true }, rows, err,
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
    const rec = { ...e, type, date: inputs.date.value };
    if (type === 'custom') { rec.typeId = typeId; rec.name = customType?.name || e.name; }
    const problem = readFields(type, inputs, rec, !!customType && customType.distance === false);
    if (problem) { err.textContent = problem; return; }
    if (type !== 'steps') rec.notes = inputs.notes.value.trim() || undefined;

    if (type === 'steps') { // one total per day: replace an existing row for that date
      const existing = state.entries.find((x) => x.type === 'steps' && x.date === rec.date && x.id !== rec.id);
      if (existing) { rec.id = existing.id; rec.createdAt = existing.createdAt; if (e.id && e.id !== existing.id) await remove('entries', e.id); }
    }
    await save('entries', rec);
    toast(entry ? 'Updated' : 'Saved ✓');
    if (!entry) { // keep the date (and exercise for gym) for quick multi-entry logging
      for (const [k, el] of Object.entries(inputs)) if (!['date', 'exercise'].includes(k)) el.value = '';
    }
    onSaved && onSaved(rec);
  });
  return form;
}

function readFields(type, i, rec, noDistance) {
  if (!rec.date) return 'Pick a date.';
  if (type === 'gym') {
    rec.exercise = i.exercise.value.trim();
    rec.sets = num(i.sets.value); rec.reps = num(i.reps.value); rec.weight = num(i.weight.value);
    if (!rec.exercise) return 'Enter an exercise name.';
    if (!isPosInt(rec.sets)) return 'Sets must be a whole number above 0.';
    if (!isPosInt(rec.reps)) return 'Reps must be a whole number above 0.';
    if (rec.weight != null && rec.weight < 0) return 'Weight can’t be negative.';
    if (rec.weight == null) delete rec.weight;
  } else if (type === 'steps') {
    rec.steps = num(i.steps.value);
    if (rec.steps == null || rec.steps < 0 || !Number.isInteger(rec.steps)) return 'Enter steps as a whole number.';
  } else {
    rec.distance = noDistance || !i.distance ? null : num(i.distance.value);
    rec.duration = readDuration(i);
    if (rec.duration === false) return 'Duration fields must be numbers.';
    if (type !== 'custom') {
      if (!(rec.distance > 0)) return 'Enter a distance in km.';
      if (!(rec.duration > 0)) return 'Enter a duration.';
    } else {
      if (rec.distance != null && rec.distance < 0) return 'Distance can’t be negative.';
      if (!(rec.duration > 0) && !(rec.distance > 0) && !i.notes.value.trim()) return 'Enter a duration, distance or note.';
    }
    if (rec.distance == null) delete rec.distance;
    if (!rec.duration) delete rec.duration;
  }
  return null;
}
const isPosInt = (n) => Number.isInteger(n) && n > 0;

function durationField(inputs, minutes, optional) {
  let hh = '', mm = '', ss = '';
  if (minutes) {
    const t = Math.round(minutes * 60);
    hh = Math.floor(t / 3600) || ''; mm = Math.floor((t % 3600) / 60); ss = t % 60 || '';
  }
  const mk = (name, ph, v) => (inputs[name] = h('input', { name, type: 'text', inputmode: 'numeric', placeholder: ph, value: v, 'aria-label': ph }));
  return h('div', { class: 'field' }, h('span', { class: 'field-label' }, 'Duration' + (optional ? ' — optional' : '')),
    h('div', { class: 'row3 tight' },
      h('div', { class: 'suffix' }, mk('dh', 'hours', hh), h('span', {}, 'h')),
      h('div', { class: 'suffix' }, mk('dm', 'min', mm), h('span', {}, 'm')),
      h('div', { class: 'suffix' }, mk('ds', 'sec', ss), h('span', {}, 's'))));
}
function readDuration(i) {
  const parts = [i.dh, i.dm, i.ds].map((x) => (x.value.trim() === '' ? 0 : num(x.value)));
  if (parts.some((p) => p == null || p < 0)) return false;
  const min = parts[0] * 60 + parts[1] + parts[2] / 60;
  return min ? Math.round(min * 1000) / 1000 : null;
}

function prefillFromLast(inputs) {
  const name = inputs.exercise.value.trim().toLowerCase();
  if (!name || inputs.sets.value || inputs.reps.value || inputs.weight.value) return;
  const last = state.entries.filter((x) => x.type === 'gym' && x.exercise?.trim().toLowerCase() === name).sort(byNewest)[0];
  if (!last) return;
  inputs.sets.value = last.sets ?? ''; inputs.reps.value = last.reps ?? ''; inputs.weight.value = last.weight ?? '';
  toast(`Filled from last ${last.exercise} (${relDay(last.date)})`);
}

// ---------- list ----------
export function summary(e) {
  switch (e.type) {
    case 'gym': return `${e.exercise} · ${e.sets}×${e.reps}${e.weight != null ? ` @ ${fmtNum(e.weight)} kg` : ''}`;
    case 'steps': return `${fmtNum(e.steps, 0)} steps`;
    default: {
      const bits = [];
      if (e.distance) bits.push(`${fmtNum(e.distance, 2)} km`);
      if (e.duration) bits.push(fmtDuration(e.duration));
      if (e.distance && e.duration && e.type !== 'custom') bits.push(fmtPace(e.duration, e.distance));
      if (e.type === 'custom' && !bits.length && e.notes) bits.push(e.notes);
      return bits.join(' · ');
    }
  }
}

export function entryRow(e, onTap) {
  return h('button', { class: 'list-row', type: 'button', onclick: onTap, dataset: { id: e.id } },
    h('span', { class: 'list-icon', 'aria-hidden': 'true' }, ICONS[e.type] || '⭐'),
    h('span', { class: 'list-main' },
      h('span', { class: 'list-title' }, activityName(e, state.types)),
      h('span', { class: 'list-sub' }, summary(e))),
    h('span', { class: 'chev', 'aria-hidden': 'true' }, '›'));
}

export function editEntrySheet(e, after) {
  const sheet = openSheet('Edit ' + activityName(e, state.types).toLowerCase(),
    entryForm({ type: e.type, typeId: e.typeId }, e, {
      onSaved: () => { sheet.close(); after(); },
      onDeleted: () => { sheet.close(); after(); },
    }));
}

function recentList(ctx) {
  const list = [...state.entries].sort(byNewest);
  const wrap = h('div', { class: 'card' }, h('h2', { class: 'card-title' }, 'Recent entries'));
  if (!list.length) { wrap.append(h('p', { class: 'muted' }, 'Nothing logged yet. Your entries will appear here.')); return wrap; }
  let day = null;
  for (const e of list.slice(0, recentLimit)) {
    if (e.date !== day) { day = e.date; wrap.append(h('h3', { class: 'list-day' }, relDay(day))); }
    wrap.append(entryRow(e, () => editEntrySheet(e, ctx.rerender)));
  }
  if (list.length > recentLimit) {
    wrap.append(h('button', { class: 'btn ghost', type: 'button', onclick: () => { recentLimit += 30; ctx.rerender(); } }, 'Show more'));
  }
  return wrap;
}

// ---------- custom types ----------
export function newTypeSheet(ctx, existing) {
  const name = h('input', { type: 'text', autocapitalize: 'words', placeholder: 'e.g. Swim, Yoga, Cycling', value: existing?.name || '' });
  const dist = h('input', { type: 'checkbox', checked: existing ? existing.distance !== false : true });
  const err = h('p', { class: 'form-error', role: 'alert' });
  const form = h('form', { class: 'form' },
    field('Activity name', name),
    h('label', { class: 'check' }, dist, h('span', {}, 'Track distance (km)')),
    h('p', { class: 'muted small' }, 'Every custom activity can record a duration and notes.'),
    err,
    h('button', { class: 'btn primary', type: 'submit' }, existing ? 'Save' : 'Create activity'));
  const sheet = openSheet(existing ? 'Edit activity type' : 'New activity type', form);
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const n = name.value.trim();
    if (!n) { err.textContent = 'Enter a name.'; return; }
    const clash = ['gym', 'walk', 'run', 'steps'].includes(n.toLowerCase()) ||
      state.types.some((t) => t.name.toLowerCase() === n.toLowerCase() && t.id !== existing?.id);
    if (clash) { err.textContent = 'That activity already exists.'; return; }
    const t = await save('types', { ...(existing || {}), name: n, distance: dist.checked });
    if (existing) { // keep the stored name on old entries in sync
      for (const e of state.entries.filter((x) => x.typeId === t.id)) await save('entries', { ...e, name: n });
    } else { selected = 'custom:' + t.id; sessionStorage.setItem('logType', selected); }
    sheet.close(); toast(existing ? 'Saved' : `Added “${n}”`); ctx.rerender();
  });
  setTimeout(() => name.focus(), 250);
}

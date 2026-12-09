// Exercise library: muscle groups and exercises (primary group + weight unit), PRs.
import { h, num, toast, openSheet, field, todayStr, fmtDate } from './util.js';
import { state, save, remove, sortedGroups, groupName, exerciseById, findExerciseByName } from './state.js';
import { normEx, tidyName } from './calc.js';
import { UNITS, computePR, fmtW } from './strength.js';
import { topbar } from './log.js';

let query = '';

/** PR for an exercise in a unit, honouring a manual PR. */
export function prFor(exerciseId, unit) {
  const manual = state.prs.find((p) => p.exerciseId === exerciseId && p.unit === unit);
  return computePR(state.entries, exerciseId, unit, manual);
}
export const fmtPR = (unit, pr) => (pr ? `${fmtW(unit, pr.w)} × ${pr.reps}` : 'No PR yet');

const logsOf = (exId) => state.entries.filter((e) => e.type === 'gym' && e.exerciseId === exId);
const isCurrent = (g) => !g.to || g.to >= todayStr();
const itemsUse = (items, key, id) => (items || []).some((i) => i[key] === id);
/** Where a library item is still used (goals in force, templates, schedule and upcoming plans). */
export function usesOf(key, id) {
  const out = [];
  const goals = state.goals.filter((g) => isCurrent(g) && g[key] === id).length;
  if (goals) out.push(`${goals} goal${goals > 1 ? 's' : ''}`);
  const tpl = state.templates.filter((t) => itemsUse(t.items, key, id)).length;
  if (tpl) out.push(`${tpl} template${tpl > 1 ? 's' : ''}`);
  const today = todayStr();
  const sched = state.plans.some((p) => p.kind === 'schedule' && Object.values(p.days || {}).some((d) => itemsUse(d.items, key, id)));
  if (sched) out.push('the weekly schedule');
  const days = state.plans.filter((p) => p.kind === 'day' && p.date >= today && itemsUse(p.items, key, id)).length;
  if (days) out.push(`${days} planned date${days > 1 ? 's' : ''}`);
  return out;
}

export function render(main, ctx) {
  const groups = sortedGroups();
  const q = normEx(query);
  const search = h('input', { type: 'search', id: 'ex-search', placeholder: 'Search exercises', value: query, autocomplete: 'off' });
  search.addEventListener('input', () => { query = search.value; draw(); });
  const host = h('div', { class: 'stack' });
  const draw = () => {
    const cards = [];
    const unassigned = groups.find((g) => g.unassigned);
    const pending = unassigned ? state.exercises.filter((x) => x.groupId === unassigned.id) : [];
    if (pending.length && !q) cards.push(assignCard(ctx, pending, groups));
    for (const g of groups) {
      if (g.unassigned && pending.length && !q) continue;
      const list = state.exercises.filter((x) => x.groupId === g.id && (!q || normEx(x.name).includes(q))).sort((a, b) => a.name.localeCompare(b.name));
      if (q && !list.length) continue;
      if (g.unassigned && !list.length) continue;
      cards.push(h('div', { class: 'card', dataset: { group: g.id } },
        h('div', { class: 'card-head' }, h('h2', { class: 'card-title' }, g.name), h('span', { class: 'muted small' }, `${list.length}`)),
        list.length ? list.map((x) => exRow(ctx, x)) : h('p', { class: 'muted small' }, 'No exercises yet.')));
    }
    if (q && !cards.length) cards.push(h('p', { class: 'muted center' }, 'No matches. ', h('button', { class: 'btn small', type: 'button', onclick: () => exerciseSheet(ctx, null, { name: query }) }, `Add “${tidyName(query)}”`)));
    host.replaceChildren(...cards);
  };
  draw();
  main.replaceChildren(
    topbar('Exercises', h('button', { class: 'btn small primary', type: 'button', id: 'add-exercise', onclick: () => exerciseSheet(ctx) }, '+ Exercise')),
    h('section', { class: 'stack' }, search,
      h('button', { class: 'btn', type: 'button', id: 'manage-groups', onclick: () => groupsSheet(ctx) }, 'Edit muscle groups'),
      host));
}

function exRow(ctx, x) {
  const pr = prFor(x.id, x.unit);
  const n = logsOf(x.id).length;
  return h('button', { class: 'list-row', type: 'button', dataset: { ex: x.id }, onclick: () => exerciseSheet(ctx, x) },
    h('span', { class: 'list-main' }, h('span', { class: 'list-title' }, x.name),
      h('span', { class: 'list-sub' }, `${UNITS[x.unit].label} · ${pr ? 'PR ' + fmtPR(x.unit, pr) : 'No PR yet'}${pr?.manual ? ' (set by you)' : ''} · ${n} log${n === 1 ? '' : 's'}`)),
    h('span', { class: 'chev', 'aria-hidden': 'true' }, '›'));
}

function groupSelect(groups, value, name = 'group') {
  return h('select', { name }, groups.filter((g) => !g.unassigned || g.id === value).map((g) => h('option', { value: g.id, selected: g.id === value }, g.name)));
}

function assignCard(ctx, pending, groups) {
  return h('div', { class: 'card', id: 'assign-groups' },
    h('h2', { class: 'card-title' }, `${pending.length} exercise${pending.length > 1 ? 's need' : ' needs'} a muscle group`),
    h('p', { class: 'muted small' }, 'These came from your earlier logs. Pick a group for each; their past sets will count toward it.'),
    pending.sort((a, b) => a.name.localeCompare(b.name)).map((x) => {
      const sel = h('select', { name: 'assign', 'aria-label': 'Muscle group for ' + x.name },
        h('option', { value: '' }, 'Choose…'), groups.filter((g) => !g.unassigned).map((g) => h('option', { value: g.id }, g.name)));
      sel.addEventListener('change', async () => { if (sel.value) { await setExerciseGroup(x, sel.value, true); toast(`${x.name} → ${groupName(sel.value)}`); ctx.rerender(); } });
      return h('div', { class: 'list-row static', dataset: { ex: x.id } }, h('span', { class: 'list-main' }, h('span', { class: 'list-title' }, x.name)), h('div', { style: 'width:46%' }, sel));
    }));
}

/** Change an exercise's primary group; past logs move only when asked (or when leaving "Unassigned"). */
export async function setExerciseGroup(x, groupId, movePast) {
  await save('exercises', { ...x, groupId });
  if (movePast) for (const e of logsOf(x.id)) if (e.groupId !== groupId) await save('entries', { ...e, groupId });
}

// ---------- exercise sheet ----------
export function exerciseSheet(ctx, existing, preset = {}, onCreated) {
  const groups = sortedGroups();
  const x = existing || { name: tidyName(preset.name || ''), groupId: preset.groupId || groups.find((g) => !g.unassigned)?.id, unit: 'kg' };
  const name = h('input', { name: 'ex_name', type: 'text', autocapitalize: 'words', autocomplete: 'off', value: x.name, placeholder: 'e.g. Incline dumbbell press' });
  const group = groupSelect(groups, x.groupId, 'ex_group');
  const unit = h('select', { name: 'ex_unit' }, Object.entries(UNITS).map(([k, u]) => h('option', { value: k, selected: k === x.unit }, u.label)));
  const err = h('p', { class: 'form-error', role: 'alert' });
  const body = [field('Name', name), field('Primary muscle group', group, 'Its sets count toward this group’s goals.'),
    field('Weight unit', unit, 'kg, plates selected on the stack, the full stack plus extra plates, or the full stack minus plates removed. Units are never converted.')];
  if (existing) body.push(prSection(ctx, existing));
  body.push(err, h('div', { class: 'btn-row' },
    h('button', { class: 'btn primary', type: 'submit' }, existing ? 'Save' : 'Add exercise'),
    existing ? h('button', { class: 'btn danger', type: 'button', id: 'delete-exercise', onclick: () => deleteExercise(ctx, existing, err, sheet) }, 'Delete') : null));
  const form = h('form', { class: 'form', novalidate: true }, body);
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const n = tidyName(name.value);
    if (!n) { err.textContent = 'Enter a name.'; return; }
    const clash = findExerciseByName(n);
    if (clash && clash.id !== existing?.id) { err.textContent = `“${clash.name}” is already in your library.`; return; }
    if (!group.value) { err.textContent = 'Choose a muscle group.'; return; }
    if (existing) {
      const fromUnassigned = state.groups.find((g) => g.id === existing.groupId)?.unassigned;
      let movePast = fromUnassigned;
      if (group.value !== existing.groupId && !fromUnassigned && logsOf(existing.id).length) {
        movePast = confirm(`Also count your ${logsOf(existing.id).length} past logs of ${n} toward ${groupName(group.value)}?\n\nOK = move past logs too. Cancel = only new logs (past history stays as it was).`);
      }
      await save('exercises', { ...existing, name: n, unit: unit.value });
      if (group.value !== existing.groupId) await setExerciseGroup(exerciseById(existing.id), group.value, movePast);
      toast('Saved');
    } else {
      const rec = await save('exercises', { name: n, groupId: group.value, unit: unit.value });
      toast(`Added ${n}`);
      onCreated && onCreated(rec);
    }
    sheet.close(); ctx.rerender();
  });
  const sheet = openSheet(existing ? 'Edit exercise' : 'New exercise', form);
  if (!existing) setTimeout(() => name.focus(), 250);
  return sheet;
}

function prSection(ctx, x) {
  const host = h('div', { class: 'card inset', id: 'pr-box' });
  const draw = () => {
    const pr = prFor(x.id, x.unit);
    const manual = state.prs.find((p) => p.exerciseId === x.id && p.unit === x.unit);
    host.replaceChildren(
      h('div', { class: 'card-head' }, h('h3', { class: 'card-title' }, 'Personal record'),
        h('button', { class: 'btn small', type: 'button', id: 'edit-pr', onclick: () => editPR(x, draw) }, 'Edit PR')),
      h('p', { class: 'big-pr' }, fmtPR(x.unit, pr)),
      h('p', { class: 'muted small' }, pr ? (pr.manual ? `Set by you on ${fmtDate(pr.date)}. It stays until a later log beats it.` : `From your log on ${fmtDate(pr.date)}.`) : 'Log this exercise to get a PR.',
        ' Heaviest weight, then most reps at that weight. Only ' + UNITS[x.unit].label + ' logs count.'),
      manual ? h('button', {
        class: 'btn small', type: 'button', id: 'clear-pr', onclick: async () => { await remove('prs', manual.id); toast('Manual PR removed'); draw(); },
      }, 'Use logs only') : null);
  };
  draw();
  return host;
}

function editPR(x, after) {
  const cur = prFor(x.id, x.unit);
  const w = h('input', { name: 'pr_w', type: 'text', inputmode: 'decimal', value: cur?.w ?? '', placeholder: x.unit === 'stack' ? '0 = just the stack' : x.unit === 'minus' ? '0 = full stack' : '' });
  const reps = h('input', { name: 'pr_reps', type: 'text', inputmode: 'numeric', value: cur?.reps ?? '' });
  const err = h('p', { class: 'form-error', role: 'alert' });
  const form = h('form', { class: 'form', novalidate: true },
    h('div', { class: 'row2' }, field(UNITS[x.unit].field, w), field('Reps', reps)), err,
    h('button', { class: 'btn primary', type: 'submit' }, 'Save PR'));
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const wv = num(w.value), rv = num(reps.value);
    if (!(Number.isInteger(rv) && rv > 0)) { err.textContent = 'Reps must be a whole number above 0.'; return; }
    if (w.value.trim() && !(wv >= 0)) { err.textContent = 'Weight must be 0 or more.'; return; }
    if (x.unit !== 'kg' && wv == null) { err.textContent = `Enter ${UNITS[x.unit].field.toLowerCase()}.`; return; }
    await save('prs', { id: `${x.id}:${x.unit}`, exerciseId: x.id, unit: x.unit, w: wv, reps: rv, date: todayStr(), setAt: Date.now() });
    sheet.close(); toast('PR saved'); after();
  });
  const sheet = openSheet(`PR · ${x.name}`, form);
}

async function deleteExercise(ctx, x, err, sheet) {
  const n = logsOf(x.id).length;
  if (n) { err.textContent = `Can’t delete: ${x.name} has ${n} log${n > 1 ? 's' : ''}. Delete those logs first.`; return; }
  const uses = usesOf('exerciseId', x.id);
  if (uses.length) { err.textContent = `Can’t delete: ${x.name} is used in ${uses.join(', ')}. Remove it there first.`; return; }
  if (!confirm(`Delete ${x.name}?`)) return;
  await remove('exercises', x.id);
  for (const p of state.prs.filter((r) => r.exerciseId === x.id)) await remove('prs', p.id);
  sheet.close(); toast('Exercise deleted'); ctx.rerender();
}

// ---------- muscle groups ----------
function groupsSheet(ctx) {
  const list = h('div');
  const draw = () => {
    const groups = sortedGroups().filter((g) => !g.unassigned);
    list.replaceChildren(...groups.map((g, i) => {
      const input = h('input', { type: 'text', value: g.name, 'aria-label': 'Group name', name: 'group_name' });
      input.addEventListener('change', async () => {
        const n = tidyName(input.value);
        if (normEx(n) === 'calves') { toast('Calves are part of Legs'); input.value = g.name; return; }
        if (!n || state.groups.some((o) => o.id !== g.id && normEx(o.name) === normEx(n))) { toast(n ? 'That group already exists' : 'Enter a name'); input.value = g.name; return; }
        await save('groups', { ...state.groups.find((o) => o.id === g.id), name: n }); toast('Renamed'); draw(); ctx.rerender();
      });
      const move = async (d) => {
        const list = sortedGroups().filter((o) => !o.unassigned);
        const at = list.findIndex((o) => o.id === g.id);
        if (!list[at + d]) return;
        [list[at], list[at + d]] = [list[at + d], list[at]];
        for (const [k, o] of list.entries()) if (o.order !== k) await save('groups', { ...o, order: k });
        draw(); ctx.rerender();
      };
      return h('div', { class: 'group-row', dataset: { group: g.id } }, input,
        h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Move up', disabled: i === 0, onclick: () => move(-1) }, '↑'),
        h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Move down', disabled: i === groups.length - 1, onclick: () => move(1) }, '↓'),
        h('button', { class: 'icon-btn danger', type: 'button', 'aria-label': 'Delete ' + g.name, onclick: () => deleteGroup(ctx, g, draw) }, '✕'));
    }));
  };
  draw();
  const name = h('input', { type: 'text', name: 'new_group', autocapitalize: 'words', placeholder: 'e.g. Forearms' });
  const err = h('p', { class: 'form-error', role: 'alert' });
  const form = h('form', { class: 'form' }, field('Add a muscle group', name), err, h('button', { class: 'btn primary', type: 'submit' }, 'Add group'));
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const n = tidyName(name.value);
    if (!n) { err.textContent = 'Enter a name.'; return; }
    if (normEx(n) === 'calves') { err.textContent = 'Calves are part of Legs — add calf exercises to Legs.'; return; }
    if (state.groups.some((g) => normEx(g.name) === normEx(n))) { err.textContent = 'That group already exists.'; return; }
    err.textContent = '';
    await save('groups', { name: n, order: state.groups.filter((g) => !g.unassigned).length });
    name.value = ''; draw(); ctx.rerender(); toast(`Added ${n}`);
  });
  openSheet('Muscle groups', h('div', { class: 'stack' }, h('p', { class: 'muted small' }, 'Rename by editing a name. Arrows change the order.'), list, form));
}

async function deleteGroup(ctx, g, after) {
  const uses = usesOf('groupId', g.id);
  if (uses.length) { toast(`Can’t delete ${g.name}: used in ${uses.join(', ')}`, 3500); return; }
  const exs = state.exercises.filter((x) => x.groupId === g.id);
  const others = sortedGroups().filter((o) => o.id !== g.id && !o.unassigned);
  if (!exs.length) {
    if (!confirm(`Delete ${g.name}?`)) return;
    await remove('groups', g.id); toast('Group deleted'); after(); ctx.rerender(); return;
  }
  const sel = groupSelect(others, others[0]?.id, 'move_to');
  const form = h('form', { class: 'form' },
    h('p', {}, `${g.name} has ${exs.length} exercise${exs.length > 1 ? 's' : ''}. Move them (and their past logs) to:`), sel,
    h('button', { class: 'btn danger', type: 'submit' }, `Move and delete ${g.name}`));
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    for (const x of exs) await setExerciseGroup(x, sel.value, true);
    for (const e of state.entries.filter((en) => en.groupId === g.id)) await save('entries', { ...e, groupId: sel.value });
    await remove('groups', g.id);
    sheet.close(); toast(`Moved to ${groupName(sel.value)}`); after(); ctx.rerender();
  });
  const sheet = openSheet(`Delete ${g.name}`, form);
}

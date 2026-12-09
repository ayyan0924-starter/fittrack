// Weekly schedule (Push / Pull / Legs / Upper / Lower / Cardio / custom / Rest per weekday), single-date changes
// and workout templates. Everything is copied, never referenced, so editing a template or the
// schedule never rewrites what a past day was planned as.
import { h, todayStr, fmtDate, toast, openSheet, uid, addDays, startOfWeek, field } from './util.js';
import { state, save, remove, setSetting } from './state.js';
import { DAY_TYPES, typeFamily, typeLabel, splitType, joinTypes, planFor, scheduleOn, currentSchedule, weekdayIndex } from './strength.js';
import { targetEditor, targetTitle, targetSpec } from './targets.js';
import { normEx } from './calc.js';

export const WEEKDAYS = ['', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const ITEM_KINDS = ['group', 'exercise', 'allsets', 'km', 'duration', 'steps', 'calories'];
const clone = (x) => JSON.parse(JSON.stringify(x ?? null));

export const customTypes = () => state.settings.dayTypes || [];
export const label = (type) => typeLabel(type, customTypes(), state.groups);

/** Coloured day-type badge: always colour AND text. */
export function typeBadge(type, extra = '') {
  if (!type) return h('span', { class: 'type-badge none' + extra }, 'No plan');
  const parts = splitType(type);
  if (parts.length > 1) return h('span', { class: 'type-badges' }, parts.map((p) => typeBadge(p, extra)));
  return h('span', { class: `type-badge t-${typeFamily(type)}${extra}` }, label(type));
}
const itemsSummary = (items) => (items?.length ? items.map((t) => `${targetTitle(t)} ${targetSpec(t)}`).join(' · ') : '');

/** Muscle groups offered as day types (Legs already has its own type). */
export const groupDayTypes = () => [...state.groups].filter((g) => !g.unassigned && normEx(g.name) !== 'legs')
  .sort((a, b) => (a.order ?? 0) - (b.order ?? 0)).map((g) => ['group:' + g.id, g.name]);

/**
 * Day-type picker: tap chips to pick one or more types (e.g. Chest + Triceps). Rest stands alone.
 * The element has a .value ("" or types joined with "+") and fires "change".
 */
function typePicker(current, { name = 'plan_type', noneLabel = 'No plan', rest = true } = {}) {
  let sel = splitType(current);
  const splits = DAY_TYPES.filter((d) => !['rest', 'cardio'].includes(d.key)).map((d) => [d.key, d.label]);
  const groups = groupDayTypes();
  for (const c of sel) if (c.startsWith('group:') && !groups.some(([v]) => v === c)) groups.push([c, label(c)]);
  const other = [['cardio', 'Cardio']];
  if (sel.includes('gym')) other.push(['gym', 'Gym']); // keep older "Other gym" plans as they are
  for (const c of customTypes()) if (!c.deleted || sel.includes('custom:' + c.id)) other.push(['custom:' + c.id, c.name]);
  if (rest) other.push(['rest', 'Rest']);
  const chip = ([v, l]) => h('button', { type: 'button', class: `type-chip t-${v ? typeFamily(v) : 'none'}`, dataset: { type: v },
    onclick: () => { toggle(v); } }, l);
  const summary = h('span', { class: 'field-hint type-summary', 'aria-live': 'polite' });
  const el = h('div', { class: 'field type-picker', role: 'group', 'aria-label': 'Day type', dataset: { name } },
    h('span', { class: 'field-label' }, 'Day type', h('span', { class: 'muted small' }, ' · tap one or more')),
    h('div', { class: 'chip-row' }, chip(['', noneLabel])),
    ...[['Split', splits], ['Muscle group', groups], ['Other', other]].filter(([, l]) => l.length)
      .map(([t, l]) => h('div', { class: 'chip-sec', dataset: { sec: t } }, h('span', { class: 'chip-sec-title' }, t), h('div', { class: 'chip-row' }, l.map(chip)))),
    summary);
  const paint = () => {
    for (const b of el.querySelectorAll('.type-chip')) {
      const on = b.dataset.type ? sel.includes(b.dataset.type) : !sel.length;
      b.setAttribute('aria-pressed', String(on)); b.classList.toggle('on', on);
    }
    summary.textContent = sel.length ? 'Selected: ' + label(joinTypes(sel)) : noneLabel;
  };
  const toggle = (v) => {
    if (!v) sel = [];
    else if (sel.includes(v)) sel = sel.filter((x) => x !== v);
    else sel = v === 'rest' ? ['rest'] : [...sel.filter((x) => x !== 'rest'), v];
    paint(); el.dispatchEvent(new Event('change'));
  };
  Object.defineProperty(el, 'value', { get: () => joinTypes(sel) || '', set: (v) => { sel = splitType(v); paint(); } });
  paint();
  return el;
}

// ---------- shared: editable list of targets ----------
/** Editable list of plan targets. Returns {el, get, set}. */
export function itemsEditor(initial = [], { onChange } = {}) {
  let items = clone(initial) || [];
  const list = h('div', { class: 'stack tight', id: 'plan-items' });
  const draw = () => {
    list.replaceChildren(
      ...(items.length ? items.map((t, i) => h('div', { class: 'list-row static plan-item', dataset: { item: i } },
        h('button', { class: 'list-main linkish', type: 'button', 'aria-label': `Edit ${targetTitle(t)}`, onclick: () => itemSheet(t, (nt) => { items[i] = nt; draw(); }) },
          h('span', { class: 'list-title' }, targetTitle(t)), h('span', { class: 'list-sub' }, targetSpec(t))),
        h('button', { class: 'icon-btn danger', type: 'button', 'aria-label': `Remove ${targetTitle(t)}`, onclick: () => { items.splice(i, 1); draw(); } }, '✕')))
        : [h('p', { class: 'muted small' }, 'No targets yet. Add muscle groups, exercises or cardio.')]),
      h('button', { class: 'btn small', type: 'button', id: 'add-item', onclick: () => itemSheet(null, (nt) => { items.push(nt); draw(); }) }, '+ Add target'));
    onChange && onChange(items);
  };
  draw();
  return { el: list, get: () => clone(items), set: (v) => { items = clone(v) || []; draw(); } };
}

function itemSheet(existing, onDone) {
  const editor = targetEditor(existing || {}, { kinds: ITEM_KINDS, period: 'daily', multiGroup: !existing });
  const err = h('p', { class: 'form-error', role: 'alert' });
  const form = h('form', { class: 'form', novalidate: true }, editor.el, err,
    h('button', { class: 'btn primary', type: 'submit' }, existing ? 'Save target' : 'Add target'));
  form.addEventListener('submit', (ev) => {
    ev.preventDefault();
    try { const all = editor.readAll(); all.forEach((t) => onDone(t)); sheet.close(); } catch (e) { err.textContent = e.message; }
  });
  const sheet = openSheet(existing ? 'Edit target' : 'Add target', form);
}

function templatePicker(onPick) {
  if (!state.templates.length) { toast('No templates yet — make one in the Templates tab'); return; }
  const sheet = openSheet('Choose template', h('div', { class: 'stack tight' },
    ...sortedTemplates().map((t) => h('button', { class: 'list-row', type: 'button', dataset: { tpl: t.id }, onclick: () => { sheet.close(); onPick(t); } },
      h('span', { class: 'list-main' }, h('span', { class: 'list-title' }, t.name), h('span', { class: 'list-sub' }, `${t.type ? label(t.type) + ' · ' : ''}${t.items.length} target${t.items.length === 1 ? '' : 's'}`))))));
}
const sortedTemplates = () => [...state.templates].sort((a, b) => a.name.localeCompare(b.name));

/** Type select + items + "Load template" (replace or add). */
function planForm({ type, items }) {
  const typeSel = typePicker(type);
  const ed = itemsEditor(items);
  const itemsBox = h('div', { class: 'field' }, h('span', { class: 'field-label' }, 'Planned muscle groups, exercises & cardio'), ed.el,
    h('button', { class: 'btn small', type: 'button', id: 'load-template', onclick: () => templatePicker((t) => {
      const cur = ed.get();
      const add = cur.length && confirm(`Add “${t.name}” to the current targets?\nOK = add · Cancel = replace them`);
      ed.set(add ? [...cur, ...clone(t.items)] : clone(t.items));
      if (t.type && !add) { typeSel.value = t.type; sync(); }
      toast(`Template “${t.name}” ${add ? 'added' : 'loaded'}`);
    }) }, 'Load template…'));
  const sync = () => { itemsBox.hidden = !typeSel.value || typeSel.value === 'rest'; };
  typeSel.addEventListener('change', sync); sync();
  return {
    els: [typeSel, itemsBox],
    read: () => { const t = typeSel.value || null; return { type: t, items: t && t !== 'rest' ? ed.get() : [] }; },
  };
}

// ---------- Week plan tab ----------
export function scheduleView(ctx) {
  const today = todayStr();
  const sched = currentSchedule(state.plans, today);
  const out = [];

  // This week + next week at a glance (single-date changes marked).
  const wk = startOfWeek(today);
  for (const [title, start] of [['This week', wk], ['Next week', addDays(wk, 7)]]) {
    const rows = [];
    for (let i = 0; i < 7; i++) {
      const d = addDays(start, i);
      const p = planFor(d, state.plans);
      const changed = state.plans.some((x) => x.kind === 'day' && x.date === d);
      const past = d < today;
      rows.push(h(past ? 'a' : 'button', {
        class: 'list-row week-row' + (d === today ? ' today' : ''), type: past ? undefined : 'button', dataset: { date: d },
        href: past ? `#/day/${d}` : undefined, onclick: past ? undefined : () => dayPlanSheet(ctx, d),
      },
      h('span', { class: 'wk-date' }, h('strong', {}, fmtDate(d, { weekday: 'short' }).split(' ')[0]), h('span', { class: 'muted small' }, fmtDate(d))),
      h('span', { class: 'list-main' }, h('span', {}, typeBadge(p?.type), changed ? h('span', { class: 'chip-note' }, 'changed for this date') : null),
        p?.items?.length ? h('span', { class: 'list-sub' }, itemsSummary(p.items)) : null),
      h('span', { class: 'chev', 'aria-hidden': 'true' }, '›')));
    }
    out.push(h('div', { class: 'card', dataset: { week: title } }, h('h2', { class: 'card-title' }, title), h('div', {}, rows)));
  }
  out.push(h('div', { class: 'btn-col' },
    h('button', { class: 'btn', type: 'button', id: 'change-date', onclick: () => pickDate(ctx) }, 'Change a single date…')));

  // The repeating weekly schedule.
  const days = [];
  for (let n = 1; n <= 7; n++) {
    const d = sched?.days?.[n];
    days.push(h('button', { class: 'list-row', type: 'button', dataset: { weekday: n }, onclick: () => weekdaySheet(ctx, n) },
      h('span', { class: 'wk-date' }, h('strong', {}, WEEKDAYS[n].slice(0, 3))),
      h('span', { class: 'list-main' }, h('span', {}, typeBadge(d?.type)), d?.items?.length ? h('span', { class: 'list-sub' }, itemsSummary(d.items)) : null),
      h('span', { class: 'chev', 'aria-hidden': 'true' }, '›')));
  }
  out.push(h('div', { class: 'card', id: 'weekly-schedule' },
    h('div', { class: 'card-head' }, h('h2', { class: 'card-title' }, 'Weekly schedule'),
      h('button', { class: 'btn small', type: 'button', id: 'day-types', onclick: () => dayTypesSheet(ctx) }, 'Day types')),
    h('p', { class: 'muted small' }, 'Repeats every week. Changes apply from today; past days keep their plan. To change just one date, tap it above.'),
    h('div', {}, days)));

  // Upcoming single-date changes.
  const upcoming = state.plans.filter((p) => p.kind === 'day' && p.date >= today).sort((a, b) => (a.date < b.date ? -1 : 1));
  if (upcoming.length) {
    out.push(h('div', { class: 'card', id: 'date-changes' }, h('h2', { class: 'card-title' }, 'Single-date changes'),
      h('div', {}, upcoming.map((p) => h('button', { class: 'list-row', type: 'button', dataset: { date: p.date }, onclick: () => dayPlanSheet(ctx, p.date) },
        h('span', { class: 'list-main' }, h('span', { class: 'list-title' }, fmtDate(p.date, { weekday: 'short' })),
          h('span', {}, typeBadge(p.type), p.items?.length ? h('span', { class: 'muted small' }, ` ${p.items.length} target${p.items.length === 1 ? '' : 's'}`) : null)),
        h('span', { class: 'chev', 'aria-hidden': 'true' }, '›'))))));
  }
  return out;
}

function pickDate(ctx) {
  const today = todayStr();
  const input = h('input', { type: 'date', name: 'plan_date', min: today, value: addDays(today, 1) });
  const err = h('p', { class: 'form-error', role: 'alert' });
  const form = h('form', { class: 'form', novalidate: true }, field('Date', input, 'Today or later. Past days keep what was planned.'), err,
    h('button', { class: 'btn primary', type: 'submit' }, 'Next'));
  form.addEventListener('submit', (ev) => {
    ev.preventDefault();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.value) || input.value < today) { err.textContent = 'Choose today or a later date.'; return; }
    sheet.close(); dayPlanSheet(ctx, input.value);
  });
  const sheet = openSheet('Change a single date', form);
}

/** Edit the plan of ONE date (today or future). Leaves the weekly schedule alone. */
export function dayPlanSheet(ctx, date) {
  const today = todayStr();
  if (date < today) { location.hash = `#/day/${date}`; return; }
  const own = state.plans.find((p) => p.kind === 'day' && p.date === date);
  const cur = planFor(date, state.plans);
  const pf = planForm({ type: cur?.type || '', items: cur?.items || [] });
  const sched = scheduleOn(date, state.plans)?.days?.[weekdayIndex(date)];
  const form = h('form', { class: 'form', novalidate: true },
    h('p', { class: 'muted small' }, own ? 'This date has its own plan.' : `From the weekly schedule (${WEEKDAYS[weekdayIndex(date)]}: ${sched?.type ? label(sched.type) : 'no plan'}). Saving changes only this date.`),
    ...pf.els,
    h('div', { class: 'btn-row' }, h('button', { class: 'btn primary', type: 'submit' }, 'Save for this date'),
      own ? h('button', { class: 'btn', type: 'button', id: 'reset-date', onclick: async () => {
        await remove('plans', own.id); sheet.close(); toast('Back to the weekly schedule'); ctx.rerender();
      } }, 'Use weekly schedule') : null));
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const v = pf.read();
    await save('plans', { ...(own || {}), id: own?.id || 'day:' + date, kind: 'day', date, type: v.type, items: v.items });
    sheet.close(); toast(`Plan saved for ${fmtDate(date)}`); ctx.rerender();
  });
  const sheet = openSheet(fmtDate(date, { weekday: 'long' }), form);
}

/** Past dates: relabel the day type only. Targets (and so the day's history) stay as they were. */
export function dayTypeSheet(ctx, date) {
  const own = state.plans.find((p) => p.kind === 'day' && p.date === date);
  const cur = planFor(date, state.plans);
  const sel = typePicker(cur?.type || '', { name: 'past_type' });
  const form = h('form', { class: 'form', novalidate: true }, sel,
    h('p', { class: 'muted small' }, 'Changes only the label for this past day. Its targets and logs stay as they were.'),
    h('div', { class: 'btn-row' }, h('button', { class: 'btn primary', type: 'submit' }, 'Save')));
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const type = sel.value;
    if (!type) { if (own) await remove('plans', own.id); }
    else await save('plans', { ...(own || {}), id: own?.id || 'day:' + date, kind: 'day', date, type, items: clone(cur?.items || []) });
    sheet.close(); toast(`${fmtDate(date)} set to ${type ? label(type) : 'no plan'}`); ctx.rerender();
  });
  const sheet = openSheet(fmtDate(date, { weekday: 'long' }), form);
}

/** Edit one weekday of the repeating schedule. Saves a new schedule version from today. */
function weekdaySheet(ctx, n) {
  const today = todayStr();
  const sched = currentSchedule(state.plans, today);
  const d = sched?.days?.[n] || {};
  const pf = planForm({ type: d.type || '', items: d.items || [] });
  const form = h('form', { class: 'form', novalidate: true }, ...pf.els,
    h('p', { class: 'muted small' }, 'Applies to every ' + WEEKDAYS[n] + ' from today. Dates you changed individually keep their own plan.'),
    h('button', { class: 'btn primary', type: 'submit' }, 'Save ' + WEEKDAYS[n]));
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const v = pf.read();
    await saveSchedule((days) => { days[n] = v.type ? { type: v.type, items: v.items } : null; });
    sheet.close(); toast(WEEKDAYS[n] + ' saved'); ctx.rerender();
  });
  const sheet = openSheet(WEEKDAYS[n], form);
}

/** Copy the schedule in force today, apply a change, save as the version starting today. */
export async function saveSchedule(change) {
  const today = todayStr();
  const base = currentSchedule(state.plans, today);
  const days = clone(base?.days || {});
  change(days);
  for (const k of Object.keys(days)) if (!days[k]) delete days[k];
  if (base && base.from >= today) await save('plans', { ...base, days });
  else await save('plans', { id: 'sched:' + today, kind: 'schedule', from: today, days });
}

function dayTypesSheet(ctx) {
  const body = h('div', { class: 'stack' });
  const draw = () => {
    const list = customTypes().filter((c) => !c.deleted);
    body.replaceChildren(
      h('p', { class: 'muted small' }, 'Built in: Push, Pull, Legs, Upper, Lower, each muscle group (Chest, Back, …), Cardio and Rest. Muscle-group and your own day types share one colour and show their name.'),
      ...list.map((c) => {
        const inp = h('input', { type: 'text', name: 'dt_name', value: c.name, 'aria-label': 'Day type name', maxlength: 24 });
        inp.addEventListener('change', async () => {
          const name = inp.value.trim();
          if (!name) { inp.value = c.name; return; }
          await setSetting('dayTypes', customTypes().map((x) => (x.id === c.id ? { ...x, name } : x))); ctx.rerender();
        });
        return h('div', { class: 'group-row', style: 'grid-template-columns:1fr auto' }, inp,
          h('button', { class: 'icon-btn danger', type: 'button', 'aria-label': `Delete ${c.name}`, onclick: async () => {
            const key = 'custom:' + c.id, today = todayStr();
            const has = (t) => splitType(t).includes(key);
            const inUse = state.plans.some((p) => (p.kind === 'day' && p.date >= today && has(p.type)))
              || Object.values(currentSchedule(state.plans, today)?.days || {}).some((d) => has(d?.type))
              || state.templates.some((t) => has(t.type));
            if (inUse) { alert(`“${c.name}” is used in your schedule, a future date or a template. Change those first.`); return; }
            // Kept (hidden) so past days still show their name.
            await setSetting('dayTypes', customTypes().map((x) => (x.id === c.id ? { ...x, deleted: true } : x))); draw(); ctx.rerender();
          } }, '✕'));
      }),
      addRow);
  };
  const addInp = h('input', { type: 'text', name: 'dt_new', placeholder: 'e.g. Upper, Full body, Arms', maxlength: 24 });
  const addRow = h('form', { class: 'group-row', style: 'grid-template-columns:1fr auto', novalidate: true }, addInp, h('button', { class: 'btn small primary', type: 'submit' }, 'Add'));
  addRow.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const name = addInp.value.trim();
    if (!name) return;
    const taken = ['Gym', ...state.groups.map((g) => g.name), ...DAY_TYPES.map((d) => d.label), ...customTypes().filter((c) => !c.deleted).map((c) => c.name)];
    if (taken.some((t) => t.toLowerCase() === name.toLowerCase())) { alert('That day type already exists.'); return; }
    await setSetting('dayTypes', [...customTypes(), { id: uid(), name }]); addInp.value = ''; draw(); ctx.rerender();
  });
  draw();
  openSheet('Day types', body);
}

// ---------- Templates tab ----------
export function templatesView(ctx) {
  const list = sortedTemplates();
  if (!list.length) {
    return [h('div', { class: 'card' }, h('h2', { class: 'card-title' }, 'No templates yet'),
      h('p', { class: 'muted' }, 'A template is a reusable workout plan — e.g. “Push A: Chest 8 sets, Bench 3 × 8 × 60 kg, Triceps 6 sets”. Apply it to any date, or load it into a weekday.'),
      h('button', { class: 'btn primary', type: 'button', onclick: () => templateSheet(ctx) }, '+ New template'))];
  }
  return [h('div', { class: 'card' }, h('div', {}, list.map((t) => h('div', { class: 'list-row static tpl-row', dataset: { tpl: t.id } },
    h('button', { class: 'list-main linkish', type: 'button', onclick: () => templateSheet(ctx, t) },
      h('span', { class: 'list-title' }, t.name, ' ', t.type ? typeBadge(t.type, ' small') : null),
      h('span', { class: 'list-sub' }, itemsSummary(t.items) || 'No targets')),
    h('button', { class: 'btn small', type: 'button', 'aria-label': `Apply ${t.name}`, onclick: () => applySheet(ctx, t) }, 'Apply'))))),
  h('p', { class: 'muted small center' }, 'Editing a template never changes days it was already applied to.')];
}

export function templateSheet(ctx, existing) {
  const name = h('input', { type: 'text', name: 'tpl_name', value: existing?.name || '', maxlength: 40, placeholder: 'e.g. Push A' });
  const typeSel = typePicker(existing?.type || '', { name: 'tpl_type', noneLabel: 'Any (keep the day’s type)', rest: false });
  const ed = itemsEditor(existing?.items || []);
  const err = h('p', { class: 'form-error', role: 'alert' });
  const form = h('form', { class: 'form', novalidate: true }, field('Name', name), typeSel,
    h('div', { class: 'field' }, h('span', { class: 'field-label' }, 'Targets'), ed.el), err,
    h('div', { class: 'btn-row' }, h('button', { class: 'btn primary', type: 'submit' }, existing ? 'Save template' : 'Create template')),
    existing ? h('div', { class: 'btn-row' },
      h('button', { class: 'btn', type: 'button', id: 'dup-template', onclick: async () => {
        const copy = { name: uniqueName(existing.name + ' copy'), type: existing.type || null, items: clone(existing.items) };
        await save('templates', copy); sheet.close(); toast('Template duplicated'); ctx.rerender();
      } }, 'Duplicate'),
      h('button', { class: 'btn danger', type: 'button', id: 'delete-template', onclick: async () => {
        if (!confirm(`Delete template “${existing.name}”? Days it was applied to keep their plan.`)) return;
        await remove('templates', existing.id); sheet.close(); toast('Template deleted'); ctx.rerender();
      } }, 'Delete')) : null);
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const n = name.value.trim();
    if (!n) { err.textContent = 'Give the template a name.'; return; }
    if (state.templates.some((t) => t.id !== existing?.id && t.name.toLowerCase() === n.toLowerCase())) { err.textContent = 'A template with that name already exists.'; return; }
    const items = ed.get();
    if (!items.length) { err.textContent = 'Add at least one target.'; return; }
    await save('templates', { ...(existing || {}), name: n, type: typeSel.value || null, items });
    sheet.close(); toast(existing ? 'Template saved' : 'Template created'); ctx.rerender();
  });
  const sheet = openSheet(existing ? 'Edit template' : 'New template', form);
}
function uniqueName(base) {
  let n = base, i = 2;
  while (state.templates.some((t) => t.name.toLowerCase() === n.toLowerCase())) n = `${base} ${i++}`;
  return n;
}

/** Apply a template to a date's plan (replace or add). Copies the targets. */
export async function applyTemplate(t, date, mode) {
  const cur = planFor(date, state.plans);
  const own = state.plans.find((p) => p.kind === 'day' && p.date === date);
  const items = mode === 'add' ? [...clone(cur?.items || []), ...clone(t.items)] : clone(t.items);
  const keep = cur?.type && cur.type !== 'rest' ? cur.type : null;
  const type = (mode === 'add' ? joinTypes([...splitType(keep), ...splitType(t.type)]) : t.type) || keep || 'gym';
  await save('plans', { ...(own || {}), id: own?.id || 'day:' + date, kind: 'day', date, type, items, template: t.name });
}

function applySheet(ctx, t) {
  const today = todayStr();
  const date = h('input', { type: 'date', name: 'apply_date', min: today, value: today });
  let mode = 'replace';
  const modeSel = h('select', { name: 'apply_mode' }, h('option', { value: 'replace' }, 'Replace that day’s targets'), h('option', { value: 'add' }, 'Add to that day’s targets'));
  modeSel.addEventListener('change', () => { mode = modeSel.value; });
  const err = h('p', { class: 'form-error', role: 'alert' });
  const form = h('form', { class: 'form', novalidate: true },
    h('p', { class: 'muted' }, itemsSummary(t.items)),
    field('Date', date, 'Today or later. Only that date changes, not the weekly schedule.'), field('How', modeSel), err,
    h('button', { class: 'btn primary', type: 'submit' }, 'Apply template'),
    h('p', { class: 'muted small' }, 'Or load it into a weekday from Week plan → Weekly schedule → Load template.'));
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date.value) || date.value < today) { err.textContent = 'Choose today or a later date.'; return; }
    await applyTemplate(t, date.value, mode);
    sheet.close(); toast(`“${t.name}” applied to ${fmtDate(date.value)}`); ctx.rerender();
  });
  const sheet = openSheet(`Apply “${t.name}”`, form);
}

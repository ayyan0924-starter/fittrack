import { h, toast, openSheet, field, segmented, todayStr, num } from './util.js';
import { state, save, remove, setSetting, snapshot, load, exerciseName, groupName } from './state.js';
import { setsOf } from './strength.js';
import * as db from './db.js';
import { toCSV, activityName } from './calc.js';
import { topbar, newTypeSheet } from './log.js';
import { applyTheme } from './app.js';

export function render(main, ctx) {
  const s = state.settings;

  const typesCard = h('div', { class: 'card' }, h('h2', { class: 'card-title' }, 'Custom activity types'));
  if (!state.types.length) typesCard.append(h('p', { class: 'muted' }, 'None yet. Add one for swimming, cycling, yoga and so on.'));
  for (const t of [...state.types].sort((a, b) => a.name.localeCompare(b.name))) {
    const count = state.entries.filter((e) => e.typeId === t.id).length;
    typesCard.append(h('div', { class: 'list-row static' },
      h('span', { class: 'list-main' }, h('span', { class: 'list-title' }, t.name),
        h('span', { class: 'list-sub' }, `${count} entr${count === 1 ? 'y' : 'ies'} · ${t.distance === false ? 'duration' : 'distance + duration'}`)),
      h('button', { class: 'btn small', type: 'button', onclick: () => newTypeSheet(ctx, t) }, 'Edit'),
      h('button', {
        class: 'btn small danger', type: 'button', onclick: async () => {
          const msg = count ? `Delete “${t.name}” and its ${count} entr${count === 1 ? 'y' : 'ies'}? This can’t be undone.` : `Delete “${t.name}”?`;
          if (!confirm(msg)) return;
          for (const e of state.entries.filter((x) => x.typeId === t.id)) await remove('entries', e.id);
          for (const g of state.goals.filter((x) => x.activity === 'custom:' + t.id)) await remove('goals', g.id);
          await remove('types', t.id); toast('Deleted'); ctx.rerender();
        },
      }, 'Delete')));
  }
  typesCard.append(h('button', { class: 'btn', type: 'button', onclick: () => newTypeSheet(ctx) }, '+ Add activity type'));

  const stepsInput = h('input', { type: 'text', inputmode: 'numeric', value: s.stepsActive });
  stepsInput.addEventListener('change', async () => {
    const v = num(stepsInput.value);
    if (!Number.isInteger(v) || v < 0) { toast('Enter a whole number'); stepsInput.value = s.stepsActive; return; }
    await setSetting('stepsActive', v); toast('Saved');
  });

  const fileInput = h('input', { type: 'file', accept: 'application/json,.json', class: 'visually-hidden', id: 'import-file' });
  fileInput.addEventListener('change', () => { if (fileInput.files[0]) importFlow(fileInput.files[0], ctx); fileInput.value = ''; });

  main.replaceChildren(
    topbar('Settings'),
    h('section', { class: 'stack' },
      h('div', { class: 'card' }, h('h2', { class: 'card-title' }, 'Appearance'),
        segmented([{ value: 'auto', label: 'System' }, { value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }],
          s.theme, async (v) => { await setSetting('theme', v); applyTheme(); })),
      typesCard,
      h('div', { class: 'card' }, h('h2', { class: 'card-title' }, 'Active days & streaks'),
        field('A steps-only day counts as active from', stepsInput, 'Any gym, walk, run or custom entry always counts.')),
      h('div', { class: 'card' }, h('h2', { class: 'card-title' }, 'Backup & export'),
        h('p', { class: 'muted small' }, 'Your data is stored only on this device. Export a backup regularly and keep it in Files or iCloud Drive.'),
        h('div', { class: 'btn-col' },
          h('button', { class: 'btn primary', type: 'button', id: 'export-json', onclick: exportJSON }, 'Export backup (JSON)'),
          h('label', { class: 'btn', for: 'import-file', role: 'button', tabindex: '0' }, 'Import backup (JSON)'), fileInput,
          h('button', { class: 'btn', type: 'button', id: 'export-csv', onclick: exportActivityCSV }, 'Export activities (CSV)'),
          h('button', { class: 'btn', type: 'button', id: 'export-body-csv', onclick: exportBodyCSV }, 'Export body log (CSV)'))),
      h('div', { class: 'card' }, h('h2', { class: 'card-title' }, 'Danger zone'),
        h('button', {
          class: 'btn danger', type: 'button', onclick: async () => {
            if (!confirm('Delete ALL data on this device? Export a backup first if you might need it.')) return;
            if (!confirm('Really delete everything?')) return;
            await db.wipeAll(); await load(); applyTheme(); toast('All data deleted'); ctx.rerender();
          },
        }, 'Delete all data')),
      h('p', { class: 'muted small center' }, 'MyFitnessTracker · works offline · no account, no tracking')));
}

// ---------- files ----------
/** Save a file: share sheet on iPhone (Save to Files), download link elsewhere. */
export async function saveFile(name, text, mime) {
  const blob = new Blob([text], { type: mime });
  const file = new File([blob], name, { type: mime });
  const isIOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (isIOS && navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: name }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

function exportJSON() {
  saveFile(`myfitnesstracker-backup-${todayStr()}.json`, JSON.stringify(snapshot(), null, 1), 'application/json');
  setSetting('lastBackup', new Date().toISOString());
}

export function activityCSV(entries) {
  return toCSV([...entries].sort((a, b) => a.date.localeCompare(b.date)), [
    { label: 'date', key: 'date' },
    { label: 'activity', get: (e) => activityName(e, state.types) },
    { label: 'exercise', get: (e) => (e.type === 'gym' ? exerciseName(e) : '') },
    { label: 'muscle_group', get: (e) => (e.type === 'gym' ? groupName(e.groupId) : '') },
    { label: 'unit', get: (e) => (e.type === 'gym' ? { kg: 'kg', plates: 'plates', stack: 'full stack + plates', minus: 'full stack - plates' }[e.unit || 'kg'] : '') },
    { label: 'sets', get: (e) => (e.type === 'gym' ? setsOf(e).length : '') },
    { label: 'set_detail', get: (e) => (e.type === 'gym' ? setsOf(e).map((s) => `${s.reps}x${s.w ?? (e.unit === 'kg' || !e.unit ? 'BW' : 0)}`).join(' ') : '') },
    { label: 'distance_km', key: 'distance' },
    { label: 'duration_min', get: (e) => (e.duration != null ? Math.round(e.duration * 100) / 100 : '') },
    { label: 'calories_kcal', key: 'calories' },
    { label: 'steps', key: 'steps' }, { label: 'notes', key: 'notes' },
  ]);
}
function exportActivityCSV() {
  saveFile(`myfitnesstracker-activities-${todayStr()}.csv`, activityCSV(state.entries), 'text/csv');
}
export function bodyCSV() {
  const ms = state.settings.measurements;
  return toCSV([...state.body].sort((a, b) => a.date.localeCompare(b.date)), [
    { label: 'date', key: 'date' }, { label: 'weight_kg', key: 'weight' },
    ...ms.map((m) => ({ label: `${m.label.toLowerCase()}_cm`, get: (r) => r.m?.[m.key] })),
    { label: 'notes', key: 'notes' },
  ]);
}
function exportBodyCSV() {
  saveFile(`myfitnesstracker-body-${todayStr()}.csv`, bodyCSV(), 'text/csv');
}

async function importFlow(file, ctx) {
  let backup;
  try { backup = JSON.parse(await file.text()); } catch { toast('That file isn’t valid JSON'); return; }
  if (backup?.app !== 'fittrack' || !backup.data) { toast('That file isn’t a MyFitnessTracker backup'); return; }
  const n = (k) => (backup.data[k] || []).length;
  const when = backup.exportedAt ? new Date(backup.exportedAt).toLocaleString() : 'unknown date';
  const run = async (mode) => {
    try {
      await db.importAll(backup, mode); await load(); applyTheme();
      sheet.close(); toast((mode === 'replace' ? 'Backup restored' : 'Backup merged') + (state.repaired ? ' · duplicate groups/exercises combined' : '')); ctx.rerender();
    } catch (e) { toast(e.message || 'Import failed'); }
  };
  const sheet = openSheet('Import backup', h('div', { class: 'stack' },
    h('p', {}, `Backup from ${when}: ${n('entries')} activities, ${n('body')} body records, ${n('goals')} goals, ${n('types')} custom types.`),
    h('button', { class: 'btn danger', type: 'button', id: 'import-replace', onclick: () => run('replace') }, 'Replace all current data'),
    h('button', { class: 'btn', type: 'button', id: 'import-merge', onclick: () => run('merge') }, 'Merge into current data'),
    h('p', { class: 'muted small' }, 'Merge keeps current data and adds or updates records from the backup.')));
}

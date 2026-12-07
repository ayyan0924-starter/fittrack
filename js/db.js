// IndexedDB storage. All data lives on the device.
const DB_NAME = 'fittrack';
const DB_VERSION = 1;
export const STORES = ['entries', 'types', 'goals', 'body', 'settings'];

let dbPromise;
function open() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('entries')) {
        const s = db.createObjectStore('entries', { keyPath: 'id' });
        s.createIndex('date', 'date');
        s.createIndex('type', 'type');
      }
      if (!db.objectStoreNames.contains('types')) db.createObjectStore('types', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('goals')) db.createObjectStore('goals', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('body')) {
        db.createObjectStore('body', { keyPath: 'id' }).createIndex('date', 'date');
      }
      if (!db.objectStoreNames.contains('settings')) db.createObjectStore('settings', { keyPath: 'key' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function done(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function tx(stores, mode, fn) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(stores, mode);
    let result;
    Promise.resolve(fn(t)).then((r) => { result = r; }, reject);
    t.oncomplete = () => resolve(result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error || new Error('Transaction aborted'));
  });
}

export const all = (store) => tx([store], 'readonly', (t) => done(t.objectStore(store).getAll()));
export const get = (store, key) => tx([store], 'readonly', (t) => done(t.objectStore(store).get(key)));
export const put = (store, obj) => tx([store], 'readwrite', (t) => { t.objectStore(store).put(obj); return obj; });
export const del = (store, key) => tx([store], 'readwrite', (t) => { t.objectStore(store).delete(key); });

export async function getSetting(key, fallback) {
  const row = await get('settings', key);
  return row ? row.value : fallback;
}
export const setSetting = (key, value) => put('settings', { key, value });

// ---------- backup ----------
export async function exportAll() {
  const data = {};
  for (const s of STORES) data[s] = await all(s);
  return { app: 'fittrack', schema: DB_VERSION, exportedAt: new Date().toISOString(), data };
}

/** Validate then load a backup. mode 'replace' wipes first; 'merge' upserts by id. */
export async function importAll(backup, mode = 'replace') {
  if (!backup || backup.app !== 'fittrack' || typeof backup.data !== 'object') {
    throw new Error('This file is not a FitTrack backup.');
  }
  for (const s of STORES) {
    const rows = backup.data[s];
    if (rows != null && !Array.isArray(rows)) throw new Error(`Backup section "${s}" is malformed.`);
    for (const r of rows || []) {
      const key = s === 'settings' ? r?.key : r?.id;
      if (key == null) throw new Error(`Backup section "${s}" has a row without an id.`);
    }
  }
  await tx(STORES, 'readwrite', (t) => {
    for (const s of STORES) {
      const os = t.objectStore(s);
      if (mode === 'replace') os.clear();
      for (const r of backup.data[s] || []) os.put(r);
    }
  });
}

export async function wipeAll() {
  await tx(STORES, 'readwrite', (t) => { for (const s of STORES) t.objectStore(s).clear(); });
}

// Dados em memória + cópia local + sincronização com o servidor.
// Cada item é um "registro" { id, type, data, updatedAt, deleted, dirty }.
// Vale o registro mais novo (por item), então editar offline em dois aparelhos não apaga nada em massa.
import * as db from './db.js';

const cache = new Map();
const subs = new Set();
const statusSubs = new Set();
export const sync = { status: 'idle', syncedAt: 0 };

let timer = null;
let running = false;
let again = false;

const emit = () => subs.forEach((f) => f());
const setStatus = (s) => {
  sync.status = s;
  statusSubs.forEach((f) => f());
};

export const markOffline = () => setStatus('offline');
export const subscribe = (f) => (subs.add(f), () => subs.delete(f));
export const onStatus = (f) => (statusSubs.add(f), () => statusSubs.delete(f));

export async function init() {
  cache.clear();
  (await db.getAll()).forEach((r) => cache.set(r.id, r));
  sync.syncedAt = (await db.getMeta('syncedAt')) || 0;
}

export const list = (type) =>
  [...cache.values()].filter((r) => r.type === type && !r.deleted).map((r) => ({ id: r.id, ...r.data }));

export function get(id) {
  const r = cache.get(id);
  return r && !r.deleted ? { id: r.id, ...r.data } : null;
}

export const hasAny = () => [...cache.values()].some((r) => !r.deleted);

export function save(type, data, id = `${type}:${crypto.randomUUID()}`) {
  const { id: _ignored, ...clean } = data;
  const rec = { id, type, data: clean, updatedAt: Date.now(), deleted: false, dirty: true };
  cache.set(id, rec);
  db.put(rec);
  emit();
  scheduleSync();
  return id;
}

export function saveMany(type, entries) {
  if (!Array.isArray(entries) || !entries.length) return [];
  const now = Date.now();
  const records = entries.map(({ id, data }) => {
    const recordId = id || `${type}:${crypto.randomUUID()}`;
    const { id: _ignored, ...clean } = data || {};
    return { id: recordId, type, data: clean, updatedAt: now, deleted: false, dirty: true };
  });
  records.forEach((record) => cache.set(record.id, record));
  db.putMany(records);
  emit();
  scheduleSync();
  return records.map((record) => record.id);
}

export function patch(id, partial) {
  const cur = get(id);
  if (!cur) return;
  const { id: _i, ...data } = cur;
  save(cache.get(id).type, { ...data, ...partial }, id);
}

export function remove(id) {
  const r = cache.get(id);
  if (!r) return;
  const rec = { ...r, data: {}, deleted: true, updatedAt: Date.now(), dirty: true };
  cache.set(id, rec);
  db.put(rec);
  emit();
  scheduleSync();
}

export function scheduleSync(ms = 1500) {
  clearTimeout(timer);
  timer = setTimeout(syncNow, ms);
}

export async function syncNow() {
  if (running) {
    again = true;
    return sync.status;
  }
  if (!navigator.onLine) {
    setStatus('offline');
    return 'offline';
  }
  running = true;
  setStatus('syncing');
  try {
    let cursor = (await db.getMeta('cursor')) || 0;
    for (let round = 0; round < 30; round++) {
      const dirty = [...cache.values()].filter((r) => r.dirty).slice(0, 300);
      const res = await fetch('/api/sync', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-requested-with': 'painel' },
        body: JSON.stringify({
          since: cursor,
          records: dirty.map(({ id, type, data, updatedAt, deleted }) => ({ id, type, data, updatedAt, deleted })),
        }),
      });
      if (res.status === 401) {
        setStatus('auth');
        return 'auth';
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const out = await res.json();

      const changed = [];
      for (const sent of dirty) {
        const local = cache.get(sent.id);
        if (local && local.dirty && local.updatedAt === sent.updatedAt) {
          local.dirty = false;
          changed.push(local);
        }
      }
      for (const r of out.records) {
        const local = cache.get(r.id);
        if (!local || r.updatedAt > local.updatedAt) {
          const rec = { id: r.id, type: r.type, data: r.data, updatedAt: r.updatedAt, deleted: !!r.deleted, dirty: false };
          cache.set(rec.id, rec);
          changed.push(rec);
        }
      }
      if (changed.length) await db.putMany(changed);
      cursor = out.cursor;
      await db.setMeta('cursor', cursor);
      const pending = [...cache.values()].some((r) => r.dirty);
      if (!out.more && !pending) break;
    }
    sync.syncedAt = Date.now();
    await db.setMeta('syncedAt', sync.syncedAt);
    setStatus('ok');
    emit();
    return 'ok';
  } catch (err) {
    console.warn('Falha ao sincronizar', err);
    setStatus(navigator.onLine ? 'error' : 'offline');
    return 'error';
  } finally {
    running = false;
    if (again) {
      again = false;
      scheduleSync(300);
    }
  }
}

// ---- backup ----
export function exportAll() {
  const records = [...cache.values()]
    .filter((r) => !r.deleted)
    .map(({ id, type, data, updatedAt }) => ({ id, type, data, updatedAt }));
  return { app: 'painel-vitor', version: 1, exportedAt: new Date().toISOString(), records };
}

export function importAll(file) {
  if (file?.app !== 'painel-vitor' || !Array.isArray(file.records)) throw new Error('Arquivo de backup inválido.');
  let n = 0;
  for (const r of file.records) {
    if (typeof r?.id !== 'string' || typeof r.type !== 'string' || !r.data) continue;
    const local = cache.get(r.id);
    if (local && local.updatedAt >= r.updatedAt) continue;
    cache.set(r.id, { id: r.id, type: r.type, data: r.data, updatedAt: r.updatedAt || Date.now(), deleted: false, dirty: true });
    db.put(cache.get(r.id));
    n++;
  }
  emit();
  scheduleSync(300);
  return n;
}

export async function wipeLocal() {
  cache.clear();
  await db.clearAll();
  emit();
}

// Cópia local de todos os dados (IndexedDB). É ela que permite abrir o site sem internet.
const NAME = 'painel-vitor';
let opened;

function open() {
  opened ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(NAME, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore('records', { keyPath: 'id' });
      req.result.createObjectStore('meta');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return opened;
}

const wrap = (req) =>
  new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

export async function getAll() {
  const db = await open();
  return wrap(db.transaction('records').objectStore('records').getAll());
}

export async function put(rec) {
  const db = await open();
  return wrap(db.transaction('records', 'readwrite').objectStore('records').put(rec));
}

export async function putMany(recs) {
  const db = await open();
  const tx = db.transaction('records', 'readwrite');
  recs.forEach((r) => tx.objectStore('records').put(r));
  return new Promise((resolve, reject) => {
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
  });
}

export async function getMeta(key) {
  const db = await open();
  return wrap(db.transaction('meta').objectStore('meta').get(key));
}

export async function setMeta(key, value) {
  const db = await open();
  return wrap(db.transaction('meta', 'readwrite').objectStore('meta').put(value, key));
}

export async function clearAll() {
  const db = await open();
  const tx = db.transaction(['records', 'meta'], 'readwrite');
  tx.objectStore('records').clear();
  tx.objectStore('meta').clear();
  return new Promise((resolve, reject) => {
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
  });
}

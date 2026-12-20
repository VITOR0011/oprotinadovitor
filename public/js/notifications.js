import * as store from './store.js';
import { ymd, dow } from './util.js';
import { habitsOn, isDone } from './stats.js';

let timer = null;
let pushPreparation = null;
const sentKey = 'rotinas:reminders:sent';

function decodeKey(value) {
  const raw = String(value || '').replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(raw + '='.repeat((4 - raw.length % 4) % 4)), (c) => c.charCodeAt(0));
}

function sentToday() {
  try {
    const saved = JSON.parse(localStorage.getItem(sentKey) || '{}');
    return saved.date === ymd() ? new Set(saved.ids || []) : new Set();
  } catch { return new Set(); }
}

function saveSent(ids) {
  localStorage.setItem(sentKey, JSON.stringify({ date: ymd(), ids: [...ids] }));
}

function reminders(now = new Date()) {
  const date = ymd(now);
  const minute = now.getHours() * 60 + now.getMinutes();
  const items = [];
  const add = (id, title, time, url, detail = '') => {
    if (!/^\d{2}:\d{2}$/.test(time || '')) return;
    const [h, m] = time.split(':').map(Number);
    if (h * 60 + m !== minute) return;
    items.push({ id: date + ':' + id, title, body: detail || 'Está na hora.', url });
  };

  habitsOn(date).filter((x) => !isDone(x.id, date) && x.hora).forEach((x) =>
    add(x.id, x.nome, x.hora, '/#/hoje', 'Hábito previsto para agora.'),
  );
  store.list('task').filter((x) => x.prazo === date && !x.done && x.hora).forEach((x) =>
    add(x.id, x.titulo, x.hora, '/#/hoje', 'Tarefa agendada para agora.'),
  );
  store.list('evento').filter((x) => x.data === date && x.hora).forEach((x) =>
    add(x.id, x.titulo, x.hora, '/#/calendario', 'Compromisso agendado para agora.'),
  );
  const weekday = dow(now);
  store.list('bloco').filter((x) => (x.days || []).includes(weekday) && x.inicio).forEach((x) =>
    add(x.id, x.nome, x.inicio, '/#/semana', 'Bloco da sua rotina semanal.'),
  );
  return items;
}

function preparePush() {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) return Promise.reject(new Error('Push não disponível neste navegador.'));
  if (!pushPreparation) {
    pushPreparation = Promise.all([
      navigator.serviceWorker.ready,
      fetch('/api/push/key', { credentials: 'same-origin' }),
    ]).then(async ([registration, response]) => {
      if (!response.ok) throw new Error('O servidor não disponibilizou a chave de notificações.');
      const data = await response.json();
      if (!data.key) throw new Error('Chave de notificações ausente.');
      return { registration, applicationServerKey: decodeKey(data.key) };
    }).catch((error) => {
      pushPreparation = null;
      throw error;
    });
  }
  return pushPreparation;
}

async function hasPushSubscription() {
  if (!('serviceWorker' in navigator)) return false;
  try {
    const registration = await navigator.serviceWorker.ready;
    return !!(await registration.pushManager?.getSubscription());
  } catch { return false; }
}

async function checkLocal() {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  if (await hasPushSubscription()) return; // O servidor cuida dos lembretes em segundo plano.
  const registration = await navigator.serviceWorker?.ready;
  if (!registration?.showNotification) return;
  const sent = sentToday();
  for (const item of reminders()) {
    if (sent.has(item.id)) continue;
    await registration.showNotification(item.title, {
      body: item.body,
      icon: '/icon-192.png',
      badge: '/icon-192.png',
      tag: item.id,
      renotify: false,
      requireInteraction: true,
      vibrate: [200, 100, 200],
      data: { url: item.url },
    });
    sent.add(item.id);
  }
  saveSent(sent);
}

export function start() {
  if (timer) return;
  checkLocal().catch(() => {});
  preparePush().catch(() => {});
  timer = setInterval(() => checkLocal().catch(() => {}), 15000);
}

export async function enable() {
  if (!('Notification' in window)) throw new Error('Este navegador não oferece notificações.');
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') throw new Error('A permissão de notificações não foi concedida.');
  if (!('serviceWorker' in navigator)) throw new Error('Este navegador não oferece suporte ao aplicativo instalado.');

  if (!('PushManager' in window)) {
    start();
    return 'local';
  }

  const prepared = await preparePush();
  const registration = prepared.registration;
  const applicationServerKey = prepared.applicationServerKey;
  let subscription = await registration.pushManager.getSubscription();
  if (!subscription) {
    subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey });
  }

  const response = await fetch('/api/push/subscribe', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'painel' },
    body: JSON.stringify(subscription.toJSON()),
  });
  if (!response.ok) {
    start();
    throw new Error('A inscrição foi criada no aparelho, mas não pôde ser salva no servidor.');
  }
  start();
  return 'push';
}

export async function disable() {
  if (!('serviceWorker' in navigator)) return false;
  const registration = await navigator.serviceWorker.ready;
  const subscription = await registration.pushManager?.getSubscription();
  if (!subscription) return false;
  await fetch('/api/push/unsubscribe', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'painel' },
    body: JSON.stringify({ endpoint: subscription.endpoint }),
  });
  await subscription.unsubscribe();
  return true;
}

export async function isSubscribed() {
  return hasPushSubscription();
}

export function status() {
  if (!('Notification' in window)) return 'unsupported';
  return Notification.permission;
}


export async function test() {
  if (!('serviceWorker' in navigator)) throw new Error('Service Worker indisponível neste navegador.');
  const registration = await navigator.serviceWorker.ready;
  const subscription = await registration.pushManager?.getSubscription();
  if (!subscription) throw new Error('Ative as notificações em segundo plano primeiro.');
  const response = await fetch('/api/push/test', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'painel' },
    body: JSON.stringify({ endpoint: subscription.endpoint }),
  });
  if (!response.ok) {
    let message = 'Não foi possível enviar a notificação de teste.';
    try { message = (await response.json()).error || message; } catch {}
    throw new Error(message);
  }
  return true;
}

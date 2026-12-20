import * as store from './store.js';
import { ymd, dow } from './util.js';
import { habitsOn, isDone } from './stats.js';

let timer = null;
const sentKey = 'rotinas:reminders:sent';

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
    if (!/^\\d{2}:\\d{2}$/.test(time || '')) return;
    const [h, m] = time.split(':').map(Number);
    if (h * 60 + m !== minute) return;
    items.push({ id: `${date}:${id}`, title, body: detail || 'Está na hora.', url });
  };

  habitsOn(date).filter((x) => !isDone(x.id, date) && x.hora).forEach((x) =>
    add(x.id, x.nome, x.hora, '#/hoje', 'Hábito previsto para agora.'),
  );
  store.list('task').filter((x) => x.prazo === date && !x.done && x.hora).forEach((x) =>
    add(x.id, x.titulo, x.hora, '#/hoje', 'Tarefa agendada para agora.'),
  );
  store.list('evento').filter((x) => x.data === date && x.hora).forEach((x) =>
    add(x.id, x.titulo, x.hora, '#/calendario', 'Compromisso agendado para agora.'),
  );
  const weekday = dow(now);
  store.list('bloco').filter((x) => (x.days || []).includes(weekday) && x.inicio).forEach((x) =>
    add(x.id, x.nome, x.inicio, '#/semana', 'Bloco da sua rotina semanal.'),
  );
  return items;
}

async function check() {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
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
      data: { url: item.url },
    });
    sent.add(item.id);
  }
  saveSent(sent);
}

export function start() {
  if (timer) return;
  check().catch(() => {});
  timer = setInterval(() => check().catch(() => {}), 15000);
}

export async function enable() {
  if (!('Notification' in window)) throw new Error('Este navegador não oferece notificações.');
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') throw new Error('A permissão de notificações não foi concedida.');
  if (!('serviceWorker' in navigator)) throw new Error('Este navegador não oferece suporte ao aplicativo instalado.');
  await navigator.serviceWorker.ready;
  start();
  return permission;
}

export function status() {
  if (!('Notification' in window)) return 'unsupported';
  return Notification.permission;
}

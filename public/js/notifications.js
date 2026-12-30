import * as store from './store.js';
import { ymd, dow } from './util.js';
import { habitsOn, habitTime, isDone, timer as readTimer, timerRemainingMs } from './stats.js';
import { toast } from './ui.js';

let timer = null;
let pushPreparation = null;
let serverPushReady = false;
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
  const tomorrow = ymd(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1));
  const items = [];
  const sheetUrl = (day) => '/#/hoje?data=' + day;

  const add = (id, title, time, url, detail = '', options = {}, scheduledDate = date) => {
    if (!/^\d{2}:\d{2}$/.test(time || '')) return;
    const [h, m] = time.split(':').map(Number);
    const lead = Math.max(0, Math.min(60, Number(options.antecedencia) || 0));
    const target = new Date(scheduledDate + 'T' + time + ':00');
    target.setMinutes(target.getMinutes() - lead);
    if (ymd(target) !== date) return;
    if (target.getHours() * 60 + target.getMinutes() !== minute) return;
    const body = lead
      ? 'Começa em ' + lead + ' min (' + time + '). ' + detail
      : detail || 'Está na hora.';
    items.push({
      id: scheduledDate + ':' + id + ':' + time,
      title,
      body,
      url,
      alarm: !!options.alarme,
    });
  };

  for (const scheduledDate of [date, tomorrow]) {
    habitsOn(scheduledDate)
      .map((x) => { const t = habitTime(x, scheduledDate); return { ...x, hora: t.hora, fim: t.fim }; })
      .filter((x) => !Array.isArray(x.lembretes) && !isDone(x.id, scheduledDate) && x.hora && x.notificar !== false)
      .forEach((x) => add(x.id, x.nome, x.hora, sheetUrl(scheduledDate), x.fim ? 'Duração prevista até ' + x.fim + '.' : 'Hábito previsto para agora.', x, scheduledDate));
    store.list('task')
      .filter((x) => !Array.isArray(x.lembretes) && x.prazo === scheduledDate && !x.done && x.hora && x.notificar !== false)
      .forEach((x) => add(x.id, x.titulo, x.hora, sheetUrl(scheduledDate), x.fim ? 'Duração prevista até ' + x.fim + '.' : 'Tarefa agendada para agora.', x, scheduledDate));
  }

  for (const scheduledDate of [date, tomorrow]) {
    store.list('evento').filter((x) => !Array.isArray(x.lembretes) && x.data === scheduledDate && x.hora && x.notificar !== false).forEach((x) =>
      add(x.id, x.titulo, x.hora, sheetUrl(scheduledDate), 'Compromisso agendado para agora.', x, scheduledDate),
    );
  }
  // Vários lembretes por item (hora, tipo e cronograma), como no HabitNow.
  const multi = (x, occ, title, url, fallback) => {
    if (x.notificar === false) return;
    (x.lembretes || []).forEach((r, i) => {
    if (!r || r.tipo === 'off' || !/^\d{2}:\d{2}$/.test(r.hora || '')) return;
    const antes = r.modo === 'antes' ? Math.max(1, Math.min(30, Number(r.antes) || 1)) : 0;
    const occDay = new Date(occ + 'T12:00:00');
    if (r.modo === 'dias' && !(r.dias || []).includes(dow(occDay))) return;
    if (ymd(new Date(occDay.getTime() - antes * 86400000)) !== date) return;
    const [hh, mm] = r.hora.split(':').map(Number);
    if (hh * 60 + mm !== minute) return;
    items.push({ id: occ + ':' + x.id + ':' + i + ':' + r.hora, title, body: antes ? 'Em ' + antes + (antes === 1 ? ' dia.' : ' dias.') : fallback, url, alarm: r.tipo === 'alarme' });
    });
  };
  for (let n = 0; n < 31; n++) {
    const occ = ymd(new Date(now.getFullYear(), now.getMonth(), now.getDate() + n));
    habitsOn(occ).filter((x) => Array.isArray(x.lembretes) && !isDone(x.id, occ)).forEach((x) => multi(x, occ, x.nome, sheetUrl(occ), 'Hábito previsto para agora.'));
    store.list('task').filter((x) => Array.isArray(x.lembretes) && x.prazo === occ && !x.done).forEach((x) => multi(x, occ, x.titulo, sheetUrl(occ), 'Tarefa agendada para agora.'));
    store.list('evento').filter((x) => Array.isArray(x.lembretes) && x.data === occ).forEach((x) => multi(x, occ, x.titulo, sheetUrl(occ), 'Compromisso agendado para agora.'));
  }

  const weekday = dow(now);
  store.list('bloco').filter((x) => (x.days || []).includes(weekday) && x.inicio).forEach((x) =>
    add(x.id, x.nome, x.inicio, sheetUrl(date), 'Bloco da sua rotina semanal.'),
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
      const prepared = { registration, applicationServerKey: decodeKey(data.key) };
      const existing = await registration.pushManager.getSubscription();
      if (existing) {
        const saved = await fetch('/api/push/subscribe', {
          method: 'POST', credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'painel' },
          body: JSON.stringify(existing.toJSON()),
        });
        if (!saved.ok) throw new Error('Não foi possível sincronizar a inscrição de notificações deste aparelho.');
        serverPushReady = true;
      }
      return prepared;
    }).catch((error) => {
      pushPreparation = null;
      throw error;
    });
  }
  return pushPreparation;
}

async function hasPushSubscription() {
  return serverPushReady;
}

async function checkLocal() {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  if (serverPushReady) return; // O servidor cuida dos lembretes em segundo plano.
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
      requireInteraction: !!item.alarm,
      renotify: !!item.alarm,
      vibrate: item.alarm ? [400, 150, 400, 150, 800] : [120, 60, 120],
      actions: [{ action: 'open', title: 'Abrir no Rotinas' }],
      data: { url: item.url },
    });
    sent.add(item.id);
  }
  saveSent(sent);
}

// ---------- fim do temporizador: som, aviso na tela e notificação ----------
let audio = null;
const unlockAudio = () => {
  try {
    audio = audio || new (window.AudioContext || window.webkitAudioContext)();
    audio.resume?.();
  } catch { /* sem áudio */ }
};
['pointerdown', 'keydown', 'touchstart'].forEach((t) => document.addEventListener(t, unlockAudio, { once: false, passive: true }));

export function chime() {
  unlockAudio();
  if (!audio) return;
  const t0 = audio.currentTime;
  [[880, 0], [1175, 0.24], [1568, 0.48], [1175, 0.9], [1568, 1.14]].forEach(([freq, delay]) => {
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    osc.type = 'sine';
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.0001, t0 + delay);
    gain.gain.exponentialRampToValueAtTime(0.35, t0 + delay + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + delay + 0.4);
    osc.connect(gain).connect(audio.destination);
    osc.start(t0 + delay);
    osc.stop(t0 + delay + 0.45);
  });
}

async function watchTimer() {
  const t = readTimer();
  if (!(t.active && t.running && t.mode === 'countdown')) return;
  if (timerRemainingMs(t, Date.now()) > 0) return;
  // encerra e salva a sessão (quem chegar primeiro, aqui ou na Folha do dia, vence)
  const end = Date.now();
  store.save('settings', { active: false, running: false }, 'settings:timer');
  if (t.plannedMs >= 60000) {
    store.save('session', {
      date: ymd(new Date(t.startedAt)), start: t.startedAt, end, min: t.plannedMs / 60000,
      cat: t.cat, label: t.label || '', mode: 'countdown', plannedMinutes: t.plannedMs / 60000,
    });
  }
  chime();
  toast('Tempo concluído' + (t.label ? ': ' + t.label : '') + '.');
  try { navigator.vibrate?.([300, 120, 300, 120, 600]); } catch { /* ignora */ }
  if (!serverPushReady && 'Notification' in window && Notification.permission === 'granted') {
    const registration = await navigator.serviceWorker?.ready;
    registration?.showNotification?.('Tempo concluído', {
      body: t.label ? t.label + ' · ' + Math.round(t.plannedMs / 60000) + ' min' : 'Seu temporizador terminou.',
      icon: '/icon-192.png', badge: '/icon-192.png', tag: 'timer-done', renotify: true,
      vibrate: [300, 120, 300, 120, 600],
      actions: [{ action: 'open', title: 'Abrir no Rotinas' }],
      data: { url: '/#/hoje?data=' + ymd(new Date(t.startedAt)) },
    });
  }
}
setInterval(() => { watchTimer().catch(() => {}); }, 1000);

export function start() {
  if (timer) return;
  preparePush().catch(() => {}).finally(() => checkLocal().catch(() => {}));
  timer = setInterval(() => {
    if (!serverPushReady) preparePush().catch(() => {});
    checkLocal().catch(() => {});
  }, 15000);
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
    serverPushReady = false;
    pushPreparation = null;
    start();
    throw new Error('A inscrição foi criada no aparelho, mas não pôde ser salva no servidor.');
  }
  serverPushReady = true;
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
  serverPushReady = false;
  pushPreparation = null;
  return true;
}

export async function isSubscribed() {
  try { await preparePush(); } catch {}
  return hasPushSubscription();
}

export function status() {
  if (!('Notification' in window)) return 'unsupported';
  return Notification.permission;
}


export async function test() {
  await preparePush();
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

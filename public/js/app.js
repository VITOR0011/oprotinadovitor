import * as store from './store.js';
import * as auth from './auth.js';
import { h, mount } from './ui.js';
import { seedIfNeeded } from './seed.js';
import { fmtTime } from './util.js';
import * as today from './views/today.js';
import * as dashboard from './views/dashboard.js';
import * as goals from './views/goals.js';
import * as habits from './views/habits.js';
import * as study from './views/study.js';
import * as central from './views/central.js';
import * as olympiads from './views/olympiads.js';
import * as week from './views/week.js';
import * as calendar from './views/calendar.js';
import * as caderno from './views/caderno.js';
import * as review from './views/review.js';
import * as settings from './views/settings.js';
import * as tutorial from './views/tutorial.js';
import * as notifications from './notifications.js';

const ROUTES = [
  ['inicio', 'Visão geral', dashboard, true],
  ['hoje', 'Folha do dia', today, true],
  ['metas', 'Metas', goals, true],
  ['habitos', 'Hábitos', habits, true],
  ['estudo', 'Estudo', study, true],
  ['central', 'Central', central, true],
  ['olimpiadas', 'Olimpíadas', olympiads],
  ['semana', 'Semana', week],
  ['calendario', 'Calendário', calendar],
  ['caderno', 'Caderno', caderno],
  ['revisao', 'Revisão', review],
  ['ajustes', 'Configurações', settings],
  ['tutorial', 'Tutorial', tutorial],
];

const app = document.getElementById('app');
let main = null;
let dispose = null;
let pending = false;
let routeId = null;
let started = false;
let statusEl = null;

// ---------- entrada ----------
function showMessage(title, text, action) {
  mount(app, h('main', { class: 'gate' }, h('h1', {}, title), h('p', { class: 'muted' }, text), action));
}

function showLogin(error = '') {
  dispose?.();
  dispose = null;
  main = null;
  const pw = h('input', { type: 'password', autocomplete: 'current-password', required: true, 'aria-label': 'Senha', placeholder: 'Senha' });
  const err = h('p', { class: 'error', role: 'alert' }, error);
  const btn = h('button', { class: 'btn primary big', type: 'submit' }, 'Entrar');
  mount(
    app,
    h(
      'main',
      { class: 'gate' },
      h('h1', {}, 'Rotinas'),
      h('p', { class: 'muted' }, 'Acesso só para você.'),
      h(
        'form',
        {
          onsubmit: async (e) => {
            e.preventDefault();
            btn.disabled = true;
            btn.textContent = 'Entrando';
            const res = await auth.login(pw.value);
            if (res.ok) {
              localStorage.setItem('hadSession', '1');
              return boot();
            }
            btn.disabled = false;
            btn.textContent = 'Entrar';
            err.textContent = res.error;
            pw.select();
          },
        },
        pw,
        err,
        btn,
      ),
    ),
  );
  pw.focus();
}

// ---------- casca do app ----------
function statusLabel() {
  const s = store.sync.status;
  if (s === 'syncing') return 'Sincronizando';
  if (s === 'offline') return 'Sem internet. Dados salvos neste aparelho.';
  if (s === 'error') return 'Falha ao sincronizar. Tentando de novo.';
  return store.sync.syncedAt ? `Sincronizado às ${fmtTime(store.sync.syncedAt)}` : '';
}

function showApp() {
  const links = (list) => list.map(([id, nome]) => h('a', { href: `#/${id}`, 'data-route': id }, nome));
  statusEl = h('p', { class: 'sync' });
  paintStatus();

  main = h('main', { id: 'main', tabindex: '-1' });
  const bottomIds = new Set(['inicio', 'hoje', 'habitos', 'central']);
  const bottomLinks = [['inicio', 'Início'], ['hoje', 'Hoje'], ['habitos', 'Hábitos'], ['central', 'Central']].map(([id, label]) => h('a', { href: `#/${id}`, 'data-route': id }, label));
  const more = h(
    'details',
    { class: 'more' },
    h('summary', {}, 'Mais'),
    h('div', { class: 'more-menu' }, links(ROUTES.filter((r) => !bottomIds.has(r[0]))), h('div', { class: 'sync' }, statusLabel())),
  );
  more.addEventListener('click', (e) => e.target.closest('a') && more.removeAttribute('open'));

  mount(
    app,
    h(
      'div',
      { class: 'shell' },
      h('nav', { class: 'side', 'aria-label': 'Principal' }, h('div', { class: 'brand' }, 'Rotinas'), h('a', { class: 'tutorial-shortcut', href: '#/tutorial', 'data-route': 'tutorial' }, 'Como usar o Rotinas'), links(ROUTES.filter((r) => r[0] !== 'tutorial')), statusEl),
      main,
      h('nav', { class: 'bottom', 'aria-label': 'Principal' }, bottomLinks, more),
    ),
  );

  main.addEventListener('focusout', () =>
    setTimeout(() => {
      if (pending && !editing()) {
        pending = false;
        rerender();
      }
    }, 0),
  );
  show(true);
}

function paintStatus() {
  if (!statusEl) return;
  statusEl.textContent = statusLabel();
  statusEl.dataset.state = store.sync.status;
}

store.subscribe(() => {
  if (!main) return;
  if (editing()) pending = true;
  else rerender();
});
store.onStatus(() => {
  paintStatus();
  if (store.sync.status === 'auth' && main) showLogin('Sua sessão expirou. Entre de novo.');
});

const editing = () => {
  const a = document.activeElement;
  return !!(a && main?.contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName));
};

function currentRoute() {
  const id = location.hash.replace(/^#\//, '').split('?')[0] || 'inicio';
  return ROUTES.find((r) => r[0] === id) || ROUTES[0];
}

function rerender() {
  if (!main) return;
  dispose?.();
  dispose = currentRoute()[2].render(main) || null;
}

function show(navigated) {
  const [id, nome] = currentRoute();
  document.title = `${nome} | Rotinas`;
  document.querySelectorAll('[data-route]').forEach((a) => (id === a.dataset.route ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
  rerender();
  if (navigated && routeId !== id) {
    routeId = id;
    main.scrollTo?.(0, 0);
    window.scrollTo(0, 0);
    main.focus({ preventScroll: true });
    main.classList.add('entering');
    setTimeout(() => main?.classList.remove('entering'), 900);
  }
}

// ---------- início ----------
async function boot() {
  await store.init();
  mount(app, h('p', { class: 'boot' }, 'Carregando'));
  const session = await auth.checkSession();
  if (session === 'login') return showLogin();
  const offline = session !== 'ok';
  if (offline && (localStorage.getItem('hadSession') !== '1' || !store.hasAny())) {
    return showMessage('Sem conexão', 'Este aparelho ainda não foi liberado para uso offline. Entre uma vez com internet e os dados ficarão guardados aqui.', h('button', { class: 'btn primary', onclick: () => location.reload() }, 'Tentar de novo'));
  }
  if (!offline) localStorage.setItem('hadSession', '1');
  showApp();
  notifications.start();
  if (offline) store.markOffline();
  if (!offline) {
    const result = await store.syncNow();
    if (result === 'ok' && seedIfNeeded()) rerender();
  }
}

window.addEventListener('hashchange', () => started && show(true));
window.addEventListener('online', () => store.syncNow());
document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && Date.now() - store.sync.syncedAt > 30000 && store.syncNow());
setInterval(() => document.visibilityState === 'visible' && store.sync.status !== 'auth' && started && store.syncNow(), 60000);

if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});

boot().then(() => (started = true));

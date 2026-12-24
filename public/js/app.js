import * as store from './store.js';
import * as auth from './auth.js';
import { h, mount } from './ui.js';
import { seedIfNeeded } from './seed.js';
import { capture, enter, startDrafts } from './drafts.js';
import { fmtTime, ymd } from './util.js';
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
import { taskForm, eventoForm, lembreteForm, habitForm, blocoForm, goalForm } from './forms.js';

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

function applyTheme(theme = 'system') {
  const selected = ['system', 'light', 'dark'].includes(theme) ? theme : 'system';
  document.documentElement.dataset.theme = selected;
  const dark = selected === 'dark'
    || (selected === 'system' && !!window.matchMedia?.('(prefers-color-scheme: dark)').matches);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', dark ? '#121513' : '#f0f2ec');
}

window.matchMedia?.('(prefers-color-scheme: dark)').addEventListener?.('change', () => {
  if (document.documentElement.dataset.theme === 'system') applyTheme('system');
});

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
  const route = (id) => ROUTES.find((item) => item[0] === id);
  const shortLabels = {
    inicio: 'IN', hoje: 'HO', estudo: 'ES', central: 'CE',
    semana: 'SE', habitos: 'HB', metas: 'MT', calendario: 'CA',
    olimpiadas: 'OL', caderno: 'CD', revisao: 'RV', ajustes: 'CF', tutorial: 'TU',
  };
  const makeLinks = (ids) => ids.map((id) => {
    const item = route(id);
    return h('a', {
      href: '#/' + id,
      'data-route': id,
      'data-short': shortLabels[id] || item[1].slice(0, 1).toUpperCase(),
      'aria-label': item[1],
      title: item[1],
    }, item[1]);
  });
  const status = () => h('div', { class: 'nav-status' }, statusEl);
  const group = (label, ids, open = false, className = 'side-group') =>
    h('details', { class: className, open },
      h('summary', { title: label, 'aria-label': label }, label),
      h('nav', { 'aria-label': label }, makeLinks(ids)),
    );

  statusEl = h('p', { class: 'sync' });
  paintStatus();
  main = h('main', { id: 'main', tabindex: '-1' });

  const primaryIds = ['inicio', 'hoje', 'estudo', 'central'];
  const secondaryGroups = [
    { label: 'Planejamento', ids: ['semana', 'habitos', 'metas', 'calendario'] },
    { label: 'Competições e revisão', ids: ['olimpiadas', 'caderno', 'revisao'] },
    { label: 'Sistema', ids: ['ajustes', 'tutorial'] },
  ];
  const primaryLinks = makeLinks(primaryIds);
  const sideGroups = secondaryGroups.map((g) => group(g.label, g.ids));
  const sideToggle = h('button', {
    type: 'button',
    class: 'side-toggle',
    'aria-label': 'Recolher menu lateral',
    'aria-expanded': 'true',
    title: 'Recolher menu lateral',
  }, '‹');
  const sideResize = h('div', {
    class: 'side-resize',
    role: 'separator',
    'aria-orientation': 'vertical',
    'aria-label': 'Redimensionar menu lateral',
    'aria-valuemin': '200',
    'aria-valuemax': '340',
    tabindex: '0',
    title: 'Arraste para redimensionar. Duplo clique para restaurar.',
  });
  const side = h('nav', { class: 'side', 'aria-label': 'Navegação principal' },
    h('div', { class: 'side-brand' },
      h('img', { class: 'brand-logo', src: '/icon.svg', alt: 'Rotinas', width: '36', height: '36' }),
      h('div', { class: 'side-brand-copy' }, h('strong', {}, 'Rotinas'), h('span', {}, 'Seu espaço de organização')),
      sideToggle,
    ),
    h('p', { class: 'side-section-label' }, 'PRINCIPAL'),
    h('div', { class: 'side-primary' }, primaryLinks),
    h('p', { class: 'side-section-label side-section-label-secondary' }, 'ÁREAS'),
    ...sideGroups,
    status(),
    sideResize,
  );

  const moreSummary = h('summary', { 'aria-label': 'Abrir outras áreas' }, 'Mais');
  const more = h('details', { class: 'more' }, moreSummary,
    h('div', { class: 'more-menu' },
      ...secondaryGroups.map((g) =>
        h('section', { class: 'more-group' },
          h('p', { class: 'more-group-title' }, g.label),
          makeLinks(g.ids),
        ),
      ),
      h('div', { class: 'more-status' }, statusLabel()),
    ),
  );
  more.addEventListener('click', (e) => {
    if (e.target.closest('a')) more.removeAttribute('open');
  });

  const bottomLinks = [
    ['inicio', 'Início'],
    ['hoje', 'Hoje'],
    ['estudo', 'Estudo'],
    ['central', 'Central'],
  ].map(([id, label]) => h('a', { href: '#/' + id, 'data-route': id }, label));

  const quickItems = [
    ['Tarefa', () => taskForm(null, { prazo: ymd() })],
    ['Lembrete', () => lembreteForm(null, { data: ymd() })],
    ['Compromisso', () => eventoForm(null, { data: ymd() })],
    ['Hábito', () => habitForm()],
    ['Bloco da semana', () => blocoForm()],
    ['Meta', () => goalForm()],
  ];
  const quick = h('details', { class: 'quick-new' },
    h('summary', { 'aria-label': 'Adicionar novo item' }, '+'),
    h('div', { class: 'quick-new-menu' },
      quickItems.map(([label, run]) => h('button', { type: 'button', onclick: () => { quick.removeAttribute('open'); run(); } }, label)),
    ),
  );
  document.addEventListener('click', (e) => { if (quick.open && !quick.contains(e.target)) quick.removeAttribute('open'); });

  const shell = h('div', { class: 'shell' },
    side,
    main,
    quick,
    h('nav', { class: 'bottom', 'aria-label': 'Navegação principal' }, bottomLinks, more),
  );
  mount(app, shell);

  const storedWidth = Number(localStorage.getItem('rotinas:sidebar-width'));
  sideResize.setAttribute('aria-valuenow', '252');
  const applySidebarWidth = (width) => {
    const next = Math.max(200, Math.min(340, Math.round(width)));
    shell.style.setProperty('--sidebar-width', next + 'px');
    sideResize.setAttribute('aria-valuenow', String(next));
    try { localStorage.setItem('rotinas:sidebar-width', String(next)); } catch { /* preferência opcional */ }
  };
  if (Number.isFinite(storedWidth) && storedWidth >= 200 && storedWidth <= 340) applySidebarWidth(storedWidth);
  const setSidebarCollapsed = (collapsed) => {
    shell.classList.toggle('sidebar-collapsed', collapsed);
    sideToggle.textContent = collapsed ? '›' : '‹';
    sideToggle.setAttribute('aria-label', collapsed ? 'Expandir menu lateral' : 'Recolher menu lateral');
    sideToggle.title = collapsed ? 'Expandir menu lateral' : 'Recolher menu lateral';
    sideToggle.setAttribute('aria-expanded', String(!collapsed));
    try { localStorage.setItem('rotinas:sidebar-collapsed', String(collapsed)); } catch { /* preferência opcional */ }
  };
  setSidebarCollapsed(localStorage.getItem('rotinas:sidebar-collapsed') === 'true');
  sideToggle.addEventListener('click', () => setSidebarCollapsed(!shell.classList.contains('sidebar-collapsed')));

  let resizingPointer = null;
  const stopResize = (event) => {
    if (resizingPointer == null || (event && event.pointerId !== resizingPointer)) return;
    try { if (sideResize.hasPointerCapture(resizingPointer)) sideResize.releasePointerCapture(resizingPointer); } catch { /* captura já liberada */ }
    resizingPointer = null;
    sideResize.classList.remove('is-resizing');
  };
  sideResize.addEventListener('pointerdown', (event) => {
    if (shell.classList.contains('sidebar-collapsed') || event.button > 0) return;
    event.preventDefault();
    resizingPointer = event.pointerId;
    sideResize.classList.add('is-resizing');
    try { sideResize.setPointerCapture(event.pointerId); } catch { /* fallback */ }
  });
  sideResize.addEventListener('pointermove', (event) => {
    if (event.pointerId !== resizingPointer) return;
    applySidebarWidth(event.clientX - shell.getBoundingClientRect().left);
  });
  sideResize.addEventListener('pointerup', stopResize);
  sideResize.addEventListener('pointercancel', stopResize);
  sideResize.addEventListener('lostpointercapture', stopResize);
  sideResize.addEventListener('dblclick', () => applySidebarWidth(252));
  sideResize.addEventListener('keydown', (event) => {
    if (event.key === 'Home') { event.preventDefault(); applySidebarWidth(252); }
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      const current = Number.parseInt(getComputedStyle(shell).getPropertyValue('--sidebar-width'), 10) || 252;
      applySidebarWidth(current + (event.key === 'ArrowRight' ? 12 : -12));
    }
  });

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

startDrafts(() => main);

store.subscribe(() => {
  applyTheme(store.get('settings:main')?.theme || 'system');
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
  capture(main);
  dispose?.();
  dispose = currentRoute()[2].render(main) || null;
  enter(main, location.hash.split('#/')[1] || 'inicio');
}

function show(navigated) {
  const [id, nome] = currentRoute();
  document.title = `${nome} | Rotinas`;
  document.querySelectorAll('[data-route]').forEach((a) => (id === a.dataset.route ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
  document.querySelectorAll('.side-group').forEach((group) => {
    group.open = !!group.querySelector('[data-route="' + id + '"]');
  });
  const primary = ['inicio', 'hoje', 'estudo', 'central'];
  const moreSummary = document.querySelector('.more > summary');
  if (moreSummary) {
    if (primary.includes(id)) moreSummary.removeAttribute('aria-current');
    else moreSummary.setAttribute('aria-current', 'page');
  }
  rerender();
  if (navigated && routeId !== id) {
    routeId = id;
    main.focus({ preventScroll: true });
    main.classList.add('entering');
    setTimeout(() => main?.classList.remove('entering'), 900);
  }
}

// ---------- início ----------
async function boot() {
  await store.init();
  applyTheme(store.get('settings:main')?.theme || 'system');
  mount(app, h('p', { class: 'boot' }, 'Carregando'));
  const session = await auth.checkSession();
  if (session === 'login') return showLogin();
  if (session === 'error') {
    return showMessage(
      'Não foi possível validar o acesso',
      'O servidor respondeu com um erro de configuração ou disponibilidade. Verifique a conexão e tente novamente.',
      h('button', { class: 'btn primary', onclick: () => location.reload() }, 'Tentar novamente'),
    );
  }
  const offline = session === 'offline';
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

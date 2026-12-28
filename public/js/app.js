import * as store from './store.js';
import * as auth from './auth.js';
import { h, mount, isDragging } from './ui.js';
import { seedIfNeeded } from './seed.js';
import { capture, enter, startDrafts } from './drafts.js';
import { fmtTime, ymd } from './util.js';
import * as today from './views/today.js';
import * as dashboard from './views/dashboard.js';
import * as goals from './views/goals.js';
import * as habits from './views/habits.js';
import * as study from './views/study.js';
import * as central from './views/central.js';
import * as treino from './views/treino.js';
import * as notas from './views/notas.js';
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
  ['treino', 'Treino', treino, true],
  ['notas', 'Anotações', notas, true],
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
  if (meta) meta.setAttribute('content', dark ? '#101714' : '#f3f6f3');
}

window.matchMedia?.('(prefers-color-scheme: dark)').addEventListener?.('change', () => {
  if (document.documentElement.dataset.theme === 'system') applyTheme('system');
});

// ---------- entrada ----------
function loadingScreen() {
  return h('main', { class: 'boot-screen', role: 'status', 'aria-label': 'Carregando Rotinas' },
    h('div', { class: 'boot-content' },
      h('img', { class: 'boot-mark', src: '/icon.svg', alt: '', width: '76', height: '76' }),
      h('div', { class: 'boot-copy' },
        h('strong', {}, 'Rotinas'),
        h('span', {}, 'Um passo de cada vez.'),
      ),
      h('div', { class: 'boot-progress', 'aria-hidden': 'true' },
        h('span'),
      ),
    ),
  );
}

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
  const googleButton = h('div', { class: 'google-signin-button', 'aria-label': 'Entrar com Google' });
  const googleStatus = h('p', { class: 'muted small-text', role: 'status' });
  const googleArea = h('section', { class: 'google-signin', hidden: true },
    h('div', { class: 'google-signin-divider' }, h('span', {}, 'ou entre com Google')),
    googleButton,
    googleStatus,
  );

  const finishGoogleLogin = async (credential) => {
    if (!credential) {
      googleStatus.textContent = 'O Google não retornou uma credencial. Tente novamente.';
      return;
    }
    googleStatus.textContent = 'Verificando sua conta…';
    try {
      const result = await auth.googleLogin(credential);
      if (result.ok) {
        localStorage.setItem('hadSession', '1');
        return boot();
      }
      googleStatus.textContent = result.error || 'Não foi possível entrar com o Google.';
      err.textContent = result.error || 'Não foi possível entrar com o Google.';
    } catch {
      googleStatus.textContent = 'Não foi possível validar sua conta Google. Use a senha ou tente novamente.';
    }
  };

  const prepareGoogleLogin = async () => {
    try {
      const config = await auth.googleConfig();
      if (!config.enabled || !config.clientId || !config.nonce) return;
      googleArea.hidden = false;
      googleStatus.textContent = 'Carregando acesso do Google…';

      const renderButton = () => {
        if (!window.google?.accounts?.id) {
          googleStatus.textContent = 'O acesso do Google não carregou. Você ainda pode entrar com sua senha.';
          return;
        }
        window.google.accounts.id.initialize({
          client_id: config.clientId,
          nonce: config.nonce,
          callback: (response) => finishGoogleLogin(response?.credential),
        });
        window.google.accounts.id.renderButton(googleButton, {
          theme: document.documentElement.dataset.theme === 'dark' ? 'filled_black' : 'outline',
          size: 'large',
          shape: 'rectangular',
          text: 'continue_with',
          width: Math.min(320, Math.max(240, window.innerWidth - 48)),
          locale: 'pt-BR',
        });
        googleStatus.textContent = '';
      };

      if (window.google?.accounts?.id) {
        renderButton();
      } else {
        let script = document.getElementById('google-identity-services');
        if (!script) {
          script = document.createElement('script');
          script.id = 'google-identity-services';
          script.src = 'https://accounts.google.com/gsi/client';
          script.async = true;
          script.defer = true;
          script.addEventListener('load', renderButton, { once: true });
          script.addEventListener('error', () => {
            googleStatus.textContent = 'Não foi possível carregar o Google. Você ainda pode entrar com sua senha.';
          }, { once: true });
          document.head.append(script);
        } else {
          script.addEventListener('load', renderButton, { once: true });
        }
      }
    } catch {
      // A opção Google fica indisponível sem configuração; o login por senha continua ativo.
    }
  };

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
      googleArea,
    ),
  );
  prepareGoogleLogin();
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
  const navIcons = {
    inicio: '⌂', hoje: '◷', estudo: '▤', central: '◇',
    semana: '▦', habitos: '✓', metas: '◎', calendario: '▣', treino: '✚', notas: '✎',
    olimpiadas: '★', caderno: '▧', revisao: '↻', ajustes: '⚙', tutorial: '?',
  };
  const groupIcons = {
    Planejamento: '▦',
    'Competições e revisão': '★',
    Sistema: '⚙',
  };
  const makeLinks = (ids) => ids.map((id) => {
    const item = route(id);
    return h('a', {
      href: '#/' + id,
      'data-route': id,
      'data-icon': navIcons[id] || '•',
      'aria-label': item[1],
      title: item[1],
    }, item[1]);
  });
  const status = () => h('div', { class: 'nav-status' }, statusEl);
  const group = (label, ids, open = false, className = 'side-group') =>
    h('details', { class: className, open },
      h('summary', {
        title: label,
        'aria-label': label,
        'data-icon': groupIcons[label] || '•',
      }, label),
      h('nav', { 'aria-label': label }, makeLinks(ids)),
    );

  statusEl = h('p', { class: 'sync' });
  paintStatus();
  main = h('main', { id: 'main', tabindex: '-1' });

  const primaryIds = ['inicio', 'hoje', 'estudo', 'central'];
  const secondaryGroups = [
    { label: 'Planejamento', ids: ['notas', 'treino', 'semana', 'habitos', 'metas', 'calendario'] },
    { label: 'Competições e revisão', ids: ['olimpiadas', 'caderno', 'revisao'] },
    { label: 'Sistema', ids: ['ajustes', 'tutorial'] },
  ];
  const primaryLinks = makeLinks(primaryIds);
  const sideGroups = secondaryGroups.map((g) => group(g.label, g.ids));
  const sideBrand = h('div', {
    class: 'side-brand',
    title: 'Arraste para a esquerda para ocultar o menu',
  },
    h('img', { class: 'brand-logo', src: '/icon.svg', alt: 'Rotinas', width: '36', height: '36' }),
    h('div', { class: 'side-brand-copy' }, h('strong', {}, 'Rotinas'), h('span', {}, 'Seu espaço de organização')),
  );
  const sideResize = h('div', {
    class: 'side-resize',
    role: 'separator',
    'aria-orientation': 'vertical',
    'aria-label': 'Redimensionar menu lateral',
    'aria-valuemin': '76',
    'aria-valuemax': '340',
    tabindex: '0',
    title: 'Arraste para compactar ou ampliar. Duplo clique para restaurar.',
  });
  const skipLink = h('a', { class: 'skip-link', href: '#main' }, 'Pular para o conteúdo');
  const side = h('nav', { class: 'side', 'aria-label': 'Navegação principal' },
    sideBrand,
    h('p', { class: 'side-section-label' }, 'PRINCIPAL'),
    h('div', { class: 'side-primary' }, primaryLinks),
    h('p', { class: 'side-section-label side-section-label-secondary' }, 'MAIS'),
    ...sideGroups,
    status(),
    sideResize,
  );
  const sideReveal = h('div', {
    class: 'side-reveal',
    'aria-hidden': 'true',
    title: 'Arraste da borda esquerda para mostrar o menu',
  });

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
    skipLink,
    side,
    main,
    quick,
    h('nav', { class: 'bottom', 'aria-label': 'Navegação principal' }, bottomLinks, more),
    sideReveal,
  );
  mount(app, shell);

  const storedWidth = Number(localStorage.getItem('rotinas:sidebar-width'));
  sideResize.setAttribute('aria-valuenow', '252');
  const applySidebarWidth = (width) => {
    const next = Math.max(76, Math.min(340, Math.round(width)));
    shell.style.setProperty('--sidebar-width', next + 'px');
    shell.classList.toggle('sidebar-compact', next <= 124);
    sideResize.setAttribute('aria-valuenow', String(next));
    try { localStorage.setItem('rotinas:sidebar-width', String(next)); } catch { /* preferência opcional */ }
  };
  if (Number.isFinite(storedWidth) && storedWidth >= 76 && storedWidth <= 340) applySidebarWidth(storedWidth);

  const setSidebarHidden = (hidden) => {
    shell.classList.toggle('sidebar-hidden', hidden);
    sideReveal.setAttribute('aria-hidden', String(!hidden));
    if (hidden && side.contains(document.activeElement)) main.focus({ preventScroll: true });
    try { localStorage.setItem('rotinas:sidebar-hidden', String(hidden)); } catch { /* preferência opcional */ }
  };
  setSidebarHidden(localStorage.getItem('rotinas:sidebar-hidden') === 'true');

  // Para abrir: comece na borda esquerda da janela e arraste para a direita.
  let openingPointer = null;
  const stopOpening = (event) => {
    if (!openingPointer || (event && event.pointerId !== openingPointer.id)) return;
    try {
      if (sideReveal.hasPointerCapture(openingPointer.id)) sideReveal.releasePointerCapture(openingPointer.id);
    } catch { /* captura já liberada */ }
    openingPointer = null;
  };
  sideReveal.addEventListener('pointerdown', (event) => {
    if (!shell.classList.contains('sidebar-hidden') || event.button > 0) return;
    event.preventDefault();
    openingPointer = { id: event.pointerId, x: event.clientX };
    try { sideReveal.setPointerCapture(event.pointerId); } catch { /* fallback */ }
  });
  sideReveal.addEventListener('pointermove', (event) => {
    if (!openingPointer || event.pointerId !== openingPointer.id) return;
    if (event.clientX - openingPointer.x >= 52) {
      setSidebarHidden(false);
      stopOpening(event);
    }
  });
  sideReveal.addEventListener('pointerup', stopOpening);
  sideReveal.addEventListener('pointercancel', stopOpening);
  sideReveal.addEventListener('lostpointercapture', stopOpening);

  // Para fechar: arraste o cabeçalho do menu para a esquerda.
  let closingPointer = null;
  const stopClosing = (event) => {
    if (!closingPointer || (event && event.pointerId !== closingPointer.id)) return;
    try {
      if (sideBrand.hasPointerCapture(closingPointer.id)) sideBrand.releasePointerCapture(closingPointer.id);
    } catch { /* captura já liberada */ }
    closingPointer = null;
    sideBrand.classList.remove('is-dragging');
  };
  sideBrand.addEventListener('pointerdown', (event) => {
    if (shell.classList.contains('sidebar-hidden') || event.button > 0) return;
    closingPointer = { id: event.pointerId, x: event.clientX, y: event.clientY };
    sideBrand.classList.add('is-dragging');
    try { sideBrand.setPointerCapture(event.pointerId); } catch { /* fallback */ }
  });
  sideBrand.addEventListener('pointermove', (event) => {
    if (!closingPointer || event.pointerId !== closingPointer.id) return;
    const dx = event.clientX - closingPointer.x;
    const dy = event.clientY - closingPointer.y;
    if (dx <= -52 && Math.abs(dx) > Math.abs(dy) * 1.25) {
      event.preventDefault();
      setSidebarHidden(true);
      stopClosing(event);
    }
  });
  sideBrand.addEventListener('pointerup', stopClosing);
  sideBrand.addEventListener('pointercancel', stopClosing);
  sideBrand.addEventListener('lostpointercapture', stopClosing);

  let resizingPointer = null;
  const stopResize = (event) => {
    if (resizingPointer == null || (event && event.pointerId !== resizingPointer)) return;
    try { if (sideResize.hasPointerCapture(resizingPointer)) sideResize.releasePointerCapture(resizingPointer); } catch { /* captura já liberada */ }
    resizingPointer = null;
    sideResize.classList.remove('is-resizing');
  };
  sideResize.addEventListener('pointerdown', (event) => {
    if (shell.classList.contains('sidebar-hidden') || event.button > 0) return;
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
  if (editing() || isDragging()) pending = true;
  else rerender();
});
// Depois de soltar o item, aplica a atualização que ficou esperando.
window.addEventListener('sortable-end', () => {
  setTimeout(() => {
    if (pending && !editing() && !isDragging()) {
      pending = false;
      rerender();
    }
  }, 0);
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
  mount(app, loadingScreen());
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


// Instalação PWA: oferece o fluxo nativo do navegador quando disponível.
const INSTALL_DISMISSED_KEY = 'rotinas-install-dismissed';
let deferredInstallPrompt = null;

function installPromptWasDismissed() {
  try {
    return localStorage.getItem(INSTALL_DISMISSED_KEY) === '1';
  } catch {
    return false;
  }
}

function removeInstallPrompt({ dismissed = false } = {}) {
  if (dismissed) {
    try { localStorage.setItem(INSTALL_DISMISSED_KEY, '1'); } catch { /* armazenamento pode estar bloqueado */ }
  }
  document.getElementById('install-app-prompt')?.remove();
  deferredInstallPrompt = null;
}

window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  deferredInstallPrompt = event;

  const alreadyInstalled = window.matchMedia?.('(display-mode: standalone)').matches
    || navigator.standalone === true;
  if (alreadyInstalled || installPromptWasDismissed()) return;

  if (document.getElementById('install-app-prompt')) return;
  const prompt = document.createElement('div');
  prompt.id = 'install-app-prompt';
  prompt.className = 'install-app-prompt';
  prompt.setAttribute('role', 'group');
  prompt.setAttribute('aria-label', 'Instalar o aplicativo Rotinas');

  const installButton = document.createElement('button');
  installButton.id = 'install-app-button';
  installButton.className = 'install-app-button';
  installButton.type = 'button';
  installButton.textContent = 'Instalar aplicativo';

  const dismissButton = document.createElement('button');
  dismissButton.className = 'install-app-dismiss';
  dismissButton.type = 'button';
  dismissButton.textContent = '×';
  dismissButton.setAttribute('aria-label', 'Dispensar aviso de instalação');
  dismissButton.title = 'Agora não';

  dismissButton.addEventListener('click', () => removeInstallPrompt({ dismissed: true }));
  installButton.addEventListener('click', async () => {
    if (!deferredInstallPrompt) return;
    installButton.disabled = true;
    try {
      const currentPrompt = deferredInstallPrompt;
      currentPrompt.prompt();
      const choice = await currentPrompt.userChoice;
      removeInstallPrompt({ dismissed: choice?.outcome === 'dismissed' });
    } catch {
      installButton.disabled = false;
    }
  });

  prompt.append(installButton, dismissButton);
  document.body.append(prompt);
});

window.addEventListener('appinstalled', () => {
  removeInstallPrompt({ dismissed: true });
});

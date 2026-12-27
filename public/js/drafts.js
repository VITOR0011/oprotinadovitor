// Mantém, por tela, o que você digitou (mesmo sem salvar) e a posição da rolagem.
// Vale ao trocar de tela, ao atualizar/sincronizar e ao sair do site e voltar.
const KEY = 'rotinas:ui-state';
const SKIP = 'input[type=password],input[type=checkbox],input[type=radio],input[type=file],input[type=hidden],input[type=button],input[type=submit],input[type=range],[data-nodraft]';
const initial = new WeakMap();
let state = {};
let current = null;
let restoring = false;
let rafScroll = 0;

try { state = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch { state = {}; }

const persist = () => {
  try {
    const keys = Object.keys(state);
    if (keys.length > 30) keys.slice(0, keys.length - 30).forEach((k) => delete state[k]);
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch { /* sem espaço ou bloqueado: segue sem persistir */ }
};

export function clearDrafts() {
  state = {};
  try { localStorage.removeItem(KEY); } catch { /* ignora */ }
}

const fieldsOf = (main) => {
  const seen = new Map();
  return [...main.querySelectorAll('input,textarea,select')]
    .filter((e) => !e.matches(SKIP) && !e.closest('dialog') && !e.closest('[hidden]'))
    .map((e) => {
      const base = [e.tagName, e.type || '', e.getAttribute('aria-label') || e.name || e.placeholder || ''].join('|');
      const n = (seen.get(base) || 0) + 1;
      seen.set(base, n);
      return [`${base}#${n}`, e];
    });
};

// Guarda o que está na tela agora (campos diferentes do valor inicial + rolagem).
export function capture(main) {
  if (!main || !current || restoring) return;
  const fields = {};
  for (const [k, e] of fieldsOf(main)) {
    if (!initial.has(e)) initial.set(e, '');
    if (e.value !== initial.get(e) && e.value.length < 20000) fields[k] = e.value;
  }
  const entry = { fields, scroll: Math.round(window.scrollY), box: Math.round(main.scrollTop || 0) };
  delete state[current];
  state[current] = entry;
  persist();
}

// Chamado depois de desenhar a tela: devolve os campos e a rolagem.
export function enter(main, key) {
  current = key;
  const saved = state[key] || {};
  restoring = true;
  const changed = [];
  for (const [k, e] of fieldsOf(main)) {
    initial.set(e, e.value);
    const v = saved.fields?.[k];
    if (v === undefined || v === e.value) continue;
    e.value = v;
    if (e.tagName === 'SELECT' && e.value !== v) { e.value = initial.get(e); continue; }
    changed.push(e);
  }
  changed.forEach((e) => {
    e.dispatchEvent(new Event(e.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
  });
  const apply = () => {
    window.scrollTo(0, saved.scroll || 0);
    main.scrollTo?.(0, saved.box || 0);
  };
  apply();
  requestAnimationFrame(() => { apply(); restoring = false; });
}

export function startDrafts(getMain) {
  const snap = () => capture(getMain());
  ['input', 'change'].forEach((t) => document.addEventListener(t, snap, true));
  ['click', 'keyup', 'submit'].forEach((t) => document.addEventListener(t, () => setTimeout(snap, 60), true));
  const onScroll = () => {
    if (rafScroll || restoring) return;
    rafScroll = requestAnimationFrame(() => { rafScroll = 0; snap(); });
  };
  window.addEventListener('scroll', onScroll, { passive: true });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') snap(); });
  window.addEventListener('pagehide', snap);
}

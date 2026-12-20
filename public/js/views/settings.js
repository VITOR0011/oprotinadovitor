import { h, mount, toast } from '../ui.js';
import * as store from '../store.js';
import * as auth from '../auth.js';
import { settings } from '../stats.js';
import { ymd, fmtTime } from '../util.js';

const API_HEADERS = { 'content-type': 'application/json', 'x-requested-with': 'painel' };
const apiPost = (path, body = {}) => fetch(path, { method: 'POST', credentials: 'same-origin', headers: API_HEADERS, body: JSON.stringify(body) });
const decodeKey = (key) => {
  const padded = key + '='.repeat((4 - key.length % 4) % 4);
  return Uint8Array.from(atob(padded.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
};

export function render(root) {
  const S = settings();
  const msg = toast;
  const num = (name, label, hint) => h('label', { class: 'field' },
    h('span', { class: 'field-label' }, label),
    h('input', { type: 'number', name, min: 0.5, max: 24, step: 0.5, value: S[name] }),
    hint ? h('span', { class: 'hint' }, hint) : null,
  );

  const targets = h('form', { class: 'block settings-card',
    onsubmit: (e) => {
      e.preventDefault();
      const f = new FormData(e.target);
      const meta = Number(f.get('meta'));
      const teto = Number(f.get('teto'));
      if (!meta || teto < meta) return msg('O teto precisa ser maior ou igual à meta.');
      store.save('settings', { ...S, meta, teto }, 'settings:main');
      msg('Metas de estudo salvas.');
    },
  },
    h('h2', {}, 'Metas de estudo'),
    h('p', { class: 'muted' }, 'Esses valores orientam o cronômetro e as estatísticas. Só o tempo cronometrado em OBMEP e OBM entra nas horas efetivas.'),
    h('div', { class: 'inline-fields' }, num('meta', 'Meta diária (horas)'), num('teto', 'Limite recomendado (horas)')),
    h('button', { class: 'btn primary', type: 'submit' }, 'Salvar metas'),
  );

  const rules = h('form', { class: 'block settings-card',
    onsubmit: (e) => {
      e.preventDefault();
      const list = new FormData(e.target).get('regras').split('\n').map((x) => x.trim()).filter(Boolean);
      store.save('settings', { ...S, regras: list }, 'settings:main');
      msg('Regras salvas.');
    },
  },
    h('h2', {}, 'Princípios pessoais'),
    h('p', { class: 'muted' }, 'Uma regra por linha. Elas ficam disponíveis no fim da Folha do Dia.'),
    h('label', { class: 'field' }, h('textarea', { name: 'regras', rows: 6 }, (S.regras || []).join('\n'))),
    h('button', { class: 'btn', type: 'submit' }, 'Salvar princípios'),
  );

  const pushStatus = h('p', { class: 'muted', role: 'status' }, 'Verificando suporte neste aparelho…');
  const activate = h('button', { class: 'btn primary', onclick: async () => {
    try {
      if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
        return msg('Este navegador não oferece notificações push.');
      }
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') { pushStatus.textContent = 'Permissão não concedida. Ative as notificações nas configurações do navegador ou do aparelho.'; return; }
      const registration = await navigator.serviceWorker.ready;
      const keyResponse = await fetch('/api/push/public-key', { credentials: 'same-origin' });
      if (!keyResponse.ok) throw new Error('Não foi possível obter a chave de notificações.');
      const { publicKey } = await keyResponse.json();
      let subscription = await registration.pushManager.getSubscription();
      if (!subscription) subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: decodeKey(publicKey) });
      const result = await apiPost('/api/push/subscribe', { subscription: subscription.toJSON(), timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/Bahia' });
      if (!result.ok) throw new Error('O servidor não conseguiu registrar este aparelho.');
      pushStatus.textContent = 'Notificações ativadas neste aparelho.';
      msg('Notificações ativadas.');
    } catch (error) {
      pushStatus.textContent = error.message || 'Não foi possível ativar as notificações.';
      msg(pushStatus.textContent);
    }
  } }, 'Ativar neste aparelho');
  const test = h('button', { class: 'btn', disabled: true, onclick: async () => {
    const registration = await navigator.serviceWorker.ready;
    const subscription = await registration.pushManager.getSubscription();
    if (!subscription) return msg('Ative as notificações primeiro.');
    const response = await apiPost('/api/push/test', { endpoint: subscription.endpoint });
    if (response.ok) msg('Notificação de teste enviada.');
    else msg('Não foi possível enviar o teste. Verifique se as notificações estão ativadas.');
  } }, 'Enviar teste');
  const disable = h('button', { class: 'btn danger', disabled: true, onclick: async () => {
    const registration = await navigator.serviceWorker.ready;
    const subscription = await registration.pushManager.getSubscription();
    if (subscription) {
      const endpoint = subscription.endpoint;
      await subscription.unsubscribe();
      await apiPost('/api/push/unsubscribe', { endpoint });
    }
    pushStatus.textContent = 'Notificações desativadas neste aparelho.';
    test.disabled = true;
    disable.disabled = true;
    msg('Notificações desativadas.');
  } }, 'Desativar neste aparelho');
  if ('serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window) {
    navigator.serviceWorker.ready.then(async (registration) => {
      const sub = await registration.pushManager.getSubscription();
      if (sub) {
        pushStatus.textContent = 'Notificações já estão ativadas neste aparelho.';
        test.disabled = false; disable.disabled = false;
      } else if (Notification.permission === 'denied') {
        pushStatus.textContent = 'As notificações estão bloqueadas nas configurações do navegador/aparelho.';
      } else {
        pushStatus.textContent = 'Ainda não ativadas neste aparelho. A ativação é feita separadamente em cada dispositivo.';
      }
    }).catch(() => { pushStatus.textContent = 'Não foi possível verificar o serviço de notificações.'; });
  } else {
    pushStatus.textContent = 'Este navegador não oferece Web Push. Use um navegador compatível e permita notificações.';
    activate.disabled = true;
  }
  const notifications = h('section', { class: 'block settings-card' },
    h('h2', {}, 'Lembretes e notificações'),
    h('p', { class: 'muted' }, 'Ative em cada aparelho. Os lembretes de tarefas, compromissos, hábitos e blocos serão enviados pelo servidor, mesmo com o site fechado, desde que o aparelho tenha internet e permita notificações.'),
    pushStatus,
    h('div', { class: 'head-actions' }, activate, test, disable),
    h('p', { class: 'hint' }, 'Não é um despertador nativo: o sistema operacional controla som e apresentação, e a entrega pode atrasar. No iPhone/iPad, instale Rotinas na Tela de Início antes de ativar o Push (iOS 16.4 ou posterior).'),
  );

  const statusText = { ok: 'Tudo sincronizado', syncing: 'Sincronizando', offline: 'Sem internet. Os dados estão salvos neste aparelho.', error: 'Falha ao sincronizar. O Rotinas tentará novamente.', idle: '' }[store.sync.status] ?? '';
  const sync = h('section', { class: 'block settings-card' },
    h('h2', {}, 'Dados e sincronização'),
    h('p', {}, statusText, store.sync.syncedAt ? ` Última vez às ${fmtTime(store.sync.syncedAt)}.` : ''),
    h('p', { class: 'muted' }, 'Seus dados ficam no servidor e em uma cópia neste aparelho. Assim, Rotinas abre offline e sincroniza quando a internet volta.'),
    h('button', { class: 'btn', onclick: async () => msg((await store.syncNow()) === 'ok' ? 'Sincronizado.' : 'Não foi possível sincronizar agora.') }, 'Sincronizar agora'),
  );

  const feed = h('input', { type: 'text', readonly: true, 'aria-label': 'Link do calendário', placeholder: 'Carregando…' });
  fetch('/api/ics-link', { credentials: 'same-origin' }).then((r) => r.json()).then((j) => (feed.value = j.url || '')).catch(() => (feed.placeholder = 'Disponível quando estiver conectado'));
  const calendar = h('section', { class: 'block settings-card' },
    h('h2', {}, 'Exportar calendário'),
    h('p', { class: 'muted' }, 'Use este endereço para assinar suas tarefas, hábitos com horário e compromissos em um aplicativo de calendário. O link é privado: não o compartilhe. Alguns calendários atualizam com atraso.'),
    feed,
    h('button', { class: 'btn', onclick: async () => { if (!feed.value) return; try { await navigator.clipboard.writeText(feed.value); msg('Link copiado.'); } catch { feed.select(); } } }, 'Copiar endereço'),
  );

  const backup = h('section', { class: 'block settings-card' },
    h('h2', {}, 'Backup'),
    h('p', { class: 'muted' }, 'Baixe uma cópia de segurança em JSON. Guarde-a em um local privado.'),
    h('div', { class: 'head-actions' },
      h('button', { class: 'btn', onclick: () => {
        const blob = new Blob([JSON.stringify(store.exportAll(), null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = h('a', { href: url, download: `rotinas-backup-${ymd()}.json` });
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      } }, 'Baixar backup'),
      h('label', { class: 'btn' }, 'Restaurar backup', h('input', { type: 'file', accept: 'application/json', hidden: true, onchange: async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        try { msg(`${store.importAll(JSON.parse(await file.text()))} itens restaurados.`); }
        catch (error) { msg(error.message || 'Arquivo inválido.'); }
        e.target.value = '';
      } })),
    ),
  );

  const account = h('section', { class: 'block settings-card' },
    h('h2', {}, 'Conta e privacidade'),
    h('p', { class: 'muted' }, 'Sua senha é verificada no servidor. O backup contém seus registros pessoais: mantenha-o protegido.'),
    h('div', { class: 'head-actions' },
      h('button', { class: 'btn', onclick: async () => { await auth.logout(); location.reload(); } }, 'Sair'),
      h('button', { class: 'btn danger', onclick: async () => {
        if (!confirm('Apagar a cópia deste aparelho e sair? Os dados no servidor continuarão guardados.')) return;
        await auth.logout(); await store.wipeLocal(); location.reload();
      } }, 'Sair e limpar este aparelho'),
    ),
  );

  mount(root,
    h('header', { class: 'page-head' }, h('h1', {}, 'Configurações'), h('p', { class: 'muted' }, 'Preferências, notificações, dados e privacidade.')),
    h('a', { class: 'btn ghost', href: '#/tutorial' }, 'Como usar Rotinas'),
    targets, notifications, rules, calendar, sync, backup, account,
  );
}

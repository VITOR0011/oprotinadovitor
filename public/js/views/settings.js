import { h, mount, toast } from '../ui.js';
import * as store from '../store.js';
import * as auth from '../auth.js';
import * as notifications from '../notifications.js';
import { settings as readSettings } from '../stats.js';
import { ymd, fmtTime } from '../util.js';

export function render(root) {
  const S = readSettings(), msg = (text) => toast(text);
  const num = (name, label, hint) => h('label', { class: 'field' }, h('span', { class: 'field-label' }, label), h('input', { type: 'number', name, min: 0, max: 24, step: 0.5, value: S[name] }), hint ? h('span', { class: 'hint' }, hint) : null);
  const preferences = h('form', { class: 'settings-panel', onsubmit: (e) => {
    e.preventDefault(); const data = new FormData(e.target), meta = Number(data.get('meta')), teto = Number(data.get('teto'));
    if (teto < meta) return msg('O teto precisa ser maior ou igual à meta.');
    store.save('settings', { ...readSettings(), meta, teto }, 'settings:main'); msg('Preferências salvas.');
  } },
    h('h2', {}, 'Metas de estudo'), h('p', { class: 'muted' }, 'Esses limites controlam a régua de horas efetivas na Folha do dia.'),
    h('div', { class: 'inline-fields' }, num('meta', 'Meta diária (horas)', 'Tempo cronometrado em OBMEP e OBM.'), num('teto', 'Limite máximo (horas)')),
    h('button', { class: 'btn primary', type: 'submit' }, 'Salvar'),
  );
  const rules = h('form', { class: 'settings-panel', onsubmit: (e) => {
    e.preventDefault(); const list = new FormData(e.target).get('regras').split('\n').map((x) => x.trim()).filter(Boolean);
    store.save('settings', { ...readSettings(), regras: list }, 'settings:main'); msg('Regras salvas.');
  } }, h('h2', {}, 'Princípios pessoais'), h('p', { class: 'muted' }, 'Uma regra por linha. Elas aparecem na Folha do dia.'),
    h('label', { class: 'field' }, h('textarea', { name: 'regras', rows: 6 }, (S.regras || []).join('\n'))), h('button', { class: 'btn', type: 'submit' }, 'Salvar princípios')),
  const permission = notifications.status();
  const permissionLabel = permission === 'granted' ? 'Notificações permitidas neste aparelho.' : permission === 'denied' ? 'Permissão bloqueada. Altere nas configurações do navegador.' : permission === 'unsupported' ? 'Este navegador não oferece notificações.' : 'Ainda não foi solicitada permissão neste aparelho.';
  const reminder = h('section', { class: 'settings-panel' }, h('h2', {}, 'Notificações e lembretes'), h('p', {}, permissionLabel),
    h('p', { class: 'muted' }, 'Com o Rotinas aberto, você pode receber avisos no horário de hábitos, tarefas, compromissos e blocos da semana. O navegador precisa permitir notificações.'),
    h('p', { class: 'hint' }, 'Lembretes com o site totalmente fechado ainda dependem do calendário do aparelho. O feed abaixo pode ser assinado em um aplicativo de calendário; notificações push próprias serão uma etapa posterior.'),
    h('button', { class: 'btn primary', onclick: async () => { try { await notifications.enable(); msg('Notificações ativadas neste aparelho.'); render(root); } catch (error) { msg(error.message || 'Não foi possível ativar notificações.'); } } }, permission === 'granted' ? 'Verificar notificações' : 'Ativar notificações neste aparelho')),
  const syncStatus = { ok: 'Tudo sincronizado', syncing: 'Sincronizando', offline: 'Sem internet. Os dados continuam salvos neste aparelho.', error: 'Falha ao sincronizar. O Rotinas tentará novamente.', idle: 'Aguardando sincronização' }[store.sync.status] || '';
  const sync = h('section', { class: 'settings-panel' }, h('h2', {}, 'Sincronização'), h('p', {}, syncStatus, store.sync.syncedAt ? ' · Última sincronização às ' + fmtTime(store.sync.syncedAt) + '.' : ''),
    h('p', { class: 'muted' }, 'O Rotinas mantém uma cópia local para uso offline e sincroniza os registros com a nuvem quando há conexão.'),
    h('button', { class: 'btn', onclick: async () => msg((await store.syncNow()) === 'ok' ? 'Sincronizado.' : 'Não foi possível sincronizar agora.') }, 'Sincronizar agora')),
  const feed = h('input', { type: 'text', readonly: true, 'aria-label': 'Link secreto do calendário', placeholder: 'Carregando link…' });
  fetch('/api/ics-link', { credentials: 'same-origin' }).then((r) => r.json()).then((j) => { feed.value = j.url || ''; }).catch(() => { feed.placeholder = 'Disponível quando estiver online'; });
  const calendar = h('section', { class: 'settings-panel' }, h('h2', {}, 'Calendário externo'),
    h('p', { class: 'muted' }, 'Assine este endereço em um aplicativo de calendário para consultar tarefas, compromissos, blocos e hábitos com horário. O endereço é privado: não o compartilhe. A atualização depende do aplicativo de calendário.'),
    feed, h('div', { class: 'head-actions' }, h('button', { class: 'btn', onclick: async () => { if (!feed.value) return msg('O link ainda não está disponível.'); try { await navigator.clipboard.writeText(feed.value); msg('Link copiado.'); } catch { feed.select(); msg('Selecione e copie o link.'); } } }, 'Copiar endereço')),
    h('p', { class: 'hint' }, 'O HabitNow não tem uma conexão direta confirmada com este painel. Se o seu aplicativo de calendário aceitar assinaturas .ics, ele é a alternativa mais próxima sem integração própria.')),
  const backup = h('section', { class: 'settings-panel' }, h('h2', {}, 'Backup e restauração'), h('p', { class: 'muted' }, 'Baixe uma cópia independente dos seus dados. Guarde o arquivo em local seguro.'),
    h('div', { class: 'head-actions' }, h('button', { class: 'btn', onclick: () => { const blob = new Blob([JSON.stringify(store.exportAll(), null, 2)], { type: 'application/json' }); const url = URL.createObjectURL(blob); const a = h('a', { href: url, download: 'rotinas-backup-' + ymd() + '.json' }); a.click(); URL.revokeObjectURL(url); } }, 'Baixar backup'),
      h('label', { class: 'btn' }, 'Restaurar backup', h('input', { type: 'file', accept: 'application/json', hidden: true, onchange: async (e) => { try { const file = e.target.files?.[0]; if (!file) return; const count = store.importAll(JSON.parse(await file.text())); msg(count + ' registros restaurados.'); } catch (error) { msg(error.message || 'Arquivo inválido.'); } } })))),
  const account = h('section', { class: 'settings-panel' }, h('h2', {}, 'Conta e privacidade'), h('p', { class: 'muted' }, 'O acesso ao painel é protegido por senha. Evite compartilhar links privados de calendário ou arquivos de backup.'),
    h('div', { class: 'head-actions' }, h('button', { class: 'btn', onclick: async () => { await auth.logout(); location.reload(); } }, 'Sair'),
      h('button', { class: 'btn danger', onclick: async () => { if (!confirm('Apagar apenas a cópia deste aparelho e sair? Os dados da nuvem continuarão guardados.')) return; await auth.logout(); await store.wipeLocal(); location.reload(); } }, 'Apagar cópia local e sair'))),
  mount(root, h('header', { class: 'page-head' }, h('h1', {}, 'Ajustes'), h('p', { class: 'muted' }, 'Configure o funcionamento do Rotinas, sem opções que não estão em uso.')),
    h('div', { class: 'settings-layout' }, preferences, reminder, rules, calendar, sync, backup, account),
    h('p', { class: 'muted small-text' }, 'Precisa de ajuda? ', h('a', { href: '#/tutorial' }, 'Abra o tutorial do Rotinas.')));
}
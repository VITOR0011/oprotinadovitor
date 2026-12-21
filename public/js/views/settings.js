import { h, mount, toast } from '../ui.js';
import * as store from '../store.js';
import * as auth from '../auth.js';
import * as notifications from '../notifications.js';
import { settings as readSettings } from '../stats.js';
import { ymd, fmtTime } from '../util.js';

export function render(root) {
  const S = readSettings(), msg = (text) => toast(text);
  const num = (name, label, hint) => h('label', { class: 'field' },
    h('span', { class: 'field-label' }, label),
    h('input', { type: 'number', name, min: 0, max: 24, step: 0.5, value: S[name] }),
    hint ? h('span', { class: 'hint' }, hint) : null,
  );

  const preferences = h('form', { class: 'settings-panel', onsubmit: (e) => {
    e.preventDefault();
    const data = new FormData(e.target), meta = Number(data.get('meta')), teto = Number(data.get('teto'));
    if (!Number.isFinite(meta) || !Number.isFinite(teto) || meta < 0 || teto < meta || teto > 24) return msg('Confira a meta e o limite de horas.');
    const clean = { ...readSettings(), meta, teto };
    delete clean.tela;
    store.save('settings', clean, 'settings:main');
    msg('Metas de estudo salvas.');
  } },
    h('h2', {}, 'Metas de estudo'),
    h('p', { class: 'muted' }, 'Esses valores controlam a régua de horas efetivas na Folha do dia.'),
    h('div', { class: 'inline-fields' },
      num('meta', 'Meta diária (horas)', 'Tempo cronometrado em OBMEP e OBM.'),
      num('teto', 'Limite máximo (horas)', 'Um limite para evitar exageros.'),
    ),
    h('button', { class: 'btn primary', type: 'submit' }, 'Salvar metas'),
  );

  const rules = h('form', { class: 'settings-panel', onsubmit: (e) => {
    e.preventDefault();
    const list = new FormData(e.target).get('regras').split('\n').map((x) => x.trim()).filter(Boolean);
    const clean = { ...readSettings(), regras: list };
    delete clean.tela;
    store.save('settings', clean, 'settings:main');
    msg('Princípios salvos.');
  } },
    h('h2', {}, 'Princípios pessoais'),
    h('p', { class: 'muted' }, 'Escreva apenas princípios que realmente orientam suas decisões. Um por linha. Eles aparecem na Folha do dia.'),
    h('label', { class: 'field' },
      h('span', { class: 'field-label' }, 'Meus princípios'),
      h('textarea', { name: 'regras', rows: 5 }, (S.regras || []).filter((x) => !/sem telas|tempo de tela|celular fora/i.test(x)).join('\n')),
    ),
    h('button', { class: 'btn', type: 'submit' }, 'Salvar princípios'),
  );

  const pushState = h('p', { class: 'hint', role: 'status' }, 'Verificando este aparelho…');
  const enablePush = h('button', { class: 'btn primary', onclick: async () => {
    enablePush.disabled = true;
    try {
      const mode = await notifications.enable();
      msg(mode === 'push'
        ? 'Notificações em segundo plano ativadas neste aparelho.'
        : 'Notificações locais ativadas. Mantenha o Rotinas aberto para receber os avisos.');
      await updatePushState();
    } catch (error) {
      msg(error.message || 'Não foi possível ativar as notificações.');
      await updatePushState();
    } finally { enablePush.disabled = false; }
  } }, 'Ativar neste aparelho');

  const testPush = h('button', { class: 'btn', hidden: true, onclick: async () => {
    testPush.disabled = true;
    try { await notifications.test(); msg('Notificação de teste enviada. Confira o aparelho.'); }
    catch (error) { msg(error.message || 'Falha no teste de notificação.'); }
    finally { testPush.disabled = false; }
  } }, 'Enviar teste');
  const disablePush = h('button', { class: 'btn ghost danger-text', hidden: true, onclick: async () => {
    disablePush.disabled = true;
    try {
      const removed = await notifications.disable();
      msg(removed ? 'Notificações em segundo plano desativadas neste aparelho.' : 'Nenhuma inscrição ativa encontrada.');
      await updatePushState();
    } catch { msg('Não foi possível desativar agora.'); }
    finally { disablePush.disabled = false; }
  } }, 'Desativar neste aparelho');

  async function updatePushState() {
    const subscribed = await notifications.isSubscribed();
    const currentPermission = notifications.status();
    const currentLabel = currentPermission === 'granted' ? 'Permissão de notificações concedida neste aparelho.' : currentPermission === 'denied' ? 'Permissão bloqueada nas configurações do aparelho.' : currentPermission === 'unsupported' ? 'Este navegador não oferece notificações.' : 'Ainda não foi solicitada permissão neste aparelho.';
    pushState.textContent = subscribed
      ? 'Este aparelho está inscrito. O servidor pode enviar lembretes mesmo quando o Rotinas estiver fechado.'
      : currentLabel + ' Para receber avisos com o Rotinas fechado, ative as notificações em segundo plano.';
    disablePush.hidden = !subscribed;
    testPush.hidden = !subscribed;
  }
  updatePushState();

  const reminder = h('section', { class: 'settings-panel' },
    h('h2', {}, 'Notificações e lembretes'),
    h('p', { class: 'muted' }, 'O Rotinas pode lembrar você sobre hábitos, tarefas, compromissos e blocos semanais que tenham horário definido. Nos formulários de hábitos e tarefas, configure o aviso no horário ou com 5, 10, 15 ou 30 minutos de antecedência. O modo alarme mantém o aviso destacado e solicita vibração mais longa, conforme o suporte do aparelho.'),
    pushState,
    h('p', { class: 'hint' }, 'No Android e no computador, permita as notificações no navegador. No iPhone/iPad, o Rotinas precisa estar instalado na Tela de Início (iOS/iPadOS 16.4 ou superior) e a permissão deve ser concedida dentro do aplicativo instalado. Se o navegador não oferecer push, os avisos locais só funcionam enquanto o Rotinas estiver aberto.'),
    h('div', { class: 'head-actions' }, enablePush, testPush, disablePush),
  );

  const syncStatus = {
    ok: 'Tudo sincronizado.',
    syncing: 'Sincronizando…',
    offline: 'Sem internet. Os dados continuam salvos neste aparelho.',
    error: 'Falha ao sincronizar. O Rotinas tentará novamente.',
    idle: 'Aguardando sincronização.',
  }[store.sync.status] || 'Estado de sincronização indisponível.';

  const sync = h('section', { class: 'settings-panel' },
    h('h2', {}, 'Sincronização'),
    h('p', {}, syncStatus, store.sync.syncedAt ? ' Última sincronização às ' + fmtTime(store.sync.syncedAt) + '.' : ''),
    h('p', { class: 'muted' }, 'Os dados ficam guardados neste aparelho e são sincronizados com a nuvem quando há internet.'),
    h('button', { class: 'btn', onclick: async () => msg((await store.syncNow()) === 'ok' ? 'Sincronização concluída.' : 'Não foi possível sincronizar agora.') }, 'Sincronizar agora'),
  );

  const feed = h('input', { type: 'text', readonly: true, 'aria-label': 'Endereço privado do calendário', placeholder: 'Carregando endereço…' });
  fetch('/api/ics-link', { credentials: 'same-origin' })
    .then((r) => r.ok ? r.json() : Promise.reject())
    .then((j) => { feed.value = j.url || ''; })
    .catch(() => { feed.placeholder = 'Disponível quando estiver online'; });

  const calendar = h('section', { class: 'settings-panel' },
    h('h2', {}, 'Calendário externo'),
    h('p', { class: 'muted' }, 'Use este endereço privado para assinar tarefas, compromissos, blocos e hábitos com horário em um aplicativo de calendário. Não compartilhe o link. A atualização depende da frequência com que o aplicativo consulta o calendário.'),
    feed,
    h('div', { class: 'head-actions' },
      h('button', { class: 'btn', onclick: async () => {
        if (!feed.value) return msg('O endereço ainda não está disponível.');
        try { await navigator.clipboard.writeText(feed.value); msg('Endereço copiado.'); }
        catch { feed.select(); msg('Selecione e copie o endereço.'); }
      } }, 'Copiar endereço'),
    ),
    h('p', { class: 'hint' }, 'O HabitNow não oferece uma integração pública confirmada com este site. A assinatura de calendário é uma alternativa, mas não sincroniza a conclusão dos hábitos de volta para o Rotinas.'),
  );

  const backup = h('section', { class: 'settings-panel' },
    h('h2', {}, 'Backup e restauração'),
    h('p', { class: 'muted' }, 'Exporte uma cópia independente dos seus dados antes de mudanças importantes. Guarde o arquivo em local seguro.'),
    h('div', { class: 'head-actions' },
      h('button', { class: 'btn', onclick: () => {
        const blob = new Blob([JSON.stringify(store.exportAll(), null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob), a = h('a', { href: url, download: 'rotinas-backup-' + ymd() + '.json' });
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      } }, 'Baixar backup'),
      h('label', { class: 'btn' }, 'Restaurar backup',
        h('input', { type: 'file', accept: 'application/json', hidden: true, onchange: async (e) => {
          try {
            const file = e.target.files?.[0];
            if (!file) return;
            const count = store.importAll(JSON.parse(await file.text()));
            msg(count + ' registros restaurados.');
          } catch (error) { msg(error.message || 'Arquivo inválido.'); }
          e.target.value = '';
        } }),
      ),
    ),
  );

  const account = h('section', { class: 'settings-panel' },
    h('h2', {}, 'Conta e privacidade'),
    h('p', { class: 'muted' }, 'O acesso ao Rotinas é protegido por senha. Evite compartilhar links privados de calendário ou arquivos de backup.'),
    h('div', { class: 'head-actions' },
      h('button', { class: 'btn', onclick: async () => { await auth.logout(); location.reload(); } }, 'Sair da conta'),
      h('button', { class: 'btn danger', onclick: async () => {
        if (!confirm('Apagar apenas a cópia deste aparelho e sair? Os dados da nuvem continuarão guardados.')) return;
        await auth.logout(); await store.wipeLocal(); location.reload();
      } }, 'Apagar cópia local'),
    ),
  );

  const group = (label, items, single = false) => h('section', { class: 'settings-group' + (single ? ' settings-group-single' : '') },
    h('h2', { class: 'settings-group-label' }, label),
    h('div', { class: 'settings-group-grid' }, items),
  );
  mount(root,
    h('header', { class: 'page-head settings-page-head' },
      h('div', {}, h('h1', {}, 'Configurações'), h('p', { class: 'muted' }, 'Preferências, lembretes e manutenção dos seus dados.')),
    ),
    h('div', { class: 'settings-layout' },
      group('Rotina e estudo', [preferences, rules]),
      group('Lembretes', [reminder], true),
      group('Dados e sincronização', [sync, calendar, backup]),
      group('Conta', [account], true),
    ),
    h('p', { class: 'muted small-text settings-help' }, 'Precisa de ajuda? ', h('a', { href: '#/tutorial' }, 'Abra o tutorial do Rotinas.')),
  );
}

import { h, mount, toast, info } from '../ui.js';
import * as store from '../store.js';
import * as auth from '../auth.js';
import * as notifications from '../notifications.js';
import { settings as readSettings, counts } from '../stats.js';
import { CATS } from '../cats.js';
import { ymd, fmtTime } from '../util.js';

export function render(root) {
  const S = readSettings(), msg = (text) => toast(text);
  const num = (name, label, hint) => h('label', { class: 'field' },
    h('span', { class: 'field-label' }, label),
    h('input', { type: 'number', name, min: 0, max: 24, step: 0.5, value: S[name] }),
    hint ? h('span', { class: 'hint' }, hint) : null,
  );

  const themeSelect = h('select', { value: S.theme || 'system', 'aria-label': 'Tema do Rotinas' },
    h('option', { value: 'system' }, 'Seguir o sistema'),
    h('option', { value: 'light' }, 'Claro'),
    h('option', { value: 'dark' }, 'Escuro'),
  );
  const appearance = h('section', { class: 'settings-panel appearance-panel' },
    h('h2', {}, 'Aparência', info('Escolha se o Rotinas acompanha o tema do aparelho ou mantém uma aparência fixa. A preferência é sincronizada com seus dados.')),
    h('label', { class: 'field' },
      h('span', { class: 'field-label' }, 'Tema'),
      themeSelect,
    ),
  );
  themeSelect.addEventListener('change', () => {
    const theme = ['system', 'light', 'dark'].includes(themeSelect.value) ? themeSelect.value : 'system';
    document.documentElement.dataset.theme = theme;
    store.save('settings', { ...readSettings(), theme }, 'settings:main');
    msg('Tema atualizado.');
  });

  const preferences = h('form', { class: 'settings-panel', onsubmit: (e) => {
    e.preventDefault();
    const data = new FormData(e.target), meta = Number(data.get('meta')), teto = Number(data.get('teto'));
    if (!Number.isFinite(meta) || !Number.isFinite(teto) || meta < 0 || teto < meta || teto > 24) return msg('Confira a meta e o limite de horas.');
    const clean = { ...readSettings(), meta, teto, contam: data.getAll('contam') };
    delete clean.tela;
    store.save('settings', clean, 'settings:main');
    msg('Metas de estudo salvas.');
  } },
    h('h2', {}, 'Metas de estudo', info('Controlam a régua de horas na Folha do dia e as horas da semana. Só os tipos marcados contam como estudo de fato; os demais ficam registrados, mas fora da soma.')),
    h('div', { class: 'inline-fields' },
      num('meta', 'Meta diária (horas)'),
      num('teto', 'Limite máximo (horas)'),
    ),
    h('fieldset', { class: 'contam-box' }, h('legend', {}, 'Contam como estudo'),
      CATS.map((c) => h('label', { class: 'contam-opt' }, h('input', { type: 'checkbox', name: 'contam', value: c.id, checked: counts(c.id) }), h('span', {}, c.nome)))),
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
    h('h2', {}, 'Princípios pessoais', info('Escreva apenas princípios que realmente orientam suas decisões. Um por linha. Eles aparecem na Folha do dia.')),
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
    h('h2', {}, 'Notificações e lembretes', info('O Rotinas pode lembrar você sobre hábitos, tarefas, compromissos e blocos semanais que tenham horário definido. Nos formulários de hábitos e tarefas, configure o aviso no horário ou com 5, 10, 15 ou 30 minutos de antecedência. O modo alarme mantém o aviso destacado e solicita vibração mais longa, conforme o suporte do aparelho.' + ' ' + 'No Android e no computador, permita as notificações no navegador. No iPhone/iPad, o Rotinas precisa estar instalado na Tela de Início (iOS/iPadOS 16.4 ou superior) e a permissão deve ser concedida dentro do aplicativo instalado. Se o navegador não oferecer push, os avisos locais só funcionam enquanto o Rotinas estiver aberto.')),
    pushState,
    h('div', { class: 'head-actions' }, enablePush, testPush, disablePush),
  );

  const ntfyCfg = store.get('settings:ntfy') || {};
  const ntfyTopic = h('input', { type: 'text', value: ntfyCfg.topic || '', placeholder: 'ex.: rotinas-vitor-x7k2p9', autocomplete: 'off', autocapitalize: 'none', spellcheck: false, 'aria-label': 'Tópico do ntfy' });
  const ntfyServer = h('input', { type: 'url', value: ntfyCfg.server || 'https://ntfy.sh', placeholder: 'https://ntfy.sh', autocomplete: 'url', autocapitalize: 'none', spellcheck: false, 'aria-label': 'Servidor ntfy' });
  const ntfyOn = h('input', { type: 'checkbox', checked: !!ntfyCfg.enabled });
  const ntfyTopicValue = () => ntfyTopic.value.trim();
  const ntfyServerValue = () => {
    let value = ntfyServer.value.trim();
    while (value.endsWith('/')) value = value.slice(0, -1);
    return value;
  };
  const ntfyValid = () => /^[A-Za-z0-9_-]{6,64}$/.test(ntfyTopicValue());
  const ntfyServerValid = () => {
    try {
      const url = new URL(ntfyServerValue());
      return url.protocol === 'https:' && !!url.hostname && url.pathname === '/' && !url.search && !url.hash && !url.username && !url.password;
    } catch { return false; }
  };
  const saveNtfy = (enabled = ntfyOn.checked) => store.save('settings', { topic: ntfyTopicValue(), enabled, server: ntfyServerValue() }, 'settings:ntfy');
  const ntfy = h('section', { class: 'settings-panel' },
    h('h2', {}, 'Celular (Android) com ntfy', info('Instale o app gratuito ntfy e assine o mesmo tópico. O ntfy.sh público limita a 250 mensagens por visitante por dia; ao atingir esse limite, responde HTTP 429. Se isso ocorrer, aguarde a cota liberar, use um plano com limite maior ou configure aqui seu próprio servidor ntfy.')),
    h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'Tópico'), ntfyTopic),
    h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'Servidor ntfy (HTTPS)'), ntfyServer),
    h('label', { class: 'field field-check' }, ntfyOn, h('span', { class: 'field-label' }, 'Enviar lembretes pelo ntfy')),
    h('div', { class: 'head-actions' },
      h('button', { type: 'button', class: 'btn', onclick: () => {
        const abc = 'abcdefghijkmnpqrstuvwxyz23456789';
        ntfyTopic.value = 'rotinas-' + Array.from(crypto.getRandomValues(new Uint8Array(14)), (n) => abc[n % abc.length]).join('');
      } }, 'Gerar tópico'),
      h('button', { type: 'button', class: 'btn primary', onclick: () => {
        if (ntfyOn.checked && !ntfyValid()) return msg('Tópico inválido. Use 6 a 64 letras, números, - ou _.');
        if (ntfyOn.checked && !ntfyServerValid()) return msg('Servidor inválido. Informe uma URL HTTPS, por exemplo https://ntfy.sh.');
        saveNtfy();
        msg('Ntfy salvo.');
      } }, 'Salvar'),
      h('button', { type: 'button', class: 'btn', onclick: async () => {
        if (!ntfyOn.checked) return msg('Ative o envio pelo ntfy antes de testar.');
        if (!ntfyValid()) return msg('Escreva um tópico válido primeiro.');
        if (!ntfyServerValid()) return msg('Servidor inválido. Informe uma URL HTTPS, por exemplo https://ntfy.sh.');
        try {
          saveNtfy(true);
          const synced = await store.syncNow();
          if (synced !== 'ok') return msg('Não foi possível salvar a configuração na nuvem. Verifique a conexão e tente novamente.');
          const r = await fetch('/api/ntfy/test', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'painel' }, body: '{}' });
          const d = await r.json().catch(() => ({}));
          const detail = String(d.detail || '');
          if (r.ok) msg('Teste enviado usando a configuração salva. Veja o celular.');
          else if (d.status === 429 && /daily message quota reached/i.test(detail)) msg('A cota diária do servidor ntfy foi atingida. Aguarde a liberação ou configure outro servidor.');
          else msg((d.error || 'Falha no teste.') + (detail ? ' (' + detail + ')' : ''));
        } catch { msg('Sem conexão para salvar ou testar o ntfy.'); }
      } }, 'Testar'),
    ),
  );

  const syncStatus = {
    ok: 'Tudo sincronizado.',
    syncing: 'Sincronizando…',
    offline: 'Sem internet. Os dados continuam salvos neste aparelho.',
    error: 'Falha ao sincronizar. O Rotinas tentará novamente.',
    idle: 'Aguardando sincronização.',
  }[store.sync.status] || 'Estado de sincronização indisponível.';

  const sync = h('section', { class: 'settings-panel' },
    h('h2', {}, 'Sincronização', info('Os dados ficam guardados neste aparelho e são sincronizados com a nuvem quando há internet.')),
    h('p', {}, syncStatus, store.sync.syncedAt ? ' Última sincronização às ' + fmtTime(store.sync.syncedAt) + '.' : ''),
    h('button', { class: 'btn', onclick: async () => msg((await store.syncNow()) === 'ok' ? 'Sincronização concluída.' : 'Não foi possível sincronizar agora.') }, 'Sincronizar agora'),
  );

  const feed = h('input', { type: 'text', readonly: true, 'aria-label': 'Endereço privado do calendário', placeholder: 'Carregando endereço…' });
  fetch('/api/ics-link', { credentials: 'same-origin' })
    .then((r) => r.ok ? r.json() : Promise.reject())
    .then((j) => { feed.value = j.url || ''; })
    .catch(() => { feed.placeholder = 'Disponível quando estiver online'; });

  const calendar = h('section', { class: 'settings-panel' },
    h('h2', {}, 'Calendário externo', info('Use este endereço privado para assinar tarefas, compromissos, blocos e hábitos com horário em um aplicativo de calendário. Não compartilhe o link. A atualização depende da frequência com que o aplicativo consulta o calendário.' + ' ' + 'O HabitNow não oferece uma integração pública confirmada com este site. A assinatura de calendário é uma alternativa, mas não sincroniza a conclusão dos hábitos de volta para o Rotinas.')),
    feed,
    h('div', { class: 'head-actions' },
      h('button', { class: 'btn', onclick: async () => {
        if (!feed.value) return msg('O endereço ainda não está disponível.');
        try { await navigator.clipboard.writeText(feed.value); msg('Endereço copiado.'); }
        catch { feed.select(); msg('Selecione e copie o endereço.'); }
      } }, 'Copiar endereço'),
    ),
  );

  const backup = h('section', { class: 'settings-panel' },
    h('h2', {}, 'Backup e restauração', info('Exporte uma cópia independente dos seus dados antes de mudanças importantes. Guarde o arquivo em local seguro.')),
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
    h('h2', {}, 'Conta e privacidade', info('O acesso ao Rotinas é protegido por senha. Evite compartilhar links privados de calendário ou arquivos de backup.')),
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
      h('div', {}, h('h1', {}, 'Configurações', info('Preferências, lembretes e manutenção dos seus dados.'))),
    ),
    h('div', { class: 'settings-layout' },
      group('Aparência', [appearance], true),
      group('Rotina e estudo', [preferences, rules]),
      group('Lembretes', [reminder, ntfy], true),
      group('Dados e sincronização', [sync, calendar, backup]),
      group('Conta', [account], true),
    ),
    h('p', { class: 'muted small-text settings-help' }, 'Precisa de ajuda? ', h('a', { href: '#/tutorial' }, 'Abra o tutorial do Rotinas.')),
  );
}

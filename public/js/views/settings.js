import { h, mount, toast } from '../ui.js';
import * as store from '../store.js';
import * as auth from '../auth.js';
import { settings } from '../stats.js';
import { ymd, fmtTime } from '../util.js';

const INTEGRACOES = [
  ['Calendário do painel', 'Pronto', 'Provas, inscrições, prazos e eventos já aparecem na tela Calendário.'],
  ['Cronômetro no celular', 'Pronto', 'Abra o site no celular e instale na tela inicial. O tempo cronometrado lá aparece aqui no PC depois da sincronização.'],
  ['Google Calendar', 'Próxima etapa', 'Primeiro, mostrar seus eventos pelo endereço secreto iCal do calendário. Depois, se quiser criar eventos pelo painel, entrar com a conta Google.'],
  ['Notion', 'Próxima etapa', 'Usando uma chave de integração guardada só no servidor, para ler e escrever páginas escolhidas.'],
  ['Google Drive', 'Próxima etapa', 'Por enquanto, cole os links das pastas de estudo nas notas das metas e das olimpíadas.'],
  ['Anki', 'Próxima etapa', 'Só funciona no PC, com o Anki aberto e o complemento AnkiConnect instalado. O Anki no celular e o AnkiWeb não têm esse acesso.'],
  ['HabitNow', 'Sem conexão confirmada', 'Não encontrei API, importação nem integração com o HabitNow. O caminho é o feed de calendário abaixo: se o HabitNow mostrar eventos do calendário do celular, as tarefas aparecem lá. Isso eu não consegui confirmar.'],
  ['Feed de calendário (.ics)', 'Pronto', 'Tarefas com dia e hora, blocos da semana e hábitos com horário, com alarme. Assine o link abaixo no Google Calendar ou em um app como ICSx5.'],
  ['Caderno por foto', 'Pronto', 'A tela Caderno lê a foto com IA. A letra à mão pode ser lida errado, então sempre confira antes de salvar.'],
];

export function render(root) {
  const S = settings();
  const msg = (text) => toast(text);

  const num = (name, label, hint) =>
    h('label', { class: 'field' }, h('span', { class: 'field-label' }, label), h('input', { type: 'number', name, min: 0, max: 24, step: 0.5, value: S[name] }), hint ? h('span', { class: 'hint' }, hint) : null);

  const metas = h(
    'form',
    {
      class: 'block',
      onsubmit: (e) => {
        e.preventDefault();
        const f = new FormData(e.target);
        const meta = Number(f.get('meta'));
        const teto = Number(f.get('teto'));
        if (teto < meta) return msg('O teto precisa ser maior ou igual à meta.');
        store.save('settings', { ...S, meta, teto, tela: Number(f.get('tela')) }, 'settings:main');
        msg('Limites salvos.');
      },
    },
    h('h2', {}, 'Limites do dia'),
    h('div', { class: 'inline-fields' }, num('meta', 'Meta de horas efetivas', 'Só conta o cronômetro da categoria OBMEP e OBM.'), num('teto', 'Teto de horas efetivas'), num('tela', 'Limite de tela (h)')),
    h('button', { class: 'btn primary', type: 'submit' }, 'Salvar limites'),
  );

  const regras = h(
    'form',
    {
      class: 'block',
      onsubmit: (e) => {
        e.preventDefault();
        const list = new FormData(e.target).get('regras').split('\n').map((x) => x.trim()).filter(Boolean);
        store.save('settings', { ...S, regras: list }, 'settings:main');
        msg('Regras salvas.');
      },
    },
    h('h2', {}, 'Minhas regras'),
    h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'Uma regra por linha. Elas aparecem no fim da tela Hoje.'), h('textarea', { name: 'regras', rows: 7 }, (S.regras || []).join('\n'))),
    h('button', { class: 'btn primary', type: 'submit' }, 'Salvar regras'),
  );

  const statusText = { ok: 'Tudo sincronizado', syncing: 'Sincronizando', offline: 'Sem internet. Os dados estão salvos neste aparelho.', error: 'Falha ao sincronizar. O painel tenta de novo sozinho.', idle: '' }[store.sync.status] ?? '';
  const sync = h(
    'section',
    { class: 'block' },
    h('h2', {}, 'Sincronização'),
    h('p', {}, statusText, store.sync.syncedAt ? ` Última vez às ${fmtTime(store.sync.syncedAt)}.` : ''),
    h('p', { class: 'muted' }, 'Os dados ficam no servidor da Cloudflare e numa cópia neste aparelho. Com a cópia, você abre o painel sem internet.'),
    h('button', { class: 'btn', onclick: async () => msg((await store.syncNow()) === 'ok' ? 'Sincronizado.' : 'Não foi possível sincronizar agora.') }, 'Sincronizar agora'),
  );

  const backup = h(
    'section',
    { class: 'block' },
    h('h2', {}, 'Backup'),
    h('p', { class: 'muted' }, 'Um arquivo com tudo. Guarde no seu PC para ter outra cópia, independente da internet.'),
    h('div', { class: 'head-actions' },
      h('button', { class: 'btn', onclick: () => {
        const blob = new Blob([JSON.stringify(store.exportAll(), null, 2)], { type: 'application/json' });
        const a = h('a', { href: URL.createObjectURL(blob), download: `painel-backup-${ymd()}.json` });
        a.click();
        URL.revokeObjectURL(a.href);
      } }, 'Baixar backup'),
      h('label', { class: 'btn' }, 'Restaurar backup', h('input', { type: 'file', accept: 'application/json', hidden: true, onchange: async (e) => {
        try {
          const n = store.importAll(JSON.parse(await e.target.files[0].text()));
          msg(`${n} itens restaurados.`);
        } catch (err) {
          msg(err.message || 'Não foi possível ler o arquivo.');
        }
      } })),
    ),
  );

  const conta = h(
    'section',
    { class: 'block' },
    h('h2', {}, 'Conta'),
    h('p', { class: 'muted' }, 'A senha fica guardada em forma de hash no servidor. Para trocá-la, gere um novo hash com npm run senha e atualize o segredo na Cloudflare (veja o README).'),
    h('div', { class: 'head-actions' },
      h('button', { class: 'btn', onclick: async () => { await auth.logout(); location.reload(); } }, 'Sair'),
      h('button', { class: 'btn danger', onclick: async () => {
        if (!confirm('Apagar os dados deste aparelho e sair? Os dados do servidor continuam guardados.')) return;
        await auth.logout();
        await store.wipeLocal();
        location.reload();
      } }, 'Sair e apagar dados deste aparelho'),
    ),
  );

  const feed = h('input', { type: 'text', readonly: true, 'aria-label': 'Link do feed de calendário', placeholder: 'Carregando' });
  fetch('/api/ics-link', { credentials: 'same-origin' }).then((r) => r.json()).then((j) => (feed.value = j.url || '')).catch(() => (feed.placeholder = 'Disponível só com internet'));
  const ics = h(
    'section',
    { class: 'block' },
    h('h2', {}, 'Calendário no celular'),
    h('p', { class: 'muted' }, 'Este link é secreto: quem tiver acesso vê suas tarefas. No Google Calendar do computador: Outros calendários, Do URL, cole o link. Pode levar horas para atualizar.'),
    feed,
    h('button', { class: 'btn', onclick: async () => { if (!feed.value) return; try { await navigator.clipboard.writeText(feed.value); msg('Link copiado.'); } catch { feed.select(); } } }, 'Copiar link'),
  );

  const integ = h(
    'section',
    { class: 'block' },
    h('h2', {}, 'Integrações'),
    h('ul', { class: 'integ' }, INTEGRACOES.map(([nome, estado, texto]) => h('li', {}, h('div', { class: 'integ-head' }, h('strong', {}, nome), h('span', { class: 'badge ' + (estado === 'Pronto' ? 'ok' : '') }, estado)), h('p', { class: 'muted' }, texto)))),
  );

  mount(root, h('header', { class: 'page-head' }, h('h1', {}, 'Ajustes')), metas, regras, sync, ics, backup, integ, conta);
}

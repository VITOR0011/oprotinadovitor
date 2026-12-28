import { h, mount, empty, toast, info } from '../ui.js';
import { pickerField } from '../pickers.js';
import * as store from '../store.js';
import { CATS } from '../cats.js';
import { taskForm, sessionForm } from '../forms.js';
import { fmtH, ymd, addDays, weekStart } from '../util.js';

const KIND_LABELS = {
  material: 'Materiais',
  note: 'Anotações',
  plan: 'Planos',
  review: 'Revisões',
};
const BASE_TABS = [
  ['overview', 'Visão geral'],
  ['material', 'Materiais'],
  ['note', 'Anotações'],
  ['plan', 'Planos'],
  ['review', 'Revisões'],
];
const SPIRITUAL_TABS = [
  ['videos', 'Vídeos novos'],
  ['readings', 'Leituras do dia'],
];
const READINGS_URL = 'https://liturgiadiaria.edicoescnbb.com.br/app/user/user/UserView.php';
const INTRO = {
  espiritual: 'Leituras, formações, orações e reflexões.',
  obmep: 'Teoria, listas, provas anteriores e análise de erros.',
  olimp: 'Materiais e cronogramas das outras competições.',
  escola: 'Conteúdos, aulas, trabalhos e referências.',
  ctc: 'Documentos, decisões e ideias dos projetos.',
  corpo: 'Treinos, metas e referências para cuidar do corpo.',
  pessoal: 'Leituras, projetos e interesses diversos.',
};
const TYPE_OPTIONS = [
  ['site', 'Site / artigo'],
  ['video', 'Vídeo / YouTube'],
  ['drive', 'Drive / documento'],
  ['image', 'Imagem'],
  ['course', 'Curso / aula'],
  ['exam', 'Prova resolvida'],
  ['other', 'Outro link'],
];
const TYPE_NAMES = Object.fromEntries(TYPE_OPTIONS);

const byNewest = (a, b) => Number(b.updatedAt || b.createdAt || 0) - Number(a.updatedAt || a.createdAt || 0);
const dateLabel = (value) => {
  if (!value) return 'Sem prazo';
  const d = new Date(value + 'T12:00:00');
  return Number.isNaN(d.getTime()) ? value : new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'short', year: 'numeric' }).format(d);
};
const safeUrl = (value) => {
  try {
    const raw = String(value || '').trim();
    const url = new URL(raw);
    if (['http:', 'https:'].includes(url.protocol)) return url.href;
    if (url.protocol === 'file:' && !url.host && url.pathname) return url.href;
    return '';
  } catch {
    return '';
  }
};
const areaItems = (area) => store.list('area_item').filter((x) => x.area === area).sort(byNewest);
const countKind = (items, kind) => items.filter((x) => x.kind === kind).length;
const elButton = (label, onclick, cls = 'btn') => h('button', { type: 'button', class: cls, onclick }, label);
const link = (label, href, cls = 'btn') => h('a', { class: cls, href }, label);
const areaUrl = (id) => '#/central?area=' + encodeURIComponent(id);
const tabUrl = (area, tab) => '#/central?area=' + encodeURIComponent(area) + '&tab=' + encodeURIComponent(tab);

document.addEventListener('click', (event) => {
  document.querySelectorAll('.central-add-menu[open], .central-plan-connect[open]').forEach((menu) => {
    if (!menu.contains(event.target)) menu.removeAttribute('open');
  });
});

function openEditor(area, kind, item = null) {
  const values = item || {};
  const title = h('input', { type: 'text', value: values.title || '', maxlength: 100, placeholder: kind === 'material' ? 'Ex.: Banco de provas da OBMEP' : 'Dê um título claro' });
  const description = h('textarea', { rows: kind === 'note' ? 9 : 4, maxlength: 12000, placeholder: kind === 'material' ? 'Para que este material serve? O que vale observar?' : 'Escreva aqui…', value: values.body || '' });
  const url = h('input', { type: 'text', value: values.url || '', placeholder: 'https://… ou file:///C:/…', inputmode: 'url', autocomplete: 'off' });
  const resourceType = h('select', { value: values.resourceType || 'site' }, TYPE_OPTIONS.map(([v, label]) => h('option', { value: v }, label)));
  const due = pickerField('date', { value: values.due || '', label: 'Prazo' });
  const wins = h('textarea', { rows: 3, maxlength: 5000, placeholder: 'O que funcionou bem?', value: values.wins || '' });
  const gaps = h('textarea', { rows: 3, maxlength: 5000, placeholder: 'O que ainda precisa melhorar ou ser entendido?', value: values.gaps || '' });
  const next = h('textarea', { rows: 3, maxlength: 5000, placeholder: 'Qual será o próximo passo?', value: values.next || '' });
  const dlg = h('dialog', { class: 'sheet central-dialog' });
  const addField = (label, control, hint = '') => h('label', { class: 'field' }, h('span', { class: 'field-label' }, label), control, hint ? h('span', { class: 'hint' }, hint) : null);
  const fields = [];
  fields.push(addField(kind === 'material' ? 'Nome do material' : kind === 'plan' ? 'O que você pretende fazer?' : kind === 'review' ? 'Título da revisão' : 'Título da anotação', title));
  if (kind === 'material') {
    fields.push(addField('Endereço do link', url, 'Aceita sites (https://) e arquivos locais (file:///). Links locais só funcionam no computador onde o arquivo existe.'));
    fields.push(addField('Tipo de material', resourceType));
    fields.push(addField('Descrição e observações', description));
  } else if (kind === 'note') {
    fields.push(addField('Anotação', description, 'Pode guardar ideias, resumos, explicações, citações e lembretes.'));
  } else if (kind === 'plan') {
    fields.push(addField('Detalhes', description, 'Descreva o conteúdo, as etapas ou o resultado esperado.'));
    fields.push(addField('Prazo (opcional)', due));
  } else {
    fields.push(addField('O que funcionou bem', wins));
    fields.push(addField('Dificuldades e lacunas', gaps));
    fields.push(addField('Próximos passos', next));
  }
  const save = () => {
    const name = title.value.trim();
    if (!name) {
      title.focus();
      toast('Dê um título antes de salvar.');
      return;
    }
    const data = { area, kind, title: name, updatedAt: Date.now() };
    if (kind === 'material') {
      const href = safeUrl(url.value);
      if (!href) {
        url.focus();
        toast('Informe um link HTTPS ou um caminho local file:/// válido.');
        return;
      }
      Object.assign(data, { url: href, resourceType: resourceType.value, body: description.value.trim() });
    } else if (kind === 'note') {
      Object.assign(data, { body: description.value.trim() });
    } else if (kind === 'plan') {
      Object.assign(data, { body: description.value.trim(), due: due.value, status: values.status || 'pending' });
    } else {
      Object.assign(data, { wins: wins.value.trim(), gaps: gaps.value.trim(), next: next.value.trim(), reviewedAt: values.reviewedAt || Date.now() });
    }
    store.save('area_item', data, item?.id);
    dlg.close();
    toast(item ? 'Item atualizado.' : 'Item adicionado.');
  };
  const form = h('form', { onsubmit: (e) => { e.preventDefault(); save(); } },
    h('div', { class: 'central-dialog-head' }, h('p', { class: 'central-kicker' }, KIND_LABELS[kind].toUpperCase()), h('h2', {}, item ? 'Editar item' : 'Adicionar ' + KIND_LABELS[kind].toLowerCase())),
    fields,
    h('div', { class: 'actions' },
      item ? elButton('Apagar', () => {
        if (confirm('Apagar este item? Esta ação não pode ser desfeita.')) {
          store.remove(item.id);
          dlg.close();
          toast('Item apagado.');
        }
      }, 'btn danger') : null,
      h('span', { class: 'grow' }),
      elButton('Cancelar', () => dlg.close(), 'btn'),
      h('button', { type: 'submit', class: 'btn primary' }, item ? 'Salvar alterações' : 'Adicionar'),
    ),
  );
  dlg.append(form);
  dlg.addEventListener('close', () => dlg.remove());
  dlg.addEventListener('cancel', (e) => e.preventDefault());
  document.body.append(dlg);
  dlg.showModal();
  title.focus();
}

function kindTitle(kind) {
  return ({ material: 'Adicionar material', note: 'Nova anotação', plan: 'Novo plano', review: 'Registrar revisão' })[kind];
}
function addButton(kind, area) {
  return elButton(kindTitle(kind), () => openEditor(area, kind), 'btn primary');
}
function editButton(item) {
  return elButton('Editar', () => openEditor(item.area, item.kind, item), 'btn small');
}
function deleteButton(item) {
  return elButton('Apagar', () => {
    if (confirm('Apagar "' + item.title + '"?')) {
      store.remove(item.id);
      toast('Item apagado.');
    }
  }, 'btn small ghost danger-text');
}
function connectMenuFor(item) {
  const menu = h('details', { class: 'central-plan-connect' },
    h('summary', { class: 'btn small' }, 'Vincular'),
    h('div', { class: 'central-plan-connect-menu' },
      elButton('Criar tarefa', () => {
        menu.removeAttribute('open');
        taskForm(null, { cat: item.area, prazo: item.due || '', sourceItemId: item.id, sourceArea: item.area });
      }, 'btn'),
      elButton('Registrar estudo', () => {
        menu.removeAttribute('open');
        sessionForm(null, { data: ymd(), cat: item.area, label: item.title, sourceItemId: item.id, sourceArea: item.area });
      }, 'btn'),
    ),
  );
  return menu;
}
function linkedActivity(item) {
  const tasks = store.list('task').filter((task) => task.sourceItemId === item.id);
  const sessions = store.list('session').filter((session) => session.sourceItemId === item.id);
  const minutes = sessions.reduce((total, session) => total + Number(session.min || 0), 0);
  if (!tasks.length && !sessions.length) return null;
  return h('p', { class: 'central-plan-activity muted small-text' },
    tasks.length + (tasks.length === 1 ? ' tarefa vinculada' : ' tarefas vinculadas'),
    ' · ', fmtH(minutes), ' de estudo registrado',
  );
}
function materialCard(item) {
  return h('article', { class: 'central-item-card central-material-card' },
    h('div', { class: 'central-item-topline' }, h('span', { class: 'central-type' }, TYPE_NAMES[item.resourceType] || 'Link'), h('span', { class: 'muted small-text' }, 'Material')),
    h('h3', {}, item.title),
    item.body ? h('p', { class: 'central-item-body' }, item.body) : null,
    linkedActivity(item),
    h('div', { class: 'central-item-actions' },
      h('a', { class: 'btn small primary', href: item.url, target: '_blank', rel: 'noopener noreferrer' }, 'Abrir material ↗'),
      connectMenuFor(item),
      editButton(item),
      deleteButton(item),
    ),
  );
}
function noteCard(item) {
  return h('article', { class: 'central-item-card' },
    h('div', { class: 'central-item-topline' }, h('span', { class: 'central-type' }, 'Anotação'), h('span', { class: 'muted small-text' }, dateLabel(new Date(item.updatedAt || Date.now()).toISOString().slice(0, 10)))),
    h('h3', {}, item.title),
    h('p', { class: 'central-item-body pre' }, item.body || 'Anotação sem conteúdo.'),
    h('div', { class: 'central-item-actions' }, connectMenuFor(item), editButton(item), deleteButton(item)),
  );
}
function planCard(item) {
  const done = item.status === 'done';
  const connectMenu = connectMenuFor(item);
  return h('article', { class: 'central-item-card central-plan-card' + (done ? ' is-done' : '') },
    h('div', { class: 'central-item-topline' }, h('span', { class: 'central-type' }, done ? 'Concluído' : 'Em aberto'), h('span', { class: 'muted small-text' }, dateLabel(item.due))),
    h('h3', {}, item.title),
    item.body ? h('p', { class: 'central-item-body pre' }, item.body) : null,
    linkedActivity(item),
    h('div', { class: 'central-item-actions' },
      connectMenu,
      elButton(done ? 'Reabrir' : 'Marcar como concluído', () => store.patch(item.id, { status: done ? 'pending' : 'done', updatedAt: Date.now() }), 'btn small' + (done ? '' : ' primary')),
      editButton(item),
      deleteButton(item),
    ),
  );
}
function reviewCard(item) {
  return h('article', { class: 'central-item-card central-review-card' },
    h('div', { class: 'central-item-topline' }, h('span', { class: 'central-type' }, 'Revisão'), h('span', { class: 'muted small-text' }, dateLabel(new Date(item.reviewedAt || item.updatedAt || Date.now()).toISOString().slice(0, 10)))),
    h('h3', {}, item.title),
    item.wins ? h('div', { class: 'central-review-part' }, h('strong', {}, 'O que funcionou'), h('p', { class: 'pre' }, item.wins)) : null,
    item.gaps ? h('div', { class: 'central-review-part' }, h('strong', {}, 'Dificuldades'), h('p', { class: 'pre' }, item.gaps)) : null,
    item.next ? h('div', { class: 'central-review-part' }, h('strong', {}, 'Próximos passos'), h('p', { class: 'pre' }, item.next)) : null,
    h('div', { class: 'central-item-actions' }, connectMenuFor(item), editButton(item), deleteButton(item)),
  );
}
function areaCard(area, items) {
  const counts = [
    [countKind(items, 'material'), 'materiais'],
    [countKind(items, 'note'), 'anotações'],
    [countKind(items, 'plan'), 'planos'],
    [countKind(items, 'review'), 'revisões'],
  ].filter(([n]) => n > 0);
  const summary = counts.length
    ? counts.map(([n, label]) => n + ' ' + label).join(' · ')
    : 'Vazia';
  return h('a', {
    class: 'central-area-card',
    href: areaUrl(area.id),
    vars: { '--area-color': 'var(--c-' + area.id + ')' },
  },
    h('div', { class: 'central-area-card-main' },
      h('h3', {}, area.nome),
      h('p', {}, INTRO[area.id] || 'Materiais, anotações e planos.'),
      h('span', { class: 'central-area-counts' }, summary),
    ),
    h('span', { class: 'central-area-arrow', 'aria-hidden': 'true' }, '→'),
  );
}
function areaIndex(root) {
  const all = store.list('area_item');
  mount(root,
    h('header', { class: 'page-head central-page-head' },
      h('div', {}, h('h1', {}, 'Central', info('Materiais, anotações e planos separados por área.')), h('p', { class: 'muted' }, 'Escolha uma área.')),
    ),
    h('div', { class: 'central-area-grid' }, CATS.map((area) => areaCard(area, all.filter((x) => x.area === area.id)))),
  );
}
function itemGrid(items, renderer, emptyText, kind, area) {
  return items.length
    ? h('div', { class: 'central-items-grid' }, items.map(renderer))
    : empty(emptyText, addButton(kind, area));
}
function overview(root, area, items) {
  const recent = items.slice().sort(byNewest).slice(0, 6);
  const tabsFor = {
    material: 'material',
    note: 'note',
    plan: 'plan',
    review: 'review',
  };
  const addMenu = h('details', { class: 'central-add-menu' },
    h('summary', { class: 'btn primary' }, '＋ Adicionar'),
    h('div', { class: 'central-add-menu-items' },
      ...[['material', 'Material'], ['note', 'Anotação'], ['plan', 'Plano'], ['review', 'Revisão']].map(([kind, label]) =>
        elButton(label, () => {
          addMenu.removeAttribute('open');
          openEditor(area.id, kind);
        }, 'btn'),
      ),
    ),
  );
  const wk = weekStart(new Date());
  const weekDates = Array.from({ length: 7 }, (_, n) => ymd(addDays(wk, n)));
  const areaSessions = store.list('session').filter((x) => x.cat === area.id);
  const weekMin = areaSessions.filter((x) => weekDates.includes(x.date)).reduce((t, x) => t + Number(x.min || 0), 0);
  const lastSession = areaSessions.slice().sort((x, y) => (y.date || '').localeCompare(x.date || ''))[0];
  const openPlans = items.filter((x) => x.kind === 'plan' && x.status !== 'done').length;
  const studyStrip = h('section', { class: 'central-study-strip' },
    h('div', {},
      h('strong', {}, fmtH(weekMin)), h('span', { class: 'muted' }, ' nesta semana'),
      h('small', { class: 'muted' }, (openPlans ? openPlans + (openPlans === 1 ? ' plano em aberto' : ' planos em aberto') : 'Nenhum plano em aberto') + (lastSession ? ' · último estudo: ' + (lastSession.label || 'sem descrição') : '')),
    ),
    h('div', { class: 'central-study-actions' },
      elButton('Registrar estudo', () => sessionForm(null, { data: ymd(), cat: area.id }), 'btn small primary'),
      link('Ver no Estudo', '#/estudo', 'btn small'),
    ),
  );
  mount(root,
    h('div', { class: 'central-overview-grid' },
      h('section', { class: 'central-overview-main' },
        studyStrip,
        h('section', { class: 'central-start-panel' },
          h('div', {}, h('h2', {}, 'Adicionar à área', info('Salve uma referência, registre uma ideia ou organize o próximo passo.'))),
          addMenu,
        ),
        h('section', { class: 'central-overview-block' },
          h('div', { class: 'central-section-heading' },
            h('h2', {}, 'Recentes'),
          ),
          recent.length
            ? h('div', { class: 'central-recent-list' }, recent.map((item) =>
                h('a', /^https?:\/\//i.test(item.url || '') ? { class: 'central-recent-item', href: item.url, target: '_blank', rel: 'noopener noreferrer' } : { class: 'central-recent-item', href: tabUrl(area.id, tabsFor[item.kind] || 'overview') },
                  h('span', { class: 'central-recent-kind' }, (KIND_LABELS[item.kind] || 'Item') + (/^https?:\/\//i.test(item.url || '') ? ' ↗' : '')),
                  h('strong', {}, item.title),
                  h('span', { class: 'muted small-text' }, dateLabel(new Date(item.updatedAt || Date.now()).toISOString().slice(0, 10))),
                ),
              ))
            : empty('Esta área ainda está vazia. Adicione o primeiro material ou escreva uma anotação.'),
        ),
      ),
    ),
  );
}
function validYouTubeChannelUrl(value) {
  const href = safeUrl(value);
  if (!href) return '';
  try {
    const url = new URL(href);
    const host = url.hostname.toLowerCase().replace(/^www\./, '').replace(/^m\./, '');
    if (host !== 'youtube.com') return '';
    const path = url.pathname.replace(/\/+$/, '');
    const validPath = /^\/@[a-zA-Z0-9._-]{2,50}$/.test(path)
      || /^\/channel\/UC[a-zA-Z0-9_-]{20,30}$/.test(path)
      || /^\/(?:c|user)\/[a-zA-Z0-9._-]{2,100}$/.test(path);
    if (!validPath) return '';
    return 'https://www.youtube.com' + path;
  } catch {
    return '';
  }
}

function openChannelEditor(item = null) {
  const title = h('input', { type: 'text', maxlength: 80, value: item?.title || '', placeholder: 'Ex.: Vatican News, Padre Paulo Ricardo…' });
  const url = h('input', { type: 'url', inputmode: 'url', value: item?.url || '', placeholder: 'https://www.youtube.com/@canal' });
  const dlg = h('dialog', { class: 'sheet central-dialog' });
  const field = (label, control, hint = '') => h('label', { class: 'field' },
    h('span', { class: 'field-label' }, label), control, hint ? h('span', { class: 'hint' }, hint) : null);
  const save = () => {
    const href = validYouTubeChannelUrl(url.value);
    const currentChannels = store.list('youtube_channel').filter((channel) => channel.area === 'espiritual');
    if (!item && currentChannels.length >= 12) {
      toast('Você já está acompanhando 12 canais. Remova um antes de adicionar outro.');
      return;
    }
    if (!href) {
      url.focus();
      toast('Cole o link de um canal do YouTube (por exemplo, youtube.com/@nome).');
      return;
    }
    store.save('youtube_channel', {
      area: 'espiritual',
      title: title.value.trim(),
      url: href,
      updatedAt: Date.now(),
    }, item?.id);
    dlg.close();
    toast(item ? 'Canal atualizado.' : 'Canal adicionado.');
  };
  const form = h('form', { onsubmit: (event) => { event.preventDefault(); save(); } },
    h('div', { class: 'central-dialog-head' },
      h('p', { class: 'central-kicker' }, 'VÍDEOS NOVOS'),
      h('h2', {}, item ? 'Editar canal' : 'Adicionar canal do YouTube'),
    ),
    field('Nome para exibição (opcional)', title, 'Se ficar vazio, será usado o nome informado pelo próprio YouTube.'),
    field('Link do canal', url, 'Aceita links youtube.com/@canal ou youtube.com/channel/UC… . Você pode acompanhar até 12 canais.'),
    h('div', { class: 'actions' },
      item ? elButton('Apagar canal', () => {
        if (confirm('Remover este canal da sua lista?')) {
          store.remove(item.id);
          dlg.close();
          toast('Canal removido.');
        }
      }, 'btn danger') : null,
      h('span', { class: 'grow' }),
      elButton('Cancelar', () => dlg.close(), 'btn'),
      h('button', { type: 'submit', class: 'btn primary' }, item ? 'Salvar alterações' : 'Adicionar canal'),
    ),
  );
  dlg.append(form);
  dlg.addEventListener('close', () => dlg.remove());
  dlg.addEventListener('click', (event) => { if (event.target === dlg) dlg.close(); });
  document.body.append(dlg);
  dlg.showModal();
  url.focus();
}

function youtubeThumbnailCandidates(video) {
  const id = String(video?.id || '');
  const variants = /^[a-zA-Z0-9_-]{6,32}$/.test(id)
    ? ['maxresdefault', 'sddefault', 'hqdefault', 'mqdefault', 'default']
      .map((quality) => 'https://i.ytimg.com/vi/' + encodeURIComponent(id) + '/' + quality + '.jpg')
    : [];
  const proxied = /^[a-zA-Z0-9_-]{6,32}$/.test(id)
    ? ['hqdefault', 'mqdefault'].map((quality) => '/api/ytimg?id=' + encodeURIComponent(id) + '&q=' + quality)
    : [];
  const candidates = [video?.thumbnail, ...variants, video?.thumbnailFallback];
  return [...proxied, ...new Set(candidates.filter((value) => {
    try {
      const url = new URL(value);
      return url.protocol === 'https:'
        && (url.hostname === 'ytimg.com' || url.hostname.endsWith('.ytimg.com'));
    } catch {
      return false;
    }
  }))];
}

function videoCard(video) {
  const date = video.published ? new Date(video.published) : null;
  const dateText = date && !Number.isNaN(date.getTime())
    ? new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'short', year: 'numeric' }).format(date)
    : '';
  const thumbnail = h('img', { class: 'youtube-video-thumb', alt: '', loading: 'lazy', decoding: 'async' });
  const placeholder = h('div', { class: 'youtube-video-thumb-placeholder', hidden: true },
    h('span', {}, 'Miniatura indisponível'),
  );
  const candidates = youtubeThumbnailCandidates(video);
  let candidateIndex = 0;
  const loadNextThumbnail = () => {
    const next = candidates[candidateIndex++];
    if (next) {
      thumbnail.hidden = false;
      thumbnail.src = next;
      return;
    }
    thumbnail.hidden = true;
    placeholder.hidden = false;
  };
  thumbnail.addEventListener('error', loadNextThumbnail);
  loadNextThumbnail();

  return h('a', {
    class: 'youtube-video-card',
    href: video.url,
    target: '_blank',
    rel: 'noopener noreferrer',
  },
    h('div', { class: 'youtube-video-thumb-wrap' },
      thumbnail,
      placeholder,
      h('span', { class: 'youtube-play-mark', 'aria-hidden': 'true' }, '▶'),
    ),
    h('div', { class: 'youtube-video-info' },
      h('strong', {}, video.title),
      h('span', { class: 'muted small-text' }, video.channelTitle || 'YouTube'),
      dateText ? h('span', { class: 'muted small-text' }, dateText) : null,
    ),
  );
}

function videosTab(root) {
  const channels = store.list('youtube_channel')
    .filter((item) => item.area === 'espiritual')
    .sort(byNewest);
  const status = h('p', { class: 'muted youtube-status', role: 'status' },
    channels.length ? 'Carregando os vídeos dos canais acompanhados…' : 'Adicione canais para acompanhar as publicações mais recentes.');
  const videoGrid = h('div', { class: 'youtube-video-grid' });
  const channelList = h('div', { class: 'youtube-channel-list' });
  const paintChannels = () => channelList.replaceChildren(...channels.map((channel) =>
    h('div', { class: 'youtube-channel-row' },
      h('span', {}, channel.title || channel.url.replace(/^https?:\/\/(?:www\.)?youtube\.com\//, '')),
      elButton('Editar', () => openChannelEditor(channel), 'btn small'),
    ),
  ));
  const renderVideos = async () => {
    videoGrid.replaceChildren();
    if (!channels.length) {
      status.textContent = 'Nenhum canal cadastrado. Adicione o link de um canal para começar.';
      return;
    }
    status.textContent = 'Buscando publicações recentes…';
    try {
      const response = await fetch('/api/youtube', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-requested-with': 'painel' },
        body: JSON.stringify({ channels: channels.map(({ id, title, url }) => ({ id, title, url })) }),
      });
      if (response.status === 401) throw new Error('Sua sessão expirou. Atualize a página e entre novamente.');
      if (!response.ok) throw new Error('Não foi possível consultar o YouTube agora.');
      const data = await response.json();
      const videos = Array.isArray(data.videos) ? data.videos : [];
      videoGrid.replaceChildren(...videos.map(videoCard));
      if (videos.length) {
        const count = videos.length;
        status.textContent = count + (count === 1 ? ' vídeo recente encontrado.' : ' vídeos recentes encontrados.');
      } else {
        status.textContent = data.errors?.length
          ? 'Não consegui consultar um ou mais canais. Confira os links cadastrados ou tente novamente.'
          : 'Nenhuma publicação recente foi encontrada nos canais cadastrados.';
      }
      if (data.errors?.length) {
        status.textContent += ' ' + data.errors.map((error) => error.channel + ': ' + error.message).join(' · ');
      }
    } catch (error) {
      status.textContent = error.message || 'Falha ao carregar os vídeos. Tente novamente.';
    }
  };
  const refresh = elButton('Atualizar vídeos', renderVideos, 'btn');
  const add = elButton('Adicionar canal', () => openChannelEditor(), 'btn primary');
  paintChannels();
  mount(root,
    h('section', { class: 'central-tab-content youtube-tab' },
      h('div', { class: 'central-tab-heading' },
        h('div', {}, h('h2', {}, 'Vídeos novos', info('Acompanhe as publicações dos canais que você escolher.'))),
        h('div', { class: 'youtube-tab-actions' }, refresh, add),
      ),
      status,
      videoGrid,
      h('section', { class: 'youtube-channel-section' },
        h('div', { class: 'central-section-heading' }, h('h3', {}, 'Canais acompanhados'), h('span', { class: 'muted small-text' }, String(channels.length))),
        channelList,
      ),
    ),
  );
  if (channels.length) renderVideos();
}

function readingsTab(root) {
  const today = new Intl.DateTimeFormat('pt-BR', {
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
  }).format(new Date());
  mount(root,
    h('section', { class: 'central-tab-content readings-tab' },
      h('div', {}, h('h2', {}, 'Leituras do dia', info(today))),
      h('article', { class: 'readings-card' },
        h('div', { class: 'readings-card-copy' },
          h('span', { class: 'central-type' }, 'IGREJA EM ORAÇÃO · EDIÇÕES CNBB'),
          h('h3', {}, 'Liturgia diária'),
          h('p', {}, 'Consulte a celebração do dia e acompanhe a primeira leitura, o salmo, a segunda leitura (quando houver), o Evangelho, as antífonas e a cor litúrgica.'),
          h('p', { class: 'muted small-text' }, 'A página abre diretamente no site oficial da Edições CNBB, com os textos litúrgicos usados no Brasil.'),
          h('a', { class: 'btn primary', href: READINGS_URL, target: '_blank', rel: 'noopener noreferrer' }, 'Abrir leituras de hoje ↗'),
        ),
      ),
    ),
  );
}

function contentForTab(kind, items, area) {
  const config = {
    material: ['Materiais', 'Sites, vídeos, pastas do Drive, imagens e documentos úteis.', 'Adicione material', 'material', 'Nenhum material salvo nesta área.'],
    note: ['Anotações', 'Ideias, resumos, explicações e lembretes.', 'Nova anotação', 'note', 'Nenhuma anotação nesta área.'],
    plan: ['Planos', 'Organize atividades, prazos e o que já foi concluído.', 'Novo plano', 'plan', 'Nenhum plano cadastrado nesta área.'],
    review: ['Revisões', 'Registre avanços, dificuldades e próximos passos.', 'Registrar revisão', 'review', 'Nenhuma revisão registrada nesta área.'],
  }[kind];
  const filtered = items.filter((x) => x.kind === kind).sort(byNewest);
  const search = h('input', { class: 'central-search', type: 'search', placeholder: 'Buscar nesta área…', 'aria-label': 'Buscar itens desta área' });
  const grid = h('div', { class: 'central-items-grid' });
  const paint = () => {
    const q = search.value.trim().toLocaleLowerCase('pt-BR');
    const found = filtered.filter((x) => [x.title, x.body, x.url, x.wins, x.gaps, x.next].join(' ').toLocaleLowerCase('pt-BR').includes(q));
    grid.replaceChildren(...found.map((x) => ({ material: materialCard, note: noteCard, plan: planCard, review: reviewCard })[kind](x)));
    if (!found.length) grid.append(empty(q ? 'Nada encontrado para esta busca.' : config[4], addButton(kind, area.id)));
  };
  search.addEventListener('input', paint);
  paint();
  return h('section', { class: 'central-tab-content' },
    h('div', { class: 'central-tab-heading' }, h('div', {}, h('h2', {}, config[0], info(config[1]))), addButton(kind, area.id)),
    search,
    grid,
  );
}
function areaWorkspace(root, area, tab) {
  const items = areaItems(area.id);
  const tabs = area.id === 'espiritual'
    ? [...BASE_TABS.slice(0, 1), ...SPIRITUAL_TABS, ...BASE_TABS.slice(1)]
    : BASE_TABS;
  const selectedTab = tabs.some(([id]) => id === tab) ? tab : 'overview';
  const nav = h('nav', { class: 'central-tabs', 'aria-label': 'Conteúdo da área' }, tabs.map(([id, label]) =>
    h('a', { href: tabUrl(area.id, id), class: selectedTab === id ? 'is-active' : '' }, label),
  ));
  const body = h('div', { class: 'central-workspace-body' });
  if (selectedTab === 'overview') overview(body, area, items);
  else if (selectedTab === 'videos' && area.id === 'espiritual') videosTab(body);
  else if (selectedTab === 'readings' && area.id === 'espiritual') readingsTab(body);
  else body.replaceChildren(contentForTab(selectedTab, items, area));
  mount(root,
    h('header', { class: 'page-head central-workspace-head' },
      h('div', { class: 'central-back-row' }, link('← Central', '#/central', 'central-back-link')),
      h('div', { class: 'central-area-heading', vars: { '--area-color': 'var(--c-' + area.id + ')' } },
        h('h1', {}, area.nome, info(INTRO[area.id] || 'Materiais, anotações e planos.')),
      ),
    ),
    nav,
    body,
  );
}
export function render(root) {
  const params = new URLSearchParams(location.hash.split('?')[1] || '');
  const areaId = params.get('area');
  const area = CATS.find((x) => x.id === areaId);
  const tab = params.get('tab') || 'overview';
  if (area) areaWorkspace(root, area, tab);
  else areaIndex(root);
}

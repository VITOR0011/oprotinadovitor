import { h, mount, empty, toast } from '../ui.js';
import * as store from '../store.js';
import { CATS } from '../cats.js';

const KIND_LABELS = {
  material: 'Materiais',
  note: 'Anotações',
  plan: 'Planos',
  review: 'Revisões',
};
const TABS = [
  ['overview', 'Visão geral'],
  ['material', 'Materiais'],
  ['note', 'Anotações'],
  ['plan', 'Planos'],
  ['review', 'Revisões'],
];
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
    const url = new URL(String(value || '').trim());
    return ['http:', 'https:'].includes(url.protocol) ? url.href : '';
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

function openEditor(area, kind, item = null) {
  const values = item || {};
  const title = h('input', { type: 'text', value: values.title || '', maxlength: 100, placeholder: kind === 'material' ? 'Ex.: Banco de provas da OBMEP' : 'Dê um título claro' });
  const description = h('textarea', { rows: kind === 'note' ? 9 : 4, maxlength: 12000, placeholder: kind === 'material' ? 'Para que este material serve? O que vale observar?' : 'Escreva aqui…', value: values.body || '' });
  const url = h('input', { type: 'url', value: values.url || '', placeholder: 'https://…', inputmode: 'url' });
  const resourceType = h('select', { value: values.resourceType || 'site' }, TYPE_OPTIONS.map(([v, label]) => h('option', { value: v }, label)));
  const due = h('input', { type: 'date', value: values.due || '' });
  const wins = h('textarea', { rows: 3, maxlength: 5000, placeholder: 'O que funcionou bem?', value: values.wins || '' });
  const gaps = h('textarea', { rows: 3, maxlength: 5000, placeholder: 'O que ainda precisa melhorar ou ser entendido?', value: values.gaps || '' });
  const next = h('textarea', { rows: 3, maxlength: 5000, placeholder: 'Qual será o próximo passo?', value: values.next || '' });
  const dlg = h('dialog', { class: 'sheet central-dialog' });
  const addField = (label, control, hint = '') => h('label', { class: 'field' }, h('span', { class: 'field-label' }, label), control, hint ? h('span', { class: 'hint' }, hint) : null);
  const fields = [];
  fields.push(addField(kind === 'material' ? 'Nome do material' : kind === 'plan' ? 'O que você pretende fazer?' : kind === 'review' ? 'Título da revisão' : 'Título da anotação', title));
  if (kind === 'material') {
    fields.push(addField('Endereço do link', url, 'Use links de sites, YouTube, Google Drive, imagens ou documentos compartilhados.'));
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
        toast('Informe um endereço válido, começando por http:// ou https://.');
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
  dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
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
function materialCard(item) {
  return h('article', { class: 'central-item-card central-material-card' },
    h('div', { class: 'central-item-topline' }, h('span', { class: 'central-type' }, TYPE_NAMES[item.resourceType] || 'Link'), h('span', { class: 'muted small-text' }, 'Material')),
    h('h3', {}, item.title),
    item.body ? h('p', { class: 'central-item-body' }, item.body) : null,
    h('div', { class: 'central-item-actions' },
      h('a', { class: 'btn small primary', href: item.url, target: '_blank', rel: 'noopener noreferrer' }, 'Abrir material ↗'),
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
    h('div', { class: 'central-item-actions' }, editButton(item), deleteButton(item)),
  );
}
function planCard(item) {
  const done = item.status === 'done';
  return h('article', { class: 'central-item-card central-plan-card' + (done ? ' is-done' : '') },
    h('div', { class: 'central-item-topline' }, h('span', { class: 'central-type' }, done ? 'Concluído' : 'Em aberto'), h('span', { class: 'muted small-text' }, dateLabel(item.due))),
    h('h3', {}, item.title),
    item.body ? h('p', { class: 'central-item-body pre' }, item.body) : null,
    h('div', { class: 'central-item-actions' },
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
    h('div', { class: 'central-item-actions' }, editButton(item), deleteButton(item)),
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
    : 'Ainda não há itens salvos';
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
      h('div', {}, h('h1', {}, 'Central'), h('p', { class: 'muted' }, 'Materiais, anotações e planos separados por área.')),
    ),
    h('div', { class: 'central-section-heading' },
      h('h2', {}, 'Áreas'),
      h('span', { class: 'muted' }, CATS.length + ' áreas'),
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
  const plans = items.filter((x) => x.kind === 'plan');
  const openPlans = plans.filter((x) => x.status !== 'done');
  const recent = items.slice().sort(byNewest).slice(0, 6);
  const tabsFor = {
    material: 'material',
    note: 'note',
    plan: 'plan',
    review: 'review',
  };
  mount(root,
    h('div', { class: 'central-overview-grid' },
      h('section', { class: 'central-overview-main' },
        h('section', { class: 'central-start-panel' },
          h('div', {}, h('h2', {}, 'Adicionar à área'), h('p', { class: 'muted' }, 'Salve uma referência, registre uma ideia ou organize o próximo passo.')),
          h('div', { class: 'central-quick-actions' },
            addButton('material', area.id),
            addButton('note', area.id),
            addButton('plan', area.id),
            addButton('review', area.id),
          ),
        ),
        h('section', { class: 'central-overview-block' },
          h('div', { class: 'central-section-heading' },
            h('h2', {}, 'Recentes'),
            link('Ver materiais', tabUrl(area.id, 'material'), 'text-link'),
          ),
          recent.length
            ? h('div', { class: 'central-recent-list' }, recent.map((item) =>
                h('a', { class: 'central-recent-item', href: tabUrl(area.id, tabsFor[item.kind] || 'overview') },
                  h('span', { class: 'central-recent-kind' }, KIND_LABELS[item.kind] || 'Item'),
                  h('strong', {}, item.title),
                  h('span', { class: 'muted small-text' }, dateLabel(new Date(item.updatedAt || Date.now()).toISOString().slice(0, 10))),
                ),
              ))
            : empty('Esta área ainda está vazia. Adicione o primeiro material ou escreva uma anotação.', addButton('material', area.id)),
        ),
      ),
      h('aside', { class: 'central-overview-side' },
        h('section', { class: 'central-count-panel' },
          h('h3', {}, 'Nesta área'),
          ...[['Materiais', countKind(items, 'material'), 'material'], ['Anotações', countKind(items, 'note'), 'note'], ['Planos em aberto', openPlans.length, 'plan'], ['Revisões', countKind(items, 'review'), 'review']].map(([label, value, kind]) =>
            h('a', { href: tabUrl(area.id, kind), class: 'central-count-row' }, h('span', {}, label), h('strong', {}, String(value))),
          ),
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
    h('div', { class: 'central-tab-heading' }, h('div', {}, h('h2', {}, config[0]), h('p', { class: 'muted' }, config[1])), addButton(kind, area.id)),
    search,
    grid,
  );
}
function areaWorkspace(root, area, tab) {
  const items = areaItems(area.id);
  const selectedTab = TABS.some(([id]) => id === tab) ? tab : 'overview';
  const nav = h('nav', { class: 'central-tabs', 'aria-label': 'Conteúdo da área' }, TABS.map(([id, label]) =>
    h('a', { href: tabUrl(area.id, id), class: selectedTab === id ? 'is-active' : '' }, label),
  ));
  const body = h('div', { class: 'central-workspace-body' });
  if (selectedTab === 'overview') overview(body, area, items);
  else body.replaceChildren(contentForTab(selectedTab, items, area));
  mount(root,
    h('header', { class: 'page-head central-workspace-head' },
      h('div', { class: 'central-back-row' }, link('← Central', '#/central', 'central-back-link')),
      h('div', { class: 'central-area-heading', vars: { '--area-color': 'var(--c-' + area.id + ')' } },
        h('h1', {}, area.nome),
        h('p', { class: 'muted' }, INTRO[area.id] || 'Materiais, anotações e planos.'),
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

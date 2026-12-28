import { h, mount, empty, toast, info } from '../ui.js';
import * as store from '../store.js';
import { createEditor } from './notas-editor.js';
import { TEMPLATES, mdToBlocks, plainMirror, plainOf, coverCss, uid } from './notas-lib.js';

let selId = null;
let query = '';
let filter = { kind: 'all', value: '' }; // all | pin | arch | folder | tag
let sort = 'recent';
let editor = null;
let busy = false;

const notes = () => store.list('nota');
const stamp = (n) => n.editadoEm || n.updatedAt || 0;
const btn = (label, onclick, cls = 'btn small', extra = {}) => h('button', { type: 'button', class: cls, onclick, ...extra }, label);
const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const when = (t) => {
  if (!t) return '';
  const d = new Date(t); const now = new Date();
  if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  return d.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' });
};
const titleOf = (n) => (n.titulo || '').trim() || (n.texto || '').split('\n').find((l) => l.trim())?.slice(0, 60) || 'Sem título';
const todoInfo = (n) => { const t = (n.blocos || []).filter((b) => b.t === 'todo'); return t.length ? { done: t.filter((b) => b.c).length, total: t.length } : null; };

function sheet(title, ...kids) {
  const dlg = h('dialog', { class: 'sheet nb-sheet' }, h('h2', {}, title), ...kids);
  dlg.addEventListener('close', () => dlg.remove());
  dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
  (document.querySelector('dialog[open]') || document.body).append(dlg);
  dlg.showModal();
  return dlg;
}

function create(rerender, { titulo = '', icone = '', blocos, pasta } = {}) {
  const b = blocos || mdToBlocks('');
  selId = store.save('nota', {
    titulo, icone, capa: '', pasta: pasta ?? (filter.kind === 'folder' ? filter.value : ''), tags: filter.kind === 'tag' ? [filter.value] : [],
    fixada: false, arquivada: false, blocos: b.map((x) => ({ ...x, id: x.id || uid() })), texto: plainMirror(b), editadoEm: Date.now(),
  });
  rerender();
  setTimeout(() => document.querySelector('.nb-title')?.focus(), 80);
}

function templatePicker(rerender) {
  const dlg = sheet('Nova anotação', h('div', { class: 'nb-templates' }, TEMPLATES.map((t) => h('button', { type: 'button', class: 'nb-template', onclick: () => { dlg.close(); create(rerender, { titulo: t.id === 'blank' ? '' : t.nome, icone: t.id === 'blank' ? '' : t.icone, blocos: t.make() }); } },
    h('span', { class: 'nb-template-ico' }, t.icone), h('strong', {}, t.nome), h('small', { class: 'muted' }, t.desc)))));
}

async function importFiles(files, rerender) {
  let last = null; let n = 0;
  for (const f of files) {
    if (f.size > 400000) { toast(`“${f.name}” é grande demais (limite de 400 KB).`); continue; }
    let text = await f.text();
    let titulo = f.name.replace(/\.(md|markdown|txt)$/i, '');
    const m = text.match(/^\s*#\s+(.+)\n/);
    if (m) { titulo = m[1].trim(); text = text.replace(m[0], ''); }
    const blocos = mdToBlocks(text);
    last = store.save('nota', { titulo, icone: '', capa: '', pasta: filter.kind === 'folder' ? filter.value : '', tags: [], fixada: false, arquivada: false, blocos, texto: plainMirror(blocos), editadoEm: Date.now() });
    n += 1;
  }
  if (last) { selId = last; rerender(); toast(n === 1 ? 'Arquivo importado.' : `${n} arquivos importados.`); }
}

let forced = false;
export function render(root) {
  if (busy) { queueMicrotask(() => render(root)); return; }
  // Atualizações vindas do salvamento/sincronização só refazem a lista: o editor aberto não é recriado.
  const soft = !forced && !!editor && editor.el.isConnected && editor.noteId === selId && !!store.get(selId);
  forced = false;
  busy = true;
  try {
    if (!soft) { editor?.flush(); editor?.destroy(); editor = null; }
    draw(root, soft);
  } finally { busy = false; }
}

function draw(root, soft) {
  const rerender = () => { forced = true; render(root); };
  const all = notes();
  const current = selId ? all.find((n) => n.id === selId) : null;
  if (selId && !current) selId = null;

  const live = all.filter((n) => !n.arquivada);
  const folders = [...new Set(live.map((n) => n.pasta).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
  const tags = [...new Set(live.flatMap((n) => n.tags || []))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
  const q = norm(query.trim());

  let pool = filter.kind === 'arch' ? all.filter((n) => n.arquivada) : live;
  if (filter.kind === 'pin') pool = pool.filter((n) => n.fixada);
  if (filter.kind === 'folder') pool = pool.filter((n) => n.pasta === filter.value);
  if (filter.kind === 'tag') pool = pool.filter((n) => (n.tags || []).includes(filter.value));
  if (q) pool = pool.filter((n) => norm(n.titulo).includes(q) || norm(n.texto).includes(q) || norm(n.pasta).includes(q) || (n.tags || []).some((t) => norm(t).includes(q)));
  const cmp = sort === 'title' ? (a, b) => titleOf(a).localeCompare(titleOf(b), 'pt-BR') : (a, b) => stamp(b) - stamp(a);
  pool = pool.slice().sort(cmp);
  const pinned = q || filter.kind !== 'all' ? [] : pool.filter((n) => n.fixada);
  const rest = pinned.length ? pool.filter((n) => !n.fixada) : pool;

  const search = h('input', { type: 'search', class: 'nt-search', value: query, placeholder: 'Buscar anotações', 'aria-label': 'Buscar', 'data-nodraft': '' });
  search.addEventListener('input', () => {
    query = search.value; const pos = search.selectionStart;
    render(root);
    const s = document.querySelector('.nt-search'); s?.focus(); s?.setSelectionRange(pos, pos);
  });
  const file = h('input', { type: 'file', accept: '.md,.markdown,.txt,text/markdown,text/plain', multiple: true, class: 'visually-hidden', 'data-nodraft': '' });
  file.addEventListener('change', () => importFiles([...file.files], rerender));

  const chip = (label, kind, value = '', count) => {
    const on = filter.kind === kind && filter.value === value;
    return h('button', { type: 'button', class: 'tr-day nt-chip' + (on ? ' on' : ''), onclick: () => { filter = { kind, value }; if (selId && !(current && matches(current))) selId = null; rerender(); } }, label, count != null ? h('small', {}, String(count)) : null);
  };
  const matches = () => true;

  const card = (n) => {
    const td = todoInfo(n);
    return h('li', {}, h('button', { type: 'button', class: 'nt-item' + (n.id === selId ? ' on' : ''), onclick: () => { selId = n.id; rerender(); } },
      n.capa ? h('span', { class: 'nt-item-cover', style: 'background:' + coverCss(n.capa) }) : null,
      h('span', { class: 'nt-item-row' }, h('span', { class: 'nt-item-ico' }, n.icone || '📝'),
        h('span', { class: 'nt-item-body' }, h('strong', {}, titleOf(n)), h('span', { class: 'nt-snippet' }, (n.texto || '').replace(/\s+/g, ' ').slice(0, 100) || 'Vazia')),
        n.fixada ? h('span', { class: 'nt-pin', title: 'Fixada' }, '★') : null),
      h('span', { class: 'nt-item-foot' },
        ...(n.tags || []).slice(0, 2).map((t) => h('span', { class: 'tr-chip' }, '#' + t)),
        td ? h('span', { class: 'nt-prog', title: `${td.done}/${td.total} tarefas` }, h('i', { style: `width:${Math.round(td.done / td.total * 100)}%` })) : null,
        h('small', { class: 'muted nt-when' }, [n.pasta, when(stamp(n))].filter(Boolean).join(' · ')))));
  };

  const sortSel = h('select', { 'aria-label': 'Ordenar', value: sort }, [['recent', 'Mais recentes'], ['title', 'Título (A–Z)']].map(([v, l]) => h('option', { value: v }, l)));
  sortSel.addEventListener('change', () => { sort = sortSel.value; rerender(); });

  const list = h('aside', { class: 'nt-list' },
    h('div', { class: 'nt-list-head' }, search, btn('＋ Nova', () => templatePicker(rerender), 'btn primary small')),
    h('div', { class: 'nt-chips' },
      chip('Todas', 'all', '', live.length),
      live.some((n) => n.fixada) ? chip('★ Fixadas', 'pin', '', live.filter((n) => n.fixada).length) : null,
      ...folders.map((f) => chip('📁 ' + f, 'folder', f, live.filter((n) => n.pasta === f).length)),
      ...tags.map((t) => chip('#' + t, 'tag', t)),
      all.some((n) => n.arquivada) ? chip('Arquivo', 'arch', '', all.filter((n) => n.arquivada).length) : null),
    h('div', { class: 'nt-tools' }, sortSel, btn('⭱ Importar .md', () => file.click(), 'btn small ghost'), file),
    pool.length
      ? h('div', { class: 'nt-groups' },
          pinned.length ? [h('h3', { class: 'nt-group' }, 'Fixadas'), h('ul', { class: 'nt-items' }, pinned.map(card))] : null,
          rest.length ? [pinned.length ? h('h3', { class: 'nt-group' }, 'Outras') : null, h('ul', { class: 'nt-items' }, rest.map(card))] : null)
      : empty(q ? 'Nada encontrado.' : filter.kind === 'arch' ? 'O arquivo está vazio.' : 'Você ainda não tem anotações.', q || filter.kind === 'arch' ? null : btn('Criar anotação', () => templatePicker(rerender), 'btn primary')));

  if (soft) {
    const old = root.querySelector('.nt-list');
    if (old) { old.replaceWith(list); return; }
  }
  let pane;
  if (current) {
    editor = createEditor(current, {
      rerender,
      close: () => { selId = null; rerender(); },
      remove: () => { store.remove(current.id); selId = null; rerender(); toast('Anotação apagada.'); },
      duplicate: (data) => { const { id: _i, ...clean } = data; selId = store.save('nota', { ...clean, texto: plainMirror(clean.blocos), fixada: false, editadoEm: Date.now() }); rerender(); toast('Anotação duplicada.'); },
      folders: () => folders, tags: () => tags,
    });
    pane = editor.el;
  } else {
    pane = h('section', { class: 'nb-page nb-empty' }, h('p', { class: 'nb-empty-ico' }, '📝'), h('p', { class: 'muted' }, 'Escolha uma anotação ou comece uma nova.'), btn('Nova anotação', () => templatePicker(rerender), 'btn primary'));
  }

  mount(root,
    h('header', { class: 'page-head row-head' }, h('div', {}, h('h1', {}, 'Anotações', info('Digite “/” num bloco para escolher o tipo (título, tarefa, lista, citação, código…). Atalhos: “# ” título, “- ” lista, “[] ” tarefa, “> ” citação, “---” divisor. Arraste pela alça ⠿ para reordenar. Tab e Shift+Tab mudam o recuo. Salva sozinho e sincroniza com o celular.')))),
    h('div', { class: 'nt-layout' + (current ? ' has-note' : '') }, list, pane));
  if (editor?.isNew) setTimeout(() => editor?.focusTitle(), 60);
}

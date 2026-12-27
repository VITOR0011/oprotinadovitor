import { h, mount, empty, toast, info } from '../ui.js';
import * as store from '../store.js';

const MAX = 90000;
let selId = null;      // anotação aberta
let query = '';
let folder = '';       // '' = todas
let reading = false;

const notes = () => store.list('nota');
const titleOf = (n) => (n.titulo || '').trim() || (n.texto || '').split('\n').find((l) => l.trim())?.replace(/^[#\-\s[\]x]+/i, '').slice(0, 60) || 'Sem título';
const when = (t) => {
  if (!t) return '';
  const d = new Date(t); const now = new Date();
  const same = d.toDateString() === now.toDateString();
  return same ? d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : d.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' });
};
const btn = (label, onclick, cls = 'btn small', extra = {}) => h('button', { type: 'button', class: cls, onclick, ...extra }, label);

// ---- leitura: títulos, listas, checklist clicável, **negrito** e links https
function inline(text) {
  const out = [];
  const re = /(\*\*[^*]+\*\*|https?:\/\/[^\s<>)]+)/g;
  let last = 0; let m;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const tok = m[0];
    if (tok.startsWith('**')) out.push(h('strong', {}, tok.slice(2, -2)));
    else out.push(h('a', { href: tok, target: '_blank', rel: 'noopener noreferrer' }, tok));
    last = m.index + tok.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}
function reader(note) {
  const lines = (note.texto || '').split('\n');
  const toggle = (idx) => {
    const l = lines.slice();
    l[idx] = /\[x\]/i.test(l[idx]) ? l[idx].replace(/\[x\]/i, '[ ]') : l[idx].replace('[ ]', '[x]');
    store.patch(note.id, { texto: l.join('\n'), editadoEm: Date.now() });
  };
  return h('div', { class: 'nt-read' }, lines.map((l, idx) => {
    let m;
    if ((m = l.match(/^(#{1,3})\s+(.*)/))) return h('h' + (m[1].length + 1), {}, inline(m[2]));
    if ((m = l.match(/^\s*[-*]\s+\[( |x|X)\]\s?(.*)/))) {
      const on = m[1].toLowerCase() === 'x';
      return h('label', { class: 'nt-check' + (on ? ' on' : '') }, h('input', { type: 'checkbox', checked: on, onchange: () => toggle(idx) }), h('span', {}, inline(m[2])));
    }
    if ((m = l.match(/^\s*[-*]\s+(.*)/))) return h('p', { class: 'nt-li' }, '• ', inline(m[1]));
    if (!l.trim()) return h('div', { class: 'nt-gap' });
    return h('p', {}, inline(l));
  }));
}

function editor(note, rerender) {
  let timer = null;
  const title = h('input', { type: 'text', class: 'nt-title', value: note.titulo || '', placeholder: 'Título', maxlength: 120, 'aria-label': 'Título', 'data-nodraft': '' });
  const body = h('textarea', { class: 'nt-body', placeholder: 'Escreva aqui. Use "- [ ] " para criar uma lista de tarefas.', maxlength: MAX, 'aria-label': 'Texto da anotação', 'data-nodraft': '' }, note.texto || '');
  const folderIn = h('input', { type: 'text', class: 'nt-folder', value: note.pasta || '', placeholder: 'Pasta (opcional)', maxlength: 40, list: 'nt-folders', 'aria-label': 'Pasta', 'data-nodraft': '' });
  const status = h('span', { class: 'muted small-text nt-status' }, note.editadoEm ? 'Salvo ' + when(note.editadoEm) : '');
  const save = () => {
    clearTimeout(timer); timer = null;
    store.patch(note.id, { titulo: title.value, texto: body.value, pasta: folderIn.value.trim(), editadoEm: Date.now() });
    status.textContent = 'Salvo agora';
  };
  const queue = () => { status.textContent = 'Salvando…'; clearTimeout(timer); timer = setTimeout(save, 600); };
  [title, body, folderIn].forEach((e) => e.addEventListener('input', queue));
  [title, body, folderIn].forEach((e) => e.addEventListener('blur', () => setTimeout(() => { if (timer) save(); }, 0)));
  const addList = () => {
    const pos = body.selectionStart ?? body.value.length;
    const before = body.value.slice(0, pos); const after = body.value.slice(pos);
    const lead = before && !before.endsWith('\n') ? '\n' : '';
    body.value = before + lead + '- [ ] ' + after;
    body.focus(); body.selectionStart = body.selectionEnd = (before + lead + '- [ ] ').length;
    queue();
  };
  const folders = [...new Set(notes().map((n) => n.pasta).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
  return h('section', { class: 'nt-editor' },
    h('div', { class: 'nt-editor-bar' },
      btn('‹ Anotações', () => { if (timer) save(); selId = null; reading = false; rerender(); }, 'btn small ghost nt-back'),
      h('span', { class: 'grow' }), status,
      btn(note.fixada ? '★ Fixada' : '☆ Fixar', () => { if (timer) save(); store.patch(note.id, { fixada: !note.fixada }); }, 'btn small'),
      btn(reading ? 'Editar' : 'Ler', () => { if (timer) save(); reading = !reading; rerender(); }, 'btn small'),
      btn('Apagar', () => { if (confirm('Apagar esta anotação?')) { clearTimeout(timer); timer = null; store.remove(note.id); selId = null; rerender(); toast('Anotação apagada.'); } }, 'btn small danger')),
    reading
      ? [h('h1', { class: 'nt-read-title' }, titleOf(note)), note.pasta ? h('span', { class: 'tr-chip' }, note.pasta) : null, reader(note)]
      : [title, h('div', { class: 'nt-meta' }, folderIn, btn('☑ Lista', addList, 'btn small ghost')), h('datalist', { id: 'nt-folders' }, folders.map((f) => h('option', { value: f }))), body]);
}

export function render(root) {
  const rerender = () => render(root);
  const all = notes();
  const current = selId ? all.find((n) => n.id === selId) : null;
  if (selId && !current) selId = null;

  const folders = [...new Set(all.map((n) => n.pasta).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
  const q = query.trim().toLowerCase();
  const shown = all
    .filter((n) => !folder || n.pasta === folder)
    .filter((n) => !q || (n.titulo || '').toLowerCase().includes(q) || (n.texto || '').toLowerCase().includes(q) || (n.pasta || '').toLowerCase().includes(q))
    .sort((a, b) => (b.fixada ? 1 : 0) - (a.fixada ? 1 : 0) || (b.editadoEm || b.updatedAt || 0) - (a.editadoEm || a.updatedAt || 0));

  const create = () => {
    selId = store.save('nota', { titulo: '', texto: '', pasta: folder, fixada: false, editadoEm: Date.now() });
    reading = false; rerender();
    setTimeout(() => document.querySelector('.nt-title')?.focus(), 60);
  };

  const search = h('input', { type: 'search', class: 'nt-search', value: query, placeholder: 'Buscar nas anotações', 'aria-label': 'Buscar', 'data-nodraft': '' });
  search.addEventListener('input', () => {
    query = search.value;
    const pos = search.selectionStart;
    rerender();
    const s = document.querySelector('.nt-search'); s?.focus(); s?.setSelectionRange(pos, pos);
  });

  const list = h('aside', { class: 'nt-list' },
    h('div', { class: 'nt-list-head' }, search, btn('＋ Nova', create, 'btn primary small')),
    folders.length ? h('div', { class: 'nt-folders' }, [h('button', { type: 'button', class: 'tr-day' + (!folder ? ' on' : ''), onclick: () => { folder = ''; rerender(); } }, 'Todas'), ...folders.map((f) => h('button', { type: 'button', class: 'tr-day' + (folder === f ? ' on' : ''), onclick: () => { folder = f; rerender(); } }, f))]) : null,
    shown.length
      ? h('ul', { class: 'nt-items' }, shown.map((n) => h('li', {}, h('button', { type: 'button', class: 'nt-item' + (n.id === selId ? ' on' : ''), onclick: () => { selId = n.id; reading = false; rerender(); } },
          h('strong', {}, (n.fixada ? '★ ' : '') + titleOf(n)),
          h('span', { class: 'nt-snippet' }, (n.texto || '').replace(/\s+/g, ' ').slice(0, 90) || 'Vazia'),
          h('small', { class: 'muted' }, [n.pasta, when(n.editadoEm || n.updatedAt)].filter(Boolean).join(' · '))))))
      : empty(q ? 'Nada encontrado.' : 'Você ainda não tem anotações.', q ? null : btn('Criar anotação', create, 'btn primary')));

  mount(root,
    h('header', { class: 'page-head row-head' }, h('div', {}, h('h1', {}, 'Anotações', info('Escreva livremente, organize em pastas e fixe as importantes. Salva sozinho e sincroniza com o celular. Na leitura, "# Título", "- item", "- [ ] tarefa" e **negrito** viram formatação.')))),
    h('div', { class: 'nt-layout' + (current ? ' has-note' : '') },
      list,
      current ? editor(current, rerender) : h('section', { class: 'nt-editor nt-empty' }, h('p', { class: 'muted' }, 'Escolha uma anotação ou crie uma nova.'))));
}

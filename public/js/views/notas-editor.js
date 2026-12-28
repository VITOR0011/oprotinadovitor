// Editor de anotações em blocos (estilo Notion): comandos com "/", atalhos de Markdown,
// formatação, listas, tarefas, arrastar para reordenar, salvamento automático.
import { h, toast, sortable, dragHandle } from '../ui.js';
import * as store from '../store.js';
import {
  uid, esc, TYPES, COVERS, coverCss, EMOJIS, sanitize, richNodes, plainOf, safeHref,
  mdToBlocks, blocksToMd, plainMirror,
} from './notas-lib.js';

const LISTY = ['ul', 'ol', 'todo'];
const PH = { p: 'Digite “/” para ver os comandos', h1: 'Título 1', h2: 'Título 2', h3: 'Título 3', todo: 'Tarefa', ul: 'Item da lista', ol: 'Item da lista', quote: 'Citação', callout: 'Escreva um destaque', code: 'Código' };
const SHORT = [
  [/^#\s$/, 'h1'], [/^##\s$/, 'h2'], [/^###\s$/, 'h3'], [/^[-*]\s$/, 'ul'], [/^1[.)]\s$/, 'ol'],
  [/^(\[\]|\[ \])\s$/, 'todo'], [/^>\s$/, 'quote'], [/^```$/, 'code'],
];
const norm = (s) => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const btn = (label, onclick, cls = 'btn small', extra = {}) => h('button', { type: 'button', class: cls, onclick, ...extra }, label);
const todayBr = () => new Date().toLocaleDateString('pt-BR');

function sheet(title, ...kids) {
  const dlg = h('dialog', { class: 'sheet nb-sheet' }, h('h2', {}, title), ...kids);
  dlg.addEventListener('close', () => dlg.remove());
  dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
  (document.querySelector('dialog[open]') || document.body).append(dlg);
  dlg.showModal();
  return dlg;
}

function textOffsetCaret(el, n) {
  const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  let acc = 0; let node;
  const r = document.createRange();
  while ((node = w.nextNode())) {
    const len = node.nodeValue.length;
    if (acc + len >= n) { r.setStart(node, n - acc); r.collapse(true); return r; }
    acc += len;
  }
  r.selectNodeContents(el); r.collapse(false);
  return r;
}
function setCaret(el, where) {
  el.focus();
  const sel = getSelection();
  const r = typeof where === 'number' ? textOffsetCaret(el, where) : (() => { const x = document.createRange(); x.selectNodeContents(el); x.collapse(where === 'start'); return x; })();
  sel.removeAllRanges(); sel.addRange(r);
}
function caretRange() { const s = getSelection(); return s && s.rangeCount ? s.getRangeAt(0) : null; }
function caretAtEdge(el, edge) {
  const r = caretRange();
  if (!r || !r.collapsed || !el.contains(r.startContainer)) return false;
  const probe = r.cloneRange();
  probe.selectNodeContents(el);
  if (edge === 'start') probe.setEnd(r.startContainer, r.startOffset); else probe.setStart(r.startContainer, r.startOffset);
  return probe.toString().length === 0 && !probe.cloneContents().querySelector?.('br,img');
}
function caretRect(el) {
  const r = caretRange();
  if (!r) return null;
  const c = r.cloneRange(); c.collapse(true);
  const rects = c.getClientRects();
  return rects[0] || (c.startContainer.nodeType === 1 ? c.startContainer.getBoundingClientRect() : null);
}
function onEdgeLine(el, edge) {
  const rect = caretRect(el);
  if (!rect || (rect.width === 0 && rect.height === 0 && !el.textContent)) return true;
  const box = el.getBoundingClientRect();
  const cs = getComputedStyle(el);
  const lh = parseFloat(cs.lineHeight) || 22;
  return edge === 'start' ? rect.top - box.top - (parseFloat(cs.paddingTop) || 0) < lh * 0.8 : box.bottom - rect.bottom - (parseFloat(cs.paddingBottom) || 0) < lh * 0.8;
}

export function createEditor(note, ctx) {
  const initial = Array.isArray(note.blocos) && note.blocos.length ? note.blocos.map((b) => ({ ...b })) : mdToBlocks(note.texto || '');
  const S = {
    titulo: note.titulo || '', icone: note.icone || '', capa: note.capa || '', pasta: note.pasta || '',
    tags: [...(note.tags || [])], fixada: !!note.fixada, arquivada: !!note.arquivada,
  };
  let blocks = initial;
  const rows = new Map();
  let cur = blocks[0]?.id;
  let dirty = false; let timer = null; let warned = false;

  // ---------- salvar ----------
  const status = h('span', { class: 'muted small-text nb-status' }, note.editadoEm ? 'Salvo' : '');
  const stats = h('span', { class: 'muted small-text' });
  const outline = h('nav', { class: 'nb-outline', 'aria-label': 'Índice da anotação' });
  const cleanBlocks = () => blocks.map((b) => {
    const o = { id: b.id, t: b.t };
    if (b.t !== 'hr') o.x = b.x || '';
    if (b.t === 'todo') o.c = !!b.c;
    if (LISTY.includes(b.t) && b.i) o.i = b.i;
    return o;
  });
  function refreshInfo() {
    const text = plainMirror(blocks);
    const words = (text.match(/\S+/g) || []).length;
    const todos = blocks.filter((b) => b.t === 'todo');
    const done = todos.filter((b) => b.c).length;
    stats.textContent = [`${words} palavra${words === 1 ? '' : 's'}`, words > 150 ? `${Math.max(1, Math.round(words / 200))} min de leitura` : '', todos.length ? `${done}/${todos.length} tarefas` : ''].filter(Boolean).join(' · ');
    const heads = blocks.filter((b) => ['h1', 'h2', 'h3'].includes(b.t) && plainOf(b.x).trim());
    outline.replaceChildren(...(heads.length > 1 ? [h('strong', {}, 'Índice'), ...heads.map((b) => h('button', { type: 'button', class: 'nb-out nb-out-' + b.t, onclick: () => rows.get(b.id)?.row.scrollIntoView({ behavior: 'smooth', block: 'start' }) }, plainOf(b.x).trim().slice(0, 50)))] : []));
  }
  function save() {
    clearTimeout(timer); timer = null;
    if (!dirty) return;
    dirty = false;
    const data = {
      titulo: S.titulo, icone: S.icone, capa: S.capa, pasta: S.pasta, tags: S.tags, fixada: S.fixada, arquivada: S.arquivada,
      blocos: cleanBlocks(), texto: plainMirror(blocks), editadoEm: Date.now(),
    };
    if (JSON.stringify(data).length > 105000 && !warned) { warned = true; toast('Esta anotação ficou grande demais para sincronizar. Divida em duas.'); }
    store.patch(note.id, data);
    status.textContent = 'Salvo agora';
  }
  // ---------- desfazer / refazer (histórico próprio, pois o do navegador não acompanha os blocos) ----------
  const snapJson = () => JSON.stringify(cleanBlocks());
  const sigOf = (j) => JSON.parse(j).map((b) => b.id + b.t + (b.i || 0) + (b.c ? 1 : 0)).join('|');
  let undoStack = []; let redoStack = []; let lastSnap = null; let lastPushAt = 0;
  function recordUndo() {
    if (restoring) return;
    const now = snapJson();
    if (lastSnap === null) { lastSnap = now; return; }
    if (now === lastSnap) return;
    const t = Date.now();
    if (t - lastPushAt > 900 || sigOf(now) !== sigOf(lastSnap)) { undoStack.push(lastSnap); if (undoStack.length > 100) undoStack.shift(); }
    lastPushAt = t; lastSnap = now; redoStack = [];
  }
  let restoring = false;
  function restore(json) {
    restoring = true;
    const prevCur = cur;
    blocks = JSON.parse(json).map((b) => ({ ...b }));
    if (!blocks.length) blocks = [{ id: uid(), t: 'p', x: '' }];
    rows.clear();
    [...container.querySelectorAll('.nb-row')].forEach((r) => r.remove());
    blocks.forEach((b) => menu.before(buildRow(b)));
    renumber(); dirty = true; status.textContent = 'Salvando…'; clearTimeout(timer); timer = setTimeout(save, 1500); refreshSoon();
    const target = byId(prevCur) || blocks[0];
    setCaret(rows.get(target.id).text, 'end');
    restoring = false;
  }
  function undo() { if (!undoStack.length) return; redoStack.push(lastSnap); lastSnap = undoStack.pop(); lastPushAt = 0; restore(lastSnap); }
  function redo() { if (!redoStack.length) return; undoStack.push(lastSnap); lastSnap = redoStack.pop(); lastPushAt = 0; restore(lastSnap); }
  const touch = () => { dirty = true; status.textContent = 'Salvando…'; clearTimeout(timer); timer = setTimeout(save, 1500); refreshSoon(); recordUndo(); };
  let infoTimer = null;
  const refreshSoon = () => { clearTimeout(infoTimer); infoTimer = setTimeout(refreshInfo, 400); };

  // ---------- blocos ----------
  const container = h('div', { class: 'nb-blocks' });
  const byId = (id) => blocks.find((b) => b.id === id);
  const read = (b, el) => (b.t === 'code' ? esc(plainOf(sanitize(el))) : sanitize(el));

  function paintRow(b) {
    const { row, marker, text } = rows.get(b.id);
    row.dataset.t = b.t; row.dataset.i = String(b.i || 0);
    row.classList.toggle('is-done', b.t === 'todo' && !!b.c);
    text.setAttribute('contenteditable', b.t === 'hr' ? 'false' : 'true');
    text.dataset.ph = PH[b.t] || '';
    marker.replaceChildren();
    if (b.t === 'todo') {
      marker.append(h('button', { type: 'button', class: 'nb-check' + (b.c ? ' on' : ''), role: 'checkbox', 'aria-checked': String(!!b.c), 'aria-label': 'Marcar tarefa', onclick: (e) => { b.c = !b.c; e.currentTarget.classList.toggle('on', b.c); e.currentTarget.setAttribute('aria-checked', String(b.c)); row.classList.toggle('is-done', b.c); touch(); } }));
    } else if (b.t === 'ul') marker.textContent = b.i % 2 ? '◦' : '•';
    else if (b.t === 'callout') marker.textContent = '💡';
    else if (b.t === 'hr') marker.append(h('hr'));
  }
  function renumber() {
    const cnt = [0, 0, 0, 0];
    blocks.forEach((b) => {
      if (b.t === 'ol') {
        const i = b.i || 0; cnt[i] += 1; for (let k = i + 1; k < 4; k++) cnt[k] = 0;
        rows.get(b.id).marker.textContent = cnt[i] + '.';
      } else if (!['ul', 'todo'].includes(b.t)) cnt.fill(0);
    });
  }
  function buildRow(b) {
    const row = h('div', { class: 'nb-row', 'data-sort-item': '', 'data-sort-id': b.id });
    const gutter = h('div', { class: 'nb-gutter' },
      h('button', { type: 'button', class: 'nb-add', title: 'Adicionar bloco abaixo', 'aria-label': 'Adicionar bloco abaixo', onclick: () => addAfter(b.id) }, '＋'),
      dragHandle('Arrastar bloco'));
    const marker = h('div', { class: 'nb-marker' });
    const text = h('div', { class: 'nb-text', contenteditable: 'true', role: 'textbox', 'aria-multiline': 'true', 'data-id': b.id, 'data-nodraft': '' });
    row.append(gutter, marker, text);
    rows.set(b.id, { row, marker, text });
    if (b.t !== 'hr') text.replaceChildren(richNodes(b.x));
    paintRow(b);
    hook(b, text);
    return row;
  }
  function insertAfter(id, nb) {
    const idx = blocks.findIndex((b) => b.id === id);
    blocks.splice(idx + 1, 0, nb);
    const r = buildRow(nb);
    (rows.get(id)?.row || container.lastChild)?.after(r);
    renumber(); touch();
    return nb;
  }
  function addAfter(id, t = 'p') {
    const nb = insertAfter(id, { id: uid(), t, x: '', ...(t === 'todo' ? { c: false } : {}) });
    setCaret(rows.get(nb.id).text, 'start');
  }
  function removeBlock(id) {
    const i = blocks.findIndex((b) => b.id === id);
    if (i < 0) return;
    blocks.splice(i, 1);
    rows.get(id)?.row.remove(); rows.delete(id);
    if (!blocks.length) { const nb = { id: uid(), t: 'p', x: '' }; blocks.push(nb); menu.before(buildRow(nb)); }
    renumber(); touch();
  }
  function changeType(b, t) {
    b.t = t;
    if (t === 'todo') b.c = !!b.c;
    if (!LISTY.includes(t)) b.i = 0;
    paintRow(b); renumber(); touch(); syncToolbar();
    if (t === 'hr') { addAfter(b.id, 'p'); return; }
    setCaret(rows.get(b.id).text, 'end');
  }
  function mergeInto(prev, curB) {
    const el = rows.get(prev.id).text;
    const len = el.textContent.length;
    prev.x = prev.t === 'code' ? prev.x + esc(plainOf(curB.x)) : (prev.x || '') + (curB.x || '');
    el.replaceChildren(richNodes(prev.x));
    removeBlock(curB.id);
    setCaret(el, len);
  }
  function splitBlock(b, el) {
    const r = caretRange();
    if (r && !r.collapsed) r.deleteContents();
    const rr = caretRange();
    const tail = document.createRange(); tail.selectNodeContents(el); tail.setStart(rr.endContainer, rr.endOffset);
    const tmp = document.createElement('div'); tmp.append(tail.extractContents());
    const rest = sanitize(tmp);
    b.x = read(b, el);
    const keep = LISTY.includes(b.t);
    const nb = insertAfter(b.id, { id: uid(), t: keep ? b.t : 'p', x: rest, ...(b.t === 'todo' ? { c: false } : {}), ...(keep && b.i ? { i: b.i } : {}) });
    setCaret(rows.get(nb.id).text, 'start');
  }

  // ---------- menu "/" ----------
  const menu = h('div', { class: 'nb-menu', role: 'listbox', hidden: true });
  const M = { open: false, items: [], sel: 0, bid: null };
  const EXTRA = [{ t: 'date', label: 'Data de hoje', kw: 'data hoje dia', ico: '📅' }];
  function openMenu(b, q) {
    const nq = norm(q);
    const items = [...TYPES, ...EXTRA].filter((x) => !nq || norm(x.label).includes(nq) || x.kw.includes(nq));
    if (!items.length) return closeMenu();
    M.open = true; M.items = items; M.bid = b.id; M.sel = Math.min(M.sel, items.length - 1);
    const { row } = rows.get(b.id);
    menu.hidden = false;
    menu.style.top = row.offsetTop + row.offsetHeight + 4 + 'px';
    menu.replaceChildren(...items.map((x, n) => h('button', { type: 'button', role: 'option', class: 'nb-menu-item' + (n === M.sel ? ' on' : ''), onmousedown: (e) => { e.preventDefault(); M.sel = n; pick(); } }, h('span', { class: 'nb-menu-ico' }, x.ico), h('span', {}, x.label))));
    menu.querySelector('.on')?.scrollIntoView({ block: 'nearest' });
  }
  function closeMenu() { M.open = false; M.sel = 0; menu.hidden = true; }
  function pick() {
    const item = M.items[M.sel]; const b = byId(M.bid);
    closeMenu();
    if (!item || !b) return;
    const el = rows.get(b.id).text;
    el.replaceChildren(); b.x = '';
    if (item.t === 'date') { el.append(document.createTextNode(todayBr())); b.x = esc(todayBr()); setCaret(el, 'end'); touch(); return; }
    changeType(b, item.t);
  }

  // ---------- eventos do bloco ----------
  function hook(b, el) {
    el.addEventListener('focus', () => { cur = b.id; syncToolbar(); });
    el.addEventListener('blur', () => setTimeout(() => { closeMenu(); if (dirty) save(); }, 0));
    el.addEventListener('input', () => {
      const raw = el.textContent.replace(/\u00a0/g, ' ');
      if (raw === '' && el.firstChild) el.replaceChildren();
      if (b.t === 'p') {
        const hit = SHORT.find(([re]) => re.test(raw));
        if (hit) { el.replaceChildren(); b.x = ''; changeType(b, hit[1]); return; }
      }
      if (raw.startsWith('/') && b.t !== 'code') openMenu(b, raw.slice(1)); else closeMenu();
      b.x = read(b, el);
      touch();
    });
    el.addEventListener('paste', (e) => onPaste(e, b, el));
    el.addEventListener('keydown', (e) => onKey(e, b, el));
  }
  function onPaste(e, b, el) {
    e.preventDefault();
    const text = (e.clipboardData || window.clipboardData)?.getData('text/plain') || '';
    if (!text) return;
    const r = caretRange();
    if (/^https?:\/\/\S+$/.test(text.trim()) && r && !r.collapsed && safeHref(text.trim())) { document.execCommand('createLink', false, text.trim()); return; }
    const lines = text.replace(/\r/g, '').split('\n');
    if (lines.length === 1 || b.t === 'code') { document.execCommand('insertText', false, text); return; }
    const first = lines.shift();
    if (first) document.execCommand('insertText', false, first);
    const rest = lines.join('\n');
    if (!rest.trim()) return;
    let after = b.id;
    mdToBlocks(rest).forEach((nb) => { insertAfter(after, nb); after = nb.id; });
    setCaret(rows.get(after).text, 'end');
  }
  function onKey(e, b, el) {
    const idx = blocks.indexOf(b);
    if (M.open) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); M.sel = (M.sel + (e.key === 'ArrowDown' ? 1 : -1) + M.items.length) % M.items.length; openMenu(b, el.textContent.slice(1)); return; }
      if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); pick(); return; }
      if (e.key === 'Escape') { e.preventDefault(); closeMenu(); return; }
    }
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === 'z' && !e.shiftKey) { e.preventDefault(); undo(); return; }
    if (mod && ((e.key.toLowerCase() === 'z' && e.shiftKey) || e.key.toLowerCase() === 'y')) { e.preventDefault(); redo(); return; }
    if (mod && !e.shiftKey && e.key.toLowerCase() === 'k') { e.preventDefault(); linkDialog(); return; }
    if (mod && !e.shiftKey && e.key.toLowerCase() === 'e') { e.preventDefault(); wrap('code'); return; }
    if (mod && e.shiftKey && e.key.toLowerCase() === 'h') { e.preventDefault(); wrap('mark'); return; }
    if (e.isComposing) return;
    if (e.key === 'Enter') {
      e.preventDefault();
      if (e.shiftKey) { document.execCommand('insertLineBreak'); return; }
      if (b.t === 'code') { if (mod) addAfter(b.id, 'p'); else document.execCommand('insertLineBreak'); return; }
      const plain = el.textContent.trim();
      if (plain === '---' && b.t === 'p') { el.replaceChildren(); b.x = ''; changeType(b, 'hr'); return; }
      if (!plain && [...LISTY, 'quote', 'callout'].includes(b.t)) { b.x = ''; changeType(b, 'p'); return; }
      splitBlock(b, el);
      return;
    }
    if (e.key === 'Backspace' && caretAtEdge(el, 'start')) {
      if (b.t !== 'p') { e.preventDefault(); if (LISTY.includes(b.t) && b.i) { b.i -= 1; paintRow(b); renumber(); touch(); } else changeType(b, 'p'); return; }
      if (idx === 0) return;
      e.preventDefault();
      const prev = blocks[idx - 1];
      if (prev.t === 'hr') removeBlock(prev.id); else mergeInto(prev, b);
      return;
    }
    if (e.key === 'Delete' && caretAtEdge(el, 'end') && blocks[idx + 1] && !['hr', 'code'].includes(blocks[idx + 1].t) && b.t !== 'code') {
      e.preventDefault(); mergeInto(b, blocks[idx + 1]); return;
    }
    if (e.key === 'Tab' && LISTY.includes(b.t)) {
      e.preventDefault();
      const n = Math.min(3, Math.max(0, (b.i || 0) + (e.shiftKey ? -1 : 1)));
      if (n !== (b.i || 0)) { b.i = n; paintRow(b); renumber(); touch(); }
      return;
    }
    if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && !e.shiftKey && !mod && !e.altKey) {
      const up = e.key === 'ArrowUp';
      if (!onEdgeLine(el, up ? 'start' : 'end')) return;
      let j = idx + (up ? -1 : 1);
      while (blocks[j] && blocks[j].t === 'hr') j += up ? -1 : 1;
      if (blocks[j]) { e.preventDefault(); setCaret(rows.get(blocks[j].id).text, up ? 'end' : 'start'); }
      else if (up) { e.preventDefault(); titleIn.focus(); }
    }
  }

  // ---------- formatação ----------
  const tb = {};
  const typeSel = h('select', { class: 'nb-type', 'aria-label': 'Tipo do bloco' }, TYPES.map((x) => h('option', { value: x.t }, x.label)));
  typeSel.addEventListener('change', () => { const b = byId(cur); if (b) changeType(b, typeSel.value); });
  function ensureFocus() {
    const a = document.activeElement;
    if (!(a && a.classList?.contains('nb-text'))) { const e = rows.get(cur)?.text; if (e) e.focus(); }
  }
  function syncBlock() { const b = byId(cur); const el = rows.get(cur)?.text; if (b && el) { b.x = read(b, el); touch(); } }
  function fmt(cmd) { ensureFocus(); document.execCommand(cmd); syncBlock(); syncToolbar(); }
  function wrap(tag) {
    ensureFocus();
    const r = caretRange(); const el = rows.get(cur)?.text;
    if (!r || !el || !el.contains(r.commonAncestorContainer)) return;
    const up = (n) => { while (n && n !== el) { if (n.nodeType === 1 && n.tagName.toLowerCase() === tag) return n; n = n.parentNode; } return null; };
    const hit = up(r.commonAncestorContainer);
    if (hit) { hit.replaceWith(...hit.childNodes); el.normalize(); }
    else if (!r.collapsed) {
      const w = document.createElement(tag);
      w.append(r.extractContents()); r.insertNode(w);
      const s = getSelection(); s.removeAllRanges(); const nr = document.createRange(); nr.selectNodeContents(w); s.addRange(nr);
    } else return;
    syncBlock(); syncToolbar();
  }
  function linkDialog() {
    ensureFocus();
    const r = caretRange(); const el = rows.get(cur)?.text;
    if (!r || !el || !el.contains(r.commonAncestorContainer)) return;
    const inLink = (() => { let n = r.commonAncestorContainer; while (n && n !== el) { if (n.nodeType === 1 && n.tagName === 'A') return n; n = n.parentNode; } return null; })();
    if (inLink) { document.execCommand('unlink'); syncBlock(); syncToolbar(); toast('Link removido.'); return; }
    if (r.collapsed) { toast('Selecione o texto que vai virar link.'); return; }
    const saved = r.cloneRange();
    const url = h('input', { type: 'url', placeholder: 'https://…', inputmode: 'url', 'aria-label': 'Endereço do link' });
    const dlg = sheet('Adicionar link', h('form', { onsubmit: (ev) => {
      ev.preventDefault();
      const href = safeHref(/^https?:\/\//i.test(url.value.trim()) ? url.value : 'https://' + url.value.trim());
      if (!href) { toast('Endereço inválido.'); return; }
      dlg.close(); el.focus();
      const s = getSelection(); s.removeAllRanges(); s.addRange(saved);
      document.execCommand('createLink', false, href); syncBlock();
    } }, url, h('div', { class: 'actions' }, h('span', { class: 'grow' }), btn('Cancelar', () => dlg.close(), 'btn'), h('button', { type: 'submit', class: 'btn primary' }, 'Adicionar'))));
    url.focus();
  }
  const fb = (label, title, onclick, key) => {
    const b = h('button', { type: 'button', class: 'nb-fmt', title, 'aria-label': title, onmousedown: (e) => e.preventDefault(), onclick }, label);
    if (key) tb[key] = b;
    return b;
  };
  const toolbar = h('div', { class: 'nb-toolbar', role: 'toolbar', 'aria-label': 'Formatação' },
    typeSel,
    fb(h('b', {}, 'N'), 'Negrito (Ctrl+B)', () => fmt('bold'), 'b'),
    fb(h('i', {}, 'I'), 'Itálico (Ctrl+I)', () => fmt('italic'), 'i'),
    fb(h('u', {}, 'S'), 'Sublinhado (Ctrl+U)', () => fmt('underline'), 'u'),
    fb(h('s', {}, 'R'), 'Riscado', () => fmt('strikeThrough'), 's'),
    fb('</>', 'Código em linha (Ctrl+E)', () => wrap('code'), 'code'),
    fb('◐', 'Marca-texto (Ctrl+Shift+H)', () => wrap('mark'), 'mark'),
    fb('🔗', 'Link (Ctrl+K)', linkDialog, 'link'),
    h('span', { class: 'nb-sep' }),
    fb('↶', 'Desfazer (Ctrl+Z)', () => undo()),
    fb('↷', 'Refazer (Ctrl+Shift+Z)', () => redo()),
    h('span', { class: 'nb-sep' }),
    fb('⇤', 'Diminuir recuo (Shift+Tab)', () => { const b = byId(cur); if (b && LISTY.includes(b.t) && b.i) { b.i -= 1; paintRow(b); renumber(); touch(); } }),
    fb('⇥', 'Aumentar recuo (Tab)', () => { const b = byId(cur); if (b && LISTY.includes(b.t) && (b.i || 0) < 3) { b.i = (b.i || 0) + 1; paintRow(b); renumber(); touch(); } }),
  );
  function syncToolbar() {
    const b = byId(cur);
    if (b && typeSel.value !== b.t) typeSel.value = b.t;
    const act = (k, on) => tb[k]?.classList.toggle('on', !!on);
    const a = document.activeElement;
    if (!(a && a.classList?.contains('nb-text'))) return;
    try {
      act('b', document.queryCommandState('bold')); act('i', document.queryCommandState('italic'));
      act('u', document.queryCommandState('underline')); act('s', document.queryCommandState('strikeThrough'));
    } catch { /* sem estado */ }
    const r = caretRange();
    const inTag = (tag) => { let n = r?.commonAncestorContainer; while (n && n !== a) { if (n.nodeType === 1 && n.tagName === tag) return true; n = n.parentNode; } return false; };
    act('code', inTag('CODE')); act('mark', inTag('MARK')); act('link', inTag('A'));
  }
  const onSel = () => syncToolbar();
  document.addEventListener('selectionchange', onSel);

  // ---------- cabeçalho ----------
  const titleIn = h('input', { type: 'text', class: 'nb-title', value: S.titulo, placeholder: 'Sem título', maxlength: 120, 'aria-label': 'Título', 'data-nodraft': '' });
  titleIn.addEventListener('input', () => { S.titulo = titleIn.value; touch(); });
  titleIn.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === 'ArrowDown') { e.preventDefault(); setCaret(rows.get(blocks[0].id).text, 'start'); } });
  titleIn.addEventListener('blur', () => setTimeout(() => { if (dirty) save(); }, 0));

  const iconBtn = h('button', { type: 'button', class: 'nb-icon', 'aria-label': 'Escolher ícone', onclick: () => {
    const grid = h('div', { class: 'nb-emoji-grid' }, EMOJIS.map((e) => h('button', { type: 'button', onclick: () => { S.icone = e; paintHead(); touch(); dlg.close(); } }, e)));
    const dlg = sheet('Ícone da anotação', grid, h('div', { class: 'actions' }, btn('Sem ícone', () => { S.icone = ''; paintHead(); touch(); dlg.close(); }, 'btn small ghost')));
  } });
  const cover = h('div', { class: 'nb-cover', hidden: true });
  const coverBtn = btn('Capa', () => {
    const dlg = sheet('Capa', h('div', { class: 'nb-cover-grid' }, COVERS.map(([id, css]) => h('button', { type: 'button', class: 'nb-cover-opt' + (S.capa === id ? ' on' : ''), style: 'background:' + css, 'aria-label': id, onclick: () => { S.capa = id; paintHead(); touch(); dlg.close(); } }))), h('div', { class: 'actions' }, btn('Sem capa', () => { S.capa = ''; paintHead(); touch(); dlg.close(); }, 'btn small ghost')));
  }, 'btn small ghost');
  function paintHead() {
    iconBtn.textContent = S.icone || '＋';
    iconBtn.classList.toggle('empty', !S.icone);
    iconBtn.title = S.icone ? 'Trocar ícone' : 'Adicionar ícone';
    cover.hidden = !S.capa; cover.style.background = coverCss(S.capa);
  }
  paintHead();

  const folderIn = h('input', { type: 'text', class: 'nb-folder', value: S.pasta, placeholder: 'Pasta', maxlength: 40, list: 'nb-folders', 'aria-label': 'Pasta', 'data-nodraft': '' });
  folderIn.addEventListener('input', () => { S.pasta = folderIn.value.trim(); touch(); });
  const tagWrap = h('div', { class: 'nb-tags' });
  const tagIn = h('input', { type: 'text', class: 'nb-tag-in', placeholder: 'Etiqueta…', maxlength: 24, list: 'nb-taglist', 'aria-label': 'Adicionar etiqueta', 'data-nodraft': '' });
  function paintTags() {
    tagWrap.replaceChildren(...S.tags.map((t) => h('span', { class: 'tr-chip nb-tag' }, '#' + t, h('button', { type: 'button', 'aria-label': 'Remover etiqueta ' + t, onclick: () => { S.tags = S.tags.filter((x) => x !== t); paintTags(); touch(); } }, '×'))), tagIn);
  }
  const addTag = () => {
    const t = tagIn.value.trim().replace(/^#/, '').replace(/[,;]+$/, '');
    tagIn.value = '';
    if (t && !S.tags.includes(t) && S.tags.length < 8) { S.tags.push(t); paintTags(); touch(); tagWrap.querySelector('input')?.focus(); }
  };
  tagIn.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); addTag(); } else if (e.key === 'Backspace' && !tagIn.value && S.tags.length) { S.tags.pop(); paintTags(); touch(); tagWrap.querySelector('input')?.focus(); } });
  tagIn.addEventListener('blur', () => setTimeout(addTag, 0));
  paintTags();

  // ---------- ações ----------
  const mdText = () => blocksToMd({ titulo: S.titulo }, blocks);
  async function copyMd() {
    const t = mdText();
    try { await navigator.clipboard.writeText(t); toast('Markdown copiado.'); } catch {
      const ta = h('textarea', { style: 'position:fixed;opacity:0' }, t); document.body.append(ta); ta.select(); document.execCommand('copy'); ta.remove(); toast('Markdown copiado.');
    }
  }
  function downloadMd() {
    const name = (S.titulo || 'anotacao').replace(/[^\p{L}\p{N} _-]+/gu, '').trim() || 'anotacao';
    const a = h('a', { href: URL.createObjectURL(new Blob([mdText()], { type: 'text/markdown' })), download: name + '.md' });
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
  function actions() {
    save();
    const dlg = sheet('Anotação');
    const item = (label, fn, cls = 'nb-act') => h('button', { type: 'button', class: cls, onclick: () => { dlg.close(); fn(); } }, label);
    dlg.append(h('div', { class: 'nb-acts' },
      item(S.fixada ? '☆ Desafixar' : '★ Fixar no topo', () => { S.fixada = !S.fixada; dirty = true; save(); ctx.rerender(); }),
      item(S.arquivada ? '↩ Tirar do arquivo' : '▤ Arquivar', () => { S.arquivada = !S.arquivada; dirty = true; save(); if (S.arquivada) ctx.close(); else ctx.rerender(); }),
      item('⧉ Duplicar', () => ctx.duplicate({ ...note, titulo: (S.titulo || 'Sem título') + ' (cópia)', blocos: cleanBlocks().map((x) => ({ ...x, id: uid() })), tags: S.tags, pasta: S.pasta, icone: S.icone, capa: S.capa })),
      item('⎘ Copiar como Markdown', copyMd),
      item('⭳ Baixar arquivo .md', downloadMd),
      item('⎙ Imprimir ou salvar em PDF', () => window.print()),
      item('Apagar anotação', () => { if (confirm('Apagar esta anotação?')) ctx.remove(); }, 'nb-act danger'),
    ));
  }

  // ---------- montagem ----------
  blocks.forEach((b) => container.append(buildRow(b)));
  container.append(menu);
  renumber();
  sortable(container, (ids) => {
    blocks = ids.map((id) => byId(id)).filter(Boolean);
    renumber(); touch();
  });
  // clicar no espaço vazio abaixo do último bloco cria/foca um bloco no fim
  const tail = h('div', { class: 'nb-tail', onclick: () => {
    const last = blocks[blocks.length - 1];
    if (last && last.t === 'p' && !plainOf(last.x).trim()) setCaret(rows.get(last.id).text, 'end'); else addAfter(last.id, 'p');
  } });

  const el = h('article', { class: 'nb-page' },
    h('div', { class: 'nb-topbar' },
      btn('‹ Anotações', () => { save(); ctx.close(); }, 'btn small ghost nb-back'),
      h('span', { class: 'grow' }), status,
      btn(S.fixada ? '★' : '☆', () => { S.fixada = !S.fixada; dirty = true; save(); ctx.rerender(); }, 'btn small ghost', { title: S.fixada ? 'Desafixar' : 'Fixar no topo', 'aria-label': 'Fixar' }),
      btn('⋯ Mais', actions, 'btn small')),
    cover,
    h('div', { class: 'nb-wrap' },
      h('div', { class: 'nb-main' },
        h('div', { class: 'nb-head' }, iconBtn, titleIn),
        h('div', { class: 'nb-meta' }, folderIn, tagWrap, coverBtn, stats),
        h('datalist', { id: 'nb-folders' }, ctx.folders().map((f) => h('option', { value: f }))),
        h('datalist', { id: 'nb-taglist' }, ctx.tags().map((t) => h('option', { value: t }))),
        toolbar,
        container,
        tail),
      outline));
  refreshInfo();
  lastSnap = snapJson();

  return {
    el,
    isNew: !note.titulo && !(note.blocos?.length) && !note.texto,
    focusTitle: () => titleIn.focus(),
    noteId: note.id,
    flush: () => { if (dirty) save(); },
    destroy: () => { save(); document.removeEventListener('selectionchange', onSel); clearTimeout(infoTimer); },
  };
}

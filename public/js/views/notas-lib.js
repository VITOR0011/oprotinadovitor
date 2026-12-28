// Funções puras das Anotações: limpeza do texto formatado, Markdown, modelos.

export const uid = () => Math.random().toString(36).slice(2, 9);
export const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export const TYPES = [
  { t: 'p', label: 'Texto', kw: 'texto paragrafo normal', ico: 'T' },
  { t: 'h1', label: 'Título 1', kw: 'titulo heading h1 grande', ico: 'H1' },
  { t: 'h2', label: 'Título 2', kw: 'titulo heading h2 medio', ico: 'H2' },
  { t: 'h3', label: 'Título 3', kw: 'titulo heading h3 pequeno', ico: 'H3' },
  { t: 'todo', label: 'Tarefa', kw: 'tarefa todo checklist caixa', ico: '☑' },
  { t: 'ul', label: 'Lista com marcadores', kw: 'lista bullet marcadores topicos', ico: '•' },
  { t: 'ol', label: 'Lista numerada', kw: 'lista numerada numeros', ico: '1.' },
  { t: 'quote', label: 'Citação', kw: 'citacao quote', ico: '❝' },
  { t: 'callout', label: 'Destaque', kw: 'destaque callout aviso dica', ico: '💡' },
  { t: 'code', label: 'Código', kw: 'codigo code bloco', ico: '</>' },
  { t: 'hr', label: 'Divisor', kw: 'divisor linha separador', ico: '—' },
];

export const COVERS = [
  ['verde', 'linear-gradient(120deg,#1f6b4f,#5fb98d)'],
  ['mar', 'linear-gradient(120deg,#1d5c8a,#6bb6d9)'],
  ['roxo', 'linear-gradient(120deg,#5b3a8c,#a78bd6)'],
  ['pôr do sol', 'linear-gradient(120deg,#c2552b,#f0a75c)'],
  ['rosa', 'linear-gradient(120deg,#a8325a,#ec8fb0)'],
  ['areia', 'linear-gradient(120deg,#8a7a52,#d9ccaa)'],
  ['grafite', 'linear-gradient(120deg,#2b3a36,#6a7f78)'],
];
export const coverCss = (id) => COVERS.find((c) => c[0] === id)?.[1] || '';

export const EMOJIS = ['📝', '📚', '📖', '✝️', '🙏', '🕊️', '🎯', '🏆', '🥇', '🧮', '📐', '🔬', '🧪', '💻', '⌨️', '🌐', '🎨', '🎬', '🏃', '💪', '🏋️', '🥗', '😴', '🧠', '💡', '📅', '⏰', '✅', '⭐', '🔥', '🌱', '🌎', '🗺️', '⚖️', '🎵', '📌', '📎', '🔑', '❤️', '🚀'];

// ---------- texto formatado seguro ----------
const MAP = { B: 'b', STRONG: 'b', I: 'i', EM: 'i', U: 'u', S: 's', STRIKE: 's', DEL: 's', CODE: 'code', MARK: 'mark' };
export const safeHref = (v) => { try { const u = new URL(String(v || '').trim()); return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : ''; } catch { return ''; } };

function walk(node, out) {
  node.childNodes.forEach((n) => {
    if (n.nodeType === 3) { out.push(esc(n.nodeValue)); return; }
    if (n.nodeType !== 1) return;
    const tag = n.tagName;
    if (tag === 'BR') out.push('<br>');
    else if (MAP[tag]) { out.push('<' + MAP[tag] + '>'); walk(n, out); out.push('</' + MAP[tag] + '>'); }
    else if (tag === 'A') {
      const href = safeHref(n.getAttribute('href'));
      if (href) { out.push('<a href="' + esc(href) + '">'); walk(n, out); out.push('</a>'); } else walk(n, out);
    } else if (tag === 'DIV' || tag === 'P') {
      if (out.length && out[out.length - 1] !== '<br>') out.push('<br>');
      walk(n, out);
    } else walk(n, out);
  });
}
// Elemento do editor → HTML limpo (só b, i, u, s, code, mark, a, br).
export function sanitize(el) {
  const out = [];
  walk(el, out);
  while (out[out.length - 1] === '<br>') out.pop();
  return out.join('');
}
function build(src, dst) {
  src.childNodes.forEach((n) => {
    if (n.nodeType === 3) { dst.append(document.createTextNode(n.nodeValue)); return; }
    if (n.nodeType !== 1) return;
    const tag = n.tagName;
    if (tag === 'BR') dst.append(document.createElement('br'));
    else if (MAP[tag]) { const e = document.createElement(MAP[tag]); build(n, e); dst.append(e); }
    else if (tag === 'A') {
      const href = safeHref(n.getAttribute('href'));
      if (href) { const a = document.createElement('a'); a.href = href; a.target = '_blank'; a.rel = 'noopener noreferrer'; build(n, a); dst.append(a); } else build(n, dst);
    } else build(n, dst);
  });
}
// HTML guardado → nós do DOM (sem innerHTML).
export function richNodes(html) {
  const doc = new DOMParser().parseFromString('<body>' + (html || '') + '</body>', 'text/html');
  const frag = document.createDocumentFragment();
  build(doc.body, frag);
  return frag;
}
export function plainOf(html) {
  const doc = new DOMParser().parseFromString('<body>' + String(html || '').replace(/<br\s*\/?>/gi, '\n') + '</body>', 'text/html');
  return doc.body.textContent || '';
}

// ---------- Markdown ----------
export function inlineMd(text) {
  let s = esc(text);
  s = s.replace(/`([^`]+)`/g, '<code>$1</code>');
  s = s.replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/__([^_]+)__/g, '<b>$1</b>');
  s = s.replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1<i>$2</i>');
  s = s.replace(/~~([^~]+)~~/g, '<s>$1</s>').replace(/==([^=]+)==/g, '<mark>$1</mark>');
  s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, (_, t, u) => '<a href="' + u + '">' + t + '</a>');
  return s;
}
const blk = (t, x = '', extra = {}) => ({ id: uid(), t, x, ...extra });

export function mdToBlocks(md) {
  const lines = String(md || '').replace(/\r/g, '').split('\n');
  const out = [];
  let code = null;
  for (const raw of lines) {
    if (/^\s*```/.test(raw)) {
      if (code) { out.push(blk('code', esc(code.join('\n')))); code = null; } else code = [];
      continue;
    }
    if (code) { code.push(raw); continue; }
    if (!raw.trim()) continue;
    let m;
    const indent = (sp) => Math.min(3, Math.floor(sp.replace(/\t/g, '  ').length / 2));
    if (/^\s*(---+|\*\*\*+|___+)\s*$/.test(raw)) out.push(blk('hr'));
    else if ((m = raw.match(/^(#{1,6})\s+(.*)/))) out.push(blk('h' + Math.min(3, m[1].length), inlineMd(m[2])));
    else if ((m = raw.match(/^(\s*)[-*+]\s+\[( |x|X)\]\s*(.*)/))) out.push(blk('todo', inlineMd(m[3]), { c: m[2].toLowerCase() === 'x', i: indent(m[1]) }));
    else if ((m = raw.match(/^(\s*)[-*+]\s+(.*)/))) out.push(blk('ul', inlineMd(m[2]), { i: indent(m[1]) }));
    else if ((m = raw.match(/^(\s*)\d+[.)]\s+(.*)/))) out.push(blk('ol', inlineMd(m[2]), { i: indent(m[1]) }));
    else if ((m = raw.match(/^>\s?(.*)/))) out.push(blk('quote', inlineMd(m[1])));
    else out.push(blk('p', inlineMd(raw.trim())));
  }
  if (code) out.push(blk('code', esc(code.join('\n'))));
  return out.length ? out : [blk('p')];
}

function htmlToMd(html) {
  const doc = new DOMParser().parseFromString('<body>' + (html || '') + '</body>', 'text/html');
  const go = (node) => [...node.childNodes].map((n) => {
    if (n.nodeType === 3) return n.nodeValue;
    if (n.nodeType !== 1) return '';
    const inner = go(n);
    switch (n.tagName) {
      case 'B': return '**' + inner + '**';
      case 'I': return '*' + inner + '*';
      case 'S': return '~~' + inner + '~~';
      case 'CODE': return '`' + inner + '`';
      case 'MARK': return '==' + inner + '==';
      case 'A': return '[' + inner + '](' + n.getAttribute('href') + ')';
      case 'BR': return '\n';
      default: return inner;
    }
  }).join('');
  return go(doc.body);
}

export function blocksToMd(note, blocks) {
  const out = [];
  if (note.titulo) out.push('# ' + note.titulo, '');
  let num = 0;
  blocks.forEach((b) => {
    const pad = '  '.repeat(b.i || 0);
    if (b.t !== 'ol') num = 0;
    const md = b.t === 'code' ? plainOf(b.x) : htmlToMd(b.x);
    if (b.t === 'h1') out.push('## ' + md);
    else if (b.t === 'h2') out.push('### ' + md);
    else if (b.t === 'h3') out.push('#### ' + md);
    else if (b.t === 'todo') out.push(pad + '- [' + (b.c ? 'x' : ' ') + '] ' + md);
    else if (b.t === 'ul') out.push(pad + '- ' + md);
    else if (b.t === 'ol') out.push(pad + (++num) + '. ' + md);
    else if (b.t === 'quote') out.push('> ' + md);
    else if (b.t === 'callout') out.push('> 💡 ' + md);
    else if (b.t === 'code') out.push('```', md, '```');
    else if (b.t === 'hr') out.push('---');
    else out.push(md);
    if (!['ul', 'ol', 'todo'].includes(b.t)) out.push('');
  });
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
}

export function plainMirror(blocks) {
  return blocks.map((b) => (b.t === 'hr' ? '' : plainOf(b.x))).join('\n').trim();
}

// ---------- modelos ----------
const T = (t, text = '', extra = {}) => blk(t, esc(text), extra);
export const TEMPLATES = [
  { id: 'blank', nome: 'Em branco', icone: '📝', desc: 'Comece do zero.', make: () => [blk('p')] },
  { id: 'aula', nome: 'Aula ou leitura', icone: '📚', desc: 'Tema, perguntas, anotações e resumo.', make: () => [
    T('h2', 'Tema'), T('p'), T('h2', 'Perguntas-chave'), T('ul'), T('h2', 'Anotações'), T('p'), T('h2', 'Resumo em poucas linhas'), T('callout'),
  ] },
  { id: 'prova', nome: 'Revisão de prova', icone: '🎯', desc: 'Erros, causa e como corrigir.', make: () => [
    T('h2', 'Prova'), T('p', 'Data e matéria:'), T('h2', 'Questões que errei'), T('todo', 'Questão — o que errei — por quê'),
    T('h2', 'Padrões que apareceram'), T('ul'), T('h2', 'O que vou treinar'), T('todo'),
  ] },
  { id: 'reuniao', nome: 'Reunião / grupo', icone: '🗣️', desc: 'Pauta, decisões e próximos passos.', make: () => [
    T('h2', 'Pauta'), T('ul'), T('h2', 'Decisões'), T('ul'), T('h2', 'Próximos passos'), T('todo', 'Quem faz o quê, até quando'),
  ] },
  { id: 'diario', nome: 'Diário do dia', icone: '🌱', desc: 'Como foi o dia, vitórias e pendências.', make: () => [
    T('h2', 'Como me senti'), T('p'), T('h2', 'Vitórias de hoje'), T('ul'), T('h2', 'Gratidão'), T('ul'), T('h2', 'Para amanhã'), T('todo'),
  ] },
  { id: 'lista', nome: 'Lista de tarefas', icone: '✅', desc: 'Só caixinhas para marcar.', make: () => [T('todo'), T('todo'), T('todo')] },
  { id: 'semana', nome: 'Planejamento da semana', icone: '📅', desc: 'Prioridades por área.', make: () => [
    T('h2', 'Prioridade da semana'), T('callout'), T('h2', 'Espiritual'), T('todo'), T('h2', 'Estudo e olimpíadas'), T('todo'), T('h2', 'Corpo'), T('todo'), T('h2', 'Pessoal'), T('todo'),
  ] },
];

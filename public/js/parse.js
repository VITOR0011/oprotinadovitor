// Leitura de texto livre: "14h-15h30 Ler CIC", "amanhã 9h estudar", e páginas do caderno coladas como texto.
import { ymd, parseYmd, addDays, pad, dow, DIAS_LONGOS } from './util.js';

const norm = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const WEEK = ['segunda', 'terca', 'quarta', 'quinta', 'sexta', 'sabado', 'domingo'];

const hm = (h, m) => {
  const H = Number(h);
  const M = m ? Number(m) : 0;
  if (H > 24 || M > 59) return null;
  return `${pad(H)}:${pad(M)}`;
};

// "8h", "8h30", "08:30", "8:30"
const T = '(\\d{1,2})\\s*(?:h|:)\\s*(\\d{2})?';
const RANGE = new RegExp(`^\\s*${T}\\s*(?:-|–|—|a|às|as|ate|até)\\s*${T}`, 'i');
const SINGLE = new RegExp(`^\\s*(?:às\\s+|as\\s+)?${T}(?![\\d])`, 'i');

export function guessCat(text) {
  const t = norm(text);
  const has = (...w) => w.some((x) => t.includes(x));
  if (has('terco', 'missa', 'reflexao', 'biblia', 'oracao', 'rosario', 'igreja', 'angelus', 'santo')) return 'espiritual';
  if (has('obmep', 'obm', 'questoes', 'algoritmos', 'combinatoria', 'geometria', 'olimpiada de matematica')) return 'obmep';
  if (has('olimpiada', 'obi', 'obf', 'oba', 'obq', 'obb', 'informatica')) return 'olimp';
  if (has('portugues', 'escola', 'trabalho', 'prova', 'vestibular', 'redacao', 'quimica', 'fisica', 'biologia', 'historia', 'geografia', 'ingles', 'chat')) return 'escola';
  if (has('ctc', 'site', 'projeto', 'codigo', 'programar')) return 'ctc';
  if (has('corrida', 'correr', 'treino', 'academia', 'alongamento', 'caminhada', 'exercicio', 'cafe', 'almoco', 'jantar', 'banho')) return 'corpo';
  if (has('dormir', 'sono', 'descanso', 'cochilo', 'acordar')) return 'sono';
  return 'pessoal';
}

// Lê data no começo do texto: hoje, amanhã, depois de amanhã, dia da semana, 12/12 ou 12/12/2026.
// Devolve { prazo, resto } ou null.
export function takeDate(text, ref = new Date()) {
  const t = norm(text);
  let m;
  if ((m = t.match(/^\s*(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?/))) {
    let y = m[3] ? Number(m[3]) : ref.getFullYear();
    if (y < 100) y += 2000;
    const d = new Date(y, Number(m[2]) - 1, Number(m[1]));
    if (!m[3] && ymd(d) < ymd(ref)) d.setFullYear(y + 1);
    if (d.getMonth() === Number(m[2]) - 1) return { prazo: ymd(d), resto: text.slice(m[0].length) };
  }
  if ((m = t.match(/^\s*depois de amanha/))) return { prazo: ymd(addDays(ref, 2)), resto: text.slice(m[0].length) };
  if ((m = t.match(/^\s*amanha/))) return { prazo: ymd(addDays(ref, 1)), resto: text.slice(m[0].length) };
  if ((m = t.match(/^\s*hoje/))) return { prazo: ymd(ref), resto: text.slice(m[0].length) };
  for (let i = 0; i < 7; i++) {
    const re = new RegExp(`^\\s*${WEEK[i]}(?:-feira)?`);
    if ((m = t.match(re))) {
      const diff = (i - dow(ref) + 7) % 7;
      return { prazo: ymd(addDays(ref, diff)), resto: text.slice(m[0].length) };
    }
  }
  return null;
}

// Uma linha de tarefa. Ex.: "amanhã 14h-15h30 Ler CIC" -> { prazo, hora, fim, titulo, cat }
export function parseQuick(text, ref = new Date()) {
  let rest = text.trim();
  if (!rest) return null;
  let prazo = ymd(ref);
  const d = takeDate(rest, ref);
  if (d) {
    prazo = d.prazo;
    rest = d.resto;
  }
  rest = rest.replace(/^[\s,;:–—-]+/, '');
  let hora = '';
  let fim = '';
  let m = rest.match(RANGE);
  if (m) {
    hora = hm(m[1], m[2]) || '';
    fim = hm(m[3], m[4]) || '';
    rest = rest.slice(m[0].length);
  } else if ((m = rest.match(SINGLE))) {
    hora = hm(m[1], m[2]) || '';
    rest = rest.slice(m[0].length);
  }
  const titulo = rest.replace(/^[\s,;:–—-]+/, '').trim();
  if (!titulo) return null;
  return { titulo, prazo, hora, fim, cat: guessCat(titulo) };
}

// Página colada do caderno. Linhas com data mudam o dia; linhas com horário viram itens.
export function parseNotebook(text, ref = new Date()) {
  const out = [];
  let day = ymd(ref);
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const t = norm(line);
    if (/^(manha|tarde|noite)\s*(\([^)]*\))?\s*:?\s*$/.test(t)) continue;
    const dm = t.match(/(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?/);
    if (dm && !RANGE.test(line)) {
      let y = dm[3] ? Number(dm[3]) : ref.getFullYear();
      if (y < 100) y += 2000;
      day = ymd(new Date(y, Number(dm[2]) - 1, Number(dm[1])));
      continue;
    }
    const wk = WEEK.findIndex((w) => t.startsWith(w));
    if (wk >= 0 && !/\d{1,2}\s*h/.test(t)) {
      day = ymd(addDays(ref, (wk - dow(ref) + 7) % 7));
      continue;
    }
    const q = parseQuick(line.replace(/^[-*•\s]+/, '').replace(/^(manha|manhã|tarde|noite)\s*:\s*/i, ''), parseYmd(day));
    if (q) out.push({ ...q, prazo: takeDate(line, ref)?.prazo ?? day });
  }
  return out;
}

export const diaNome = (s) => DIAS_LONGOS[dow(parseYmd(s))];

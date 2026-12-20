import { h, mount, bar } from '../ui.js';
import * as store from '../store.js';
import { CATS } from '../cats.js';
import { ymd, addDays, weekStart, fmtH, fmtDate, sum } from '../util.js';
import { settings, weekDays, isDone, habitsOn, EFETIVA } from '../stats.js';

let offset = 0;

const QUESTOES = [
  ['r1', 'O que funcionou bem e merece continuar?'],
  ['r2', 'O que não saiu como planejado? Por quê?'],
  ['r3', 'Qual foi o principal obstáculo ou distração?'],
  ['r4', 'O que vou mudar concretamente na próxima semana?'],
  ['r5', 'Qual será minha prioridade principal?'],
];

export function render(root) {
  const S = settings();
  const start = addDays(weekStart(new Date()), offset * 7);
  const days = weekDays(start);
  const strs = days.map(ymd);
  const today = ymd();
  const sessions = store.list('session').filter((s) => strs.includes(s.date));
  const perDay = strs.map((d) => sum(sessions.filter((s) => s.date === d && s.cat === EFETIVA).map((s) => s.min)));
  const total = sum(perDay);
  const daysWithGoal = perDay.filter((m) => m / 60 >= S.meta).length;

  let done = 0;
  let planned = 0;
  const byCat = new Map();
  strs.forEach((date) => {
    if (date > today) return;
    habitsOn(date).forEach((habit) => {
      const item = byCat.get(habit.cat) || { done: 0, planned: 0 };
      item.planned++;
      planned++;
      if (isDone(habit.id, date)) { item.done++; done++; }
      byCat.set(habit.cat, item);
    });
  });

  const errors = store.list('erro');
  const weekBounds = [start.getTime(), addDays(start, 7).getTime()];
  const newErrors = errors.filter((e) => e.at >= weekBounds[0] && e.at < weekBounds[1]).length;
  const redone = errors.filter((e) => e.refeito).length;
  const id = `rev:${strs[0]}`;
  const saved = store.get(id) || {};
  const oldQuestions = [
    ['a1', 'Cumpri os horários da vida espiritual?'],
    ['a2', 'Dormi e acordei nos horários?'],
    ['a3', 'Qual foi meu maior desfoco?'],
    ['a4', 'O que corto ou ajusto na próxima semana?'],
  ];
  const stat = (label, value, hint) => h('article', { class: 'stat' },
    h('small', { class: 'muted' }, label),
    h('strong', {}, value),
    hint ? h('small', { class: 'muted' }, hint) : null,
  );
  const saveAnswer = (key, value) => store.save('note', { ...(store.get(id) || {}), [key]: value }, id);
  const questions = h('section', { class: 'review-questions' },
    h('div', { class: 'block-head' }, h('h2', {}, 'Sua reflexão'), h('span', { class: 'muted' }, '10 a 15 minutos')),
    h('p', { class: 'muted' }, 'Responda com honestidade. O objetivo não é dar nota à semana: é descobrir o que manter e o que ajustar.'),
    QUESTOES.map(([key, question]) => h('label', { class: 'field review-question' },
      h('span', { class: 'field-label' }, question),
      h('textarea', { rows: 3, value: saved[key] ?? '', placeholder: 'Escreva aqui...', onblur: (e) => saveAnswer(key, e.target.value.trim()) }),
    )),
    h('p', { class: 'muted small-text' }, 'As respostas são salvas ao sair de cada campo.'),
    oldQuestions.some(([key]) => saved[key]) ? h('details', { class: 'review-legacy' },
      h('summary', {}, 'Ver respostas da revisão antiga'),
      oldQuestions.filter(([key]) => saved[key]).map(([key, label]) => h('div', { class: 'legacy-answer' }, h('strong', {}, label), h('p', {}, saved[key]))),
    ) : null,
  );

  const bars = h('section', { class: 'block' },
    h('h2', {}, 'Estudo por dia'),
    h('div', { class: 'columns' }, perDay.map((minutes, i) => h('div', { class: 'col' },
      h('div', { class: 'col-bar' }, h('div', { class: 'col-fill' + (minutes / 60 >= S.meta ? ' done' : ''), vars: { '--h': `${Math.min(100, minutes / 60 / Math.max(S.teto, 8) * 100)}%` } })),
      h('b', {}, ['Dom','Seg','Ter','Qua','Qui','Sex','Sáb'][i]),
      h('small', {}, minutes ? fmtH(minutes) : '–'),
    ))),
  );

  const categoryBlock = byCat.size ? h('section', { class: 'block' },
    h('h2', {}, 'Hábitos por categoria'),
    h('ul', { class: 'rank' }, CATS.filter((c) => byCat.has(c.id)).map((c) => {
      const value = byCat.get(c.id);
      return h('li', {}, h('span', { class: 'rank-name' }, c.nome), bar(value.done / value.planned * 100, c.id, c.nome), h('strong', {}, `${value.done}/${value.planned}`));
    })),
  ) : null;

  mount(root,
    h('header', { class: 'page-head row-head' },
      h('div', {}, h('h1', {}, 'Revisão semanal'), h('p', { class: 'muted' }, `${fmtDate(strs[0])} a ${fmtDate(strs[6])}. Reserve um momento no domingo para decidir a próxima semana.`)),
      h('div', { class: 'head-actions' },
        h('button', { class: 'btn', onclick: () => ((offset -= 1), render(root)) }, 'Anterior'),
        offset ? h('button', { class: 'btn', onclick: () => ((offset = 0), render(root)) }, 'Esta semana') : null,
        h('button', { class: 'btn', onclick: () => ((offset += 1), render(root)) }, 'Próxima'),
      ),
    ),
    h('section', { class: 'stats review-stats' },
      stat('Estudo efetivo', fmtH(total), 'Tempo cronometrado em OBMEP e OBM'),
      stat('Dias com meta', `${daysWithGoal}/6`, `Meta de ${S.meta}h por dia útil de planejamento`),
      stat('Hábitos cumpridos', planned ? `${Math.round(done / planned * 100)}%` : '–', planned ? `${done} de ${planned} hábitos previstos` : 'Sem registros'),
      stat('Erros novos', String(newErrors), `${redone} erros refeitos no total`),
    ),
    bars,
    categoryBlock,
    questions,
  );
}

import { h, mount, bar } from '../ui.js';
import * as store from '../store.js';
import { CATS } from '../cats.js';
import { ymd, addDays, weekStart, fmtH, fmtDate, sum } from '../util.js';
import { settings, weekDays, isDone, habitsOn, EFETIVA } from '../stats.js';

let offset = 0;
const QUESTIONS = [
  ['wins', 'O que avancei nesta semana?'],
  ['obstacles', 'O que mais me atrapalhou ou ficou para trás?'],
  ['lesson', 'O que aprendi sobre minha rotina?'],
  ['priorities', 'Quais são as prioridades reais da próxima semana?'],
  ['action', 'Qual ajuste concreto vou testar na próxima semana?'],
];

export function render(root) {
  const S = settings();
  const start = addDays(weekStart(new Date()), offset * 7);
  const dates = weekDays(start).map(ymd);
  const today = ymd();
  const sessions = store.list('session').filter((s) => dates.includes(s.date));
  const perDay = dates.map((date) => sum(sessions.filter((s) => s.date === date && s.cat === EFETIVA).map((s) => s.min)));
  const total = sum(perDay), completedDays = perDay.filter((m) => m / 60 >= S.meta).length;
  let habitDone = 0, habitPlanned = 0;
  dates.filter((date) => date <= today).forEach((date) => habitsOn(date).forEach((habit) => { habitPlanned++; if (isDone(habit.id, date)) habitDone++; }));
  const tasks = store.list('task').filter((task) => dates.includes(task.prazo));
  const taskDone = tasks.filter((task) => task.done).length;
  const savedId = 'rev:' + dates[0], saved = store.get(savedId) || {};
  const saveAnswer = (key, value) => store.save('note', { ...(store.get(savedId) || {}), [key]: value }, savedId);
  const stat = (label, value, hint) => h('div', { class: 'stat' }, h('small', { class: 'muted' }, label), h('strong', {}, value), hint ? h('small', { class: 'muted' }, hint) : null);
  mount(root,
    h('header', { class: 'page-head row-head' },
      h('div', {}, h('h1', {}, 'Balanço semanal'), h('p', { class: 'muted' }, fmtDate(dates[0]) + ' a ' + fmtDate(dates[6]) + '. Observe o que aconteceu, aprenda e escolha um ajuste possível — sem transformar a revisão em punição.')),
      h('div', { class: 'head-actions' },
        h('button', { class: 'btn', onclick: () => ((offset -= 1), render(root)) }, 'Anterior'),
        offset ? h('button', { class: 'btn', onclick: () => ((offset = 0), render(root)) }, 'Esta semana') : null,
        h('button', { class: 'btn', onclick: () => ((offset += 1), render(root)) }, 'Próxima'),
      ),
    ),
    h('section', { class: 'stats' },
      stat('Estudo efetivo', fmtH(total), 'Meta diária: ' + S.meta + 'h'),
      stat('Dias com meta', completedDays + ' de 7', 'Dias em que a meta foi alcançada'),
      stat('Hábitos', habitPlanned ? Math.round(habitDone / habitPlanned * 100) + '%' : '—', habitDone + ' de ' + habitPlanned + ' previstos'),
      stat('Tarefas', tasks.length ? taskDone + ' de ' + tasks.length : '—', 'Tarefas com data nesta semana'),
    ),
    h('section', { class: 'block' },
      h('h2', {}, 'Consistência dos hábitos'),
      habitPlanned > 0 ? h('ul', { class: 'rank' }, CATS.map((cat) => {
        const list = dates.filter((d) => d <= today).flatMap((d) => habitsOn(d).filter((habit) => habit.cat === cat.id).map((habit) => ({ habit, date: d })));
        if (!list.length) return null;
        const done = list.filter(({ habit, date }) => isDone(habit.id, date)).length;
        return h('li', {}, h('span', { class: 'rank-name' }, cat.nome), bar(done / list.length * 100, cat.id, cat.nome), h('strong', {}, done + '/' + list.length));
      })) : h('p', { class: 'muted' }, 'Ainda não há hábitos previstos para esta semana.'),
    ),
    h('section', { class: 'block' },
      h('h2', {}, 'Reflexão'),
      h('p', { class: 'muted' }, 'Responda com honestidade. Uma resposta curta e concreta já é suficiente.'),
      QUESTIONS.map(([key, question]) => h('label', { class: 'field' }, h('span', { class: 'field-label' }, question), h('textarea', { rows: 3, value: saved[key] || '', onblur: (e) => saveAnswer(key, e.target.value.trim()) }))),
    ),
  );
}
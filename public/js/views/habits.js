import { h, mount, bubble, empty } from '../ui.js';
import * as store from '../store.js';
import { CATS } from '../cats.js';
import { ymd, addDays, weekStart, dow, DIAS, fmtDate } from '../util.js';
import { habitLogId, isDone, streak, weekDays } from '../stats.js';
import { habitForm } from '../forms.js';

let offset = 0; // semanas para trás ou para frente

export function render(root) {
  const start = addDays(weekStart(new Date()), offset * 7);
  const days = weekDays(start);
  const todayStr = ymd();
  const catOrder = (id) => CATS.findIndex((c) => c.id === id);
  const habits = store.list('habit').sort((a, b) => catOrder(a.cat) - catOrder(b.cat) || (a.hora || '99').localeCompare(b.hora || '99') || a.nome.localeCompare(b.nome, 'pt-BR'));

  let planned = 0;
  let done = 0;

  const head = h(
    'div',
    { class: 'sheet-grid head' },
    h('span', {}),
    days.map((d, i) => h('span', { class: 'dayhead' + (ymd(d) === todayStr ? ' today' : '') }, h('b', {}, DIAS[i]), h('small', {}, String(d.getDate())))),
    h('span', { class: 'dayhead' }, h('b', {}, 'Seq.')),
  );

  const rows = habits.map((x) => {
    const sched = x.days ?? [0, 1, 2, 3, 4, 5, 6];
    const cells = days.map((d, i) => {
      const ds = ymd(d);
      if (!sched.includes(i)) return h('span', { class: 'cell off', 'aria-hidden': 'true' }, '–');
      const future = ds > todayStr;
      const isOn = isDone(x.id, ds);
      if (!future) {
        planned++;
        if (isOn) done++;
      }
      return h('span', { class: 'cell' }, bubble({ id: habitLogId(x.id, ds), checked: isOn, label: `${x.nome}, ${DIAS[i]} ${d.getDate()}`, cat: x.cat, disabled: future, onToggle: (v) => store.save('log', { habitId: x.id, date: ds, done: v }, habitLogId(x.id, ds)) }));
    });
    const s = streak(x);
    return h(
      'div',
      { class: 'sheet-grid' },
      h('button', { class: 'habit-name', vars: { '--tint': `var(--c-${x.cat})` }, onclick: () => habitForm(x), 'aria-label': `Editar hábito ${x.nome}` }, x.nome, x.hora ? h('small', {}, x.hora) : null),
      cells,
      h('span', { class: 'cell streak' }, s ? `${s}` : '0'),
    );
  });

  const pct = planned ? Math.round((done / planned) * 100) : 0;
  const label = `${fmtDate(ymd(days[0]))} a ${fmtDate(ymd(days[6]))}`;

  mount(
    root,
    h(
      'header',
      { class: 'page-head row-head' },
      h('div', {}, h('h1', {}, 'Hábitos'), h('p', { class: 'muted' }, `Semana de ${label}. ${planned ? `${pct}% feito até hoje.` : ''}`)),
      h(
        'div',
        { class: 'head-actions' },
        h('button', { class: 'btn', onclick: () => ((offset -= 1), render(root)), 'aria-label': 'Semana anterior' }, 'Anterior'),
        offset !== 0 ? h('button', { class: 'btn', onclick: () => ((offset = 0), render(root)) }, 'Esta semana') : null,
        h('button', { class: 'btn', onclick: () => ((offset += 1), render(root)), 'aria-label': 'Próxima semana' }, 'Próxima'),
        h('button', { class: 'btn primary', onclick: () => habitForm() }, 'Novo hábito'),
      ),
    ),
    habits.length ? h('div', { class: 'sheet-wrap' }, head, rows) : empty('Nenhum hábito ainda.', h('button', { class: 'btn primary', onclick: () => habitForm() }, 'Criar hábito')),
    h('p', { class: 'muted note' }, 'Seq. é a sequência de dias seguidos, contando só os dias em que o hábito está marcado.'),
  );
}

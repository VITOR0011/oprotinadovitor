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
  const habits = store.list('habit').sort((a, b) => {
    if (Number.isFinite(a.ordem) || Number.isFinite(b.ordem)) return (a.ordem ?? 1e9) - (b.ordem ?? 1e9);
    return catOrder(a.cat) - catOrder(b.cat) || (a.hora || '99').localeCompare(b.hora || '99') || a.nome.localeCompare(b.nome, 'pt-BR');
  });

  const rowsOrder = habits.slice();
  let planned = 0;
  let done = 0;

  const head = h(
    'div',
    { class: 'sheet-grid head' },
    h('span', {}),
    days.map((d, i) => h('span', { class: 'dayhead' + (ymd(d) === todayStr ? ' today' : '') }, h('b', {}, DIAS[i]), h('small', {}, String(d.getDate())))),
    h('span', { class: 'dayhead' }, h('b', {}, 'Streak')),
  );

  const rows = habits.map((x, i) => {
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
    const move = (delta) => {
      const next = rowsOrder.slice();
      const target = i + delta;
      if (target < 0 || target >= next.length) return;
      [next[i], next[target]] = [next[target], next[i]];
      store.reorder('habit', next.map((habit) => habit.id));
    };
    return h(
      'div',
      { class: 'sheet-grid' },
      h('div', { class: 'habit-label', vars: { '--tint': `var(--c-${x.cat})` } },
        h('button', { class: 'habit-name', onclick: () => habitForm(x), 'aria-label': `Editar hábito ${x.nome}` }, x.nome, x.hora ? h('small', {}, x.hora) : null),
        h('div', { class: 'habit-tools' },
          h('button', { class: 'btn ghost small', disabled: i === 0, title: 'Mover para cima', 'aria-label': `Mover ${x.nome} para cima`, onclick: () => move(-1) }, '↑'),
          h('button', { class: 'btn ghost small', disabled: i === rowsOrder.length - 1, title: 'Mover para baixo', 'aria-label': `Mover ${x.nome} para baixo`, onclick: () => move(1) }, '↓'),
          h('button', { class: 'btn ghost small', onclick: () => habitForm(x) }, 'Editar'),
        ),
      ),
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
    h('p', { class: 'muted note' }, 'Streak é a sequência de dias seguidos, contando só os dias em que o hábito está marcado.'),
  );
}

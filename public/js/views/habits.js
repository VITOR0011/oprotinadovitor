import { h, mount, bubble, empty, toast } from '../ui.js';
import * as store from '../store.js';
import { CATS } from '../cats.js';
import { ymd, addDays, weekStart, DIAS, fmtDate } from '../util.js';
import { habitLogId, isDone, streak, weekDays } from '../stats.js';
import { habitForm } from '../forms.js';

let offset = 0;

function baseSort(a, b) {
  const categoryOrder = (id) => { const index = CATS.findIndex((cat) => cat.id === id); return index < 0 ? 999 : index; };
  return categoryOrder(a.cat) - categoryOrder(b.cat) || (a.hora || '99').localeCompare(b.hora || '99') || a.nome.localeCompare(b.nome, 'pt-BR');
}
function orderHabits(list) {
  return [...list].sort((a, b) => {
    const ao = a.ordem == null ? Infinity : Number(a.ordem);
    const bo = b.ordem == null ? Infinity : Number(b.ordem);
    return ao - bo || baseSort(a, b);
  });
}
function persistOrder(list) { list.forEach((item, i) => store.save('habit', { ...item, ordem: i + 1 }, item.id)); }

export function render(root) {
  const start = addDays(weekStart(new Date()), offset * 7);
  const days = weekDays(start);
  const todayStr = ymd();
  const habits = orderHabits(store.list('habit'));
  let planned = 0, done = 0;
  const move = (index, delta) => {
    const next = [...habits], target = index + delta;
    if (target < 0 || target >= next.length) return;
    [next[index], next[target]] = [next[target], next[index]];
    persistOrder(next);
  };
  const head = h('div', { class: 'sheet-grid head' },
    h('span', { class: 'habit-head-label' }, 'Hábito'),
    days.map((d, i) => h('span', { class: 'dayhead' + (ymd(d) === todayStr ? ' today' : '') }, h('b', {}, DIAS[i]), h('small', {}, String(d.getDate())))),
    h('span', { class: 'dayhead' }, h('b', {}, 'Seq.')),
  );
  const rows = habits.map((x, index) => {
    const sched = x.days ?? [0,1,2,3,4,5,6];
    const cells = days.map((d, i) => {
      const ds = ymd(d);
      if (!sched.includes(i)) return h('span', { class: 'cell off', 'aria-hidden': 'true' }, '–');
      const future = ds > todayStr, checked = isDone(x.id, ds);
      if (!future) { planned++; if (checked) done++; }
      return h('span', { class: 'cell' }, bubble({ id: habitLogId(x.id, ds), checked, label: x.nome + ', ' + DIAS[i] + ' ' + d.getDate(), cat: x.cat, disabled: future, onToggle: (v) => store.save('log', { habitId: x.id, date: ds, done: v }, habitLogId(x.id, ds)) }));
    });
    const actions = h('div', { class: 'habit-actions' },
      h('button', { class: 'btn ghost small', disabled: index === 0, title: 'Mover para cima', 'aria-label': 'Mover ' + x.nome + ' para cima', onclick: () => move(index, -1) }, '↑'),
      h('button', { class: 'btn ghost small', disabled: index === habits.length - 1, title: 'Mover para baixo', 'aria-label': 'Mover ' + x.nome + ' para baixo', onclick: () => move(index, 1) }, '↓'),
      h('button', { class: 'btn ghost small', onclick: () => habitForm(x) }, 'Editar'),
      h('button', { class: 'btn ghost small danger-text', onclick: () => {
        if (!confirm('Apagar o hábito “' + x.nome + '”? Os registros antigos dele também serão removidos.')) return;
        store.list('log').filter((log) => log.habitId === x.id).forEach((log) => store.remove(log.id));
        store.remove(x.id); toast('Hábito apagado.');
      } }, 'Apagar'),
    );
    return h('div', { class: 'sheet-grid habit-card' },
      h('div', { class: 'habit-name', vars: { '--tint': 'var(--c-' + x.cat + ')' } }, h('strong', {}, x.nome), x.hora ? h('small', {}, x.hora) : null, actions),
      cells, h('span', { class: 'cell streak' }, String(streak(x))),
    );
  });
  const pct = planned ? Math.round(done / planned * 100) : 0;
  const label = fmtDate(ymd(days[0])) + ' a ' + fmtDate(ymd(days[6]));
  mount(root,
    h('header', { class: 'page-head row-head' },
      h('div', {}, h('h1', {}, 'Hábitos'), h('p', { class: 'muted' }, 'Semana de ' + label + '. ' + (planned ? pct + '% concluído até hoje.' : ''))),
      h('div', { class: 'head-actions' },
        h('button', { class: 'btn', onclick: () => ((offset -= 1), render(root)) }, 'Anterior'),
        offset !== 0 ? h('button', { class: 'btn', onclick: () => ((offset = 0), render(root)) }, 'Esta semana') : null,
        h('button', { class: 'btn', onclick: () => ((offset += 1), render(root)) }, 'Próxima'),
        h('button', { class: 'btn primary', onclick: () => habitForm() }, 'Novo hábito'),
      ),
    ),
    habits.length ? h('div', { class: 'sheet-wrap' }, head, rows) : empty('Nenhum hábito cadastrado.', h('button', { class: 'btn primary', onclick: () => habitForm() }, 'Criar hábito')),
    h('p', { class: 'muted note' }, 'Use as setas para organizar a lista. Toque em Editar para alterar nome, categoria, horário ou dias; Apagar remove também os registros desse hábito.'),
  );
}
import { catVar } from '../cats.js';
import { h, mount, info } from '../ui.js';
import * as store from '../store.js';
import { ymd, parseYmd, pad, addDays, dow, DIAS, SEMANA_DIAS } from '../util.js';
import { eventoForm, taskForm } from '../forms.js';
import { dayPlan } from '../plan.js';
import { isDone } from '../stats.js';

let cursor = new Date(new Date().getFullYear(), new Date().getMonth(), 1);

function openDay(ds, list, root) {
  const d = parseYmd(ds);
  const plan = dayPlan(ds).items.filter((i) => !i.skipped);
  const dlg = h('dialog', { class: 'sheet day-dialog' });
  const close = () => dlg.close();
  const rows = [
    ...plan.map((it) => ({ text: it.titulo || it.nome || it.title || it.name || '', sub: it.kind === 'habit' ? 'hábito' : 'tarefa', time: it.hora || it.horario || '', cat: it.cat, done: it.kind === 'habit' ? isDone(it.id, ds) : !!it.done })),
    ...list.filter((x) => !x.task).map((x) => ({ text: x.text, sub: x.sub || '', time: '', cat: x.cat, edit: x.edit })),
  ];
  dlg.append(h('div', { class: 'day-sheet' },
    h('h2', {}, d.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' })),
    rows.length
      ? h('ul', { class: 'day-list' }, rows.map((r) => h('li', { class: r.done ? 'is-done' : '', vars: { '--tint': catVar(r.cat) } },
          r.time ? h('span', { class: 'day-time' }, r.time) : null,
          r.edit ? h('button', { class: 'linklike', onclick: () => { close(); eventoForm(r.edit); } }, r.text) : h('span', {}, r.text),
          r.sub ? h('small', { class: 'muted' }, r.sub) : null)))
      : h('p', { class: 'muted' }, 'Nada neste dia.'),
    h('div', { class: 'actions' },
      h('button', { class: 'btn', onclick: () => { close(); eventoForm(null, { data: ds }); } }, 'Novo evento'),
      h('button', { class: 'btn', onclick: () => { close(); taskForm(null, { prazo: ds }); } }, 'Nova tarefa'),
      h('span', { class: 'grow' }),
      h('button', { class: 'btn primary', onclick: () => { close(); location.hash = '#/hoje?data=' + ds; } }, 'Abrir folha do dia'),
    ),
  ));
  dlg.addEventListener('close', () => dlg.remove());
  dlg.addEventListener('click', (e) => { if (e.target === dlg) close(); });
  document.body.append(dlg);
  dlg.showModal();
}

export function render(root) {
  const first = new Date(cursor);
  const gridStart = addDays(first, -first.getDay());
  const todayStr = ymd();
  const monthRaw = cursor.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
  const month = monthRaw.charAt(0).toUpperCase() + monthRaw.slice(1);

  // Itens por data
  const items = new Map();
  const add = (date, item) => date && items.set(date, [...(items.get(date) || []), item]);
  store.list('olimp').forEach((o) => {
    add(o.prova, { text: `Prova: ${o.nome}`, cat: 'olimp', strong: true });
    add(o.inscricao, { text: `Inscrições até: ${o.nome}`, cat: 'olimp' });
  });
  store.list('task').filter((t) => !t.done).forEach((t) => add(t.prazo, { text: t.titulo, cat: t.cat, task: true }));
  store.list('goal').forEach((g) => add(g.prazo, { text: `Meta: ${g.titulo}`, cat: g.cat }));
  store.list('evento').forEach((e) => add(e.data, { text: `${e.hora ? e.hora + ' ' : ''}${e.titulo}`, cat: e.cat, edit: e }));

  const cells = Array.from({ length: 42 }, (_, i) => {
    const d = addDays(gridStart, i);
    const ds = ymd(d);
    const inMonth = d.getMonth() === cursor.getMonth();
    const list = items.get(ds) || [];
    return h(
      'div',
      { onclick: (e) => { if (!e.target.closest('button')) openDay(ds, list, root); }, class: 'day' + (inMonth ? '' : ' dim') + (ds === todayStr ? ' today' : ''), role: 'group', 'aria-label': d.toLocaleDateString('pt-BR', { day: 'numeric', month: 'long' }) },
      h('button', { class: 'day-num', onclick: () => openDay(ds, list, root), 'aria-label': `Ver ${d.getDate()} de ${d.toLocaleDateString('pt-BR', { month: 'long' })}` }, String(d.getDate())),
      h('button', { class: 'day-add', onclick: () => eventoForm(null, { data: ds }), 'aria-label': `Novo evento em ${d.getDate()}` }, '+'),
      list.slice(0, 4).map((it) =>
        it.edit
          ? h('button', { class: 'tag' + (it.strong ? ' strong' : ''), vars: { '--tint': catVar(it.cat) }, onclick: () => eventoForm(it.edit) }, it.text)
          : h('span', { class: 'tag' + (it.strong ? ' strong' : ''), vars: { '--tint': catVar(it.cat) } }, it.text),
      ),
      list.length > 4 ? h('small', { class: 'muted' }, `mais ${list.length - 4}`) : null,
    );
  });

  mount(
    root,
    h(
      'header',
      { class: 'page-head row-head' },
      h('div', {}, h('h1', {}, 'Calendário', info('Provas, prazos, tarefas e compromissos. Toque em um dia para ver tudo dele e abrir a Folha do dia; use o dia para criar eventos e tarefas.'))),
      h(
        'div',
        { class: 'head-actions' },
        h('div', { class: 'nav-group' },
          h('button', { class: 'btn', 'aria-label': 'Mês anterior', onclick: () => ((cursor = new Date(cursor.getFullYear(), cursor.getMonth() - 1, 1)), render(root)) }, '‹'),
          h('strong', { class: 'month' }, month),
          h('button', { class: 'btn', 'aria-label': 'Próximo mês', onclick: () => ((cursor = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1)), render(root)) }, '›'),
        ),
        h('button', { class: 'btn', onclick: () => ((cursor = new Date(new Date().getFullYear(), new Date().getMonth(), 1)), render(root)) }, 'Hoje'),
      ),
    ),
    h('div', { class: 'calendar' }, SEMANA_DIAS.map((d) => h('div', { class: 'cal-head' }, d)), cells),
  );
}

import { catVar } from '../cats.js';
import { h, mount } from '../ui.js';
import * as store from '../store.js';
import { ymd, pad, addDays, dow, DIAS } from '../util.js';
import { eventoForm } from '../forms.js';

let cursor = new Date(new Date().getFullYear(), new Date().getMonth(), 1);

export function render(root) {
  const first = new Date(cursor);
  const gridStart = addDays(first, -dow(first));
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
  store.list('task').filter((t) => !t.done).forEach((t) => add(t.prazo, { text: t.titulo, cat: t.cat }));
  store.list('goal').forEach((g) => add(g.prazo, { text: `Meta: ${g.titulo}`, cat: g.cat }));
  store.list('evento').forEach((e) => add(e.data, { text: `${e.hora ? e.hora + ' ' : ''}${e.titulo}`, cat: e.cat, edit: e }));

  const cells = Array.from({ length: 42 }, (_, i) => {
    const d = addDays(gridStart, i);
    const ds = ymd(d);
    const inMonth = d.getMonth() === cursor.getMonth();
    const list = items.get(ds) || [];
    return h(
      'div',
      { class: 'day' + (inMonth ? '' : ' dim') + (ds === todayStr ? ' today' : ''), role: 'group', 'aria-label': d.toLocaleDateString('pt-BR', { day: 'numeric', month: 'long' }) },
      h('button', { class: 'day-num', onclick: () => { location.hash = '#/hoje?data=' + ds; }, 'aria-label': `Abrir folha de ${d.getDate()}` }, String(d.getDate())),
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
      h('div', {}, h('h1', {}, 'Calendário'), h('p', { class: 'muted' }, 'Provas, prazos, tarefas e compromissos. Toque no número para abrir a Folha do Dia; use + para criar um evento.')),
      h(
        'div',
        { class: 'head-actions' },
        h('button', { class: 'btn', onclick: () => ((cursor = new Date(cursor.getFullYear(), cursor.getMonth() - 1, 1)), render(root)) }, 'Anterior'),
        h('strong', { class: 'month' }, month),
        h('button', { class: 'btn', onclick: () => ((cursor = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1)), render(root)) }, 'Próximo'),
        h('button', { class: 'btn', onclick: () => ((cursor = new Date(new Date().getFullYear(), new Date().getMonth(), 1)), render(root)) }, 'Hoje'),
      ),
    ),
    h('div', { class: 'calendar' }, DIAS.map((d) => h('div', { class: 'cal-head' }, d)), cells),
  );
}

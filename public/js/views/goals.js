import { h, mount, bubble, chip, bar, empty, sortable, dragHandle } from '../ui.js';
import * as store from '../store.js';
import { CATS, catById } from '../cats.js';
import { ymd, parseYmd, fmtDate } from '../util.js';
import { taskProgress } from '../stats.js';
import { goalForm, taskForm } from '../forms.js';

let filter = 'todas';

function deadline(prazo) {
  if (!prazo) return null;
  const days = Math.round((parseYmd(prazo) - parseYmd(ymd())) / 86400000);
  const when = days < 0 ? `venceu há ${-days} dia${days === -1 ? '' : 's'}` : days === 0 ? 'vence hoje' : `faltam ${days} dia${days === 1 ? '' : 's'}`;
  return h('span', { class: days < 0 ? 'late' : 'muted' }, `Prazo ${fmtDate(prazo)}, ${when}`);
}

function goalCard(g) {
  const p = taskProgress(g);
  const tasks = store.list('task').filter((t) => t.goalId === g.id).sort((a, b) => Number(a.ordem ?? 9999) - Number(b.ordem ?? 9999) || Number(a.done) - Number(b.done) || (a.prazo || '9').localeCompare(b.prazo || '9'));
  return h(
    'article',
    { class: 'goal', 'data-sort-item': '', 'data-sort-id': g.id },
    h(
      'div',
      { class: 'goal-head' },
      h('h3', {}, dragHandle('Reordenar meta ' + g.titulo), g.titulo),
      h('div', { class: 'goal-actions' }, h('button', { class: 'btn ghost small', onclick: () => goalForm(g), 'aria-label': `Editar meta ${g.titulo}` }, 'Editar')),
    ),
    g.medida ? h('p', { class: 'muted' }, `Medida: ${g.medida}`) : null,
    deadline(g.prazo),
    h('div', { class: 'goal-progress' }, bar(p.pct, g.cat, `Progresso de ${g.titulo}`), h('span', { class: 'pct' }, p.auto ? `${p.done} de ${p.total} tarefas` : `${p.pct}%`)),
    tasks.length
      ? h(
          'ul',
          { class: 'rows tight sortable-tasks' },
          tasks.map((t) =>
            h(
              'li',
              { class: 'row' + (t.done ? ' is-done' : ''), 'data-sort-item': '', 'data-sort-id': t.id },
              dragHandle('Reordenar tarefa ' + t.titulo),
              bubble({ id: t.id, checked: t.done, label: t.titulo, cat: g.cat, onToggle: (v) => store.patch(t.id, { done: v }) }),
              h('span', { class: 'grow' }, t.titulo),
              t.prazo ? h('span', { class: !t.done && t.prazo < ymd() ? 'late' : 'time' }, fmtDate(t.prazo)) : null,
              h('div', { class: 'task-actions' }, h('button', { class: 'btn ghost small', onclick: () => taskForm(t), 'aria-label': `Editar tarefa ${t.titulo}` }, 'Editar')),
            ),
          ),
        )
      : null,
    h('button', { class: 'btn small', onclick: () => taskForm(null, { goalId: g.id, cat: g.cat }) }, 'Adicionar tarefa'),
  );
}

export function render(root) {
  const goals = store.list('goal');
  const loose = store.list('task').filter((t) => !t.goalId || !goals.some((g) => g.id === t.goalId)).sort((a, b) => Number(a.ordem ?? 9999) - Number(b.ordem ?? 9999) || Number(a.done) - Number(b.done) || (a.prazo || '9').localeCompare(b.prazo || '9'));

  const filters = h(
    'div',
    { class: 'filters', role: 'group', 'aria-label': 'Filtrar por categoria' },
    [{ id: 'todas', nome: 'Todas' }, ...CATS].map((c) =>
      h('button', { class: 'btn small' + (filter === c.id ? ' on' : ''), 'aria-pressed': String(filter === c.id), onclick: () => ((filter = c.id), render(root)) }, c.nome),
    ),
  );

  const sections = CATS.filter((c) => filter === 'todas' || filter === c.id)
    .map((c) => {
      const gs = goals
        .filter((g) => g.cat === c.id)
        .sort((a, b) => (Number(a.ordem ?? 9999) - Number(b.ordem ?? 9999)) || (a.prazo || '9999').localeCompare(b.prazo || '9999') || a.titulo.localeCompare(b.titulo, 'pt-BR'));
      if (!gs.length) return null;
      return h('section', { class: 'cat-block', vars: { '--tint': `var(--c-${c.id})` } }, h('h2', {}, c.nome), h('div', { class: 'goal-list sortable-goals' }, gs.map((goal) => goalCard(goal))));
    })
    .filter(Boolean);

  const looseBlock =
    loose.length && filter === 'todas'
      ? h(
          'section',
          { class: 'cat-block neutral' },
          h('h2', {}, 'Tarefas soltas'),
          h(
            'ul',
            { class: 'rows sortable-loose' },
            loose.map((t) =>
              h(
                'li',
                { class: 'row' + (t.done ? ' is-done' : ''), 'data-sort-item': '', 'data-sort-id': t.id },
                dragHandle('Reordenar tarefa ' + t.titulo),
                bubble({ id: t.id, checked: t.done, label: t.titulo, cat: t.cat, onToggle: (v) => store.patch(t.id, { done: v }) }),
                h('span', { class: 'grow' }, t.titulo),
                chip(t.cat),
                t.prazo ? h('span', { class: 'time' }, fmtDate(t.prazo)) : null,
                h('div', { class: 'task-actions' }, h('button', { class: 'btn ghost small', onclick: () => taskForm(t) }, 'Editar')),
              ),
            ),
          ),
        )
      : null;

  mount(
    root,
    h(
      'header',
      { class: 'page-head row-head' },
      h('div', {}, h('h1', {}, 'Metas'), h('p', { class: 'muted' }, 'Cada meta tem prazo, medida e tarefas. Meta sem medida vira desejo.')),
      h('div', { class: 'head-actions' }, h('button', { class: 'btn', onclick: () => taskForm() }, 'Nova tarefa'), h('button', { class: 'btn primary', onclick: () => goalForm() }, 'Nova meta')),
    ),
    filters,
    sections.length || looseBlock ? [sections, looseBlock] : empty('Nenhuma meta nesta categoria ainda.', h('button', { class: 'btn primary', onclick: () => goalForm() }, 'Criar meta')),
  );
  const saveOrder = (type) => (ids) => {
    const records = new Map(store.list(type).map((item) => [item.id, item]));
    ids.forEach((id, index) => {
      const item = records.get(id);
      if (item) store.save(type, { ...item, ordem: index + 1 }, id);
    });
    render(root);
  };
  root.querySelectorAll('.sortable-goals').forEach((list) => sortable(list, saveOrder('goal')));
  root.querySelectorAll('.sortable-tasks, .sortable-loose').forEach((list) => sortable(list, saveOrder('task')));
}

import { h, mount, bubble, chip, bar, empty } from '../ui.js';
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

function goalCard(g, move, moveTask) {
  const p = taskProgress(g);
  const tasks = store.list('task').filter((t) => t.goalId === g.id).sort((a, b) => Number(a.ordem ?? 9999) - Number(b.ordem ?? 9999) || Number(a.done) - Number(b.done) || (a.prazo || '9').localeCompare(b.prazo || '9'));
  return h(
    'article',
    { class: 'goal' },
    h(
      'div',
      { class: 'goal-head' },
      h('h3', {}, g.titulo),
      h('div', { class: 'goal-actions' }, move, h('button', { class: 'btn ghost small', onclick: () => goalForm(g), 'aria-label': `Editar meta ${g.titulo}` }, 'Editar')),
    ),
    g.medida ? h('p', { class: 'muted' }, `Medida: ${g.medida}`) : null,
    deadline(g.prazo),
    h('div', { class: 'goal-progress' }, bar(p.pct, g.cat, `Progresso de ${g.titulo}`), h('span', { class: 'pct' }, p.auto ? `${p.done} de ${p.total} tarefas` : `${p.pct}%`)),
    tasks.length
      ? h(
          'ul',
          { class: 'rows tight' },
          tasks.map((t, index) =>
            h(
              'li',
              { class: 'row' + (t.done ? ' is-done' : '') },
              bubble({ id: t.id, checked: t.done, label: t.titulo, cat: g.cat, onToggle: (v) => store.patch(t.id, { done: v }) }),
              h('span', { class: 'grow' }, t.titulo),
              t.prazo ? h('span', { class: !t.done && t.prazo < ymd() ? 'late' : 'time' }, fmtDate(t.prazo)) : null,
              h('div', { class: 'task-actions' }, h('button', { class: 'btn ghost small', disabled: index === 0, title: 'Mover para cima', onclick: () => moveTask(tasks, index, -1) }, '↑'), h('button', { class: 'btn ghost small', disabled: index === tasks.length - 1, title: 'Mover para baixo', onclick: () => moveTask(tasks, index, 1) }, '↓'), h('button', { class: 'btn ghost small', onclick: () => taskForm(t), 'aria-label': `Editar tarefa ${t.titulo}` }, 'Editar')),
            ),
          ),
        )
      : null,
    h('button', { class: 'btn small', onclick: () => taskForm(null, { goalId: g.id, cat: g.cat }) }, 'Adicionar tarefa'),
  );
}

export function render(root) {
  const goals = store.list('goal');
  const moveTask = (group, index, delta) => {
    const next = [...group]; const target = index + delta;
    if (target < 0 || target >= next.length) return;
    [next[index], next[target]] = [next[target], next[index]];
    next.forEach((item, i) => store.save('task', { ...item, ordem: i + 1 }, item.id));
  };
  const moveGoal = (group, index, delta) => {
    const next = [...group]; const target = index + delta;
    if (target < 0 || target >= next.length) return;
    [next[index], next[target]] = [next[target], next[index]];
    next.forEach((item, i) => store.save('goal', { ...item, ordem: i + 1 }, item.id));
  };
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
      return h('section', { class: 'cat-block', vars: { '--tint': `var(--c-${c.id})` } }, h('h2', {}, c.nome), h('div', { class: 'goal-list' }, gs.map((goal, index) => goalCard(goal, h('div', { class: 'goal-order' }, h('button', { class: 'btn ghost small', disabled: index === 0, title: 'Mover para cima', onclick: () => moveGoal(gs, index, -1) }, '↑'), h('button', { class: 'btn ghost small', disabled: index === gs.length - 1, title: 'Mover para baixo', onclick: () => moveGoal(gs, index, 1) }, '↓')), moveTask))));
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
            { class: 'rows' },
            loose.map((t, index) =>
              h(
                'li',
                { class: 'row' + (t.done ? ' is-done' : '') },
                bubble({ id: t.id, checked: t.done, label: t.titulo, cat: t.cat, onToggle: (v) => store.patch(t.id, { done: v }) }),
                h('span', { class: 'grow' }, t.titulo),
                chip(t.cat),
                t.prazo ? h('span', { class: 'time' }, fmtDate(t.prazo)) : null,
                h('div', { class: 'task-actions' }, h('button', { class: 'btn ghost small', disabled: index === 0, title: 'Mover para cima', onclick: () => moveTask(loose, index, -1) }, '↑'), h('button', { class: 'btn ghost small', disabled: index === loose.length - 1, title: 'Mover para baixo', onclick: () => moveTask(loose, index, 1) }, '↓'), h('button', { class: 'btn ghost small', onclick: () => taskForm(t) }, 'Editar')),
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
}

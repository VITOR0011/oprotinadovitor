import { h, mount, bubble, chip, bar, empty, sortable, dragHandle, info } from '../ui.js';
import * as store from '../store.js';
import { CATS } from '../cats.js';
import { ymd, parseYmd, fmtDate } from '../util.js';
import { taskProgress, streak, habitRate, setTaskState } from '../stats.js';
import { goalForm, taskForm, habitForm } from '../forms.js';

let filter = 'todas';

document.addEventListener('click', (event) => {
  document.querySelectorAll('.task-move-menu[open]').forEach((menu) => {
    if (!menu.contains(event.target)) menu.removeAttribute('open');
  });
});

function deadline(prazo) {
  if (!prazo) return null;
  const days = Math.round((parseYmd(prazo) - parseYmd(ymd())) / 86400000);
  const when = days < 0
    ? 'venceu há ' + (-days) + ' dia' + (days === -1 ? '' : 's')
    : days === 0 ? 'vence hoje' : 'faltam ' + days + ' dia' + (days === 1 ? '' : 's');
  return h('span', { class: days < 0 ? 'late' : 'muted' }, 'Prazo ' + fmtDate(prazo) + ' · ' + when);
}

function taskRow(task, cat, loose = false) {
  const source = task.sourceItemId ? store.get(task.sourceItemId) : null;
  const sourceLink = source
    ? h('a', {
        class: 'task-source-link',
        href: '#/central?area=' + encodeURIComponent(task.sourceArea || source.area) + '&tab=plan',
        title: 'Abrir plano de origem na Central',
      }, 'Central: ' + source.title)
    : null;
  const destinations = [
    ...(task.goalId ? [{ id: '', label: 'Tarefas avulsas' }] : []),
    ...store.list('goal')
      .filter((goal) => goal.id !== task.goalId)
      .map((goal) => ({ id: goal.id, label: goal.titulo })),
  ];
  const moveMenu = destinations.length
    ? h('details', { class: 'task-move-menu' },
        h('summary', { class: 'btn ghost small' }, 'Mover'),
        h('div', { class: 'task-move-menu-list' }, destinations.map((destination) =>
          h('button', {
            type: 'button',
            class: 'btn',
            onclick: () => {
              moveMenu.removeAttribute('open');
              const targetGoal = destination.id ? store.get(destination.id) : null;
              store.patch(task.id, {
                goalId: destination.id,
                cat: targetGoal?.cat || task.cat,
                ordem: 9999,
              });
              toast('Tarefa movida para ' + destination.label.toLowerCase() + '.');
            },
          }, destination.label),
        )),
      )
    : null;
  return h('li', {
    class: 'row task-row' + (task.done ? ' is-done' : '') + (task.naoFeita ? ' is-failed' : ''),
    'data-sort-item': '',
    'data-sort-id': task.id,
  },
    dragHandle('Reordenar tarefa ' + task.titulo),
    bubble({
      id: task.id,
      checked: !!task.done,
      failed: !!task.naoFeita,
      label: task.titulo,
      cat,
      onState: (next) => setTaskState(task.id, next),
    }),
    h('span', { class: 'grow task-title' }, task.titulo),
    h('div', { class: 'task-meta' },
      task.prazo ? h('span', {
        class: !task.done && !task.naoFeita && task.prazo < ymd() ? 'late' : 'time',
      }, fmtDate(task.prazo)) : null,
      task.hora ? h('span', { class: 'time' }, task.fim ? task.hora + '–' + task.fim : task.hora) : task.fim ? h('span', { class: 'time' }, 'até ' + task.fim) : null,
      loose ? chip(task.cat) : null,
      sourceLink,
    ),
    h('div', { class: 'task-actions' },
      moveMenu,
      h('button', {
        class: 'btn ghost small',
        onclick: () => taskForm(task),
        'aria-label': 'Editar tarefa ' + task.titulo,
      }, 'Editar'),
    ),
  );
}

function goalCard(goal) {
  const progress = taskProgress(goal);
  const tasks = store.list('task')
    .filter((task) => task.goalId === goal.id)
    .sort((a, b) =>
      Number(a.ordem ?? 9999) - Number(b.ordem ?? 9999)
      || Number(a.done) - Number(b.done)
      || (a.prazo || '9').localeCompare(b.prazo || '9'),
    );

  const habits = store.list('habit').filter((x) => x.goalId === goal.id);
  return h('article', {
    class: 'goal goal-card',
    'data-sort-item': '',
    'data-sort-id': goal.id,
    vars: { '--goal-tint': 'var(--c-' + goal.cat + ')' },
  },
    h('div', { class: 'goal-head' },
      h('div', { class: 'goal-title-wrap' },
        h('h3', {}, dragHandle('Reordenar meta ' + goal.titulo), h('span', {}, goal.titulo)),
        deadline(goal.prazo),
      ),
      h('button', {
        class: 'btn ghost small',
        onclick: () => goalForm(goal),
        'aria-label': 'Editar meta ' + goal.titulo,
      }, 'Editar meta'),
    ),
    goal.medida ? h('p', { class: 'goal-measure' }, h('strong', {}, 'Resultado esperado: '), goal.medida) : null,
    goal.notas ? h('p', { class: 'goal-notes' }, goal.notas) : null,
    h('div', { class: 'goal-progress' },
      bar(progress.pct, goal.cat, 'Progresso de ' + goal.titulo),
      h('span', { class: 'pct' }, progress.auto
        ? progress.done + ' de ' + progress.total + ' tarefas'
        : progress.pct + '% manual'),
    ),
    h('div', { class: 'goal-task-heading' },
      h('strong', {}, 'Hábitos desta meta'),
      h('button', { class: 'btn ghost small', onclick: () => habitForm(null, { goalId: goal.id, cat: goal.cat }) }, '＋ Novo hábito'),
    ),
    habits.length
      ? h('ul', { class: 'rows tight goal-habits' }, habits.map((x) => {
          const r = habitRate(x);
          return h('li', { class: 'row' },
            h('button', { class: 'grow linklike', onclick: () => habitForm(x) }, x.nome),
            h('span', { class: 'muted small-text' }, r.scheduled ? r.pct + '% em 30 dias' : 'sem dados'),
            h('span', { class: 'time', title: 'Sequência atual' }, streak(x) + ' seguidos'));
        }))
      : h('p', { class: 'muted goal-no-tasks' }, 'Nenhum hábito ligado. Crie um aqui ou escolha esta meta ao editar um hábito.'),
    h('div', { class: 'goal-task-heading' },
      h('strong', {}, 'Próximas ações'),
      h('span', { class: 'muted small-text' }, tasks.length ? tasks.length + ' cadastradas' : 'Nenhuma tarefa ainda'),
    ),
    tasks.length
      ? h('ul', { class: 'rows tight sortable-tasks' }, tasks.map((task) => taskRow(task, goal.cat)))
      : h('p', { class: 'muted goal-no-tasks' }, 'Divida esse resultado em ações menores para acompanhar o avanço.'),
    h('button', {
      class: 'btn small goal-add-task',
      onclick: () => taskForm(null, { goalId: goal.id, cat: goal.cat }),
    }, 'Adicionar próxima ação'),
  );
}

export function render(root) {
  const goals = store.list('goal');
  const goalIds = new Set(goals.map((goal) => goal.id));
  const loose = store.list('task')
    .filter((task) => !task.goalId || !goalIds.has(task.goalId))
    .sort((a, b) =>
      Number(a.ordem ?? 9999) - Number(b.ordem ?? 9999)
      || Number(a.done) - Number(b.done)
      || (a.prazo || '9').localeCompare(b.prazo || '9'),
    );

  const filters = h('div', {
    class: 'filters',
    role: 'group',
    'aria-label': 'Filtrar metas por categoria',
  },
    [{ id: 'todas', nome: 'Todas' }, ...CATS].map((category) =>
      h('button', {
        class: 'btn small' + (filter === category.id ? ' on' : ''),
        'aria-pressed': String(filter === category.id),
        onclick: () => ((filter = category.id), render(root)),
      }, category.nome),
    ),
  );

  const sections = CATS.filter((category) => filter === 'todas' || filter === category.id)
    .map((category) => {
      const categoryGoals = goals
        .filter((goal) => goal.cat === category.id)
        .sort((a, b) =>
          Number(a.ordem ?? 9999) - Number(b.ordem ?? 9999)
          || (a.prazo || '9999').localeCompare(b.prazo || '9999')
          || a.titulo.localeCompare(b.titulo, 'pt-BR'),
        );
      if (!categoryGoals.length) return null;
      return h('section', {
        class: 'cat-block goal-category',
        vars: { '--tint': 'var(--c-' + category.id + ')' },
      },
        h('h2', {}, category.nome),
        h('div', { class: 'goal-list sortable-goals' }, categoryGoals.map(goalCard)),
      );
    })
    .filter(Boolean);

  const looseBlock = filter === 'todas'
    ? h('section', { class: 'loose-tasks-section' },
        h('div', { class: 'loose-tasks-heading' },
          h('div', {}, h('h2', {}, 'Tarefas avulsas', info('Ações pontuais que não fazem parte de uma meta maior.'))),
          h('button', { class: 'btn primary', onclick: () => taskForm() }, 'Nova tarefa'),
        ),
        loose.length
          ? h('ul', { class: 'rows sortable-loose' }, loose.map((task) => taskRow(task, task.cat, true)))
          : empty('Nenhuma tarefa avulsa. Você também pode adicionar tarefas dentro de uma meta.', h('button', { class: 'btn', onclick: () => taskForm() }, 'Criar tarefa avulsa')),
      )
    : null;

  mount(root,
    h('header', { class: 'page-head row-head' },
      h('div', {}, h('h1', {}, 'Metas e tarefas', info('Defina um resultado, transforme-o em ações e acompanhe o avanço.'))),
      h('div', { class: 'head-actions' },
        h('button', { class: 'btn', onclick: () => taskForm() }, 'Nova tarefa avulsa'),
        h('button', { class: 'btn primary', onclick: () => goalForm() }, 'Nova meta'),
      ),
    ),
    h('section', { class: 'concept-guide', 'aria-label': 'Diferença entre metas, tarefas e hábitos' },
      h('div', {}, h('strong', {}, 'Meta'), h('p', {}, 'Um resultado maior que você quer alcançar. Ex.: conquistar uma medalha.')),
      h('div', {}, h('strong', {}, 'Tarefa'), h('p', {}, 'Uma ação pontual que ajuda a avançar. Ex.: resolver uma prova antiga.')),
      h('div', {}, h('strong', {}, 'Hábito'), h('p', {}, 'Uma ação que se repete em dias definidos. Ex.: estudar matemática toda manhã.')),
    ),
    filters,
    sections.length || looseBlock
      ? [sections, looseBlock]
      : empty('Nenhuma meta nesta categoria. Crie um resultado que deseja alcançar.', h('button', { class: 'btn primary', onclick: () => goalForm() }, 'Criar meta')),
  );

  const saveOrder = (type) => (ids) => {
    const records = new Map(store.list(type).map((item) => [item.id, item]));
    const updates = ids.map((id, index) => {
      const item = records.get(id);
      return item ? { id, data: { ...item, ordem: index + 1 } } : null;
    }).filter(Boolean);
    store.saveMany(type, updates);
  };
  root.querySelectorAll('.sortable-goals').forEach((list) => sortable(list, saveOrder('goal')));
  root.querySelectorAll('.sortable-tasks, .sortable-loose').forEach((list) => sortable(list, saveOrder('task')));
}

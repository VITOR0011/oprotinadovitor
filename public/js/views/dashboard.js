import { h, mount, chip, bar, empty, toast } from '../ui.js';
import * as store from '../store.js';
import { ymd, parseYmd, fmtLong, fmtDate, fmtH, toMin } from '../util.js';
import { habitsOn, isDone, effectiveMinutes, settings } from '../stats.js';
import { taskForm } from '../forms.js';

const dateLabel = (date) => fmtLong(parseYmd(date));

function taskRow(task, today) {
  return h('li', { class: 'row' + (task.done ? ' is-done' : '') },
    h('button', {
      class: 'bubble',
      type: 'button',
      role: 'checkbox',
      'aria-checked': String(!!task.done),
      'aria-label': task.done ? 'Marcar como pendente' : 'Concluir tarefa',
      onclick: () => store.patch(task.id, { done: !task.done }),
    }, h('span', { class: 'bubble-fill' })),
    h('button', { class: 'grow linklike', onclick: () => taskForm(task) }, task.titulo),
    task.hora ? h('span', { class: 'time' }, task.hora) : null,
    task.prazo && task.prazo < today && !task.done ? h('span', { class: 'late' }, 'atrasada') : null,
    chip(task.cat),
  );
}

function metric(label, value, detail) {
  return h('article', { class: 'overview-metric' },
    h('span', { class: 'muted' }, label),
    h('strong', {}, value),
    h('small', { class: 'muted' }, detail),
  );
}

export function render(root) {
  const today = ymd();
  const S = settings();
  const tasks = store.list('task');
  const due = tasks.filter((t) => t.prazo === today).sort((a, b) => (toMin(a.hora) ?? 1440) - (toMin(b.hora) ?? 1440));
  const overdue = tasks.filter((t) => !t.done && t.prazo && t.prazo < today).sort((a, b) => a.prazo.localeCompare(b.prazo));
  const habits = habitsOn(today);
  const habitsDone = habits.filter((x) => isDone(x.id, today)).length;
  const minutes = effectiveMinutes(today);
  const goals = store.list('goal');
  const sessions = store.list('session').filter((s) => s.date === today);
  const blocks = store.list('bloco').filter((b) => (b.days ?? []).includes((new Date().getDay() + 6) % 7));
  const events = store.list('evento').filter((e) => e.data === today);
  const completedTasks = due.filter((t) => t.done).length;
  const pct = due.length ? Math.round(completedTasks / due.length * 100) : 0;
  const nextItems = [
    ...tasks.filter((t) => !t.done && t.prazo > today).map((t) => ({ date: t.prazo, time: t.hora || '23:59', title: t.titulo, kind: 'Tarefa' })),
    ...store.list('evento').filter((e) => e.data > today).map((e) => ({ date: e.data, time: e.hora || '23:59', title: e.titulo, kind: 'Compromisso' })),
    ...goals.filter((g) => g.prazo && g.prazo > today).map((g) => ({ date: g.prazo, time: '23:59', title: g.titulo, kind: 'Prazo de meta' })),
    ...store.list('olimp').flatMap((o) => [
      o.inscricao > today ? { date: o.inscricao, time: '23:59', title: 'Inscrições: ' + o.nome, kind: 'Olimpíada' } : null,
      o.prova > today ? { date: o.prova, time: '23:59', title: 'Prova: ' + o.nome, kind: 'Olimpíada' } : null,
    ].filter(Boolean)),
  ].sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time)).slice(0, 7);

  const greeting = new Date().getHours() < 12 ? 'Bom dia' : new Date().getHours() < 18 ? 'Boa tarde' : 'Boa noite';
  const header = h('header', { class: 'overview-hero' },
    h('div', { class: 'overview-kicker' }, 'SUA ROTINA EM UM SÓ LUGAR'),
    h('p', { class: 'overview-greeting' }, greeting + '.'),
    h('h1', {}, 'Uma vida bem organizada começa pelo dia de hoje.'),
    h('p', { class: 'muted' }, dateLabel(today)),
    h('div', { class: 'overview-actions' },
      h('a', { class: 'btn primary big', href: '#/hoje' }, 'Abrir folha diária'),
      h('a', { class: 'btn', href: '#/calendario' }, 'Ver calendário'),
      h('a', { class: 'btn ghost', href: '#/caderno' }, 'Importar caderno'),
      h('a', { class: 'btn ghost', href: '#/tutorial' }, 'Tutorial'),
    ),
  );

  const taskSection = h('section', { class: 'overview-panel' },
    h('div', { class: 'block-head' },
      h('div', {}, h('p', { class: 'overview-kicker' }, 'EXECUÇÃO'), h('h2', {}, 'O que precisa acontecer hoje')),
      h('a', { class: 'text-link', href: '#/hoje' }, 'Abrir folha completa →'),
    ),
    h('div', { class: 'overview-progress-head' },
      h('span', { class: 'muted' }, due.length ? `${completedTasks} de ${due.length} tarefas concluídas` : 'Nenhuma tarefa com prazo para hoje'),
      h('strong', {}, `${pct}%`),
    ),
    bar(pct, null, 'Tarefas concluídas hoje'),
    due.length ? h('ul', { class: 'rows overview-rows' }, due.slice(0, 5).map((t) => taskRow(t, today))) : empty('Seu dia ainda não tem tarefas específicas.', h('button', { class: 'btn small', onclick: () => taskForm(null, { prazo: today }) }, 'Adicionar tarefa de hoje')),
    due.length > 5 ? h('a', { class: 'text-link', href: '#/hoje' }, `Ver mais ${due.length - 5} tarefas`) : null,
  );

  const habitSection = h('section', { class: 'overview-panel' },
    h('div', { class: 'block-head' }, h('div', {}, h('p', { class: 'overview-kicker' }, 'CONSTÂNCIA'), h('h2', {}, 'Hábitos de hoje')), h('a', { class: 'text-link', href: '#/habitos' }, 'Gerenciar →')),
    h('div', { class: 'overview-progress-head' }, h('span', { class: 'muted' }, `${habitsDone} de ${habits.length} realizados`), h('strong', {}, habits.length ? `${Math.round(habitsDone / habits.length * 100)}%` : '—')),
    bar(habits.length ? habitsDone / habits.length * 100 : 0, 'espiritual', 'Hábitos realizados'),
    habits.length ? h('ul', { class: 'rows overview-rows' }, habits.slice(0, 6).map((habit) => {
      const done = isDone(habit.id, today);
      return h('li', { class: 'row' + (done ? ' is-done' : '') },
        h('button', { class: 'bubble', type: 'button', role: 'checkbox', 'aria-checked': String(done), 'aria-label': done ? 'Marcar como pendente' : 'Concluir hábito', onclick: () => store.save('log', { habitId: habit.id, date: today, done: !done }, `log:${habit.id}:${today}`) }, h('span', { class: 'bubble-fill' })),
        h('span', { class: 'grow' }, habit.nome),
        habit.hora ? h('span', { class: 'time' }, habit.hora) : null,
      );
    })) : empty('Cadastre hábitos para acompanhar sua constância.', h('a', { class: 'btn small', href: '#/habitos' }, 'Criar hábitos')),
  );

  const studySection = h('section', { class: 'overview-panel overview-study' },
    h('p', { class: 'overview-kicker' }, 'APRENDIZADO'),
    h('h2', {}, 'Estudo de hoje'),
    h('strong', { class: 'overview-study-number' }, fmtH(minutes)),
    h('p', { class: 'muted' }, `Meta diária: ${S.meta}h · limite: ${S.teto}h`),
    bar(Math.min(100, minutes / (S.meta * 60) * 100), 'obmep', 'Progresso da meta de estudo'),
    h('p', { class: 'muted' }, `${sessions.length} sessão(ões) registrada(s)`),
    h('a', { class: 'btn small', href: '#/estudo' }, 'Abrir área de estudos'),
  );

  const lifeSection = h('section', { class: 'overview-panel' },
    h('p', { class: 'overview-kicker' }, 'PLANEJAMENTO'),
    h('h2', {}, 'Visão da sua vida'),
    h('div', { class: 'overview-metrics' },
      metric('Objetivos ativos', String(goals.length), 'Em todas as categorias'),
      metric('Blocos recorrentes', String(blocks.length), 'Na rotina semanal de hoje'),
      metric('Compromissos', String(events.length), 'Registrados para hoje'),
    ),
    h('div', { class: 'overview-shortcuts' },
      h('a', { href: '#/metas' }, 'Objetivos e metas'),
      h('a', { href: '#/semana' }, 'Planejamento semanal'),
      h('a', { href: '#/olimpiadas' }, 'Olimpíadas'),
      h('a', { href: '#/revisao' }, 'Balanço semanal'),
    ),
  );

  const nextSection = h('section', { class: 'overview-panel' },
    h('div', { class: 'block-head' }, h('div', {}, h('p', { class: 'overview-kicker' }, 'ADiante'), h('h2', {}, 'Próximos dias'))),
    nextItems.length ? h('ul', { class: 'rows' }, nextItems.map((item) => h('li', { class: 'row' },
      h('span', { class: 'time' }, fmtDate(item.date)),
      h('span', { class: 'grow' }, item.title),
      h('span', { class: 'muted' }, item.kind),
    ))) : empty('Nenhuma tarefa ou compromisso futuro cadastrado.'),
  );

  const overdueSection = overdue.length ? h('section', { class: 'overview-alert' },
    h('div', {}, h('strong', {}, `${overdue.length} tarefa(s) atrasada(s)`), h('p', { class: 'muted' }, 'Decida se ainda são relevantes: conclua, reprograme ou descarte.')),
    h('a', { class: 'btn small', href: '#/hoje' }, 'Resolver pendências'),
  ) : null;

  mount(root,
    header,
    overdueSection,
    h('div', { class: 'overview-grid' }, taskSection, habitSection),
    h('div', { class: 'overview-grid overview-grid-secondary' }, studySection, lifeSection),
    nextSection,
    h('p', { class: 'overview-footnote' }, 'Planeje com intenção. Execute com presença. Revise sem se enganar.'),
  );
}

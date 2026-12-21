import { h, mount, chip, bar, bubble, empty } from '../ui.js';
import * as store from '../store.js';
import { ymd, parseYmd, fmtLong, fmtDate, fmtH, toMin, dow } from '../util.js';
import { habitsOn, habitLogId, isDone, effectiveMinutes, settings } from '../stats.js';
import { taskForm } from '../forms.js';

const timeLabel = (x) => (x.hora ? (x.fim ? x.hora + '–' + x.fim : x.hora) : '');

export function render(root) {
  const today = ymd();
  const S = settings();
  const tasks = store.list('task');
  const overdue = tasks.filter((t) => !t.done && t.prazo && t.prazo < today).sort((a, b) => a.prazo.localeCompare(b.prazo));
  const wd = dow(new Date());

  // Hábitos e tarefas de hoje numa lista só: sem horário primeiro, depois por horário.
  const plan = [
    ...habitsOn(today).map((x) => ({ kind: 'habit', x, id: x.id, nome: x.nome, cat: x.cat, hora: x.hora, fim: x.fim, order: Number(x.ordem ?? 9999), done: isDone(x.id, today) })),
    ...tasks.filter((t) => t.prazo === today).map((t) => ({ kind: 'task', x: t, id: t.id, nome: t.titulo, cat: t.cat, hora: t.hora, fim: t.fim, order: 10000 + Number(t.ordemDia ?? t.ordem ?? 9999), done: !!t.done })),
  ].sort((a, b) => {
    const am = toMin(a.hora), bm = toMin(b.hora);
    if (am == null && bm == null) return a.order - b.order;
    if (am == null) return -1;
    if (bm == null) return 1;
    return am - bm;
  });
  const done = plan.filter((i) => i.done).length;
  const pct = plan.length ? Math.round((done / plan.length) * 100) : 0;
  // Pendentes primeiro; concluídos descem para não ocupar o topo.
  const shown = [...plan.filter((i) => !i.done), ...plan.filter((i) => i.done)].slice(0, 8);

  const agenda = [
    ...store.list('bloco').filter((b) => (b.days ?? []).includes(wd)).map((b) => ({ ini: b.inicio, fim: b.fim, nome: b.nome, cat: b.cat })),
    ...store.list('evento').filter((e) => e.data === today).map((e) => ({ ini: e.hora, fim: '', nome: e.titulo, cat: e.cat })),
  ].sort((a, b) => (toMin(a.ini) ?? 1e4) - (toMin(b.ini) ?? 1e4));

  const minutes = effectiveMinutes(today);
  const next = [
    ...tasks.filter((t) => !t.done && t.prazo > today).map((t) => ({ date: t.prazo, time: t.hora || '23:59', title: t.titulo, kind: 'Tarefa' })),
    ...store.list('evento').filter((e) => e.data > today).map((e) => ({ date: e.data, time: e.hora || '23:59', title: e.titulo, kind: 'Compromisso' })),
    ...store.list('goal').filter((g) => g.prazo && g.prazo > today).map((g) => ({ date: g.prazo, time: '23:59', title: g.titulo, kind: 'Meta' })),
    ...store.list('olimp').flatMap((o) => [
      o.inscricao > today ? { date: o.inscricao, time: '23:59', title: 'Inscrições: ' + o.nome, kind: 'Olimpíada' } : null,
      o.prova > today ? { date: o.prova, time: '23:59', title: 'Prova: ' + o.nome, kind: 'Olimpíada' } : null,
    ].filter(Boolean)),
  ].sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time)).slice(0, 6);

  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Bom dia' : hour < 18 ? 'Boa tarde' : 'Boa noite';

  const planRows = shown.map((i) => h('li', { class: 'row' + (i.done ? ' is-done' : '') },
    bubble({
      id: i.kind === 'habit' ? habitLogId(i.id, today) : i.id,
      checked: i.done, label: i.nome, cat: i.cat,
      onToggle: (v) => (i.kind === 'habit'
        ? store.save('log', { habitId: i.id, date: today, done: v }, habitLogId(i.id, today))
        : store.patch(i.id, { done: v })),
    }),
    i.kind === 'task' ? h('button', { class: 'grow linklike', onclick: () => taskForm(i.x) }, i.nome) : h('span', { class: 'grow' }, i.nome),
    timeLabel(i) ? h('span', { class: 'time' }, timeLabel(i)) : null,
  ));

  mount(root,
    h('header', { class: 'page-head row-head' },
      h('div', {}, h('h1', {}, greeting), h('p', { class: 'muted' }, fmtLong(parseYmd(today)))),
      h('div', { class: 'head-actions' },
        h('a', { class: 'btn primary', href: '#/semana' }, 'Planejar a semana'),
        h('a', { class: 'btn', href: '#/caderno' }, 'Importar caderno'),
      ),
    ),
    overdue.length ? h('section', { class: 'overview-alert' },
      h('div', {}, h('strong', {}, `${overdue.length} tarefa${overdue.length > 1 ? 's' : ''} atrasada${overdue.length > 1 ? 's' : ''}`), h('p', { class: 'muted' }, 'Conclua, mude a data ou apague.')),
      h('a', { class: 'btn small', href: '#/hoje' }, 'Resolver'),
    ) : null,
    h('div', { class: 'home-grid' },
      h('section', { class: 'home-panel' },
        h('div', { class: 'block-head' }, h('h2', {}, 'Hoje'), h('a', { class: 'text-link', href: '#/hoje' }, 'Abrir folha do dia')),
        h('div', { class: 'home-progress' }, h('span', { class: 'muted' }, plan.length ? `${done} de ${plan.length} feitos` : 'Nada planejado'), h('strong', {}, plan.length ? pct + '%' : '')),
        bar(pct, null, 'Hábitos e tarefas de hoje'),
        shown.length ? h('ul', { class: 'rows' }, planRows) : empty('Nada para hoje ainda.', h('button', { class: 'btn small', onclick: () => taskForm(null, { prazo: today }) }, 'Nova tarefa')),
        plan.length > shown.length ? h('a', { class: 'text-link', href: '#/hoje' }, `Ver mais ${plan.length - shown.length}`) : null,
      ),
      h('div', { class: 'home-side' },
        h('section', { class: 'home-panel' },
          h('div', { class: 'block-head' }, h('h2', {}, 'Agenda'), h('a', { class: 'text-link', href: '#/semana' }, 'Semana')),
          agenda.length ? h('ul', { class: 'rows' }, agenda.slice(0, 6).map((a) => h('li', { class: 'row' },
            h('span', { class: 'time' }, a.ini ? (a.fim ? `${a.ini}–${a.fim}` : a.ini) : 'dia todo'),
            h('span', { class: 'grow' }, a.nome), chip(a.cat)))) : empty('Nenhum compromisso fixo hoje.'),
        ),
        h('section', { class: 'home-panel' },
          h('div', { class: 'block-head' }, h('h2', {}, 'Estudo'), h('a', { class: 'text-link', href: '#/estudo' }, 'Detalhes')),
          h('strong', { class: 'home-study' }, fmtH(minutes)),
          bar(Math.min(100, minutes / (S.meta * 60) * 100), 'obmep', 'Progresso da meta de estudo'),
          h('p', { class: 'muted small-text' }, `Meta ${S.meta}h por dia, limite ${S.teto}h.`),
        ),
      ),
    ),
    h('section', { class: 'home-panel' },
      h('div', { class: 'block-head' }, h('h2', {}, 'Próximos dias'), h('a', { class: 'text-link', href: '#/calendario' }, 'Calendário')),
      next.length ? h('ul', { class: 'rows' }, next.map((n) => h('li', { class: 'row' },
        h('span', { class: 'time' }, fmtDate(n.date)), h('span', { class: 'grow' }, n.title), h('span', { class: 'muted' }, n.kind)))) : empty('Nada marcado para os próximos dias.'),
    ),
  );
}

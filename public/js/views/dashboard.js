import { h, mount, chip, bar, bubble, empty } from '../ui.js';
import * as store from '../store.js';
import { ymd, parseYmd, fmtLong, fmtDate, fmtH, toMin, dow } from '../util.js';
import { habitsOn, habitLogId, isDone, effectiveMinutes, settings } from '../stats.js';
import { taskForm, habitForm } from '../forms.js';
import { dayPlan } from '../plan.js';

const timeLabel = (x) => (x.hora ? (x.fim ? x.hora + '–' + x.fim : x.hora) : '');

// Anel de progresso do dia. SVG montado com createElementNS porque `h` só cria HTML.
function progressRing(value) {
  const NS = 'http://www.w3.org/2000/svg';
  const circumference = 2 * Math.PI * 56;
  const circle = (className, offset) => {
    const el = document.createElementNS(NS, 'circle');
    el.setAttribute('class', className);
    el.setAttribute('cx', '68');
    el.setAttribute('cy', '68');
    el.setAttribute('r', '56');
    if (offset !== undefined) el.style.strokeDashoffset = String(offset);
    return el;
  };
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 136 136');
  svg.setAttribute('aria-hidden', 'true');
  svg.append(circle('ring-track'), circle('ring-value', circumference - (Math.min(100, Math.max(0, value)) / 100) * circumference));
  return svg;
}

function openOverdue() {
  const dlg = h('dialog', { class: 'sheet overdue-dialog' });
  const paint = () => {
    const today = ymd();
    const list = store.list('task').filter((t) => !t.done && !t.naoFeita && t.prazo && t.prazo < today).sort((a, b) => a.prazo.localeCompare(b.prazo));
    if (!list.length) return dlg.close();
    dlg.replaceChildren(h('div', { class: 'day-sheet' },
      h('h2', {}, `${list.length} tarefa${list.length > 1 ? 's' : ''} atrasada${list.length > 1 ? 's' : ''}`),
      h('ul', { class: 'overdue-list' }, list.map((t) => h('li', {},
        h('div', { class: 'grow' }, h('strong', {}, t.titulo), h('small', { class: 'muted' }, ` era para ${fmtDate(t.prazo)}${t.hora ? ' às ' + t.hora : ''}`)),
        h('div', { class: 'overdue-actions' },
          h('button', { class: 'btn small primary', onclick: () => { store.patch(t.id, { done: true }); paint(); } }, 'Concluir'),
          h('button', { class: 'btn small', onclick: () => { store.patch(t.id, { prazo: ymd() }); paint(); } }, 'Para hoje'),
          h('button', { class: 'btn small', title: 'Mantém na data original e deixa de cobrar', onclick: () => { store.patch(t.id, { naoFeita: true }); paint(); } }, 'Não concluída'),
          h('button', { class: 'btn small', onclick: () => { dlg.close(); taskForm(t); } }, 'Editar'),
          h('button', { class: 'btn small danger', onclick: () => { if (confirm('Apagar "' + t.titulo + '"?')) { store.remove(t.id); paint(); } } }, 'Apagar'),
        )))),
      h('div', { class: 'actions' }, h('span', { class: 'grow' }), h('button', { class: 'btn', onclick: () => dlg.close() }, 'Fechar')),
    ));
  };
  dlg.addEventListener('close', () => dlg.remove());
  dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
  document.body.append(dlg);
  paint();
  if (dlg.isConnected && !dlg.open) dlg.showModal();
}

export function render(root) {
  const today = ymd();
  const S = settings();
  const tasks = store.list('task');
  const overdue = tasks.filter((t) => !t.done && !t.naoFeita && t.prazo && t.prazo < today).sort((a, b) => a.prazo.localeCompare(b.prazo));
  const wd = dow(new Date());

  // Mesma lista e mesma ordem da Folha do dia.
  const { items: plan } = dayPlan(today);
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
    h('button', { class: 'grow linklike', onclick: () => (i.kind === 'task' ? taskForm(i.x) : habitForm(i.x)) }, i.nome),
    timeLabel(i) ? h('span', { class: 'time' }, timeLabel(i)) : null,
  ));

  mount(root,
    h('section', { class: 'hero' },
      h('div', { class: 'hero-copy' },
        h('p', { class: 'hero-kicker' }, fmtLong(parseYmd(today))),
        h('h1', {}, greeting),
        h('p', { class: 'hero-sub' }, plan.length ? `${done} de ${plan.length} hábitos e tarefas feitos hoje.` : 'Nada planejado para hoje ainda.'),
        h('div', { class: 'hero-actions' },
          h('a', { class: 'btn primary', href: '#/semana' }, 'Planejar a semana'),
          h('a', { class: 'btn', href: '#/hoje' }, 'Abrir folha do dia'),
          h('a', { class: 'btn', href: '#/caderno' }, 'Importar caderno'),
        ),
        h('div', { class: 'stat-row' },
          h('div', { class: 'stat-tile' }, h('strong', {}, plan.length ? pct + '%' : '—'), h('span', {}, 'do dia')),
          h('div', { class: 'stat-tile' }, h('strong', {}, fmtH(minutes)), h('span', {}, 'de estudo')),
          h('div', { class: 'stat-tile' }, h('strong', {}, String(overdue.length)), h('span', {}, overdue.length === 1 ? 'atrasada' : 'atrasadas')),
        ),
      ),
      h('div', { class: 'hero-side' },
        h('div', { class: 'ring' },
          progressRing(pct),
          h('div', { class: 'ring-text' }, h('strong', {}, plan.length ? pct + '%' : '0%'), h('span', {}, 'hoje')),
        ),
      ),
    ),
    overdue.length ? h('section', { class: 'overview-alert' },
      h('div', {}, h('strong', {}, `${overdue.length} tarefa${overdue.length > 1 ? 's' : ''} atrasada${overdue.length > 1 ? 's' : ''}`), h('p', { class: 'muted' }, 'Conclua, mude a data ou apague.')),
      h('button', { class: 'btn small', onclick: () => openOverdue() }, 'Resolver'),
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

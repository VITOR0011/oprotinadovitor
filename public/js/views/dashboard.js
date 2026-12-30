import { h, mount, chip, bar, bubble, empty } from '../ui.js';
import * as store from '../store.js';
import { ymd, parseYmd, addDays, fmtLong, fmtDate, fmtH, toMin, dow, DIAS, DIAS_LONGOS, SEMANA_DIAS } from '../util.js';
import { habitsOn, habitLogId, isDone, effectiveMinutes, settings, yesterdayHabits, redoHabit, setHabitState } from '../stats.js';
import { taskForm, habitForm } from '../forms.js';
import { dayPlan, setItemState } from '../plan.js';

const timeLabel = (x) => (x.hora ? (x.fim ? x.hora + '–' + x.fim : x.hora) : '');

function openOverdue() {
  const dlg = h('dialog', { class: 'sheet overdue-dialog' });
  const paint = () => {
    const today = ymd();
    const list = store.list('task').filter((t) => !t.done && !t.naoFeita && t.prazo && t.prazo < today).sort((a, b) => a.prazo.localeCompare(b.prazo));
    const habits = yesterdayHabits();
    if (!list.length && !habits.length) return dlg.close();
    const yesterday = ymd(new Date(Date.now() - 864e5));
    const n = list.length + habits.length;
    dlg.replaceChildren(h('div', { class: 'day-sheet' },
      h('h2', {}, `${n} pendência${n > 1 ? 's' : ''}`),
      h('p', { class: 'muted small-text' }, '“Não concluída” é definitivo: o item fica registrado com o X vermelho e deixa de ser cobrado.'),
      n > 1 ? h('div', { class: 'overdue-bulk' }, h('button', { class: 'btn small danger', onclick: () => {
        if (!confirm(`Marcar as ${n} pendências como não concluídas? Isso é definitivo.`)) return;
        habits.forEach((x) => setHabitState(x.id, yesterday, 'failed'));
        list.forEach((t) => store.patch(t.id, { naoFeita: true }));
        paint();
      } }, 'Marcar tudo como não concluído')) : null,
      habits.length ? h('h3', { class: 'overdue-sub' }, 'Hábitos de ontem') : null,
      habits.length ? h('ul', { class: 'overdue-list' }, habits.map((x) => h('li', {},
        h('div', { class: 'grow' }, h('strong', {}, x.nome), h('small', { class: 'muted' }, ' ficou sem resposta ontem')),
        h('div', { class: 'overdue-actions' },
          h('button', { class: 'btn small primary', onclick: () => { setHabitState(x.id, yesterday, 'done'); paint(); } }, 'Fiz'),
          h('button', { class: 'btn small', title: 'Aparece hoje na sua lista para você fazer', onclick: () => { redoHabit(x.id, yesterday); paint(); } }, 'Refazer hoje'),
          h('button', { class: 'btn small danger', onclick: () => { setHabitState(x.id, yesterday, 'failed'); paint(); } }, 'Não concluído'),
        )))) : null,
      list.length ? h('h3', { class: 'overdue-sub' }, 'Tarefas atrasadas') : null,
      list.length ? h('ul', { class: 'overdue-list' }, list.map((t) => h('li', {},
        h('div', { class: 'grow' }, h('strong', {}, t.titulo), h('small', { class: 'muted' }, ` era para ${fmtDate(t.prazo)}${t.hora ? ' às ' + t.hora : ''}`)),
        h('div', { class: 'overdue-actions' },
          h('button', { class: 'btn small primary', onclick: () => { store.patch(t.id, { done: true }); paint(); } }, 'Concluir'),
          h('button', { class: 'btn small', title: 'Muda o prazo para hoje', onclick: () => { store.patch(t.id, { prazo: ymd() }); paint(); } }, 'Refazer hoje'),
          h('button', { class: 'btn small danger', title: 'Definitivo: fica na data original, com X vermelho', onclick: () => { store.patch(t.id, { naoFeita: true }); paint(); } }, 'Não concluída'),
          h('button', { class: 'btn small', onclick: () => { dlg.close(); taskForm(t); } }, 'Editar'),
          h('button', { class: 'btn small ghost danger-text', onclick: () => { if (confirm('Apagar "' + t.titulo + '"?')) { store.remove(t.id); paint(); } } }, 'Apagar'),
        )))) : null,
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
  const yHabits = yesterdayHabits();
  const pendingN = overdue.length + yHabits.length;

  // Mesma lista e mesma ordem da Folha do dia.
  const plan = dayPlan(today).items.filter((i) => !i.skipped);
  const done = plan.filter((i) => i.done).length;
  const pct = plan.length ? Math.round((done / plan.length) * 100) : 0;
  // Mesma ordem escolhida na Folha do dia.
  const shown = plan.slice(0, 8);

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

  const todayWorkouts = store.list('treino').filter((t) => (t.dias || []).includes(wd) && (t.itens || []).length);
  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Bom dia' : hour < 18 ? 'Boa tarde' : 'Boa noite';
  const nowMin = new Date().getHours() * 60 + new Date().getMinutes();
  const now = parseYmd(today);

  // Próximo compromisso do dia: agenda fixa, eventos e itens com horário ainda pendentes.
  const upcoming = [
    ...agenda.filter((a) => a.ini).map((a) => ({ at: toMin(a.ini), text: a.nome, time: a.ini })),
    ...plan.filter((i) => !i.done && i.hora).map((i) => ({ at: toMin(i.hora), text: i.nome, time: i.hora })),
  ].filter((x) => x.at != null && x.at >= nowMin).sort((a, b) => a.at - b.at)[0];

  const goalMin = S.meta * 60;
  const studyPct = goalMin ? Math.min(100, Math.round((minutes / goalMin) * 100)) : 0;
  const ring = (pct, big, small, label) => h('div', { class: 'ov-ring-item' },
    h('div', { class: 'ov-ring', role: 'img', 'aria-label': label, style: `--p:${pct}` }, h('div', { class: 'ov-ring-in' }, h('strong', {}, big), small ? h('small', {}, small) : null)),
  );

  // Semana (domingo a sábado) com as horas efetivas de cada dia.
  const monday = addDays(now, -now.getDay());
  const week = Array.from({ length: 7 }, (_, n) => {
    const d = addDays(monday, n);
    return { key: ymd(d), label: SEMANA_DIAS[n], min: effectiveMinutes(ymd(d)), today: n === now.getDay(), future: ymd(d) > today };
  });
  const peak = Math.max(goalMin || 60, ...week.map((d) => d.min), 1);
  const weekTotal = week.reduce((t, d) => t + d.min, 0);

  const planRows = shown.map((i) => h('li', { class: 'row' + (i.done ? ' is-done' : '') + (i.failed ? ' is-failed' : '') },
    bubble({
      id: i.kind === 'habit' ? habitLogId(i.redo ? i.x.id : i.id, i.redo ? i.logDay : today) : i.id,
      checked: i.done, failed: i.failed, label: i.nome, cat: i.cat,
      onState: (next) => setItemState(i, today, next),
    }),
    h('button', { class: 'grow linklike', onclick: () => (i.kind === 'task' ? taskForm(i.x) : habitForm(i.x)) }, i.nome),
    timeLabel(i) ? h('span', { class: 'time' }, timeLabel(i)) : null,
  ));

  mount(root,
    h('header', { class: 'page-head row-head' },
      h('div', {}, h('h1', {}, greeting), h('p', { class: 'muted' }, fmtLong(now))),
      h('div', { class: 'head-actions' },
        h('a', { class: 'btn primary', href: '#/semana' }, 'Planejar a semana'),
        h('a', { class: 'btn', href: '#/caderno' }, 'Importar caderno'),
      ),
    ),
    pendingN ? h('section', { class: 'overview-alert' },
      h('div', {}, h('strong', {}, `${pendingN} pendência${pendingN > 1 ? 's' : ''}`), h('p', { class: 'muted' }, [overdue.length ? `${overdue.length} tarefa${overdue.length > 1 ? 's' : ''} atrasada${overdue.length > 1 ? 's' : ''}` : '', yHabits.length ? `${yHabits.length} hábito${yHabits.length > 1 ? 's' : ''} de ontem` : ''].filter(Boolean).join(' e ') + '. Refaça ou marque como não concluída.')),
      h('button', { class: 'btn small', onclick: () => openOverdue() }, 'Resolver'),
    ) : null,

    h('section', { class: 'ov-hero' },
      h('div', { class: 'ov-date' },
        h('span', { class: 'ov-day' }, String(now.getDate())),
        h('div', {}, h('strong', {}, DIAS_LONGOS[wd]), h('span', {}, now.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' }))),
        upcoming
          ? h('p', { class: 'ov-next' }, h('small', {}, 'A seguir'), h('b', {}, upcoming.time), ' ', upcoming.text)
          : h('p', { class: 'ov-next muted' }, plan.length && done === plan.length ? 'Tudo do dia concluído.' : 'Nada mais com horário hoje.'),
      ),
      h('div', { class: 'ov-rings' },
        h('a', { class: 'ov-ring-link', href: '#/hoje' }, ring(pct, plan.length ? pct + '%' : '–', plan.length ? `${done}/${plan.length}` : '', 'Hábitos e tarefas de hoje'), h('span', {}, 'Hábitos e tarefas')),
        h('a', { class: 'ov-ring-link', href: '#/estudo' }, ring(studyPct, fmtH(minutes), `meta ${S.meta}h`, 'Estudo de hoje'), h('span', {}, 'Estudo hoje')),
      ),
      h('div', { class: 'ov-week' },
        h('div', { class: 'ov-week-head' }, h('strong', {}, 'Esta semana'), h('span', { class: 'muted' }, fmtH(weekTotal))),
        h('div', { class: 'ov-week-bars' }, week.map((d) => h('a', { class: 'ov-bar' + (d.today ? ' is-today' : '') + (d.future ? ' is-future' : ''), href: '#/hoje?data=' + d.key, title: `${d.label}: ${fmtH(d.min)}` },
          h('i', {}, h('b', { style: `height:${Math.max(d.min ? 6 : 0, Math.round((d.min / peak) * 100))}%` })),
          h('span', {}, d.label),
        ))),
      ),
    ),

    h('div', { class: 'home-grid' },
      h('section', { class: 'home-panel' },
        h('div', { class: 'block-head' }, h('h2', {}, 'Hoje'), h('a', { class: 'text-link', href: '#/hoje' }, 'Abrir folha do dia')),
        shown.length ? h('ul', { class: 'rows' }, planRows) : empty('Nada para hoje ainda.', h('button', { class: 'btn small', onclick: () => taskForm(null, { prazo: today }) }, 'Nova tarefa')),
        plan.length > shown.length ? h('a', { class: 'text-link', href: '#/hoje' }, `Ver mais ${plan.length - shown.length}`) : null,
      ),
      h('div', { class: 'home-side' },
        h('section', { class: 'home-panel' },
          h('div', { class: 'block-head' }, h('h2', {}, 'Agenda de hoje'), h('a', { class: 'text-link', href: '#/semana' }, 'Semana')),
          agenda.length ? h('ul', { class: 'ov-timeline' }, agenda.slice(0, 6).map((a) => h('li', { class: toMin(a.ini) != null && toMin(a.ini) < nowMin ? 'is-past' : '', vars: { '--tint': `var(--c-${a.cat || 'pessoal'})` } },
            h('span', { class: 'time' }, a.ini ? (a.fim ? `${a.ini}–${a.fim}` : a.ini) : 'dia todo'),
            h('span', { class: 'grow' }, a.nome)))) : empty('Nenhum compromisso fixo hoje.'),
        ),
        todayWorkouts.length ? h('section', { class: 'home-panel' },
          h('div', { class: 'block-head' }, h('h2', {}, 'Treino de hoje'), h('a', { class: 'text-link', href: '#/treino' }, 'Abrir')),
          h('ul', { class: 'rows' }, todayWorkouts.map((t) => h('li', { class: 'row' }, h('span', { class: 'grow' }, t.nome), h('a', { class: 'btn small primary', href: '#/treino' }, 'Iniciar')))),
        ) : null,
        h('section', { class: 'home-panel' },
          h('div', { class: 'block-head' }, h('h2', {}, 'Próximos dias'), h('a', { class: 'text-link', href: '#/calendario' }, 'Calendário')),
          next.length ? h('ul', { class: 'rows' }, next.map((n) => h('li', { class: 'row' },
            h('span', { class: 'time' }, fmtDate(n.date)), h('span', { class: 'grow' }, n.title), h('span', { class: 'muted small-text' }, n.kind)))) : empty('Nada marcado para os próximos dias.'),
        ),
      ),
    ),
  );
}

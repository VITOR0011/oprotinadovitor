import { h, mount, bubble, chip, empty, toast, sortable, dragHandle } from '../ui.js';
import * as store from '../store.js';
import { CATS, catOptions } from '../cats.js';
import { ymd, parseYmd, addDays, fmtH, fmtClock, fmtLong, fmtTime, dow, toMin, sum } from '../util.js';
import { parseQuick } from '../parse.js';
import { settings, timer, timerElapsedMs, timerRemainingMs, effectiveMinutes, habitsOn, habitLogId, isDone, EFETIVA } from '../stats.js';
import { taskForm, eventoForm, sessionForm } from '../forms.js';

let viewDay = ymd();

export function render(root) {
  const today = ymd();
  const params = new URLSearchParams(location.hash.split('?')[1] || '');
  const requestedDay = params.get('data');
  if (requestedDay && /^\d{4}-\d{2}-\d{2}$/.test(requestedDay) && ymd(parseYmd(requestedDay)) === requestedDay) viewDay = requestedDay;
  else viewDay = today;
  let day = viewDay;
  const isToday = day === today;
  const S = settings();
  const T = timer();
  const scale = Math.max(8, Math.ceil(S.teto) + 2);
  const pos = (hours) => `${(hours / scale) * 100}%`;

  // ---------- régua de horas efetivas ----------
  const big = h('div', { class: 'big-number' });
  const note = h('p', { class: 'hero-note' });
  const fill = h('div', { class: 'ruler-fill' });
  const ruler = h(
    'div',
    { class: 'ruler', 'aria-hidden': 'true', vars: { '--n': scale } },
    fill,
    h('div', { class: 'ruler-mark', vars: { '--at': pos(S.meta) } }),
    h('div', { class: 'ruler-mark teto', vars: { '--at': pos(S.teto) } }),
  );
  const rulerLabels = h(
    'div',
    { class: 'ruler-labels', 'aria-hidden': 'true' },
    h('span', { class: 'at', vars: { '--at': pos(S.meta) } }, `meta ${S.meta}h`),
    h('span', { class: 'at', vars: { '--at': pos(S.teto) } }, `teto ${S.teto}h`),
  );

  // ---------- cronômetro e temporizador ----------
  const clock = h('div', { class: 'clock', 'aria-live': 'off' });
  const catSel = h('select', { 'aria-label': 'Categoria do estudo' },
    CATS.map((category) => h('option', { value: category.id }, category.nome)),
  );
  catSel.value = EFETIVA;
  const labelIn = h('input', {
    type: 'text', placeholder: 'Assunto ou atividade (opcional)',
    'aria-label': 'Assunto da sessão', maxlength: 80, autocomplete: 'off',
  });
  const modeSel = h('select', { 'aria-label': 'Tipo de contagem' },
    h('option', { value: 'stopwatch' }, 'Cronômetro livre'),
    h('option', { value: 'countdown' }, 'Temporizador'),
  );
  const durationIn = h('input', {
    type: 'number', min: 1, max: 600, step: 5, value: 50,
    'aria-label': 'Duração do temporizador em minutos',
  });
  const durationField = h('label', { class: 'timer-config-field timer-duration-field', hidden: true },
    h('span', {}, 'Duração (minutos)'), durationIn,
  );
  modeSel.addEventListener('change', () => { durationField.hidden = modeSel.value !== 'countdown'; });

  const saveSession = (activeTimer, elapsedMs, endedAt = Date.now()) => {
    const minutes = Math.max(0, elapsedMs / 60000);
    store.save('settings', { active: false, running: false }, 'settings:timer');
    if (minutes < 1) {
      toast('Sessão menor que 1 minuto. O cronômetro foi encerrado, mas não entrou na contagem.');
      return;
    }
    store.save('session', {
      date: ymd(new Date(activeTimer.startedAt)),
      start: activeTimer.startedAt,
      end: endedAt,
      min: minutes,
      cat: activeTimer.cat,
      label: activeTimer.label || '',
      mode: activeTimer.mode || 'stopwatch',
      plannedMinutes: activeTimer.mode === 'countdown' ? activeTimer.plannedMs / 60000 : null,
    });
    toast('Sessão salva: ' + fmtH(minutes) + '.');
  };
  const startTimer = () => {
    const mode = modeSel.value;
    const plannedMinutes = Number(durationIn.value);
    if (mode === 'countdown' && (!Number.isFinite(plannedMinutes) || plannedMinutes < 1 || plannedMinutes > 600)) {
      durationIn.focus();
      return toast('Defina uma duração entre 1 e 600 minutos.');
    }
    const now = Date.now();
    store.save('settings', {
      active: true, running: true, mode,
      startedAt: now, runStartedAt: now, elapsedMs: 0,
      plannedMs: mode === 'countdown' ? plannedMinutes * 60000 : 0,
      cat: catSel.value, label: labelIn.value.trim(),
    }, 'settings:timer');
  };
  const pauseTimer = () => {
    const current = timer();
    if (!current.active || !current.running) return;
    const now = Date.now();
    if (current.mode === 'countdown' && timerRemainingMs(current, now) <= 0) {
      return finishTimer(current.plannedMs, now);
    }
    store.save('settings', {
      ...current, running: false, runStartedAt: null,
      elapsedMs: timerElapsedMs(current, now),
    }, 'settings:timer');
    toast('Pausado. O tempo acumulado foi mantido.');
  };
  const resumeTimer = () => {
    const current = timer();
    if (!current.active || current.running) return;
    store.save('settings', { ...current, running: true, runStartedAt: Date.now() }, 'settings:timer');
  };
  const finishTimer = (forcedElapsedMs = null, endedAt = Date.now()) => {
    const current = timer();
    if (!current.active) return;
    const elapsed = forcedElapsedMs == null ? timerElapsedMs(current, endedAt) : forcedElapsedMs;
    saveSession(current, elapsed, endedAt);
  };
  const timerDescription = T.active
    ? (CATS.find((category) => category.id === T.cat)?.nome ?? 'Estudo')
      + (T.label ? ' · ' + T.label : '') + ' · iniciado às ' + fmtTime(T.startedAt)
    : '';
  const activeControls = T.active
    ? h('div', { class: 'timer-active' },
        h('div', { class: 'timer-active-readout' },
          clock,
          h('p', { class: 'muted' }, timerDescription),
          h('p', { class: 'timer-mode-note' },
            T.mode === 'countdown'
              ? 'Temporizador · ao chegar a zero, a sessão será salva.'
              : T.running ? 'Cronômetro em andamento.' : 'Cronômetro pausado.',
          ),
        ),
        h('div', { class: 'timer-active-actions' },
          T.running
            ? h('button', { class: 'btn', onclick: pauseTimer }, 'Pausar')
            : h('button', { class: 'btn primary', onclick: resumeTimer }, 'Continuar'),
          h('button', { class: 'btn danger', onclick: () => finishTimer() }, 'Finalizar e salvar'),
        ),
      )
    : h('div', { class: 'timer-setup' },
        h('div', { class: 'timer-config-grid' },
          h('label', { class: 'timer-config-field' }, h('span', {}, 'Categoria'), catSel),
          h('label', { class: 'timer-config-field' }, h('span', {}, 'O que vai estudar?'), labelIn),
          h('label', { class: 'timer-config-field' }, h('span', {}, 'Contagem'), modeSel),
          durationField,
        ),
        h('div', { class: 'timer-setup-footer' },
          h('p', { class: 'muted' }, 'Só o tempo em execução entra na contagem. A régua soma OBMEP e OBM; outras áreas ficam no histórico. Você pode pausar sem perder o acumulado.'),
          h('button', { class: 'btn primary big', onclick: startTimer }, 'Iniciar estudo'),
        ),
      );
  const controls = !isToday
    ? h('p', { class: 'muted' }, 'O cronômetro pode ser controlado apenas na Folha de hoje.')
    : activeControls;

  const hero = h(
    'section',
    { class: 'hero' },
    h('h2', { class: 'hero-title' }, 'Horas efetivas de OBMEP e OBM'),
    big,
    h('div', { class: 'ruler-wrap' }, rulerLabels, ruler),
    note,
    controls,
  );

  const paint = () => {
    const now = Date.now();
    const min = effectiveMinutes(day, now);
    const hrs = min / 60;
    big.textContent = fmtH(min);
    fill.style.setProperty('--w', `${Math.min(100, (hrs / scale) * 100)}%`);
    const state = hrs > S.teto ? 'over' : hrs >= S.meta ? 'done' : 'going';
    hero.dataset.state = state;
    note.textContent =
      state === 'over'
        ? `Passou do teto de ${S.teto}h. Pare e descanse: o que vem depois disso rende pouco.`
        : state === 'done'
          ? `Meta de ${S.meta}h batida. Pode parar ou seguir até o teto de ${S.teto}h.`
          : `Faltam ${fmtH(S.meta * 60 - min)} para a meta de ${S.meta}h.`;
    if (T.active && ymd(new Date(T.startedAt)) === day) {
      const elapsed = timerElapsedMs(T, now);
      if (T.mode === 'countdown') {
        const remaining = timerRemainingMs(T, now);
        clock.textContent = fmtClock(remaining);
        if (T.running && remaining <= 0) finishTimer(T.plannedMs, now);
      } else {
        clock.textContent = fmtClock(elapsed);
      }
    }
  };
  paint();
  const tick = setInterval(paint, 1000);

  // ---------- sessões de hoje ----------
  const sessions = store.list('session').filter((s) => s.date === day).sort((a, b) => a.start - b.start);
  const sessionList = sessions.length
    ? h(
        'ul',
        { class: 'rows' },
        sessions.map((s) =>
          h(
            'li',
            { class: 'row session' },
            h('span', { class: 'time' }, `${fmtTime(s.start)} a ${fmtTime(s.end)}`),
            h('button', { class: 'grow linklike', onclick: () => sessionForm(s) }, s.label || 'Sessão de estudo'),
            chip(s.cat),
            h('strong', {}, fmtH(s.min)),
            h('button', { class: 'btn ghost small danger-text', 'aria-label': 'Apagar sessão', onclick: () => confirm('Apagar esta sessão?') && store.remove(s.id) }, 'Apagar'),
          ),
        ),
      )
    : null;

  // ---------- folha do dia ----------
  // Sem horário primeiro (na ordem das categorias), depois os que têm horário marcado.
  const catIdx = (id) => CATS.findIndex((c) => c.id === id);
  const habits = habitsOn(day).sort((a, b) => Number(a.ordem ?? Infinity) - Number(b.ordem ?? Infinity) || Number(!!a.hora) - Number(!!b.hora) || (a.hora && b.hora ? a.hora.localeCompare(b.hora) : catIdx(a.cat) - catIdx(b.cat)) || a.nome.localeCompare(b.nome, 'pt-BR'));
  const doneCount = habits.filter((x) => isDone(x.id, day)).length;
  const tasks = store
    .list('task')
    .filter((t) => t.prazo === day)
    .sort((a, b) => {
      const ah = toMin(a.hora), bh = toMin(b.hora);
      if (ah != null || bh != null) return (ah ?? 1440) - (bh ?? 1440);
      return Number(a.ordemDia ?? a.ordem ?? 9999) - Number(b.ordemDia ?? b.ordem ?? 9999);
    });

  const habitRows = habits.map((x) => {
    const done = isDone(x.id, day);
    return h(
      'li',
      { class: 'row' + (done ? ' is-done' : ''), 'data-sort-item': '', 'data-sort-id': x.id },
      dragHandle('Reordenar hábito ' + x.nome),
      bubble({
        id: habitLogId(x.id, day),
        checked: done,
        label: x.nome,
        cat: x.cat,
        disabled: day > today,
        onToggle: (v) => store.save('log', { habitId: x.id, date: day, done: v }, habitLogId(x.id, day)),
      }),
      h('span', { class: 'grow' }, x.nome),
      x.hora ? h('span', { class: 'time' }, x.fim ? x.hora + '–' + x.fim : x.hora) : x.fim ? h('span', { class: 'time' }, 'até ' + x.fim) : null,
    );
  });
  const untimedTasks = tasks.filter((t) => !t.hora);
  const taskRows = tasks.map((t) =>
    h(
      'li',
      { class: 'row' + (t.hora ? '' : ' sortable-row'), ...(t.hora ? {} : { 'data-sort-item': '', 'data-sort-id': t.id }) },
      !t.hora ? dragHandle('Reordenar tarefa ' + t.titulo) : null,
      bubble({ id: t.id, checked: !!t.done, label: t.titulo, cat: t.cat, onToggle: (v) => store.patch(t.id, { done: v }) }),
      h('button', { class: 'grow linklike', onclick: () => taskForm(t) }, t.titulo),
      t.hora ? h('span', { class: 'time' }, t.fim ? t.hora + '–' + t.fim : t.hora) : t.fim ? h('span', { class: 'time' }, 'até ' + t.fim) : null,
      chip(t.cat),
      
    ),
  );

  const sheet = h(
    'section',
    { class: 'block' },
    h('div', { class: 'block-head' }, h('h2', {}, 'Hábitos e tarefas'), h('span', { class: 'muted' }, habits.length ? `${doneCount} de ${habits.length}` : '')),
    habits.length ? h('ul', { class: 'rows today-habit-list' }, habitRows) : empty('Nenhum hábito para hoje.', h('a', { class: 'btn', href: '#/habitos' }, 'Criar hábitos')),
    taskRows.length ? [h('h3', {}, 'Tarefas do dia'), h('ul', { class: 'rows today-task-list' }, taskRows)] : null,
  );

  // ---------- agenda do dia (com navegação) ----------
  const agendaList = h('div', {});
  const dayLabel = h('strong', { class: 'grow' });
  const paintAgenda = () => {
    const isToday = day === today;
    dayLabel.textContent = isToday ? 'Hoje' : fmtLong(parseYmd(day));
    const wd = dow(parseYmd(day));
    const items = [
      ...store.list('bloco').filter((b) => (b.days ?? []).includes(wd)).map((b) => ({ kind: 'bloco', ini: b.inicio, fim: b.fim, nome: b.nome, cat: b.cat })),
      ...store.list('task').filter((t) => t.prazo === day).map((t) => ({ kind: 'task', t, ini: t.hora, fim: t.fim, nome: t.titulo, cat: t.cat })),
      ...store.list('evento').filter((e) => e.data === day).map((e) => ({ kind: 'evento', e, ini: e.hora, fim: '', nome: e.titulo, cat: e.cat })),
    ].sort((a, b) => (toMin(a.ini) ?? 1e4) - (toMin(b.ini) ?? 1e4));
    const rows = items.map((it) =>
      h(
        'li',
        { class: 'row' + (it.t?.done ? ' is-done' : '') },
        it.kind === 'task' ? bubble({ id: it.t.id, checked: !!it.t.done, label: it.nome, cat: it.cat, onToggle: (v) => store.patch(it.t.id, { done: v }) }) : null,
        h('span', { class: 'time' }, it.ini ? (it.fim ? `${it.ini} a ${it.fim}` : it.ini) : 'dia todo'),
        it.kind === 'task'
          ? h('button', { class: 'grow linklike', onclick: () => taskForm(it.t) }, it.nome)
          : it.kind === 'evento'
            ? h('button', { class: 'grow linklike', onclick: () => eventoForm(it.e) }, it.nome)
            : h('span', { class: 'grow' }, it.nome),
        chip(it.cat),
      ),
    );
    agendaList.replaceChildren(
      rows.length ? h('ul', { class: 'rows' }, rows) : empty(isToday ? 'Nada marcado para hoje.' : 'Nada marcado neste dia.', h('a', { class: 'btn', href: '#/semana' }, 'Montar a semana')),
    );
  };
  const go = (n) => {
    const nextDay = n === 0 ? today : ymd(addDays(parseYmd(day), n));
    location.hash = '#/hoje?data=' + nextDay;
  };
  const quick = h('input', { type: 'text', placeholder: 'Ex.: amanhã 14h-15h30 Ler CIC', 'aria-label': 'Adicionar tarefa em uma linha', maxlength: 160 });
  const quickForm = h(
    'form',
    {
      class: 'timer-row',
      onsubmit: (e) => {
        e.preventDefault();
        const q = parseQuick(quick.value, parseYmd(day));
        if (!q) return toast('Escreva o nome da tarefa.');
        store.save('task', { titulo: q.titulo, cat: q.cat, prazo: q.prazo, hora: q.hora, fim: q.fim, done: false, goalId: '' });
        toast(`Salvo em ${q.prazo === today ? 'hoje' : q.prazo.split('-').reverse().slice(0, 2).join('/')}${q.hora ? ` às ${q.hora}` : ''}.`);
        quick.value = '';
        day = q.prazo;
        viewDay = day;
        location.hash = '#/hoje?data=' + day;
      },
    },
    quick,
    h('button', { class: 'btn primary', type: 'submit' }, 'Adicionar'),
  );
  const agenda = h(
    'section',
    { class: 'block' },
    h('div', { class: 'block-head agenda-head' }, h('h2', {}, 'Agenda'), h('div', { class: 'agenda-nav' }, h('button', { class: 'btn small', 'aria-label': 'Dia anterior', onclick: () => go(-1) }, '‹'), dayLabel, h('button', { class: 'btn small', 'aria-label': 'Próximo dia', onclick: () => go(1) }, '›'), h('button', { class: 'btn small', onclick: () => go(0) }, 'Hoje'))),
    quickForm,
    agendaList,
    h('div', { class: 'head-actions' },
      h('button', { class: 'btn small', onclick: () => taskForm(null, { prazo: day }) }, 'Nova tarefa'),
      h('button', { class: 'btn small', onclick: () => eventoForm(null, { data: day }) }, 'Novo compromisso'),
      h('a', { class: 'btn small', href: '#/caderno' }, 'Importar do caderno'),
    ),
  );
  paintAgenda();

  // ---------- princípios pessoais ----------
  const rules = S.regras?.length
    ? h('details', { class: 'rules' }, h('summary', {}, 'Minhas regras'), h('ol', {}, S.regras.map((r) => h('li', {}, r))))
    : null;

  mount(
    root,
    h('header', { class: 'page-head row-head' },
      h('div', {}, h('h1', {}, 'Folha do dia'), h('p', { class: 'muted' }, fmtLong(parseYmd(day)))),
      h('div', { class: 'head-actions' }, h('a', { class: 'btn small', href: '#/inicio' }, 'Visão geral'), h('a', { class: 'btn small', href: '#/calendario' }, 'Calendário')),
    ),
    hero,
    sessionList ? h('section', { class: 'block' }, h('h2', {}, 'Sessões de estudo'), sessionList) : null,
    h('div', { class: 'cols' }, sheet, h('div', { class: 'stack' }, agenda)),
    rules,
  );

  const habitList = root.querySelector('.today-habit-list');
  if (habitList) sortable(habitList, (ids) => {
    const records = new Map(habits.map((item) => [item.id, item]));
    ids.forEach((id, index) => {
      const item = records.get(id);
      if (item) store.save('habit', { ...item, ordem: index + 1 }, id);
    });
    render(root);
  });

  const taskList = root.querySelector('.today-task-list');
  if (taskList) sortable(taskList, (ids) => {
    const records = new Map(untimedTasks.map((item) => [item.id, item]));
    ids.forEach((id, index) => {
      const item = records.get(id);
      if (item) store.save('task', { ...item, ordemDia: index + 1 }, id);
    });
    render(root);
  });
  return () => clearInterval(tick);
}

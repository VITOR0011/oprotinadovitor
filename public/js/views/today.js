import { h, mount, bubble, chip, empty, toast } from '../ui.js';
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

  // ---------- plano do dia: hábitos e tarefas numa lista só ----------
  // Primeiro o que não tem horário (hábitos na ordem escolhida, depois tarefas); em seguida os itens com horário, do mais cedo ao mais tarde.
  const timeLabel = (x) => (x.hora ? (x.fim ? x.hora + '–' + x.fim : x.hora) : x.fim ? 'até ' + x.fim : '');
  const habits = habitsOn(day).map((x) => ({ kind: 'habit', x, id: x.id, nome: x.nome, cat: x.cat, hora: x.hora, fim: x.fim, order: Number(x.ordem ?? 9999), done: isDone(x.id, day) }));
  const tasks = store.list('task').filter((t) => t.prazo === day).map((t) => ({ kind: 'task', x: t, id: t.id, nome: t.titulo, cat: t.cat, hora: t.hora, fim: t.fim, order: Number(t.ordemDia ?? t.ordem ?? 9999) + 10000, done: !!t.done }));
  const plan = [...habits, ...tasks].sort((a, b) => {
    const am = toMin(a.hora), bm = toMin(b.hora);
    if (am == null && bm == null) return a.order - b.order || a.nome.localeCompare(b.nome, 'pt-BR');
    if (am == null) return -1;
    if (bm == null) return 1;
    return am - bm || a.order - b.order;
  });
  const doneCount = plan.filter((i) => i.done).length;
  const planRows = plan.map((i) =>
    h(
      'li',
      { class: 'row plan-row' + (i.done ? ' is-done' : '') },
      bubble({
        id: i.kind === 'habit' ? habitLogId(i.id, day) : i.id,
        checked: i.done,
        label: i.nome,
        cat: i.cat,
        disabled: i.kind === 'habit' && day > today,
        onToggle: (v) => (i.kind === 'habit'
          ? store.save('log', { habitId: i.id, date: day, done: v }, habitLogId(i.id, day))
          : store.patch(i.id, { done: v })),
      }),
      i.kind === 'task'
        ? h('button', { class: 'grow linklike', onclick: () => taskForm(i.x) }, i.nome)
        : h('span', { class: 'grow' }, i.nome, h('small', { class: 'muted plan-kind' }, ' hábito')),
      timeLabel(i) ? h('span', { class: 'time' }, timeLabel(i)) : null,
      i.kind === 'task' ? chip(i.cat) : null,
    ),
  );

  const quick = h('input', { type: 'text', placeholder: 'Nova tarefa. Ex.: amanhã 14h-15h30 Ler CIC', 'aria-label': 'Adicionar tarefa em uma linha', maxlength: 160 });
  const quickForm = h(
    'form',
    {
      class: 'timer-row quick-add',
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

  const sheet = h(
    'section',
    { class: 'block' },
    h('div', { class: 'block-head' }, h('h2', {}, 'Hábitos e tarefas'), h('span', { class: 'muted' }, plan.length ? `${doneCount} de ${plan.length}` : '')),
    quickForm,
    plan.length
      ? h('ul', { class: 'rows today-plan-list' }, planRows)
      : empty('Nada para este dia ainda.', h('a', { class: 'btn', href: '#/habitos' }, 'Criar hábitos')),
    h('p', { class: 'muted small-text' }, 'Para mudar a ordem dos hábitos, use a página Hábitos.'),
  );

  // ---------- agenda: só os compromissos fixos do dia (blocos da semana e compromissos) ----------
  const wd = dow(parseYmd(day));
  const agendaItems = [
    ...store.list('bloco').filter((b) => (b.days ?? []).includes(wd)).map((b) => ({ ini: b.inicio, fim: b.fim, nome: b.nome, cat: b.cat })),
    ...store.list('evento').filter((e) => e.data === day).map((e) => ({ e, ini: e.hora, fim: '', nome: e.titulo, cat: e.cat })),
  ].sort((a, b) => (toMin(a.ini) ?? 1e4) - (toMin(b.ini) ?? 1e4));
  const agendaRows = agendaItems.map((it) =>
    h(
      'li',
      { class: 'row' },
      h('span', { class: 'time' }, it.ini ? (it.fim ? `${it.ini} a ${it.fim}` : it.ini) : 'dia todo'),
      it.e ? h('button', { class: 'grow linklike', onclick: () => eventoForm(it.e) }, it.nome) : h('span', { class: 'grow' }, it.nome),
      chip(it.cat),
    ),
  );
  const agenda = h(
    'section',
    { class: 'block' },
    h('div', { class: 'block-head' }, h('h2', {}, 'Agenda'), h('button', { class: 'btn small', onclick: () => eventoForm(null, { data: day }) }, 'Novo compromisso')),
    agendaRows.length
      ? h('ul', { class: 'rows' }, agendaRows)
      : empty(isToday ? 'Nenhum compromisso fixo hoje.' : 'Nenhum compromisso fixo neste dia.', h('a', { class: 'btn', href: '#/semana' }, 'Montar a semana')),
    h('p', { class: 'muted small-text' }, 'Mostra os blocos da Semana e os compromissos do dia. Tarefas e hábitos ficam na lista ao lado.'),
  );

  const go = (n) => {
    location.hash = '#/hoje?data=' + (n === 0 ? today : ymd(addDays(parseYmd(day), n)));
  };

  // ---------- princípios pessoais ----------
  const rules = S.regras?.length
    ? h('details', { class: 'rules' }, h('summary', {}, 'Minhas regras'), h('ol', {}, S.regras.map((r) => h('li', {}, r))))
    : null;

  mount(
    root,
    h('header', { class: 'page-head row-head' },
      h('div', {}, h('h1', {}, 'Folha do dia'), h('p', { class: 'muted' }, isToday ? 'Hoje, ' + fmtLong(parseYmd(day)) : fmtLong(parseYmd(day)))),
      h('div', { class: 'head-actions day-nav' },
        h('button', { class: 'btn small', 'aria-label': 'Dia anterior', onclick: () => go(-1) }, '‹'),
        h('button', { class: 'btn small', disabled: isToday, onclick: () => go(0) }, 'Hoje'),
        h('button', { class: 'btn small', 'aria-label': 'Próximo dia', onclick: () => go(1) }, '›'),
        h('a', { class: 'btn small', href: '#/semana' }, 'Semana'),
        h('a', { class: 'btn small', href: '#/caderno' }, 'Importar caderno'),
      ),
    ),
    hero,
    sessionList ? h('section', { class: 'block' }, h('h2', {}, 'Sessões de estudo'), sessionList) : null,
    h('div', { class: 'cols' }, sheet, h('div', { class: 'stack' }, agenda)),
    rules,
  );

  return () => clearInterval(tick);
}

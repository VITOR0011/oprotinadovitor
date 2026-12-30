import { h, mount, bubble, chip, empty, toast, sortable, dragHandle, info } from '../ui.js';
import * as store from '../store.js';
import { CATS, catOptions } from '../cats.js';
import { ymd, parseYmd, addDays, fmtH, fmtClock, fmtLong, fmtTime, dow, toMin, sum } from '../util.js';
import { parseQuick } from '../parse.js';
import { settings, timer, timerElapsedMs, timerRemainingMs, effectiveMinutes, habitsOn, habitLogId, isDone, EFETIVA } from '../stats.js';
import { taskForm, eventoForm, sessionForm, habitForm } from '../forms.js';
import { pickerField } from '../pickers.js';
import { skipDialog } from '../skip.js';
import { dayPlan, saveDayOrder, resetDayOrder, saveDefaultOrder, setItemState } from '../plan.js';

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
  const MAX_MIN = 600;
  const durationIn = h('input', {
    type: 'number', min: 1, max: MAX_MIN, step: 5, value: 60,
    'aria-label': 'Duração do temporizador em minutos',
  });
  const startSel = h('select', { 'aria-label': 'Quando começa' },
    h('option', { value: 'now' }, 'Agora'),
    h('option', { value: 'at' }, 'Outro horário'),
  );
  const startIn = pickerField('time', { label: 'Horário de início', required: true });
  const endIn = pickerField('time', { label: 'Horário de término', required: true });
  const windowInfo = h('p', { class: 'timer-window-info', 'aria-live': 'polite' });
  const windowBox = h('div', { class: 'timer-window', hidden: true },
    h('div', { class: 'timer-window-grid' },
      h('label', { class: 'timer-config-field' }, h('span', {}, 'Início'), startSel),
      h('label', { class: 'timer-config-field' }, h('span', {}, 'Horário de início'), startIn),
      h('label', { class: 'timer-config-field' }, h('span', {}, 'Término'), endIn),
      h('label', { class: 'timer-config-field' }, h('span', {}, 'Duração (min)'), durationIn),
    ),
    h('div', { class: 'timer-presets', role: 'group', 'aria-label': 'Durações rápidas' },
      [[30, '30min'], [60, '1h'], [90, '1h30'], [120, '2h'], [180, '3h']].map(([m, t]) =>
        h('button', { type: 'button', class: 'chip-btn', onclick: () => { durationIn.value = m; last = 'dur'; showWindow(); } }, t)),
    ),
    windowInfo,
  );

  // Início (ms) e término (ms) do temporizador. O término em "HH:MM" que já passou
  // do início vale para o dia seguinte. "last" diz qual campo o usuário mexeu por último.
  const clockMs = (hhmm, from) => {
    const mins = toMin(hhmm);
    if (mins == null) return null;
    const d = new Date(from);
    d.setHours(0, 0, 0, 0);
    return d.getTime() + mins * 60000;
  };
  let last = 'dur';
  const windowStart = () => {
    const now = Date.now();
    if (startSel.value === 'now') return now;
    return clockMs(startIn.value, now);
  };
  const windowEnd = (startMs) => {
    if (last === 'dur') {
      const m = Number(durationIn.value);
      return Number.isFinite(m) && m > 0 ? startMs + m * 60000 : null;
    }
    let end = clockMs(endIn.value, startMs);
    if (end == null) return null;
    if (end <= startMs) end += 86400000;
    return end;
  };
  const showWindow = () => {
    const startMs = windowStart();
    if (startMs == null) { windowInfo.textContent = 'Escolha o horário de início.'; return; }
    const minuteStart = Math.floor(startMs / 60000) * 60000;
    const editing = document.activeElement;
    if (startSel.value === 'now') startIn.value = fmtTime(minuteStart);
    const endMs = windowEnd(startMs);
    if (endMs == null) { windowInfo.textContent = 'Defina o término ou a duração.'; return; }
    const mins = Math.round((endMs - minuteStart) / 60000);
    if (last === 'dur' && editing !== endIn) endIn.value = fmtTime(endMs);
    if (last === 'end' && editing !== durationIn) durationIn.value = mins;
    const nextDay = ymd(new Date(endMs)) !== ymd(new Date(minuteStart));
    windowInfo.textContent = mins < 1 || mins > MAX_MIN
      ? `Duração de ${mins} min fora do limite (1 a ${MAX_MIN} min).`
      : `Das ${fmtTime(minuteStart)} às ${fmtTime(endMs)}${nextDay ? ' (dia seguinte)' : ''}: ${fmtH(mins)} (${mins} min).`
        + (startMs > Date.now() + 30000 ? ' Começa sozinho no horário de início.' : '');
  };
  durationIn.addEventListener('input', () => { last = 'dur'; showWindow(); });
  endIn.addEventListener('input', () => { last = 'end'; showWindow(); });
  startIn.addEventListener('input', showWindow);
  startSel.addEventListener('change', () => {
    startIn.disabled = startSel.value === 'now';
    if (startSel.value === 'at') startIn.value = fmtTime(Date.now());
    showWindow();
  });
  startIn.disabled = true;
  modeSel.addEventListener('change', () => {
    windowBox.hidden = modeSel.value !== 'countdown';
    if (!windowBox.hidden) showWindow();
  });

  // Guarda o que foi preenchido (tipo, assunto, duração, horários) para não perder ao sair da aba ou do site.
  const SETUP_KEY = 'rotinas:timer-setup';
  const saveSetup = () => {
    try {
      localStorage.setItem(SETUP_KEY, JSON.stringify({
        t: Date.now(), mode: modeSel.value, cat: catSel.value, label: labelIn.value, start: startSel.value,
        startAt: startIn.value, endAt: endIn.value, dur: durationIn.value, last,
      }));
    } catch { /* sem espaço: segue sem guardar */ }
  };
  try {
    const saved = JSON.parse(localStorage.getItem(SETUP_KEY) || 'null');
    if (saved && typeof saved === 'object' && !timer().active) {
      const setSel = (sel, v) => { if (v && [...sel.options].some((o) => o.value === v)) { sel.value = v; sel.dispatchEvent(new Event('change')); } };
      const fresh = Date.now() - (saved.t || 0) < 3600000;
      setSel(catSel, saved.cat); setSel(modeSel, saved.mode);
      setSel(startSel, fresh ? saved.start : 'now');
      labelIn.value = String(saved.label || '').slice(0, 80);
      if (Number(saved.dur) > 0) durationIn.value = Math.min(MAX_MIN, Number(saved.dur));
      if (fresh && startSel.value === 'at' && saved.startAt) startIn.value = saved.startAt;
      if (fresh && saved.endAt) endIn.value = saved.endAt;
      last = saved.last === 'end' && fresh ? 'end' : 'dur';
      windowBox.hidden = modeSel.value !== 'countdown';
      startIn.disabled = startSel.value === 'now';
      if (!windowBox.hidden) showWindow();
    }
  } catch { /* guardado inválido: ignora */ }
  [catSel, modeSel, startSel, labelIn, durationIn, startIn, endIn].forEach((el) => {
    el.addEventListener('input', saveSetup); el.addEventListener('change', saveSetup);
  });
  windowBox.addEventListener('click', () => setTimeout(saveSetup, 0));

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
      durationMinutes: minutes,
      durationMs: Math.round(elapsedMs),
      cat: activeTimer.cat,
      label: activeTimer.label || '',
      mode: activeTimer.mode || 'stopwatch',
      plannedMinutes: activeTimer.mode === 'countdown' ? activeTimer.plannedMs / 60000 : null,
    });
    toast('Sessão salva: ' + fmtH(minutes) + '.');
  };
  const startTimer = () => {
    const mode = modeSel.value;
    const now = Date.now();
    const base = { active: true, elapsedMs: 0, mode, cat: catSel.value, label: labelIn.value.trim() };
    if (mode !== 'countdown') {
      return store.save('settings', { ...base, running: true, startedAt: now, runStartedAt: now, plannedMs: 0 }, 'settings:timer');
    }
    const startMs = windowStart();
    const endMs = startMs == null ? null : windowEnd(startMs);
    if (endMs == null) {
      (startMs == null ? startIn : endIn).focus();
      return toast('Informe o início e o término (ou a duração).');
    }
    const plannedMs = endMs - startMs;
    if (plannedMs < 60000 || plannedMs > MAX_MIN * 60000) {
      durationIn.focus();
      return toast(`A duração precisa ficar entre 1 e ${MAX_MIN} minutos.`);
    }
    if (endMs <= now) {
      endIn.focus();
      return toast('Esse término já passou. Escolha um horário depois de agora.');
    }
    if (startMs > now + 30000) {
      // começa no futuro: fica agendado e inicia sozinho no horário
      return store.save('settings', {
        ...base, running: false, startedAt: startMs, runStartedAt: null, scheduledAt: startMs, endAt: endMs, plannedMs,
      }, 'settings:timer');
    }
    // começa agora (ou em um horário que já passou: o tempo decorrido conta desde lá)
    const from = Math.min(startMs, now);
    store.save('settings', {
      ...base, running: true, startedAt: from, runStartedAt: from, endAt: endMs, plannedMs: endMs - from,
    }, 'settings:timer');
  };
  const startScheduledNow = () => {
    const current = timer();
    if (!current.active || !current.scheduledAt) return;
    const now = Date.now();
    const endAt = current.endAt || now + current.plannedMs;
    store.save('settings', {
      ...current, running: true, scheduledAt: null, startedAt: now, runStartedAt: now,
      elapsedMs: 0, plannedMs: Math.max(60000, endAt - now),
    }, 'settings:timer');
  };
  const cancelScheduled = () => {
    store.save('settings', { active: false, running: false }, 'settings:timer');
    toast('Início agendado cancelado.');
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
  const scheduled = T.active && !T.running && !!T.scheduledAt && !T.elapsedMs;
  const endInfo = h('p', { class: 'timer-mode-note' });
  const timerDescription = T.active
    ? (CATS.find((category) => category.id === T.cat)?.nome ?? 'Estudo')
      + (T.label ? ' · ' + T.label : '')
      + (scheduled ? ' · começa às ' + fmtTime(T.scheduledAt) : ' · iniciado às ' + fmtTime(T.startedAt))
    : '';
  const activeControls = T.active
    ? h('div', { class: 'timer-active' },
        h('div', { class: 'timer-active-readout' },
          clock,
          h('p', { class: 'muted' }, timerDescription),
          h('p', { class: 'timer-mode-note' },
            scheduled
              ? 'Agendado · a contagem começa sozinha no horário de início.'
              : T.mode === 'countdown'
                ? 'Temporizador · ao chegar a zero, a sessão será salva.'
                : T.running ? 'Cronômetro em andamento.' : 'Cronômetro pausado.',
          ),
          T.mode === 'countdown' ? endInfo : null,
        ),
        scheduled
          ? h('div', { class: 'timer-active-actions' },
              h('button', { class: 'btn primary', onclick: startScheduledNow }, 'Começar agora'),
              h('button', { class: 'btn', onclick: cancelScheduled }, 'Cancelar'),
            )
          : h('div', { class: 'timer-active-actions' },
              T.running
                ? h('button', { class: 'btn', onclick: pauseTimer }, 'Pausar')
                : h('button', { class: 'btn primary', onclick: resumeTimer }, 'Continuar'),
              h('button', { class: 'btn danger', onclick: () => finishTimer() }, 'Finalizar e salvar'),
            ),
      )
    : h('div', { class: 'timer-setup' },
        h('details', { class: 'timer-config-details', open: !window.matchMedia('(max-width: 720px)').matches },
          h('summary', {}, 'Tipo, assunto e contagem'),
          h('div', { class: 'timer-config-grid' },
            h('label', { class: 'timer-config-field' }, h('span', {}, 'Tipo'), catSel),
            h('label', { class: 'timer-config-field' }, h('span', {}, 'O que vai estudar?'), labelIn),
            h('label', { class: 'timer-config-field' }, h('span', {}, 'Contagem'), modeSel),
          ),
          windowBox,
        ),
        h('div', { class: 'timer-setup-footer' },
          info('Só o tempo em execução entra na contagem. A régua soma os tipos que contam como estudo; os outros ficam no histórico. Você pode pausar sem perder o acumulado. Com início em outro horário futuro, o temporizador começa sozinho (com o app aberto).'),
          h('button', { class: 'btn primary big', onclick: startTimer }, 'Iniciar estudo'),
        ),
      );
  const controls = !isToday
    ? h('p', { class: 'muted' }, 'O cronômetro pode ser controlado apenas na Folha de hoje.')
    : activeControls;

  const hero = h(
    'section',
    { class: 'hero' },
    h('h2', { class: 'hero-title' }, 'Registrar tempo', info('Escolha o tipo (OBMEP e OBM, espiritual etc.) e use o cronômetro, o temporizador ou "Registrar manualmente". O marcador grande soma só os tipos que contam como estudo (você escolhe em Configurações); todos aparecem no Estudo, na tabela por tipo.')),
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
    if (T.active && scheduled) {
      if (now >= T.scheduledAt) {
        // chegou o horário de início: começa a contar desde ele (se o término já passou, nada é salvo)
        store.save('settings', { ...T, running: true, scheduledAt: null, runStartedAt: T.scheduledAt }, 'settings:timer');
        return;
      }
      clock.textContent = fmtClock(T.scheduledAt - now);
      endInfo.textContent = `Término previsto às ${fmtTime(T.endAt || T.scheduledAt + T.plannedMs)}.`;
    } else if (T.active && ymd(new Date(T.startedAt)) === day) {
      const elapsed = timerElapsedMs(T, now);
      if (T.mode === 'countdown') {
        const remaining = timerRemainingMs(T, now);
        clock.textContent = fmtClock(remaining);
        endInfo.textContent = T.running
          ? `Término previsto às ${fmtTime(now + remaining)}.`
          : `Pausado · restam ${fmtH(remaining / 60000)}.`;
      } else {
        clock.textContent = fmtClock(elapsed);
      }
    } else if (!T.active && !windowBox.hidden) {
      showWindow();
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
            h('strong', {}, fmtH(s.durationMinutes ?? s.min)),
            h('button', { class: 'btn ghost small danger-text', 'aria-label': 'Apagar sessão', onclick: () => confirm('Apagar esta sessão?') && store.remove(s.id) }, 'Apagar'),
          ),
        ),
      )
    : null;
  hero.append(
    h('div', { class: 'hero-manual' }, h('button', { class: 'btn', onclick: () => sessionForm(null, { data: day }) }, 'Registrar manualmente')),
    ...(sessions.length ? [h('details', { class: 'hero-sessions' }, h('summary', {}, `Sessões do dia (${sessions.length})`), sessionList)] : []),
  );

  // ---------- plano do dia: hábitos e tarefas numa lista só, com ordem editável ----------
  const timeLabel = (x) => (x.hora ? (x.fim ? x.hora + '–' + x.fim : x.hora) : x.fim ? 'até ' + x.fim : '');
  const { items: plan, custom: customOrder } = dayPlan(day);
  const counted = plan.filter((i) => !i.skipped);
  const doneCount = counted.filter((i) => i.done).length;
  const planRows = plan.map((i) =>
    h(
      'li',
      { class: 'row plan-row' + (i.done ? ' is-done' : '') + (i.failed ? ' is-failed' : '') + (i.skipped ? ' is-skipped' : ''), 'data-sort-item': '', 'data-sort-id': i.id },
      dragHandle('Reordenar ' + i.nome),
      bubble({
        id: i.kind === 'habit' ? habitLogId(i.redo ? i.x.id : i.id, i.redo ? i.logDay : day) : i.id,
        checked: i.done,
        failed: i.failed,
        label: i.nome,
        cat: i.cat,
        disabled: i.skipped || (i.kind === 'habit' && day > today),
        onState: (next) => setItemState(i, day, next),
      }),
      h('button', { class: 'grow linklike', onclick: () => (i.kind === 'task' ? taskForm(i.x) : i.redo ? habitForm(i.x) : skipDialog(i.x, day, { onEdit: () => habitForm(i.x) })) }, i.nome, i.kind === 'habit' ? h('small', { class: 'muted plan-kind' }, i.skipped ? ' · não aplicado: ' + (i.skipped.motivo || 'sem motivo') : ' hábito') : null),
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
    h('div', { class: 'block-head' }, h('h2', {}, 'Hábitos e tarefas', info('Arraste pela alça para reordenar hábitos e tarefas deste dia. Toque no nome de um hábito para não aplicá-lo no dia ou editá-lo.')), h('span', { class: 'muted' }, plan.length ? `${doneCount} de ${counted.length}` : '')),
    quickForm,
    plan.length
      ? h('ul', { class: 'rows today-plan-list' }, planRows)
      : empty('Nada para este dia ainda.', h('a', { class: 'btn', href: '#/habitos' }, 'Criar hábitos')),
    customOrder ? h('p', { class: 'muted small-text order-actions' },
      h('button', { class: 'linklike', onclick: () => { const n = saveDefaultOrder(plan, day); toast(n ? 'Ordem padrão dos hábitos atualizada.' : 'Não há hábitos para ordenar.'); } }, 'Salvar como ordem padrão dos hábitos'),
      ' · ',
      h('button', { class: 'linklike', onclick: () => resetDayOrder(day) }, 'Voltar à ordem automática'),
    ) : null,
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
    h('div', { class: 'block-head' }, h('h2', {}, 'Horários e compromissos', info('Mostra os horários reservados na Semana e os compromissos desta data. Um bloco reserva tempo; hábitos e tarefas são acompanhados separadamente nesta Folha do dia.')), h('button', { class: 'btn small', onclick: () => eventoForm(null, { data: day }) }, 'Novo compromisso')),
    agendaRows.length
      ? h('ul', { class: 'rows' }, agendaRows)
      : empty(isToday ? 'Nenhum compromisso fixo hoje.' : 'Nenhum compromisso fixo neste dia.', h('a', { class: 'btn', href: '#/semana' }, 'Montar a semana')),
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
    h('div', { class: 'today-page' },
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
    h('div', { class: 'cols' }, sheet, h('div', { class: 'stack' }, agenda)),
    rules,
    ),
  );

  const list = root.querySelector('.today-plan-list');
  if (list) sortable(list, (ids) => { saveDayOrder(day, ids); });
  return () => clearInterval(tick);
}

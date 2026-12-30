// Cálculos em cima dos registros: horas efetivas e hábitos.
import * as store from './store.js';
import { ymd, parseYmd, addDays, dow, sum } from './util.js';

export const DEFAULTS = {
  meta: 5,
  teto: 6,
  contam: ['obmep', 'olimp', 'escola'],
  regras: [],
};

export const settings = () => ({ ...DEFAULTS, ...(store.get('settings:main') || {}) });

// Lê o cronômetro atual e converte automaticamente registros antigos para o novo formato.
export function timer() {
  const raw = store.get('settings:timer') || {};
  if (raw.active) return {
    ...raw,
    running: !!raw.running,
    mode: raw.mode === 'countdown' ? 'countdown' : 'stopwatch',
    startedAt: Number(raw.startedAt || raw.start || Date.now()),
    runStartedAt: raw.running ? Number(raw.runStartedAt || raw.start || Date.now()) : null,
    elapsedMs: Math.max(0, Number(raw.elapsedMs) || 0),
    plannedMs: Math.max(0, Number(raw.plannedMs) || 0),
  };
  if (raw.running && raw.start) {
    return {
      ...raw,
      active: true,
      mode: 'stopwatch',
      startedAt: Number(raw.start),
      runStartedAt: Number(raw.start),
      elapsedMs: 0,
      plannedMs: 0,
    };
  }
  return { active: false, running: false, mode: 'stopwatch', elapsedMs: 0, plannedMs: 0 };
}

export function timerElapsedMs(value = timer(), now = Date.now()) {
  const t = value || timer();
  return Math.max(0, Number(t.elapsedMs) || 0) + (t.active && t.running && t.runStartedAt
    ? Math.max(0, now - Number(t.runStartedAt))
    : 0);
}

export function timerRemainingMs(value = timer(), now = Date.now()) {
  const t = value || timer();
  return Math.max(0, (Number(t.plannedMs) || 0) - timerElapsedMs(t, now));
}

// "Horas efetivas" = tempo cronometrado em OBMEP e OBM.
export const EFETIVA = 'obmep';

// Tipos que contam como estudo de fato (escolhidos em Configurações).
export const counts = (cat) => (Array.isArray(settings().contam) ? settings().contam : DEFAULTS.contam).includes(cat);

export function sessionMinutes(date, cat = null) {
  return sum(
    store
      .list('session')
      .filter((s) => s.date === date && (!cat || s.cat === cat))
      .map((s) => s.min),
  );
}

export function runningMinutes(now = Date.now()) {
  return timerElapsedMs(timer(), now) / 60000;
}

export function effectiveMinutes(date, now = Date.now()) {
  let total = sum(store.list('session').filter((s) => s.date === date && counts(s.cat)).map((s) => s.min));
  const t = timer();
  if (t.active && counts(t.cat) && ymd(new Date(t.startedAt)) === date) total += runningMinutes(now);
  return total;
}

export function weekDays(start) {
  return Array.from({ length: 7 }, (_, i) => addDays(start, i));
}

export const habitLogId = (habitId, date) => `log:${habitId}:${date}`;
export const isDone = (habitId, date) => !!store.get(habitLogId(habitId, date))?.done;

// Dia em que o hábito foi marcado como "não se aplica" (com motivo). Não entra nas contas.
export const habitSkip = (habitId, date) => { const l = store.get(habitLogId(habitId, date)); return l?.skip ? l : null; };
export function habitsScheduled(date) {
  const wd = dow(parseYmd(date));
  return store.list('habit').filter((x) => (x.days ?? [0, 1, 2, 3, 4, 5, 6]).includes(wd));
}
export function habitsOn(date) {
  return habitsScheduled(date).filter((x) => !habitSkip(x.id, date));
}

// Sequência de dias seguidos (contando só os dias em que o hábito estava marcado para acontecer)
export function streak(habit, today = new Date()) {
  let n = 0;
  for (let i = 0; i < 400; i++) {
    const d = addDays(today, -i);
    const scheduled = (habit.days ?? [0, 1, 2, 3, 4, 5, 6]).includes(dow(d));
    if (!scheduled || habitSkip(habit.id, ymd(d))) continue;
    if (isDone(habit.id, ymd(d))) n++;
    else if (i === 0) continue; // hoje ainda pode ser feito
    else break;
  }
  return n;
}

export function taskProgress(goal) {
  const tasks = store.list('task').filter((t) => t.goalId === goal.id);
  if (!tasks.length) return { pct: Number(goal.progresso) || 0, auto: false, total: 0, done: 0 };
  const done = tasks.filter((t) => t.done).length;
  return { pct: Math.round((done / tasks.length) * 100), auto: true, total: tasks.length, done };
}

// Regularidade dos últimos N dias (só conta os dias em que o hábito estava marcado; hoje só entra se já foi feito).
export function habitRate(habit, days = 30, today = new Date()) {
  let scheduled = 0; let done = 0;
  for (let i = 0; i < days; i++) {
    const d = addDays(today, -i);
    if (!(habit.days ?? [0, 1, 2, 3, 4, 5, 6]).includes(dow(d)) || habitSkip(habit.id, ymd(d))) continue;
    const ok = isDone(habit.id, ymd(d));
    if (i === 0 && !ok) continue;
    scheduled++;
    if (ok) done++;
  }
  return { scheduled, done, pct: scheduled ? Math.round((done / scheduled) * 100) : 0 };
}

export const isFailed = (habitId, date) => !!store.get(habitLogId(habitId, date))?.failed;
export const habitState = (habitId, date) => (isDone(habitId, date) ? 'done' : isFailed(habitId, date) ? 'failed' : 'none');
// Grava o estado de um hábito num dia (none | done | failed). Limpa o pedido de "refazer".
export function setHabitState(habitId, date, state, redo = false) {
  store.save('log', { habitId, date, done: state === 'done', failed: state === 'failed', ...(redo ? { redo: true } : {}) }, habitLogId(habitId, date));
}
export function setHabitSkip(habitId, date, motivo) {
  store.save('log', { habitId, date, done: false, failed: false, skip: true, motivo: String(motivo || '').trim().slice(0, 200) }, habitLogId(habitId, date));
}
export function clearHabitSkip(habitId, date) {
  setHabitState(habitId, date, 'none');
}
export function setTaskState(id, state) {
  store.patch(id, { done: state === 'done', naoFeita: state === 'failed' });
}
// Hábitos de ontem que ficaram sem resposta (nem feito, nem não concluído, nem refazer).
export function yesterdayHabits(today = new Date()) {
  const y = addDays(today, -1);
  const key = ymd(y);
  const wd = dow(y);
  const dayEnd = new Date(y.getFullYear(), y.getMonth(), y.getDate(), 23, 59, 59).getTime();
  return store.list('habit').filter((x) => {
    if (!(x.days ?? [0, 1, 2, 3, 4, 5, 6]).includes(wd)) return false;
    if (x.criadoEm && x.criadoEm > dayEnd) return false;
    const log = store.get(habitLogId(x.id, key));
    return !(log?.done || log?.failed || log?.redo || log?.skip);
  });
}
// Hábitos que o usuário escolheu refazer hoje (do dia anterior).
export function redoHabits(today = new Date()) {
  const key = ymd(addDays(today, -1));
  return store.list('habit').filter((x) => {
    return !!store.get(habitLogId(x.id, key))?.redo;
  }).map((x) => ({ habit: x, day: key, log: store.get(habitLogId(x.id, key)) }));
}
export function redoHabit(habitId, date) {
  store.save('log', { habitId, date, done: false, failed: false, redo: true }, habitLogId(habitId, date));
}

// Horário de um hábito só em um dia específico (sem mudar o hábito).
export const habitDayId = (habitId, date) => `habitday:${habitId}:${date}`;
export function habitTime(x, date) {
  const o = store.get(habitDayId(x.id, date));
  return o ? { hora: o.hora || '', fim: o.fim || '', custom: true } : { hora: x.hora, fim: x.fim, custom: false };
}
export function setHabitTime(habitId, date, hora, fim) {
  store.save('habitday', { habitId, date, hora: hora || '', fim: fim || '' }, habitDayId(habitId, date));
}
export function clearHabitTime(habitId, date) {
  if (store.get(habitDayId(habitId, date))) store.remove(habitDayId(habitId, date));
}

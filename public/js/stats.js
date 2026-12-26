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

export function habitsOn(date) {
  const wd = dow(parseYmd(date));
  return store.list('habit').filter((x) => (x.days ?? [0, 1, 2, 3, 4, 5, 6]).includes(wd));
}

// Sequência de dias seguidos (contando só os dias em que o hábito estava marcado para acontecer)
export function streak(habit, today = new Date()) {
  let n = 0;
  for (let i = 0; i < 400; i++) {
    const d = addDays(today, -i);
    const scheduled = (habit.days ?? [0, 1, 2, 3, 4, 5, 6]).includes(dow(d));
    if (!scheduled) continue;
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
    if (!(habit.days ?? [0, 1, 2, 3, 4, 5, 6]).includes(dow(d))) continue;
    const ok = isDone(habit.id, ymd(d));
    if (i === 0 && !ok) continue;
    scheduled++;
    if (ok) done++;
  }
  return { scheduled, done, pct: scheduled ? Math.round((done / scheduled) * 100) : 0 };
}

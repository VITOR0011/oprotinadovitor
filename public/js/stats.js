// Cálculos em cima dos registros: horas efetivas, sono, hábitos.
import * as store from './store.js';
import { ymd, parseYmd, addDays, dow, sleepMinutes, sum } from './util.js';

export const DEFAULTS = {
  meta: 5,
  teto: 6,
  tela: 2,
  regras: [],
};

export const settings = () => ({ ...DEFAULTS, ...(store.get('settings:main') || {}) });

export const timer = () => store.get('settings:timer') || { running: false };

// "Horas efetivas" = tempo cronometrado em OBMEP e OBM.
export const EFETIVA = 'obmep';

export function sessionMinutes(date, cat = null) {
  return sum(
    store
      .list('session')
      .filter((s) => s.date === date && (!cat || s.cat === cat))
      .map((s) => s.min),
  );
}

export function runningMinutes(now = Date.now()) {
  const t = timer();
  return t.running ? Math.max(0, (now - t.start) / 60000) : 0;
}

export function effectiveMinutes(date, now = Date.now()) {
  let total = sessionMinutes(date, EFETIVA);
  const t = timer();
  if (t.running && t.cat === EFETIVA && ymd(new Date(t.start)) === date) total += runningMinutes(now);
  return total;
}

export function weekDays(start) {
  return Array.from({ length: 7 }, (_, i) => addDays(start, i));
}

export const dayRec = (date) => store.get(`day:${date}`) || {};

export function sleepOn(date) {
  const d = dayRec(date);
  return sleepMinutes(d.bed, d.wake);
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

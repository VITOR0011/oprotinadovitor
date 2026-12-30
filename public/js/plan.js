// Plano do dia: hábitos e tarefas na mesma lista, com ordem editável por dia.
import * as store from './store.js';
import { toMin, ymd, parseYmd, addDays } from './util.js';
import { habitsOn, habitsScheduled, habitSkip, habitTime, isDone, isFailed, redoHabits, setHabitState, setTaskState } from './stats.js';

const orderId = (day) => 'dayorder:' + day;

export function dayPlan(day) {
  const items = [
    ...habitsScheduled(day).map((x) => ({ kind: 'habit', skipped: habitSkip(x.id, day), x, id: x.id, nome: x.nome, cat: x.cat, hora: habitTime(x, day).hora, fim: habitTime(x, day).fim, customTime: habitTime(x, day).custom, base: Number(x.ordem ?? 9999), done: isDone(x.id, day), failed: isFailed(x.id, day) })),
    ...store.list('task').filter((t) => t.prazo === day).map((t) => ({ kind: 'task', x: t, id: t.id, nome: t.titulo, cat: t.cat, hora: t.hora, fim: t.fim, base: 10000 + Number(t.ordemDia ?? t.ordem ?? 9999), done: !!t.done, failed: !!t.naoFeita })),
  ];
  // Hábitos de ontem que você escolheu refazer aparecem hoje, no topo.
  if (day === ymd()) redoHabits().forEach(({ habit, day: from, log }) => items.push({ kind: 'habit', redo: true, logDay: from, x: habit, id: 'redo:' + habit.id, nome: habit.nome + ' (de ontem)', cat: habit.cat, base: 9000, done: !!log.done, failed: !!log.failed }));
  // Ordem automática: sem horário primeiro, depois por horário.
  items.sort((a, b) => {
    const am = toMin(a.hora), bm = toMin(b.hora);
    if (am == null && bm == null) return a.base - b.base || a.nome.localeCompare(b.nome, 'pt-BR');
    if (am == null) return -1;
    if (bm == null) return 1;
    return am - bm || a.base - b.base;
  });
  // Ordem padrão dos hábitos (a mesma da tela Hábitos): eles ocupam as mesmas posições, na sequência escolhida.
  if (items.some((i) => i.kind === 'habit' && !i.redo && i.x.ordem != null)) {
    const slots = items.map((i, n) => (i.kind === 'habit' && !i.redo ? n : -1)).filter((n) => n >= 0);
    const sorted = slots.map((n) => items[n]).sort((a, b) => a.base - b.base || a.nome.localeCompare(b.nome, 'pt-BR'));
    slots.forEach((n, k) => { items[n] = sorted[k]; });
  }
  const custom = store.get(orderId(day))?.ids;
  if (!Array.isArray(custom) || !custom.length) return { items, custom: false };
  const pos = new Map(custom.map((id, i) => [id, i]));
  const known = items.filter((i) => pos.has(i.id)).sort((a, b) => pos.get(a.id) - pos.get(b.id));
  const fresh = items.filter((i) => !pos.has(i.id));
  return { items: [...known, ...fresh], custom: true };
}

export function saveDayOrder(day, ids) {
  store.save('dayorder', { ids }, orderId(day));
  // Limpa ordens de dias antigos para não acumular registros.
  const limit = ymd(addDays(new Date(), -14));
  store.list('dayorder').forEach((r) => { if (r.id.slice(9) < limit) store.remove(r.id); });
}

export function resetDayOrder(day) {
  if (store.get(orderId(day))) store.remove(orderId(day));
}

// Muda o estado (none | done | failed) de um item do plano do dia.
export function setItemState(i, day, state) {
  if (i.kind === 'task') return setTaskState(i.id, state);
  if (i.redo) return setHabitState(i.x.id, i.logDay, state, true);
  return setHabitState(i.id, day, state);
}

// Transforma a ordem atual do dia na ordem padrão dos hábitos (vale para todos os dias).
export function saveDefaultOrder(plan, day) {
  const ids = plan.filter((i) => i.kind === 'habit' && !i.redo).map((i) => i.id);
  ids.forEach((id, n) => store.patch(id, { ordem: n }));
  resetDayOrder(day);
  return ids.length;
}

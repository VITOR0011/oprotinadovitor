import { h, mount, chip, empty, info } from '../ui.js';
import * as store from '../store.js';
import { CATS, catVar } from '../cats.js';
import { DIAS, DIAS_LONGOS, dow, fmtH, toMin, sum, ymd, addDays, weekStart } from '../util.js';
import { blocoForm } from '../forms.js';

const duration = (b) => {
  const s = toMin(b.inicio);
  const e = toMin(b.fim);
  return s == null || e == null ? 0 : (e - s + 1440) % 1440;
};

export function render(root) {
  const blocos = store.list('bloco');
  const today = dow(new Date());
  const start = weekStart(new Date());

  // Choques de horário em cada dia
  const clash = new Set();
  const perDay = DIAS.map((_, d) => {
    const list = blocos.filter((b) => (b.days ?? []).includes(d)).sort((a, b) => (toMin(a.inicio) ?? 0) - (toMin(b.inicio) ?? 0));
    let maxEnd = -1;
    for (const b of list) {
      const s = toMin(b.inicio) ?? 0;
      if (s < maxEnd) clash.add(`${d}:${b.id}`);
      maxEnd = Math.max(maxEnd, s + duration(b));
    }
    return list;
  });

  const order = [6, 0, 1, 2, 3, 4, 5]; // domingo primeiro
  const columns = order.map((d, pos) => [perDay[d], d, pos]).map(([list, d, pos]) =>
    h(
      'section',
      { class: 'daycol' + (d === today ? ' today' : '') },
      h('h3', {},
        h('span', { class: 'long' }, DIAS_LONGOS[d]),
        h('span', { class: 'short' }, DIAS[d]),
        h('small', { class: 'day-date' }, ymd(addDays(start, pos)).split('-').reverse().slice(0, 2).join('/')),
        h('a', { class: 'day-open', href: '#/hoje?data=' + ymd(addDays(start, pos)) }, 'Abrir dia'),
      ),
      list.length
        ? list.map((b) =>
            h(
              'button',
              { class: 'block-card' + (clash.has(`${d}:${b.id}`) ? ' clash' : ''), vars: { '--tint': catVar(b.cat) }, onclick: () => blocoForm(b), 'aria-label': `Editar ${b.nome}, ${b.inicio} a ${b.fim}` },
              h('b', {}, `${b.inicio} a ${b.fim}`),
              h('span', {}, b.nome),
              clash.has(`${d}:${b.id}`) ? h('small', { class: 'late' }, 'Choca com outro bloco') : null,
            ),
          )
        : h('p', { class: 'muted small-text' }, 'Livre'),
    ),
  );

  // Total planejado por categoria na semana
  const totals = CATS.map((c) => [c, sum(blocos.filter((b) => b.cat === c.id).map((b) => duration(b) * (b.days ?? []).length))]).filter(([, m]) => m > 0);

  mount(
    root,
    h(
      'header',
      { class: 'page-head row-head' },
      h('div', {}, h('h1', {}, 'Semana', info('Planeje horários reservados que se repetem durante a semana. Um bloco reserva tempo para uma atividade; não é um hábito para marcar nem uma tarefa para concluir. Abra um dia para executar as atividades na Folha do dia.'))),
      h('div', { class: 'head-actions' },
        h('a', { class: 'btn', href: '#/hoje?data=' + ymd(new Date()), 'data-route': 'hoje' }, 'Abrir hoje'),
        h('button', { class: 'btn primary', onclick: () => blocoForm() }, 'Novo horário'),
      ),
    ),
    blocos.length ? null : empty('Nenhum horário reservado ainda. Comece pelos compromissos fixos e depois distribua suas atividades.', h('button', { class: 'btn primary', onclick: () => blocoForm() }, 'Reservar primeiro horário')),
    h('div', { class: 'week-grid' }, columns),
    totals.length
      ? h(
          'section',
          { class: 'block' },
          h('h2', {}, 'Tempo reservado na semana'),
          h('div', { class: 'chips' }, totals.map(([c, m]) => h('span', { class: 'chip-line' }, chip(c.id), ` ${fmtH(m)}`))),
        )
      : null,
  );
}

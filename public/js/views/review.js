import { h, mount, bar } from '../ui.js';
import * as store from '../store.js';
import { CATS } from '../cats.js';
import { ymd, addDays, weekStart, fmtH, fmtDate, sum, dow } from '../util.js';
import { settings, weekDays, isDone, habitsOn, EFETIVA, sleepOn, dayRec } from '../stats.js';

let offset = 0;

const QUESTOES = [
  ['a1', 'Cumpri os horários da vida espiritual?'],
  ['a2', 'Dormi e acordei nos horários?'],
  ['a3', 'Qual foi meu maior desfoco?'],
  ['a4', 'O que corto ou ajusto na próxima semana?'],
];

export function render(root) {
  const S = settings();
  const start = addDays(weekStart(new Date()), offset * 7);
  const days = weekDays(start);
  const strs = days.map(ymd);
  const today = ymd();
  const sessions = store.list('session').filter((s) => strs.includes(s.date));

  const perDay = strs.map((d) => sum(sessions.filter((s) => s.date === d && s.cat === EFETIVA).map((s) => s.min)));
  const total = sum(perDay);
  const diasMeta = perDay.filter((m) => m / 60 >= S.meta).length;

  // Hábitos: feito / previsto (só até hoje)
  const byCat = new Map();
  let done = 0;
  let planned = 0;
  strs.forEach((ds) => {
    if (ds > today) return;
    habitsOn(ds).forEach((x) => {
      const cur = byCat.get(x.cat) || { done: 0, planned: 0 };
      cur.planned++;
      planned++;
      if (isDone(x.id, ds)) {
        cur.done++;
        done++;
      }
      byCat.set(x.cat, cur);
    });
  });

  const sleeps = strs.map((d) => sleepOn(d)).filter((m) => m != null);
  const telas = strs.map((d) => dayRec(d).tela).filter((t) => t != null);
  const avg = (a) => (a.length ? sum(a) / a.length : null);
  const erros = store.list('erro');
  const weekMs = [start.getTime(), addDays(start, 7).getTime()];
  const novos = erros.filter((e) => e.at >= weekMs[0] && e.at < weekMs[1]).length;
  const refeitos = erros.filter((e) => e.refeito).length;

  const id = `rev:${strs[0]}`;
  const saved = store.get(id) || {};

  const stat = (label, value, hint) => h('div', { class: 'stat' }, h('small', { class: 'muted' }, label), h('strong', {}, value), hint ? h('small', { class: 'muted' }, hint) : null);

  mount(
    root,
    h(
      'header',
      { class: 'page-head row-head' },
      h('div', {}, h('h1', {}, 'Revisão da semana'), h('p', { class: 'muted' }, `${fmtDate(strs[0])} a ${fmtDate(strs[6])}. Faça aos domingos, sem pular.`)),
      h('div', { class: 'head-actions' }, h('button', { class: 'btn', onclick: () => ((offset -= 1), render(root)) }, 'Anterior'), offset ? h('button', { class: 'btn', onclick: () => ((offset = 0), render(root)) }, 'Esta semana') : null, h('button', { class: 'btn', onclick: () => ((offset += 1), render(root)) }, 'Próxima')),
    ),
    h(
      'section',
      { class: 'stats' },
      stat('Horas efetivas', fmtH(total), `meta de ${fmtH(S.meta * 60 * 6)}`),
      stat('Dias com meta batida', `${diasMeta} de 6`, `meta de ${S.meta}h por dia`),
      stat('Hábitos feitos', planned ? `${Math.round((done / planned) * 100)}%` : '–', planned ? `${done} de ${planned}` : 'nenhum previsto'),
      stat('Sono médio', avg(sleeps) != null ? fmtH(avg(sleeps)) : '–', sleeps.length ? `${sleeps.length} noite${sleeps.length > 1 ? 's' : ''} registrada${sleeps.length > 1 ? 's' : ''}` : 'sem registros'),
      stat('Tela média', avg(telas) != null ? `${avg(telas).toFixed(1).replace('.', ',')}h` : '–', `limite de ${S.tela}h`),
      stat('Erros', `${novos} novos`, `${refeitos} refeitos no total`),
    ),
    byCat.size
      ? h(
          'section',
          { class: 'block' },
          h('h2', {}, 'Hábitos por categoria'),
          h(
            'ul',
            { class: 'rank' },
            CATS.filter((c) => byCat.has(c.id)).map((c) => {
              const v = byCat.get(c.id);
              return h('li', {}, h('span', { class: 'rank-name' }, c.nome), bar((v.done / v.planned) * 100, c.id, c.nome), h('strong', {}, `${v.done}/${v.planned}`));
            }),
          ),
        )
      : null,
    h(
      'section',
      { class: 'block' },
      h('h2', {}, 'Suas respostas'),
      QUESTOES.map(([key, q]) =>
        h('label', { class: 'field' }, h('span', { class: 'field-label' }, q), h('textarea', { rows: 3, value: saved[key] ?? '', onchange: (e) => store.save('note', { ...(store.get(id) || {}), [key]: e.target.value.trim() }, id) })),
      ),
    ),
  );
}

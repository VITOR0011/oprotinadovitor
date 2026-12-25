import { h, mount, bubble, chip, bar, empty, info } from '../ui.js';
import * as store from '../store.js';
import { CATS, TEMAS, TIPOS_ERRO } from '../cats.js';
import { ymd, addDays, weekStart, DIAS, fmtH, fmtDate, sum } from '../util.js';
import { settings, weekDays, counts } from '../stats.js';
import { erroForm } from '../forms.js';

let offset = 0;
let onlyPending = false;

function ranking(title, counts, total, hue) {
  const rows = [...counts.entries()].sort((a, b) => b[1] - a[1]);
  return h(
    'section',
    { class: 'block' },
    h('h3', {}, title),
    rows.length
      ? h(
          'ul',
          { class: 'rank' },
          rows.map(([name, n]) =>
            h('li', {}, h('span', { class: 'rank-name' }, name), bar((n / total) * 100, hue, `${name}: ${n}`), h('strong', {}, String(n))),
          ),
        )
      : h('p', { class: 'muted' }, 'Ainda sem dados.'),
  );
}

export function render(root) {
  const S = settings();
  const start = addDays(weekStart(new Date()), offset * 7);
  const days = weekDays(start);
  const sessions = store.list('session');
  const scale = Math.max(8, Math.ceil(S.teto) + 1);

  // ---------- horas da semana ----------
  const perDay = days.map((d) => sum(sessions.filter((s) => s.date === ymd(d) && counts(s.cat)).map((s) => s.min)));
  const weekTotal = sum(perDay);
  const weekMeta = S.meta * 60 * 6; // domingo é livre de olimpíada
  const bars = h(
    'div',
    { class: 'columns', role: 'img', vars: { '--meta': `${(S.meta / scale) * 100}%` }, 'aria-label': `Horas efetivas por dia: ${perDay.map((m, i) => `${DIAS[i]} ${fmtH(m)}`).join(', ')}` },
    perDay.map((m, i) =>
      h(
        'a',
        { class: 'col' + (ymd(days[i]) === ymd() ? ' today' : ''), href: '#/hoje?data=' + ymd(days[i]), title: 'Abrir a folha do dia', 'aria-label': `Abrir a folha de ${DIAS[i]}, ${fmtDate(ymd(days[i]))}` },
        h('div', { class: 'col-bar' }, h('div', { class: 'col-fill' + (m / 60 > S.teto ? ' over' : m / 60 >= S.meta ? ' done' : ''), vars: { '--h': `${Math.min(100, (m / 60 / scale) * 100)}%` } })),
        h('b', {}, DIAS[i]),
        h('small', {}, m ? fmtH(m) : '–'),
      ),
    ),
  );

  const byCat = CATS.map((c) => [c, sum(sessions.filter((s) => s.cat === c.id && days.some((d) => ymd(d) === s.date)).map((s) => s.min))]).filter(([, m]) => m > 0);

  // tempo por tipo (categoria) em cada dia da semana
  const perCat = CATS.map((c) => [c, days.map((d) => sum(sessions.filter((s) => s.cat === c.id && s.date === ymd(d)).map((s) => s.min)))]).filter(([, row]) => sum(row) > 0);
  const timeTable = perCat.length
    ? h('div', { class: 'time-table-wrap' }, h('table', { class: 'time-table' },
        h('thead', {}, h('tr', {}, h('th', {}, 'Tipo'), days.map((d, i) => h('th', {}, h('a', { href: '#/hoje?data=' + ymd(d), title: 'Abrir a folha do dia' }, DIAS[i]))), h('th', {}, 'Total'))),
        h('tbody', {}, perCat.map(([c, row]) => h('tr', {}, h('th', { scope: 'row' }, chip(c.id)), row.map((m) => h('td', {}, m ? fmtH(m) : '–')), h('td', {}, h('strong', {}, fmtH(sum(row)))))))))
    : null;

  const weekBlock = h(
    'section',
    { class: 'block' },
    h('div', { class: 'block-head' }, h('h2', {}, 'Horas da semana'), h('span', { class: 'muted' }, `${fmtDate(ymd(days[0]))} a ${fmtDate(ymd(days[6]))}`)),
    h('p', { class: 'lead' }, `${fmtH(weekTotal)} de ${fmtH(weekMeta)} de estudo. Toque em um dia para abrir a folha dele. `, info(`A meta semanal conta 6 dias: domingo é livre. Só os tipos marcados em Configurações contam como estudo. A linha tracejada marca a meta de ${S.meta}h por dia.`)),
    bars,
    timeTable,
    byCat.length ? null : h('p', { class: 'muted' }, 'Nenhuma sessão cronometrada nesta semana.'),
  );

  // ---------- áreas de estudo: o elo com a Central ----------
  const areaMinutes = new Map(byCat.map(([cat, min]) => [cat.id, min]));
  const areaItems = store.list('area_item');
  const areasBlock = h(
    'section',
    { class: 'block' },
    h('div', { class: 'block-head' }, h('h2', {}, 'Áreas de estudo'), h('a', { class: 'text-link', href: '#/central' }, 'Abrir a Central')),
    h('p', { class: 'lead' }, 'O tempo desta semana em cada área, com o que já está guardado na Central dela.'),
    h('div', { class: 'study-areas' }, CATS.map((c) => {
      const min = areaMinutes.get(c.id) || 0;
      const items = areaItems.filter((x) => x.area === c.id);
      const open = items.filter((x) => x.kind === 'plan' && x.status !== 'done').length;
      const share = weekTotal ? Math.min(100, (min / weekTotal) * 100) : 0;
      return h('a', {
        class: 'area-study-card',
        href: '#/central?area=' + encodeURIComponent(c.id),
        vars: { '--area-color': 'var(--c-' + c.id + ')' },
      },
        h('div', { class: 'asc-head' }, h('h3', {}, c.nome), h('span', { class: 'asc-hours' }, min ? fmtH(min) : '—')),
        h('div', { class: 'asc-bar' }, h('i', { vars: { '--fill': share + '%' } })),
        h('p', { class: 'asc-meta' }, items.length
          ? items.length + (items.length === 1 ? ' item na Central' : ' itens na Central')
            + (open ? ' · ' + open + (open === 1 ? ' plano em aberto' : ' planos em aberto') : '')
          : 'Nada guardado na Central ainda'),
      );
    })),
  );

  // ---------- sessões vinculadas a planos da Central ---------- 
  const linkedSessions = sessions
    .filter((session) => session.sourceItemId && store.get(session.sourceItemId))
    .sort((a, b) => (b.date || '').localeCompare(a.date || '') || Number(b.start || 0) - Number(a.start || 0))
    .slice(0, 5);
  const linkedBlock = linkedSessions.length
    ? h('section', { class: 'block linked-study-block' },
        h('div', { class: 'block-head' }, h('h2', {}, 'Estudos vinculados à Central')),
        h('ul', { class: 'rows tight' }, linkedSessions.map((session) => {
          const plan = store.get(session.sourceItemId);
          return h('li', { class: 'row linked-study-row' },
            h('div', { class: 'grow' },
              h('strong', {}, session.label || plan.title),
              h('small', { class: 'muted' }, fmtDate(session.date) + ' · ' + plan.title),
            ),
            h('span', { class: 'time' }, fmtH(session.min)),
            h('a', {
              class: 'btn ghost small',
              href: '#/central?area=' + encodeURIComponent(session.sourceArea || plan.area) + '&tab=' + encodeURIComponent(plan.kind || 'overview'),
            }, 'Abrir Central'),
          );
        })),
      )
    : null;

  // ---------- caderno de erros ----------
  const erros = store.list('erro');
  const temaCount = new Map();
  const tipoCount = new Map();
  erros.forEach((e) => {
    temaCount.set(e.tema, (temaCount.get(e.tema) || 0) + 1);
    const t = TIPOS_ERRO.find(([v]) => v === e.tipo)?.[1] ?? e.tipo;
    tipoCount.set(t, (tipoCount.get(t) || 0) + 1);
  });
  const top = [...temaCount.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3);
  const shown = erros
    .filter((e) => !onlyPending || !e.refeito)
    .sort((a, b) => Number(a.refeito) - Number(b.refeito) || (a.refazer || '9999').localeCompare(b.refazer || '9999'));
  const today = ymd();

  const errorList = shown.length
    ? h(
        'ul',
        { class: 'rows' },
        shown.map((e) =>
          h(
            'li',
            { class: 'row' + (e.refeito ? ' is-done' : '') },
            bubble({ id: e.id, checked: e.refeito, label: `Refiz: ${e.prova} ${e.questao || ''}`, cat: 'obmep', onToggle: (v) => store.patch(e.id, { refeito: v }) }),
            h('div', { class: 'grow' }, h('div', {}, `${e.prova}${e.questao ? `, questão ${e.questao}` : ''}`), h('small', { class: 'muted' }, `${e.tema}. ${TIPOS_ERRO.find(([v]) => v === e.tipo)?.[1] ?? ''}`)),
            e.refazer ? h('span', { class: !e.refeito && e.refazer < today ? 'late' : 'time' }, `refazer ${fmtDate(e.refazer)}`) : null,
            h('button', { class: 'btn ghost small', onclick: () => erroForm(e) }, 'Editar'),
          ),
        ),
      )
    : empty(
        erros.length ? 'Nenhum erro pendente. Bom sinal.' : 'Sem erros registrados. Faça de 2 a 3 provas antigas, cronometradas e sem consulta, e registre cada erro aqui. É assim que o painel descobre seus pontos fracos.',
        h('button', { class: 'btn primary', onclick: () => erroForm() }, 'Registrar erro'),
      );

  const errosBlock = h(
    'section',
    { class: 'block' },
    h(
      'div',
      { class: 'block-head' },
      h('h2', {}, 'Caderno de erros'),
      h('div', { class: 'head-actions' }, h('button', { class: 'btn small' + (onlyPending ? ' on' : ''), 'aria-pressed': String(onlyPending), onclick: () => ((onlyPending = !onlyPending), render(root)) }, 'Só para refazer'), h('button', { class: 'btn primary small', onclick: () => erroForm() }, 'Registrar erro')),
    ),
    top.length ? h('p', { class: 'lead' }, 'Pontos fracos agora: ', top.map(([t, n], i) => `${t} (${n})${i < top.length - 1 ? ', ' : '.'}`)) : null,
    errorList,
  );

  mount(
    root,
    h(
      'header',
      { class: 'page-head row-head' },
      h('div', {}, h('h1', {}, 'Estudo', info('Horas de estudo da semana por tipo e caderno de erros. Os tipos que contam como estudo são escolhidos em Configurações.'))),
      h('div', { class: 'head-actions' }, h('button', { class: 'btn', onclick: () => ((offset -= 1), render(root)) }, 'Anterior'), offset ? h('button', { class: 'btn', onclick: () => ((offset = 0), render(root)) }, 'Esta semana') : null, h('button', { class: 'btn', onclick: () => ((offset += 1), render(root)) }, 'Próxima')),
    ),
    weekBlock,
    areasBlock,
    linkedBlock,
    erros.length ? h('div', { class: 'cols even' }, ranking('Erros por tema', temaCount, erros.length, 'obmep'), ranking('Erros por motivo', tipoCount, erros.length, 'olimp')) : null,
    errosBlock,
  );
}

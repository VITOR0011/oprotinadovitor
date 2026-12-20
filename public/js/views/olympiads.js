import { h, mount, chip, empty } from '../ui.js';
import * as store from '../store.js';
import { ymd, parseYmd, fmtDate } from '../util.js';
import { olimpForm, ESTUDO } from '../forms.js';

const daysTo = (s) => Math.round((parseYmd(s) - parseYmd(ymd())) / 86400000);

function when(s, label) {
  if (!s) return h('span', { class: 'muted' }, `${label}: a definir`);
  const d = daysTo(s);
  const text = d < 0 ? 'passou' : d === 0 ? 'hoje' : `em ${d} dia${d === 1 ? '' : 's'}`;
  return h('span', {}, `${label}: ${fmtDate(s)} `, h('span', { class: d < 0 ? 'muted' : d <= 14 ? 'late' : 'muted' }, `(${text})`));
}

export function render(root) {
  const list = store.list('olimp').sort((a, b) => (a.ordem ?? 99) - (b.ordem ?? 99) || a.nome.localeCompare(b.nome, 'pt-BR'));
  const estudando = list.filter((o) => o.estudo === 'andamento');
  const moveOlympiad = (item, delta) => {
    const index = list.findIndex((x) => x.id === item.id); const target = index + delta;
    if (target < 0 || target >= list.length) return;
    const next = [...list]; [next[index], next[target]] = [next[target], next[index]];
    next.forEach((x, i) => store.save('olimp', { ...x, ordem: i + 1 }, x.id));
  };

  mount(
    root,
    h(
      'header',
      { class: 'page-head row-head' },
      h('div', {}, h('h1', {}, 'Olimpíadas'), h('p', { class: 'muted' }, 'Em ordem de prioridade. Cada uma começa com 2 a 3 dias de estudo básico, só para entender a prova e o conteúdo mínimo.')),
      h('button', { class: 'btn primary', onclick: () => olimpForm() }, 'Nova olimpíada'),
    ),
    estudando.length > 1 ? h('p', { class: 'warn', role: 'status' }, `Você marcou ${estudando.length} olimpíadas em estudo ao mesmo tempo (${estudando.map((o) => o.nome).join(', ')}). A regra é uma por vez.`) : null,
    list.length
      ? h(
          'ol',
          { class: 'olimp-list' },
          list.map((o) =>
            h(
              'li',
              { class: 'olimp' + (o.estudo === 'feito' ? ' is-done' : '') },
              h('span', { class: 'ordem', 'aria-hidden': 'true' }, String(o.ordem ?? '')),
              h(
                'div',
                { class: 'grow' },
                h('h3', {}, o.nome),
                h('div', { class: 'olimp-dates' }, when(o.inscricao, 'Inscrições até'), when(o.prova, 'Prova')),
                o.notas ? h('p', { class: 'muted pre' }, o.notas) : null,
              ),
              h(
                'select',
                {
                  class: 'state-select',
                  'aria-label': `Estudo básico de ${o.nome}`,
                  value: o.estudo ?? 'nao',
                  onchange: (e) => store.patch(o.id, { estudo: e.target.value }),
                },
                ESTUDO.map(([v, t]) => h('option', { value: v }, t)),
              ),
              h('div', { class: 'olimp-actions' }, h('button', { class: 'btn ghost small', disabled: list.indexOf(o) === 0, title: 'Mover para cima', onclick: () => moveOlympiad(o, -1) }, '↑'), h('button', { class: 'btn ghost small', disabled: list.indexOf(o) === list.length - 1, title: 'Mover para baixo', onclick: () => moveOlympiad(o, 1) }, '↓'), h('button', { class: 'btn ghost small', onclick: () => olimpForm(o), 'aria-label': `Editar ${o.nome}` }, 'Editar')),
            ),
          ),
        )
      : empty('Nenhuma olimpíada cadastrada.', h('button', { class: 'btn primary', onclick: () => olimpForm() }, 'Adicionar')),
  );
}

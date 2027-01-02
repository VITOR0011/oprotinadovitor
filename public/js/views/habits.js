import { h, mount, bubble, empty, toast, sortable, dragHandle, info } from '../ui.js';
import * as store from '../store.js';
import { CATS, catVar } from '../cats.js';
import { ymd, addDays, weekStart, SEMANA_DIAS, fmtDate } from '../util.js';
import { habitLogId, isDone, isFailed, setHabitState, streak, weekDays } from '../stats.js';
import { habitForm } from '../forms.js';

let offset = 0;
const COMPACT_KEY = 'rotinas:habits-compact';
const isCompact = () => { try { return localStorage.getItem(COMPACT_KEY) === '1'; } catch { return false; } };
const setCompact = (v) => { try { localStorage.setItem(COMPACT_KEY, v ? '1' : '0'); } catch {} };

function baseSort(a, b) {
  const categoryOrder = (id) => {
    const index = CATS.findIndex((cat) => cat.id === id);
    return index < 0 ? 999 : index;
  };
  return categoryOrder(a.cat) - categoryOrder(b.cat)
    || (a.hora || '99').localeCompare(b.hora || '99')
    || a.nome.localeCompare(b.nome, 'pt-BR');
}
function orderHabits(list) {
  return [...list].sort((a, b) => {
    const ao = a.ordem == null ? Infinity : Number(a.ordem);
    const bo = b.ordem == null ? Infinity : Number(b.ordem);
    return ao - bo || baseSort(a, b);
  });
}
function persistOrder(list) {
  store.saveMany('habit', list.map((item, i) => ({
    id: item.id,
    data: { ...item, ordem: i + 1 },
  })));
}

export function render(root) {
  const start = addDays(weekStart(new Date()), offset * 7);
  const days = weekDays(start);
  const todayStr = ymd();
  const habits = orderHabits(store.list('habit'));
  let planned = 0;
  let done = 0;

  const dayHead = h('div', { class: 'habit-week-head' },
    days.map((d, i) => h('span', {
      class: 'dayhead' + (ymd(d) === todayStr ? ' today' : ''),
    }, h('b', {}, SEMANA_DIAS[i]), h('small', {}, String(d.getDate())))),
    h('span', { class: 'dayhead streak-head' }, h('b', {}, 'Seq.')),
  );

  const rows = habits.map((item) => {
    const scheduled = item.days ?? [0, 1, 2, 3, 4, 5, 6];
    const cells = days.map((date, i) => {
      const dateKey = ymd(date);
      if (!scheduled.includes((i + 6) % 7)) return h('span', { class: 'cell off', 'aria-hidden': 'true' }, '–');
      const future = dateKey > todayStr;
      const checked = isDone(item.id, dateKey);
      if (!future) {
        planned++;
        if (checked) done++;
      }
      return h('span', { class: 'cell' }, bubble({
        id: habitLogId(item.id, dateKey),
        checked,
        failed: isFailed(item.id, dateKey),
        label: item.nome + ', ' + SEMANA_DIAS[i] + ' ' + date.getDate(),
        cat: item.cat,
        disabled: future,
        onState: (next) => setHabitState(item.id, dateKey, next),
      }));
    });

    const actions = h('div', { class: 'habit-actions' },
      h('button', { class: 'btn ghost small', onclick: () => habitForm(item) }, 'Editar'),
      h('button', {
        class: 'btn ghost small danger-text',
        onclick: () => {
          if (!confirm('Apagar o hábito "' + item.nome + '"? Os registros antigos dele também serão removidos.')) return;
          store.list('log').filter((log) => log.habitId === item.id).forEach((log) => store.remove(log.id));
          store.remove(item.id);
          toast('Hábito apagado.');
        },
      }, 'Apagar'),
    );

    return h('article', {
      class: 'habit-card',
      'data-sort-item': '',
      'data-sort-id': item.id,
      vars: { '--tint': catVar(item.cat) },
    },
      h('div', { class: 'habit-name' },
        dragHandle('Reordenar hábito ' + item.nome),
        h('div', { class: 'habit-name-info' },
          h('strong', { onclick: () => { if (isCompact()) habitForm(item); } }, item.nome),
          store.get(item.goalId)?.titulo ? h('a', { class: 'habit-goal', href: '#/metas', title: 'Meta associada' }, '◎ ' + store.get(item.goalId).titulo) : null,
          item.hora ? h('small', {}, item.fim ? item.hora + '–' + item.fim : item.hora) : item.fim ? h('small', {}, 'até ' + item.fim) : null,
        ),
        actions,
      ),
      h('div', { class: 'habit-week-days' },
        cells,
        h('span', { class: 'cell streak' }, String(streak(item))),
      ),
    );
  });

  const pct = planned ? Math.round(done / planned * 100) : 0;
  const label = fmtDate(ymd(days[0])) + ' a ' + fmtDate(ymd(days[6]));
  mount(root,
    h('header', { class: 'page-head row-head' },
      h('div', {},
        h('h1', {}, 'Hábitos', info('Hábito é uma ação que se repete. Defina os dias em que pretende fazê-la e marque cada dia. Tarefas pontuais ficam em Metas. Toque na bolinha de novo para marcar como não concluída (X vermelho).')),
        h('p', { class: 'muted' }, 'Semana de ' + label + '. ' + (planned ? pct + '% concluído até hoje.' : '')),
      ),
      h('div', { class: 'head-actions' },
        h('button', { class: 'btn', onclick: () => ((offset -= 1), render(root)) }, 'Anterior'),
        offset !== 0 ? h('button', { class: 'btn', onclick: () => ((offset = 0), render(root)) }, 'Esta semana') : null,
        h('button', { class: 'btn', onclick: () => ((offset += 1), render(root)) }, 'Próxima'),
        h('button', { class: 'btn', title: 'Alterna entre lista completa e compacta', onclick: () => { setCompact(!isCompact()); render(root); } }, isCompact() ? 'Vista completa' : 'Vista compacta'),
        h('button', { class: 'btn primary', onclick: () => habitForm() }, 'Novo hábito'),
      ),
    ),
    habits.length
      ? h('div', { class: 'sheet-wrap habits-table' + (isCompact() ? ' is-compact' : '') },
          h('div', { class: 'habit-table-head' },
            h('span', { class: 'habit-head-label' }, 'Hábito'),
            dayHead,
          ),
          rows,
        )
      : empty('Nenhum hábito cadastrado. Crie uma rotina que queira repetir.', h('button', { class: 'btn primary', onclick: () => habitForm() }, 'Criar primeiro hábito')),
    h('p', { class: 'muted note' }, 'Use a alça para reordenar. A sequência considera apenas os dias programados para cada hábito.'),
  );

  const list = root.querySelector('.habits-table');
  if (list) sortable(list, (ids) => {
    const byId = new Map(habits.map((item) => [item.id, item]));
    persistOrder(ids.map((id) => byId.get(id)).filter(Boolean));
  });
}

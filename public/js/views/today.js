import { h, mount, bubble, chip, empty, toast } from '../ui.js';
import * as store from '../store.js';
import { CATS, catOptions } from '../cats.js';
import { ymd, parseYmd, addDays, fmtH, fmtClock, fmtLong, fmtTime, sleepMinutes, dow, toMin, sum } from '../util.js';
import { parseQuick } from '../parse.js';
import { settings, timer, effectiveMinutes, habitsOn, habitLogId, isDone, dayRec, EFETIVA } from '../stats.js';
import { taskForm, eventoForm } from '../forms.js';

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

  // ---------- cronômetro ----------
  const clock = h('div', { class: 'clock', 'aria-live': 'off' });
  const catSel = h('select', { 'aria-label': 'Categoria do estudo' }, CATS.map((c) => h('option', { value: c.id }, c.nome)));
  catSel.value = EFETIVA;
  const labelIn = h('input', { type: 'text', placeholder: 'O que vai estudar? (opcional)', 'aria-label': 'O que vai estudar', maxlength: 80 });

  const start = () => store.save('settings', { running: true, start: Date.now(), cat: catSel.value, label: labelIn.value.trim() }, 'settings:timer');
  const stop = () => {
    const now = Date.now();
    const min = (now - T.start) / 60000;
    store.save('settings', { running: false }, 'settings:timer');
    if (min < 1) return toast('Menos de 1 minuto. Não foi salvo.');
    store.save('session', { date: ymd(new Date(T.start)), start: T.start, end: now, min, cat: T.cat, label: T.label || '' });
    toast(`Salvo: ${fmtH(min)}`);
  };

  const controls = !isToday ? h('p', { class: 'muted' }, 'O cronômetro só pode ser iniciado ou encerrado no dia atual.') : T.running
    ? h(
        'div',
        { class: 'timer-row running' },
        h('div', {}, clock, h('p', { class: 'muted' }, `${CATS.find((c) => c.id === T.cat)?.nome ?? ''}${T.label ? `: ${T.label}` : ''}. Começou às ${fmtTime(T.start)}.`)),
        h('button', { class: 'btn primary big', onclick: stop }, 'Parar e salvar'),
      )
    : h('div', { class: 'timer-row' }, catSel, labelIn, h('button', { class: 'btn primary big', onclick: start }, 'Iniciar'));

  const hero = h(
    'section',
    { class: 'hero' },
    h('h2', { class: 'hero-title' }, 'Horas efetivas do dia'),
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
    if (T.running && ymd(new Date(T.start)) === day) clock.textContent = fmtClock(now - T.start);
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
            h('span', { class: 'grow' }, s.label || ''),
            chip(s.cat),
            h('strong', {}, fmtH(s.min)),
            h('button', { class: 'btn ghost small', 'aria-label': 'Apagar sessão', onclick: () => confirm('Apagar esta sessão?') && store.remove(s.id) }, 'Apagar'),
          ),
        ),
      )
    : null;

  // ---------- folha do dia ----------
  // Sem horário primeiro (na ordem das categorias), depois os que têm horário marcado.
  const catIdx = (id) => CATS.findIndex((c) => c.id === id);
  const habits = habitsOn(day).sort((a, b) => Number(!!a.hora) - Number(!!b.hora) || (a.hora && b.hora ? a.hora.localeCompare(b.hora) : catIdx(a.cat) - catIdx(b.cat)) || a.nome.localeCompare(b.nome, 'pt-BR'));
  const doneCount = habits.filter((x) => isDone(x.id, day)).length;
  const tasks = store
    .list('task')
    .filter((t) => t.prazo === day)
    .sort((a, b) => (toMin(a.hora) ?? 1440) - (toMin(b.hora) ?? 1440));

  const habitRows = habits.map((x) => {
    const done = isDone(x.id, day);
    return h(
      'li',
      { class: 'row' + (done ? ' is-done' : '') },
      bubble({
        id: habitLogId(x.id, day),
        checked: done,
        label: x.nome,
        cat: x.cat,
        disabled: day > today,
        onToggle: (v) => store.save('log', { habitId: x.id, date: day, done: v }, habitLogId(x.id, day)),
      }),
      h('span', { class: 'grow' }, x.nome),
      x.hora ? h('span', { class: 'time' }, x.hora) : null,
    );
  });
  const taskRows = tasks.map((t) =>
    h(
      'li',
      { class: 'row' },
      bubble({ id: t.id, checked: !!t.done, label: t.titulo, cat: t.cat, onToggle: (v) => store.patch(t.id, { done: v }) }),
      h('span', { class: 'grow' }, t.titulo),
      t.hora ? h('span', { class: 'time' }, t.hora) : null,
      chip(t.cat),
    ),
  );

  const sheet = h(
    'section',
    { class: 'block' },
    h('div', { class: 'block-head' }, h('h2', {}, 'Hábitos e tarefas'), h('span', { class: 'muted' }, habits.length ? `${doneCount} de ${habits.length}` : '')),
    habits.length ? h('ul', { class: 'rows' }, habitRows) : empty('Nenhum hábito para hoje.', h('a', { class: 'btn', href: '#/habitos' }, 'Criar hábitos')),
    taskRows.length ? [h('h3', {}, 'Tarefas do dia'), h('ul', { class: 'rows' }, taskRows)] : null,
  );

  // ---------- agenda do dia (com navegação) ----------
  const agendaList = h('div', {});
  const dayLabel = h('strong', { class: 'grow' });
  const paintAgenda = () => {
    const isToday = day === today;
    dayLabel.textContent = isToday ? 'Hoje' : fmtLong(parseYmd(day));
    const wd = dow(parseYmd(day));
    const items = [
      ...store.list('bloco').filter((b) => (b.days ?? []).includes(wd)).map((b) => ({ kind: 'bloco', ini: b.inicio, fim: b.fim, nome: b.nome, cat: b.cat })),
      ...store.list('task').filter((t) => t.prazo === day).map((t) => ({ kind: 'task', t, ini: t.hora, fim: t.fim, nome: t.titulo, cat: t.cat })),
      ...store.list('evento').filter((e) => e.data === day).map((e) => ({ kind: 'evento', e, ini: e.hora, fim: '', nome: e.titulo, cat: e.cat })),
    ].sort((a, b) => (toMin(a.ini) ?? 1e4) - (toMin(b.ini) ?? 1e4));
    const rows = items.map((it) =>
      h(
        'li',
        { class: 'row' + (it.t?.done ? ' is-done' : '') },
        it.kind === 'task' ? bubble({ id: it.t.id, checked: !!it.t.done, label: it.nome, cat: it.cat, onToggle: (v) => store.patch(it.t.id, { done: v }) }) : null,
        h('span', { class: 'time' }, it.ini ? (it.fim ? `${it.ini} a ${it.fim}` : it.ini) : 'dia todo'),
        it.kind === 'task'
          ? h('button', { class: 'grow linklike', onclick: () => taskForm(it.t) }, it.nome)
          : it.kind === 'evento'
            ? h('button', { class: 'grow linklike', onclick: () => eventoForm(it.e) }, it.nome)
            : h('span', { class: 'grow' }, it.nome),
        chip(it.cat),
      ),
    );
    agendaList.replaceChildren(
      rows.length ? h('ul', { class: 'rows' }, rows) : empty(isToday ? 'Nada marcado para hoje.' : 'Nada marcado neste dia.', h('a', { class: 'btn', href: '#/semana' }, 'Montar a semana')),
    );
  };
  const go = (n) => {
    const nextDay = n === 0 ? today : ymd(addDays(parseYmd(day), n));
    location.hash = '#/hoje?data=' + nextDay;
  };
  const quick = h('input', { type: 'text', placeholder: 'Ex.: amanhã 14h-15h30 Ler CIC', 'aria-label': 'Adicionar tarefa em uma linha', maxlength: 160 });
  const quickForm = h(
    'form',
    {
      class: 'timer-row',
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
  const agenda = h(
    'section',
    { class: 'block' },
    h('div', { class: 'block-head' }, h('h2', {}, 'Agenda'), h('div', { class: 'head-actions' }, h('button', { class: 'btn small', 'aria-label': 'Dia anterior', onclick: () => go(-1) }, '‹'), dayLabel, h('button', { class: 'btn small', 'aria-label': 'Próximo dia', onclick: () => go(1) }, '›'), h('button', { class: 'btn small', onclick: () => go(0) }, 'Hoje'))),
    quickForm,
    agendaList,
    h('div', { class: 'head-actions' },
      h('button', { class: 'btn small', onclick: () => taskForm(null, { prazo: day }) }, 'Nova tarefa'),
      h('button', { class: 'btn small', onclick: () => eventoForm(null, { data: day }) }, 'Novo compromisso'),
      h('a', { class: 'btn small', href: '#/caderno' }, 'Importar do caderno'),
    ),
  );
  paintAgenda();

  // ---------- sono e tela ----------
  const d = dayRec(day);
  const sleepNote = h('p', { class: 'muted' });
  const showSleep = (rec) => {
    const m = sleepMinutes(rec.bed, rec.wake);
    const parts = [];
    if (m != null) parts.push(m < 420 ? `${fmtH(m)} de sono. Menos de 7h custa foco.` : `${fmtH(m)} de sono.`);
    if (rec.tela != null && rec.tela > S.tela) parts.push(`Tela acima do limite de ${S.tela}h.`);
    sleepNote.textContent = parts.join(' ');
  };
  showSleep(d);
  const saveDay = (name, value) => store.save('day', { ...dayRec(day), [name]: value }, `day:${day}`);
  const sleep = h(
    'section',
    { class: 'block' },
    h('h2', {}, 'Sono e tela'),
    h(
      'div',
      { class: 'inline-fields' },
      h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'Dormi às'), h('input', { type: 'time', value: d.bed ?? '', onchange: (e) => saveDay('bed', e.target.value) })),
      h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'Acordei às'), h('input', { type: 'time', value: d.wake ?? '', onchange: (e) => saveDay('wake', e.target.value) })),
      h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'Tela hoje (h)'), h('input', { type: 'number', min: 0, max: 24, step: 0.5, value: d.tela ?? '', onchange: (e) => saveDay('tela', e.target.value === '' ? null : Number(e.target.value)) })),
    ),
    sleepNote,
  );

  const rules = S.regras?.length
    ? h('details', { class: 'rules' }, h('summary', {}, 'Minhas regras'), h('ol', {}, S.regras.map((r) => h('li', {}, r))))
    : null;

  mount(
    root,
    h('header', { class: 'page-head row-head' },
      h('div', {}, h('h1', {}, 'Folha do dia'), h('p', { class: 'muted' }, fmtLong(parseYmd(day)))),
      h('div', { class: 'head-actions' }, h('a', { class: 'btn small', href: '#/inicio' }, 'Visão geral'), h('a', { class: 'btn small', href: '#/calendario' }, 'Calendário')),
    ),
    hero,
    sessionList ? h('section', { class: 'block' }, h('h2', {}, 'Sessões de estudo'), sessionList) : null,
    h('div', { class: 'cols' }, sheet, h('div', { class: 'stack' }, agenda, sleep)),
    rules,
  );

  return () => clearInterval(tick);
}

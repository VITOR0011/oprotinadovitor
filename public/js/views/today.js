import { h, mount, bubble, chip, empty, toast } from '../ui.js';
import * as store from '../store.js';
import { CATS, catOptions } from '../cats.js';
import { ymd, fmtH, fmtClock, fmtLong, fmtTime, sleepMinutes, dow, toMin, sum } from '../util.js';
import { settings, timer, effectiveMinutes, habitsOn, habitLogId, isDone, dayRec, EFETIVA } from '../stats.js';
import { taskForm } from '../forms.js';

export function render(root) {
  const today = ymd();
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

  const controls = T.running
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
    h('h2', { class: 'hero-title' }, 'Horas efetivas hoje'),
    big,
    h('div', { class: 'ruler-wrap' }, rulerLabels, ruler),
    note,
    controls,
  );

  const paint = () => {
    const now = Date.now();
    const min = effectiveMinutes(today, now);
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
    if (T.running) clock.textContent = fmtClock(now - T.start);
  };
  paint();
  const tick = setInterval(paint, 1000);

  // ---------- sessões de hoje ----------
  const sessions = store.list('session').filter((s) => s.date === today).sort((a, b) => a.start - b.start);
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
  const habits = habitsOn(today).sort((a, b) => Number(!!a.hora) - Number(!!b.hora) || (a.hora && b.hora ? a.hora.localeCompare(b.hora) : catIdx(a.cat) - catIdx(b.cat)) || a.nome.localeCompare(b.nome, 'pt-BR'));
  const doneCount = habits.filter((x) => isDone(x.id, today)).length;
  const tasks = store
    .list('task')
    .filter((t) => !t.done && t.prazo && t.prazo <= today)
    .sort((a, b) => a.prazo.localeCompare(b.prazo));

  const habitRows = habits.map((x) => {
    const done = isDone(x.id, today);
    return h(
      'li',
      { class: 'row' + (done ? ' is-done' : '') },
      bubble({
        id: habitLogId(x.id, today),
        checked: done,
        label: x.nome,
        cat: x.cat,
        onToggle: (v) => store.save('log', { habitId: x.id, date: today, done: v }, habitLogId(x.id, today)),
      }),
      h('span', { class: 'grow' }, x.nome),
      x.hora ? h('span', { class: 'time' }, x.hora) : null,
    );
  });
  const taskRows = tasks.map((t) =>
    h(
      'li',
      { class: 'row' },
      bubble({ id: t.id, checked: false, label: t.titulo, cat: t.cat, onToggle: () => store.patch(t.id, { done: true }) }),
      h('span', { class: 'grow' }, t.titulo),
      t.prazo < today ? h('span', { class: 'late' }, 'atrasada') : null,
      chip(t.cat),
    ),
  );

  const sheet = h(
    'section',
    { class: 'block' },
    h('div', { class: 'block-head' }, h('h2', {}, 'Folha do dia'), h('span', { class: 'muted' }, habits.length ? `${doneCount} de ${habits.length}` : '')),
    habits.length ? h('ul', { class: 'rows' }, habitRows) : empty('Nenhum hábito para hoje.', h('a', { class: 'btn', href: '#/habitos' }, 'Criar hábitos')),
    taskRows.length ? [h('h3', {}, 'Tarefas pendentes'), h('ul', { class: 'rows' }, taskRows)] : null,
    h('button', { class: 'btn small', onclick: () => taskForm(null, { prazo: today }) }, 'Nova tarefa'),
  );

  // ---------- agenda de hoje ----------
  const wd = dow(new Date());
  const blocos = store
    .list('bloco')
    .filter((b) => (b.days ?? []).includes(wd))
    .sort((a, b) => (toMin(a.inicio) ?? 0) - (toMin(b.inicio) ?? 0));
  const agenda = h(
    'section',
    { class: 'block' },
    h('h2', {}, 'Agenda de hoje'),
    blocos.length
      ? h('ul', { class: 'rows' }, blocos.map((b) => h('li', { class: 'row' }, h('span', { class: 'time' }, `${b.inicio} a ${b.fim}`), h('span', { class: 'grow' }, b.nome), chip(b.cat))))
      : empty('Você ainda não montou os horários desta semana.', h('a', { class: 'btn', href: '#/semana' }, 'Montar a semana')),
  );

  // ---------- sono e tela ----------
  const d = dayRec(today);
  const sleepNote = h('p', { class: 'muted' });
  const showSleep = (rec) => {
    const m = sleepMinutes(rec.bed, rec.wake);
    const parts = [];
    if (m != null) parts.push(m < 420 ? `${fmtH(m)} de sono. Menos de 7h custa foco.` : `${fmtH(m)} de sono.`);
    if (rec.tela != null && rec.tela > S.tela) parts.push(`Tela acima do limite de ${S.tela}h.`);
    sleepNote.textContent = parts.join(' ');
  };
  showSleep(d);
  const saveDay = (name, value) => store.save('day', { ...dayRec(today), [name]: value }, `day:${today}`);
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
    h('header', { class: 'page-head' }, h('h1', {}, 'Hoje'), h('p', { class: 'muted' }, fmtLong(new Date()))),
    hero,
    sessionList ? h('section', { class: 'block' }, h('h2', {}, 'Sessões de hoje'), sessionList) : null,
    h('div', { class: 'cols' }, sheet, h('div', { class: 'stack' }, agenda, sleep)),
    rules,
  );

  return () => clearInterval(tick);
}

// Seletores próprios de hora e data (no lugar dos nativos do navegador).
// pickerField() devolve um botão com .value no mesmo formato dos inputs nativos
// ("HH:MM" e "AAAA-MM-DD"), e dispara "input" e "change" ao mudar.
import { h } from './ui.js';
import { ymd, parseYmd, pad, addDays, dow, DIAS } from './util.js';

const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

function sheet(title, body, actions) {
  const dlg = h('dialog', { class: 'sheet picker-dialog' }, h('div', { class: 'picker' }, h('h2', {}, title), body, actions));
  dlg.addEventListener('close', () => dlg.remove());
  dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
  dlg.addEventListener('cancel', (e) => e.stopPropagation());
  (document.querySelector('dialog[open]') || document.body).append(dlg);
  dlg.showModal();
  return dlg;
}

function pickTime(current, onPick, canClear) {
  let [hh, mm] = /^\d{1,2}:\d{2}$/.test(current || '') ? current.split(':').map(Number) : [new Date().getHours(), Math.round(new Date().getMinutes() / 5) * 5 % 60];
  const out = h('output', { class: 'picker-big' });
  const hours = h('div', { class: 'picker-grid hours' });
  const mins = h('div', { class: 'picker-grid mins' });
  const paint = () => {
    out.textContent = `${pad(hh)}:${pad(mm)}`;
    hours.querySelectorAll('button').forEach((b) => b.classList.toggle('on', Number(b.dataset.v) === hh));
    mins.querySelectorAll('button').forEach((b) => b.classList.toggle('on', Number(b.dataset.v) === mm));
  };
  for (let i = 0; i < 24; i++) hours.append(h('button', { type: 'button', 'data-v': i, onclick: () => { hh = i; paint(); } }, pad(i)));
  for (let i = 0; i < 60; i += 5) mins.append(h('button', { type: 'button', 'data-v': i, onclick: () => { mm = i; paint(); } }, pad(i)));
  const step = (d) => { const t = (hh * 60 + mm + d + 1440) % 1440; hh = Math.floor(t / 60); mm = t % 60; paint(); };
  const dlg = sheet('Horário',
    h('div', {},
      h('div', { class: 'picker-time-row' },
        h('button', { type: 'button', class: 'btn', onclick: () => step(-1), 'aria-label': 'Menos 1 minuto' }, '−1 min'),
        out,
        h('button', { type: 'button', class: 'btn', onclick: () => step(1), 'aria-label': 'Mais 1 minuto' }, '+1 min'),
      ),
      h('p', { class: 'picker-sub' }, 'Hora'), hours,
      h('p', { class: 'picker-sub' }, 'Minutos'), mins,
    ),
    h('div', { class: 'actions' },
      canClear ? h('button', { type: 'button', class: 'btn', onclick: () => { onPick(''); dlg.close(); } }, 'Limpar') : null,
      h('span', { class: 'grow' }),
      h('button', { type: 'button', class: 'btn', onclick: () => dlg.close() }, 'Cancelar'),
      h('button', { type: 'button', class: 'btn primary', onclick: () => { onPick(`${pad(hh)}:${pad(mm)}`); dlg.close(); } }, 'OK'),
    ));
  paint();
}

function pickDate(current, onPick, canClear) {
  const today = ymd();
  let sel = /^\d{4}-\d{2}-\d{2}$/.test(current || '') ? current : '';
  let cur = sel ? parseYmd(sel) : new Date();
  cur = new Date(cur.getFullYear(), cur.getMonth(), 1);
  const title = h('strong', { class: 'picker-month' });
  const grid = h('div', { class: 'picker-cal' });
  const paint = () => {
    title.textContent = `${MESES[cur.getMonth()]} de ${cur.getFullYear()}`;
    const start = addDays(cur, -dow(cur));
    grid.replaceChildren(
      ...DIAS.map((d) => h('span', { class: 'picker-dow' }, d[0])),
      ...Array.from({ length: 42 }, (_, i) => {
        const d = addDays(start, i);
        const s = ymd(d);
        return h('button', {
          type: 'button',
          class: (d.getMonth() === cur.getMonth() ? '' : 'dim ') + (s === today ? 'today ' : '') + (s === sel ? 'on' : ''),
          onclick: () => { onPick(s); dlg.close(); },
        }, String(d.getDate()));
      }),
    );
  };
  const move = (n) => { cur = new Date(cur.getFullYear(), cur.getMonth() + n, 1); paint(); };
  const dlg = sheet('Data',
    h('div', {},
      h('div', { class: 'picker-time-row' },
        h('button', { type: 'button', class: 'btn', onclick: () => move(-1), 'aria-label': 'Mês anterior' }, '‹'),
        title,
        h('button', { type: 'button', class: 'btn', onclick: () => move(1), 'aria-label': 'Próximo mês' }, '›'),
      ),
      grid,
    ),
    h('div', { class: 'actions' },
      canClear ? h('button', { type: 'button', class: 'btn', onclick: () => { onPick(''); dlg.close(); } }, 'Limpar') : null,
      h('span', { class: 'grow' }),
      h('button', { type: 'button', class: 'btn', onclick: () => { onPick(today); dlg.close(); } }, 'Hoje'),
      h('button', { type: 'button', class: 'btn', onclick: () => dlg.close() }, 'Cancelar'),
    ));
  paint();
}

const show = (type, v) => {
  if (!v) return type === 'time' ? 'Escolher horário' : 'Escolher data';
  if (type === 'time') return v;
  const d = parseYmd(v);
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
};

export function pickerField(type, { value = '', label = '', required = false, onChange } = {}) {
  let val = value || '';
  const btn = h('button', { type: 'button', class: 'picker-btn' + (val ? '' : ' empty'), 'aria-label': label || undefined });
  const paint = () => { btn.textContent = show(type, val); btn.classList.toggle('empty', !val); };
  Object.defineProperty(btn, 'value', {
    get: () => val,
    set: (v) => { val = v || ''; paint(); },
  });
  Object.defineProperty(btn, 'required', { value: required, writable: true });
  const set = (v) => {
    val = v; paint();
    btn.dispatchEvent(new Event('input', { bubbles: true }));
    btn.dispatchEvent(new Event('change', { bubbles: true }));
    onChange?.(v);
  };
  btn.addEventListener('click', () => (type === 'time' ? pickTime : pickDate)(val, set, !btn.required));
  paint();
  return btn;
}

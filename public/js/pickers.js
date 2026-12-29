// Seletores próprios de hora e data (no lugar dos nativos do navegador).
// pickerField() devolve um botão com .value no mesmo formato dos inputs nativos
// ("HH:MM" e "AAAA-MM-DD"), e dispara "input" e "change" ao mudar.
import { h } from './ui.js';
import { ymd, parseYmd, pad, addDays, dow, DIAS, SEMANA_DIAS } from './util.js';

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
    const start = addDays(cur, -cur.getDay());
    grid.replaceChildren(
      ...SEMANA_DIAS.map((d) => h('span', { class: 'picker-dow' }, d[0])),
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

// ---------- Lembretes de um item (vários, com hora, tipo e cronograma) ----------
const TIPOS = [['off', 'Não ative'], ['notif', 'Notificação'], ['alarme', 'Alarme']];
const MODOS = [['sempre', 'Sempre ativo'], ['dias', 'Alguns dias da semana'], ['antes', 'Dias antes']];

function openReminder(current, onOk) {
  const r = { hora: '', tipo: 'notif', modo: 'sempre', dias: [], antes: 1, ...(current || {}) };
  if (!r.hora) {
    const n = new Date();
    r.hora = `${pad(n.getHours())}:${pad(Math.ceil(n.getMinutes() / 5) * 5 % 60)}`;
  }
  const time = pickerField('time', { value: r.hora, label: 'Hora do lembrete', required: true, onChange: (v) => (r.hora = v) });
  const tipoBox = h('div', { class: 'seg', role: 'group', 'aria-label': 'Tipo de lembrete' });
  const modoBox = h('div', { class: 'rem-modes' });
  const extra = h('div', { class: 'rem-extra' });
  const paint = () => {
    tipoBox.replaceChildren(...TIPOS.map(([v, t]) => h('button', { type: 'button', class: r.tipo === v ? 'on' : '', onclick: () => { r.tipo = v; paint(); } }, t)));
    modoBox.replaceChildren(...MODOS.map(([v, t]) => h('label', { class: 'rem-radio' },
      h('input', { type: 'radio', name: 'rem-modo', checked: r.modo === v, onchange: () => { r.modo = v; paint(); } }), h('span', {}, t))));
    if (r.modo === 'dias') {
      extra.replaceChildren(h('div', { class: 'days' }, [6, 0, 1, 2, 3, 4, 5].map((i) => { const d = DIAS[i]; return h('label', { class: 'day-pick' },
        h('input', { type: 'checkbox', checked: r.dias.includes(i), onchange: (e) => { r.dias = e.target.checked ? [...new Set([...r.dias, i])] : r.dias.filter((x) => x !== i); } }), h('span', {}, d)); })));
    } else if (r.modo === 'antes') {
      extra.replaceChildren(h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'Quantos dias antes'),
        h('input', { type: 'number', min: 1, max: 30, value: r.antes, onchange: (e) => { r.antes = Math.max(1, Math.min(30, Number(e.target.value) || 1)); e.target.value = r.antes; } })));
    } else extra.replaceChildren();
  };
  paint();
  const dlg = sheet('Novo lembrete',
    h('div', { class: 'rem-form' },
      h('div', { class: 'field' }, h('span', { class: 'field-label' }, 'Hora do lembrete'), time),
      h('div', { class: 'field' }, h('span', { class: 'field-label' }, 'Tipo de lembrete'), tipoBox),
      h('div', { class: 'field' }, h('span', { class: 'field-label' }, 'Cronograma'), modoBox, extra),
    ),
    h('div', { class: 'actions' },
      h('span', { class: 'grow' }),
      h('button', { type: 'button', class: 'btn', onclick: () => dlg.close() }, 'Cancelar'),
      h('button', { type: 'button', class: 'btn primary', onclick: () => {
        if (!r.hora) return;
        if (r.modo === 'dias' && !r.dias.length) r.dias = [0, 1, 2, 3, 4, 5, 6];
        onOk({ hora: r.hora, tipo: r.tipo, modo: r.modo, dias: r.dias, antes: r.antes });
        dlg.close();
      } }, 'Confirmar'),
    ));
}

export function remindersField(initial) {
  let list = (Array.isArray(initial) ? initial : []).map((r) => ({ ...r }));
  const box = h('div', { class: 'rem-field' });
  const tipoText = (r) => (r.tipo === 'alarme' ? 'Alarme' : r.tipo === 'off' ? 'Desativado' : 'Notificação');
  const modoText = (r) => (r.modo === 'dias' ? (r.dias || []).map((i) => DIAS[i]).join(', ') : r.modo === 'antes' ? `${r.antes} ${r.antes === 1 ? 'dia' : 'dias'} antes` : 'Sempre ativo');
  const paint = () => {
    list.sort((a, b) => a.hora.localeCompare(b.hora));
    box.replaceChildren(
      ...list.map((r, i) => h('div', { class: 'rem-row' },
        h('button', { type: 'button', class: 'rem-main', onclick: () => openReminder(r, (n) => { list[i] = n; paint(); }) },
          h('strong', {}, r.hora), h('span', {}, `${tipoText(r)} · ${modoText(r)}`)),
        h('button', { type: 'button', class: 'btn', 'aria-label': 'Remover lembrete', onclick: () => { list.splice(i, 1); paint(); } }, '×'))),
      h('button', { type: 'button', class: 'btn', onclick: () => openReminder(null, (n) => { list.push(n); paint(); }) }, '+ Novo lembrete'),
    );
  };
  Object.defineProperty(box, 'value', { get: () => list.map((r) => ({ ...r })) });
  paint();
  return box;
}


// Seletor próprio do Rotinas: o <select> continua no lugar (valor, change, rascunhos),
// mas em vez da lista nativa do navegador abre uma caixa no estilo do site.
export function enhanceSelect(sel) {
  if (sel.dataset.custom) return sel;
  sel.dataset.custom = '1';
  sel.classList.add('select-custom');
  const open = () => {
    if (sel.disabled) return;
    const title = sel.getAttribute('aria-label') || sel.closest('label')?.querySelector('.field-label')?.textContent || 'Escolher';
    const list = h('div', { class: 'select-list', role: 'listbox' });
    const dlg = sheet(title, list, null);
    dlg.classList.add('select-dialog');
    [...sel.options].forEach((opt) => {
      const on = opt.value === sel.value;
      const b = h('button', {
        type: 'button', role: 'option', class: 'select-opt' + (on ? ' on' : ''), 'aria-selected': String(on), disabled: opt.disabled,
        onclick: () => {
          dlg.close();
          if (opt.value !== sel.value) {
            sel.value = opt.value;
            sel.dispatchEvent(new Event('input', { bubbles: true }));
            sel.dispatchEvent(new Event('change', { bubbles: true }));
          }
          sel.focus({ preventScroll: true });
        },
      }, h('span', {}, opt.textContent), on ? h('span', { class: 'select-check', 'aria-hidden': 'true' }, '✓') : null);
      list.append(b);
    });
    list.querySelector('.on')?.scrollIntoView({ block: 'center' });
    (list.querySelector('.on') || list.querySelector('button'))?.focus({ preventScroll: true });
  };
  const block = (e) => { e.preventDefault(); sel.focus({ preventScroll: true }); };
  sel.addEventListener('mousedown', block);
  sel.addEventListener('click', (e) => { e.preventDefault(); open(); });
  sel.addEventListener('keydown', (e) => {
    if (['Enter', ' ', 'ArrowDown', 'ArrowUp'].includes(e.key)) { e.preventDefault(); open(); }
  });
  return sel;
}

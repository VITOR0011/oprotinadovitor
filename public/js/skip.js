// Caixa "Não aplicar este hábito neste dia": motivos prontos + Outro (texto livre).
import { h, toast } from './ui.js';
import { setHabitSkip, clearHabitSkip, habitSkip, habitTime, setHabitTime, clearHabitTime } from './stats.js';
import { fmtDate } from './util.js';

export const SKIP_REASONS = ['Doente ou com dor', 'Viagem ou fora de casa', 'Compromisso no horário', 'Descanso planejado', 'Sem condições hoje', 'Outro'];

export function skipDialog(habit, date, { onEdit } = {}) {
  const current = habitSkip(habit.id, date);
  const dlg = h('dialog', { class: 'sheet skip-dialog' });
  const close = () => dlg.close();
  let chosen = current ? (SKIP_REASONS.slice(0, -1).includes(current.motivo) ? current.motivo : current.motivo ? 'Outro' : '') : '';
  const other = h('input', { type: 'text', maxlength: 200, placeholder: 'Escreva o motivo', value: current && chosen === 'Outro' ? current.motivo : '', 'aria-label': 'Outro motivo' });
  const otherRow = h('div', { class: 'skip-other' }, other);
  const chips = SKIP_REASONS.map((r) => {
    const b = h('button', { type: 'button', class: 'skip-chip' + (r === chosen ? ' on' : ''), 'aria-pressed': String(r === chosen), onclick: () => {
      chosen = r;
      chips.forEach((c) => { const on = c.textContent === r; c.classList.toggle('on', on); c.setAttribute('aria-pressed', String(on)); });
      otherRow.hidden = r !== 'Outro';
      if (r === 'Outro') other.focus();
    } }, r);
    return b;
  });
  otherRow.hidden = chosen !== 'Outro';
  const save = () => {
    if (!chosen) return toast('Escolha um motivo.');
    const motivo = chosen === 'Outro' ? other.value.trim() : chosen;
    if (!motivo) { other.focus(); return toast('Escreva o motivo.'); }
    setHabitSkip(habit.id, date, motivo);
    toast('Hábito não aplicado neste dia.');
    close();
  };
  const tm = habitTime(habit, date);
  const horaIn = h('input', { type: 'time', value: tm.hora || '', 'aria-label': 'Início neste dia' });
  const fimIn = h('input', { type: 'time', value: tm.fim || '', 'aria-label': 'Fim neste dia' });
  const timeBox = h('div', { class: 'habit-time-box' },
    h('strong', {}, 'Mudar o horário só neste dia'),
    h('div', { class: 'row-time' }, h('span', {}, 'Das'), horaIn, h('span', {}, 'às'), fimIn),
    h('div', { class: 'actions' },
      tm.custom ? h('button', { type: 'button', class: 'btn small', onclick: () => { clearHabitTime(habit.id, date); toast('Horário normal restaurado.'); close(); } }, 'Voltar ao horário normal') : null,
      h('span', { class: 'grow' }),
      h('button', { type: 'button', class: 'btn small primary', onclick: () => {
        if (!horaIn.value && !fimIn.value) return toast('Escolha um horário.');
        if (horaIn.value && fimIn.value && fimIn.value <= horaIn.value) return toast('O fim precisa ser depois do início.');
        setHabitTime(habit.id, date, horaIn.value, fimIn.value);
        toast('Horário alterado só em ' + fmtDate(date) + '.');
        close();
      } }, 'Salvar horário')));
  dlg.append(h('form', { onsubmit: (e) => { e.preventDefault(); save(); } },
    h('h2', {}, 'Não aplicar neste dia'),
    h('p', { class: 'muted' }, habit.nome + ' · ' + fmtDate(date) + '. Fica fora da regularidade e dos avisos desse dia.'),
    timeBox,
    h('p', { class: 'muted small-text' }, 'Ou não aplique o hábito neste dia:'),
    h('div', { class: 'skip-chips' }, chips),
    otherRow,
    h('div', { class: 'actions' },
      onEdit ? h('button', { type: 'button', class: 'btn ghost', onclick: () => { close(); onEdit(); } }, 'Editar hábito') : null,
      current ? h('button', { type: 'button', class: 'btn', onclick: () => { clearHabitSkip(habit.id, date); toast('Hábito aplicado de novo.'); close(); } }, 'Voltar a aplicar') : null,
      h('span', { class: 'grow' }),
      h('button', { type: 'button', class: 'btn', onclick: close }, 'Cancelar'),
      h('button', { type: 'submit', class: 'btn primary' }, current ? 'Salvar motivo' : 'Não aplicar')),
  ));
  dlg.addEventListener('close', () => dlg.remove());
  dlg.addEventListener('click', (e) => { if (e.target === dlg) close(); });
  document.body.append(dlg);
  dlg.showModal();
}

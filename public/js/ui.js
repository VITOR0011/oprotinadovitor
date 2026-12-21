// Peças de interface. Tudo é montado com createElement (nunca innerHTML),
// então texto digitado pelo usuário nunca vira código.
import { catById } from './cats.js';
import { DIAS } from './util.js';

export function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  let value;
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'vars') for (const [n, val] of Object.entries(v)) el.style.setProperty(n, val);
    else if (k.startsWith('on')) el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'value') value = v;
    else if (['checked', 'disabled', 'selected', 'required', 'open', 'hidden'].includes(k)) el[k] = true;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat(Infinity)) {
    if (kid == null || kid === false) continue;
    el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  }
  if (value !== undefined) el.value = value;
  return el;
}

export const mount = (parent, ...kids) => parent.replaceChildren(...kids.flat(Infinity).filter(Boolean));

// ---- bolinha de gabarito ----
const fresh = new Set();
export const markFresh = (id) => fresh.add(id);

export function bubble({ id, checked, label, cat, disabled, onToggle }) {
  const b = h(
    'button',
    {
      type: 'button',
      class: 'bubble' + (fresh.delete(id) ? ' fresh' : ''),
      role: 'checkbox',
      'aria-checked': String(!!checked),
      'aria-label': label,
      disabled,
      vars: { '--tint': `var(--c-${catById(cat).id})` },
      onclick: () => {
        markFresh(id);
        onToggle(!checked);
      },
    },
    h('span', { class: 'bubble-fill' }),
  );
  return b;
}

// Reordenação com efeito de elevação e animação FLIP dos itens vizinhos.
export function sortable(container, onChange) {
  if (!container || container.dataset.sortableReady === 'true') return;
  container.dataset.sortableReady = 'true';

  let drag = null;
  const motions = new WeakMap();
  const items = () => [...container.querySelectorAll(':scope > [data-sort-item]')];
  const orderedIds = () => items().map((item) => item.dataset.sortId);

  const animateLayout = (before) => {
    for (const item of items()) {
      const previous = before.get(item);
      if (!previous || item.classList.contains('is-dragging') || typeof item.animate !== 'function') continue;
      const current = item.getBoundingClientRect();
      const deltaY = previous.top - current.top;
      if (Math.abs(deltaY) < 1) continue;

      motions.get(item)?.cancel();
      const animation = item.animate(
        [
          { transform: 'translate3d(0, ' + deltaY + 'px, 0)' },
          { transform: 'translate3d(0, 0, 0)' },
        ],
        {
          duration: 190,
          easing: 'cubic-bezier(.2,.75,.25,1)',
        },
      );
      motions.set(item, animation);
      animation.onfinish = () => {
        if (motions.get(item) === animation) motions.delete(item);
      };
    }
  };

  const finish = (event) => {
    if (!drag || (event?.pointerId != null && event.pointerId !== drag.pointerId)) return;
    const current = drag;
    drag = null;

    current.item.classList.remove('is-dragging');
    current.item.classList.add('is-settling');
    current.handle.removeAttribute('aria-grabbed');

    window.setTimeout(() => current.item.classList.remove('is-settling'), 230);
    if (current.moved) onChange(orderedIds());
  };

  container.addEventListener('pointerdown', (event) => {
    const handle = event.target.closest('[data-drag-handle]');
    if (!handle || !container.contains(handle)) return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;

    const item = handle.closest('[data-sort-item]');
    if (!item || item.parentElement !== container) return;

    event.preventDefault();
    drag = {
      item,
      handle,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      moved: false,
    };
    item.classList.add('is-dragging');
    handle.setAttribute('aria-grabbed', 'true');
    handle.setPointerCapture?.(event.pointerId);
  });

  container.addEventListener('pointermove', (event) => {
    if (!drag || event.pointerId !== drag.pointerId) return;

    if (!drag.moved) {
      const distance = Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY);
      if (distance < 5) return;
      drag.moved = true;
    }

    // A alça tem captura de ponteiro; elementFromPoint encontra o item sob o dedo/mouse.
    const under = document.elementFromPoint(event.clientX, event.clientY);
    const target = under?.closest('[data-sort-item]');
    if (!target || target === drag.item || target.parentElement !== container) return;

    const rect = target.getBoundingClientRect();
    const insertAfter = event.clientY > rect.top + rect.height / 2;
    if (insertAfter && target.nextElementSibling === drag.item) return;
    if (!insertAfter && target.previousElementSibling === drag.item) return;

    const before = new Map(items().map((item) => [item, item.getBoundingClientRect()]));
    container.insertBefore(drag.item, insertAfter ? target.nextSibling : target);
    animateLayout(before);
  });

  container.addEventListener('pointerup', finish);
  container.addEventListener('pointercancel', finish);
  container.addEventListener('lostpointercapture', finish);

  container.addEventListener('keydown', (event) => {
    const handle = event.target.closest('[data-drag-handle]');
    if (!handle) return;
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;

    const item = handle.closest('[data-sort-item]');
    const siblings = items();
    const index = siblings.indexOf(item);
    const target = siblings[index + (event.key === 'ArrowUp' ? -1 : 1)];
    if (!target) return;

    event.preventDefault();
    const before = new Map(siblings.map((node) => [node, node.getBoundingClientRect()]));
    container.insertBefore(item, event.key === 'ArrowUp' ? target : target.nextSibling);
    animateLayout(before);
    item.classList.add('is-settling');
    window.setTimeout(() => item.classList.remove('is-settling'), 230);
    onChange(orderedIds());
    handle.focus();
  });
}

export function dragHandle(label = 'Arrastar para reordenar') {
  return h('button', {
    type: 'button',
    class: 'drag-handle',
    'data-drag-handle': '',
    'aria-label': label,
    title: label,
    tabindex: '0',
  }, '⠿');
}

export const chip = (catId, text) =>
  h('span', { class: 'chip', vars: { '--tint': `var(--c-${catById(catId).id})` } }, text ?? catById(catId).nome);

export function toast(text) {
  const t = h('div', { class: 'toast', role: 'status' }, text);
  document.body.append(t);
  setTimeout(() => t.remove(), 2600);
}

// ---- formulário em janela ----
// fields: { name, label, type, options, hint, required, min, max, step, placeholder }
// types: text, number, date, time, select, textarea, days, check
export function form({ title, fields, values = {}, submit = 'Salvar', onSubmit, onDelete }) {
  const dlg = h('dialog', { class: 'sheet' });
  const inputs = {};
  const rows = fields.map((f) => {
    const v = values[f.name];
    let input;
    if (f.type === 'select') {
      input = h('select', { value: v ?? f.options[0][0] }, f.options.map(([val, text]) => h('option', { value: val }, text)));
      input.value = v ?? f.options[0][0];
    } else if (f.type === 'textarea') {
      input = h('textarea', { rows: f.rows || 3, value: v ?? '', placeholder: f.placeholder });
    } else if (f.type === 'days') {
      const on = new Set(v ?? [0, 1, 2, 3, 4, 5, 6]);
      const boxes = DIAS.map((d, i) => h('label', { class: 'day-pick' }, h('input', { type: 'checkbox', value: i, checked: on.has(i) }), h('span', {}, d)));
      input = h('div', { class: 'days' }, boxes);
    } else if (f.type === 'check') {
      input = h('input', { type: 'checkbox', checked: !!v });
    } else {
      input = h('input', {
        type: f.type || 'text',
        value: v ?? '',
        min: f.min,
        max: f.max,
        step: f.step,
        placeholder: f.placeholder,
        required: f.required,
        autocomplete: 'off',
      });
    }
    inputs[f.name] = input;
    return h(
      'label',
      { class: 'field' + (f.type === 'check' ? ' field-check' : '') },
      h('span', { class: 'field-label' }, f.label),
      input,
      f.hint ? h('span', { class: 'hint' }, f.hint) : null,
    );
  });

  const read = () => {
    const out = {};
    for (const f of fields) {
      const el = inputs[f.name];
      if (f.type === 'days') out[f.name] = [...el.querySelectorAll('input:checked')].map((i) => Number(i.value));
      else if (f.type === 'check') out[f.name] = el.checked;
      else if (f.type === 'number') out[f.name] = el.value === '' ? null : Number(el.value);
      else out[f.name] = el.value.trim();
    }
    return out;
  };

  const f = h(
    'form',
    {
      method: 'dialog',
      onsubmit: (e) => {
        e.preventDefault();
        const result = onSubmit(read());
        if (result === false) return;
        dlg.close();
      },
    },
    h('h2', {}, title),
    rows,
    h(
      'div',
      { class: 'actions' },
      onDelete
        ? h(
            'button',
            {
              type: 'button',
              class: 'btn danger',
              onclick: () => {
                if (confirm('Apagar este item?')) {
                  onDelete();
                  dlg.close();
                }
              },
            },
            'Apagar',
          )
        : null,
      h('span', { class: 'grow' }),
      h('button', { type: 'button', class: 'btn', onclick: () => dlg.close() }, 'Cancelar'),
      h('button', { type: 'submit', class: 'btn primary' }, submit),
    ),
  );
  dlg.append(f);
  dlg.addEventListener('close', () => dlg.remove());
  dlg.addEventListener('click', (e) => {
    if (e.target === dlg) dlg.close();
  });
  document.body.append(dlg);
  dlg.showModal();
  dlg.querySelector('input:not([type=checkbox]), select, textarea')?.focus();
  return dlg;
}

// Barra de progresso simples (a largura anima quando muda)
export function bar(pct, cat, label) {
  const track = h('div', { class: 'bar', role: 'progressbar', 'aria-valuenow': Math.round(pct), 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-label': label || 'Progresso' });
  const fill = h('div', { class: 'bar-fill', vars: { '--tint': cat ? `var(--c-${catById(cat).id})` : 'var(--ink)', '--w': `${Math.max(0, Math.min(100, pct))}%` } });
  track.append(fill);
  return track;
}

export const empty = (text, action) => h('div', { class: 'empty' }, h('p', {}, text), action || null);

// Peças de interface. Tudo é montado com createElement (nunca innerHTML),
// então texto digitado pelo usuário nunca vira código.
import { catById } from './cats.js';
import { pickerField, remindersField } from './pickers.js';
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

// Reordenação por posição: permite atravessar vários itens em um único arraste.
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
      if (!previous || typeof item.animate !== 'function') continue;
      const current = item.getBoundingClientRect();
      const deltaY = previous.top - current.top;
      const deltaX = previous.left - current.left;
      if (Math.abs(deltaY) < 1 && Math.abs(deltaX) < 1) continue;
      motions.get(item)?.cancel();
      const animation = item.animate(
        [
          { transform: 'translate3d(' + deltaX + 'px,' + deltaY + 'px,0)' },
          { transform: 'translate3d(0,0,0)' },
        ],
        { duration: 180, easing: 'cubic-bezier(.2,.75,.25,1)' },
      );
      motions.set(item, animation);
      animation.onfinish = () => {
        if (motions.get(item) === animation) motions.delete(item);
      };
    }
  };

  const movePlaceholder = (clientX, clientY) => {
    if (!drag) return;
    const candidates = items();
    if (!candidates.length) {
      if (container.firstElementChild !== drag.placeholder) container.prepend(drag.placeholder);
      return;
    }

    // Agrupa os cartões por linha. Em listas de uma coluna, a posição horizontal
    // é ignorada; em grades, a coluna só decide depois de identificar a linha.
    const measured = candidates.map((item) => ({ item, rect: item.getBoundingClientRect() }));
    const rows = [];
    for (const entry of measured.sort((a, b) => a.rect.top - b.rect.top || a.rect.left - b.rect.left)) {
      const tolerance = Math.max(8, entry.rect.height * 0.35);
      let row = rows.find((candidate) => Math.abs(candidate.top - entry.rect.top) <= tolerance);
      if (!row) {
        row = { top: entry.rect.top, bottom: entry.rect.bottom, items: [] };
        rows.push(row);
      }
      row.items.push(entry);
      row.top = Math.min(row.top, entry.rect.top);
      row.bottom = Math.max(row.bottom, entry.rect.bottom);
    }
    rows.sort((a, b) => a.top - b.top);

    let anchor = null;
    if (rows.length === 1) {
      const row = rows[0].items.sort((a, b) => a.rect.left - b.rect.left);
      anchor = row.find((entry) => clientX < entry.rect.left + entry.rect.width / 2)?.item || null;
    } else if (clientY <= rows[0].top) {
      anchor = rows[0].items[0].item;
    } else if (clientY >= rows[rows.length - 1].bottom) {
      anchor = null;
    } else {
      const row = rows.reduce((best, candidate) => {
        const distance = clientY < candidate.top
          ? candidate.top - clientY
          : clientY > candidate.bottom ? clientY - candidate.bottom : 0;
        return !best || distance < best.distance
          ? { row: candidate, distance }
          : best;
      }, null).row;
      const ordered = row.items.sort((a, b) => a.rect.left - b.rect.left);
      if (ordered.length === 1) {
        const entry = ordered[0];
        anchor = clientY < entry.rect.top + entry.rect.height / 2
          ? entry.item
          : entry.item.nextElementSibling;
      } else {
        anchor = ordered.find((entry) => clientX < entry.rect.left + entry.rect.width / 2)?.item || ordered[ordered.length - 1].item.nextElementSibling;
      }
    }

    if (anchor === drag.placeholder || (anchor && anchor.previousElementSibling === drag.placeholder)) return;
    if (!anchor && container.lastElementChild === drag.placeholder) return;

    const before = new Map(candidates.map((item) => [item, item.getBoundingClientRect()]));
    container.insertBefore(drag.placeholder, anchor);
    animateLayout(before);
  };

  const clearDragListeners = () => {
    document.removeEventListener('pointermove', onPointerMove);
    document.removeEventListener('pointerup', onPointerUp);
    document.removeEventListener('pointercancel', onPointerCancel);
    container.removeEventListener('lostpointercapture', onLostPointerCapture);
    window.removeEventListener('blur', onWindowBlur);
    document.removeEventListener('visibilitychange', onVisibilityChange);
  };

  const finish = (cancelled = false) => {
    if (!drag) return;
    const current = drag;
    drag = null;
    clearDragListeners();

    // Remove primeiro o cartão flutuante: ele nunca pode sobreviver ao fim do arraste.
    current.ghost.remove();

    if (cancelled) {
      if (current.originalNext?.parentElement === container) {
        container.insertBefore(current.placeholder, current.originalNext);
      } else if (current.originalPrevious?.parentElement === container) {
        container.insertBefore(current.placeholder, current.originalPrevious.nextSibling);
      } else {
        container.prepend(current.placeholder);
      }
    }

    if (current.placeholder.parentElement === container) {
      container.replaceChild(current.item, current.placeholder);
    } else {
      container.append(current.item);
    }
    current.handle.removeAttribute('aria-grabbed');
    try {
      if (container.hasPointerCapture?.(current.pointerId)) container.releasePointerCapture(current.pointerId);
    } catch { /* a captura pode já ter sido liberada pelo navegador */ }
    current.item.classList.remove('is-dragging');
    current.item.classList.add('is-settling');
    window.setTimeout(() => current.item.classList.remove('is-settling'), 230);

    if (current.moved && !cancelled) onChange(orderedIds());
  };

  function onPointerMove(event) {
    if (!drag || event.pointerId !== drag.pointerId) return;
    event.preventDefault();

    const distance = Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY);
    if (!drag.moved && distance < 5) return;
    drag.moved = true;

    const left = event.clientX - drag.offsetX;
    const top = Math.max(4, event.clientY - drag.offsetY - drag.liftY);
    drag.ghost.style.left = left + 'px';
    drag.ghost.style.top = top + 'px';

    movePlaceholder(event.clientX, event.clientY);

    // Rola a página quando o item é levado até as bordas da janela.
    const edge = 64;
    if (event.clientY < edge) window.scrollBy(0, -Math.max(5, (edge - event.clientY) * .16));
    else if (event.clientY > window.innerHeight - edge) {
      window.scrollBy(0, Math.max(5, (event.clientY - (window.innerHeight - edge)) * .16));
    }
  }

  function onPointerUp(event) {
    if (!drag || event.pointerId !== drag.pointerId) return;
    if (drag.moved) movePlaceholder(event.clientX, event.clientY);
    finish(false);
  }

  function onPointerCancel(event) {
    if (!drag || event.pointerId !== drag.pointerId) return;
    finish(true);
  }

  // Se o navegador perder a captura ao sair da área ou trocar de janela,
  // encerra o arraste como cancelado e elimina também o cartão flutuante.
  function onLostPointerCapture(event) {
    if (!drag || event.pointerId !== drag.pointerId) return;
    finish(true);
  }

  function onWindowBlur() {
    if (drag) finish(true);
  }

  function onVisibilityChange() {
    if (document.visibilityState === 'hidden' && drag) finish(true);
  }

  container.addEventListener('pointerdown', (event) => {
    let handle = event.target.closest('[data-drag-handle]');
    let item = handle?.closest('[data-sort-item]') || event.target.closest('[data-sort-item]');
    if (!item || item.parentElement !== container || drag) return;
    if (event.isPrimary === false) return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;

    // O cartão também pode ser arrastado; botões, links e campos continuam clicáveis.
    const interactive = event.target.closest('button:not([data-drag-handle]), a, input, select, textarea, summary, [contenteditable="true"], [data-no-drag]');
    if (!handle && interactive) return;
    if (!handle) handle = item.querySelector('[data-drag-handle]');
    if (!handle) return;
    event.preventDefault();

    const rect = item.getBoundingClientRect();
    const liftY = event.pointerType === 'touch' ? Math.min(54, Math.max(42, rect.height * 0.16)) : 0;
    const computed = getComputedStyle(item);
    try { container.setPointerCapture(event.pointerId); } catch { /* fallback para navegadores sem captura */ }
    const placeholder = item.cloneNode(false);
    placeholder.classList.remove('is-dragging', 'is-settling');
    placeholder.classList.add('sort-placeholder');
    placeholder.removeAttribute('data-sort-item');
    placeholder.removeAttribute('data-sort-id');
    placeholder.setAttribute('aria-hidden', 'true');
    Object.assign(placeholder.style, {
      width: rect.width + 'px',
      height: rect.height + 'px',
      minHeight: rect.height + 'px',
      boxSizing: 'border-box',
      margin: computed.margin,
      gridColumn: computed.gridColumn,
      gridRow: computed.gridRow,
      flex: computed.flex,
    });

    const ghost = item.cloneNode(true);
    ghost.classList.remove('is-dragging', 'is-settling');
    ghost.classList.add('sort-ghost');
    ghost.removeAttribute('data-sort-item');
    ghost.removeAttribute('data-sort-id');
    ghost.setAttribute('aria-hidden', 'true');
    ghost.querySelectorAll('[data-drag-handle]').forEach((node) => node.removeAttribute('data-drag-handle'));
    Object.assign(ghost.style, {
      position: 'fixed',
      left: rect.left + 'px',
      top: Math.max(8, rect.top - liftY) + 'px',
      width: rect.width + 'px',
      height: rect.height + 'px',
      margin: '0',
      zIndex: '9999',
      pointerEvents: 'none',
      boxSizing: 'border-box',
    });

    const originalPrevious = item.previousElementSibling;
    const originalNext = item.nextElementSibling;
    item.classList.add('is-dragging');
    item.replaceWith(placeholder);
    item.remove();
    document.body.append(ghost);

    drag = {
      item, handle, ghost, placeholder, originalPrevious, originalNext,
      pointerId: event.pointerId,
      liftY,
      startX: event.clientX,
      startY: event.clientY,
      offsetX: event.clientX - rect.left,
      offsetY: event.clientY - rect.top,
      moved: false,
    };
    handle.setAttribute('aria-grabbed', 'true');
    document.addEventListener('pointermove', onPointerMove, { passive: false });
    document.addEventListener('pointerup', onPointerUp);
    document.addEventListener('pointercancel', onPointerCancel);
    container.addEventListener('lostpointercapture', onLostPointerCapture);
    window.addEventListener('blur', onWindowBlur);
    document.addEventListener('visibilitychange', onVisibilityChange);
  });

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
    } else if (f.type === 'lembretes') {
      input = remindersField(v);
    } else if (f.type === 'date' || f.type === 'time') {
      input = pickerField(f.type, { value: v ?? '', label: f.label, required: !!f.required });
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
      f.type === 'lembretes' ? 'div' : 'label',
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
      else if (f.type === 'lembretes') out[f.name] = el.value;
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
        const miss = fields.find((x) => x.required && (x.type === 'date' || x.type === 'time') && !inputs[x.name].value);
        if (miss) { inputs[miss.name].focus(); return toast('Preencha: ' + miss.label.toLowerCase() + '.'); }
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

// Botão pequeno "i" que abre uma nota curta. Substitui textos explicativos soltos na tela.
export function info(text) {
  const note = h('span', { class: 'info-note', role: 'note', hidden: true }, text);
  const btn = h('button', { type: 'button', class: 'info-btn', 'aria-label': 'Mais informações', 'aria-expanded': 'false' }, 'i');
  const box = h('span', { class: 'info' }, btn, note);
  // A nota é fixa na tela e fica sempre dentro dela, perto do botão.
  const place = () => {
    const r = btn.getBoundingClientRect();
    const width = Math.min(320, window.innerWidth - 24);
    note.style.width = width + 'px';
    note.style.left = Math.max(12, Math.min(r.left, window.innerWidth - width - 12)) + 'px';
    const below = r.bottom + 8;
    note.style.top = (below + 120 > window.innerHeight && r.top > 140 ? Math.max(12, r.top - 8 - note.offsetHeight) : below) + 'px';
  };
  box.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') { note.hidden = false; place(); note.hidden = true; } });
  const close = (e) => {
    if (e && box.contains(e.target)) return;
    note.hidden = true;
    btn.setAttribute('aria-expanded', 'false');
    document.removeEventListener('click', close, true);
    window.removeEventListener('scroll', close, true);
  };
  btn.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (!note.hidden) return close();
    note.hidden = false;
    place();
    btn.setAttribute('aria-expanded', 'true');
    document.addEventListener('click', close, true);
    window.addEventListener('scroll', close, true);
  });
  return box;
}

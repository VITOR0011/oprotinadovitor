import { h, mount, toast, empty } from '../ui.js';
import * as store from '../store.js';
import { catOptions } from '../cats.js';
import { ymd } from '../util.js';
import { parseNotebook, diaNome } from '../parse.js';

let state = { items: [], ref: ymd(), file: null, rot: 0, status: '' };

function loadImage(file, rot) {
  return new Promise((ok, fail) => {
    const img = new Image();
    img.onload = () => {
      const max = 1400;
      const k = Math.min(1, max / Math.max(img.width, img.height));
      const w = Math.round(img.width * k);
      const hh = Math.round(img.height * k);
      const c = document.createElement('canvas');
      const swap = rot % 180 !== 0;
      c.width = swap ? hh : w;
      c.height = swap ? w : hh;
      const x = c.getContext('2d');
      x.translate(c.width / 2, c.height / 2);
      x.rotate((rot * Math.PI) / 180);
      x.drawImage(img, -w / 2, -hh / 2, w, hh);
      ok(c.toDataURL('image/jpeg', 0.82));
    };
    img.onerror = () => fail(new Error('Não consegui abrir a foto.'));
    const fr = new FileReader();
    fr.onload = () => (img.src = fr.result);
    fr.onerror = () => fail(new Error('Não consegui abrir a foto.'));
    fr.readAsDataURL(file);
  });
}

export function render(root) {
  const preview = h('img', { class: 'photo-preview', alt: 'Foto do caderno', hidden: true });
  const status = h('p', { class: 'muted' }, state.status);
  const reviewBox = h('div', {});
  const refIn = h('input', { type: 'date', value: state.ref, onchange: (e) => (state.ref = e.target.value || ymd()) });

  const showPreview = async () => {
    if (!state.file) return;
    try {
      preview.src = await loadImage(state.file, state.rot);
      preview.hidden = false;
    } catch (e) {
      status.textContent = e.message;
    }
  };

  const paintReview = () => {
    const items = state.items;
    if (!items.length) return reviewBox.replaceChildren();
    const rows = items.map((it) =>
      h(
        'li',
        { class: 'review-row' },
        h('input', { type: 'checkbox', checked: it.on, 'aria-label': 'Incluir', onchange: (e) => (it.on = e.target.checked) }),
        h(
          'div',
          { class: 'fields' },
          h('input', { type: 'date', value: it.prazo, 'aria-label': 'Dia', onchange: (e) => (it.prazo = e.target.value) }),
          h('input', { type: 'time', value: it.hora, 'aria-label': 'Começa', onchange: (e) => (it.hora = e.target.value) }),
          h('input', { type: 'time', value: it.fim, 'aria-label': 'Termina', onchange: (e) => (it.fim = e.target.value) }),
          h('input', { type: 'text', value: it.titulo, 'aria-label': 'Tarefa', onchange: (e) => (it.titulo = e.target.value) }),
          h('select', { 'aria-label': 'Categoria', onchange: (e) => (it.cat = e.target.value) }, catOptions.map(([v, n]) => h('option', { value: v, selected: v === it.cat }, n))),
        ),
      ),
    );
    reviewBox.replaceChildren(
      h('h2', {}, 'Confira antes de salvar'),
      h('p', { class: 'muted' }, 'A leitura de letra à mão erra. Corrija horários e nomes, desmarque o que não serve.'),
      h('ul', { class: 'rows' }, rows),
      h(
        'button',
        {
          class: 'btn primary big',
          onclick: () => {
            const ok = items.filter((i) => i.on && i.titulo.trim() && i.prazo);
            ok.forEach((i) => store.save('task', { titulo: i.titulo.trim(), cat: i.cat, prazo: i.prazo, hora: i.hora || '', fim: i.fim || '', done: false, goalId: '' }));
            state.items = [];
            toast(`${ok.length} itens salvos na agenda.`);
            location.hash = '#/hoje';
          },
        },
        'Salvar na agenda',
      ),
    );
  };

  const setItems = (list) => {
    state.items = list
      .filter((i) => i && i.nome !== '' )
      .map((i) => ({ on: true, titulo: String(i.titulo ?? i.nome ?? '').slice(0, 120), cat: i.cat || 'pessoal', prazo: i.prazo ?? i.data ?? state.ref, hora: i.hora ?? i.inicio ?? '', fim: i.fim ?? '' }))
      .filter((i) => i.titulo);
    status.textContent = state.status = state.items.length ? `${state.items.length} itens encontrados.` : 'Nada reconhecido.';
    paintReview();
  };

  const readPhoto = async (btn) => {
    if (!state.file) return toast('Escolha uma foto primeiro.');
    btn.disabled = true;
    status.textContent = 'Lendo o caderno. Pode levar até 30 segundos.';
    try {
      const image = await loadImage(state.file, state.rot);
      const res = await fetch('/api/ocr', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json', 'x-requested-with': 'painel' }, body: JSON.stringify({ image, hoje: state.ref }) });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || 'Falha ao ler a foto.');
      setItems(j.items || []);
    } catch (e) {
      status.textContent = navigator.onLine ? e.message : 'Sem internet. Cole o texto abaixo.';
    }
    btn.disabled = false;
  };

  const readBtn = h('button', { class: 'btn primary', onclick: () => readPhoto(readBtn) }, 'Ler a foto');
  const pick = h('input', {
    type: 'file',
    accept: 'image/*',
    hidden: true,
    onchange: async (e) => {
      state.file = e.target.files[0] || null;
      state.rot = 0;
      status.textContent = state.file ? `Foto escolhida (${Math.round(state.file.size / 1024)} KB).` : '';
      await showPreview();
    },
  });
  const rotate = (d) => async () => {
    state.rot = (state.rot + d + 360) % 360;
    await showPreview();
  };

  const area = h('textarea', { rows: 8, placeholder: 'Sábado - 12/12/2026\n8h-8h30: Questões OBMEP\n9h-10h: algoritmos' });

  mount(
    root,
    h('header', { class: 'page-head' }, h('h1', {}, 'Caderno'), h('p', { class: 'muted' }, 'Tire foto da página do dia ou do planejamento de domingo. O painel lê horários e tarefas, inclusive de outros dias.')),
    h(
      'section',
      { class: 'block' },
      h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'Dia de referência (hoje, se a página não tiver data)'), refIn),
      h('div', { class: 'head-actions' }, h('label', { class: 'btn' }, 'Tirar ou escolher foto', pick), h('button', { class: 'btn', onclick: rotate(-90) }, 'Girar ↺'), h('button', { class: 'btn', onclick: rotate(90) }, 'Girar ↻'), readBtn),
      preview,
      status,
    ),
    h(
      'section',
      { class: 'block' },
      h('h2', {}, 'Ou cole o texto'),
      h('p', { class: 'muted' }, 'Funciona sem internet. Linhas com data (12/12/2026 ou "Domingo") mudam o dia; linhas com horário viram itens.'),
      area,
      h('button', { class: 'btn', onclick: () => setItems(parseNotebook(area.value, new Date(state.ref + 'T12:00:00'))) }, 'Ler texto'),
    ),
    h('section', { class: 'block' }, reviewBox),
  );
  paintReview();
  showPreview();
}

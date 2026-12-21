import { h, mount, toast, empty } from '../ui.js';
import * as store from '../store.js';
import { catOptions } from '../cats.js';
import { ymd } from '../util.js';
import { parseNotebook } from '../parse.js';

let state = { items: [], ref: ymd(), file: null, rot: 0, status: '', pageType: 'dia' };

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

function horaLabel(item) {
  if (item.hora && item.fim) return item.hora + '–' + item.fim;
  if (item.hora) return 'A partir de ' + item.hora;
  return 'Sem horário definido';
}

export function render(root) {
  const preview = h('img', { class: 'photo-preview', alt: 'Foto do caderno', hidden: true });
  const status = h('p', { class: 'muted', role: 'status' }, state.status);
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
    const habits = state.items.filter((it) => it.tipo === 'habito');
    const tasks = state.items.filter((it) => it.tipo !== 'habito');
    if (!state.items.length) return reviewBox.replaceChildren();

    const habitSection = habits.length
      ? h('section', { class: 'notebook-recognized' },
          h('h3', {}, 'Hábitos já cadastrados (' + habits.length + ')'),
          h('p', { class: 'muted' }, 'Reconheci estes itens como parte da sua rotina. Eles não serão adicionados novamente.'),
          h('ul', { class: 'rows tight' }, habits.map((it) =>
            h('li', { class: 'row' },
              h('span', { class: 'chip', vars: { '--tint': 'var(--c-corpo)' } }, 'Hábito'),
              h('strong', { class: 'grow' }, it.titulo),
              h('span', { class: 'time' }, horaLabel(it)),
            ),
          )),
        )
      : null;

    const taskRows = tasks.map((it) =>
      h(
        'li',
        { class: 'review-row' },
        h('input', { type: 'checkbox', checked: it.on, 'aria-label': 'Incluir atividade', onchange: (e) => (it.on = e.target.checked) }),
        h(
          'div',
          { class: 'fields' },
          h('input', { type: 'date', value: it.prazo, 'aria-label': 'Dia', onchange: (e) => (it.prazo = e.target.value) }),
          h('input', { type: 'time', value: it.hora, 'aria-label': 'Começa', onchange: (e) => (it.hora = e.target.value) }),
          h('input', { type: 'time', value: it.fim, 'aria-label': 'Termina', onchange: (e) => (it.fim = e.target.value) }),
          h('input', { type: 'text', value: it.titulo, 'aria-label': 'Atividade', onchange: (e) => (it.titulo = e.target.value) }),
          h('select', { 'aria-label': 'Categoria', onchange: (e) => (it.cat = e.target.value) }, catOptions.map(([v, n]) => h('option', { value: v, selected: v === it.cat }, n))),
        ),
      ),
    );

    const taskSection = tasks.length
      ? h('section', {},
          h('h3', {}, state.pageType === 'semana' ? 'Atividades planejadas para a semana (' + tasks.length + ')' : 'Atividades extras do dia (' + tasks.length + ')'),
          h('p', { class: 'muted' }, state.pageType === 'semana'
            ? 'Cada atividade está associada ao dia indicado no planejamento. Horários não escritos foram deixados em branco.'
            : 'Somente estas atividades serão adicionadas à agenda. Os hábitos reconhecidos ficam separados.'),
          h('ul', { class: 'rows' }, taskRows),
        )
      : h('p', { class: 'muted' }, 'Nenhuma atividade extra para adicionar. Os hábitos reconhecidos já estão cadastrados.');

    const saveButton = tasks.length
      ? h(
          'button',
          {
            class: 'btn primary big',
            onclick: () => {
              const ok = tasks.filter((i) => i.on && i.titulo.trim() && i.prazo);
              ok.forEach((i) => store.save('task', { titulo: i.titulo.trim(), cat: i.cat, prazo: i.prazo, hora: i.hora || '', fim: i.fim || '', done: false, goalId: '' }));
              state.items = [];
              toast(ok.length + (ok.length === 1 ? ' atividade salva na agenda.' : ' atividades salvas na agenda.'));
              location.hash = '#/hoje';
            },
          },
          'Salvar atividades extras',
        )
      : null;

    reviewBox.replaceChildren(
      h('h2', {}, 'Confira antes de salvar'),
      h('p', { class: 'muted' }, state.pageType === 'semana'
        ? 'Identifiquei uma preparação semanal. Confira se cada atividade ficou no dia correto.'
        : 'Identifiquei uma página de rotina diária. Confira os itens antes de adicioná-los.'),
      habitSection,
      taskSection,
      saveButton,
    );
  };

  const setItems = (list, pageType = 'dia') => {
    const knownHabits = new Map(store.list('habit').map((habit) => [habit.id, habit]));
    state.pageType = pageType === 'semana' ? 'semana' : 'dia';
    state.items = list
      .filter((i) => i && String(i.titulo ?? i.nome ?? '').trim())
      .map((i) => {
        const match = i.tipo === 'habito' && knownHabits.has(i.habitId) ? knownHabits.get(i.habitId) : null;
        return {
          on: !match,
          tipo: match ? 'habito' : 'tarefa',
          habitId: match?.id || '',
          titulo: String(i.titulo ?? i.nome ?? '').slice(0, 120).trim(),
          cat: i.cat || match?.cat || 'pessoal',
          prazo: i.prazo ?? i.data ?? state.ref,
          hora: i.hora ?? i.inicio ?? (match?.hora || ''),
          fim: i.fim ?? '',
        };
      })
      .filter((i) => i.titulo);
    const habitCount = state.items.filter((i) => i.tipo === 'habito').length;
    const taskCount = state.items.length - habitCount;
    status.textContent = state.status = state.items.length
      ? (habitCount ? habitCount + (habitCount === 1 ? ' hábito reconhecido' : ' hábitos reconhecidos') : 'Nenhum hábito identificado')
        + ' · ' + taskCount + (taskCount === 1 ? ' atividade extra encontrada.' : ' atividades extras encontradas.')
      : 'Nada reconhecido.';
    paintReview();
  };

  const readPhoto = async (btn) => {
    if (!state.file) return toast('Escolha uma foto primeiro.');
    btn.disabled = true;
    status.textContent = 'Lendo o caderno e comparando com seus hábitos cadastrados. Pode levar até 30 segundos.';
    try {
      const image = await loadImage(state.file, state.rot);
      const habits = store.list('habit').map((item) => ({
        id: item.id,
        nome: item.nome,
        hora: item.hora || '',
        days: Array.isArray(item.days) ? item.days : [0, 1, 2, 3, 4, 5, 6],
        cat: item.cat || 'pessoal',
      }));
      const res = await fetch('/api/ocr', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json', 'x-requested-with': 'painel' },
        body: JSON.stringify({ image, hoje: state.ref, habits }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || 'Falha ao ler a foto.');
      setItems(j.items || [], j.pageType || 'dia');
    } catch (e) {
      status.textContent = navigator.onLine ? e.message : 'Sem internet. Cole o texto abaixo.';
    } finally {
      btn.disabled = false;
    }
  };

  const readBtn = h('button', { class: 'btn primary', onclick: () => readPhoto(readBtn) }, 'Ler a foto');
  const pick = h('input', {
    type: 'file',
    accept: 'image/*',
    hidden: true,
    onchange: async (e) => {
      state.file = e.target.files[0] || null;
      state.rot = 0;
      state.items = [];
      reviewBox.replaceChildren();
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
    h('header', { class: 'page-head' },
      h('h1', {}, 'Caderno'),
      h('p', { class: 'muted' }, 'Fotografe a rotina de um dia ou a preparação da semana. Os hábitos que já estão cadastrados serão separados das atividades extras para evitar duplicatas.'),
    ),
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
      h('p', { class: 'muted' }, 'Funciona sem internet. Linhas com data (12/12/2026 ou “Domingo”) mudam o dia; linhas com horário viram atividades. A separação automática de hábitos é feita na leitura da foto.'),
      area,
      h('button', { class: 'btn', onclick: () => setItems(parseNotebook(area.value, new Date(state.ref + 'T12:00:00'))) }, 'Ler texto'),
    ),
    h('section', { class: 'block' }, reviewBox),
  );
  paintReview();
  showPreview();
}

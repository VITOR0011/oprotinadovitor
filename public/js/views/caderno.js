import { h, mount, toast, empty, info } from '../ui.js';
import { pickerField } from '../pickers.js';
import * as store from '../store.js';
import { catOptions } from '../cats.js';
import { ymd } from '../util.js';
import { parseNotebook } from '../parse.js';

let state = { items: [], ref: ymd(), photos: [], status: '', pageType: 'dia' };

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
  const preview = h('div', { class: 'notebook-photo-grid' });
  const status = h('p', { class: 'muted', role: 'status', 'aria-live': 'polite' }, state.status);
  const reviewBox = h('div', {});
  let readBtn = null;

  const updateReadButton = () => {
    if (!readBtn) return;
    readBtn.disabled = state.photos.length === 0;
    readBtn.textContent = state.photos.length > 1 ? 'Analisar ' + state.photos.length + ' fotos' : 'Analisar foto';
  };
  const refIn = pickerField('date', { value: state.ref, label: 'Dia de referência', required: true, onChange: (v) => (state.ref = v || ymd()) });

  const paintPhotos = () => {
    const cards = state.photos.map((photo, index) => {
      const image = h('img', { class: 'photo-preview', alt: 'Foto ' + (index + 1) + ' do caderno' });
      loadImage(photo.file, photo.rot).then((src) => {
        if (image.isConnected) image.src = src;
      }).catch((error) => {
        if (image.isConnected) image.alt = error.message;
      });
      const moveControls = h('div', {
        class: 'notebook-photo-control-group',
        role: 'group',
        'aria-label': 'Ordenar foto ' + (index + 1),
      },
        h('button', {
          class: 'btn small',
          disabled: index === 0,
          title: 'Mover para cima',
          'aria-label': 'Mover foto para cima',
          onclick: () => movePhoto(index, -1),
        }, '↑'),
        h('button', {
          class: 'btn small',
          disabled: index === state.photos.length - 1,
          title: 'Mover para baixo',
          'aria-label': 'Mover foto para baixo',
          onclick: () => movePhoto(index, 1),
        }, '↓'),
      );
      const rotateControls = h('div', {
        class: 'notebook-photo-control-group',
        role: 'group',
        'aria-label': 'Girar foto ' + (index + 1),
      },
        h('button', {
          class: 'btn small',
          title: 'Girar para a esquerda',
          'aria-label': 'Girar foto para a esquerda',
          onclick: () => rotatePhoto(index, -90),
        }, '↶'),
        h('button', {
          class: 'btn small',
          title: 'Girar para a direita',
          'aria-label': 'Girar foto para a direita',
          onclick: () => rotatePhoto(index, 90),
        }, '↷'),
      );
      const actions = h('div', { class: 'notebook-photo-actions' },
        h('span', { class: 'muted small-text' }, 'Foto ' + (index + 1) + ' de ' + state.photos.length),
        moveControls,
        rotateControls,
        h('button', {
          class: 'btn small danger-text remove-photo',
          title: 'Remover foto',
          'aria-label': 'Remover foto ' + (index + 1),
          onclick: () => removePhoto(index),
        }, 'Remover foto'),
      );
      return h('article', { class: 'notebook-photo-card' }, image, actions);
    });
    preview.replaceChildren(...cards);
  };

  const movePhoto = (index, direction) => {
    const target = index + direction;
    if (target < 0 || target >= state.photos.length) return;
    [state.photos[index], state.photos[target]] = [state.photos[target], state.photos[index]];
    paintPhotos();
  };

  const rotatePhoto = (index, degrees) => {
    const photo = state.photos[index];
    if (!photo) return;
    photo.rot = (photo.rot + degrees + 360) % 360;
    paintPhotos();
  };

  const removePhoto = (index) => {
    state.photos.splice(index, 1);
    paintPhotos();
    updateReadButton();
    status.textContent = state.photos.length
      ? state.photos.length + (state.photos.length === 1 ? ' foto selecionada.' : ' fotos selecionadas.')
      : 'Nenhuma foto selecionada.';
  };

  const addPhotos = (files) => {
    const selected = Array.from(files || []).filter((file) => file && file.type.startsWith('image/'));
    const remaining = Math.max(0, 4 - state.photos.length);
    const accepted = selected.slice(0, remaining);
    state.photos.push(...accepted.map((file) => ({ file, rot: 0 })));
    state.items = [];
    reviewBox.replaceChildren();
    paintPhotos();
    updateReadButton();
    if (selected.length > remaining) {
      toast('O limite é de 4 fotos por leitura. As primeiras 4 foram mantidas.');
    }
    status.textContent = state.photos.length
      ? state.photos.length + (state.photos.length === 1 ? ' foto selecionada. Você pode adicionar mais.' : ' fotos selecionadas. Você pode adicionar mais.')
      : 'Escolha pelo menos uma foto.';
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
          pickerField('date', { value: it.prazo, label: 'Dia', onChange: (v) => (it.prazo = v) }),
          pickerField('time', { value: it.hora, label: 'Começa', onChange: (v) => (it.hora = v) }),
          pickerField('time', { value: it.fim, label: 'Termina', onChange: (v) => (it.fim = v) }),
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
    if (!state.photos.length) return toast('Escolha pelo menos uma foto.');
    btn.disabled = true;
    btn.textContent = 'Preparando fotos…';
    status.textContent = 'Preparando ' + state.photos.length + (state.photos.length === 1 ? ' foto' : ' fotos') + ' e comparando com seus hábitos cadastrados…';
    try {
      const images = await Promise.all(state.photos.map((photo) => loadImage(photo.file, photo.rot)));
      const totalSize = images.reduce((sum, image) => sum + image.length, 0);
      if (totalSize > 10000000) throw new Error('As fotos ficaram grandes demais. Remova uma ou reduza a quantidade de imagens.');
      const habits = store.list('habit').map((item) => ({
        id: item.id,
        nome: item.nome,
        hora: item.hora || '',
        days: Array.isArray(item.days) ? item.days : [0, 1, 2, 3, 4, 5, 6],
        cat: item.cat || 'pessoal',
      }));
      status.textContent = 'Analisando ' + images.length + (images.length === 1 ? ' foto' : ' fotos') + ' em conjunto. Cada imagem será lida e os resultados serão reunidos; isso pode levar um pouco mais.';
      const res = await fetch('/api/ocr', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json', 'x-requested-with': 'painel' },
        body: JSON.stringify({ images, hoje: state.ref, habits }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || 'Falha ao ler as fotos.');
      setItems(j.items || [], j.pageType || 'dia');
      if (!j.items?.length) status.textContent = 'A leitura terminou, mas não reconheci atividades. Tente fotos mais nítidas, com boa iluminação e sem cortar os títulos dos dias.';
    } catch (e) {
      status.textContent = navigator.onLine ? 'Não consegui processar as fotos: ' + (e.message || 'erro desconhecido') : 'Sem internet. Cole o texto abaixo.';
      toast('Falha na leitura do caderno. Veja o aviso abaixo das fotos.');
    } finally {
      updateReadButton();
    }
  };

  readBtn = h('button', { class: 'btn primary', disabled: true, onclick: () => readPhoto(readBtn) }, 'Analisar foto');
  const pick = h('input', {
    type: 'file',
    accept: 'image/*',
    multiple: true,
    hidden: true,
    onchange: (e) => {
      addPhotos(e.target.files);
      e.target.value = '';
    },
  });

  const area = h('textarea', { rows: 8, placeholder: 'Sábado - 12/12/2026\n8h-8h30: Questões OBMEP\n9h-10h: algoritmos' });

  mount(
    root,
    h('header', { class: 'page-head' },
      h('h1', {}, 'Caderno', info('Selecione até 4 fotos da mesma página ou rotina. Você pode adicionar fotos em etapas, reordená-las e girá-las antes da leitura. Os hábitos cadastrados serão separados das atividades extras.')),
    ),
    h(
      'section',
      { class: 'block' },
      h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'Dia de referência (hoje, se a página não tiver data)'), refIn),
      h('div', { class: 'head-actions' }, h('label', { class: 'btn' }, 'Adicionar fotos (até 4)', pick), readBtn),
      preview,
      status,
    ),
    h(
      'section',
      { class: 'block' },
      h('h2', {}, 'Ou cole o texto', info('Funciona sem internet. Linhas com data (12/12/2026 ou “Domingo”) mudam o dia; linhas com horário viram atividades. A separação automática de hábitos é feita na leitura da foto.')),
      area,
      h('button', { class: 'btn', onclick: () => setItems(parseNotebook(area.value, new Date(state.ref + 'T12:00:00'))) }, 'Ler texto'),
    ),
    h('section', { class: 'block' }, reviewBox),
  );
  paintReview();
  paintPhotos();
  updateReadButton();
}

import { h, mount, toast, info, sortable, dragHandle } from '../ui.js';
import { pickerField } from '../pickers.js';
import * as store from '../store.js';
import { catOptions } from '../cats.js';
import { ymd } from '../util.js';
import { parseNotebook } from '../parse.js';

const MAX_PHOTOS = 4;
let state = { items: [], ref: ymd(), photos: [], status: '', pageType: 'dia', text: '' };
let job = null; // leitura em andamento: continua mesmo se você trocar de tela
let repaint = () => {};
let loaded = false;
let loading = null;

// ---------- guardado no aparelho (IndexedDB): fotos e resultado sobrevivem a sair do app ----------
const openDb = () => new Promise((ok, fail) => {
  const r = indexedDB.open('rotinas-caderno', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('kv');
  r.onsuccess = () => ok(r.result);
  r.onerror = () => fail(r.error);
});
const kvGet = async (key) => {
  try {
    const db = await openDb();
    return await new Promise((ok) => {
      const q = db.transaction('kv').objectStore('kv').get(key);
      q.onsuccess = () => ok(q.result);
      q.onerror = () => ok(undefined);
    });
  } catch { return undefined; }
};
const kvSet = async (key, value) => {
  try {
    const db = await openDb();
    await new Promise((ok) => {
      const tx = db.transaction('kv', 'readwrite');
      tx.objectStore('kv').put(value, key);
      tx.oncomplete = () => ok();
      tx.onerror = () => ok();
    });
  } catch { /* sem espaço: segue sem guardar */ }
};
let saveTimer = 0;
const persist = () => {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    kvSet('state', {
      pageType: state.pageType, status: state.status, text: state.text,
      items: state.items, photos: state.photos.map((p) => ({ id: p.id, src: p.src, name: p.name })),
    });
  }, 300);
};
const ensureLoaded = () => {
  if (loaded) return Promise.resolve();
  loading ||= kvGet('state').then((saved) => {
    if (saved && typeof saved === 'object') {
      state = {
        ...state, ...saved,
        ref: state.ref, photos: Array.isArray(saved.photos) ? saved.photos : [], items: Array.isArray(saved.items) ? saved.items : [],
      };
    }
    loaded = true;
  });
  return loading;
};

// Resposta já lida para as mesmas fotos + hábitos + dia: não precisa analisar de novo.
const hashOf = (parts) => {
  let a = 2166136261;
  for (const text of parts) {
    const s = String(text);
    const step = Math.max(1, Math.floor(s.length / 4000));
    for (let i = 0; i < s.length; i += step) { a ^= s.charCodeAt(i); a = Math.imul(a, 16777619); }
    a ^= s.length; a = Math.imul(a, 16777619);
  }
  return (a >>> 0).toString(36);
};

// ---------- imagens ----------
function drawImage(url, rot = 0, max = 1280, quality = 0.72) {
  return new Promise((ok, fail) => {
    const img = new Image();
    img.onload = () => {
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
      ok(c.toDataURL('image/jpeg', quality));
    };
    img.onerror = () => fail(new Error('Não consegui abrir a foto.'));
    img.src = url;
  });
}
const readFile = (file) => new Promise((ok, fail) => {
  const fr = new FileReader();
  fr.onload = () => ok(fr.result);
  fr.onerror = () => fail(new Error('Não consegui abrir a foto.'));
  fr.readAsDataURL(file);
});
// (blob: é bloqueado pela política de segurança do site; por isso lê como data URL)
const fromFile = async (file) => drawImage(await readFile(file));
const put = (el, ...kids) => el.replaceChildren(...kids.flat().filter(Boolean));
const uid = () => Math.random().toString(36).slice(2, 10);
const kb = (s) => Math.round(s.length * 0.75 / 1024) + ' KB';

function horaLabel(item) {
  if (item.hora && item.fim) return item.hora + '–' + item.fim;
  if (item.hora) return 'a partir de ' + item.hora;
  return 'sem horário';
}

export function render(root) {
  const drop = h('div', { class: 'cd-drop', tabindex: '0', role: 'button', 'aria-label': 'Adicionar fotos do caderno' });
  const photoList = h('ul', { class: 'cd-photos' });
  const action = h('div', { class: 'cd-action' });
  const reviewBox = h('div', { class: 'cd-review' });
  const refIn = pickerField('date', { value: state.ref, label: 'Dia de referência', required: true, onChange: (v) => { state.ref = v || ymd(); persist(); } });
  const area = h('textarea', { rows: 8, placeholder: 'Sábado - 12/12/2026\n8h-8h30: Questões OBMEP\n9h-10h: algoritmos', value: state.text || '' });
  area.addEventListener('input', () => { state.text = area.value; persist(); });

  const pick = h('input', { type: 'file', accept: 'image/*', multiple: true, hidden: true, onchange: (e) => { addFiles(e.target.files); e.target.value = ''; } });
  const camera = h('input', { type: 'file', accept: 'image/*', capture: 'environment', hidden: true, onchange: (e) => { addFiles(e.target.files); e.target.value = ''; } });

  // ----- fotos -----
  const paintDrop = () => {
    const full = state.photos.length >= MAX_PHOTOS;
    drop.classList.toggle('full', full);
    put(drop, 
      h('span', { class: 'cd-drop-ico', 'aria-hidden': 'true' }, '▣'),
      h('strong', {}, full ? 'Limite de ' + MAX_PHOTOS + ' fotos' : 'Arraste as fotos aqui'),
      h('span', { class: 'muted small-text' }, full ? 'Remova uma para trocar.' : 'ou cole (Ctrl+V), ou escolha abaixo. Até ' + MAX_PHOTOS + ' fotos da mesma página.'),
      full ? null : h('div', { class: 'cd-drop-btns' },
        h('button', { type: 'button', class: 'btn', onclick: (e) => { e.stopPropagation(); pick.click(); } }, 'Escolher fotos'),
        h('button', { type: 'button', class: 'btn ghost cd-camera', onclick: (e) => { e.stopPropagation(); camera.click(); } }, 'Tirar foto')),
    );
  };

  const paintPhotos = () => {
    photoList.replaceChildren(...state.photos.map((photo, index) => h('li', { class: 'cd-photo', 'data-sort-item': '', 'data-sort-id': photo.id },
      dragHandle('Arrastar para reordenar a foto ' + (index + 1)),
      h('img', { src: photo.src, alt: 'Foto ' + (index + 1) + ' do caderno', loading: 'lazy' }),
      h('div', { class: 'cd-photo-info' },
        h('strong', {}, 'Foto ' + (index + 1))),
      h('div', { class: 'notebook-photo-actions' },
        h('span', { class: 'muted' }, kb(photo.src)),
        h('div', { class: 'notebook-photo-control-group' },
          h('button', { type: 'button', class: 'btn small', title: 'Girar para a esquerda', 'aria-label': 'Girar foto ' + (index + 1) + ' para a esquerda', onclick: () => rotate(photo.id, -90) }, '↶'),
          h('button', { type: 'button', class: 'btn small', title: 'Girar para a direita', 'aria-label': 'Girar foto ' + (index + 1) + ' para a direita', onclick: () => rotate(photo.id, 90) }, '↷')),
        h('button', { type: 'button', class: 'btn small danger-text remove-photo', title: 'Remover', 'aria-label': 'Remover foto ' + (index + 1), onclick: () => removePhoto(photo.id) }, '✕')))));
    photoList.hidden = !state.photos.length;
  };
  sortable(photoList, (ids) => {
    const byId = new Map(state.photos.map((p) => [p.id, p]));
    state.photos = ids.map((id) => byId.get(id)).filter(Boolean);
    persist(); paintAll();
  });

  const rotate = async (id, deg) => {
    const photo = state.photos.find((p) => p.id === id);
    if (!photo) return;
    try { photo.src = await drawImage(photo.src, (deg + 360) % 360, 1280, 0.72); } catch { return toast('Não consegui girar a foto.'); }
    state.items = []; persist(); paintAll();
  };
  const removePhoto = (id) => {
    state.photos = state.photos.filter((p) => p.id !== id);
    state.items = []; state.status = '';
    persist(); paintAll();
  };
  async function addFiles(files) {
    const selected = Array.from(files || []).filter((f) => f && f.type.startsWith('image/'));
    if (!selected.length) return;
    const room = Math.max(0, MAX_PHOTOS - state.photos.length);
    if (selected.length > room) toast('O limite é de ' + MAX_PHOTOS + ' fotos por leitura.');
    const accepted = selected.slice(0, room);
    state.status = 'Preparando as fotos…'; paintAction();
    for (const file of accepted) {
      try { state.photos.push({ id: uid(), src: await fromFile(file), name: file.name || '' }); }
      catch (e) { toast(e.message || 'Não consegui abrir a foto.'); }
    }
    state.items = []; state.status = '';
    persist(); paintAll();
  }
  const onPaste = (e) => {
    if (!root.isConnected) return document.removeEventListener('paste', onPaste);
    const files = [...(e.clipboardData?.files || [])].filter((f) => f.type.startsWith('image/'));
    if (files.length && !/^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName || '')) { e.preventDefault(); addFiles(files); }
  };
  document.addEventListener('paste', onPaste);
  ['dragenter', 'dragover'].forEach((t) => drop.addEventListener(t, (e) => { if ([...(e.dataTransfer?.types || [])].includes('Files')) { e.preventDefault(); drop.classList.add('over'); } }));
  ['dragleave', 'drop'].forEach((t) => drop.addEventListener(t, () => drop.classList.remove('over')));
  drop.addEventListener('drop', (e) => { e.preventDefault(); addFiles(e.dataTransfer?.files); });
  drop.addEventListener('click', () => { if (state.photos.length < MAX_PHOTOS) pick.click(); });
  drop.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && state.photos.length < MAX_PHOTOS) { e.preventDefault(); pick.click(); } });

  // ----- análise -----
  let ticker = 0;
  const paintAction = () => {
    const n = state.photos.length;
    clearInterval(ticker);
    const analyze = h('button', { type: 'button', class: 'btn primary big', disabled: !n || !!job, onclick: readPhotos },
      job ? 'Analisando…' : n > 1 ? 'Analisar ' + n + ' fotos' : 'Analisar foto');
    const clear = n || state.items.length ? h('button', { type: 'button', class: 'btn ghost', disabled: !!job, onclick: () => { state = { ...state, photos: [], items: [], status: '' }; persist(); paintAll(); } }, 'Limpar') : null;
    let bar = null;
    const say = h('p', { class: 'cd-status muted', role: 'status', 'aria-live': 'polite' }, job ? job.text : state.status);
    if (job) {
      bar = h('div', { class: 'cd-progress', role: 'progressbar', 'aria-label': 'Analisando as fotos' }, h('i', {}));
      const t0 = job.startedAt;
      ticker = setInterval(() => {
        if (!root.isConnected || !job) return clearInterval(ticker);
        say.textContent = job.text + ' ' + Math.round((Date.now() - t0) / 1000) + ' s';
      }, 1000);
    }
    put(action, h('div', { class: 'cd-action-row' }, analyze, clear, h('label', { class: 'cd-ref' }, h('span', { class: 'small-text muted' }, 'Dia de referência'), refIn)), bar, say);
  };

  async function readPhotos() {
    if (!state.photos.length || job) return;
    const habits = store.list('habit').map((item) => ({
      id: item.id, nome: item.nome, hora: item.hora || '',
      days: Array.isArray(item.days) ? item.days : [0, 1, 2, 3, 4, 5, 6], cat: item.cat || 'pessoal',
    }));
    const images = state.photos.map((p) => p.src);
    const key = 'cache:' + hashOf([...images, state.ref, JSON.stringify(habits)]);
    const cached = await kvGet(key);
    if (cached?.items) {
      setItems(cached.items, cached.pageType);
      state.status += ' (resultado guardado, sem nova análise)';
      persist(); paintAll();
      return;
    }
    job = { startedAt: Date.now(), text: 'Lendo ' + images.length + (images.length === 1 ? ' foto' : ' fotos') + ' em paralelo. Pode sair desta tela: a leitura continua.' };
    paintAll();
    try {
      const res = await fetch('/api/ocr', {
        method: 'POST', credentials: 'same-origin',
        headers: { 'content-type': 'application/json', 'x-requested-with': 'painel' },
        body: JSON.stringify({ images, hoje: state.ref, habits }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || 'Falha ao ler as fotos.');
      job = null;
      setItems(j.items || [], j.pageType || 'dia');
      if (!j.items?.length) state.status = 'A leitura terminou, mas não reconheci atividades. Tente fotos mais nítidas, com boa luz e sem cortar os títulos dos dias.';
      else await kvSet(key, { items: j.items, pageType: j.pageType || 'dia' });
      toast(j.items?.length ? 'Leitura do caderno concluída.' : 'Não reconheci atividades nas fotos.');
    } catch (e) {
      job = null;
      state.status = navigator.onLine ? 'Não consegui processar as fotos: ' + (e.message || 'erro desconhecido') : 'Sem internet. Cole o texto abaixo.';
      toast('Falha na leitura do caderno.');
    }
    persist(); paintAll();
  }

  // ----- resultado -----
  function setItems(list, pageType = 'dia') {
    const knownHabits = new Map(store.list('habit').map((habit) => [habit.id, habit]));
    state.pageType = pageType === 'semana' ? 'semana' : 'dia';
    state.items = list
      .filter((i) => i && String(i.titulo ?? i.nome ?? '').trim())
      .map((i) => {
        const match = i.tipo === 'habito' && knownHabits.has(i.habitId) ? knownHabits.get(i.habitId) : null;
        return {
          on: !match, tipo: match ? 'habito' : 'tarefa', habitId: match?.id || '',
          titulo: String(i.titulo ?? i.nome ?? '').slice(0, 120).trim(), cat: i.cat || match?.cat || 'pessoal',
          prazo: i.prazo ?? i.data ?? state.ref, hora: i.hora ?? i.inicio ?? (match?.hora || ''), fim: i.fim ?? '',
        };
      })
      .filter((i) => i.titulo);
    const habitCount = state.items.filter((i) => i.tipo === 'habito').length;
    const taskCount = state.items.length - habitCount;
    state.status = state.items.length
      ? (habitCount ? habitCount + (habitCount === 1 ? ' hábito reconhecido' : ' hábitos reconhecidos') : 'Nenhum hábito identificado')
        + ' · ' + taskCount + (taskCount === 1 ? ' atividade extra.' : ' atividades extras.')
      : 'Nada reconhecido.';
  }

  const paintReview = () => {
    if (!state.items.length) return put(reviewBox);
    const habits = state.items.filter((it) => it.tipo === 'habito');
    const tasks = state.items.filter((it) => it.tipo !== 'habito');
    const week = state.pageType === 'semana';
    const habitSection = habits.length
      ? h('section', { class: 'cd-card cd-habits' },
          h('h3', {}, 'Já fazem parte da sua rotina', h('span', { class: 'cd-count' }, String(habits.length))),
          h('p', { class: 'muted small-text' }, 'Reconhecidos como hábitos cadastrados. Não serão adicionados de novo.'),
          h('ul', { class: 'cd-chips' }, habits.map((it) => h('li', {}, h('strong', {}, it.titulo), h('small', { class: 'muted' }, horaLabel(it))))))
      : null;
    const rows = tasks.map((it) => h('li', { class: 'cd-task' + (it.on ? '' : ' off') },
      h('label', { class: 'cd-task-on' },
        h('input', { type: 'checkbox', checked: it.on, 'aria-label': 'Incluir ' + it.titulo, onchange: (e) => { it.on = e.target.checked; persist(); paintReview(); } })),
      h('div', { class: 'cd-task-fields' },
        h('input', { type: 'text', class: 'cd-task-title', value: it.titulo, 'aria-label': 'Atividade', onchange: (e) => { it.titulo = e.target.value; persist(); } }),
        h('div', { class: 'cd-task-row' },
          pickerField('date', { value: it.prazo, label: 'Dia', onChange: (v) => { it.prazo = v; persist(); } }),
          pickerField('time', { value: it.hora, label: 'Começa', onChange: (v) => { it.hora = v; persist(); } }),
          pickerField('time', { value: it.fim, label: 'Termina', onChange: (v) => { it.fim = v; persist(); } }),
          h('select', { 'aria-label': 'Categoria', onchange: (e) => { it.cat = e.target.value; persist(); } }, catOptions.map(([v, n]) => h('option', { value: v, selected: v === it.cat }, n)))))));
    const taskSection = tasks.length
      ? h('section', { class: 'cd-card' },
          h('h3', {}, week ? 'Planejado para a semana' : 'Atividades extras do dia', h('span', { class: 'cd-count' }, String(tasks.length))),
          h('p', { class: 'muted small-text' }, week ? 'Cada atividade está no dia indicado na página. Horários não escritos ficam em branco.' : 'Só estas entram na agenda. Desmarque o que não quiser.'),
          h('ul', { class: 'cd-tasks' }, rows))
      : h('p', { class: 'muted' }, 'Nenhuma atividade extra para adicionar.');
    const save = tasks.length ? h('button', {
      type: 'button', class: 'btn primary big',
      onclick: () => {
        const ok = tasks.filter((i) => i.on && i.titulo.trim() && i.prazo);
        ok.forEach((i) => store.save('task', { titulo: i.titulo.trim(), cat: i.cat, prazo: i.prazo, hora: i.hora || '', fim: i.fim || '', done: false, goalId: '' }));
        state = { ...state, items: [], photos: [], status: '' };
        persist();
        toast(ok.length + (ok.length === 1 ? ' atividade salva na agenda.' : ' atividades salvas na agenda.'));
        location.hash = '#/hoje';
      },
    }, 'Salvar ' + tasks.filter((i) => i.on).length + ' na agenda') : null;
    put(reviewBox, h('h2', { class: 'cd-step' }, h('span', {}, '3'), 'Confira antes de salvar'), habitSection, taskSection, save);
  };

  function paintAll() {
    if (!root.isConnected) return;
    paintDrop(); paintPhotos(); paintAction(); paintReview();
  }
  repaint = paintAll;

  mount(root,
    h('header', { class: 'page-head' },
      h('h1', {}, 'Caderno', info('Fotografe a página do caderno (até 4 fotos). Eu leio os horários e atividades, separo o que já é hábito e você confere antes de salvar. As fotos e o resultado ficam guardados neste aparelho.'))),
    h('section', { class: 'cd-block' },
      h('h2', { class: 'cd-step' }, h('span', {}, '1'), 'Fotos da página'),
      drop, photoList, pick, camera),
    h('section', { class: 'cd-block' },
      h('h2', { class: 'cd-step' }, h('span', {}, '2'), 'Leitura'),
      action),
    reviewBox,
    h('details', { class: 'cd-block cd-text' },
      h('summary', {}, 'Prefere colar o texto?', info('Funciona sem internet. Linhas com data (12/12/2026 ou “Domingo”) mudam o dia; linhas com horário viram atividades.')),
      area,
      h('button', { type: 'button', class: 'btn', onclick: () => { setItems(parseNotebook(area.value, new Date(state.ref + 'T12:00:00'))); persist(); paintAll(); } }, 'Ler texto')),
  );
  paintAll();
  // carrega fotos e resultado guardados (a tela já aparece enquanto isso)
  ensureLoaded().then(() => {
    if (!root.isConnected) return;
    if (area.value !== state.text) area.value = state.text || '';
    paintAll();
  });
}

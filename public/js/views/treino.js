import { h, mount, empty, toast, info, sortable, dragHandle } from '../ui.js';
import * as store from '../store.js';
import { chime } from '../notifications.js';
import { ymd, dow, DIAS } from '../util.js';

const GRUPOS = ['Peito', 'Costas', 'Ombros', 'Bíceps', 'Tríceps', 'Pernas', 'Glúteos', 'Abdômen', 'Cardio', 'Corpo todo', 'Outro'];
const byName = (a, b) => (a.nome || '').localeCompare(b.nome || '', 'pt-BR');
const exercises = () => store.list('exercicio').sort(byName);
const workouts = () => store.list('treino').sort(byName);
const safeUrl = (v) => { try { const u = new URL(String(v || '').trim()); return ['http:', 'https:'].includes(u.protocol) ? u.href : ''; } catch { return ''; } };
const mmss = (s) => `${Math.floor(Math.max(0, s) / 60)}:${String(Math.max(0, Math.round(s)) % 60).padStart(2, '0')}`;
const btn = (label, onclick, cls = 'btn') => h('button', { type: 'button', class: cls, onclick }, label);

function modal(cls, ...kids) {
  const dlg = h('dialog', { class: 'sheet ' + cls }, ...kids);
  dlg.addEventListener('close', () => dlg.remove());
  dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
  (document.querySelector('dialog[open]') || document.body).append(dlg);
  dlg.showModal();
  return dlg;
}

const MAX_EXERCISE_IMAGES = 12;
const activeImageRotators = new Set();
let imageRotationTimer = null;

function externalImageUrl(value) {
  const url = safeUrl(value);
  return url && url.startsWith('https://') ? url : '';
}
// Foto enviada do aparelho (data URL reduzida), guardada em `foto`.
const localPhoto = (v) => (/^data:image\/(jpeg|png|webp);base64,/.test(String(v || '')) ? v : '');
function youtubeId(url) {
  try {
    const u = new URL(url);
    let id = '';
    if (u.hostname.includes('youtu.be')) id = u.pathname.slice(1);
    else if (u.hostname.includes('youtube.com')) id = u.searchParams.get('v') || u.pathname.split('/').pop();
    return /^[\w-]{6,32}$/.test(id) ? id : '';
  } catch { return ''; }
}
// Reduz a foto antes de guardar (cabe no registro e sincroniza como o resto).
function shrink(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      for (const [max, q] of [[640, 0.72], [560, 0.66], [480, 0.6], [400, 0.55], [320, 0.5]]) {
        const k = Math.min(1, max / Math.max(img.width, img.height));
        const c = document.createElement('canvas');
        c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        const out = c.toDataURL('image/jpeg', q);
        if (out.length <= 95000) return resolve(out);
      }
      reject(new Error('grande'));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('imagem')); };
    img.src = url;
  });
}
function externalImageUrls(ex) {
  const list = [localPhoto(ex?.foto) || externalImageUrl(ex?.foto), ...(Array.isArray(ex?.fotos) ? ex.fotos.map(externalImageUrl) : [])].filter(Boolean);
  const yt = !list.length && youtubeId(ex?.video || '');
  if (yt) list.push('/api/ytimg?id=' + yt + '&q=hqdefault');
  return [...new Set(list)].slice(0, MAX_EXERCISE_IMAGES);
}
function imagePlaceholder(cls) {
  return h('div', { class: cls + ' tr-img-empty', 'aria-hidden': 'true' }, '◉');
}
function failRotatorImage(state, index, layer) {
  state.broken.add(index);
  layer.removeAttribute('src');
  if (state.broken.size >= state.urls.length && state.root.isConnected) {
    activeImageRotators.delete(state);
    state.root.replaceWith(imagePlaceholder(state.cls));
  }
}
function nextImageIndex(state) {
  for (let step = 1; step <= state.urls.length; step++) {
    const index = (state.index + step) % state.urls.length;
    if (index !== state.index && !state.broken.has(index)) return index;
  }
  return -1;
}
function showNextImage(state) {
  if (!state.root.isConnected || state.loading) return;
  const nextIndex = nextImageIndex(state);
  if (nextIndex < 0) return;
  const incomingIndex = 1 - state.active;
  const incoming = state.layers[incomingIndex];
  state.loading = true;
  incoming.onload = () => {
    state.loading = false;
    if (!state.root.isConnected) return;
    state.layers[state.active].classList.remove('is-active');
    incoming.classList.add('is-active');
    state.active = incomingIndex;
    state.index = nextIndex;
  };
  incoming.onerror = () => {
    state.loading = false;
    failRotatorImage(state, nextIndex, incoming);
  };
  incoming.src = state.urls[nextIndex];
}
function registerImageRotator(state) {
  activeImageRotators.add(state);
  if (imageRotationTimer) return;
  imageRotationTimer = setInterval(() => {
    for (const rotator of [...activeImageRotators]) {
      if (!rotator.root.isConnected) activeImageRotators.delete(rotator);
      else showNextImage(rotator);
    }
    if (!activeImageRotators.size) {
      clearInterval(imageRotationTimer);
      imageRotationTimer = null;
    }
  }, 5000);
}
export function exerciseImage(ex, cls = 'tr-img') {
  const urls = externalImageUrls(ex);
  if (!urls.length) return imagePlaceholder(cls);
  const alt = ex?.nome ? 'Imagem de ' + ex.nome : 'Imagem do exercício';
  const makeLayer = (url, active) => {
    const attrs = {
      class: cls + ' tr-image-layer' + (active ? ' is-active' : ''),
      alt,
      decoding: 'async',
      referrerpolicy: 'no-referrer',
    };
    if (url) attrs.src = url;
    return h('img', attrs);
  };
  if (urls.length === 1) {
    const img = makeLayer(urls[0], true);
    img.addEventListener('error', () => img.replaceWith(imagePlaceholder(cls)), { once: true });
    return img;
  }

  const variant = cls === 'tr-thumb' ? 'tr-thumb-rotator'
    : cls === 'tp-img' ? 'tr-player-rotator' : 'tr-card-rotator';
  const root = h('div', {
    class: 'tr-image-rotator ' + variant,
    'aria-label': 'Imagens alternadas do exercício',
  });
  const first = makeLayer(urls[0], true);
  const second = makeLayer('', false);
  root.append(first, second);
  const state = { root, cls, urls, layers: [first, second], active: 0, index: 0, broken: new Set(), loading: false };
  first.addEventListener('error', () => failRotatorImage(state, 0, first), { once: true });
  registerImageRotator(state);
  return root;
}

// ---------- exercício ----------
function exerciseForm(item, after) {
  const nome = h('input', { type: 'text', value: item?.nome || '', maxlength: 80, placeholder: 'Ex.: Agachamento livre' });
  const grupo = h('select', { value: item?.grupo || 'Outro', 'aria-label': 'Grupo muscular' }, GRUPOS.map((g) => h('option', { value: g }, g)));
  const obs = h('textarea', { rows: 3, maxlength: 600, placeholder: 'Dicas de execução (opcional)' }, item?.obs || '');
  let fotos = Array.isArray(item?.fotos)
    ? item.fotos.map(externalImageUrl).filter(Boolean).slice(0, MAX_EXERCISE_IMAGES)
    : [externalImageUrl(item?.foto)].filter(Boolean);
  if (!externalImageUrl(item?.foto) && !localPhoto(item?.foto)) foto = '';
  let foto = localPhoto(item?.foto);
  const video = h('input', { type: 'url', value: item?.video || '', placeholder: 'Link do vídeo (YouTube ou outro)', inputmode: 'url' });
  let imageSequence = 0;
  let photoItems = fotos.map((url) => ({ id: 'photo-' + imageSequence++, url }));
  const urlInputs = [];
  const photoFields = h('div', { class: 'tr-photo-url-list' });
  const prev = h('div', { class: 'tr-photo-prev' });
  const field = (l, c) => h('label', { class: 'field' }, h('span', { class: 'field-label' }, l), c);

  const paintPreview = () => {
    const urls = externalImageUrls({ foto, fotos, video: video.value });
    prev.replaceChildren(urls.length
      ? exerciseImage({ nome: nome.value, foto, fotos, video: video.value }, 'tr-img')
      : h('p', { class: 'muted small-text' }, 'Sem imagem.'));
  };
  const paintPhotoFields = () => {
    urlInputs.length = 0;
    photoFields.replaceChildren(...photoItems.map((entry, index) => {
      const input = h('input', {
        type: 'url',
        value: entry.url,
        placeholder: 'https://exemplo.com/imagem.jpg',
        inputmode: 'url',
        'aria-label': 'Link da imagem ' + (index + 1),
      });
      urlInputs.push(input);
      input.addEventListener('input', () => {
        entry.url = input.value;
        fotos[index] = input.value;
      });
      input.addEventListener('change', paintPreview);
      input.addEventListener('blur', paintPreview);
      return h('div', {
        class: 'tr-photo-url-row',
        'data-sort-item': '',
        'data-sort-id': entry.id,
      },
        dragHandle('Arrastar para reordenar imagem ' + (index + 1)),
        input,
        btn('Remover', () => {
          photoItems.splice(index, 1);
          fotos.splice(index, 1);
          paintPhotoFields();
          paintPreview();
        }, 'btn small ghost danger-text'),
      );
    }));
    addPhotoButton.disabled = photoItems.length >= MAX_EXERCISE_IMAGES;
    addPhotoButton.textContent = photoItems.length >= MAX_EXERCISE_IMAGES ? 'Limite de 12 links' : '＋ Adicionar link';
  };
  sortable(photoFields, (ids) => {
    photoItems = ids.map((id) => photoItems.find((entry) => entry.id === id)).filter(Boolean);
    fotos = photoItems.map((entry) => entry.url);
    paintPhotoFields();
    paintPreview();
  });
  const addPhotoButton = btn('＋ Adicionar link', () => {
    if (fotos.length >= MAX_EXERCISE_IMAGES) return;
    const entry = { id: 'photo-' + imageSequence++, url: '' };
    photoItems.push(entry);
    fotos.push('');
    paintPhotoFields();
    urlInputs[urlInputs.length - 1]?.focus();
  }, 'btn small');
  paintPhotoFields();
  paintPreview();

  const file = h('input', { type: 'file', accept: 'image/*', class: 'visually-hidden', onchange: async () => {
    const f = file.files?.[0];
    if (!f) return;
    try { foto = await shrink(f); paintPreview(); removeFoto.hidden = false; } catch { toast('Não consegui ler essa imagem.'); }
  } });
  const removeFoto = btn('Remover foto', () => { foto = ''; removeFoto.hidden = true; paintPreview(); }, 'btn small ghost');
  removeFoto.hidden = !foto;
  video.addEventListener('change', paintPreview);
  const dlg = modal('treino-dialog',
    h('form', { onsubmit: (e) => {
      e.preventDefault();
      if (!nome.value.trim()) { nome.focus(); toast('Dê um nome ao exercício.'); return; }
      const v = video.value.trim();
      if (v && !safeUrl(v)) { video.focus(); toast('O link do vídeo precisa começar com http:// ou https://.'); return; }
      const invalidIndex = fotos.findIndex((url) => String(url || '').trim() && !externalImageUrl(url));
      if (invalidIndex >= 0) {
        urlInputs[invalidIndex]?.focus();
        toast('Confira os links: use links completos de imagens começando com https://.');
        return;
      }
      fotos = photoItems.map((entry) => entry.url);
      const cleanFotos = [...new Set(fotos.map(externalImageUrl).filter(Boolean))];
      const id = store.save('exercicio', {
        nome: nome.value.trim(),
        grupo: grupo.value,
        fotos: cleanFotos,
        foto,
        video: v ? safeUrl(v) : '',
        obs: obs.value.trim(),
      }, item?.id);
      dlg.close();
      toast(item ? 'Exercício atualizado.' : 'Exercício criado.');
      after?.(typeof id === 'string' ? id : item?.id);
    } },
      h('h2', {}, item ? 'Editar exercício' : 'Novo exercício'),
      field('Nome', nome),
      field('Grupo muscular', grupo),
      field('Vídeo', video),
      h('div', { class: 'field' },
        h('span', { class: 'field-label' }, 'Imagens'),
        h('p', { class: 'muted small-text' }, 'Cole um link direto para cada imagem. São aceitos formatos como GIF, PNG, JPEG e WebP.'),
        photoFields,
        h('div', { class: 'actions' }, addPhotoButton, btn('Foto do aparelho', () => file.click(), 'btn small'), removeFoto, file),
        prev,
        h('small', { class: 'muted' }, 'Quando houver mais de uma imagem, elas alternam automaticamente a cada 5 segundos com transição suave.'),
      ),
      field('Observações', obs),
      h('div', { class: 'actions' },
        item ? btn('Apagar', () => {
          const used = store.list('treino').filter((t) => (t.itens || []).some((i) => i.ex === item.id)).length;
          if (confirm(used ? 'Este exercício está em ' + used + ' treino(s). Apagar mesmo assim?' : 'Apagar este exercício?')) {
            store.remove(item.id);
            dlg.close();
          }
        }, 'btn danger') : null,
        h('span', { class: 'grow' }),
        btn('Cancelar', () => dlg.close()),
        h('button', { type: 'submit', class: 'btn primary' }, 'Salvar'),
      ),
    ),
  );
  nome.focus();
}

// ---------- treino ----------
function workoutForm(item) {
  const nome = h('input', { type: 'text', value: item?.nome || '', maxlength: 60, placeholder: 'Ex.: Treino A — Peito e tríceps' });
  let dias = new Set(item?.dias || []);
  let itens = (item?.itens || []).map((i) => ({ ...i }));
  const daysRow = h('div', { class: 'tr-days' }, DIAS.map((d, n) => {
    const b = h('button', { type: 'button', class: 'tr-day' + (dias.has(n) ? ' on' : ''), 'aria-pressed': String(dias.has(n)), onclick: () => {
      dias.has(n) ? dias.delete(n) : dias.add(n); b.classList.toggle('on', dias.has(n)); b.setAttribute('aria-pressed', String(dias.has(n)));
    } }, d);
    return b;
  }));
  const list = h('div', { class: 'tr-items' });
  const num = (v, min, max, def) => { const n = parseInt(v, 10); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def; };
  let seq = 0;
  itens.forEach((i) => { i._k = 'k' + (seq++); });
  const blank = () => ({ _k: 'k' + (seq++), ex: '', series: 3, reps: '10', carga: '', descanso: 60, ss: false });
  const labeled = (label, input, hint) => h('label', { class: 'tr-f' }, h('span', {}, label), input, hint ? h('small', { class: 'muted' }, hint) : null);
  const paint = () => {
    const lib = exercises();
    const rows = itens.map((it, idx) => {
      const opts = lib.length
        ? [h('option', { value: '' }, 'Escolher exercício…'), ...lib.map((e) => h('option', { value: e.id }, e.nome))]
        : [h('option', { value: '', disabled: true }, 'Sem exercícios adicionados')];
      const sel = h('select', { value: it.ex || '', 'aria-label': 'Exercício' }, opts);
      sel.addEventListener('change', () => { it.ex = sel.value; });
      const field = (label, key, type, hint, extra = {}) => {
        const i = h('input', { type, value: it[key] ?? '', 'aria-label': label, inputmode: type === 'number' ? 'numeric' : undefined, ...extra });
        i.addEventListener('input', () => { it[key] = i.value; });
        return labeled(label, i, hint);
      };
      const joined = idx > 0 && it.ss;
      return h('div', { class: 'tr-item' + (joined ? ' is-super' : ''), 'data-sort-item': '', 'data-sort-id': it._k },
        joined ? h('p', { class: 'tr-ss-tag' }, 'Superset: faz logo depois do exercício acima, sem descanso entre os dois') : null,
        h('div', { class: 'tr-item-top' }, dragHandle('Arrastar para reordenar'), sel, btn('✕', () => { itens = itens.filter((x) => x !== it); if (itens[0]) itens[0].ss = false; paint(); }, 'btn small ghost danger-text')),
        h('div', { class: 'tr-item-fields' },
          field('Séries', 'series', 'number', 'quantas vezes', { min: 1, max: 20 }),
          field('Repetições', 'reps', 'text', 'por série'),
          field('Carga', 'carga', 'text', 'peso (opcional)'),
          field('Descanso (s)', 'descanso', 'number', 'após a série', { min: 0, max: 900 })),
        idx > 0 ? h('label', { class: 'check tr-ss' },
          h('input', { type: 'checkbox', checked: !!it.ss, onchange: (e) => { it.ss = e.target.checked; paint(); } }),
          h('span', {}, 'Fazer em superset com o exercício acima ', info('Os dois são feitos um logo após o outro e o descanso vem só depois do par. Vale o maior descanso dos dois.'))) : null);
    });
    list.replaceChildren(...rows);
    emptyMsg.hidden = itens.length > 0;
  };
  const emptyMsg = h('p', { class: 'muted small-text' }, 'Sem exercícios adicionados.');
  sortable(list, (ids) => {
    itens = ids.map((k) => itens.find((x) => x._k === k)).filter(Boolean);
    if (itens[0]) itens[0].ss = false;
    paint();
  });
  paint();
  const add = () => { itens.push(blank()); paint(); };
  const dlg = modal('treino-dialog treino-edit',
    h('form', { onsubmit: (e) => {
      e.preventDefault();
      if (!nome.value.trim()) { nome.focus(); toast('Dê um nome ao treino.'); return; }
      const clean = itens.filter((i) => i.ex).map((i, n) => ({ ex: i.ex, series: num(i.series, 1, 20, 3), reps: String(i.reps || '').trim(), carga: String(i.carga || '').trim(), descanso: num(i.descanso, 0, 900, 60), ss: n > 0 && !!i.ss }));
      store.save('treino', { nome: nome.value.trim(), dias: [...dias].sort(), itens: clean }, item?.id);
      dlg.close(); toast(item ? 'Treino atualizado.' : 'Treino criado.');
    } },
      h('h2', {}, item ? 'Editar treino' : 'Novo treino'),
      h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'Nome'), nome),
      h('div', { class: 'field' }, h('span', { class: 'field-label' }, 'Dias da semana'), daysRow),
      h('div', { class: 'field' }, h('span', { class: 'field-label' }, 'Exercícios', info('Arraste pela alça ⠿ para mudar a ordem.')), emptyMsg, list,
        h('div', { class: 'actions' }, btn('＋ Adicionar exercício', add, 'btn small'), btn('Novo exercício…', () => exerciseForm(null, (id) => { const n = blank(); n.ex = id; itens.push(n); paint(); }), 'btn small ghost'))),
      h('div', { class: 'actions' },
        item ? btn('Apagar', () => { if (confirm('Apagar o treino "' + item.nome + '"?')) { store.remove(item.id); dlg.close(); } }, 'btn danger') : null,
        h('span', { class: 'grow' }), btn('Cancelar', () => dlg.close()), h('button', { type: 'submit', class: 'btn primary' }, 'Salvar')),
    ));
  nome.focus();
}

// ---------- modo treino (tela cheia) ----------
function blocksOf(t) {
  const lib = new Map(store.list('exercicio').map((e) => [e.id, e]));
  const blocks = [];
  (t.itens || []).forEach((it, n) => {
    const ex = lib.get(it.ex);
    if (!ex) return;
    const entry = { it, ex, idx: n, series: Math.max(1, Number(it.series) || 1) };
    if (it.ss && blocks.length) blocks[blocks.length - 1].list.push(entry); else blocks.push({ list: [entry] });
  });
  blocks.forEach((b) => { b.rounds = Math.max(...b.list.map((x) => x.series)); b.rest = Math.max(...b.list.map((x) => Number(x.it.descanso) || 0)); });
  return blocks;
}

function player(t) {
  const blocks = blocksOf(t);
  if (!blocks.length) { toast('Este treino não tem exercícios válidos.'); return; }
  const totalSets = blocks.reduce((n, b) => n + b.list.reduce((m, x) => m + x.series, 0), 0);
  let st = { b: 0, r: 1, e: 0, phase: 'work', restLeft: 0, restTotal: 0, next: null, setsDone: 0 };
  const stack = [];
  let paused = false; let pausedAt = 0; let pausedTotal = 0;
  const startedAt = Date.now();
  let tick = null; let lock = null; let finished = false;
  const dlg = h('dialog', { class: 'treino-player' });
  const body = h('div', { class: 'tp-body' });
  dlg.append(body);

  const elapsed = () => Math.floor((Date.now() - startedAt - pausedTotal - (paused ? Date.now() - pausedAt : 0)) / 1000);
  const entryAt = (s) => blocks[s.b].list.filter((x) => x.series >= s.r)[s.e];
  const commit = (s) => { stack.push(st); st = s; paint(); };

  const doneSet = () => {
    const b = blocks[st.b];
    const here = b.list.filter((x) => x.series >= st.r);
    const setsDone = st.setsDone + 1;
    if (st.e < here.length - 1) return commit({ ...st, e: st.e + 1, setsDone, phase: 'work' });     // superset: segue sem descanso
    if (st.r < b.rounds) return commit({ ...st, r: st.r + 1, e: 0, setsDone, phase: b.rest > 0 ? 'rest' : 'work', restLeft: b.rest, restTotal: b.rest });
    commit({ ...st, setsDone, phase: b.rest > 0 ? 'rest-last' : 'between', restLeft: b.rest, restTotal: b.rest });
  };
  const nextExercise = () => {
    if (st.b >= blocks.length - 1) return finish();
    commit({ b: st.b + 1, r: 1, e: 0, phase: 'work', restLeft: 0, restTotal: 0, setsDone: st.setsDone });
  };
  const restOver = () => {
    chime(); try { navigator.vibrate?.([300, 120, 300]); } catch { /* sem vibração */ }
    if (st.phase === 'rest-last') { st = { ...st, phase: 'between', restLeft: 0 }; } else { st = { ...st, phase: 'work', restLeft: 0 }; }
    paint();
  };
  const finish = () => {
    finished = true; clearInterval(tick);
    const secs = elapsed();
    const min = Math.max(1, Math.round(secs / 60));
    store.save('session', { date: ymd(new Date(startedAt)), start: startedAt, end: Date.now(), min, cat: 'corpo', label: 'Treino: ' + t.nome });
    body.replaceChildren(
      h('div', { class: 'tp-center' },
        h('h1', {}, 'Treino concluído'), h('p', { class: 'tp-big' }, mmss(secs)),
        h('p', { class: 'muted' }, `${st.setsDone} séries · registrado em Corpo (${min} min).`),
        btn('Fechar', () => dlg.close(), 'btn primary big')));
  };
  const stop = () => {
    const wasPaused = paused;
    if (!wasPaused) togglePause();
    const sh = modal('treino-dialog',
      h('h2', {}, 'Parar o treino?'),
      h('p', { class: 'muted' }, `${st.setsDone} de ${totalSets} séries feitas em ${mmss(elapsed())}.`),
      h('div', { class: 'tp-stop-actions' },
        btn('Salvar o tempo e sair', () => { sh.close(); finishEarly(true); }, 'btn primary'),
        btn('Sair sem salvar', () => { sh.close(); finishEarly(false); }, 'btn danger'),
        btn('Continuar treinando', () => { sh.close(); if (!wasPaused && paused) togglePause(); }, 'btn')));
  };
  const finishEarly = (save) => {
    finished = true; clearInterval(tick);
    if (save && st.setsDone > 0) {
      const min = Math.max(1, Math.round(elapsed() / 60));
      store.save('session', { date: ymd(new Date(startedAt)), start: startedAt, end: Date.now(), min, cat: 'corpo', label: 'Treino: ' + t.nome + ' (parcial)' });
      toast('Treino parcial registrado.');
    }
    dlg.close();
  };
  function togglePause() {
    if (paused) { pausedTotal += Date.now() - pausedAt; paused = false; } else { paused = true; pausedAt = Date.now(); }
    paint();
  }
  const back = () => { if (stack.length) { st = stack.pop(); if (st.phase === 'rest' || st.phase === 'rest-last') st.restLeft = st.restTotal; paint(); } };
  const skipRest = () => { st = { ...st, restLeft: 0 }; restOver(); };

  function paint() {
    if (finished) return;
    const b = blocks[st.b];
    const done = st.setsDone;
    const top = h('div', { class: 'tp-top' },
      h('div', {}, h('strong', {}, t.nome), h('small', { class: 'muted' }, ` Exercício ${st.b + 1}/${blocks.length}`)),
      h('span', { class: 'tp-clock', id: 'tp-clock' }, mmss(elapsed())));
    const prog = h('div', { class: 'tp-prog', role: 'progressbar', 'aria-valuenow': String(done), 'aria-valuemax': String(totalSets) }, h('i', { style: `width:${Math.round(done / totalSets * 100)}%` }));
    const controls = h('div', { class: 'tp-controls' },
      btn('‹ Voltar', back, 'btn ghost'), btn(paused ? '▶ Continuar' : '❚❚ Pausar', togglePause, 'btn'), btn('■ Parar', stop, 'btn danger'));
    let main;
    if (paused) {
      main = h('div', { class: 'tp-center' }, h('h1', {}, 'Treino pausado'), h('p', { class: 'tp-big' }, mmss(elapsed())), btn('▶ Continuar', togglePause, 'btn primary big'));
    } else if (st.phase === 'rest' || st.phase === 'rest-last') {
      const upNext = st.phase === 'rest-last' ? (st.b < blocks.length - 1 ? blocks[st.b + 1].list.map((x) => x.ex.nome).join(' + ') : 'Fim do treino') : entryAt({ ...st, e: 0 })?.ex.nome;
      main = h('div', { class: 'tp-center' },
        h('p', { class: 'tp-label' }, 'Descanso'), h('p', { class: 'tp-big', id: 'tp-rest' }, mmss(st.restLeft)),
        h('div', { class: 'tp-ring' }, h('i', { id: 'tp-rest-bar', style: `width:${st.restTotal ? Math.round((1 - st.restLeft / st.restTotal) * 100) : 100}%` })),
        h('p', { class: 'muted' }, (st.phase === 'rest-last' ? 'Depois: ' : 'Próxima série: ') + upNext),
        h('div', { class: 'tp-actions' }, btn('+15 s', () => { st = { ...st, restLeft: st.restLeft + 15, restTotal: st.restTotal + 15 }; paint(); }, 'btn'),
          st.phase === 'rest-last' ? btn(st.b >= blocks.length - 1 ? 'Finalizar treino' : 'Próximo exercício', nextExercise, 'btn primary big') : btn('Pular descanso', skipRest, 'btn primary big')));
    } else if (st.phase === 'between') {
      main = h('div', { class: 'tp-center' }, h('h1', {}, 'Exercício concluído'),
        btn(st.b >= blocks.length - 1 ? 'Finalizar treino' : 'Próximo exercício', nextExercise, 'btn primary big'));
    } else {
      const here = b.list.filter((x) => x.series >= st.r);
      const cur = here[st.e];
      const label = b.list.length > 1 ? `Superset · ${st.e + 1}/${here.length} · rodada ${st.r}/${b.rounds}` : `Série ${st.r} de ${cur.series}`;
      const carga = h('input', { type: 'text', value: cur.it.carga || '', placeholder: 'Carga', 'aria-label': 'Carga usada', class: 'tp-carga' });
      carga.addEventListener('change', () => {
        const fresh = store.get(t.id);
        if (!fresh) return;
        const itens = (fresh.itens || []).map((x, n) => (n === cur.idx ? { ...x, carga: carga.value.trim() } : x));
        store.patch(t.id, { itens });
        cur.it.carga = carga.value.trim();
      });
      main = h('div', { class: 'tp-work' },
        exerciseImage(cur.ex, 'tp-img'),
        h('div', { class: 'tp-info' },
          h('p', { class: 'tp-label' }, label), h('h1', {}, cur.ex.nome),
          h('p', { class: 'tp-reps' }, (cur.it.reps ? cur.it.reps + ' repetições' : 'Sem repetições definidas')),
          h('label', { class: 'tp-carga-row' }, h('span', {}, 'Carga'), carga),
          cur.ex.obs ? h('p', { class: 'muted' }, cur.ex.obs) : null,
          safeUrl(cur.ex.video) ? h('a', { class: 'btn small', href: safeUrl(cur.ex.video), target: '_blank', rel: 'noopener noreferrer' }, 'Ver vídeo ↗') : null,
          b.list.length > 1 && st.e < here.length - 1 ? h('p', { class: 'muted small-text' }, 'Depois: ' + here[st.e + 1].ex.nome + ' (sem descanso)') : null),
        btn('Série concluída ✓', doneSet, 'btn primary big tp-done'));
    }
    body.replaceChildren(top, prog, main, controls);
  }

  // relógio e descanso (1 s)
  tick = setInterval(() => {
    if (paused || finished) return;
    const clock = body.querySelector('#tp-clock'); if (clock) clock.textContent = mmss(elapsed());
    if (st.phase === 'rest' || st.phase === 'rest-last') {
      st.restLeft -= 1;
      if (st.restLeft <= 0) return restOver();
      const r = body.querySelector('#tp-rest'); if (r) r.textContent = mmss(st.restLeft);
      const bar = body.querySelector('#tp-rest-bar'); if (bar) bar.style.width = Math.round((1 - st.restLeft / st.restTotal) * 100) + '%';
    }
  }, 1000);
  dlg.addEventListener('cancel', (e) => { e.preventDefault(); if (!finished) stop(); else dlg.close(); });
  dlg.addEventListener('close', () => {
    clearInterval(tick); try { lock?.release(); } catch { /* ok */ }
    try { if (document.fullscreenElement) document.exitFullscreen(); } catch { /* ok */ }
    dlg.remove();
  });
  document.body.append(dlg);
  dlg.showModal();
  try { dlg.requestFullscreen?.().catch(() => {}); } catch { /* ok */ }
  try { navigator.wakeLock?.request('screen').then((l) => { lock = l; }).catch(() => {}); } catch { /* ok */ }
  paint();
}

// ---------- tela ----------
export function render(root) {
  const todayDow = dow(new Date());
  const all = workouts();
  const todays = all.filter((t) => (t.dias || []).includes(todayDow));
  const lib = exercises();
  const countEx = (t) => (t.itens || []).length;
  const card = (t, highlight) => h('article', { class: 'tr-card' + (highlight ? ' is-today' : '') },
    h('div', { class: 'tr-card-main' },
      h('h3', {}, t.nome),
      h('p', { class: 'muted small-text' }, `${countEx(t)} exercício${countEx(t) === 1 ? '' : 's'}`),
      h('div', { class: 'tr-chips' }, (t.dias || []).length ? (t.dias || []).map((d) => h('span', { class: 'tr-chip' + (d === todayDow ? ' now' : '') }, DIAS[d])) : h('span', { class: 'muted small-text' }, 'Sem dias definidos'))),
    h('div', { class: 'tr-card-actions' },
      btn('▶ Iniciar', () => player(t), 'btn primary'), btn('Editar', () => workoutForm(t), 'btn small')));

  mount(root,
    h('header', { class: 'page-head row-head' },
      h('div', {}, h('h1', {}, 'Treino', info('Crie treinos com exercícios, escolha os dias da semana e use o modo treino em tela cheia.')), h('p', { class: 'muted' }, todays.length ? 'Hoje: ' + todays.map((t) => t.nome).join(', ') : 'Sem treino marcado para hoje.')),
      h('div', { class: 'head-actions' }, btn('Novo treino', () => workoutForm(null), 'btn primary'), btn('Novo exercício', () => exerciseForm(null), 'btn'))),
    todays.length ? h('section', { class: 'home-panel' }, h('div', { class: 'block-head' }, h('h2', {}, 'Treino de hoje')), h('div', { class: 'tr-list' }, todays.map((t) => card(t, true)))) : null,
    h('section', { class: 'home-panel' },
      h('div', { class: 'block-head' }, h('h2', {}, 'Meus treinos')),
      all.length ? h('div', { class: 'tr-list' }, all.map((t) => card(t, false))) : empty('Você ainda não criou nenhum treino.', btn('Criar treino', () => workoutForm(null), 'btn primary'))),
    h('section', { class: 'home-panel' },
      h('div', { class: 'block-head' }, h('h2', {}, 'Exercícios'), h('span', { class: 'muted' }, String(lib.length))),
      lib.length ? h('div', { class: 'tr-lib' }, lib.map((e) => h('button', { type: 'button', class: 'tr-ex', onclick: () => exerciseForm(e) }, exerciseImage(e, 'tr-thumb'), h('strong', {}, e.nome), h('small', { class: 'muted' }, e.grupo || '')))) : empty('Nenhum exercício. Adicione links de imagens externas.', btn('Novo exercício', () => exerciseForm(null), 'btn primary'))),
  );
}

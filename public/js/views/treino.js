import { h, mount, empty, toast, info, sortable, dragHandle } from '../ui.js';
import * as store from '../store.js';
import { chime } from '../notifications.js';
import { ymd, dow, DIAS, SEMANA_DIAS, SEMANA_LONGOS, weekStart, addDays } from '../util.js';

const GRUPOS = ['Peito', 'Costas', 'Ombros', 'Bíceps', 'Tríceps', 'Pernas', 'Glúteos', 'Abdômen', 'Cardio', 'Corpo todo', 'Outro'];
const byName = (a, b) => (a.nome || '').localeCompare(b.nome || '', 'pt-BR');
const exercises = () => store.list('exercicio').sort(byName);
const workouts = () => store.list('treino').sort(byName);
const safeUrl = (v) => { try { const u = new URL(String(v || '').trim()); return ['http:', 'https:'].includes(u.protocol) ? u.href : ''; } catch { return ''; } };
// Série por tempo: "45s", "45 seg", "1min", "1:30" → segundos (ou null se for por repetições).
function timeSecs(v) {
  const t = String(v ?? '').trim().toLowerCase();
  let m;
  if ((m = t.match(/^(\d+)\s*(s|seg|segs|segundos?)$/))) return Number(m[1]);
  if ((m = t.match(/^(\d+)\s*(min|m|minutos?)$/))) return Number(m[1]) * 60;
  if ((m = t.match(/^(\d+):(\d{1,2})$/))) return Number(m[1]) * 60 + Number(m[2]);
  return null;
}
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
// Editor de recorte: mover (arrastar) e ampliar/reduzir (pinça, scroll ou controle) antes de guardar.
function cropImage(file, initial) {
  return new Promise((resolve) => {
    const start = (srcUrl) => {
      const img = new Image();
      img.onerror = () => { toast('Não consegui abrir essa imagem.'); resolve(null); };
      img.onload = () => {
        const W = 800; const H = 600;
        const fit = Math.min(W / img.width, H / img.height);
        let sc = initial ? fit * initial[0] : fit; let tx = initial ? initial[1] * W : 0; let ty = initial ? initial[2] * H : 0;
        const canvas = h('canvas', { width: W, height: H, class: 'crop-canvas', 'aria-label': 'Área da imagem: arraste para mover' });
        const ctx = canvas.getContext('2d');
        const zoom = h('input', { type: 'range', min: String(fit * 0.5), max: String(fit * 6), step: 'any', value: String(sc), 'aria-label': 'Zoom' });
        const draw = () => {
          ctx.fillStyle = '#f2f2f2'; ctx.fillRect(0, 0, W, H);
          const w = img.width * sc; const hh = img.height * sc;
          ctx.drawImage(img, W / 2 + tx - w / 2, H / 2 + ty - hh / 2, w, hh);
          zoom.value = String(sc);
        };
        const zoomAt = (px, py, ns) => {
          ns = Math.min(fit * 6, Math.max(fit * 0.5, ns));
          const k = ns / sc;
          tx = px + (W / 2 + tx - px) * k - W / 2;
          ty = py + (H / 2 + ty - py) * k - H / 2;
          sc = ns; draw();
        };
        const toCanvas = (e) => { const r = canvas.getBoundingClientRect(); return { x: (e.clientX - r.left) * W / r.width, y: (e.clientY - r.top) * H / r.height, k: W / r.width }; };
        const pts = new Map(); let lastDist = 0;
        canvas.addEventListener('pointerdown', (e) => { canvas.setPointerCapture(e.pointerId); pts.set(e.pointerId, toCanvas(e)); lastDist = 0; });
        canvas.addEventListener('pointermove', (e) => {
          if (!pts.has(e.pointerId)) return;
          const prev = pts.get(e.pointerId); const cur = toCanvas(e);
          pts.set(e.pointerId, cur);
          if (pts.size === 1) { tx += cur.x - prev.x; ty += cur.y - prev.y; draw(); }
          else if (pts.size === 2) {
            const [a, b] = [...pts.values()];
            const d = Math.hypot(a.x - b.x, a.y - b.y);
            if (lastDist) zoomAt((a.x + b.x) / 2, (a.y + b.y) / 2, sc * d / lastDist);
            lastDist = d;
          }
        });
        const up = (e) => { pts.delete(e.pointerId); lastDist = 0; };
        canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up);
        canvas.addEventListener('wheel', (e) => { e.preventDefault(); const c = toCanvas(e); zoomAt(c.x, c.y, sc * (e.deltaY < 0 ? 1.1 : 1 / 1.1)); }, { passive: false });
        zoom.addEventListener('input', () => zoomAt(W / 2, H / 2, Number(zoom.value)));
        const finish = (ok) => {
          let out = null;
          if (ok && typeof file === 'string') out = [Math.round(sc / fit * 1000) / 1000, Math.round(tx / W * 1000) / 1000, Math.round(ty / H * 1000) / 1000];
          else if (ok) {
            for (const [w, q] of [[800, 0.74], [640, 0.7], [520, 0.64], [400, 0.58], [320, 0.5]]) {
              const c = document.createElement('canvas'); c.width = w; c.height = Math.round(w * 3 / 4);
              c.getContext('2d').drawImage(canvas, 0, 0, c.width, c.height);
              const data = c.toDataURL('image/jpeg', q);
              if (data.length <= 95000) { out = data; break; }
            }
            if (!out) toast('Imagem grande demais. Tente reduzir o zoom ou usar outra foto.');
          }
          dlg.close(); resolve(out);
        };
        const dlg = modal('treino-dialog crop-dialog',
          h('h2', {}, 'Ajustar imagem'),
          h('p', { class: 'muted small-text' }, 'Arraste para mover. Use pinça, scroll do mouse ou o controle para aumentar e reduzir.'),
          canvas,
          h('div', { class: 'crop-zoom' }, h('span', {}, '−'), zoom, h('span', {}, '+')),
          h('div', { class: 'actions' },
            btn('Caber inteira', () => { sc = fit; tx = 0; ty = 0; draw(); }, 'btn small ghost'),
            h('span', { class: 'grow' }),
            btn('Cancelar', () => finish(false)),
            btn('Usar imagem', () => finish(true), 'btn primary')));
        dlg.addEventListener('close', () => resolve(null));
        draw();
      };
      img.src = srcUrl;
    };
    if (typeof file === 'string') start(file);
    else { const reader = new FileReader(); reader.onerror = () => resolve(null); reader.onload = () => start(reader.result); reader.readAsDataURL(file); }
  });
}
// Ajuste de enquadramento (zoom e posição) guardado por link: [zoom, x, y].
const cropTf = (ex, url) => { const a = ex?.ajustes?.[url]; return Array.isArray(a) ? `translate(${a[1] * 100}%, ${a[2] * 100}%) scale(${a[0]})` : ''; };

// Observações de execução em cartões (posição, movimento, respiração e extras).
const OBS_PARTS = [['pos', 'Posição do corpo', '🧍'], ['mov', 'Movimento', '↕'], ['resp', 'Respiração', '🌬'], ['obs', 'Outras observações', '📝']];
function obsBlocks(ex) {
  const parts = OBS_PARTS.filter(([k]) => String(ex?.[k] || '').trim());
  if (!parts.length) return null;
  return h('div', { class: 'obs-cards' }, parts.map(([k, label, icon]) => h('section', { class: 'obs-card obs-' + k },
    h('h4', {}, h('span', { 'aria-hidden': 'true' }, icon), ' ' + label),
    h('p', {}, String(ex[k])))));
}

function externalImageUrls(ex) {
  const list = [localPhoto(ex?.foto) || externalImageUrl(ex?.foto), ...(Array.isArray(ex?.fotos) ? ex.fotos.map(externalImageUrl) : [])].filter(Boolean);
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
  if (state.ex) incoming.style.transform = cropTf(state.ex, state.urls[nextIndex]);
  incoming.src = state.urls[nextIndex];
}
function registerImageRotator(state) {
  activeImageRotators.add(state);
  if (imageRotationTimer) return;
  imageRotationTimer = setInterval(() => {
    const now = Date.now();
    for (const rotator of [...activeImageRotators]) {
      if (!rotator.root.isConnected) activeImageRotators.delete(rotator);
      else if (now - rotator.last >= rotator.every) { rotator.last = now; showNextImage(rotator); }
    }
    if (!activeImageRotators.size) {
      clearInterval(imageRotationTimer);
      imageRotationTimer = null;
    }
  }, 1000);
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
    const el = h('img', attrs);
    if (url) el.style.transform = cropTf(ex, url);
    return el;
  };
  if (urls.length === 1) {
    const img = makeLayer(urls[0], true);
    if (ex?.ajustes?.[urls[0]]) {
      img.className = 'tr-crop-img';
      const frame = h('div', { class: 'tr-crop-frame tr-crop-' + cls }, img);
      img.addEventListener('error', () => frame.replaceWith(imagePlaceholder(cls)), { once: true });
      return frame;
    }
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
  if (urls.some((u) => ex?.ajustes?.[u])) root.classList.add('tr-crop-frame');
  root.append(first, second);
  const state = { ex, root, cls, urls, every: Math.min(60, Math.max(2, Number(ex?.intervalo) || 5)) * 1000, last: Date.now(), layers: [first, second], active: 0, index: 0, broken: new Set(), loading: false };
  first.addEventListener('error', () => failRotatorImage(state, 0, first), { once: true });
  registerImageRotator(state);
  return root;
}

// ---------- exercício ----------
function exerciseForm(item, after) {
  const nome = h('input', { type: 'text', value: item?.nome || '', maxlength: 80, placeholder: 'Ex.: Agachamento livre' });
  const grupo = h('select', { value: item?.grupo || 'Outro', 'aria-label': 'Grupo muscular' }, GRUPOS.map((g) => h('option', { value: g }, g)));
  const area = (v, ph) => { const t = h('textarea', { rows: 3, maxlength: 700, placeholder: ph }, v || ''); const grow = () => { t.style.height = 'auto'; t.style.height = Math.min(320, t.scrollHeight + 2) + 'px'; }; t.addEventListener('input', grow); setTimeout(grow, 0); return t; };
  const obsIn = {
    pos: area(item?.pos, 'Ex.: pés na largura dos ombros, coluna reta, abdômen firme, olhar à frente.'),
    mov: area(item?.mov, 'Ex.: desça controlando por 2 s, pare com as coxas paralelas ao chão e suba empurrando o chão.'),
    resp: area(item?.resp, 'Ex.: inspire na descida, expire na subida. Não prenda o ar.'),
    obs: area(item?.obs, 'Erros comuns, cuidados, variações…'),
  };
  let fotos = Array.isArray(item?.fotos)
    ? item.fotos.map(externalImageUrl).filter(Boolean).slice(0, MAX_EXERCISE_IMAGES)
    : [externalImageUrl(item?.foto)].filter(Boolean);
  let foto = localPhoto(item?.foto);
  let ajustes = { ...(item?.ajustes || {}) };
  const intervalo = h('input', { type: 'number', min: '2', max: '60', step: '1', value: String(item?.intervalo || 5), inputmode: 'numeric', 'aria-label': 'Segundos por imagem' });
  let imageSequence = 0;
  let photoItems = fotos.map((url) => ({ id: 'photo-' + imageSequence++, url }));
  const urlInputs = [];
  const photoFields = h('div', { class: 'tr-photo-url-list' });
  const prev = h('div', { class: 'tr-photo-prev' });
  const field = (l, c) => h('label', { class: 'field' }, h('span', { class: 'field-label' }, l), c);

  const paintPreview = () => {
    const urls = externalImageUrls({ foto, fotos });
    prev.replaceChildren(urls.length
      ? exerciseImage({ nome: nome.value, foto, fotos, ajustes, intervalo: Number(intervalo.value) || 5 }, 'tr-img')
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
        btn('Ajustar', async () => {
          const url = externalImageUrl(entry.url);
          if (!url) return toast('Cole um link https:// válido para ajustar.');
          const r = await cropImage(url, ajustes[url]);
          if (r) { ajustes[url] = r; paintPreview(); toast('Enquadramento salvo ao salvar o exercício.'); }
        }, 'btn small'),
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
    const out = await cropImage(f); file.value = ''; if (out) { foto = out; paintPreview(); removeFoto.hidden = false; } else if (!out) { /* cancelado */ }
  } });
  const removeFoto = btn('Remover foto', () => { foto = ''; removeFoto.hidden = true; paintPreview(); }, 'btn small ghost');
  removeFoto.hidden = !foto;
  intervalo.addEventListener('change', paintPreview);
  const dlg = modal('treino-dialog',
    h('form', { onsubmit: (e) => {
      e.preventDefault();
      if (!nome.value.trim()) { nome.focus(); toast('Dê um nome ao exercício.'); return; }
      const seg = Math.min(60, Math.max(2, Math.round(Number(intervalo.value) || 5)));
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
        ajustes: Object.fromEntries(Object.entries(ajustes).filter(([u]) => cleanFotos.includes(u))),
        intervalo: seg,
        obs: obsIn.obs.value.trim(),
        pos: obsIn.pos.value.trim(),
        mov: obsIn.mov.value.trim(),
        resp: obsIn.resp.value.trim(),
      }, item?.id);
      dlg.close();
      toast(item ? 'Exercício atualizado.' : 'Exercício criado.');
      after?.(typeof id === 'string' ? id : item?.id);
    } },
      h('h2', {}, item ? 'Editar exercício' : 'Novo exercício'),
      field('Nome', nome),
      field('Grupo muscular', grupo),
      h('div', { class: 'field' },
        h('span', { class: 'field-label' }, 'Imagens'),
        h('p', { class: 'muted small-text' }, 'Cole um link direto para cada imagem. São aceitos formatos como GIF, PNG, JPEG e WebP.'),
        photoFields,
        h('div', { class: 'actions' }, addPhotoButton, btn('Foto do aparelho', () => file.click(), 'btn small'), removeFoto, file),
        prev,
        h('label', { class: 'tr-interval' }, h('span', {}, 'Segundos antes de trocar de imagem'), intervalo),
      ),
      h('div', { class: 'field obs-editor' },
        h('span', { class: 'field-label' }, 'Como executar', info('Aparece na visão geral do treino e durante cada série. Escreva do jeito que a pessoa precisa ler.')),
        OBS_PARTS.map(([k, label, icon]) => h('label', { class: 'obs-field obs-' + k }, h('span', {}, icon + ' ' + label), obsIn[k]))),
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
  const daysRow = h('div', { class: 'tr-days' }, [6, 0, 1, 2, 3, 4, 5].map((n) => { const d = DIAS[n];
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
          field('Repetições ou tempo', 'reps', 'text', '10 ou 45s'),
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
  let st = { b: 0, r: 1, e: 0, phase: 'overview', restLeft: 0, restTotal: 0, next: null, setsDone: 0, logLen: 0 };
  const log = []; let inputs = null;
  const stack = [];
  let paused = false; let pausedAt = 0; let pausedTotal = 0;
  let rating = 0;
  let startedAt = Date.now(); let frozen = null; let endAt = 0;
  let tick = null; let lock = null; let finished = false;
  const dlg = h('dialog', { class: 'treino-player' });
  const body = h('div', { class: 'tp-body' });
  dlg.append(body);

  const elapsed = () => frozen != null ? frozen : Math.floor((Date.now() - startedAt - pausedTotal - (paused ? Date.now() - pausedAt : 0)) / 1000);
  const entryAt = (s) => blocks[s.b].list.filter((x) => x.series >= s.r)[s.e];
  const commit = (s) => { stack.push(st); st = s; paint(); };

  const doneSet = () => {
    const b = blocks[st.b];
    const here = b.list.filter((x) => x.series >= st.r);
    const setsDone = st.setsDone + 1;
    st = { ...st, setRun: false, setLeft: 0 };
    const cur0 = here[st.e];
    const plannedReps = String(cur0.it.reps || '');
    log.length = st.logLen;
    log.push({ ex: cur0.ex.id, nome: cur0.ex.nome, item: cur0.idx, serie: st.r, planReps: plannedReps, reps: timeSecs(plannedReps) ?? (/^\d+$/.test(plannedReps) ? Number(plannedReps) : null), carga: String(cur0.it.carga || ''), planCarga: String(cur0.it.carga || ''), ss: b.list.length > 1 });
    if (st.e < here.length - 1) return commit({ ...st, e: st.e + 1, setsDone, logLen: log.length, phase: 'work' });     // superset: segue sem descanso
    if (st.r < b.rounds) return commit({ ...st, r: st.r + 1, e: 0, setsDone, logLen: log.length, phase: b.rest > 0 ? 'rest' : 'work', restLeft: b.rest, restTotal: b.rest });
    commit({ ...st, setsDone, logLen: log.length, phase: b.rest > 0 ? 'rest-last' : 'between', restLeft: b.rest, restTotal: b.rest });
  };
  const nextExercise = () => {
    if (st.b >= blocks.length - 1) return finish();
    commit({ b: st.b + 1, r: 1, e: 0, phase: 'work', restLeft: 0, restTotal: 0, setsDone: st.setsDone, logLen: log.length });
  };
  const restOver = () => {
    chime(); try { navigator.vibrate?.([300, 120, 300]); } catch { /* sem vibração */ }
    if (st.phase === 'rest-last') { st = { ...st, phase: 'between', restLeft: 0 }; } else { st = { ...st, phase: 'work', restLeft: 0 }; }
    paint();
  };
  const saveLog = (parcial) => {
    if (!log.length) return;
    store.save('treinolog', { treinoId: t.id, nome: t.nome, date: ymd(new Date(startedAt)), start: startedAt, end: Date.now(), min: Math.max(1, Math.round(elapsed() / 60)), parcial: !!parcial, sets: log.slice(), ...(rating ? { nota: rating } : {}) });
  };
  // Fim: confere o que foi diferente do planejado (reps e carga) e só então salva.
  const finish = () => {
    clearInterval(tick); frozen = elapsed(); endAt = Date.now();
    if (!log.length) return complete();
    st = { ...st, phase: 'review' };
    paint();
  };
  const complete = () => {
    finished = true; clearInterval(tick);
    const secs = elapsed();
    const min = Math.max(1, Math.round(secs / 60));
    saveLog(false);
    store.save('session', { date: ymd(new Date(startedAt)), start: startedAt, end: endAt || Date.now(), min, cat: 'corpo', label: 'Treino: ' + t.nome });
    body.replaceChildren(
      h('div', { class: 'tp-center' },
        h('h1', {}, 'Treino concluído'), h('p', { class: 'tp-big' }, mmss(secs)),
        h('p', { class: 'muted' }, `${st.setsDone} séries · registrado em Corpo (${min} min) e no histórico.`),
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
      saveLog(true);
      toast('Treino parcial registrado.');
    }
    dlg.close();
  };
  function togglePause() {
    if (paused) { pausedTotal += Date.now() - pausedAt; paused = false; } else { paused = true; pausedAt = Date.now(); }
    paint();
  }
  const back = () => { if (stack.length) { st = stack.pop(); log.length = st.logLen; if (st.phase === 'rest' || st.phase === 'rest-last') st.restLeft = st.restTotal; paint(); } };
  const skipRest = () => { st = { ...st, restLeft: 0 }; restOver(); };

  const repsOf = (it) => (it.reps ? (timeSecs(it.reps) != null ? it.reps : it.reps + ' reps') : 'reps livres');
  const entryCard = (x, big) => h('div', { class: 'tp-next-card' },
    exerciseImage(x.ex, big ? 'tp-img' : 'tp-thumb'),
    h('div', {}, h('strong', {}, x.ex.nome), h('p', { class: 'muted' }, `${x.series}× ${repsOf(x.it)}${x.it.carga ? ' · ' + x.it.carga : ''}`)));
  const begin = () => { startedAt = Date.now(); pausedTotal = 0; st = { ...st, phase: 'work' }; stack.length = 0; paint(); };

  function paint() {
    if (finished) return;
    if (st.phase === 'overview') {
      body.replaceChildren(
        h('div', { class: 'tp-head' }, h('div', { class: 'tp-controls' }, btn('✕ Fechar', () => dlg.close(), 'btn ghost')), h('div', { class: 'tp-title' }, h('strong', {}, t.nome), h('small', { class: 'muted' }, ` ${blocks.length} exercício${blocks.length > 1 ? 's' : ''} · ${totalSets} séries`))),
        h('div'),
        h('div', { class: 'tp-overview' }, blocks.map((b, n) => h('section', { class: 'tp-ov-block' },
          b.list.length > 1 ? h('p', { class: 'tp-label' }, 'Superset · sem descanso entre os exercícios') : null,
          b.list.map((x) => h('article', { class: 'tp-ov-item' },
            h('div', { class: 'tp-ov-top' }, exerciseImage(x.ex, 'tp-thumb'),
              h('div', {}, h('strong', {}, `${n + 1}. ${x.ex.nome}`),
                h('p', { class: 'muted' }, `${x.series} séries × ${repsOf(x.it)}${x.it.carga ? ' · ' + x.it.carga : ''}${b.rest ? ' · descanso ' + mmss(b.rest) : ''}`))),
            obsBlocks(x.ex)))))),
        h('div', { class: 'tp-bottom' }, btn('Começar treino ▶', begin, 'btn primary big tp-done')));
      return;
    }
    if (st.phase === 'review') {
      const rows = log.map((l, n) => ({ l, n }));
      const fields = rows.map(({ l }) => {
        const reps = h('input', { type: 'number', min: '0', max: '999', inputmode: 'numeric', value: l.reps ?? '', placeholder: l.planReps || 'reps', 'aria-label': 'Repetições feitas' });
        const carga = h('input', { type: 'text', value: l.carga || '', placeholder: 'carga', 'aria-label': 'Carga usada' });
        return { l, reps, carga };
      });
      const save = () => {
        fields.forEach(({ l, reps, carga }) => { const v = reps.value.trim(); l.reps = v !== '' ? Number(v) : null; l.carga = carga.value.trim(); });
        complete();
      };
      body.replaceChildren(
        h('div', { class: 'tp-head' }, h('div', { class: 'tp-title' }, h('strong', {}, 'Treino concluído'), h('small', { class: 'muted' }, ' ' + mmss(elapsed())))),
        h('div'),
        h('div', { class: 'tp-overview' },
          h('p', { class: 'muted' }, 'Como foi o treino? (opcional)'),
          (() => { const row = h('div', { class: 'tp-rate' }); [1, 2, 3, 4, 5].forEach((n) => row.append(h('button', { type: 'button', 'aria-label': n + ' de 5', onclick: () => { rating = rating === n ? 0 : n; [...row.children].forEach((c, i) => c.classList.toggle('on', i < rating)); } }, '★'))); return row; })(),
          h('p', { class: 'muted' }, 'Altere só o que foi diferente do planejado. O que ficar igual é salvo como planejado.'),
          fields.map(({ l, reps, carga }) => h('div', { class: 'tp-review-row' },
            h('div', { class: 'grow' }, h('strong', {}, l.nome), h('small', { class: 'muted' }, ` série ${l.serie} · plano: ${l.planReps || '—'}${l.planCarga ? ' · ' + l.planCarga : ''}`)),
            reps, carga))),
        h('div', { class: 'tp-bottom' }, btn('Salvar treino ✓', save, 'btn primary big tp-done')));
      return;
    }
    const b = blocks[st.b];
    const done = st.setsDone;
    const head = h('div', { class: 'tp-head' },
      h('div', { class: 'tp-controls' }, btn('‹ Voltar', back, 'btn ghost'), btn(paused ? '▶ Continuar' : '❚❚ Pausar', togglePause, 'btn'), btn('■ Parar', stop, 'btn danger')),
      h('div', { class: 'tp-title' }, h('strong', {}, t.nome), h('small', { class: 'muted' }, ` Exercício ${st.b + 1}/${blocks.length}`)));
    const prog = h('div', { class: 'tp-prog', role: 'progressbar', 'aria-valuenow': String(done), 'aria-valuemax': String(totalSets) }, h('i', { style: `width:${Math.round(done / totalSets * 100)}%` }));
    const clock = h('span', { class: 'tp-clock', id: 'tp-clock' }, mmss(elapsed()));
    let main; let action = null;
    if (paused) {
      main = h('div', { class: 'tp-center' }, h('h1', {}, 'Treino pausado'), btn('▶ Continuar', togglePause, 'btn primary big'));
    } else if (st.phase === 'rest' || st.phase === 'rest-last') {
      const nextEntries = st.phase === 'rest-last' ? (st.b < blocks.length - 1 ? blocks[st.b + 1].list : []) : [entryAt({ ...st, e: 0 })].filter(Boolean);
      main = h('div', { class: 'tp-center tp-rest' },
        h('p', { class: 'tp-label' }, 'Descanso'), h('p', { class: 'tp-big', id: 'tp-rest' }, mmss(st.restLeft)),
        h('div', { class: 'tp-ring' }, h('i', { id: 'tp-rest-bar', style: `width:${st.restTotal ? Math.round((1 - st.restLeft / st.restTotal) * 100) : 100}%` })),
        h('p', { class: 'muted' }, st.phase === 'rest-last' ? 'Depois:' : `Próxima: série ${st.r}`),
        nextEntries.length ? nextEntries.map((x) => entryCard(x, false)) : h('p', {}, 'Fim do treino'),
        h('div', { class: 'tp-actions' }, btn('+15 s', () => { st = { ...st, restLeft: st.restLeft + 15, restTotal: st.restTotal + 15 }; paint(); }, 'btn'),
          st.phase === 'rest-last' ? btn(st.b >= blocks.length - 1 ? 'Finalizar treino' : 'Próximo exercício', nextExercise, 'btn primary') : btn('Pular descanso', skipRest, 'btn primary')));
    } else if (st.phase === 'between') {
      main = h('div', { class: 'tp-center' }, h('h1', {}, 'Exercício concluído'),
        btn(st.b >= blocks.length - 1 ? 'Finalizar treino' : 'Próximo exercício', nextExercise, 'btn primary big'));
    } else {
      const here = b.list.filter((x) => x.series >= st.r);
      const cur = here[st.e];
      const label = b.list.length > 1 ? `Superset · ${st.e + 1}/${here.length} · rodada ${st.r}/${b.rounds}` : `Série ${st.r} de ${cur.series}`;
      main = h('div', { class: 'tp-work' },
        exerciseImage(cur.ex, 'tp-img'),
        h('div', { class: 'tp-info' },
          h('p', { class: 'tp-label' }, label), h('h1', {}, cur.ex.nome),
          h('p', { class: 'tp-reps' }, (cur.it.reps ? (timeSecs(cur.it.reps) != null ? 'Por ' + cur.it.reps : cur.it.reps + ' repetições') : 'Sem repetições definidas') + (cur.it.carga ? ' · ' + cur.it.carga : '')),
          timeSecs(cur.it.reps) != null ? h('div', { class: 'tp-settimer' },
            h('p', { class: 'tp-big', id: 'tp-set' }, mmss(st.setRun || st.setLeft ? st.setLeft : timeSecs(cur.it.reps))),
            btn(st.setRun ? '❚❚ Pausar tempo' : (st.setLeft ? '▶ Continuar tempo' : '▶ Iniciar tempo'), () => { st = { ...st, setRun: !st.setRun, setLeft: st.setLeft || timeSecs(cur.it.reps) }; paint(); }, 'btn primary')) : null,
          obsBlocks(cur.ex),
          b.list.length > 1 && st.e < here.length - 1 ? h('p', { class: 'muted small-text' }, 'Depois: ' + here[st.e + 1].ex.nome + ' (sem descanso)') : null));
      action = btn('Série concluída ✓', doneSet, 'btn primary big tp-done');
    }
    body.replaceChildren(head, prog, main, h('div', { class: 'tp-bottom' }, clock, action));
  }

  // relógio e descanso (1 s)
  tick = setInterval(() => {
    if (paused || finished) return;
    const clock = body.querySelector('#tp-clock'); if (clock) clock.textContent = mmss(elapsed());
    if (st.phase === 'work' && st.setRun) {
      st.setLeft -= 1;
      if (st.setLeft <= 0) { chime(); try { navigator.vibrate?.([300, 120, 300]); } catch { /* sem vibração */ } return doneSet(); }
      const sl = body.querySelector('#tp-set'); if (sl) sl.textContent = mmss(st.setLeft);
    }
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

// ---------- histórico ----------
const num = (v) => { const n = parseFloat(String(v ?? '').replace(',', '.').replace(/[^\d.]/g, '')); return Number.isFinite(n) ? n : null; };
const fmtN = (n) => String(Math.round(n * 100) / 100).replace('.', ',');
const logs = () => store.list('treinolog').sort((a, b) => (b.start || 0) - (a.start || 0));
const logDate = (l, withTime) => new Date(l.start || Date.now()).toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit' }) + (withTime ? ' às ' + new Date(l.start || Date.now()).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '');
// Resume as séries de um exercício dentro de um registro.
function exSummary(l, exId) {
  const sets = (l.sets || []).filter((x) => x.ex === exId);
  if (!sets.length) return null;
  const known = sets.some((x) => x.reps != null);
  const reps = known ? sets.reduce((n, x) => n + (Number(x.reps) || 0), 0) : null;
  const cargas = sets.map((x) => num(x.carga)).filter((x) => x != null);
  const max = cargas.length ? Math.max(...cargas) : null;
  const volume = sets.reduce((n, x) => n + (Number(x.reps) || 0) * (num(x.carga) || 0), 0);
  const plan = sets.reduce((n, x) => n + (/^\d+$/.test(x.planReps || '') ? Number(x.planReps) : 0), 0);
  return { sets, n: sets.length, reps, max, volume, plan, nome: sets[0].nome };
}
const previousLog = (l, exId) => logs().find((x) => x.id !== l.id && (x.start || 0) < (l.start || 0) && exSummary(x, exId));
function delta(now, before, unit = '') {
  if (before == null || now == null) return null;
  const d = Math.round((now - before) * 100) / 100;
  const txt = d === 0 ? 'igual' : (d > 0 ? '+' : '−') + fmtN(Math.abs(d)) + unit;
  return h('span', { class: 'tr-delta ' + (d > 0 ? 'up' : d < 0 ? 'down' : 'same') }, txt);
}
function repsLine(sets) {
  return sets.map((x) => (x.reps ?? '?') + (num(x.carga) != null || x.carga ? '×' + x.carga : '')).join(' · ');
}
function logDetail(l) {
  const ids = [...new Set((l.sets || []).map((x) => x.ex))];
  const sh = modal('treino-dialog tr-hist-dialog',
    h('h2', {}, l.nome + (l.parcial ? ' (parcial)' : '')),
    h('p', { class: 'muted small-text' }, `${logDate(l)} · ${l.min} min · ${(l.sets || []).length} séries${l.nota ? ' · ' + '★'.repeat(l.nota) : ''}`),
    h('div', { class: 'tr-hist-list' }, ids.map((id) => {
      const cur = exSummary(l, id); const prev = previousLog(l, id); const was = prev ? exSummary(prev, id) : null;
      return h('section', { class: 'tr-hist-ex' },
        h('h3', {}, cur.nome),
        h('p', { class: 'tr-hist-sets' }, repsLine(cur.sets)),
        h('p', { class: 'muted small-text' }, cur.plan ? `Planejado: ${cur.plan} repetições no total. ` : '', 'Feito: ', cur.reps == null ? 'repetições não informadas' : [h('b', {}, String(cur.reps)), ' repetições'], cur.max != null ? `, carga máxima ${fmtN(cur.max)}` : ''),
        was ? h('p', { class: 'small-text tr-hist-cmp' }, 'Em relação a ' + logDate(prev, true) + ': ', 'repetições ', delta(cur.reps, was.reps), cur.max != null && was.max != null ? [' · carga ', delta(cur.max, was.max)] : null, cur.volume && was.volume ? [' · volume ', delta(cur.volume, was.volume)] : null)
          : h('p', { class: 'muted small-text' }, 'Primeiro registro deste exercício.'));
    })),
    h('div', { class: 'actions' },
      btn('Apagar registro', () => { if (confirm('Apagar este registro do histórico?')) { store.remove(l.id); sh.close(); } }, 'btn danger'),
      h('span', { class: 'grow' }), btn('Fechar', () => sh.close(), 'btn primary')));
}
let histExercise = ''; let histMore = false;
function historySection(redraw) {
  const all = logs();
  const shown = histMore ? all : all.slice(0, 8);
  const used = [...new Map(all.flatMap((l) => (l.sets || []).map((x) => [x.ex, x.nome]))).entries()].sort((a, b) => String(a[1]).localeCompare(String(b[1]), 'pt-BR'));
  const card = (l) => {
    const ids = [...new Set((l.sets || []).map((x) => x.ex))];
    return h('li', {}, h('button', { type: 'button', class: 'tr-hist-card', onclick: () => logDetail(l) },
      h('span', { class: 'tr-hist-head' }, h('strong', {}, l.nome + (l.parcial ? ' (parcial)' : '')), h('small', { class: 'muted' }, `${logDate(l)} · ${l.min} min${l.nota ? ' · ' + '★'.repeat(l.nota) : ''}`)),
      h('span', { class: 'tr-hist-body' }, ids.slice(0, 4).map((id) => {
        const c = exSummary(l, id); const p = previousLog(l, id); const w = p ? exSummary(p, id) : null;
        return h('span', { class: 'tr-hist-line' }, h('span', {}, `${c.nome}: ${c.n}× · ${c.reps ?? '–'} reps` + (c.max != null ? ` · ${fmtN(c.max)}` : '')), w ? delta(c.reps, w.reps, ' reps') : null);
      }), ids.length > 4 ? h('small', { class: 'muted' }, `+${ids.length - 4} exercício(s)`) : null)));
  };
  const sel = h('select', { 'aria-label': 'Exercício' }, h('option', { value: '' }, 'Escolha um exercício'), used.map(([id, nome]) => h('option', { value: id }, nome)));
  sel.value = histExercise;
  const evo = h('div', { class: 'tr-evo' });
  const paintEvo = () => {
    histExercise = sel.value;
    if (!histExercise) { evo.replaceChildren(); return; }
    const rows = all.filter((l) => exSummary(l, histExercise)).reverse();
    const maxReps = Math.max(1, ...rows.map((l) => exSummary(l, histExercise).reps || 0));
    evo.replaceChildren(h('div', { class: 'time-table-wrap' }, h('table', { class: 'time-table tr-evo-table' },
      h('thead', {}, h('tr', {}, ['Data', 'Séries', 'Repetições', 'Carga máx.', 'Por série'].map((x) => h('th', {}, x)))),
      h('tbody', {}, rows.map((l) => { const c = exSummary(l, histExercise); return h('tr', {},
        h('td', {}, logDate(l)), h('td', {}, String(c.n)),
        h('td', {}, h('span', { class: 'tr-evo-bar' }, h('i', { style: `width:${Math.round((c.reps || 0) / maxReps * 100)}%` })), ' ' + (c.reps ?? '–')),
        h('td', {}, c.max != null ? fmtN(c.max) : '–'), h('td', { class: 'small-text' }, repsLine(c.sets))); })))));
  };
  sel.addEventListener('change', paintEvo);
  paintEvo();
  return h('section', { class: 'home-panel' },
    h('div', { class: 'block-head' }, h('h2', {}, 'Histórico', info('Cada treino feito no modo tela cheia fica registrado com as repetições e a carga de cada série. Toque em um registro para comparar com a última vez.')), h('span', { class: 'muted' }, String(all.length))),
    all.length
      ? [h('ul', { class: 'tr-hist' }, shown.map(card)),
         all.length > 8 ? btn(histMore ? 'Mostrar menos' : `Ver todos (${all.length})`, () => { histMore = !histMore; redraw(); }, 'btn small ghost') : null,
         used.length ? h('div', { class: 'tr-evo-head' }, h('strong', {}, 'Evolução por exercício'), sel) : null, evo]
      : empty('Nenhum treino registrado ainda.', h('span', { class: 'muted small-text' }, 'Ao concluir um treino no modo tela cheia, ele aparece aqui.')));
}

// ---------- tela ----------
let libGroup = '';
const itemLine = (it, ex) => {
  const parts = [`${Math.max(1, Number(it.series) || 1)}×${it.reps || '—'}`];
  if (it.carga) parts.push(String(it.carga));
  return parts.join(' · ');
};
const estimateMin = (t) => Math.max(1, Math.round((t.itens || []).reduce((n, it) => n + (Math.max(1, Number(it.series) || 1)) * (45 + (Number(it.descanso) || 0)), 0) / 60));

export function render(root) {
  const now = new Date();
  const todayDow = dow(now);
  const all = workouts();
  const lib = exercises();
  const libById = new Map(lib.map((e) => [e.id, e]));
  const history = logs();
  const todays = all.filter((t) => (t.dias || []).includes(todayDow));
  const doneToday = history.some((l) => l.date === ymd(now));

  // próximo treino marcado (a partir de amanhã)
  let next = null;
  for (let k = 1; k <= 7 && !next; k++) {
    const d = (todayDow + k) % 7;
    const t = all.find((x) => (x.dias || []).includes(d));
    if (t) next = { t, k, d };
  }

  // ----- semana (domingo a sábado) -----
  const start = weekStart(now);
  const weekDays = Array.from({ length: 7 }, (_, i) => addDays(start, i));
  const weekLogs = history.filter((l) => weekDays.some((d) => ymd(d) === l.date));
  const weekSets = weekLogs.reduce((n, l) => n + (l.sets || []).length, 0);
  const strip = h('div', { class: 'tr-week', role: 'list' }, weekDays.map((d, i) => {
    const wd = dow(d);
    const planned = all.filter((t) => (t.dias || []).includes(wd));
    const done = history.some((l) => l.date === ymd(d));
    const isToday = ymd(d) === ymd(now);
    return h('div', { class: 'tr-day' + (isToday ? ' now' : '') + (done ? ' done' : ''), role: 'listitem' },
      h('b', {}, SEMANA_DIAS[i]), h('span', { class: 'tr-day-n' }, String(d.getDate())),
      h('small', {}, done ? '✓ feito' : planned.length ? planned.map((t) => t.nome.split(/[—–-]/)[0].trim()).join(', ') : 'descanso'));
  }));

  // ----- destaque do dia -----
  const exerciseRows = (t) => h('ul', { class: 'tr-hero-list' }, (t.itens || []).map((it) => {
    const ex = libById.get(it.ex);
    if (!ex) return null;
    return h('li', {}, h('span', { class: 'tr-mini' }, exerciseImage(ex, 'tr-thumb')),
      h('span', { class: 'tr-hero-name' }, h('strong', {}, ex.nome), h('small', { class: 'muted' }, ex.grupo || '')),
      h('span', { class: 'tr-hero-sets' }, itemLine(it), it.ss ? h('em', {}, 'superset') : null));
  }).filter(Boolean));
  let hero;
  if (todays.length) {
    hero = h('section', { class: 'tr-hero' }, todays.map((t) => h('article', { class: 'tr-hero-card' },
      h('div', { class: 'tr-hero-head' },
        h('div', {}, h('p', { class: 'tr-hero-kicker' }, doneToday ? 'Treino de hoje · já registrado' : 'Treino de hoje'), h('h2', {}, t.nome),
          h('p', { class: 'muted' }, `${(t.itens || []).length} exercício${(t.itens || []).length === 1 ? '' : 's'} · cerca de ${estimateMin(t)} min`)),
        h('div', { class: 'tr-hero-actions' }, btn('▶ Iniciar treino', () => player(t), 'btn primary big'), btn('Editar', () => workoutForm(t), 'btn'))),
      exerciseRows(t))));
  } else {
    hero = h('section', { class: 'tr-hero' }, h('article', { class: 'tr-hero-card tr-rest' },
      h('p', { class: 'tr-hero-kicker' }, 'Hoje'), h('h2', {}, 'Dia de descanso'),
      next ? h('p', { class: 'muted' }, `Próximo: ${next.t.nome} · ${next.k === 1 ? 'amanhã' : SEMANA_LONGOS[(next.d + 1) % 7]}.`) : h('p', { class: 'muted' }, all.length ? 'Nenhum treino tem dias marcados.' : 'Crie seu primeiro treino para começar.'),
      all.length ? h('div', { class: 'tr-hero-actions' }, btn('Fazer um treino mesmo assim', () => { const t = next?.t || all[0]; player(t); }, 'btn')) : btn('Criar treino', () => workoutForm(null), 'btn primary')));
  }

  // ----- meus treinos -----
  const card = (t) => h('article', { class: 'tr-card' + ((t.dias || []).includes(todayDow) ? ' is-today' : '') },
    h('div', { class: 'tr-card-main' },
      h('h3', {}, t.nome),
      h('p', { class: 'muted small-text' }, (t.itens || []).map((it) => libById.get(it.ex)?.nome).filter(Boolean).slice(0, 4).join(', ') || 'Sem exercícios'),
      h('div', { class: 'tr-chips' }, (t.dias || []).length
        ? [6, 0, 1, 2, 3, 4, 5].filter((d) => t.dias.includes(d)).map((d) => h('span', { class: 'tr-chip' + (d === todayDow ? ' now' : '') }, DIAS[d]))
        : h('span', { class: 'muted small-text' }, 'Sem dias definidos'))),
    h('div', { class: 'tr-card-actions' },
      btn('▶ Iniciar', () => player(t), 'btn primary'), btn('Editar', () => workoutForm(t), 'btn small'), btn('Duplicar', () => { const { id, ...rest } = t; store.save('treino', { ...rest, nome: (t.nome || 'Treino') + ' (cópia)' }); toast('Treino duplicado.'); }, 'btn small ghost')));

  // ----- exercícios (busca + grupos) -----
  const groups = [...new Set(lib.map((e) => e.grupo || 'Outro'))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
  const grid = h('div', { class: 'tr-lib' });
  const search = h('input', { type: 'search', placeholder: 'Buscar exercício', 'aria-label': 'Buscar exercício', class: 'tr-search' });
  const chipsBox = h('div', { class: 'tr-groups' });
  const applyFilter = () => {
    const q = search.value.trim().toLowerCase();
    [...grid.children].forEach((el) => {
      const okG = !libGroup || el.dataset.group === libGroup;
      el.hidden = !(okG && (!q || el.dataset.name.includes(q)));
    });
    [...chipsBox.children].forEach((c) => c.classList.toggle('on', (c.dataset.g || '') === libGroup));
  };
  chipsBox.append(...['', ...groups].map((g) => h('button', { type: 'button', class: 'tr-group-chip', 'data-g': g, onclick: () => { libGroup = g; applyFilter(); } }, g || 'Todos')));
  grid.append(...lib.map((e) => h('button', { type: 'button', class: 'tr-ex', 'data-group': e.grupo || 'Outro', 'data-name': e.nome.toLowerCase(), onclick: () => exerciseForm(e) },
    exerciseImage(e, 'tr-thumb'), h('strong', {}, e.nome), h('small', { class: 'muted' }, e.grupo || ''))));
  search.addEventListener('input', applyFilter);
  applyFilter();

  mount(root,
    h('header', { class: 'page-head row-head' },
      h('div', {}, h('h1', {}, 'Treino', info('Crie treinos com exercícios, escolha os dias da semana e use o modo treino em tela cheia. Cada série fica registrada no histórico.')),
        h('p', { class: 'muted' }, weekLogs.length ? `${weekLogs.length} treino${weekLogs.length === 1 ? '' : 's'} nesta semana · ${weekSets} séries` : 'Nenhum treino registrado nesta semana.')),
      h('div', { class: 'head-actions' }, btn('Novo treino', () => workoutForm(null), 'btn primary'), btn('Novo exercício', () => exerciseForm(null), 'btn'))),
    hero,
    strip,
    h('section', { class: 'tr-section' },
      h('div', { class: 'block-head' }, h('h2', {}, 'Meus treinos'), h('span', { class: 'muted' }, String(all.length))),
      all.length ? h('div', { class: 'tr-list' }, all.map(card)) : empty('Você ainda não criou nenhum treino.', btn('Criar treino', () => workoutForm(null), 'btn primary'))),
    h('section', { class: 'tr-section' },
      h('div', { class: 'block-head' }, h('h2', {}, 'Exercícios'), h('span', { class: 'muted' }, String(lib.length))),
      lib.length
        ? [h('div', { class: 'tr-lib-tools' }, search, chipsBox), grid]
        : empty('Nenhum exercício. Adicione um com foto ou links de imagem.', btn('Novo exercício', () => exerciseForm(null), 'btn primary'))),
    historySection(() => render(root)),
  );
}

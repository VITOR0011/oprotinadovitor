import fs from 'node:fs';

const app = fs.readFileSync('public/js/app.js', 'utf8');
const css = fs.readFileSync('public/styles.css', 'utf8');

const requiredApp = [
  "'aria-valuemin': '76'",
  "'aria-valuemax': '340'",
  "Math.max(76, Math.min(340",
  "sidebar-compact",
  "sidebar-hidden",
  "sideReveal",
  "data-icon",
  "aria-label",
  "class: 'skip-link'",
];
const requiredCss = [
  '.shell.sidebar-compact .side a::before',
  '.shell.sidebar-hidden .side',
  '.shell.sidebar-hidden .side-reveal',
  '.skip-link:focus',
  '@media (min-width: 821px)',
  '@media (max-width: 820px)',
];

for (const token of requiredApp) {
  if (!app.includes(token)) throw new Error('App navigation contract missing: ' + token);
}
for (const token of requiredCss) {
  if (!css.includes(token)) throw new Error('Navigation CSS contract missing: ' + token);
}
for (const [sourceName, source] of [['app.js', app], ['styles.css', css]]) {
  for (const obsolete of ['side-toggle', 'sidebar-collapsed', 'rotinas:sidebar-collapsed']) {
    if (source.includes(obsolete)) throw new Error(sourceName + ' still contains obsolete navigation: ' + obsolete);
  }
}

console.log('Navigation states, accessible labels and skip link are present.');

const designCss = [
  '--accent: #176b4b',
  '.central-area-card:hover',
  '.central-tabs a.is-active',
  '.notebook-photo-control-group',
  '.sort-placeholder',
  '@media (prefers-reduced-motion: reduce)',
];
const sortable = fs.readFileSync('public/js/ui.js', 'utf8');
const central = fs.readFileSync('public/js/views/central.js', 'utf8');
const caderno = fs.readFileSync('public/js/views/caderno.js', 'utf8');
for (const token of designCss) {
  if (!css.includes(token)) throw new Error('Visual system contract missing: ' + token);
}
for (const token of [
  "const handle = event.target.closest('[data-drag-handle]')",
  'let bestScore = Infinity',
  'const score = dx * dx + dy * dy',
]) {
  if (!sortable.includes(token)) throw new Error('Stable handle-based sorting behavior is missing: ' + token);
}
if (sortable.includes('O cartão também pode ser arrastado')) {
  throw new Error('Sortable must not start dragging from the whole card surface.');
}
if (!central.includes('youtubeThumbnailCandidates')
  || !central.includes('maxresdefault')
  || !central.includes('sddefault')) {
  throw new Error('YouTube thumbnail quality fallbacks are missing.');
}
if (!caderno.includes('notebook-photo-control-group')) {
  throw new Error('Notebook photo controls must use grouped action surfaces.');
}
console.log('Visual system, drag affordance, YouTube fallbacks and notebook controls are present.');

for (const token of [
  '.shell.sidebar-compact .side-group > summary::after',
  'content: "+"',
  '.side-resize::after {',
  'display: none;',
  '.central-area-card {',
  'grid-template-columns: minmax(0, 1fr) auto;',
  'text-align: left;',
]) {
  if (!css.includes(token)) throw new Error('Requested UI fix missing: ' + token);
}
console.log('Compact menu expansion marker, clean resize edge and Central alignment are present.');

const auth = fs.readFileSync('public/js/auth.js', 'utf8');
const worker = fs.readFileSync('worker/index.js', 'utf8');
const assetHeaders = fs.readFileSync('public/_headers', 'utf8');
if (!worker.includes("img-src 'self' data: https:")) throw new Error('Worker CSP must permit external HTTPS exercise images.');
if (!assetHeaders.includes("img-src 'self' data: https:")) throw new Error('Static asset CSP must permit external HTTPS exercise images.');
const googleAuth = fs.readFileSync('worker/google-auth.js', 'utf8');
for (const [source, tokens] of [
  [app, ['prepareGoogleLogin', 'google.accounts.id.initialize', 'google.accounts.id.renderButton']],
  [auth, ['googleConfig', '/api/google/config', 'googleLogin', '/api/google/login']],
  [worker, ['verifyGoogleIdToken', '/api/google/config', '/api/google/login', 'GOOGLE_ALLOWED_EMAIL', 'g_nonce']],
  [googleAuth, ['RS256', 'claims.iss', 'claims.aud', 'claims.exp', 'claims.nonce', 'claims.email_verified']],
]) {
  for (const token of tokens) {
    if (!source.includes(token)) throw new Error('Google sign-in contract missing: ' + token);
  }
}
if (!worker.includes('https://accounts.google.com/gsi/client')
  || !worker.includes('https://accounts.google.com/gsi/')) {
  throw new Error('Google Identity Services origins are missing from the Worker CSP.');
}
console.log('Optional Google sign-in, nonce protection, allowlist and CSP are present.');

for (const token of [
  'function connectMenuFor(item)',
  'function linkedActivity(item)',
  'connectMenuFor(item)',
]) {
  if (!central.includes(token)) throw new Error('Central integration missing: ' + token);
}
for (const token of [
  '.central-item-actions',
  '.central-plan-connect-menu',
  '.notebook-photo-control-group .btn',
  '@media (max-width: 520px)',
]) {
  if (!css.includes(token)) throw new Error('Responsive design refinement missing: ' + token);
}
console.log('Central-to-task/study links and responsive component refinements are present.');

const treino = fs.readFileSync('public/js/views/treino.js', 'utf8');
for (const token of [
  'function externalImageUrls(ex)',
  'MAX_EXERCISE_IMAGES = 12',
  'setInterval(() =>',
  'every: Math.min(60, Math.max(2, Number(ex?.intervalo) || 5)) * 1000',
  'tr-image-rotator',
  'fotos: cleanFotos',
  'Cole um link direto para cada imagem.',
  "url.startsWith('https://')",
]) {
  if (!treino.includes(token)) throw new Error('External exercise image contract missing: ' + token);
}
for (const obsolete of [
  'Link do vídeo',
  'Ver vídeo ↗',
  'Escolher foto',
]) {
  if (treino.includes(obsolete)) throw new Error('Exercise editor still exposes local upload/video UI: ' + obsolete);
}
for (const token of ['.tr-image-rotator', 'opacity 520ms ease-in-out', '.tr-thumb-rotator', '.tr-player-rotator']) {
  if (!css.includes(token)) throw new Error('Exercise image carousel styling missing: ' + token);
}
for (const token of [
  'sortable(photoFields,',
  "dragHandle('Arrastar para reordenar imagem '",
  "'data-sort-item': ''",
  "'data-sort-id': entry.id",
  'photoItems = ids.map',
]) {
  if (!treino.includes(token)) throw new Error('Exercise image drag-reorder contract missing: ' + token);
}
for (const token of ['grid-template-columns: auto minmax(0, 1fr) auto', '.tr-photo-url-row.is-dragging']) {
  if (!css.includes(token)) throw new Error('Exercise image reorder styling missing: ' + token);
}
console.log('External exercise images, 5-second fade carousel, video removal and drag reordering are present.');

const manifest = JSON.parse(fs.readFileSync('public/manifest.webmanifest', 'utf8'));
const splashHtml = fs.readFileSync('public/index.html', 'utf8');
const appSource = fs.readFileSync('public/js/app.js', 'utf8');
const icon = fs.readFileSync('public/icon.svg', 'utf8');
for (const [path, width, height] of [['public/icon-192.png', 192, 192], ['public/icon-512.png', 512, 512]]) {
  const png = fs.readFileSync(path);
  if (png.readUInt32BE(16) !== width || png.readUInt32BE(20) !== height) {
    throw new Error('PWA icon has incorrect dimensions: ' + path);
  }
}
if (manifest.background_color !== '#102a22' || manifest.theme_color !== '#102a22') {
  throw new Error('PWA launch identity colors are missing or inconsistent.');
}
if (!splashHtml.includes('/icon.svg') && !JSON.stringify(manifest.icons).includes('/icon.svg')) {
  throw new Error('PWA launch identity missing: /icon.svg');
}
if (!splashHtml.includes('class="boot-screen"') || !appSource.includes('function loadingScreen()')) {
  throw new Error('Branded loading screen is missing from initial HTML or app boot.');
}
for (const token of ['.boot-screen', '.boot-mark', '.boot-progress', 'prefers-reduced-motion']) {
  if (!css.includes(token)) throw new Error('Loading screen styling missing: ' + token);
}
if (!icon.includes('linearGradient') || !icon.includes('path')) throw new Error('New vector app icon is missing its gradient or mark.');
console.log('PWA launch screen, vector icon, responsive styling and reduced-motion behavior are present.');


const study = fs.readFileSync('public/js/views/study.js', 'utf8');
const centralSource = fs.readFileSync('public/js/views/central.js', 'utf8');
const uiSource = fs.readFileSync('public/js/ui.js', 'utf8');
const formsSource = fs.readFileSync('public/js/forms.js', 'utf8');
const todaySource = fs.readFileSync('public/js/views/today.js', 'utf8');
for (const token of [
  'todayDate.getDay()', "['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb']",
  'const days = weekDays(start)',
]) if (!study.includes(token)) throw new Error('Study week must run Sunday through Saturday: ' + token);
if (study.includes('weekStart(new Date())') || study.includes('DIAS[i]')) throw new Error('Study week still uses Monday-first calendar labels.');
if (!centralSource.includes("url.protocol === 'file:' && !url.host && url.pathname")) throw new Error('Central must accept local file:/// links.');
if (!centralSource.includes('file:///') || !centralSource.includes('Links locais só funcionam no computador')) throw new Error('Central local-file guidance is missing.');
for (const source of [centralSource, uiSource]) {
  if (!source.includes("addEventListener('cancel', (e) => e.preventDefault())")) throw new Error('Dialogs must remain open on Escape until an explicit action.');
  if (source.includes('if (e.target === dlg) dlg.close()')) throw new Error('Dialog still closes when its backdrop is clicked.');
}
for (const source of [formsSource, todaySource]) {
  if (!source.includes('durationMinutes:')) throw new Error('Session duration must be persisted explicitly.');
}
if (!todaySource.includes('s.durationMinutes ?? s.min')) throw new Error('Session list must display the persisted duration with legacy fallback.');
console.log('Study Sunday-first week, local file links, explicit dialog dismissal and session duration persistence are present.');


const conscienceSource = fs.readFileSync('public/js/conscience.js', 'utf8');
for (const token of [
  "import { enhanceCentralConscience } from './conscience.js'",
  "if (activeRoute[0] === 'central') enhanceCentralConscience(main)",
]) {
  if (!app.includes(token)) throw new Error('Conscience exam navigation integration is missing: ' + token);
}
for (const token of [
  "rotinas:exame-consciencia:v1",
  'lastConfessionDate',
  'Preparar a Confissão',
  'Antes da Missa',
  'function renderMass(root, data, openDaily, openConfession)',
  'matéria grave',
  'consentimento',
  'Mandamentos da Igreja',
  'Não tenho certeza',
  'localStorage.setItem(STORAGE_KEY',
  'Não são enviados à conta, à sincronização ou ao backup',
]) {
  if (!conscienceSource.includes(token)) throw new Error('Conscience exam feature missing: ' + token);
}
if (conscienceSource.includes('fetch(') || conscienceSource.includes('store.save(') || conscienceSource.includes('/api/sync')) {
  throw new Error('Conscience exam data must remain local and must not be synchronized.');
}
if (!conscienceSource.includes("params.get('area') !== 'espiritual'") || !conscienceSource.includes("tab=conscience")) {
  throw new Error('Conscience exam must be available as a tab only in the Spiritual Central area.');
}
console.log('Private local conscience exam, discernment criteria, confession preparation and Spiritual tab are present.');

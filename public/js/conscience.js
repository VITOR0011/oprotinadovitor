import { h, mount, toast, info } from './ui.js';

const STORAGE_KEY = 'rotinas:exame-consciencia:v1';

const QUESTIONS = [
  {
    id: 'god', title: '1º Mandamento — Amar a Deus sobre todas as coisas',
    intro: 'Minha relação com Deus, a fé e a esperança.',
    items: [
      ['god-priority', 'Coloquei deliberadamente alguma coisa, pessoa ou ambição acima de Deus?'],
      ['god-faith', 'Rejeitei conscientemente uma verdade da fé ou alimentei desprezo por Deus e pela Igreja?'],
      ['god-prayer', 'Negligenciei voluntariamente a oração e meus deveres para com Deus, sem motivo justo?'],
      ['god-superstition', 'Procurei deliberadamente práticas de superstição, adivinhação ou ocultismo?'],
    ],
  },
  {
    id: 'name', title: '2º Mandamento — Não tomar o santo nome de Deus em vão',
    intro: 'Respeito pelo nome de Deus, pelos santos e pelas coisas sagradas.',
    items: [
      ['name-sacred', 'Usei o nome de Deus, de Jesus, de Maria ou dos santos de modo irreverente?'],
      ['name-oath', 'Jurei falsamente, fiz uma promessa séria sem intenção de cumpri-la ou usei o sagrado para enganar?'],
    ],
  },
  {
    id: 'sunday', title: '3º Mandamento — Santificar domingos e festas',
    intro: 'Participação na Missa e santificação do domingo.',
    items: [
      ['sunday-mass', 'Faltei deliberadamente à Missa de domingo ou de preceito, sem motivo sério?'],
      ['sunday-obligation', 'Impedí injustamente outra pessoa de cumprir um dever religioso ou negligenciei gravemente a santificação do domingo?'],
      ['sunday-communion', 'Aproximei-me da Comunhão consciente de pecado mortal ainda não confessado?'],
    ],
  },
  {
    id: 'family', title: '4º Mandamento — Honrar pai e mãe',
    intro: 'Respeito, obediência justa, gratidão e deveres familiares.',
    items: [
      ['family-respect', 'Faltei gravemente ao respeito ou à caridade com meus pais ou familiares?'],
      ['family-obedience', 'Desobedeci deliberadamente a uma orientação justa dos meus pais ou a um dever importante?'],
      ['family-care', 'Deixei de ajudar alguém da família quando tinha obrigação e condições reais de fazê-lo?'],
    ],
  },
  {
    id: 'life', title: '5º Mandamento — Não matar',
    intro: 'Respeito à vida, à dignidade e à integridade do próximo.',
    items: [
      ['life-harm', 'Causei intencionalmente dano sério a alguém por palavras ou ações?'],
      ['life-hatred', 'Alimentei voluntariamente ódio, desejo de vingança ou recusa persistente de perdoar?'],
      ['life-charity', 'Fui indiferente diante de uma necessidade grave do próximo quando podia ajudar sem um risco desproporcional?'],
      ['life-scandal', 'Dei deliberadamente mau exemplo ou conduzi alguém a uma escolha gravemente errada?'],
    ],
  },
  {
    id: 'chastity', title: '6º e 9º Mandamentos — Viver a castidade',
    intro: 'Examine as escolhas com serenidade. Tentação, pensamento involuntário, sensação, sonho ou conteúdo que apareceu sem sua escolha não significam, por si só, consentimento.',
    items: [
      ['chastity-thought', 'Escolhi alimentar deliberadamente pensamentos, imagens ou desejos contrários à castidade?'],
      ['chastity-action', 'Escolhi livremente palavras, conteúdos ou comportamentos contrários à castidade?'],
      ['chastity-respect', 'Desrespeitei a dignidade de alguém, tratando-o como objeto ou ultrapassando limites que deveria respeitar?'],
    ],
  },
  {
    id: 'justice', title: '7º e 10º Mandamentos — Não furtar nem cobiçar',
    intro: 'Honestidade, justiça, respeito aos bens e ao trabalho alheio.',
    items: [
      ['justice-steal', 'Peguei, retive ou danifiquei injustamente algo que pertence a outra pessoa?'],
      ['justice-school', 'Trapaceei, colei, plagiei ou obtive uma vantagem injusta por meio de mentira ou fraude?'],
      ['justice-envy', 'Alimentei inveja a ponto de desejar injustamente o mal ou a perda de alguém?'],
      ['justice-repair', 'Causei um prejuízo que posso reparar e estou evitando fazê-lo sem motivo justo?'],
    ],
  },
  {
    id: 'truth', title: '8º Mandamento — Não levantar falso testemunho',
    intro: 'Verdade, reputação do próximo e responsabilidade pelas palavras.',
    items: [
      ['truth-lie', 'Menti deliberadamente em assunto importante ou enganei alguém para obter vantagem?'],
      ['truth-gossip', 'Caluniei, difamei ou espalhei informações prejudiciais sem razão justa?'],
      ['truth-repair', 'Prejudiquei a reputação de alguém e deixei de corrigir ou reparar o dano quando era possível?'],
    ],
  },
  {
    id: 'state', title: 'Deveres do meu estado e omissões',
    intro: 'Estudo, tempo, vícios e o bem que deixei de fazer. Nem tudo aqui é grave, mas ajuda a crescer.',
    items: [
      ['state-study', 'Negligenciei por preguiça os estudos ou as obrigações que assumi?'],
      ['state-time', 'Desperdicei muito tempo (redes, jogos, vídeos) deixando de fazer o que devia?'],
      ['state-omission', 'Deixei de fazer um bem que podia e devia (ajudar, visitar, perdoar, pedir perdão)?'],
      ['state-vice', 'Cedi a excessos (comida, bebida, telas) que me afastam de Deus ou dos outros?'],
      ['state-occasion', 'Não evitei pessoas, lugares, sites ou redes que me levam ao pecado?'],
      ['state-pride', 'Fui soberbo, vaidoso ou teimoso, buscando só o meu brilho?'],
      ['state-defect', 'Deixei de lutar contra um defeito que já conheço bem?'],
    ],
  },
  {
    id: 'church', title: 'Mandamentos da Igreja',
    intro: 'Deveres comuns dos fiéis, observados conforme a idade, as condições pessoais e as normas da Igreja.',
    items: [
      ['church-confession', 'Deixei de procurar a Confissão quando tinha consciência de pecado grave ou escondi deliberadamente um pecado na Confissão?'],
      ['church-penance', 'Negligenciei os dias e práticas de penitência prescritos pela Igreja, sem motivo justo?'],
      ['church-support', 'Deixei deliberadamente de contribuir para as necessidades da Igreja conforme minhas possibilidades?'],
    ],
  },
];

const QUESTION_INDEX = new Map();
for (const category of QUESTIONS) {
  for (const [id, prompt] of category.items) QUESTION_INDEX.set(id, { category: category.title, prompt });
}

const STATUS_OPTIONS = [
  ['', 'Escolha uma resposta'],
  ['nao', 'Não'],
  ['sim', 'Sim'],
  ['duvida', 'Não tenho certeza'],
  ['na', 'Não se aplica'],
];
const CRITERIA_OPTIONS = [
  ['', 'Ainda não avaliei'],
  ['sim', 'Sim'],
  ['nao', 'Não'],
  ['duvida', 'Não sei / tenho dúvida'],
];
const optionNodes = (items) => items.map(([value, label]) => h('option', { value }, label));

function todayKey() {
  const now = new Date();
  return [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('-');
}
function readData() {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
    return parsed && typeof parsed === 'object' && parsed.version === 1
      ? { version: 1, entries: parsed.entries && typeof parsed.entries === 'object' ? parsed.entries : {}, lastConfessionDate: parsed.lastConfessionDate || '', confessionNote: parsed.confessionNote || '' }
      : { version: 1, entries: {}, lastConfessionDate: '', confessionNote: '' };
  } catch {
    return { version: 1, entries: {}, lastConfessionDate: '', confessionNote: '' };
  }
}
function writeData(data) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    return true;
  } catch {
    toast('Não foi possível salvar neste navegador. Verifique o espaço disponível ou as permissões de armazenamento.');
    return false;
  }
}
function dateLabel(value) {
  if (!value) return 'Não informada';
  const date = new Date(value + 'T12:00:00');
  return Number.isNaN(date.getTime()) ? value : new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'long', year: 'numeric' }).format(date);
}
function flaggedAnswers(entry) {
  return Object.entries(entry?.answers || {}).filter(([, answer]) =>
    ['sim', 'duvida'].includes(answer?.status) && answer?.include !== false,
  );
}
function selectedCriteria(answer) {
  return answer?.grave === 'sim' && answer?.knowledge === 'sim' && answer?.consent === 'sim';
}
function segmented(value, label, options, onChange, className = '') {
  const box = h('div', { class: 'ec-seg ' + className, role: 'group', 'aria-label': label });
  const paint = (v) => [...box.children].forEach((b) => { const on = b.dataset.v === v; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
  options.filter(([v]) => v !== '').forEach(([v, text]) => {
    const b = h('button', { type: 'button', 'data-v': v, 'data-k': v }, text);
    b.addEventListener('click', () => { const next = box.dataset.cur === v ? '' : v; box.dataset.cur = next; paint(next); onChange(next); });
    box.append(b);
  });
  box.dataset.cur = value || ''; paint(value || '');
  return box;
}
const STATUS_SHORT = [['nao', 'Não'], ['sim', 'Sim'], ['duvida', 'Dúvida'], ['na', 'N/A']];
const CRIT_SHORT = [['sim', 'Sim'], ['nao', 'Não'], ['duvida', 'Não sei']];
function makeSelect(value, label, options, onChange, className = '') {
  const select = h('select', { class: className, value: value || '', 'aria-label': label }, optionNodes(options));
  select.addEventListener('change', () => onChange(select.value));
  return select;
}
function injectStyles() {
  if (document.getElementById('conscience-exam-styles')) return;
  const style = h('style', { id: 'conscience-exam-styles' });
  style.textContent = `
    .ec-page { display:grid; gap:18px; max-width:1040px; margin:0 auto; }
    .ec-intro { display:grid; gap:8px; padding:18px 20px; border:1px solid var(--line); border-radius:16px; background:var(--surface); }
    .ec-intro p { margin:0; line-height:1.55; }
    .ec-private-note { color:var(--ink-2); font-size:.86rem; }
    .ec-mode-tabs { display:flex; flex-wrap:wrap; gap:8px; border-bottom:1px solid var(--line); padding-bottom:10px; }
    .ec-mode-tabs button { border:1px solid var(--line); border-radius:999px; background:transparent; color:var(--ink); padding:9px 14px; font:inherit; cursor:pointer; }
    .ec-mode-tabs button[aria-pressed="true"] { background:var(--paper); border-color:var(--c-espiritual); color:var(--c-espiritual); font-weight:650; }
    .ec-content { display:grid; gap:14px; min-width:0; }
    .ec-row { display:flex; align-items:center; justify-content:space-between; gap:14px; flex-wrap:wrap; }
    .ec-row h2, .ec-row h3 { margin:0; }
    .ec-date { width:auto; min-width:170px; }
    .ec-summary, .ec-guidance { padding:14px 16px; border:1px solid var(--line); border-radius:14px; background:var(--surface); line-height:1.55; }
    .ec-summary p, .ec-guidance p { margin:4px 0; }
    .ec-categories { display:grid; gap:9px; }
    .ec-category { border:1px solid var(--line); border-radius:14px; background:var(--surface); overflow:hidden; }
    .ec-category > summary { cursor:pointer; list-style:none; display:flex; align-items:center; justify-content:space-between; gap:12px; padding:15px 16px; font-weight:650; }
    .ec-category > summary::-webkit-details-marker { display:none; }
    .ec-category > summary::after { content:'＋'; color:var(--ink-2); font-weight:400; }
    .ec-category[open] > summary::after { content:'−'; }
    .ec-category-intro { margin:0; padding:0 16px 12px; color:var(--ink-2); font-size:.9rem; line-height:1.5; }
    .ec-category-body { display:grid; gap:0; border-top:1px solid var(--line); }
    .ec-question { display:grid; gap:9px; padding:15px 16px; border-bottom:1px solid var(--line); }
    .ec-question:last-child { border-bottom:0; }
    .ec-question-main { display:grid; grid-template-columns:minmax(0,1fr) minmax(170px,220px); gap:14px; align-items:center; }
    .ec-question-text { line-height:1.45; }
    .ec-question select, .ec-date, .ec-question input, .ec-question textarea, .ec-confession textarea, .ec-confession input { max-width:100%; }
    .ec-detail { display:grid; gap:10px; padding:13px; border-radius:12px; background:var(--paper); }
    .ec-detail[hidden] { display:none; }
    .ec-detail-title { margin:0; font-size:.9rem; font-weight:650; }
    .ec-criteria { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:9px; }
    .ec-field { display:grid; gap:6px; min-width:0; font-size:.86rem; }
    .ec-field > span { line-height:1.4; }
    .ec-field input, .ec-field select, .ec-field textarea { width:100%; min-width:0; box-sizing:border-box; }
    .ec-detail input[type="number"] { max-width:170px; }
    .ec-resolution { display:grid; gap:8px; }
    .ec-resolution textarea, .ec-confession textarea { width:100%; box-sizing:border-box; }
    .ec-actions { display:flex; flex-wrap:wrap; gap:8px; align-items:center; }
    .ec-small { color:var(--ink-2); font-size:.85rem; line-height:1.5; }
    .ec-record { display:grid; gap:8px; padding:14px 16px; border:1px solid var(--line); border-radius:13px; background:var(--surface); }
    .ec-record h3, .ec-record p { margin:0; }
    .ec-record-list { display:grid; gap:9px; }
    .ec-flag { display:flex; align-items:center; gap:8px; font-size:.86rem; }
    .ec-confession { display:grid; gap:12px; }
    .ec-confession-list { display:grid; gap:9px; }
    .ec-item-meta { color:var(--ink-2); font-size:.84rem; line-height:1.5; }
    .ec-muted { color:var(--ink-2); }
    @media (max-width:720px) {
      .ec-question-main { grid-template-columns:1fr; gap:8px; }
      .ec-criteria { grid-template-columns:1fr; }
      .ec-intro { padding:15px; }
      .ec-category > summary { padding:14px; }
      .ec-question { padding:14px; }
    }
  `;
  document.head.append(style);
}

function createQuestion(category, question, entry, data, onChangeSummary) {
  const [id, prompt] = question;
  const current = entry.answers[id] || {};
  const status = segmented(current.status, prompt, STATUS_SHORT, (value) => {
    current.status = value;
    current.include = ['sim', 'duvida'].includes(value);
    updateDetail();
    persist();
    onChangeSummary();
  }, 'ec-status');
  const detail = h('div', { class: 'ec-detail', hidden: !['sim', 'duvida'].includes(current.status) });
  const uncertainty = h('p', { class: 'ec-small', hidden: current.status !== 'duvida' },
    'Marque este ponto para conversar com serenidade com o sacerdote, sem tentar forçar uma conclusão.',
  );
  const include = h('input', { type: 'checkbox', checked: current.include !== false });
  const includeLabel = h('label', { class: 'ec-flag' }, include, h('span', {}, 'Levar para discernir na Confissão'));
  include.addEventListener('change', () => {
    current.include = include.checked;
    persist();
    onChangeSummary();
  });
  function criteriaField(key, label) {
    const select = segmented(current[key], label, CRIT_SHORT, (value) => {
      current[key] = value;
      persist();
      updateAssessment();
      onChangeSummary();
    });
    return h('div', { class: 'ec-field' }, h('span', {}, label), select);
  }
  const detailTitle = h('p', { class: 'ec-detail-title', hidden: current.status !== 'sim' }, 'Para examinar as três condições ensinadas pela Igreja:');
  const criteria = h('div', { class: 'ec-criteria', hidden: current.status !== 'sim' },
    criteriaField('grave', '1. A matéria era grave?'),
    criteriaField('knowledge', '2. Eu sabia plenamente que era gravemente errado?'),
    criteriaField('consent', '3. Escolhi livre e deliberadamente?'),
  );
  const assessment = h('p', { class: 'ec-small', role: 'status', hidden: current.status !== 'sim' });
  const frequency = h('input', { type: 'number', min: 1, max: 9999, step: 1, value: current.frequency || '', placeholder: 'Ex.: 1, 3, várias', inputmode: 'numeric' });
  frequency.addEventListener('input', () => {
    current.frequency = frequency.value;
    persist();
  });
  const note = h('textarea', { rows: 2, maxlength: 500, placeholder: 'Circunstância breve, se ajudar a lembrar (opcional).', value: current.note || '' });
  note.addEventListener('input', () => {
    current.note = note.value;
    persist();
  });
  detail.append(
    detailTitle,
    criteria,
    assessment,
    h('label', { class: 'ec-field' }, h('span', {}, 'Número aproximado de vezes (opcional)'), frequency),
    h('label', { class: 'ec-field' }, h('span', {}, 'Lembrete breve (opcional)'), note),
    includeLabel,
  );
  function updateAssessment() {
    const marked = [current.grave, current.knowledge, current.consent];
    if (marked.every((value) => value === 'sim')) {
      assessment.textContent = 'Você marcou “sim” nos três critérios. Leve a situação ao sacerdote e, se está consciente de pecado mortal, procure a Confissão antes de comungar. Isto não é um veredito automático.';
    } else if (marked.some((value) => value === 'nao')) {
      assessment.textContent = 'Pelo que você marcou, pelo menos uma condição não parece presente. A ferramenta não substitui a orientação de um confessor.';
    } else {
      assessment.textContent = 'Ainda não há elementos para avaliar os três critérios. Se houver dúvida, anote e converse com o sacerdote.';
    }
  }
  function updateDetail() {
    detail.hidden = !['sim', 'duvida'].includes(current.status);
    detailTitle.hidden = current.status !== 'sim';
    criteria.hidden = current.status !== 'sim';
    assessment.hidden = current.status !== 'sim';
    uncertainty.hidden = current.status !== 'duvida';
    includeLabel.hidden = !['sim', 'duvida'].includes(current.status);
    if (current.status !== 'sim' && current.status !== 'duvida') {
      current.include = current.status === 'sim' || current.status === 'duvida';
    }
    if (current.status === 'sim') updateAssessment();
  }
  function persist() {
    entry.answers[id] = current;
    writeData(data);
  }
  updateDetail();
  return h('article', { class: 'ec-question' },
    h('div', { class: 'ec-question-main' }, h('div', { class: 'ec-question-text' }, prompt), status),
    uncertainty,
    detail,
  );
}

function enhanceCentralConscience(root) {
  const params = new URLSearchParams(location.hash.split('?')[1] || '');
  if (params.get('area') !== 'espiritual') return;
  const nav = root.querySelector('.central-tabs');
  const body = root.querySelector('.central-workspace-body');
  if (!nav || !body) return;
  let tab = nav.querySelector('a[data-conscience-tab]');
  if (!tab) {
    tab = h('a', { href: '#/central?area=espiritual&tab=conscience', 'data-conscience-tab': '', class: '' }, 'Exame de consciência');
    nav.append(tab);
  }
  const isSelected = params.get('tab') === 'conscience';
  tab.classList.toggle('is-active', isSelected);
  if (!isSelected) return;
  nav.querySelectorAll('a').forEach((item) => {
    if (item !== tab) item.classList.remove('is-active');
  });
  injectStyles();
  renderExam(body);
}

function renderExam(root) {
  const data = readData();
  let mode = 'daily';
  let selectedDate = todayKey();
  const page = h('section', { class: 'ec-page' });
  const content = h('div', { class: 'ec-content' });
  const modeTabs = h('nav', { class: 'ec-mode-tabs', 'aria-label': 'Etapas do exame de consciência' });
  const modeDefinitions = [
    ['daily', 'Exame diário'],
    ['mass', 'Antes da Missa'],
    ['confession', 'Preparar Confissão'],
    ['history', 'Histórico'],
  ];
  const modeButtons = new Map();
  const renderMode = () => {
    for (const [id, button] of modeButtons) button.setAttribute('aria-pressed', String(mode === id));
    if (mode === 'daily') renderDaily(content, data, selectedDate, (nextDate) => { selectedDate = nextDate; renderMode(); });
    else if (mode === 'mass') renderMass(content, data, () => { mode = 'daily'; renderMode(); }, () => { mode = 'confession'; renderMode(); });
    else if (mode === 'confession') renderConfession(content, data);
    else renderHistory(content, data, (date) => { selectedDate = date; mode = 'daily'; renderMode(); });
  };
  for (const [id, label] of modeDefinitions) {
    const button = h('button', { type: 'button', 'aria-pressed': String(mode === id) }, label);
    button.addEventListener('click', () => { mode = id; renderMode(); });
    modeTabs.append(button);
    modeButtons.set(id, button);
  }
  mount(page,
    h('header', { class: 'central-tab-heading' },
      h('div', {}, h('h2', {}, 'Exame de consciência', info('Um auxílio para formar a consciência, rever o dia e preparar uma boa Confissão. Não substitui o Catecismo nem o acompanhamento de um sacerdote.'))),
    ),
    h('div', { class: 'ec-intro' },
      h('p', {}, 'Examine-se diante de Deus com verdade, confiança e serenidade. O objetivo não é encontrar uma nota ou alimentar medo, mas reconhecer o que precisa de conversão e acolher a misericórdia de Cristo.'),
      h('p', { class: 'ec-private-note' }, 'Privacidade: os registros ficam somente neste navegador e neste aparelho. Não são enviados à conta, à sincronização ou ao backup do Rotinas. Quem tiver acesso a este perfil do navegador poderá vê-los.'),
    ),
    modeTabs,
    content,
  );
  root.replaceChildren(page);
  renderMode();
}

function renderDaily(root, data, date, onDateChange) {
  const entry = data.entries[date] ||= { answers: {}, resolution: '', completedAt: 0 };
  entry.answers ||= {};
  const summary = h('div', { class: 'ec-summary', role: 'status' });
  const guidance = h('div', { class: 'ec-guidance', hidden: true });
  const categories = h('div', { class: 'ec-categories' });
  const badges = [];
  const answered = (category) => category.items.filter(([id]) => entry.answers[id]?.status).length;
  const total = QUESTIONS.reduce((n, c) => n + c.items.length, 0);
  const progress = h('div', { class: 'ec-progress' }, h('i'));
  const progressText = h('p', { class: 'ec-small' });
  function updateBadges() {
    badges.forEach(([badge, category]) => { const n = answered(category); badge.textContent = `${n}/${category.items.length}`; badge.classList.toggle('full', n === category.items.length); });
    const all = QUESTIONS.reduce((n, c) => n + answered(c), 0);
    progress.firstChild.style.width = Math.round(all / total * 100) + '%';
    progressText.textContent = `${all} de ${total} perguntas respondidas`;
  }
  const fillNo = h('button', { type: 'button', class: 'btn small', onclick: () => {
    for (const c of QUESTIONS) for (const [id] of c.items) if (!entry.answers[id]?.status) entry.answers[id] = { status: 'nao', include: false };
    writeData(data); onDateChange(date);
  } }, 'Responder “Não” ao que falta');
  function updateSummary() {
    updateBadges();
    const flagged = flaggedAnswers(entry);
    const allThree = flagged.filter(([, answer]) => answer.status === 'sim' && selectedCriteria(answer)).length;
    summary.replaceChildren(
      h('p', {}, flagged.length
        ? flagged.length + (flagged.length === 1 ? ' ponto sinalizado para discernimento.' : ' pontos sinalizados para discernimento.')
        : 'Nenhum ponto foi sinalizado para discernimento até agora.'),
      h('p', { class: 'ec-small' }, allThree
        ? allThree + (allThree === 1 ? ' situação com as três condições marcadas como presentes. Converse com o sacerdote.' : ' situações com as três condições marcadas como presentes. Converse com o sacerdote.')
        : 'Não há uma pontuação nem um diagnóstico automático de pecado mortal.'),
    );
    guidance.hidden = allThree === 0;
    if (allThree) guidance.replaceChildren(
      h('p', {}, 'A matéria grave, o pleno conhecimento e o consentimento deliberado precisam estar presentes juntos para que haja pecado mortal. Como você marcou os três critérios em pelo menos uma situação, procure orientação do sacerdote e a Confissão antes de receber a Comunhão, caso esteja consciente de pecado mortal.'),
    );
  }
  for (const category of QUESTIONS) {
    const details = h('details', { class: 'ec-category', open: category.id === 'god' });
    details.append(
      h('summary', {}, category.title, (() => { const b = h('span', { class: 'ec-badge' }); badges.push([b, category]); return b; })()),
      h('p', { class: 'ec-category-intro' }, category.intro),
      h('div', { class: 'ec-category-body' }, category.items.map((question) => createQuestion(category, question, entry, data, updateSummary))),
    );
    categories.append(details);
  }
  const dateInput = h('input', { class: 'ec-date', type: 'date', value: date, max: todayKey(), 'aria-label': 'Data do exame' });
  dateInput.addEventListener('change', () => {
    if (dateInput.value && dateInput.value <= todayKey()) onDateChange(dateInput.value);
  });
  const resolution = h('textarea', { rows: 3, maxlength: 600, placeholder: 'Ex.: pedir perdão, reparar uma injustiça, evitar uma ocasião de pecado ou dedicar alguns minutos à oração.', value: entry.resolution || '' });
  resolution.addEventListener('input', () => {
    entry.resolution = resolution.value;
    writeData(data);
  });
  const completed = h('p', { class: 'ec-small', role: 'status' }, entry.completedAt ? 'Exame marcado como concluído em ' + new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' }).format(entry.completedAt) + '.' : 'As respostas são salvas automaticamente neste aparelho.');
  const finish = h('button', { type: 'button', class: 'btn primary', onclick: () => {
    entry.completedAt = Date.now();
    writeData(data);
    completed.textContent = 'Exame marcado como concluído em ' + new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' }).format(entry.completedAt) + '.';
    toast('Exame salvo neste aparelho.');
  } }, 'Concluir exame');
  updateSummary();
  mount(root,
    h('div', { class: 'ec-row' }, h('h2', {}, 'Revisar o dia'), h('label', { class: 'ec-field' }, h('span', {}, 'Data'), dateInput)),
    h('p', { class: 'ec-small' }, 'Leia cada pergunta e escolha “Não”, “Sim”, “Não tenho certeza” ou “Não se aplica”. Ao marcar “Sim”, reflita também sobre as três condições do pecado mortal. Você não precisa registrar detalhes íntimos.'),
    summary,
    h('div', { class: 'ec-progress-row' }, progress, progressText, fillNo),
    guidance,
    categories,
    h('section', { class: 'ec-resolution' },
      h('label', { class: 'ec-field' }, h('span', {}, 'Uma resolução concreta para amanhã'), resolution),
      h('p', { class: 'ec-small' }, 'Uma decisão pequena e possível pode ajudar mais do que uma promessa vaga.'),
    ),
    h('div', { class: 'ec-actions' }, finish, completed),
    h('p', { class: 'ec-small' }, 'Oração final: “Senhor Jesus, dai-me a graça de reconhecer meus pecados, arrepender-me sinceramente, reparar o mal que fiz e confiar sempre na vossa misericórdia. Amém.”'),
  );
}

function renderMass(root, data, openDaily, openConfession) {
  const flaggedSinceConfession = [];
  for (const [day, record] of Object.entries(data.entries).sort(([a], [b]) => a.localeCompare(b))) {
    if (data.lastConfessionDate && day <= data.lastConfessionDate) continue;
    for (const [id, answer] of flaggedAnswers(record)) {
      const item = QUESTION_INDEX.get(id);
      if (item) flaggedSinceConfession.push({ day, id, answer, ...item });
    }
  }
  const choice = h('select', { 'aria-label': 'Minha consciência antes da Missa' }, optionNodes([
    ['', 'Selecione uma opção'],
    ['nao', 'Não tenho consciência de pecado mortal não confessado'],
    ['sim', 'Tenho consciência clara de pecado mortal não confessado'],
    ['duvida', 'Tenho uma dúvida séria sobre uma situação concreta'],
  ]));
  const answer = h('div', { class: 'ec-guidance', hidden: true, role: 'status' });
  choice.addEventListener('change', () => {
    answer.hidden = !choice.value;
    if (choice.value === 'sim') {
      answer.replaceChildren(
        h('p', {}, 'Se você tem consciência clara de pecado mortal ainda não confessado, a orientação da Igreja é procurar a Confissão sacramental antes de receber a Comunhão. Você pode participar da Missa, rezar e fazer uma comunhão espiritual.'),
        h('p', {}, 'Não esconda deliberadamente nenhum pecado mortal na Confissão. Procure confessar com simplicidade e confiança na misericórdia de Deus.'),
      );
    } else if (choice.value === 'duvida') {
      answer.replaceChildren(
        h('p', {}, 'Não transforme uma dúvida em certeza nem tente resolver tudo por uma pontuação. Considere os fatos, a gravidade, o conhecimento e a liberdade envolvidos. Converse com o sacerdote ou confessor; se a dúvida for concreta e não puder esclarecê-la antes da Comunhão, a atitude prudente é aguardar e pedir orientação.'),
      );
    } else if (choice.value === 'nao') {
      answer.replaceChildren(
        h('p', {}, 'Continue a preparação com recolhimento, arrependimento sincero e desejo de viver em amizade com Deus. A Confissão frequente também é recomendável para os pecados veniais, mas não é necessário confessar-se antes de cada Missa.'),
      );
    }
  });
  const recent = h('div', { class: 'ec-record-list' });
  if (flaggedSinceConfession.length) {
    const groups = new Map();
    for (const item of flaggedSinceConfession) {
      if (!groups.has(item.id)) groups.set(item.id, []);
      groups.get(item.id).push(item);
    }
    recent.replaceChildren(...[...groups.values()].map((records) => h('article', { class: 'ec-record' },
      h('strong', {}, records[0].category),
      h('p', {}, records[0].prompt),
      h('p', { class: 'ec-item-meta' }, 'Marcado em: ' + records.map((item) => dateLabel(item.day)).join('; ')),
    )));
  } else {
    recent.append(h('p', { class: 'ec-small' }, 'Nenhum ponto está sinalizado no histórico depois da data da última Confissão. Isso não substitui um exame sincero.'));
  }
  mount(root,
    h('div', { class: 'ec-row' }, h('h2', {}, 'Preparar o coração para a Eucaristia')),
    h('div', { class: 'ec-guidance' },
      h('p', {}, 'Antes da Missa, faça um breve exame com sinceridade e paz. O aplicativo é apenas um auxílio de memória e formação da consciência: não consegue julgar sua culpa nem declarar seu estado de graça.'),
      h('p', {}, 'Para pecado mortal, a Igreja ensina três condições simultâneas: matéria grave, pleno conhecimento e consentimento deliberado. Tentações, pensamentos involuntários e sentimentos que surgem sem escolha não equivalem, por si, a consentimento.'),
      h('p', {}, 'A Comunhão exige estar em estado de graça. Quem tem consciência de pecado mortal deve procurar a Confissão sacramental antes de comungar (Catecismo, 1385 e 1457).'),
    ),
    h('label', { class: 'ec-field' }, h('span', {}, 'Ao examinar minha consciência, reconheço:'), choice),
    answer,
    h('section', { class: 'ec-confession' },
      h('div', { class: 'ec-row' }, h('h3', {}, 'Pontos sinalizados desde a última Confissão'), h('span', { class: 'ec-item-meta' }, String(flaggedSinceConfession.length))),
      recent,
    ),
    h('div', { class: 'ec-actions' },
      h('button', { type: 'button', class: 'btn primary', onclick: openDaily }, 'Fazer exame completo'),
      h('button', { type: 'button', class: 'btn', onclick: openConfession }, 'Preparar Confissão'),
    ),
    h('p', { class: 'ec-small' }, 'A Missa continua sendo um encontro com Cristo mesmo quando, por prudência, você não recebe a Comunhão. Você pode participar plenamente da celebração e unir-se a Ele em oração.'),
  );
}

function renderConfession(root, data) {
  const date = h('input', { class: 'ec-date', type: 'date', value: data.lastConfessionDate || '' });
  const note = h('textarea', { rows: 4, maxlength: 1800, placeholder: 'Anotações pessoais para não esquecer algo importante. Escreva apenas o necessário.', value: data.confessionNote || '' });
  const list = h('div', { class: 'ec-confession-list' });
  const count = h('p', { class: 'ec-small', role: 'status' });
  function collect() {
    const found = [];
    for (const [day, entry] of Object.entries(data.entries).sort(([a], [b]) => a.localeCompare(b))) {
      if (data.lastConfessionDate && day <= data.lastConfessionDate) continue;
      for (const [id, answer] of flaggedAnswers(entry)) {
        const info = QUESTION_INDEX.get(id);
        if (info) found.push({ day, id, answer, ...info });
      }
    }
    return found;
  }
  function paint() {
    const found = collect();
    count.textContent = found.length
      ? found.length + (found.length === 1 ? ' registro marcado para rever.' : ' registros marcados para rever.')
      : 'Nenhum registro marcado no período. Você também pode fazer um exame completo agora.';
    const byQuestion = new Map();
    for (const item of found) {
      if (!byQuestion.has(item.id)) byQuestion.set(item.id, []);
      byQuestion.get(item.id).push(item);
    }
    list.replaceChildren(...[...byQuestion.values()].map((records) => {
      const first = records[0];
      return h('article', { class: 'ec-record' },
        h('strong', {}, first.category),
        h('p', {}, first.prompt),
        h('p', { class: 'ec-item-meta' }, 'Datas registradas: ' + records.map((item) => dateLabel(item.day)).join('; ')),
        ...records.map((item) => item.answer.frequency || item.answer.note
          ? h('p', { class: 'ec-item-meta' }, dateLabel(item.day) + ': ' + [item.answer.frequency ? 'vezes aproximadas: ' + item.answer.frequency : '', item.answer.note || ''].filter(Boolean).join(' · '))
          : null),
      );
    }));
  }
  date.addEventListener('change', () => {
    data.lastConfessionDate = date.value;
    writeData(data);
    paint();
  });
  note.addEventListener('input', () => {
    data.confessionNote = note.value;
    writeData(data);
  });
  const copy = h('button', { type: 'button', class: 'btn primary', onclick: async () => {
    const found = collect();
    const lines = [
      'PREPARAÇÃO PARA A CONFISSÃO',
      'Última Confissão: ' + dateLabel(data.lastConfessionDate),
      '',
    ];
    const grouped = new Map();
    for (const item of found) {
      if (!grouped.has(item.id)) grouped.set(item.id, []);
      grouped.get(item.id).push(item);
    }
    for (const records of grouped.values()) {
      const first = records[0];
      lines.push(first.category, '- ' + first.prompt, '  Datas: ' + records.map((item) => dateLabel(item.day)).join('; '));
      for (const item of records) {
        if (item.answer.frequency) lines.push('  Vezes aproximadas informadas: ' + item.answer.frequency);
        if (item.answer.note) lines.push('  Lembrete: ' + item.answer.note);
      }
      lines.push('');
    }
    if (data.confessionNote.trim()) lines.push('ANOTAÇÕES PESSOAIS', data.confessionNote.trim(), '');
    lines.push('Levar dúvidas ao sacerdote. Este resumo é apenas um auxílio de memória, não um veredito moral.');
    const text = lines.join('\n');
    try {
      await navigator.clipboard.writeText(text);
      toast('Resumo copiado.');
    } catch {
      const temporary = h('textarea', { value: text, 'aria-label': 'Resumo para copiar' });
      document.body.append(temporary);
      temporary.select();
      const copied = document.execCommand('copy');
      temporary.remove();
      toast(copied ? 'Resumo copiado.' : 'Não foi possível copiar automaticamente.');
    }
  } }, 'Copiar resumo para a Confissão');
  paint();
  mount(root,
    h('div', { class: 'ec-row' }, h('h2', {}, 'Preparar a Confissão')),
    h('div', { class: 'ec-guidance' },
      h('p', {}, 'Informe a data da última Confissão. A lista reúne os pontos que você marcou como “Sim” ou “Não tenho certeza” depois dessa data. Confira cada item com honestidade; o registro não decide por você o que é pecado mortal.'),
      h('p', {}, 'Ao confessar pecados mortais, procure indicar a espécie (o que aconteceu) e o número aproximado de vezes, além de circunstâncias relevantes. Não é preciso fazer uma narrativa longa nem acrescentar detalhes desnecessários.'),
    ),
    h('label', { class: 'ec-field' }, h('span', {}, 'Data da última Confissão'), date),
    count,
    list,
    h('label', { class: 'ec-field ec-confession' }, h('span', {}, 'Anotações pessoais para lembrar'), note),
    h('div', { class: 'ec-actions' }, copy),
    h('p', { class: 'ec-small' }, 'Depois da Confissão, atualize a data da última Confissão. Os registros antigos continuarão no histórico deste aparelho até você apagá-los.'),
  );
}

function renderHistory(root, data, onOpenDate) {
  const records = Object.entries(data.entries)
    .sort(([a], [b]) => b.localeCompare(a));
  const cards = records.map(([date, entry]) => {
    const count = flaggedAnswers(entry).length;
    return h('article', { class: 'ec-record' },
      h('div', { class: 'ec-row' },
        h('strong', {}, dateLabel(date)),
        h('span', { class: 'ec-item-meta' }, count ? count + (count === 1 ? ' ponto sinalizado' : ' pontos sinalizados') : 'Nenhum ponto sinalizado'),
      ),
      h('p', { class: 'ec-item-meta' }, entry.completedAt ? 'Exame concluído' : 'Exame iniciado / respostas salvas'),
      h('button', { type: 'button', class: 'btn small', onclick: () => onOpenDate(date) }, 'Abrir exame'),
    );
  });
  const erase = h('button', { type: 'button', class: 'btn ghost danger-text', onclick: () => {
    if (!confirm('Apagar permanentemente todos os registros deste exame neste navegador? Esta ação não pode ser desfeita.')) return;
    data.entries = {};
    data.lastConfessionDate = '';
    data.confessionNote = '';
    writeData(data);
    toast('Registros locais apagados.');
    renderHistory(root, data, onOpenDate);
  } }, 'Apagar registros deste aparelho');
  mount(root,
    h('div', { class: 'ec-row' }, h('h2', {}, 'Histórico'), h('span', { class: 'ec-item-meta' }, records.length + ' dias registrados')),
    records.length ? h('div', { class: 'ec-record-list' }, cards) : h('div', { class: 'ec-guidance' }, 'Ainda não há exames registrados. Suas respostas diárias aparecerão aqui.'),
    h('div', { class: 'ec-guidance' },
      h('p', {}, 'Os registros são privados deste perfil de navegador. Eles não são enviados ao servidor nem incluídos no backup geral do Rotinas. Limpar os dados do navegador também pode removê-los.'),
    ),
    erase,
  );
}

export { enhanceCentralConscience };

// Formulários de criar e editar cada tipo de item.
import * as store from './store.js';
import { form, toast } from './ui.js';
import { catOptions, TEMAS, TIPOS_ERRO } from './cats.js';
import { ymd, fmtTime } from './util.js';

const edit = (type, item, fields, extra = {}) => {
  const isNew = !item?.id;
  return form({
    title: extra.title,
    fields,
    values: item || extra.defaults || {},
    submit: isNew ? 'Criar' : 'Salvar',
    onSubmit: (v) => {
      if (extra.validate && extra.validate(v) === false) return false;
      return store.save(type, { ...(extra.keep ? extra.keep(item) : {}), ...v }, item?.id);
    },
    onDelete: isNew ? null : () => (extra.onDelete ? extra.onDelete(item) : store.remove(item.id)),
  });
};

export function goalForm(item) {
  const hasTasks = !!item?.id && store.list('task').some((task) => task.goalId === item.id);
  const fields = [
    { name: 'titulo', label: 'Resultado que quero alcançar', required: true, hint: 'Ex.: Conquistar uma medalha na OBMEP ou concluir um curso.' },
    { name: 'cat', label: 'Categoria', type: 'select', options: catOptions },
    { name: 'prazo', label: 'Prazo', type: 'date' },
    { name: 'medida', label: 'Como vou saber que consegui?', hint: 'Defina um resultado verificável: medalha, prova concluída, nota, projeto entregue ou quantidade alcançada.' },
  ];
  if (!hasTasks) fields.push({
    name: 'progresso',
    label: 'Progresso manual (%)',
    type: 'number',
    min: 0,
    max: 100,
    hint: 'Quando você adicionar tarefas, o progresso passará a ser calculado automaticamente pela quantidade concluída.',
  });
  fields.push({ name: 'notas', label: 'Notas', type: 'textarea' });
  return edit(
    'goal',
    item,
    fields,
    {
      title: item ? 'Editar meta' : 'Nova meta',
      defaults: { cat: 'obmep', progresso: 0 },
      keep: (it) => ({ ordem: it?.ordem, ...(hasTasks ? { progresso: it?.progresso || 0 } : {}) }),
    },
  );
}

export function taskForm(item, defaults = {}) {
  const current = item ? {
    ...item,
    notificar: item.notificar !== false,
    alarme: !!item.alarme,
    alertaMinutos: String(item.alertaMinutos ?? 0),
  } : null;
  const validate = (v) => {
    if (v.fim && !v.hora) {
      toast('Informe o horário de início antes do término.');
      return false;
    }
    if (v.hora && v.fim && v.fim <= v.hora) {
      toast('O término precisa ser posterior ao início.');
      return false;
    }
    return true;
  };
  return edit(
    'task',
    current,
    [
      { name: 'titulo', label: 'Próxima ação', required: true, hint: 'Uma atividade concreta, que você consegue executar e marcar como concluída.' },
      { name: 'cat', label: 'Categoria', type: 'select', options: catOptions },
      { name: 'prazo', label: 'Dia', type: 'date' },
      { name: 'hora', label: 'Horário de início (opcional)', type: 'time' },
      { name: 'fim', label: 'Horário de término (opcional)', type: 'time' },
      { name: 'notificar', label: 'Enviar notificação no horário', type: 'check', hint: 'O aparelho precisa estar inscrito nas notificações do Rotinas.' },
      { name: 'alertaMinutos', label: 'Avisar com antecedência', type: 'select', options: [['0', 'No horário'], ['5', '5 minutos antes'], ['10', '10 minutos antes'], ['15', '15 minutos antes'], ['30', '30 minutos antes']] },
      { name: 'alarme', label: 'Usar modo alarme', type: 'check', hint: 'Mantém a notificação destacada e solicita vibração mais longa, conforme o suporte do aparelho.' },
    ],
    {
      title: item ? 'Editar tarefa' : 'Nova tarefa',
      defaults: { cat: 'obmep', notificar: true, alarme: false, alertaMinutos: '0', ...defaults },
      keep: (it) => ({ done: !!it?.done, goalId: it?.goalId ?? defaults.goalId ?? '', ordem: it?.ordem, ordemDia: it?.ordemDia }),
      validate,
    },
  );
}
export function habitForm(item) {
  const current = item ? {
    ...item,
    notificar: item.notificar !== false,
    alarme: !!item.alarme,
    alertaMinutos: String(item.alertaMinutos ?? 0),
  } : null;
  const validate = (v) => {
    if (v.fim && !v.hora) {
      toast('Informe o horário de início antes do término.');
      return false;
    }
    if (v.hora && v.fim && v.fim <= v.hora) {
      toast('O término precisa ser posterior ao início.');
      return false;
    }
    return true;
  };
  return edit(
    'habit',
    current,
    [
      { name: 'nome', label: 'Ação que quero repetir', required: true, hint: 'Ex.: Ler a Bíblia, revisar matemática ou treinar. Escolha os dias em que isso deve acontecer.' },
      { name: 'cat', label: 'Categoria', type: 'select', options: catOptions },
      { name: 'hora', label: 'Horário de início (opcional)', type: 'time' },
      { name: 'fim', label: 'Horário de término (opcional)', type: 'time' },
      { name: 'days', label: 'Dias da semana', type: 'days' },
      { name: 'notificar', label: 'Enviar notificação no horário', type: 'check', hint: 'O aparelho precisa estar inscrito nas notificações do Rotinas.' },
      { name: 'alertaMinutos', label: 'Avisar com antecedência', type: 'select', options: [['0', 'No horário'], ['5', '5 minutos antes'], ['10', '10 minutos antes'], ['15', '15 minutos antes'], ['30', '30 minutos antes']] },
      { name: 'alarme', label: 'Usar modo alarme', type: 'check', hint: 'Mantém a notificação destacada e solicita vibração mais longa, conforme o suporte do aparelho.' },
    ],
    {
      title: item ? 'Editar hábito' : 'Novo hábito',
      defaults: { cat: 'pessoal', notificar: true, alarme: false, alertaMinutos: '0' },
      keep: (it) => ({ ordem: it?.ordem }),
      validate,
      onDelete: (it) => { store.list('log').filter((log) => log.habitId === it.id).forEach((log) => store.remove(log.id)); store.remove(it.id); },
    },
  );
}
export function blocoForm(item, defaults = {}) {
  return edit(
    'bloco',
    item,
    [
      { name: 'nome', label: 'Atividade', required: true },
      { name: 'cat', label: 'Categoria', type: 'select', options: catOptions },
      { name: 'inicio', label: 'Começa', type: 'time', required: true },
      { name: 'fim', label: 'Termina', type: 'time', required: true },
      { name: 'days', label: 'Dias', type: 'days' },
    ],
    { title: item ? 'Editar bloco' : 'Novo bloco', defaults: { cat: 'obmep', days: [0, 1, 2, 3, 4], ...defaults } },
  );
}

const ALERT_OPTS = [['0', 'No horário'], ['5', '5 minutos antes'], ['10', '10 minutos antes'], ['15', '15 minutos antes'], ['30', '30 minutos antes'], ['60', '1 hora antes']];

export function eventoForm(item, defaults = {}, { lembrete = false } = {}) {
  const current = item ? {
    ...item,
    notificar: item.notificar !== false,
    alarme: !!item.alarme,
    alertaMinutos: String(item.alertaMinutos ?? 0),
  } : null;
  const nome = lembrete ? 'Lembrete' : 'Evento';
  return edit(
    'evento',
    current,
    [
      { name: 'titulo', label: nome, required: true },
      { name: 'cat', label: 'Categoria', type: 'select', options: catOptions },
      { name: 'data', label: 'Data', type: 'date', required: true },
      { name: 'hora', label: lembrete ? 'Horário' : 'Horário (opcional)', type: 'time', required: lembrete },
      { name: 'notificar', label: 'Notificar no horário', type: 'check' },
      { name: 'alertaMinutos', label: 'Avisar com antecedência', type: 'select', options: ALERT_OPTS },
      { name: 'alarme', label: 'Modo alarme (notificação insistente)', type: 'check' },
    ],
    { title: item ? 'Editar ' + nome.toLowerCase() : 'Novo ' + nome.toLowerCase(), defaults: { cat: 'pessoal', data: ymd(), notificar: true, alarme: false, alertaMinutos: '0', ...defaults } },
  );
}

export const lembreteForm = (item, defaults = {}) => eventoForm(item, { alarme: true, ...defaults }, { lembrete: true });

export const ESTUDO = [
  ['nao', 'Não comecei'],
  ['andamento', 'Estudando o básico'],
  ['feito', 'Básico feito'],
];

export function olimpForm(item) {
  return edit(
    'olimp',
    item,
    [
      { name: 'nome', label: 'Olimpíada', required: true },
      { name: 'ordem', label: 'Ordem de prioridade', type: 'number', min: 1 },
      { name: 'estudo', label: 'Estudo básico (2 a 3 dias)', type: 'select', options: ESTUDO },
      { name: 'inscricao', label: 'Fim das inscrições', type: 'date' },
      { name: 'prova', label: 'Data da prova', type: 'date' },
      { name: 'notas', label: 'Notas e links', type: 'textarea' },
    ],
    { title: item ? 'Editar olimpíada' : 'Nova olimpíada', defaults: { estudo: 'nao', ordem: 99 } },
  );
}

export function erroForm(item) {
  return edit(
    'erro',
    item,
    [
      { name: 'prova', label: 'Prova', placeholder: 'Ex.: OBMEP 2025, 2ª fase, Nível 3', required: true },
      { name: 'questao', label: 'Questão', placeholder: 'Ex.: 4b' },
      { name: 'tema', label: 'Tema', type: 'select', options: TEMAS.map((t) => [t, t]) },
      { name: 'tipo', label: 'Por que errei', type: 'select', options: TIPOS_ERRO },
      { name: 'refazer', label: 'Refazer em', type: 'date' },
      { name: 'notas', label: 'O que aprendi', type: 'textarea' },
    ],
    { title: item ? 'Editar erro' : 'Registrar erro', defaults: { tema: 'Lógica', tipo: 'nao-sabia' }, keep: (it) => ({ refeito: !!it?.refeito, at: it?.at ?? Date.now() }) },
  );
}


export function sessionForm(item) {
  return form({
    title: 'Editar sessão de estudo',
    fields: [
      { name: 'data', label: 'Data', type: 'date', required: true },
      { name: 'inicio', label: 'Início', type: 'time', required: true },
      { name: 'fim', label: 'Fim', type: 'time', required: true },
      { name: 'cat', label: 'Categoria', type: 'select', options: catOptions },
      { name: 'label', label: 'O que estudou', placeholder: 'Assunto ou atividade' },
    ],
    values: {
      data: item.date,
      inicio: fmtTime(item.start),
      fim: fmtTime(item.end),
      cat: item.cat,
      label: item.label || '',
    },
    onSubmit: (v) => {
      const start = new Date(v.data + 'T' + v.inicio + ':00').getTime();
      const end = new Date(v.data + 'T' + v.fim + ':00').getTime();
      if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
        toast('O horário final precisa ser posterior ao inicial.');
        return false;
      }
      store.save('session', { ...item, date: v.data, start, end, min: (end - start) / 60000, cat: v.cat, label: v.label }, item.id);
    },
    onDelete: () => store.remove(item.id),
  });
}

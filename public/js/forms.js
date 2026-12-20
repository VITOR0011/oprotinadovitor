// Formulários de criar e editar cada tipo de item.
import * as store from './store.js';
import { form } from './ui.js';
import { catOptions, TEMAS, TIPOS_ERRO } from './cats.js';
import { ymd } from './util.js';

const edit = (type, item, fields, extra = {}) => {
  const isNew = !item?.id;
  return form({
    title: extra.title,
    fields,
    values: item || extra.defaults || {},
    submit: isNew ? 'Criar' : 'Salvar',
    onSubmit: (v) => store.save(type, { ...(extra.keep ? extra.keep(item) : {}), ...v }, item?.id),
    onDelete: isNew ? null : () => store.remove(item.id),
  });
};

export function goalForm(item) {
  return edit(
    'goal',
    item,
    [
      { name: 'titulo', label: 'Meta', required: true },
      { name: 'cat', label: 'Categoria', type: 'select', options: catOptions },
      { name: 'prazo', label: 'Prazo', type: 'date' },
      { name: 'medida', label: 'Como vou medir', hint: 'Ex.: 30 km somados, medalha de ouro, 10 problemas por dia.' },
      {
        name: 'progresso',
        label: 'Progresso (%)',
        type: 'number',
        min: 0,
        max: 100,
        hint: 'Se a meta tiver tarefas, o progresso é calculado por elas.',
      },
      { name: 'notas', label: 'Notas', type: 'textarea' },
    ],
    { title: item ? 'Editar meta' : 'Nova meta', defaults: { cat: 'obmep', progresso: 0 } },
  );
}

export function taskForm(item, defaults = {}) {
  return edit(
    'task',
    item,
    [
      { name: 'titulo', label: 'Tarefa', required: true },
      { name: 'cat', label: 'Categoria', type: 'select', options: catOptions },
      { name: 'prazo', label: 'Dia', type: 'date' },
      { name: 'hora', label: 'Começa (opcional)', type: 'time' },
      { name: 'fim', label: 'Termina (opcional)', type: 'time' },
      { name: 'notificar', label: 'Enviar lembrete', type: 'check', hint: 'Sem horário definido, o lembrete será às 09:00.' },
      { name: 'aviso', label: 'Avisar antes', type: 'select', options: [['0','No horário'],['5','5 minutos'],['10','10 minutos'],['15','15 minutos'],['30','30 minutos']] },
    ],
    { title: item ? 'Editar tarefa' : 'Nova tarefa', defaults: { cat: 'obmep', aviso: '10', ...defaults }, keep: (it) => ({ done: !!it?.done, goalId: it?.goalId ?? defaults.goalId ?? '' }) },
  );
}

export function habitForm(item) {
  return edit(
    'habit',
    item,
    [
      { name: 'nome', label: 'Hábito', required: true },
      { name: 'cat', label: 'Categoria', type: 'select', options: catOptions },
      { name: 'hora', label: 'Horário (opcional)', type: 'time' },
      { name: 'days', label: 'Dias da semana', type: 'days' },
      { name: 'notificar', label: 'Enviar lembrete neste horário', type: 'check', hint: 'Exige horário definido e notificações ativadas no aparelho.' },
      { name: 'aviso', label: 'Avisar antes', type: 'select', options: [['0','No horário'],['5','5 minutos'],['10','10 minutos'],['15','15 minutos'],['30','30 minutos']] },
    ],
    { title: item ? 'Editar hábito' : 'Novo hábito', defaults: { cat: 'pessoal', aviso: '10' } },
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
      { name: 'notificar', label: 'Enviar lembrete antes do bloco', type: 'check' },
      { name: 'aviso', label: 'Avisar antes', type: 'select', options: [['0','No horário'],['5','5 minutos'],['10','10 minutos'],['15','15 minutos'],['30','30 minutos']] },
    ],
    { title: item ? 'Editar bloco' : 'Novo bloco', defaults: { cat: 'obmep', days: [0, 1, 2, 3, 4], aviso: '10', ...defaults } },
  );
}

export function eventoForm(item, defaults = {}) {
  return edit(
    'evento',
    item,
    [
      { name: 'titulo', label: 'Evento', required: true },
      { name: 'cat', label: 'Categoria', type: 'select', options: catOptions },
      { name: 'data', label: 'Data', type: 'date', required: true },
      { name: 'hora', label: 'Horário (opcional)', type: 'time' },
      { name: 'notificar', label: 'Enviar lembrete', type: 'check' },
      { name: 'aviso', label: 'Avisar antes', type: 'select', options: [['0','No horário'],['5','5 minutos'],['10','10 minutos'],['15','15 minutos'],['30','30 minutos']] },
    ],
    { title: item ? 'Editar evento' : 'Novo evento', defaults: { cat: 'pessoal', data: ymd(), aviso: '10', ...defaults } },
  );
}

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

// Itens iniciais, tirados do que o Vitor escreveu na página "[PRINCIPAL] TODA A VIDA".
// Têm ids fixos: se dois aparelhos criarem ao mesmo tempo, não duplica.
import * as store from './store.js';

const ALL = [0, 1, 2, 3, 4, 5, 6];
const PRAZO = '2027-02-14'; // véspera da volta às aulas

const goals = [
  ['obmep-ouro', 'obmep', 'Ouro na OBMEP 2027', 'Medalha de ouro nacional', ''],
  ['obm-2027', 'obmep', 'Disputar a OBM 2027', 'Inscrição feita e prova realizada', ''],
  ['impa', 'escola', 'IMPA Tech (Engenharia ou Ciência da Computação)', '', ''],
  ['enem-2027', 'escola', 'ENEM 2027', '', ''],
  ['ifba-3ano', 'escola', 'Revisar os conteúdos do 3º ano', 'Português, Biologia e Química primeiro', PRAZO],
  ['biblia', 'espiritual', 'Terminar os Evangelhos e começar Gênesis e Atos dos Apóstolos', '', ''],
  ['cic', 'espiritual', 'Ler o Catecismo da Igreja Católica (CIC)', 'Todos os dias', ''],
  ['km', 'corpo', 'Correr mais de 30 km nas férias', 'Quilômetros somados', PRAZO],
  ['dez-km', 'corpo', 'Correr 10 km', '', ''],
  ['sono-meta', 'sono', 'Dormir às 21h30 de forma estável', 'Horário registrado no painel', PRAZO],
  ['livros', 'pessoal', 'Ler 2 ou 3 livros nas férias', 'Livros terminados', PRAZO],
  ['ctc-2027', 'ctc', 'Preparar o CTC para 2027', 'Regimento, cargos, olimpíadas e inscrições', ''],
  ['site-ctc', 'ctc', 'Melhorar o site do CTC antes do fim das férias', '', PRAZO],
].map(([key, cat, titulo, medida, prazo]) => [`goal:${key}`, 'goal', { titulo, cat, medida, prazo, progresso: 0, notas: '' }]);

const habits = [
  ['oracao-manha', 'espiritual', 'Oração da manhã', '', ALL],
  ['biblia', 'espiritual', 'Leitura da Bíblia', '', ALL],
  ['cic', 'espiritual', 'Ler o CIC', '', ALL],
  ['terco', 'espiritual', 'Terço às 15h', '15:00', ALL],
  ['tomas', 'espiritual', 'Oração de Santo Tomás de Aquino', '', ALL],
  ['exame', 'espiritual', 'Exame de consciência e oração da noite', '', ALL],
  ['erros', 'obmep', 'Revisar os erros do dia', '', [0, 1, 2, 3, 4, 5]],
  ['treino', 'corpo', 'Treino', '', [0, 2, 4]],
  ['corrida', 'corpo', 'Corrida de 5 km', '', [1, 3]],
  ['banho-gelado', 'pessoal', 'Banho gelado de manhã', '', ALL],
  ['livro', 'pessoal', 'Leitura do livro', '', ALL],
  ['sem-tela', 'sono', 'Celular fora às 19h30', '19:30', ALL],
  ['dormir', 'sono', 'Dormir às 21h30', '21:30', ALL],
].map(([key, cat, nome, hora, days]) => [`habit:${key}`, 'habit', { nome, cat, hora, days }]);

const olimpiadas = [
  ['obmep', 'OBMEP'],
  ['obm', 'OBM'],
  ['mat', 'Outras olimpíadas de matemática'],
  ['onano', 'ONANO'],
  ['onc', 'ONC'],
  ['obi', 'OBI'],
  ['obf', 'OBF'],
  ['obfep', 'OBFEP'],
  ['obgp', 'OBGP'],
  ['obg', 'OBG'],
  ['humanas', 'Demais olimpíadas de humanas'],
].map(([key, nome], i) => [`olimp:${key}`, 'olimp', { nome, ordem: i + 1, estudo: 'nao', inscricao: '', prova: '', notas: '' }]);

const settings = [
  [
    'settings:main',
    'settings',
    {
      meta: 5,
      teto: 6,
      tela: 2,
      regras: [
        'Vida espiritual vem antes de tudo. Os horários dela são fixos e o estudo se encaixa ao redor.',
        'Horas efetivas na OBMEP e OBM: meta de 5h por dia, teto de 6h. Só conta o tempo cronometrado.',
        'Se faltar tempo, corte primeiro as olimpíadas paralelas, depois o CTC, por fim o conteúdo do 3º ano.',
        'Uma olimpíada paralela por vez.',
        'Sem telas depois das 19h30. No máximo 2h de lazer no celular.',
        'Domingo sem olimpíada: Bíblia, descanso e revisão da semana.',
      ],
    },
  ],
];

export function seedIfNeeded() {
  if (store.get('meta:seeded')) return false;
  [...settings, ...goals, ...habits, ...olimpiadas].forEach(([id, type, data]) => store.save(type, data, id));
  store.save('meta', { at: Date.now() }, 'meta:seeded');
  return true;
}

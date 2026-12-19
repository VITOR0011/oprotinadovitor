// Categorias da vida. Cada uma tem uma cor própria (definida em styles.css).
export const CATS = [
  { id: 'espiritual', nome: 'Espiritual' },
  { id: 'obmep', nome: 'OBMEP e OBM' },
  { id: 'olimp', nome: 'Outras olimpíadas' },
  { id: 'escola', nome: 'Escola e vestibular' },
  { id: 'ctc', nome: 'CTC e site' },
  { id: 'corpo', nome: 'Corpo' },
  { id: 'sono', nome: 'Sono' },
  { id: 'pessoal', nome: 'Pessoal' },
];
export const catById = (id) => CATS.find((c) => c.id === id) || CATS[CATS.length - 1];
export const catOptions = CATS.map((c) => [c.id, c.nome]);
export const catVar = (id) => `var(--c-${catById(id).id})`;

export const TEMAS = ['Lógica', 'Geometria', 'Probabilidade', 'Álgebra', 'Combinatória', 'Teoria dos números', 'Aritmética', 'Outro'];
export const TIPOS_ERRO = [
  ['nao-sabia', 'Não sabia o conteúdo'],
  ['conta', 'Erro de conta'],
  ['justificativa', 'Justificativa fraca'],
  ['tempo', 'Faltou tempo'],
  ['leitura', 'Li errado'],
];

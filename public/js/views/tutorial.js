import { h, mount } from '../ui.js';

const sections = [
  ['Navegação principal', 'Início resume o que está acontecendo. Semana organiza seus blocos e permite abrir a folha de qualquer dia. Estudo reúne o acompanhamento da preparação. Central guarda materiais e registros por área. No menu Mais ficam as ferramentas de planejamento, competições e configurações.'],
  ['Semana e folha diária', 'Comece pela Semana para escolher o dia que deseja organizar. Em cada coluna, use “Abrir dia” para entrar na folha correspondente. A Folha de hoje também pode ser aberta pela Visão geral ou pelo menu Mais.'],
  ['Hábitos, metas e calendário', 'Em Mais → Planejamento você encontra hábitos, metas e calendário. Marque hábitos nos dias previstos, ajuste a ordem pela alça e acompanhe objetivos e prazos.'],
  ['Estudo e Olimpíadas', 'A página Estudo acompanha as horas registradas e o caderno de erros. Em Mais → Competições e revisão você encontra a lista de olimpíadas e o balanço semanal.'],
  ['Central', 'Escolha uma área — Espiritual, OBMEP e OBM, outras olimpíadas, Escola, CTC, Corpo ou Pessoal. Dentro dela, guarde links e vídeos, faça anotações, organize planos e registre revisões.'],
  ['Caderno', 'Fotografe ou cole sua programação para transformar o conteúdo em tarefas. Confira cada item antes de salvar: a leitura automática pode interpretar algo errado.'],
  ['Treino', 'Cadastre exercícios (com fotos e tempo de alternância) e monte treinos por dia da semana. O modo tela cheia guia série a série e registra repetições e carga; o histórico compara com a vez anterior e mostra a evolução.'],
  ['Anotações', 'Editor em blocos: digite “/” para escolher o tipo, use atalhos de Markdown, pastas, etiquetas, capa e ícone. Salva sozinho; Ctrl+Z desfaz e Ctrl+Shift+Z refaz.'],
  ['Hábito que não se aplica hoje', 'Na Folha do dia, toque no nome do hábito para marcá-lo como “não aplicado” e escolher o motivo. Ele sai da conta do dia, não quebra a sequência e não gera lembrete. Na mesma caixa dá para mudar o horário do hábito só naquele dia.'],
  ['Hábitos ligados a metas', 'Ao editar um hábito, associe-o a uma meta. Os estados da bolinha são três: feito, não concluído e sem resposta. A semana começa no domingo, e a meta semanal de estudo conta os 7 dias.'],
  ['Sincronização e backup', 'Os dados ficam no aparelho e são sincronizados com o servidor quando há internet. Baixe um backup periodicamente; ele é uma cópia independente.'],
  ['Lembretes e configurações', 'Em Mais → Sistema → Configurações, ajuste metas, princípios e notificações. Ative os lembretes em cada aparelho. O push pode funcionar com o Rotinas fechado; notificações locais exigem que o site esteja aberto.'],
];

export function render(root) {
  mount(root,
    h('header', { class: 'page-head' },
      h('p', { class: 'overview-kicker' }, 'GUIA RÁPIDO'),
      h('h1', {}, 'Como usar o Rotinas'),
      h('p', { class: 'muted' }, 'Um guia para entender cada área e manter seus registros organizados.'),
    ),
    h('section', { class: 'tutorial-list' },
      sections.map(([title, description], i) => h('article', { class: 'tutorial-item' },
        h('span', { class: 'tutorial-number' }, String(i + 1).padStart(2, '0')),
        h('div', {}, h('h2', {}, title), h('p', { class: 'muted' }, description)),
      )),
    ),
    h('div', { class: 'overview-actions' },
      h('a', { class: 'btn primary', href: '#/inicio' }, 'Voltar à Visão geral'),
      h('a', { class: 'btn', href: '#/ajustes' }, 'Configurar o Rotinas'),
    ),
  );
}

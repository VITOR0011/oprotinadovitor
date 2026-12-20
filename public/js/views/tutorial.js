import { h, mount } from '../ui.js';

const sections = [
  ['Comece pela Visão geral', 'A página inicial resume o dia: tarefas, hábitos, estudo e próximos compromissos. Use “Abrir folha diária” para planejar ou executar um dia específico.'],
  ['Folha diária', 'É o centro da execução. Navegue entre datas, registre tarefas, compromissos, hábitos e sessões de estudo. O cronômetro registra o tempo real e sincroniza entre aparelhos.'],
  ['Agenda e semana', 'A Agenda mostra os itens de uma data; Semana mostra os blocos recorrentes. O Calendário oferece a visão mensal. São visualizações dos mesmos registros, não listas separadas.'],
  ['Hábitos', 'Marque os hábitos nos dias previstos. Use Editar para alterar nome, categoria, horário e dias. As setas mudam a ordem e Apagar remove o hábito e seus registros.'],
  ['Metas e tarefas', 'Crie objetivos, defina prazo e medida, e divida-os em tarefas. Edite qualquer item pelo botão “Editar”; a opção “Apagar” fica no formulário.'],
  ['Estudo e Olimpíadas', 'Use o cronômetro para registrar sessões. Na área Olimpíadas, ajuste prioridades, datas e estágio de preparação.'],
  ['Caderno', 'Fotografe ou cole sua programação para transformar o conteúdo em tarefas. Confira cada item antes de salvar: a leitura automática pode interpretar algo errado.'],
  ['Revisão', 'Faça um balanço semanal sem transformar isso em cobrança automática: observe o que avançou, o que atrapalhou, o que aprendeu e o que merece prioridade na semana seguinte.'],
  ['Sincronização e backup', 'Os dados ficam no aparelho e são sincronizados com o servidor quando há internet. Baixe um backup periodicamente; ele é uma cópia independente.'],
  ['Lembretes', 'Autorize notificações em Ajustes. Enquanto o Rotinas estiver aberto, ele pode avisar sobre hábitos, tarefas, compromissos e blocos com horário. Para lembretes com o site fechado, use o feed de calendário em um aplicativo de calendário compatível.'],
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

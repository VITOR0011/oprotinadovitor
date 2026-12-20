import { h, mount } from '../ui.js';

const sections = [
  ['Comece pela Visão geral', 'A página inicial resume o dia: tarefas, hábitos, estudo e próximos compromissos. Use “Abrir folha diária” para planejar ou executar um dia específico.'],
  ['Folha diária', 'É o centro da execução. Navegue entre datas, registre tarefas, compromissos, hábitos e sessões de estudo. O cronômetro registra o tempo real e sincroniza entre aparelhos.'],
  ['Agenda e semana', 'A Agenda mostra os itens de uma data; Semana mostra os blocos recorrentes. O Calendário oferece a visão mensal. São visualizações dos mesmos registros, não listas separadas.'],
  ['Hábitos e organização', 'Marque os hábitos nos dias previstos. Use as setas para mudar a ordem; Editar altera nome, categoria, horário e dias; Apagar remove o hábito e seus registros. Metas, tarefas e olimpíadas também têm controles de ordem. Blocos e compromissos com horário aparecem em ordem cronológica.'],
  ['Metas e tarefas', 'Crie objetivos, defina prazo e medida, e divida-os em tarefas. Edite qualquer item pelo botão “Editar”; a opção “Apagar” fica no formulário.'],
  ['Estudo e Olimpíadas', 'Use o cronômetro para registrar sessões. Na área Olimpíadas, ajuste prioridades, datas e estágio de preparação.'],
  ['Caderno', 'Fotografe ou cole sua programação para transformar o conteúdo em tarefas. Confira cada item antes de salvar: a leitura automática pode interpretar algo errado.'],
  ['Balanço semanal', 'Consulte os dados da semana e responda às perguntas de reflexão. A ideia não é dar uma nota para você: é identificar o que funcionou, o que precisa mudar e escolher um ajuste concreto para testar na semana seguinte.'],
  ['Sincronização e backup', 'Os dados ficam no aparelho e são sincronizados com o servidor quando há internet. Baixe um backup periodicamente; ele é uma cópia independente.'],
  ['Lembretes', 'Em Configurações, ative as notificações em cada aparelho. Com push habilitado, o servidor pode enviar avisos de hábitos, tarefas, compromissos e blocos com horário mesmo com o Rotinas fechado. No iPhone/iPad, use o Rotinas instalado na Tela de Início (iOS/iPadOS 16.4 ou superior). Se o navegador não oferecer push, os avisos locais exigem que o site esteja aberto.'],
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

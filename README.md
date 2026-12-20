# Rotinas

Aplicativo pessoal de metas, hábitos, estudo (OBMEP/OBM e outras olimpíadas), agenda e revisão.

- **Funciona sem internet:** todos os dados ficam copiados no navegador (IndexedDB) e o site abre offline (PWA).
- **Sincroniza** com o servidor (Cloudflare Worker + D1) quando houver internet.
- **Login** por senha única. Sessão assinada, limite de tentativas, proteção CSRF e CSP.
- **Notificações push**: lembretes de hábitos, tarefas, compromissos e blocos com horário, inclusive com o Rotinas fechado, nos navegadores compatíveis. Requer inscrição e permissão em cada aparelho; iPhone/iPad exige instalação na Tela de Início (iOS/iPadOS 16.4+).
- Sem build: JavaScript puro (módulos ES).

> O repositório é **público**. Nunca coloque senhas ou dados pessoais aqui. A senha fica em *secrets* da Cloudflare.

## Publicar na Cloudflare (uma vez)

Pré-requisito: Node 20+ e conta gratuita na Cloudflare.

```bash
npm install
npx wrangler login
npx wrangler d1 create painel-vitor
```

Copie o `database_id` mostrado e cole em `wrangler.jsonc` no lugar de `COLE_AQUI_O_ID_DO_D1`.

```bash
npm run db:remoto          # cria as tabelas no D1
npm run senha              # pede uma senha (mín. 12 caracteres) e imprime 2 comandos
```

Rode os dois comandos `wrangler secret put ...` que o `npm run senha` imprimir
(`SITE_PASSWORD_HASH` e `SESSION_SECRET`) e depois:

```bash
npm run deploy
```

Use uma frase longa como senha. Ela é a única barreira do site.

## Testar no computador

```bash
npm run senha              # copie as linhas de .dev.vars que ele imprimir para um arquivo .dev.vars
npm run db:local
npm run dev                # http://localhost:8787
```

`.dev.vars` está no `.gitignore`.

## Usar no celular

Abra o site no navegador do celular e escolha "Instalar app" / "Adicionar à tela inicial".
O cronômetro de estudo funciona no celular e sincroniza com o PC. Ative as notificações em Configurações em cada aparelho.

## Backup

Em **Ajustes** há exportar e importar tudo em JSON. Faça um backup de vez em quando.

## Integrações (próximas fases)

| Item | Situação |
|---|---|
| Google Calendar | Feed privado .ics disponível; integração OAuth ainda não implementada |
| Notion | Fase 2: token de integração guardado só no servidor |
| Drive | Por enquanto, links nas notas |
| Anki | Só via AnkiConnect, com o Anki aberto no PC |
| HabitNow | Sem API pública documentada confirmada; o calendário .ics é uma alternativa parcial |
| Cronômetro no celular | Pronto: o próprio site instalado como app |

## Estrutura

- `worker/index.js`: API (login, sessão, sync, notificações push) e entrega do site
- `schema.sql`: tabelas do D1, incluindo inscrições de notificações
- `public/`: o site (HTML, CSS, JS, service worker, manifest)
- `scripts/hash-password.mjs`: gera o hash da senha

## Novidades

- **Agenda por dia**: tarefas com dia e horário; a tela Hoje navega entre dias e aceita linhas como `amanhã 14h-15h30 Ler CIC`.
- **Caderno**: foto da página lida com Workers AI (`@cf/meta/llama-4-scout-17b-16e-instruct`, binding `AI`), com revisão obrigatória antes de salvar. Também aceita texto colado, sem internet. Limite de 40 leituras por 24 h.
- **Feed `.ics`**: link secreto em Ajustes para assinar no Google Calendar ou em outro app de calendário. Não há integração conhecida com o HabitNow.

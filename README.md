# Painel do Vitor

Painel pessoal de metas, hábitos, estudo (OBMEP/OBM e outras olimpíadas), semana e revisão.

- **Funciona sem internet:** todos os dados ficam copiados no navegador (IndexedDB) e o site abre offline (PWA).
- **Sincroniza** com o servidor (Cloudflare Worker + D1) quando houver internet.
- **Login** por senha única. Sessão assinada, limite de tentativas, proteção CSRF e CSP.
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
O cronômetro de estudo do painel funciona no celular e sincroniza com o PC.

## Backup

Em **Ajustes** há exportar e importar tudo em JSON. Faça um backup de vez em quando.

## Integrações (próximas fases)

| Item | Situação |
|---|---|
| Google Calendar | Fase 2: leitura por link iCal secreto; depois OAuth |
| Notion | Fase 2: token de integração guardado só no servidor |
| Drive | Por enquanto, links nas notas |
| Anki | Só via AnkiConnect, com o Anki aberto no PC |
| HabitNow | Não encontrei API oficial; não há como enviar dados por ela |
| Cronômetro no celular | Pronto: o próprio site instalado como app |

## Estrutura

- `worker/index.js`: API (login, sessão, sync) e entrega do site
- `schema.sql`: tabelas do D1
- `public/`: o site (HTML, CSS, JS, service worker, manifest)
- `scripts/hash-password.mjs`: gera o hash da senha

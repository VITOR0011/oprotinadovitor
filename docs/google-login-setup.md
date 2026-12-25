# Ativar o acesso com Google no Rotinas

O fluxo de login com Google já está implementado no frontend e no Worker. Ele só aparece quando as duas configurações do Worker estão presentes:

- `GOOGLE_CLIENT_ID`: ID do cliente OAuth do tipo aplicativo da Web.
- `GOOGLE_ALLOWED_EMAIL`: endereço Google autorizado a entrar no Rotinas.

## 1. Criar o cliente OAuth

1. Abra o [Google Cloud Console](https://console.cloud.google.com/).
2. Selecione ou crie um projeto.
3. Configure a tela de consentimento OAuth e os dados solicitados pelo Google.
4. Crie um ID do cliente OAuth do tipo **Aplicativo da Web**.
5. Em **Origens JavaScript autorizadas**, adicione o domínio de produção e, para testar, a origem exata do ambiente de prévia do Worker.
6. Copie o ID do cliente. Não é necessário colocar segredo OAuth no navegador.

## 2. Configurar o Worker

Configure os valores como variáveis/segredos no ambiente correto do Worker:

- `GOOGLE_CLIENT_ID`
- `GOOGLE_ALLOWED_EMAIL`

Para o ambiente de prévia, configure os valores no ambiente de prévia; não reutilize credenciais de teste na produção sem revisar as origens autorizadas.

O projeto valida assinatura RS256, emissor, público, validade, nonce, e-mail verificado e lista de e-mails permitidos. O cookie de nonce é temporário e protegido; o login por senha continua disponível como alternativa.

## 3. Testar antes de ativar em produção

1. Configure primeiro as variáveis apenas no ambiente de prévia.
2. Abra a prévia e confirme que o botão do Google aparece.
3. Teste a conta autorizada e uma conta não autorizada.
4. Confirme que o login por senha continua funcionando.
5. Só depois de validar, configure o ambiente de produção.

Não publique IDs de sessão, tokens, chaves privadas ou credenciais em arquivos do repositório.

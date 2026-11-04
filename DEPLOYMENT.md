# EGG no GitHub, Supabase e Vercel

O código está preparado para o repositório `https://github.com/GabrielImolene/EGG-Corporation.git`. O push e a ativação do deploy ficam com você. A configuração não exige colocar senhas no GitHub nem enviá-las no chat.

## 1. Subir o código

Na pasta do projeto, caso ainda não exista um repositório Git local:

```powershell
git init -b main
git remote add origin https://github.com/GabrielImolene/EGG-Corporation.git
git add .
git status
git commit -m "Prepara EGG para Supabase e Vercel"
git push -u origin main
```

Se já houver Git configurado, confira `git remote -v` e use a branch existente. `.gitignore` exclui `.env`, arquivos SQLite, dados locais, prévias, dependências e o arquivo da versão financeira. Confira a lista de arquivos antes do commit. Os dados atuais de sua conta e clientes não vão no push.

## 2. Criar as tabelas no Supabase

No **SQL Editor** do projeto Supabase, execute o conteúdo de `supabase/migrations/001_egg.sql`. O script cria o schema privado `egg`, as tabelas, índices e bloqueia acesso dos papéis públicos. Ele não apaga tabelas existentes. A API da EGG usa conexão Postgres privada no servidor; não usa a chave pública do Supabase no navegador.

Em **Connect**, copie a conexão Postgres do **Transaction pooler**, geralmente na porta **6543**. Substitua o marcador da senha pela senha do banco. Se a senha tiver caracteres reservados de URL, codifique-os corretamente. Guarde essa URL como `DATABASE_URL`; não a inclua no GitHub. O driver usa `max: 1`, `prepare: false` e TLS, conforme a [documentação do Supabase para conexões serverless](https://supabase.com/docs/guides/database/connecting-to-postgres).

## 3. Escolher o primeiro acesso

Você pode:

- **Começar com banco vazio:** configure MASTER_EMAIL na Vercel com o endereço autorizado a criar a conta Master. Em Supabase Auth → URL Configuration, permita a URL pública do site com /equipe. Acesse essa página, preencha nome, e-mail e senha, e abra o link de confirmação no mesmo navegador. O Supabase precisa estar com o provedor de e-mail ativo e o template de Magic Link usando ConfirmationURL.
- **Levar os dados atuais:** aplique o SQL acima, mantenha o Supabase vazio e execute o comando de migração abaixo com `DATABASE_URL` no seu `.env` local. Sua conta, senha protegida, clientes, consultas e configuração de avisos serão copiados. As sessões não são copiadas: entre novamente após o deploy.

```powershell
node --env-file=.env scripts/migrate-sqlite-to-supabase.mjs
```

Se `node` não estiver no PATH, use:

```powershell
& "$env:USERPROFILE\.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin\node.exe" --env-file=.env scripts/migrate-sqlite-to-supabase.mjs
```

O arquivo de origem padrão é `data/miru-crm.sqlite`. Faça uma cópia de segurança e pare o servidor local antes de migrar. `SQLITE_SOURCE` pode apontar para outra cópia, mas não use `.preview-data`, pois contém contas e formulários de teste. O script aborta se as tabelas de destino já tiverem dados; não sobrescreve registros. O nome legado do arquivo local foi preservado para manter sua conta funcionando.

## 4. Configurar o projeto Vercel

Vincule o projeto ao repositório GitHub. Use **Framework Preset: Other**, diretório raiz da pasta do código, **Node.js 24.x**. O `vercel.json` já define:

- Build: `node scripts/build.mjs`.
- Saída estática: `dist`.
- API: `api/index.mjs`, com as rotas atuais e duração máxima de 60 segundos.
- `/equipe` e `/consultor`: tela de acesso interno.
- Repetição diária dos avisos pendentes: rota de cron protegida.

Configure em **Settings → Environment Variables** para Production. Configure também Preview caso queira usar previews; prefira um banco separado para testes.

| Variável | Necessária para |
| --- | --- |
| `DATABASE_URL` | Persistência no Supabase; obrigatória na Vercel |
| `CRON_SECRET` | Autenticar a repetição automática dos avisos |
| `APP_URL` | URL pública HTTPS do site, usada no link dos e-mails |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` | Avisos por e-mail |
| `OPENAI_API_KEY`, `OPENAI_MODEL` | Análise opcional com IA |
| `CONSULTANT_WHATSAPP` | Botão para conversar com o consultor |
| `CONSULTATION_CHECKOUT_URL`, `CONSULTATION_PRICE_CENTS` | Link de cobrança e preço apresentado |

Gere um valor aleatório para `CRON_SECRET`, por exemplo 64 caracteres hexadecimais no seu terminal. Nenhuma dessas variáveis deve ter prefixo `NEXT_PUBLIC_` ou `VITE_`. `DATABASE_SSL` deve ficar ausente ou vazio no Supabase; `disable` é apenas para um Postgres local de desenvolvimento. Cookies de login usam Secure automaticamente na Vercel.

Após alterar variáveis, faça **Redeploy**. Caso `DATABASE_URL` ou as tabelas não estejam configuradas, a API retorna indisponibilidade, sem usar SQLite efêmero na Vercel.

## 5. Avisos por e-mail na Vercel

Após entrar em `/equipe`, salve a caixa de entrada na aba **Avisos por e-mail**, ative o recebimento e use **Enviar teste**. As credenciais do remetente continuam nas variáveis do servidor.

Novos formulários inserem um aviso na mesma transação do banco. O envio é processado durante o ciclo da função com `waitUntil`, para que a resposta ao cliente não dependa do SMTP. O tempo de execução continua sujeito ao limite da função; a fila e os bloqueios persistem no banco e permitem retomar o trabalho. Consulte a [referência da Vercel para waitUntil](https://vercel.com/docs/functions/functions-api-reference/vercel-functions-package#waituntil).

O cron incluído roda diariamente às 09:00 UTC como alternativa compatível com o intervalo do plano Hobby. É uma recuperação diária, não um timer de 15 segundos. No plano Pro, se quiser repetição frequente, ajuste o cron para `*/5 * * * *`. Consulte os [limites oficiais de cron da Vercel](https://vercel.com/docs/cron-jobs/usage-and-pricing). Também existe o botão de nova tentativa no painel. Cada execução processa até 10 avisos, dentro do orçamento de tempo, com bloqueio por aviso para impedir processamento simultâneo.

## 6. Conferir depois do deploy

1. Abra a página pública e `/equipe`.
2. Crie ou use a conta migrada e adicione um membro da equipe.
3. Preencha um formulário de teste pelo site e confira seu relatório.
4. Confira o novo contato no painel e o aviso no destinatário configurado.
5. Verifique o histórico de avisos e os logs de funções, sem expor segredos.

O código foi testado localmente com SQLite, com Postgres embutido e SMTP simulado. O projeto Supabase real, o roteamento e o envio SMTP real na Vercel ainda precisam dessa validação, porque as credenciais e o acesso ao deploy não foram usados nesta preparação.

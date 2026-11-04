# EGG · Estratégia digital

Vercel + Supabase: siga [DEPLOYMENT.md](./DEPLOYMENT.md) para aplicar o SQL, configurar as variáveis privadas e subir o código para GabrielImolene/EGG-Corporation. O deploy usa Postgres; o modo local continua com SQLite quando DATABASE_URL está vazio.


Plataforma de captação e qualificação de interessados em marketing digital, sites e automação. Substitui o produto financeiro. A versão antiga do código foi preservada em `archive/finance-v1`; o banco antigo `data/miru.sqlite` não foi alterado. O produto novo usa `data/miru-crm.sqlite` e um acesso de consultor separado.

## Rodar no Windows

```powershell
.\iniciar.ps1
```

O script usa Node.js instalado ou o runtime do Codex, caso o comando `node` não esteja no PATH. Alternativamente:

```powershell
& "$env:USERPROFILE\.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin\node.exe" --env-file-if-exists=.env server.mjs
```

Requer Node.js 24+. Acesse http://localhost:3000. Para o painel, acesse http://localhost:3000/equipe. A rota antiga /consultor também funciona. No primeiro acesso, o terminal exibe um código privado: use-o para criar a conta de consultor. Esse código deixa de funcionar depois da configuração. Não há senha padrão. O login financeiro antigo não serve para esta nova aplicação.

Se o servidor antigo ainda estiver aberto, pare-o com Ctrl+C e inicie novamente para carregar a API nova. Execute `npm install` antes de iniciar, para instalar o transporte de e-mail. No ambiente Codex, também é possível usar `pnpm install`.

Para configurar integrações, copie `.env.example` para `.env`, edite os campos e reinicie. Se já existe `.env`, acrescente as novas variáveis sem sobrescrever seus segredos.

## Fluxo implementado

1. Página comercial responsiva, com identidade EGG, branco de casca, creme e amarelo de gema, tema escuro neutro e ovo minimalista em destaque, sem usar a marca da agência apresentada.
2. Coleta em cinco etapas: empresa e contato; oferta, público e mercado; números da operação; hipóteses do projeto; orçamento e consentimentos.
3. Registro persistente do contato com consentimento. Reenvios do mesmo formulário não duplicam a oportunidade.
4. Leitura inicial por regras, identificada como tal. Com `OPENAI_API_KEY` e consentimento separado, o cenário é enviado à API Responses para análise estruturada. Nome, e-mail e telefone são excluídos dos campos enviados; a descrição é texto livre e o formulário pede evitar dados pessoais. Se a IA falhar, preserva a leitura inicial e o contato.
5. Resultado com prioridades, proposta de consulta e opção de abrir conversa com o consultor no WhatsApp, quando configurado. Nenhuma mensagem é enviada automaticamente.
6. Solicitação de consulta armazenada no CRM; link externo de pagamento opcional. O consultor confirma manualmente o horário e o recebimento.
7. Painel protegido com busca, filtro de etapas, diagnóstico completo, contexto, notas e acompanhamento de consultas e pagamentos.

Esta é captação e qualificação de contatos que chegaram pelo formulário. Não busca empresas na internet nem dispara prospecção ativa. Não inclui bot conversacional no WhatsApp, sincronização com WhatsApp Business API, agenda com disponibilidade ou confirmação automática de pagamentos. O botão abre `wa.me` com texto pronto; o usuário envia a mensagem.

## Configuração

| Variável | Uso |
| --- | --- |
| `PORT`, `HOST` | Porta e interface de rede |
| `DATA_DIR` | Diretório persistente do SQLite |
| `COOKIE_SECURE` | `true` em produção com HTTPS |
| `OPENAI_API_KEY` | Chave do servidor para análise opcional |
| `OPENAI_MODEL` | Modelo compatível com Responses e saída estruturada |
| `CONSULTANT_WHATSAPP` | Número do consultor com país e DDD, só dígitos |
| `CONSULTATION_CHECKOUT_URL` | Link HTTPS de cobrança do seu provedor |
| `CONSULTATION_PRICE_CENTS` | Preço em centavos; vazio exibe “Valor a combinar” |
| `SETUP_CODE` | Código opcional de configuração inicial; vazio gera um código aleatório no terminal |

O preço do link de pagamento deve corresponder ao configurado no site. Abrir o link não marca pagamento como recebido. O painel exibe “Confirmado manualmente” somente após ação explícita do consultor. Não existe webhook de pagamento nesta versão. O acesso do visitante ao próprio diagnóstico usa uma credencial aleatória guardada na sessão do navegador, sem incluí-la no endereço. Para reabrir em outro dispositivo, fale com o consultor. A equipe pode alterar a própria senha. Administradores criam usuários e redefinem senhas dos membros pelo painel; não existe recuperação pública de senha por e-mail.

## VPS com Docker

```sh
cp .env.example .env
# Edite .env com as configurações do seu negócio
docker compose up -d --build
docker compose logs -f
```

O Compose publica em `127.0.0.1:3000` na VPS. Use proxy reverso com HTTPS e domínio. Exemplo com Caddy:

```caddy
egg.seudominio.com {
    reverse_proxy 127.0.0.1:3000
}
```

Com HTTPS ativo, defina `COOKIE_SECURE=true` e execute `docker compose up -d` novamente. O proxy deve manter o Host original. O limitador usa IP do socket: atrás de um único proxy os limites são compartilhados; ajuste-o antes de escalar o tráfego. Proteja o acesso ao terminal, pois ele exibe o código de criação do primeiro consultor. O volume `miru-data` preserva os dados. Faça backups consistentes com o serviço parado e teste a restauração. Não execute `docker compose down -v` para não apagar o volume.

Os contatos são informações privadas: mantenha `.env` e banco fora de repositórios públicos, configure uma política de privacidade e um canal de exclusão de dados antes de abrir ao público. A API externa de IA pode gerar custos; configure limites no provedor.

## Área da equipe e avisos

O painel `/equipe` pertence aos donos do projeto e à equipe interna da EGG. Clientes preenchem o formulário público e acessam apenas o próprio relatório. O primeiro acesso existente é promovido a proprietário pela migração, sem apagar dados ou exigir uma nova conta. Novos primeiros acessos também são proprietários.

- **Proprietário:** acesso administrativo protegido contra desativação ou alteração de permissão pela tela de usuários.
- **Administrador:** acompanha os contatos, cria e gerencia outros usuários e configura avisos.
- **Equipe:** acompanha diagnósticos, consultas, etapas e notas; não pode gerenciar contas ou notificações.

Na aba **Equipe**, crie o usuário com nome, e-mail, senha inicial e permissão. Compartilhe o acesso diretamente com a pessoa; ela pode trocar a senha em **Minha conta**. Desativar ou alterar um acesso encerra suas sessões imediatamente. Nenhuma senha é exibida na listagem ou enviada automaticamente por e-mail. A criação de usuários ocorre somente pelo painel autenticado, não pelo formulário de clientes.

Na aba **Avisos por e-mail**, salve a caixa de entrada desejada e ative o recebimento. O destino fica no banco e pode ser alterado sem reiniciar o servidor. Avisos pendentes passam a usar a nova caixa. A opção desativada interrompe o processamento e não cria avisos para novos formulários; ativar não gera avisos retroativos dos contatos antigos.

Configure o remetente e servidor de envio na VPS usando `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` e `MAIL_FROM` no `.env`. Configure `APP_URL` com a URL pública HTTPS para incluir o link do painel nos avisos. A porta 465 usa TLS direto; nas demais portas o envio exige STARTTLS, exceto para servidor local de teste. Credenciais SMTP ficam no servidor e não são retornadas ao navegador. Reinicie o serviço após alterar essas variáveis. O botão **Enviar teste** usa o destino já salvo.

O aviso contém a empresa, o identificador do formulário e um link para o painel autenticado. Não contém as respostas financeiras. O registro do cliente e a inclusão do aviso na fila ocorrem na mesma transação; falha do SMTP não impede o formulário de ser salvo. A fila é persistente, verifica pendências a cada 15 segundos e faz até cinco tentativas com intervalo crescente. O histórico mostra pendentes, aceitos pelo SMTP e falhas; a equipe administrativa pode solicitar nova tentativa. Uma aceitação pelo SMTP não confirma entrega na caixa principal: confira também spam e a configuração do seu domínio. Se o processo encerrar entre a aceitação e a gravação do estado, pode haver repetição do aviso; o identificador da mensagem é estável por formulário.

## Método dos insights

A coleta ampliada inclui região, oferta, público, diferenciais, concorrentes, canais, processo de venda, equipe e tempo de operação. Os campos numéricos são opcionais: vazio indica dado ausente; zero indica valor zero informado. O painel do consultor exibe o contexto completo e os resultados do mesmo relatório apresentado ao cliente.

O resultado mensal usa faturamento menos custos variáveis, custos fixos e marketing atual. Os cenários do projeto são incrementais e usam contatos adicionais por mês, conversão, ticket médio, percentual de custos variáveis, investimento inicial, custo mensal adicional e período. Os multiplicadores de contatos 0,5 / 1 / 1,5 são testes de sensibilidade definidos pelo produto, sem atribuir probabilidade a cada cenário. Conversão, ticket e margem permanecem constantes. Os custos do projeto entram no período inteiro; implantação, sazonalidade, financiamento e despesas não informadas não são simulados.

Receita adicional = contatos/mês × conversão × meses × ticket. Contribuição = receita adicional × (1 − percentual variável). Ganho/perda = contribuição − investimento inicial − custo mensal adicional × meses. O equilíbrio usa a contribuição por venda. Sem margem positiva não há equilíbrio calculável; sem conversão positiva não há volume de contatos calculável. O relatório também exibe a exposição aos custos informados se não ocorrer nenhuma venda adicional. Valores são simulações das hipóteses do cliente, sem promessa de retorno. A IA interpreta o contexto; o módulo `services/insights.mjs` faz os cálculos, sem depender da IA. Há opção de imprimir ou salvar o relatório como PDF pelo navegador.

## Testes

```sh
node --test
```

Testes cobrem consentimento, controle de acesso, configuração inicial protegida, idempotência, estados de consulta, persistência após reinício e contrato da resposta da IA com simulação local. Credenciais reais de IA e pagamento são necessárias para validar os serviços externos. Docker precisa ser validado na VPS.

## Referência técnica

A análise opcional segue a [documentação oficial de saída estruturada da OpenAI](https://developers.openai.com/api/docs/guides/structured-outputs?api-mode=responses). O produto não altera contas de anúncios, envia mensagens ou realiza cobranças automaticamente.

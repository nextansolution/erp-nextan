# Instruções para o Claude neste repositório

- Idioma: português do Brasil no código de domínio (nomes de tabelas, campos, mensagens de erro) e na comunicação.
- Multiempresa é regra: toda tabela de negócio tem `empresa_id` e Row-Level Security (ver `apps/api/drizzle/0001_rls.sql`).
  - Acesse dados de negócio SEMPRE via `DbService.comEmpresa(empresaId, tx => ...)`.
  - A aplicação conecta como `erp_app` (não superusuário). Migrações rodam com o dono do banco.
  - `usuarios` é a única tabela sem RLS: filtre por `empresa_id` manualmente.
  - Nova tabela de negócio = nova política RLS na mesma migração.
- Toda alteração de dado relevante grava em `auditoria` dentro da mesma transação (`AuditoriaService.registrar`).
- Nada é apagado de verdade: cadastros são inativados.
- Validação de entrada com Zod (`ZodPipe`), mensagens em português.
- Perfis: ADMIN (tudo), FINANCEIRO, OPERACIONAL, LEITURA (só consulta). Use `@Perfis(...)` nas rotas de escrita.
- Bancos de cobrança (Fase 2+) ficam atrás de uma interface única de provedor (Cora, C6, futuro banco próprio). O banco é escolhido por empresa > cliente > contrato > emissão.
- E-mail sai sempre por `EmailService.enviar` (caixa SMTP/IMAP da empresa em `contas_email`) e fica em `mensagens`. Respostas só entram se costurarem numa conversa do ERP. HTML recebido nunca é exibido, só o texto.
- WhatsApp só pela Cloud API oficial da Meta, e só para clientes com opt-in (`pessoas.whatsapp_optin_em`).
- Recursos de IA (API da Anthropic) nunca emitem cobrança, pagam conta ou enviam mensagem sem confirmação humana.
  - Assistente (`apps/api/src/assistente`): ferramentas de consulta rodam dentro de `comEmpresa`; ações são ferramentas `propor_*` que só devolvem a requisição para a tela, e o usuário confirma pela rota normal com o perfil dele.
- Testes: `pnpm --filter api test` (Postgres real em `erp_nextan_test`). Rode antes de cada commit.
- Migrações: altere `apps/api/src/db/schema.ts`, rode `npx drizzle-kit generate --name <nome>` em `apps/api`, revise o SQL.

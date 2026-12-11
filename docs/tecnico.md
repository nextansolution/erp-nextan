# Visão técnica

Resumo para quem mexe no código. Regras de trabalho completas no [CLAUDE.md](../CLAUDE.md); como rodar localmente no [README](../README.md).

## Como é montado

| Parte | Tecnologia | Pasta |
| --- | --- | --- |
| API | NestJS 11 + Drizzle ORM | `apps/api` |
| Telas | Next.js 15 + Tailwind | `apps/web` |
| Banco de dados | PostgreSQL (fotos da OS ficam no próprio banco) | `apps/api/drizzle` (migrações) |
| Monorepo | pnpm workspaces | raiz |

Módulos da API (`apps/api/src`): `auth`, `usuarios`, `empresa`, `pessoas`, `itens`, `contratos`, `financeiro` (lançamentos, cobrança, rotina diária, webhooks), `pagamento` (meios de pagamento, Pix), `bancos` (provedores Cora/C6/simulado), `indices` (IPCA/IGP-M), `os`, `pedidos`, `relatorios`, `email`, `cnpj`, `fiscal` (perfis fiscais, NCM), `assistente`, `auditoria`.

## Regras que não podem ser quebradas

- **Multiempresa:** toda tabela de negócio tem `empresa_id` e Row-Level Security. A aplicação conecta como `erp_app` (sem superusuário) e acessa dados sempre por `DbService.comEmpresa`. A única tabela sem RLS é `usuarios`.
- **Auditoria:** alteração relevante grava em `auditoria` na mesma transação.
- **Nada é apagado:** cadastros são inativados; OS excluída só é marcada.
- **Bancos** ficam atrás de uma interface única de provedor; o banco é escolhido por empresa > cliente > contrato > emissão.
- **IA:** o assistente consulta dentro de `comEmpresa` e só *propõe* ações (`propor_*`); o usuário confirma pela rota normal, com o perfil dele.
- **WhatsApp** só pela Cloud API oficial da Meta e com opt-in do cliente.
- **Credenciais dos bancos** são cifradas com `CHAVE_CRIPTOGRAFIA` e nunca voltam para a tela.

## Tarefas automáticas

- **Rotina diária** às 6h (Brasília): reajustes, parcelas de contrato, emissão de boletos que vencem em até 10 dias, inadimplência e suspensão. Uma instância por vez (trava no Postgres). Desliga com `ROTINAS_DESLIGADAS=true`.
- **Leitura de e-mail** (IMAP) a cada `EMAIL_LEITURA_SEGUNDOS` (mínimo 30).
- **Webhook dos bancos:** `POST /api/webhooks/bancos/:empresaId/:contaId/:token`, idempotente.

## Variáveis de ambiente

`DATABASE_URL` (papel `erp_app`), `MIGRATION_DATABASE_URL` (dono do banco), `JWT_SECRET`, `JWT_EXPIRES_IN`, `PERMITIR_CADASTRO`, `CORS_ORIGIN`, `API_URL`, `CHAVE_CRIPTOGRAFIA`, `ROTINAS_DESLIGADAS`, `BCB_URL`, `EMAIL_SIMULADO`, `EMAIL_LEITURA_SEGUNDOS`, `ANTHROPIC_API_KEY`, `ANTHROPIC_MODELO`. Modelo comentado em `.env.example`.

## Servidor e entrega

- VPS Contabo (Ubuntu 24.04) com **Coolify**, usando `docker-compose.prod.yml` (`Dockerfile.api` e `Dockerfile.web`).
- Dois ambientes: **homologação** (branch `homologacao`, banco próprio e vazio, `EMAIL_SIMULADO=true`) e **produção** (branch `main`).
- Fluxo: cada pedido vira um PR para `homologacao` → conferido no ERP de testes → depois do "pode liberar", `homologacao` vai para `main` e a seção do CHANGELOG ganha número de versão.

## Testes e migrações

- `pnpm --filter api test`: testes ponta a ponta contra Postgres real (`erp_nextan_test`). Rodar antes de cada commit.
- Migração: alterar `apps/api/src/db/schema.ts`, rodar `npx drizzle-kit generate --name <nome>` em `apps/api` e revisar o SQL. Tabela nova de negócio leva política RLS na mesma migração.

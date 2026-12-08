# ERP NEXTAN

Sistema próprio da NEXTAN para contratos, cobrança automática (boleto/Pix via Cora e C6, envio por WhatsApp e e-mail), ordens de serviço, pedidos de venda e financeiro. Nasce multiempresa para virar SaaS.

Plano do MVP: https://claude.ai/artifact/WvNqymfSV6iE5rNrigmxFu

**Documentação completa do sistema (manual de uso + parte técnica): [docs/](docs/README.md).**

## Estrutura

| Pasta | O que é |
| --- | --- |
| `apps/api` | API em NestJS + Drizzle ORM + PostgreSQL |
| `apps/web` | Telas em Next.js + Tailwind |
| `docker/` | Script inicial do Postgres (cria o papel `erp_app`) |

## Rodando localmente

```bash
pnpm install
cp .env.example .env          # ajuste se precisar
pnpm db:up                    # Postgres + Redis via Docker
set -a; . ./.env; set +a
pnpm db:migrate
pnpm dev:api                  # http://localhost:3333/api
pnpm dev:web                  # http://localhost:3000
```

Abra http://localhost:3000/cadastro para criar a primeira empresa e o usuário administrador.

## Testes

```bash
createdb erp_nextan_test      # uma vez
pnpm --filter api test        # testes ponta a ponta contra Postgres real
```

## Status

- [x] Fase 1: multiempresa, login, perfis, clientes/fornecedores, produtos/serviços, auditoria
- [~] Fase 2: contratos, parcelas, boleto/Pix, baixa por webhook, e-mail
  - [x] Contas bancárias por empresa, banco escolhido por empresa > cliente > contrato > emissão
  - [x] Contratos com itens, pró-rata, periodicidade, suspensão por atraso
  - [x] Rotina diária gera parcelas e emite as que vencem em até 10 dias
  - [x] Baixa automática por webhook (idempotente) e baixa manual
  - [x] Banco simulado para testes
  - [ ] Integração real com a Cora (aguardando credenciais de homologação)
  - [x] Envio do boleto por e-mail (SMTP da hospedagem, automático na emissão ou manual; cópia na pasta Enviados)
  - [x] Respostas dos clientes lidas por IMAP, guardadas no histórico do cliente, com aviso na tela e na área de trabalho
  - [x] Responder o cliente pelo ERP, na mesma conversa do e-mail
  - [x] Reajuste anual por IPCA/IGP-M (Banco Central), fixo ou digitado
- [ ] Fase 3: WhatsApp, régua de cobrança, C6, portal do cliente
- [~] Fase 4: OS, pedidos, contas a pagar, relatórios, migração do VHSYS
  - [x] Contas a pagar: fornecedor, parcelamento, código de barras, categorias, pagamento por conta
  - [x] Ordens de serviço: técnico, prioridade, status, peças e serviços, impressão, faturamento com boleto
  - [x] Pedidos de venda: orçamento, aprovação, impressão, faturamento com boleto

## E-mail da empresa

Configure em **E-mail da empresa** (menu de administrador): endereço, usuário/senha e servidores SMTP e IMAP da hospedagem (no cPanel, normalmente `mail.<seu-domínio>`, portas 465 e 993). Depois clique em **Testar conexão**.

- Boleto emitido vai sozinho para o "E-mail para cobrança" do cliente (vários separados por `;`). Dá para desligar e reenviar à mão na tela de Cobranças.
- A cada 2 minutos o ERP lê a caixa de entrada. Só entram no sistema os e-mails que respondem a uma conversa iniciada pelo ERP (cabeçalhos `In-Reply-To`/`References`); o resto da caixa é ignorado. Nada é apagado nem marcado como lido no servidor.
- Resposta nova aparece no sino do topo, como pop-up no canto da tela e, se você permitir no navegador, como notificação na área de trabalho. O histórico fica na ficha do cliente.
- Em desenvolvimento, `EMAIL_SIMULADO=true` não envia nada de verdade.

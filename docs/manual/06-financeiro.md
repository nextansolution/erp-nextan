# 6. Financeiro

Grupo **Financeiro** do menu: Contratos, Contas a receber, Cobrança e Contas a pagar.

## Contratos (mensalidades)

- Cliente, descrição, itens (do cadastro), data de início e fim.
- **Dia de vencimento** e **periodicidade**: mensal, bimestral, trimestral, semestral ou anual.
- **Cobrar proporcional** no primeiro mês (pró-rata).
- **Reajuste anual:** IPCA ou IGP-M (buscado no Banco Central), percentual fixo, ou nenhum. A data do próximo reajuste fica no contrato.
- **Banco de cobrança** do contrato (ver "Qual banco cobra" abaixo).
- **Suspender por atraso:** quantos dias de atraso suspendem o contrato sozinho (vazio = nunca).
- Situação: ativo, suspenso ou encerrado.

## Rotina diária (automática, 6h da manhã)

Todo dia, para cada empresa, o ERP:
1. aplica os reajustes que venceram (se o índice do mês ainda não saiu, tenta no dia seguinte);
2. gera as parcelas dos contratos;
3. emite os boletos que vencem em até 10 dias e manda por e-mail ao cliente;
4. marca clientes inadimplentes;
5. suspende contratos muito atrasados.

## Contas a receber (em testes)

Tudo o que a empresa tem a receber, de qualquer origem: contrato, OS, pedido ou lançado à mão.
- Busca, categoria e resumo do mês.
- Lançamento manual (com parcelas), registro de recebimento, edição, cancelamento e emissão do boleto.

## Cobrança (em testes)

Só o que precisa de ação: contas **vencidas** e as que vencem em **7 ou 30 dias**, com dias de atraso, total vencido e quantos clientes estão em atraso.
- Emitir boleto, reenviar por e-mail, dar baixa.
- Pagas e canceladas ficam em Contas a receber.
- A régua de cobrança automática (WhatsApp e e-mail) vem numa próxima etapa.

### Qual banco cobra

O banco é escolhido do mais geral para o mais específico: **empresa > cliente > contrato > na emissão**. O mais específico vence. Exemplo: a empresa cobra pela Cora, mas um contrato marcado com C6 é cobrado pelo C6.

### Baixa do pagamento

- **Automática:** quando o banco avisa o pagamento (webhook), a conta é baixada sozinha. Funciona com os bancos ligados por API.
- **Manual:** registrar o recebimento na tela.

## Contas a pagar

Fornecedor, valor, parcelamento, código de barras, categoria e de qual conta bancária saiu o pagamento. O assistente também consegue preparar uma conta a pagar para você confirmar.

## Estado das integrações

- Banco simulado: funciona para testes.
- Cora: cadastro das credenciais e Testar conexão prontos (em testes); emissão real aguardando as credenciais.
- C6: cadastro das credenciais pronto (em testes); falta o manual da API do C6.

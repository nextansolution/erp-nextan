# Documentação do ERP NEXTAN

Aqui fica a explicação de **tudo o que o ERP faz hoje**, em linguagem de quem usa o sistema, e uma parte técnica curta para quem mexe no código.

> Situação: descreve o que está na branch `homologacao` (o ERP de testes). O que ainda não foi liberado para a produção está marcado com **(em testes)**. Para saber o que mudou em cada versão, veja o [CHANGELOG](../CHANGELOG.md).

## Manual de uso

| # | Assunto | O que tem |
| --- | --- | --- |
| 1 | [Primeiros passos](manual/01-primeiros-passos.md) | Entrar, menu, perfis de acesso, celular, botão Salvar |
| 2 | [Clientes e cadastros](manual/02-cadastros.md) | Clientes, fornecedores, vendedores, técnicos, histórico |
| 3 | [Produtos e serviços](manual/03-produtos-servicos.md) | Cadastro de itens e parte fiscal (NCM, GTIN, IA) |
| 4 | [Ordens de serviço](manual/04-ordens-de-servico.md) | OS do início ao faturamento, fotos, agrupar, ações |
| 5 | [Pedidos de venda](manual/05-pedidos.md) | Orçamento, aprovação, faturamento |
| 6 | [Financeiro](manual/06-financeiro.md) | Contratos, contas a receber, cobrança, contas a pagar, rotina diária |
| 7 | [Pagamento, Pix e bancos](manual/07-pagamento-pix-bancos.md) | Meios de pagamento, QR code Pix, contas bancárias e API dos bancos |
| 8 | [Fiscal](manual/08-fiscal.md) | Perfis fiscais, NFS-e, NF-e e NFC-e |
| 9 | [Relatórios e assistente](manual/09-relatorios-assistente.md) | Painel, relatórios, assistente Claude |
| 10 | [Configurações e e-mail](manual/10-configuracoes.md) | Dados da empresa, observações, e-mail, integrações, usuários |

## Parte técnica

- [Visão técnica](tecnico.md): como o sistema é montado, regras de segurança, servidor e como publicar.

## Como esta documentação é mantida

1. Todo pedido de alteração que muda o que a pessoa vê ou faz no ERP atualiza, **no mesmo PR**:
   - o item no [CHANGELOG](../CHANGELOG.md), em "Próxima versão (em testes)";
   - a página do manual do módulo, marcando a novidade com **(em testes)**.
2. Quando a versão é liberada para a produção, as marcas **(em testes)** daquela versão são retiradas.
3. Módulo novo ganha página nova nesta pasta e uma linha na tabela acima.
4. Mudança técnica (nova tabela, nova variável de ambiente, novo serviço de fora) atualiza o [tecnico.md](tecnico.md).

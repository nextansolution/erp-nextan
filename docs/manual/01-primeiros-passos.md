# 1. Primeiros passos

## Entrar no sistema

- Abra o endereço do ERP no navegador do computador ou do celular e entre com e-mail e senha.
- A primeira empresa e o primeiro administrador são criados na tela **Cadastro** (`/cadastro`). Depois disso o cadastro aberto é desligado no servidor (`PERMITIR_CADASTRO=false`) e novos usuários são criados pelo administrador em **Configurações > Usuários**.
- O ERP é **multiempresa**: cada empresa só enxerga os próprios dados. Isso é garantido pelo banco de dados, não só pelas telas.

## Perfis de acesso

| Perfil | O que pode fazer |
| --- | --- |
| **Administrador** | Tudo, inclusive Configurações, usuários e excluir OS. |
| **Financeiro** | Contratos, contas a receber e a pagar, cobrança, boletos, além de OS e pedidos. |
| **Operacional** | Ordens de serviço, pedidos, cadastros de clientes e itens. |
| **Leitura** | Só consulta. Vê as telas, mas não grava nada. |

## O menu

| Item | Para que serve |
| --- | --- |
| Início | Painel com os números do dia e do mês. |
| Assistente | Conversa com o Claude sobre os dados do ERP. |
| Clientes | Clientes, fornecedores, vendedores e técnicos. |
| Ordens de serviço | Atendimentos, do chamado ao faturamento. |
| Pedidos de venda | Orçamentos e vendas. |
| Produtos e serviços | O que a empresa vende. |
| Relatórios | Fluxo de caixa, inadimplência, a receber e a pagar. |
| **Financeiro** | Contratos, Contas a receber, Cobrança, Contas a pagar. |
| **Fiscal** | Perfis fiscais, NFS-e, NF-e e NFC-e (em preparação). |
| **Configurações** | Dados da empresa, Observações, E-mail, Integrações, Usuários, Meios de pagamento, Contas bancárias e Pix. |

- Os grupos Financeiro, Fiscal e Configurações abrem e fecham com um toque.
- No computador, **Recolher menu** (no fim do menu) deixa só os ícones. O sistema lembra a escolha.
- No celular o menu abre por cima da tela, pelo botão do topo.
- O sino no topo avisa quando um cliente responde um e-mail.

## Feito para o celular

Todas as telas funcionam no celular. Tabelas viram cartões, as ações sobem do rodapé com botões grandes e na OS dá para tirar foto na hora.

## Botão Salvar sempre à mão (em testes)

Em todas as telas de cadastro o botão **Salvar** fica preso no rodapé enquanto você rola a tela. Na OS e no pedido a barra mostra também o total. Ao salvar, o ERP volta para a lista com o registro salvo destacado.

## Nada é apagado de verdade

Cadastros são **inativados**, não apagados. Toda alteração importante fica registrada na auditoria (quem fez, quando e o que mudou).

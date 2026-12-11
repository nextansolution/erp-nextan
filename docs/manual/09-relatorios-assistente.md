# 9. Relatórios e assistente

## Início (painel)

Três blocos de números:
- **A receber:** vencido, vence em 7 dias e total em aberto.
- **A pagar:** vencido, vence em 7 dias e total em aberto.
- **Operação:** clientes, OS em aberto e pedidos a faturar.

## Relatórios

Menu **Relatórios**, com abas:

| Aba | O que mostra |
| --- | --- |
| Fluxo de caixa | Entradas previstas e realizadas, saídas e saldo acumulado, por dia, semana ou mês. |
| Inadimplência | Quem está devendo, quanto, telefone, vencimento mais antigo e dias de atraso. |
| A receber | Totais por categoria, cliente ou mês. |
| A pagar | Totais por categoria, fornecedor ou mês. |

## Assistente (Claude)

Menu **Assistente**. Pergunte em português, por exemplo "quanto tenho a receber esta semana?" ou "quem está atrasado há mais de 30 dias?".

- Ele consulta: resumo financeiro, fluxo de caixa, inadimplência, totais agrupados, clientes e cadastros (inclusive vendedores e técnicos), lançamentos, contratos, OS e pedidos.
- Ele **prepara** ações, como dar baixa num pagamento ou lançar uma conta a pagar, mas **nada é gravado sem você confirmar** na tela, e só se o seu perfil permitir.
- O assistente nunca emite cobrança, paga conta nem envia mensagem sozinho.
- Ele só enxerga os dados da sua empresa.
- Precisa da chave da Anthropic no servidor. Sem ela o assistente fica desligado e o resto do ERP funciona normalmente.

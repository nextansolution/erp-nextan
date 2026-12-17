# 2. Clientes e cadastros

Menu **Clientes**. Um só cadastro serve para **cliente, fornecedor, vendedor e técnico**: marque um ou mais papéis. As abas da tela separam cada tipo.

## Cadastrar

- **Pessoa jurídica (PJ):** digite o CNPJ e o ERP busca os dados na Receita. O CNPJ é obrigatório.
- **Pessoa física (PF):** basta nome e contato. O CPF só é pedido na hora de emitir boleto, com um aviso claro.
- O endereço é preenchido sozinho pelo CEP.
- Se o serviço de consulta de CNPJ ou CEP estiver fora do ar, o ERP tenta outro automaticamente.
- Campos principais: nome, nome fantasia, e-mail, **e-mail para cobrança** (vários separados por `;`), telefone, WhatsApp, inscrições estadual e municipal, endereço, banco de cobrança preferido e observações.
- Situação: ativo, inativo ou inadimplente.

## Cliente novo sem sair da tela

Na OS, no pedido e no contrato o cliente é escolhido **digitando** nome, CPF/CNPJ ou e-mail. A lista avisa quem está em atraso. O botão **+ Novo cliente** abre um cadastro rápido e, ao salvar, o cliente já fica escolhido.

## Histórico do cliente

- Na lista, quem tem conta vencida aparece com uma **faixa vermelha** e o valor em atraso.
- O botão **Histórico** abre um painel com tudo do cliente: contratos (itens, valor, vencimento, reajuste), financeiro (a receber, recebido, a pagar, últimas contas), ordens de serviço e pedidos.
- Ao abrir o cadastro, o histórico aparece ao lado do formulário no computador e como aviso no topo no celular.
- A ficha também mostra as **conversas por e-mail** com o cliente (boletos enviados e respostas recebidas).

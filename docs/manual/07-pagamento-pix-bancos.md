# 7. Pagamento, Pix e bancos

Ficam em **Configurações > Financeiro** (só administrador). Tudo nesta página está **em testes**.

## Meios de pagamento

Para a NEXTAN, "meio de pagamento" é **a forma + os prazos das parcelas**.
- Cadastre a forma (Pix, boleto, cartão…) e o prazo de cada parcela em dias: `7`, `21`, `7/14/21`, entrada + 30 etc.
- Atalho para parcelas iguais: quantidade, 1ª parcela em quantos dias e o intervalo.
- Na OS e no pedido você escolhe o meio e já vê as parcelas com datas e valores. Se nenhum servir, escolha **datas no calendário** e marque cada dia.
- Os prazos contam do **dia do faturamento**. Ao faturar, as datas ainda podem ser mudadas antes de confirmar.

## Contas bancárias e Pix

- Cada conta bancária tem sua **chave Pix**. A da **conta padrão** é usada primeiro.
- **Editar dados e API:** agência, conta, multa, juros, ambiente (homologação para testar com o banco, produção para cobrar de verdade) e as credenciais da API:
  - **Cora:** Client ID, certificado e chave privada.
  - **C6:** Client ID, Client Secret, certificado e chave privada.
- Dá para colar o conteúdo ou escolher o arquivo. As credenciais ficam guardadas com criptografia e **nunca aparecem de volta na tela**: só mostra "cadastrado".
- **Testar conexão:** confere se está tudo preenchido, se o certificado é válido (e até quando) e se a chave combina com ele. Na Cora ainda faz um acesso de verdade ao banco.
- A tela Integrações leva direto para esse cadastro.

## QR code do Pix na OS e no pedido

- Quando o meio é Pix à vista ou tem entrada no Pix, aparece o **QR code com o valor**, o código **copia e cola** e os botões copiar e compartilhar.
- O QR code sai na impressão e o código vai junto no e-mail da OS.
- É o **Pix estático**: o dinheiro cai na conta, mas a baixa no Financeiro ainda é manual. A baixa automática vem com o Pix dinâmico da Cora/C6.

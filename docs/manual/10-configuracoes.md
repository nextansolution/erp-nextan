# 10. Configurações e e-mail

Grupo **Configurações** do menu, só para administrador.

## Dados da empresa

Dados cadastrais, **regime tributário** (Simples, MEI, Presumido ou Real), inscrição estadual e municipal (em testes), **tipo de empresa** (Geral ou Informática / assistência técnica, que muda os campos da OS) e **garantia padrão** em dias.

## Observações (em testes)

O administrador cria os campos de observação que quiser (ex.: Senha do equipamento, Local de entrega) e escolhe:
- se aparecem na OS, no pedido ou nos dois;
- se saem na impressão ou ficam só para a equipe;
- a ordem, arrastando pela alça ⋮⋮.

Na OS e no pedido cada campo aparece só com o nome dado.

## E-mail da empresa

Os e-mails saem da **caixa da própria empresa** (SMTP/IMAP da hospedagem).
- Configure endereço, usuário, senha e servidores SMTP e IMAP (no cPanel normalmente `mail.<seu-domínio>`, portas 465 e 993) e clique em **Testar conexão**.
- O boleto emitido vai sozinho para o "e-mail para cobrança" do cliente. Dá para desligar e reenviar à mão.
- A cada 2 minutos o ERP lê a caixa de entrada. Só entram as **respostas a conversas iniciadas pelo ERP**; o resto é ignorado. Nada é apagado nem marcado como lido no servidor.
- Resposta nova aparece no sino, num aviso no canto da tela e, se permitido, como notificação na área de trabalho. A conversa fica na ficha do cliente e dá para responder pelo ERP.
- Por segurança, o ERP mostra só o texto dos e-mails recebidos, nunca o HTML.

## Integrações (em testes)

Mostra num lugar só os serviços de fora e se estão ligados: bancos (Cora, C6), e-mail da empresa, assistente Claude, consulta de CNPJ/CEP, e os que vêm depois (WhatsApp e nota fiscal) como "em breve".

## Usuários

Criar usuários com nome, e-mail, senha inicial e perfil (ver [Primeiros passos](01-primeiros-passos.md#perfis-de-acesso)).

## Financeiro

Meios de pagamento e Contas bancárias e Pix: ver [Pagamento, Pix e bancos](07-pagamento-pix-bancos.md).

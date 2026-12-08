# Alterações do ERP NEXTAN

Lista do que muda a cada versão, em linguagem de quem usa o sistema.

Como funciona:
1. Cada pedido entra primeiro em **Próxima versão (em testes)** e vai para o ERP de testes (homologação).
2. Quando tudo estiver conferido e liberado, a seção ganha número e data e vai para a produção.

## Próxima versão (em testes)

- **Botão Ações na lista de OS.** Cada OS ganhou o botão Ações com: Abrir, Imprimir, Enviar por e-mail (o texto vem pronto e você revisa antes de enviar), Enviar por WhatsApp (em breve), Faturar (lança as contas a receber no Financeiro; se a OS ainda estiver aberta, vira "Concluir e faturar"; se já foi faturada, vira "Ver no financeiro"), Emitir NFS-e e, quando a OS tem produto, Emitir NF-e, Estornar faturamento (cancela as contas a receber e os boletos, e a OS volta para concluída), Cancelar OS e Excluir (só administrador; a OS some das listas mas fica guardada no histórico). As ações que não têm volta pedem confirmação. No celular as opções sobem do rodapé com botões grandes.
- **Agrupar OS.** Marque duas ou mais OS do mesmo cliente na lista (ou use "Agrupar com outras OS" no botão Ações) e clique em Agrupar: abre uma OS nova já preenchida com tudo delas (itens, equipamentos, textos e observações) para você revisar. Só quando você salva a OS nova as originais ficam com a situação "Agrupada" (com um link para a nova, na aba Agrupadas) e as fotos delas são copiadas; se voltar sem salvar, nada muda. Na OS gerada há o botão "Desfazer agrupamento": as originais voltam para a lista como estavam e a OS gerada é cancelada. Se todas já estavam concluídas, a nova já fica pronta para faturar.
- **Meios de pagamento com parcelas.** Em Configurações > Financeiro > Meios de pagamento, a empresa cadastra como recebe: a forma (Pix, boleto, cartão…) e o prazo de cada parcela em dias (ex.: 7 dias, 21 dias, 7/14/21, entrada + 30). Dá para gerar parcelas iguais dizendo a quantidade, a 1ª em quantos dias e o intervalo. Na OS e no pedido você escolhe o meio e já vê as parcelas com datas e valores; se nenhum servir, escolhe "datas no calendário" e marca o dia de cada parcela. Ao faturar, as parcelas já vêm com essas datas, e ainda dá para mudar antes de confirmar.
- **QR code do Pix na OS e no pedido.** Quando o meio de pagamento é Pix à vista ou tem entrada no Pix, aparece embaixo dele o QR code do Pix já com o valor, o código copia e cola e os botões para copiar ou compartilhar. O QR code também sai na impressão, e o código vai junto no e-mail da OS. A chave Pix é cadastrada em cada conta bancária (Configurações > Financeiro > Contas bancárias e Pix); a da conta padrão é usada primeiro. Por enquanto é o Pix "estático": o dinheiro cai na conta, mas a baixa no Financeiro ainda é manual até ligarmos o Pix do banco (Cora/C6).
- **Botão Salvar sempre à mão.** Em todas as telas de cadastro (OS, pedido, cliente, produto, contrato, dados da empresa, e-mail, observações, contas bancárias, meios de pagamento, contas a pagar e a receber) o botão Salvar fica preso no rodapé enquanto você rola a tela, no PC e no celular. Na OS e no pedido a barra mostra também o total. Ao salvar uma OS ou um pedido, o ERP volta para a lista, já na aba certa, com o documento salvo destacado e o aviso "salva".
- **Cadastro dos bancos com integração.** Em Configurações > Financeiro > Contas bancárias e Pix, cada conta tem "Editar dados e API": agência, conta, multa, juros, o ambiente (homologação para testar com o banco, produção para cobrar de verdade) e as credenciais da API que o banco entrega. Cora: Client ID, certificado e chave privada. C6: Client ID, Client Secret, certificado e chave privada. Dá para colar o conteúdo ou escolher o arquivo. As credenciais ficam guardadas com criptografia e nunca aparecem de volta na tela: só mostra "cadastrado". O botão "Testar conexão" confere se está tudo preenchido, se o certificado é válido (e até quando) e se a chave combina com ele; na Cora ainda pede um acesso de verdade ao banco. A tela Integrações leva direto para esse cadastro.
- **Menu Fiscal.** Novo grupo no menu com NFS-e, NF-e e NFC-e. Por enquanto cada tela explica o que a nota vai fazer e o que falta para ligar (certificado digital, inscrições). A emissão chega numa próxima etapa.

- **Arrastar para mudar a ordem.** Na OS (Equipamentos, Problema relatado, Laudo técnico e as observações criadas pela empresa) e no pedido (observações), o administrador muda a ordem dos campos arrastando pela alça ⋮⋮, com o dedo no celular ou com o mouse. A ordem vale para todas as OS e pedidos da empresa e também para a impressão. Em Configurações > Observações a ordem também é mudada arrastando.

- **Menu Configurações.** Dados da empresa, Observações, E-mail da empresa, Integrações e Usuários agora ficam juntos no grupo Configurações do menu. Contas bancárias continua no Financeiro.
- **Tela Integrações.** Mostra num lugar só os serviços de fora que o ERP usa e se estão ligados: bancos de cobrança (Cora, C6), e-mail da empresa, assistente Claude, consulta de CNPJ/CEP, e os que vêm depois (WhatsApp e nota fiscal) como "em breve".
- **Observações que a empresa cria.** Em Configurações > Observações, o administrador cria os campos de observação que quiser (ex.: Senha do equipamento, Acessórios deixados, Local de entrega), escolhe se aparecem na OS, no pedido ou nos dois, a ordem, e se saem na impressão ou ficam só para a equipe. Na OS e no pedido cada campo aparece só com o nome que você deu, sem título "Observações" em cima.

- **Tipo de empresa.** Nova tela Dados da empresa (menu, só administrador) para editar os dados da empresa, escolher o tipo de empresa (Geral ou Informática / assistência técnica) e a garantia padrão em dias.
- **Ordem de serviço completa.** A OS agora tem data da OS e data de entrega (as duas podem ser mudadas), serviços e produtos em listas separadas puxando do cadastro, totais de serviços, produtos, desconto e total, condição de pagamento, garantia em dias (já vem com a garantia padrão e mostra até quando vale) e observação interna, que só a equipe vê e nunca sai na impressão. Em empresas de informática aparece também o campo Equipamentos (texto livre: qual é, modelo, nº de série, o que ficou junto), e os campos viram Problema relatado e Laudo técnico. A busca de OS também acha pelo que foi escrito em Equipamentos.
- **Fotos na OS.** Dá para tirar foto na hora pelo celular ou escolher do aparelho e anexar na OS (até 30 por OS). As fotos são reduzidas no próprio celular antes de subir, para não gastar internet. Toque na foto para ver grande ou remover.
- **Impressão da OS.** A folha impressa mostra os equipamentos, problema e laudo, as observações marcadas para imprimir, serviços e produtos separados, condição de pagamento e garantia.

- **Escolher cliente digitando.** Na OS, no pedido e no contrato, o cliente agora é escolhido digitando nome, CPF/CNPJ ou e-mail (a lista avisa quem está em atraso), em vez de uma lista enorme.
- **Novo cliente sem sair da tela.** O botão "+ Novo cliente" na OS, no pedido e no contrato abre um cadastro rápido (com busca na Receita para CNPJ). Ao salvar, o cliente já fica escolhido.
- **Pessoa física sem CPF.** Cliente pessoa física pode ser cadastrado só com nome e contato. O CPF passa a ser pedido apenas na hora de emitir boleto, com um aviso claro. Empresa continua precisando de CNPJ.
- **Histórico do cliente.** Na lista de cadastros, quem tem conta vencida aparece com uma faixa vermelha e o valor em atraso, e cada linha ganhou o botão Histórico, que abre um painel com tudo do cliente: serviços contratados (contratos com itens, valor, vencimento e reajuste), financeiro (a receber, recebido, a pagar e últimas contas), ordens de serviço e pedidos de venda. O mesmo histórico aparece ao abrir o cadastro, ao lado do formulário no computador e com um aviso no topo no celular.
- **Menu Financeiro.** Contratos, Contas a receber, Cobrança, Contas a pagar e Contas bancárias agora ficam juntos no grupo Financeiro do menu, que abre e fecha com um toque. Com o menu recolhido, o grupo aparece separado por uma linha. Relatórios continua fora do grupo.
- **Nova tela Contas a receber.** Mostra tudo o que a empresa tem a receber, de qualquer origem (contrato, OS, pedido ou lançado à mão), com busca, categoria, resumo do mês, lançamento manual (com parcelas), registro de recebimento, edição, cancelamento e emissão do boleto.
- **Cobrança só com o que precisa de ação.** A tela de Cobrança agora mostra apenas as contas vencidas e as que vencem em 7 ou 30 dias, com os dias de atraso, o total vencido e quantos clientes estão em atraso. Pagas e canceladas ficam em Contas a receber. A régua de cobrança automática (WhatsApp e e-mail) vem nas próximas etapas.
- **Menu com ícones.** Cada item do menu ganhou um ícone. No computador, o botão "Recolher menu" (no fim do menu) deixa só os ícones e dá mais espaço para a tela; o sistema lembra a sua escolha. No celular o menu continua igual, abrindo por cima da tela.
- **Cadastro: vendedor e técnico.** Além de cliente e fornecedor, o cadastro agora pode ser marcado como vendedor e técnico (pode marcar mais de um). A tela de cadastros ganhou as abas Vendedores e Técnicos, e o assistente também sabe procurar por eles.

## Versão 1.0.0 (07/12/2026, em produção)

Primeira versão no ar, no servidor da NEXTAN.

- Clientes e fornecedores, com busca de CNPJ na Receita e preenchimento do endereço pelo CEP.
- Consulta de CNPJ e CEP com serviços de reserva: se um estiver fora do ar, o sistema tenta o próximo.
- Cadastro com os botões Salvar e Voltar no fim da tela. Ao salvar, volta para a lista com o cadastro destacado no topo.
- Contratos de mensalidade, com reajuste por IPCA ou IGP-M.
- Cobrança por banco escolhido (empresa, cliente, contrato ou na emissão).
- Contas a receber e a pagar, com baixa de pagamentos.
- Ordens de serviço e pedidos de venda.
- Relatórios financeiros e painel no Início.
- E-mail da empresa: envio do boleto por e-mail e conversa com o cliente na ficha dele.
- Assistente (Claude): responde perguntas sobre o ERP e prepara ações que só são gravadas quando você confirma.
- Uso no celular em todas as telas.

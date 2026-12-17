# 4. Ordens de serviço (OS)

Menu **Ordens de serviço**. A OS acompanha o atendimento do chamado até o faturamento.

## Situações da OS

Aberta → Em andamento → Aguardando → Concluída → Faturada. Também pode ficar **Cancelada** ou **Agrupada** (quando foi juntada numa OS nova).

## O que tem numa OS

- Cliente (escolhido digitando), técnico, prioridade (baixa, normal, alta, urgente).
- **Data da OS** e **data de entrega**, as duas editáveis.
- **Serviços** e **produtos** em listas separadas, puxando do cadastro, com totais, desconto e total geral.
- **Condição de pagamento:** escolha um meio de pagamento (ex.: 7/14/21 dias) e veja as parcelas com datas e valores, ou marque as datas no calendário. Ver [Pagamento, Pix e bancos](07-pagamento-pix-bancos.md).
- **QR code do Pix** quando o pagamento é Pix à vista ou tem entrada no Pix (em testes).
- **Garantia** em dias: já vem com a garantia padrão da empresa e mostra até quando vale.
- **Observação interna:** só a equipe vê, nunca sai na impressão.
- **Observações criadas pela empresa** (ex.: Senha do equipamento, Acessórios deixados), configuradas em Configurações > Observações.
- Em empresas do tipo **Informática / assistência técnica**: campo **Equipamentos** (qual é, modelo, nº de série, o que ficou junto) e os textos viram **Problema relatado** e **Laudo técnico**. A busca de OS também acha pelo que foi escrito em Equipamentos.
- O administrador muda a **ordem dos campos** arrastando pela alça ⋮⋮. A ordem vale para todas as OS e para a impressão (em testes).

## Fotos

Tire a foto na hora pelo celular ou escolha do aparelho (até 30 por OS). As fotos são reduzidas no celular antes de subir. Toque na foto para ver grande ou remover.

## Impressão

A folha impressa mostra dados da empresa, cliente, equipamentos, problema e laudo, observações marcadas para imprimir, serviços e produtos, condição de pagamento, QR code do Pix e garantia.

## Botão Ações (em testes)

Cada OS da lista tem o botão **Ações**:

| Ação | O que faz |
| --- | --- |
| Abrir / Imprimir | Abre a OS ou a folha de impressão. |
| Enviar por e-mail | O texto vem pronto, você revisa antes de enviar. |
| Enviar por WhatsApp | Em breve. |
| Faturar | Lança as contas a receber no Financeiro. Se a OS estiver aberta vira "Concluir e faturar"; se já foi faturada, "Ver no financeiro". |
| Emitir NFS-e / NF-e | Prepara a nota (a emissão chega com o módulo Fiscal). |
| Estornar faturamento | Cancela as contas a receber e os boletos; a OS volta para concluída. |
| Agrupar com outras OS | Ver abaixo. |
| Cancelar OS | Cancela a OS. |
| Excluir | Só administrador. Some das listas, mas fica guardada no histórico. |

As ações sem volta pedem confirmação. No celular as opções sobem do rodapé.

## Agrupar OS (em testes)

1. Marque duas ou mais OS do **mesmo cliente** na lista (ou use "Agrupar com outras OS" em Ações) e clique em **Agrupar**.
2. Abre uma **OS nova já preenchida** com tudo delas (itens, equipamentos, textos, observações) para você revisar.
3. Só quando você **salva** a OS nova as originais ficam "Agrupadas" (aba Agrupadas, com link para a nova) e as fotos são copiadas. Se voltar sem salvar, nada muda.
4. Na OS gerada há **Desfazer agrupamento**: as originais voltam como estavam e a OS gerada é cancelada.
5. Se todas já estavam concluídas, a nova já fica pronta para faturar.

## Faturar

Faturar cria as **contas a receber** (uma por parcela) com as datas do meio de pagamento, que ainda podem ser mudadas antes de confirmar. Pode emitir boleto pelo banco escolhido.

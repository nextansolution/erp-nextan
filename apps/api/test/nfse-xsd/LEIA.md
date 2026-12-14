Esquemas (XSD) oficiais do Sistema Nacional NFS-e, usados só nos testes para conferir o XML montado pelo ERP.
- `atual/`: pacote de 09/02/2026 (o que vale na produção hoje).
- `rtc/`: pacote de 24/11/2026 (NT 009, reforma tributária), já usado na produção restrita.
Fonte: gov.br/nfse (Documentação técnica). Quando o governo publicar um pacote novo, adicione uma pasta.

Ajuste feito na cópia: em `atual/tiposSimples_v1.01.xsd` (série da DPS) o padrão oficial vem como `^0{0,4}\d{1,5}$`.
No XSD, `^` e `$` não são âncoras (o validador do governo, em .NET, trata como âncora; o xmllint trata como letra),
então tiramos os dois para o teste conferir o mesmo que o governo confere.

Ajuste feito em `rtc/tiposSimples_v1.01.xsd` (TVerNFSe): acrescentado `1.02`. Desde 07/12/2026 (Release 3 da NT 009)
a produção restrita recusa a DPS com `versao="1.01"` (E1235) e aceita `1.02` com o mesmo conteúdo; o pacote XSD 1.02
ainda não foi publicado. Quando sair, substitua a pasta `rtc/` por ele e tire este ajuste.

Ajuste feito em `rtc/tiposSimples_v1.01.xsd` (TSChaveNFSe e TSIdPedRegEvt): letras nas posições 46 a 49 da chave.
Desde a Release 3 da NT 009 (item 2.17 da v1.02) a chave traz série da DPS + código aleatório de 4 posições, que pode
ter letras (ex.: nota de 14/12/2026 terminada em `V3XL2`). O pedido de cancelamento vai em `versao="1.02"`, como a DPS.

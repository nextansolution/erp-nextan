Esquemas (XSD) oficiais do Sistema Nacional NFS-e, usados só nos testes para conferir o XML montado pelo ERP.
- `atual/`: pacote de 09/02/2026 (o que vale na produção hoje).
- `rtc/`: pacote de 24/11/2026 (NT 009, reforma tributária), já usado na produção restrita.
Fonte: gov.br/nfse (Documentação técnica). Quando o governo publicar um pacote novo, adicione uma pasta.

Ajuste feito na cópia: em `atual/tiposSimples_v1.01.xsd` (série da DPS) o padrão oficial vem como `^0{0,4}\d{1,5}$`.
No XSD, `^` e `$` não são âncoras (o validador do governo, em .NET, trata como âncora; o xmllint trata como letra),
então tiramos os dois para o teste conferir o mesmo que o governo confere.

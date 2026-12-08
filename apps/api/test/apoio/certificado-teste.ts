import forge from 'node-forge';

/** Gera um certificado A1 de mentira (.pfx em base64), no formato ICP-Brasil "NOME:CNPJ". */
export function gerarPfxTeste(cnpj = '11222333000181', senha = 'senha123', validoAte = new Date(Date.now() + 365 * 864e5)) {
  const chaves = forge.pki.rsa.generateKeyPair(1024);
  const cert = forge.pki.createCertificate();
  cert.publicKey = chaves.publicKey;
  cert.serialNumber = '01';
  cert.validity.notBefore = new Date(Date.now() - 864e5);
  cert.validity.notAfter = validoAte;
  const nome = [{ name: 'commonName', value: `EMPRESA TESTE LTDA:${cnpj}` }];
  cert.setSubject(nome);
  cert.setIssuer(nome);
  cert.sign(chaves.privateKey, forge.md.sha256.create());
  const p12 = forge.pkcs12.toPkcs12Asn1(chaves.privateKey, [cert], senha, { algorithm: '3des' });
  return { pfx: forge.util.encode64(forge.asn1.toDer(p12).getBytes()), senha };
}

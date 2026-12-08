import forge from 'node-forge';
import { SignedXml } from 'xml-crypto';

/**
 * Certificado digital A1 (arquivo .pfx/.p12 + senha). O governo usa o mesmo certificado
 * para duas coisas: abrir a conexão segura (mTLS) e assinar o XML da DPS.
 * Usamos o node-forge para abrir o .pfx porque muitos A1 ainda vêm com algoritmos antigos
 * que o OpenSSL 3 do Node não abre sozinho.
 */
export interface CertificadoA1 {
  certPem: string;
  chavePem: string;
  titular: string;
  /** CNPJ ou CPF que aparece no certificado ICP-Brasil (quando dá para achar). */
  documento: string | null;
  validoAte: Date;
}

export function abrirCertificado(pfxBase64: string, senha: string): CertificadoA1 {
  let p12: forge.pkcs12.Pkcs12Pfx;
  try {
    const der = forge.util.decode64(pfxBase64.replace(/^data:[^,]*,/, '').replace(/\s/g, ''));
    p12 = forge.pkcs12.pkcs12FromAsn1(forge.asn1.fromDer(der), senha);
  } catch (e: any) {
    if (/mac|password|invalid/i.test(String(e?.message))) throw new Error('Senha do certificado errada, ou o arquivo não é um certificado A1 (.pfx/.p12).');
    throw new Error('Não consegui abrir o certificado. Envie o arquivo .pfx ou .p12 do certificado A1.');
  }
  const chaves = [
    ...(p12.getBags({ bagType: forge.pki.oids.pkcs8ShroudedKeyBag })[forge.pki.oids.pkcs8ShroudedKeyBag] ?? []),
    ...(p12.getBags({ bagType: forge.pki.oids.keyBag })[forge.pki.oids.keyBag] ?? []),
  ];
  const certs = (p12.getBags({ bagType: forge.pki.oids.certBag })[forge.pki.oids.certBag] ?? []).map((b) => b.cert!).filter(Boolean);
  const chave = chaves[0]?.key as forge.pki.rsa.PrivateKey | undefined;
  if (!chave) throw new Error('O arquivo não tem a chave privada do certificado.');
  // O certificado da empresa é o que combina com a chave (os outros são da cadeia da autoridade).
  const cert =
    certs.find((c) => {
      const pub = c.publicKey as forge.pki.rsa.PublicKey;
      return pub.n?.equals(chave.n) && pub.e?.equals(chave.e);
    }) ?? certs[0];
  if (!cert) throw new Error('O arquivo não tem o certificado.');

  const cn = String(cert.subject.getField('CN')?.value ?? '');
  // ICP-Brasil: o CN costuma ser "RAZAO SOCIAL:12345678000190".
  const documento = cn.match(/:(\d{14}|\d{11})$/)?.[1] ?? null;
  return {
    certPem: forge.pki.certificateToPem(cert),
    chavePem: forge.pki.privateKeyToPem(chave),
    titular: cn.replace(/:\d+$/, '') || cn,
    documento,
    validoAte: cert.validity.notAfter,
  };
}

/** Certificado sem as linhas BEGIN/END, como vai no <X509Certificate>. */
const certBase64 = (pem: string) => pem.replace(/-----(BEGIN|END) CERTIFICATE-----/g, '').replace(/\s/g, '');

/**
 * Assina o elemento `elemento` (infDPS, infPedReg) com XMLDSig: assinatura envelopada,
 * canonicalização C14N, RSA-SHA1, como o Sistema Nacional NFS-e pede. A <Signature> entra
 * logo depois do elemento assinado.
 */
export function assinarXml(xml: string, elemento: 'infDPS' | 'infPedReg', cert: Pick<CertificadoA1, 'certPem' | 'chavePem'>): string {
  const sig = new SignedXml({
    privateKey: cert.chavePem,
    publicCert: cert.certPem,
    signatureAlgorithm: 'http://www.w3.org/2000/09/xmldsig#rsa-sha1',
    canonicalizationAlgorithm: 'http://www.w3.org/TR/2001/REC-xml-c14n-20010315',
  });
  sig.getKeyInfoContent = () => `<X509Data><X509Certificate>${certBase64(cert.certPem)}</X509Certificate></X509Data>`;
  sig.addReference({
    xpath: `//*[local-name(.)='${elemento}']`,
    transforms: ['http://www.w3.org/2000/09/xmldsig#enveloped-signature', 'http://www.w3.org/TR/2001/REC-xml-c14n-20010315'],
    digestAlgorithm: 'http://www.w3.org/2000/09/xmldsig#sha1',
  });
  sig.computeSignature(xml, { location: { reference: `//*[local-name(.)='${elemento}']`, action: 'after' } });
  return sig.getSignedXml();
}

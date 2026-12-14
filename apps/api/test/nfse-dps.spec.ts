import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SignedXml } from 'xml-crypto';
import { abrirCertificado, assinarXml } from '../src/nfse/certificado';
import { DadosDps, idDps, lerNfse, montarCancelamento, montarDps } from '../src/nfse/dps';
import { gerarPfxTeste } from './apoio/certificado-teste';

const temXmllint = (() => {
  try {
    execFileSync('xmllint', ['--version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
})();
const pasta = mkdtempSync(join(tmpdir(), 'dps-'));

/** Confere o XML contra o XSD oficial do governo (precisa do xmllint instalado). */
function validar(xml: string, leiaute: 'atual' | 'rtc', esquema = 'DPS_v1.01.xsd') {
  const arq = join(pasta, `x${Math.random()}.xml`);
  writeFileSync(arq, xml);
  try {
    execFileSync('xmllint', ['--noout', '--nonet', '--schema', join(__dirname, 'nfse-xsd', leiaute, esquema), arq], { stdio: 'pipe' });
  } catch (e: any) {
    throw new Error(String(e.stderr));
  }
}
const seTiver = temXmllint ? it : it.skip;

const base = (extra: Partial<DadosDps> = {}): DadosDps => ({
  ambiente: 'homologacao',
  leiaute: 'rtc',
  emitidaEm: new Date('2026-12-08T15:00:00Z'),
  serie: '1',
  numero: 7,
  competencia: '2026-12-08',
  prestador: { cnpj: '11222333000181', inscricaoMunicipal: '12345', codigoMunicipio: '3550308', telefone: '(11) 99999-0000', email: 'nf@nextan.com.br', opcaoSimples: '3', regimeApuracaoSimples: '1', regimeEspecial: '0' },
  tomador: {
    documento: '529.982.247-25',
    nome: 'Cliente & Filhos <Teste>',
    endereco: { codigoIbge: '3550308', cep: '01310-100', logradouro: 'Av. Paulista', numero: '1000', complemento: null, bairro: 'Bela Vista' },
    email: 'cliente@exemplo.com',
  },
  servico: { codigoMunicipioPrestacao: '3550308', codigoTributacao: '010701', descricao: 'Contrato 1 · Suporte · 12/2026' },
  valores: { valor: '400', issRetido: false, percentualTributosSimples: '6' },
  ...extra,
});

describe('NFS-e Nacional: DPS', () => {
  const { pfx, senha } = gerarPfxTeste();
  const cert = abrirCertificado(pfx, senha);

  it('abre o certificado A1 e acha o CNPJ, o titular e a validade', () => {
    expect(cert.documento).toBe('11222333000181');
    expect(cert.titular).toBe('EMPRESA TESTE LTDA');
    expect(cert.validoAte.getTime()).toBeGreaterThan(Date.now());
    expect(() => abrirCertificado(pfx, 'errada')).toThrow(/Senha do certificado errada/);
  });

  it('monta o Id da DPS no formato do governo (45 caracteres)', () => {
    const id = idDps('3550308', '11222333000181', '1', 7);
    expect(id).toBe('DPS355030821122233300018100001000000000000007');
    expect(id).toHaveLength(45);
  });

  it('escapa texto e põe a hora de Brasília', () => {
    const { xml } = montarDps(base());
    expect(xml).toContain('<xNome>Cliente &amp; Filhos &lt;Teste&gt;</xNome>');
    expect(xml).toContain('<dhEmi>2026-12-08T12:00:00-03:00</dhEmi>');
    expect(xml).toContain('<CPF>52998224725</CPF>');
    expect(xml).toContain('<pTotTribSN>6.00</pTotTribSN>');
  });

  seTiver('passa no XSD da produção restrita (leiaute da reforma, NT 009) já assinada', () => {
    const { xml } = montarDps(base());
    // Produção restrita (Release 3 da NT 009, desde 07/12/2026) só aceita a versão 1.02.
    expect(xml).toContain('versao="1.02"');
    const assinado = assinarXml(xml, 'infDPS', cert);
    validar(assinado, 'rtc');
  });

  seTiver('passa no XSD da produção atual', () => {
    const { xml } = montarDps(base({ leiaute: 'atual', ambiente: 'producao' }));
    expect(xml).not.toContain('indDest');
    expect(xml).toContain('versao="1.01"');
    validar(assinarXml(xml, 'infDPS', cert), 'atual');
  });

  seTiver('sem tomador e com empresa fora do Simples, ISS retido e alíquota', () => {
    const d = base({ tomador: null });
    d.prestador.opcaoSimples = '1';
    d.valores = { valor: '99.9', issRetido: true, aliquotaIss: '2' };
    d.valores = { ...d.valores, percentualTributosSimples: '13.45' };
    const { xml } = montarDps(d);
    // Não optante: percentuais federal/estadual/municipal, nunca indTotTrib nem pTotTribSN (E0713).
    expect(xml).toContain('<pTotTrib><pTotTribFed>13.45</pTotTribFed><pTotTribEst>0.00</pTotTribEst><pTotTribMun>2.00</pTotTribMun></pTotTrib>');
    expect(xml).not.toContain('indTotTrib');
    expect(xml).toContain('<tpRetISSQN>2</tpRetISSQN><pAliq>2.00</pAliq>');
    expect(xml).not.toContain('regApTribSN');
    validar(assinarXml(xml, 'infDPS', cert), 'rtc');
  });

  seTiver('MEI: total de tributos com o indicador "não informar"', () => {
    const d = base();
    d.prestador.opcaoSimples = '2';
    d.prestador.regimeApuracaoSimples = null;
    const { xml } = montarDps(d);
    expect(xml).toContain('<totTrib><indTotTrib>0</indTotTrib></totTrib>');
    validar(assinarXml(xml, 'infDPS', cert), 'rtc');
  });

  it('a assinatura confere com o certificado', () => {
    const assinado = assinarXml(montarDps(base()).xml, 'infDPS', cert);
    expect(assinado).toMatch(/<\/infDPS><Signature xmlns="http:\/\/www.w3.org\/2000\/09\/xmldsig#">/);
    const v = new SignedXml({ publicCert: cert.certPem, getCertFromKeyInfo: () => null });
    v.loadSignature(assinado.match(/<Signature[\s\S]*<\/Signature>/)![0]);
    expect(v.checkSignature(assinado)).toBe(true);
  });

  seTiver('monta o pedido de cancelamento no XSD', () => {
    const chave = `355030${'11222333000181'}${'1'.repeat(30)}`;
    const { xml, id } = montarCancelamento({ ambiente: 'homologacao', emitidoEm: new Date(), cnpj: '11222333000181', chaveAcesso: chave, codigoMotivo: '2', motivo: 'Serviço não prestado' });
    expect(id).toBe(`PRE${chave}101101`);
    expect(xml).toContain('versao="1.01"');
    validar(assinarXml(xml, 'infPedReg', cert), 'rtc', 'pedRegEvento_v1.01.xsd');
  });

  seTiver('cancela nota com a chave nova (letras nas posições 46 a 49) na versão 1.02', () => {
    const chave = `412550622608292960001800000000000004261${'200001'}V3XL2`;
    expect(chave).toHaveLength(50);
    const { xml } = montarCancelamento({ ambiente: 'homologacao', emitidoEm: new Date(), cnpj: '11222333000181', chaveAcesso: chave, codigoMotivo: '1', motivo: 'Erro na emissão da nota', leiaute: 'rtc' });
    expect(xml).toContain('<pedRegEvento xmlns="http://www.sped.fazenda.gov.br/nfse" versao="1.02">');
    validar(assinarXml(xml, 'infPedReg', cert), 'rtc', 'pedRegEvento_v1.01.xsd');
  });

  it('lê número e chave da NFS-e devolvida', () => {
    const xml = `<NFSe xmlns="http://www.sped.fazenda.gov.br/nfse" versao="1.01"><infNFSe Id="NFS${'1'.repeat(50)}"><nNFSe>42</nNFSe><dhProc>2026-12-08T12:00:01-03:00</dhProc></infNFSe></NFSe>`;
    expect(lerNfse(xml)).toEqual({ numero: '42', chave: '1'.repeat(50), dataProcessamento: '2026-12-08T12:00:01-03:00' });
  });
});

/**
 * NFS-e Nacional: configuração com certificado A1, emissão junto com o boleto do contrato,
 * erros do governo, nota sem resposta, cancelamento e isolamento entre empresas.
 * O governo (Sefin Nacional) é simulado: o teste confere o XML que chegaria lá.
 */
const OWNER_URL = process.env.TEST_MIGRATION_DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/erp_nextan_test';
const APP_URL = process.env.TEST_DATABASE_URL ?? 'postgres://erp_app:erp_app@localhost:5432/erp_nextan_test';
process.env.DATABASE_URL = APP_URL;
process.env.PERMITIR_CADASTRO = 'true';
process.env.ROTINAS_DESLIGADAS = 'true';
process.env.EMAIL_SIMULADO = 'true';

import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Pool } from 'pg';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { rodarMigracoes } from '../src/db/migrate';
import { TransporteEmail, TransporteSimulado } from '../src/email/transporte';
import { compactar, descompactar, RespostaHttp, TransporteSefin } from '../src/nfse/sefin';
import { gerarPfxTeste } from './apoio/certificado-teste';

/** Governo de mentira: guarda o que recebeu e responde o que o teste mandar. */
class SefinFalsa {
  chamadas: { metodo: string; caminho: string; corpo?: any }[] = [];
  respostas: (RespostaHttp | Error)[] = [];
  numero = 100;
  async enviar(_amb: string, metodo: string, caminho: string, _cred: unknown, corpo?: any): Promise<RespostaHttp> {
    this.chamadas.push({ metodo, caminho, corpo });
    const r = this.respostas.shift();
    if (r instanceof Error) throw r;
    if (r) return r;
    if (metodo === 'POST' && caminho === 'nfse') return this.autorizar(descompactar(corpo.dpsXmlGZipB64));
    if (metodo === 'POST' && caminho.endsWith('/eventos')) return { status: 201, corpo: { eventoXmlGZipB64: compactar('<evento/>') } };
    return { status: 404, corpo: {} };
  }
  autorizar(dps: string): RespostaHttp {
    const chave = `355030821122233300018100000${String(++this.numero).padStart(23, '0')}`;
    // Como o governo devolve: dados da nota, emitente e valores, e a DPS dentro do infNFSe.
    const semDeclaracao = dps.replace(/^<\?xml[^>]*\?>/, '');
    const xml =
      `<NFSe xmlns="http://www.sped.fazenda.gov.br/nfse" versao="1.01"><infNFSe Id="NFS${chave}"><xLocEmi>São Paulo</xLocEmi><xLocPrestacao>São Paulo</xLocPrestacao>` +
      `<nNFSe>${this.numero}</nNFSe><xLocIncid>São Paulo</xLocIncid><xTribNac>Suporte técnico</xTribNac><ambGer>2</ambGer><dhProc>2026-12-08T12:00:00-03:00</dhProc>` +
      `<emit><CNPJ>11222333000181</CNPJ><xNome>NEXTAN &amp; CIA</xNome><enderNac><xLgr>Rua A</xLgr><nro>1</nro><xBairro>Centro</xBairro><cMun>3550308</cMun><UF>SP</UF><CEP>01001000</CEP></enderNac></emit>` +
      `<valores><vBC>300.00</vBC><vLiq>300.00</vLiq></valores>${semDeclaracao}</infNFSe></NFSe>`;
    return { status: 201, corpo: { chaveAcesso: chave, idDps: dps.match(/Id="(DPS\d+)"/)?.[1], nfseXmlGZipB64: compactar(xml) } };
  }
  ultimaDps() {
    const c = [...this.chamadas].reverse().find((x) => x.caminho === 'nfse');
    return descompactar(c!.corpo.dpsXmlGZipB64);
  }
}

describe('NFS-e Nacional', () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  let A: string;
  let B: string;
  let sefin: SefinFalsa;
  let caixa: TransporteSimulado;
  let cliente: string;
  let contrato: any;
  const cert = gerarPfxTeste('11222333000181');

  const como = (token: string) => ({
    get: (url: string) => http.get(`/api${url}`).set('Authorization', `Bearer ${token}`),
    post: (url: string, corpo: object = {}) => http.post(`/api${url}`).set('Authorization', `Bearer ${token}`).send(corpo),
    put: (url: string, corpo: object) => http.put(`/api${url}`).set('Authorization', `Bearer ${token}`).send(corpo),
    patch: (url: string, corpo: object) => http.patch(`/api${url}`).set('Authorization', `Bearer ${token}`).send(corpo),
  });
  const notas = async (q = '') => (await como(A).get(`/nfse/notas${q}`)).body.dados as any[];

  beforeAll(async () => {
    const owner = new Pool({ connectionString: OWNER_URL });
    await owner.query('drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;');
    await owner.end();
    await rodarMigracoes(OWNER_URL);
    sefin = new SefinFalsa();
    const mod = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(TransporteSefin)
      .useValue(sefin)
      .compile();
    app = mod.createNestApplication();
    app.setGlobalPrefix('api');
    await app.init();
    http = request(app.getHttpServer());
    caixa = app.get(TransporteEmail) as TransporteSimulado;

    const a = await http.post('/api/auth/cadastro').send({ empresa: { razaoSocial: 'NEXTAN', cnpj: '11222333000181' }, admin: { nome: 'Admin A', email: 'a@a.com', senha: 'senha-forte-123' } });
    A = a.body.token;
    const b = await http.post('/api/auth/cadastro').send({ empresa: { razaoSocial: 'Outra', cnpj: '11444777000161' }, admin: { nome: 'Admin B', email: 'b@b.com', senha: 'senha-forte-123' } });
    B = b.body.token;
    await como(A).post('/contas-bancarias', { nome: 'Testes', provedor: 'SIMULADO' });
    await como(A).put('/email/conta', { nomeRemetente: 'NEXTAN', endereco: 'fin@nextan.com.br', usuario: 'fin@nextan.com.br', senha: 'x', smtpHost: 'mail.nextan.com.br' });
  });

  afterAll(async () => {
    await app?.close();
  });

  it('começa sem configuração e diz o que falta', async () => {
    const r = await como(A).get('/nfse/config');
    expect(r.body.configurada).toBe(false);
    expect(r.body.pendencias).toHaveLength(3);
  });

  it('recusa certificado com senha errada ou de outro CNPJ', async () => {
    const errada = await como(A).put('/nfse/config', { certificado: { pfx: cert.pfx, senha: 'nada' } });
    expect(errada.status).toBe(400);
    expect(errada.body.message).toMatch(/Senha do certificado errada/);
    const outro = gerarPfxTeste('99888777000100');
    const r = await como(A).put('/nfse/config', { certificado: outro });
    expect(r.status).toBe(400);
    expect(r.body.message).toMatch(/é do CNPJ 99888777000100/);
  });

  it('guarda a configuração e o certificado, que nunca volta para a tela', async () => {
    const r = await como(A).put('/nfse/config', {
      certificado: cert,
      codigoMunicipio: '3550308',
      cidade: 'São Paulo',
      uf: 'SP',
      inscricaoMunicipal: '12345',
      opcaoSimples: '3',
      codigoTributacao: '01.07.01',
      percentualTributosSimples: '6,5',
    });
    expect(r.status).toBe(200);
    expect(r.body.pendencias).toEqual([]);
    expect(r.body.codigoTributacao).toBe('010701');
    expect(r.body.percentualTributosSimples).toBe('6.50');
    expect(r.body.certificado).toMatchObject({ titular: 'EMPRESA TESTE LTDA', documento: '11222333000181' });
    expect(JSON.stringify(r.body)).not.toContain(cert.pfx.slice(0, 40));
    expect(r.body.ambiente).toBe('homologacao');
    // Outra empresa não vê nada.
    expect((await como(B).get('/nfse/config')).body.configurada).toBe(false);
  });

  it('testa a conexão com o governo sem emitir nada', async () => {
    const r = await como(A).post('/nfse/config/testar');
    expect(r.body.ok).toBe(true);
    expect(sefin.chamadas.at(-1)).toMatchObject({ metodo: 'GET' });
    sefin.respostas.push({ status: 403, corpo: {} });
    const recusado = await como(A).post('/nfse/config/testar');
    expect(recusado.body.ok).toBe(false);
    expect(recusado.body.etapas.at(-1).detalhe).toMatch(/recusou o certificado/);
  });

  it('contrato sem a opção de NFS-e: o boleto sai sem nota', async () => {
    const item = (await como(A).post('/itens', { codigo: 'SUP', descricao: 'Suporte', tipo: 'SERVICO', preco: 300, codigoServico: '010702' })).body;
    cliente = (
      await como(A).post('/pessoas', {
        tipoPessoa: 'PJ',
        documento: '11444777000161',
        nome: 'Cliente Empresa',
        email: 'cli@cliente.com',
        cep: '01310100',
        logradouro: 'Av. Paulista',
        numero: '1000',
        bairro: 'Bela Vista',
        cidade: 'São Paulo',
        uf: 'SP',
        codigoIbge: '3550308',
      })
    ).body.id;
    contrato = (await como(A).post('/contratos', { clienteId: cliente, descricao: 'Suporte mensal', dataInicio: '2026-01-01', diaVencimento: 10, itens: [{ itemId: item.id, descricao: 'Suporte', valorUnitario: 300 }] })).body;
    expect(contrato.notaFiscal).toBe('NENHUMA');
    const r = await como(A).post('/rotinas/cobranca', { hoje: '2026-01-02' });
    expect(r.body.emitidas).toBe(1);
    expect(await notas()).toHaveLength(0);
  });

  it('contrato com a NFS-e marcada: emite junto com o boleto e o número vai no e-mail', async () => {
    const nfe = await como(A).patch(`/contratos/${contrato.id}`, { notaFiscal: 'NFE' });
    expect(nfe.status).toBe(400);
    await como(A).patch(`/contratos/${contrato.id}`, { notaFiscal: 'NFSE' });
    const antes = caixa.enviados.length;
    const r = await como(A).post('/rotinas/cobranca', { hoje: '2026-02-01' });
    expect(r.body.emitidas).toBe(1);
    const lista = await notas();
    expect(lista).toHaveLength(1);
    expect(lista[0]).toMatchObject({ status: 'EMITIDA', numero: '101', valor: '300.00', ambiente: 'homologacao', cliente: { nome: 'Cliente Empresa' } });
    expect(lista[0].chaveAcesso).toHaveLength(50);

    const dps = sefin.ultimaDps();
    expect(dps.startsWith('<?xml version="1.0" encoding="UTF-8"?><DPS')).toBe(true);
    expect(dps).toContain('<tpAmb>2</tpAmb>');
    // O código do serviço do contrato vence o padrão da empresa.
    expect(dps).toContain('<cTribNac>010702</cTribNac>');
    expect(dps).toContain('<CNPJ>11444777000161</CNPJ><xNome>Cliente Empresa</xNome>');
    expect(dps).toContain('<vServ>300.00</vServ>');
    expect(dps).toContain('<SignatureValue>');
    if (temXmllint()) validarXsd(dps);

    const email = caixa.enviados.slice(antes).at(-1)!.mensagem;
    expect(email.texto).toContain('Nota fiscal de serviço (NFS-e) nº 101 (ambiente de testes, sem valor fiscal)');
    expect(email.texto).toContain(lista[0].chaveAcesso);
    // O XML da nota vai anexado ao e-mail do boleto.
    expect(email.anexos?.[0]).toMatchObject({ nome: expect.stringMatching(/^NFSe-101-.+\.xml$/), tipo: 'application/xml' });
    // A conta a receber mostra a nota (no lugar de "Emitir nota fiscal").
    const contas = (await como(A).get(`/lancamentos?contratoId=${contrato.id}&porPagina=50`)).body.dados;
    expect(contas.find((x: any) => x.nota)?.nota).toMatchObject({ id: lista[0].id, numero: '101', status: 'EMITIDA' });

    // Rodar de novo não gera nota em dobro.
    await como(A).post('/rotinas/cobranca', { hoje: '2026-02-01' });
    expect(await notas()).toHaveLength(1);
    // A segunda DPS ganha o número seguinte.
    expect(dps).toContain('<nDPS>1</nDPS>');
  });

  it('contrato com a nota desligada não emite', async () => {
    await como(A).patch(`/contratos/${contrato.id}`, { notaFiscal: 'NENHUMA' });
    await como(A).post('/rotinas/cobranca', { hoje: '2026-03-01' });
    expect(await notas()).toHaveLength(1);
    await como(A).patch(`/contratos/${contrato.id}`, { notaFiscal: 'NFSE' });
  });

  it('erro do governo fica na nota, com a mensagem; dá para emitir de novo pela conta a receber', async () => {
    const l = (await como(A).get(`/lancamentos?contratoId=${contrato.id}&porPagina=50`)).body.dados.find((x: any) => x.competencia === '2026-03-01');
    sefin.respostas.push({ status: 400, corpo: { erros: [{ codigo: 'E0312', descricao: 'Código de tributação nacional inexistente' }] } });
    const r = await como(A).post(`/nfse/lancamentos/${l.id}`);
    expect(r.body.status).toBe('ERRO');
    // Diz que o erro veio do governo e de qual documento é a nota.
    expect(r.body.erro).toBe('Recusada pelo governo (Sefin Nacional): E0312 - Código de tributação nacional inexistente');
    expect(r.body.documento).toMatch(/^Contrato · .+ · /);
    const de2 = await como(A).post(`/nfse/lancamentos/${l.id}`);
    expect(de2.body.status).toBe('EMITIDA');
    // A nova tentativa reaproveita a DPS recusada: mesmo número e mesma linha da lista (não cria outra).
    expect(de2.body.id).toBe(r.body.id);
    expect(de2.body.numeroDps).toBe(r.body.numeroDps);
    expect(de2.body.erro).toBeNull();
    expect(sefin.ultimaDps()).toContain(`<nDPS>${r.body.numeroDps}</nDPS>`);
    expect((await como(A).get('/nfse/notas?status=ERRO')).body.dados.filter((x: any) => x.lancamentoId === l.id)).toHaveLength(0);
    // Filtro com mais de uma situação.
    const vivas = (await como(A).get('/nfse/notas?status=EMITIDA,PENDENTE')).body.dados;
    expect(vivas.length).toBeGreaterThan(0);
    expect(vivas.every((x: any) => ['EMITIDA', 'PENDENTE'].includes(x.status))).toBe(true);
    expect((await como(A).get('/nfse/notas?status=XYZ')).status).toBe(400);
  });

  it('sem resposta do governo a nota fica pendente; "Atualizar" busca a nota lá', async () => {
    const l = (await como(A).post('/lancamentos', { tipo: 'RECEBER', pessoaId: cliente, descricao: 'Visita técnica', valor: '150', vencimento: '2026-12-20' })).body;
    const lancId = l.id ?? l[0]?.id;
    sefin.respostas.push(new Error('socket hang up'));
    const r = await como(A).post(`/nfse/lancamentos/${lancId}`);
    expect(r.body.status).toBe('PENDENTE');
    expect(r.body.erro).toMatch(/Sem resposta do governo/);
    // Enquanto pendente, pedir de novo devolve a mesma nota (sem duplicar).
    expect((await como(A).post(`/nfse/lancamentos/${lancId}`)).body.id).toBe(r.body.id);

    const auto = sefin.autorizar(sefin.ultimaDps());
    sefin.respostas.push({ status: 200, corpo: { chaveAcesso: auto.corpo.chaveAcesso } }, auto);
    const at = await como(A).post(`/nfse/notas/${r.body.id}/atualizar`);
    expect(at.body.status).toBe('EMITIDA');
    expect(at.body.chaveAcesso).toBe(auto.corpo.chaveAcesso);
    // O código de tributação veio do padrão da empresa (lançamento avulso).
    expect(sefin.ultimaDps()).toContain('<cTribNac>010701</cTribNac>');
  });

  it('nota avulsa: cliente, serviço do cadastro, descrição e valor, sem conta a receber', async () => {
    const item = (await como(A).post('/itens', { codigo: 'CONS', descricao: 'Consultoria', tipo: 'SERVICO', preco: 500, codigoServico: '170101' })).body;
    expect((await como(A).post('/nfse/notas', { pessoaId: cliente, descricao: 'x', valor: '0' })).status).toBe(400);
    const r = await como(A).post('/nfse/notas', { pessoaId: cliente, itemId: item.id, descricao: 'Consultoria em redes, 4 horas', valor: '1.250,50' });
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ status: 'EMITIDA', valor: '1250.50', lancamentoId: null, codigoTributacao: '170101' });
    expect(sefin.ultimaDps()).toContain('<xDescServ>Consultoria em redes, 4 horas</xDescServ>');
    // Sem serviço do cadastro, vale o código padrão da empresa.
    const r2 = await como(A).post('/nfse/notas', { pessoaId: cliente, descricao: 'Instalação de rede', valor: 300 });
    expect(r2.body.codigoTributacao).toBe('010701');
  });

  it('OS: emite agora com os serviços da OS (sem produtos, desconto proporcional) e não duplica', async () => {
    const item = (await como(A).post('/itens', { codigo: 'FORM', descricao: 'Formatação', tipo: 'SERVICO', preco: 100, codigoServico: '140101' })).body;
    const os = (
      await como(A).post('/ordens-servico', {
        clienteId: cliente,
        solicitacao: 'Computador lento',
        desconto: '30',
        itens: [
          { itemId: item.id, tipo: 'SERVICO', descricao: 'Formatação', quantidade: '2', valorUnitario: '100' },
          { tipo: 'PRODUTO', descricao: 'Memória 8 GB', quantidade: '1', valorUnitario: '100' },
        ],
      })
    ).body;
    const d = await como(A).get(`/nfse/os/${os.id}`);
    // Serviços 200 de 300: leva 2/3 do desconto de 30 (20).
    expect(d.body).toMatchObject({ numeroOs: os.numero, valor: '180.00', codigoTributacao: '140101', notaExistente: null, cliente: { id: cliente } });
    expect(d.body.descricao).toBe(`OS ${os.numero} - 2 x Formatação`);

    const r = await como(A).post(`/nfse/os/${os.id}`);
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ status: 'EMITIDA', osId: os.id, valor: '180.00', codigoTributacao: '140101', lancamentoId: null });
    expect(r.body.documento).toMatch(new RegExp(`^OS ${os.numero} · `));
    expect(sefin.ultimaDps()).not.toContain('Memória');
    expect((await como(A).post(`/nfse/os/${os.id}`)).body.id).toBe(r.body.id);
    expect((await como(A).get(`/nfse/os/${os.id}`)).body.notaExistente).toMatchObject({ id: r.body.id, status: 'EMITIDA' });
  });

  it('OS pela tela de emissão: usa a descrição, o valor e o código revisados', async () => {
    const os = (await como(A).post('/ordens-servico', { clienteId: cliente, solicitacao: 'Rede caindo', itens: [{ tipo: 'SERVICO', descricao: 'Visita', valorUnitario: '150' }] })).body;
    expect((await como(A).post(`/nfse/os/${os.id}`, { valor: '0' })).status).toBe(400);
    const r = await como(A).post(`/nfse/os/${os.id}`, { descricao: 'Manutenção da rede do escritório', valor: '1.200,00', codigoTributacao: '01.07.01' });
    expect(r.body).toMatchObject({ status: 'EMITIDA', osId: os.id, valor: '1200.00', codigoTributacao: '010701' });
    expect(sefin.ultimaDps()).toContain('<xDescServ>Manutenção da rede do escritório</xDescServ>');
  });

  it('OS só com produtos não emite NFS-e; outra empresa não enxerga a OS', async () => {
    const os = (await como(A).post('/ordens-servico', { clienteId: cliente, solicitacao: 'Troca de peça', itens: [{ tipo: 'PRODUTO', descricao: 'Fonte', valorUnitario: '90' }] })).body;
    const r = await como(A).post(`/nfse/os/${os.id}`);
    expect(r.status).toBe(400);
    expect(r.body.message).toMatch(/serviços/);
    expect(r.body.message).toMatch(new RegExp(`^Barrada pelo ERP \\(OS ${os.numero} · `));
    expect((await como(B).get(`/nfse/os/${os.id}`)).status).toBe(404);
  });

  it('IM vazia na configuração: a nota sai sem IM, e o erro E0120 explica como resolver', async () => {
    expect(sefin.ultimaDps()).toContain('<IM>12345</IM>');
    sefin.respostas.push({ status: 400, corpo: { erros: [{ codigo: 'E0120', descricao: 'IM do prestador não deve ser informado' }] } });
    const recusada = await como(A).post('/nfse/notas', { pessoaId: cliente, descricao: 'Instalação de rede', valor: 300 });
    expect(recusada.body.status).toBe('ERRO');
    expect(recusada.body.erro).toMatch(/apague a inscrição municipal/);
    const owner = new Pool({ connectionString: OWNER_URL });
    await owner.query(`update empresas set inscricao_municipal = '99999' where cnpj = '11222333000181'`);
    await owner.end();
    await como(A).put('/nfse/config', { inscricaoMunicipal: '' });
    const r = await como(A).post('/nfse/notas', { pessoaId: cliente, descricao: 'Instalação de rede', valor: 300 });
    expect(r.body.status).toBe('EMITIDA');
    expect(sefin.ultimaDps()).not.toContain('<IM>');
    expect(sefin.ultimaDps()).toContain('<pTotTribSN>6.50</pTotTribSN>');
    // ME/EPP sem o percentual: não trava a emissão, a nota vai com 6% (1ª faixa do Simples para serviços).
    const sem = await como(A).put('/nfse/config', { percentualTributosSimples: '' });
    expect(sem.body.pendencias).toEqual([]);
    expect((await como(A).post('/nfse/notas', { pessoaId: cliente, descricao: 'Instalação', valor: 10 })).body.status).toBe('EMITIDA');
    expect(sefin.ultimaDps()).toContain('<pTotTribSN>6.00</pTotTribSN>');
    await como(A).put('/nfse/config', { percentualTributosSimples: '6,5' });
  });

  it('DANFSe: dados para imprimir lidos do XML autorizado', async () => {
    const [n] = await notas('?status=EMITIDA');
    const d = await como(A).get(`/nfse/notas/${n.id}/danfse`);
    expect(d.status).toBe(200);
    expect(d.body).toMatchObject({
      chave: n.chaveAcesso,
      numero: n.numero,
      ambiente: 'homologacao',
      municipioEmissor: 'São Paulo',
      prestador: { documento: '11222333000181', nome: 'NEXTAN & CIA', endereco: { cep: '01001000', uf: 'SP' } },
      servico: { descricaoTributacao: 'Suporte técnico' },
      valores: { liquido: '300.00' },
    });
    expect(d.body.servico.descricao).toBeTruthy();
    expect(d.body.tributosAproximados).toMatch(/Simples Nacional/);
    expect((await como(B).get(`/nfse/notas/${n.id}/danfse`)).status).toBe(404);
  });

  it('envia a nota autorizada por e-mail com o XML anexado', async () => {
    const [n] = await notas('?status=EMITIDA');
    const antes = caixa.enviados.length;
    const r = await como(A).post(`/nfse/notas/${n.id}/email`, { para: ['cliente@exemplo.com'] });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ status: 'ENVIADA', para: 'cliente@exemplo.com' });
    const m = caixa.enviados.slice(antes).at(-1)!.mensagem;
    expect(m.assunto).toContain(`nota fiscal de serviço nº ${n.numero}`);
    expect(m.anexos?.[0].nome).toMatch(/\.xml$/);
    expect(String(m.anexos?.[0].conteudo)).toContain('<nNFSe>');
    expect((await como(A).post(`/nfse/notas/${n.id}/email`, { para: ['x'] })).status).toBe(400);
  });

  it('cancela a nota no governo com motivo', async () => {
    const [n] = await notas('?status=EMITIDA');
    expect((await como(A).post(`/nfse/notas/${n.id}/cancelar`, { motivo: 'curto' })).status).toBe(400);
    // Recusa do governo no formato da rota de eventos ("erro" é uma lista): a mensagem real chega na tela.
    sefin.respostas.push({ status: 400, corpo: { tipoAmbiente: 2, versaoAplicativo: 'SefinNac_Pre_1.4.0', erro: [{ codigo: 'E1801', descricao: 'Evento recusado', complemento: 'detalhe' }] } });
    const recusa = await como(A).post(`/nfse/notas/${n.id}/cancelar`, { codigoMotivo: '2', motivo: 'Serviço não foi prestado neste mês' });
    expect(recusa.status).toBe(400);
    expect(recusa.body.message).toBe('O governo (Sefin Nacional) não cancelou a nota: E1801 - Evento recusado - detalhe');
    const r = await como(A).post(`/nfse/notas/${n.id}/cancelar`, { codigoMotivo: '2', motivo: 'Serviço não foi prestado neste mês' });
    expect(r.body.status).toBe('CANCELADA');
    const ev = sefin.chamadas.at(-1)!;
    expect(ev.caminho).toBe(`nfse/${n.chaveAcesso}/eventos`);
    const xmlEv = descompactar(ev.corpo.pedidoRegistroEventoXmlGZipB64);
    expect(xmlEv).toContain('<cMotivo>2</cMotivo>');
    expect(xmlEv).toContain('versao="1.02"'); // produção restrita (leiaute rtc)
  });

  it('estorno da OS faturada com NFS-e: cancela as contas (até a recebida), a OS volta para concluída e a nota fica para cancelar em Fiscal', async () => {
    const os = (await como(A).post('/ordens-servico', { clienteId: cliente, solicitacao: 'Suporte', itens: [{ tipo: 'SERVICO', descricao: 'Suporte remoto', valorUnitario: '200' }] })).body;
    await como(A).post(`/ordens-servico/${os.id}/status`, { status: 'CONCLUIDA' });
    const nota = (await como(A).post(`/nfse/os/${os.id}`)).body;
    expect(nota.status).toBe('EMITIDA');
    const fat = (await como(A).post(`/ordens-servico/${os.id}/faturar`, { vencimentos: ['2027-01-10', '2027-02-10'] })).body;
    expect(fat.status).toBe('FATURADA');
    await como(A).post(`/lancamentos/${fat.faturamento[0].id}/baixa`, {});

    const prev = (await como(A).get(`/ordens-servico/${os.id}/estorno`)).body;
    expect(prev).toMatchObject({ documento: `OS ${os.numero}`, contas: 2, pagas: 1, valorPago: '100.00', notas: [{ id: nota.id, numero: nota.numero, status: 'EMITIDA' }] });

    // Pela conta a receber: estorna a OS inteira, sem falar com o governo.
    const chamadas = sefin.chamadas.length;
    const r = await como(A).post(`/lancamentos/${fat.faturamento[1].id}/estornar`);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ documento: `OS ${os.numero}`, contasCanceladas: 2, recebidasEstornadas: 1, notasParaCancelar: [{ id: nota.id, numero: nota.numero }] });
    expect(sefin.chamadas.length).toBe(chamadas);
    expect((await como(A).get(`/nfse/notas/${nota.id}`)).body.status).toBe('EMITIDA');
    const depois = (await como(A).get(`/ordens-servico/${os.id}`)).body;
    expect(depois.status).toBe('CONCLUIDA');
    expect(depois.faturamento.every((l: any) => l.status === 'CANCELADO')).toBe(true);
    expect((await como(A).post(`/lancamentos/${fat.faturamento[1].id}/estornar`)).status).toBe(400);
  });

  it('estorno de conta avulsa com nota: cancela a conta e avisa a nota', async () => {
    const l = (await como(A).post('/lancamentos', { tipo: 'RECEBER', pessoaId: cliente, descricao: 'Consultoria avulsa', valor: '300', vencimento: '2027-01-15' })).body;
    const n = await como(A).post(`/nfse/lancamentos/${l.id}`);
    expect(n.body.status).toBe('EMITIDA');
    const r = await como(A).post(`/lancamentos/${l.id}/estornar`);
    expect(r.body).toMatchObject({ contasCanceladas: 1, recebidasEstornadas: 0, notasParaCancelar: [{ id: n.body.id }] });
    expect((await como(A).get(`/nfse/notas/${n.body.id}`)).body.status).toBe('EMITIDA');
  });

  it('XML da nota para baixar, e outra empresa não enxerga as notas', async () => {
    const [n] = await notas('?status=EMITIDA');
    const x = await como(A).get(`/nfse/notas/${n.id}/xml`);
    expect(x.headers['content-type']).toMatch(/xml/);
    expect(x.text).toContain('<nNFSe>');
    expect((await como(B).get('/nfse/notas')).body.dados).toHaveLength(0);
    expect((await como(B).get(`/nfse/notas/${n.id}`)).status).toBe(404);
  });
});

function temXmllint() {
  try {
    execFileSync('xmllint', ['--version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}
function validarXsd(xml: string) {
  const arq = join(mkdtempSync(join(tmpdir(), 'nfse-')), 'dps.xml');
  writeFileSync(arq, xml);
  try {
    execFileSync('xmllint', ['--noout', '--nonet', '--schema', join(__dirname, 'nfse-xsd', 'rtc', 'DPS_v1.01.xsd'), arq], { stdio: 'pipe' });
  } catch (e: any) {
    throw new Error(String(e.stderr));
  }
}

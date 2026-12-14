/**
 * Boleto por e-mail, respostas dos clientes (leitura da caixa) e resposta pelo ERP.
 * Usa o transporte de e-mail SIMULADO e o banco SIMULADO.
 */
const OWNER_URL = process.env.TEST_MIGRATION_DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/erp_nextan_test';
const APP_URL = process.env.TEST_DATABASE_URL ?? 'postgres://erp_app:erp_app@localhost:5432/erp_nextan_test';
process.env.DATABASE_URL = APP_URL;
process.env.PERMITIR_CADASTRO = 'true';
process.env.ROTINAS_DESLIGADAS = 'true';
process.env.EMAIL_SIMULADO = 'true';
process.env.URL_PUBLICA = 'http://erp.teste';

import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Pool } from 'pg';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { rodarMigracoes } from '../src/db/migrate';
import { TransporteEmail, TransporteSimulado } from '../src/email/transporte';

/** Monta um e-mail bruto como o cliente mandaria. */
function emailBruto(o: { de: string; assunto: string; texto: string; id: string; emRespostaA?: string; referencias?: string; extra?: string }) {
  return Buffer.from(
    [
      `From: ${o.de}`,
      'To: Financeiro NEXTAN <financeiro@nextan.com.br>',
      `Subject: ${o.assunto}`,
      `Message-ID: ${o.id}`,
      ...(o.emRespostaA ? [`In-Reply-To: ${o.emRespostaA}`] : []),
      ...(o.referencias ? [`References: ${o.referencias}`] : []),
      ...(o.extra ? [o.extra] : []),
      'Date: Mon, 07 Dec 2026 10:00:00 -0300',
      'MIME-Version: 1.0',
      'Content-Type: text/plain; charset=utf-8',
      '',
      o.texto,
    ].join('\r\n'),
  );
}

describe('ERP NEXTAN: boleto por e-mail e respostas dos clientes', () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  let caixa: TransporteSimulado;
  let A: string;
  let B: string;
  let clienteComEmail: string;
  let clienteSemEmail: string;
  let lanc1: any;

  const como = (token: string) => ({
    get: (url: string) => http.get(`/api${url}`).set('Authorization', `Bearer ${token}`),
    post: (url: string, corpo: object = {}) => http.post(`/api${url}`).set('Authorization', `Bearer ${token}`).send(corpo),
    put: (url: string, corpo: object) => http.put(`/api${url}`).set('Authorization', `Bearer ${token}`).send(corpo),
    delete: (url: string) => http.delete(`/api${url}`).set('Authorization', `Bearer ${token}`),
    patch: (url: string, corpo: object) => http.patch(`/api${url}`).set('Authorization', `Bearer ${token}`).send(corpo),
  });
  const novoLancamento = async (pessoaId: string, descricao: string) =>
    (await como(A).post('/lancamentos', { tipo: 'RECEBER', pessoaId, descricao, valor: '250,00', vencimento: '2026-12-20' })).body;
  const contaEmail = {
    nomeRemetente: 'Financeiro NEXTAN',
    endereco: 'financeiro@nextan.com.br',
    usuario: 'financeiro@nextan.com.br',
    senha: 'senha-do-email',
    smtpHost: 'mail.nextan.com.br',
    imapHost: 'mail.nextan.com.br',
    pastaEnviados: 'INBOX.Sent',
  };

  beforeAll(async () => {
    const owner = new Pool({ connectionString: OWNER_URL });
    await owner.query('drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;');
    await owner.end();
    await rodarMigracoes(OWNER_URL);
    const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = mod.createNestApplication();
    app.setGlobalPrefix('api');
    await app.init();
    http = request(app.getHttpServer());
    caixa = app.get(TransporteEmail) as TransporteSimulado;

    A = (await http.post('/api/auth/cadastro').send({ empresa: { razaoSocial: 'NEXTAN Tecnologia', nomeFantasia: 'NEXTAN', cnpj: '11222333000181' }, admin: { nome: 'Admin A', email: 'a@a.com', senha: 'senha-forte-123' } })).body.token;
    B = (await http.post('/api/auth/cadastro').send({ empresa: { razaoSocial: 'Outra', cnpj: '11444777000161' }, admin: { nome: 'Admin B', email: 'b@b.com', senha: 'senha-forte-123' } })).body.token;
    await como(A).post('/contas-bancarias', { nome: 'Banco', provedor: 'SIMULADO' });
    const c1 = await como(A).post('/pessoas', { tipoPessoa: 'PF', documento: '52998224725', nome: 'Maria Cliente', emailCobranca: 'maria@cliente.com; contas@cliente.com' });
    expect(c1.status).toBe(201);
    clienteComEmail = c1.body.id;
    clienteSemEmail = (await como(A).post('/pessoas', { tipoPessoa: 'PF', documento: '11144477735', nome: 'Sem Email' })).body.id;
  });

  afterAll(async () => {
    await app?.close();
  });

  it('sem e-mail configurado, emite o boleto normalmente e não manda nada', async () => {
    const l = await novoLancamento(clienteComEmail, 'Antes da configuração');
    const r = await como(A).post(`/lancamentos/${l.id}/cobrar`);
    expect(r.status).toBe(201);
    expect(r.body.status).toBe('EMITIDA');
    expect(r.body.envioEmail).toBeNull();
    expect(caixa.enviados).toHaveLength(0);
    // Reenvio manual explica o que falta.
    const m = await como(A).post(`/lancamentos/${l.id}/enviar-email`);
    expect(m.status).toBe(400);
    expect(m.body.message).toContain('Configure o e-mail');
  });

  it('configura a caixa de e-mail; a senha nunca volta', async () => {
    expect((await como(A).put('/email/conta', { ...contaEmail, senha: undefined })).status).toBe(400);
    const r = await como(A).put('/email/conta', contaEmail);
    expect(r.status).toBe(200);
    expect(r.body.senhaConfigurada).toBe(true);
    expect(JSON.stringify(r.body)).not.toContain('senha-do-email');
    expect(r.body.smtpPorta).toBe(465);
    expect((await como(A).post('/email/conta/testar')).body).toEqual({ smtp: 'ok (simulado)', imap: 'ok (simulado)' });
    // Alterar sem senha mantém a senha.
    const r2 = await como(A).put('/email/conta', { ...contaEmail, senha: undefined, nomeRemetente: 'NEXTAN Cobrança' });
    expect(r2.body.senhaConfigurada).toBe(true);
    await como(A).put('/email/conta', contaEmail);
  });

  it('manda o boleto por e-mail assim que ele é emitido', async () => {
    lanc1 = await novoLancamento(clienteComEmail, 'Suporte de dezembro');
    const r = await como(A).post(`/lancamentos/${lanc1.id}/cobrar`);
    expect(r.body.envioEmail).toMatchObject({ status: 'ENVIADA', para: 'maria@cliente.com, contas@cliente.com' });

    expect(caixa.enviados).toHaveLength(1);
    const { mensagem, bruto } = caixa.enviados[0];
    expect(mensagem.para).toEqual(['maria@cliente.com', 'contas@cliente.com']);
    expect(mensagem.de).toEqual({ nome: 'Financeiro NEXTAN', endereco: 'financeiro@nextan.com.br' });
    expect(mensagem.assunto).toBe('NEXTAN: boleto de R$ 250,00 com vencimento em 20/12/2026');
    expect(mensagem.texto).toContain('Suporte de dezembro');
    expect(mensagem.texto).toContain(r.body.linhaDigitavel);
    expect(mensagem.texto).toContain('Pix copia e cola');
    expect(mensagem.idMensagem).toMatch(/^<.+@nextan\.com\.br>$/);
    expect(bruto.toString()).toContain(mensagem.idMensagem);

    // A lista de contas a receber mostra o envio.
    const lista = (await como(A).get('/lancamentos?busca=Suporte de dezembro')).body.dados;
    expect(lista[0].email).toMatchObject({ status: 'ENVIADA' });

    // Pedir a mesma cobrança de novo não reenvia.
    await como(A).post(`/lancamentos/${lanc1.id}/cobrar`);
    expect(caixa.enviados).toHaveLength(1);
  });

  it('cliente sem e-mail fica registrado como sem destinatário', async () => {
    const l = await novoLancamento(clienteSemEmail, 'Cliente sem e-mail');
    const r = await como(A).post(`/lancamentos/${l.id}/cobrar`);
    expect(r.body.envioEmail).toMatchObject({ status: 'SEM_DESTINATARIO', erro: 'Cliente sem e-mail cadastrado' });
    expect(caixa.enviados).toHaveLength(1);
  });

  it('reenvia à mão, para outro endereço, e registra a falha do servidor sem quebrar', async () => {
    const outro = await como(A).post(`/lancamentos/${lanc1.id}/enviar-email`, { para: 'joao@cliente.com' });
    expect(outro.status).toBe(200);
    expect(outro.body.status).toBe('ENVIADA');
    expect(caixa.enviados.at(-1)!.mensagem.para).toEqual(['joao@cliente.com']);

    expect((await como(A).post(`/lancamentos/${lanc1.id}/enviar-email`, { para: 'isso não é e-mail' })).status).toBe(400);

    caixa.falharProximo = '535 Authentication failed';
    const falha = await como(A).post(`/lancamentos/${lanc1.id}/enviar-email`);
    expect(falha.status).toBe(200);
    expect(falha.body).toMatchObject({ status: 'ERRO', erro: '535 Authentication failed' });
    const lista = (await como(A).get('/lancamentos?busca=Suporte de dezembro')).body.dados;
    expect(lista[0].email).toMatchObject({ status: 'ERRO' });
  });

  it('com o envio automático desligado, emite sem mandar e-mail', async () => {
    await como(A).put('/email/conta', { ...contaEmail, enviarBoletoAutomatico: false });
    const antes = caixa.enviados.length;
    const l = await novoLancamento(clienteComEmail, 'Sem envio automático');
    const r = await como(A).post(`/lancamentos/${l.id}/cobrar`);
    expect(r.body.status).toBe('EMITIDA');
    expect(r.body.envioEmail).toBeNull();
    expect(caixa.enviados.length).toBe(antes);
    await como(A).put('/email/conta', contaEmail);
  });

  it('a resposta do cliente entra no histórico e gera aviso, uma vez só', async () => {
    const enviado = caixa.enviados[0].mensagem;
    caixa.caixaDeEntrada.push(
      emailBruto({ de: 'Maria <maria@cliente.com>', assunto: `Re: ${enviado.assunto}`, texto: 'Já paguei ontem, segue comprovante.', id: '<resp1@cliente.com>', emRespostaA: enviado.idMensagem, referencias: enviado.idMensagem }),
      // E-mail qualquer, sem relação com o ERP: ignorado.
      emailBruto({ de: 'promo@loja.com', assunto: 'Promoção', texto: 'Compre já', id: '<promo@loja.com>' }),
      // Resposta automática: guardada, mas sem aviso.
      emailBruto({ de: 'contas@cliente.com', assunto: 'Ausente', texto: 'Estou de férias', id: '<ferias@cliente.com>', emRespostaA: enviado.idMensagem, extra: 'Auto-Submitted: auto-replied' }),
    );
    const s = await como(A).post('/email/sincronizar');
    expect(s.body).toEqual({ lidas: 3, registradas: 2 });
    expect((await como(A).post('/email/sincronizar')).body).toEqual({ lidas: 0, registradas: 0 });

    const avisos = (await como(A).get('/mensagens/nao-lidas')).body;
    expect(avisos.total).toBe(1);
    expect(avisos.itens[0]).toMatchObject({ de: 'Maria <maria@cliente.com>', lancamentoId: lanc1.id, pessoa: { nome: 'Maria Cliente' } });
    expect(avisos.itens[0].trecho).toContain('Já paguei');

    const lista = (await como(A).get('/lancamentos?busca=Suporte de dezembro')).body.dados;
    expect(lista[0].respostasNaoLidas).toBe(1);

    const hist = (await como(A).get(`/mensagens?pessoaId=${clienteComEmail}`)).body;
    expect(hist.filter((m: any) => m.direcao === 'ENTRADA')).toHaveLength(2);
  });

  it('responde pelo ERP na mesma conversa e o cliente pode continuar respondendo', async () => {
    const [aviso] = (await como(A).get('/mensagens/nao-lidas')).body.itens;
    expect((await como(A).post(`/mensagens/${aviso.id}/responder`, { texto: '' })).status).toBe(400);
    const r = await como(A).post(`/mensagens/${aviso.id}/responder`, { texto: 'Obrigado, Maria! Vamos dar baixa.' });
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ status: 'ENVIADA', direcao: 'SAIDA', para: 'maria@cliente.com', lancamentoId: lanc1.id });

    const resposta = caixa.enviados.at(-1)!;
    expect(resposta.mensagem.assunto.startsWith('Re: NEXTAN: boleto')).toBe(true);
    expect(resposta.mensagem.emRespostaA).toBe('<resp1@cliente.com>');
    expect(resposta.mensagem.referencias).toContain(caixa.enviados[0].mensagem.idMensagem);
    expect(resposta.mensagem.texto).toContain('> Já paguei ontem');
    expect(resposta.bruto.toString()).toContain('In-Reply-To: <resp1@cliente.com>');

    // Respondeu: o aviso some.
    expect((await como(A).get('/mensagens/nao-lidas')).body.total).toBe(0);

    // Cliente responde a resposta: continua ligado ao mesmo lançamento.
    caixa.caixaDeEntrada.push(emailBruto({ de: 'maria@cliente.com', assunto: 'Re: Re: boleto', texto: 'Perfeito!', id: '<resp2@cliente.com>', emRespostaA: resposta.mensagem.idMensagem }));
    expect((await como(A).post('/email/sincronizar')).body.registradas).toBe(1);
    const [nova] = (await como(A).get('/mensagens/nao-lidas')).body.itens;
    expect(nova.lancamentoId).toBe(lanc1.id);
    expect((await como(A).post(`/mensagens/${nova.id}/lida`)).body).toEqual({ ok: true, marcada: true });
    expect((await como(A).get('/mensagens/nao-lidas')).body.total).toBe(0);

    const hist = (await como(A).get(`/mensagens?lancamentoId=${lanc1.id}`)).body;
    expect(hist[0].texto).toBe('Perfeito!');
    expect(hist.find((m: any) => m.texto?.startsWith('Obrigado')).autor).toBe('Admin A');
  });

  it('manda e-mail avulso para o cliente', async () => {
    const r = await como(A).post('/mensagens', { pessoaId: clienteComEmail, assunto: 'Visita técnica', texto: 'Confirmamos a visita na sexta.' });
    expect(r.status).toBe(201);
    expect(r.body.para).toBe('maria@cliente.com, contas@cliente.com');
    expect((await como(A).post('/mensagens', { pessoaId: clienteSemEmail, assunto: 'Oi', texto: 'x' })).status).toBe(400);
  });

  it('isola configuração e mensagens entre empresas', async () => {
    expect((await como(B).get('/email/conta')).body).toEqual({});
    expect((await como(B).get(`/mensagens?pessoaId=${clienteComEmail}`)).body).toEqual([]);
    expect((await como(B).get('/mensagens/nao-lidas')).body.total).toBe(0);
    const [m] = (await como(A).get(`/mensagens?lancamentoId=${lanc1.id}`)).body;
    expect((await como(B).post(`/mensagens/${m.id}/responder`, { texto: 'invasão' })).status).toBe(404);
    expect((await como(B).post(`/lancamentos/${lanc1.id}/enviar-email`)).status).toBe(404);
    expect((await como(B).post('/email/sincronizar')).body).toEqual({ lidas: 0, registradas: 0 });
  });

  it('OS por e-mail: mensagem revisada + resumo em HTML + PDF anexo, com Pix à vista', async () => {
    const contas = (await como(A).get('/contas-bancarias')).body;
    await como(A).patch(`/contas-bancarias/${contas[0].id}`, { chavePix: '11.222.333/0001-81', pixNome: 'NEXTAN', pixCidade: 'Campinas' });
    const meio = (await como(A).post('/meios-pagamento', { nome: 'Pix na hora', forma: 'PIX', dias: [0] })).body;
    const os = (
      await como(A).post('/ordens-servico', {
        clienteId: clienteComEmail,
        solicitacao: 'Tela azul <b>',
        meioPagamentoId: meio.id,
        itens: [{ descricao: 'Mão de obra', valorUnitario: '180,00' }],
      })
    ).body;
    expect(os.numero).toBeGreaterThan(0);

    const rascunho = (await como(A).get(`/ordens-servico/${os.id}/email`)).body;
    expect(rascunho).toMatchObject({ para: 'maria@cliente.com; contas@cliente.com', anexo: `OS-${os.numero}.pdf` });
    expect(rascunho.assunto).toContain(`nº ${os.numero}`);
    expect(rascunho.mensagem).toContain('Olá, Maria Cliente.');

    const pdf = await como(A).get(`/ordens-servico/${os.id}/pdf`).buffer(true).parse((res, cb) => {
      const partes: Buffer[] = [];
      res.on('data', (b: Buffer) => partes.push(b));
      res.on('end', () => cb(null, Buffer.concat(partes)));
    });
    expect(pdf.status).toBe(200);
    expect(pdf.headers['content-type']).toBe('application/pdf');
    expect((pdf.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');

    expect((await como(A).post(`/ordens-servico/${os.id}/email`, { para: 'não é e-mail', assunto: 'OS', mensagem: 'Oi' })).status).toBe(400);
    const antes = caixa.enviados.length;
    const r = await como(A).post(`/ordens-servico/${os.id}/email`, { para: 'maria@cliente.com', assunto: rascunho.assunto, mensagem: 'Oi, Maria.\n\nSegue a OS.' });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ status: 'ENVIADA', pessoaId: clienteComEmail, para: 'maria@cliente.com' });
    expect(caixa.enviados).toHaveLength(antes + 1);
    const { mensagem } = caixa.enviados[caixa.enviados.length - 1];
    // Sem logo enviada: só o PDF, e o e-mail não tem a faixa da logo.
    expect(mensagem.anexos).toHaveLength(1);
    expect(mensagem.html).not.toContain('cid:');
    expect(mensagem.anexos![0]).toMatchObject({ nome: `OS-${os.numero}.pdf`, tipo: 'application/pdf' });
    expect(mensagem.html).toContain(`Ordem de serviço nº ${os.numero}`);
    expect(mensagem.html).toContain('Tela azul &lt;b&gt;');
    expect(mensagem.html).toContain('R$ 180,00');
    expect(mensagem.html).toContain('000201');
    expect(mensagem.texto).toContain('Oi, Maria.');
    expect(mensagem.texto).toContain(`OS-${os.numero}.pdf`);

    // O e-mail fica ligado à OS e aparece no log dela.
    const daOs = (await como(A).get(`/mensagens/enviadas?osId=${os.id}`)).body;
    expect(daOs.total).toBe(1);
    expect(daOs.itens[0]).toMatchObject({ assunto: rascunho.assunto, status: 'ENVIADA' });
    expect((await como(B).get(`/mensagens/enviadas?osId=${os.id}`)).body.total).toBe(0);
    // Outra empresa não vê nem envia a OS desta.
    expect((await como(B).get(`/ordens-servico/${os.id}/pdf`)).status).toBe(404);
    expect((await como(B).post(`/ordens-servico/${os.id}/email`, { para: 'x@y.com', assunto: 'OS', mensagem: 'Oi' })).status).toBe(404);
  });

  it('e-mail da OS: o usuário escolhe os documentos (OS, boletos, NFS-e e fotos)', async () => {
    const conta = (await como(A).get('/contas-bancarias')).body[0].id;
    const os = (
      await como(A).post('/ordens-servico', { clienteId: clienteComEmail, solicitacao: 'Documentos', itens: [{ descricao: 'Formatação', valorUnitario: '200,00' }] })
    ).body;
    await como(A).post(`/ordens-servico/${os.id}/status`, { status: 'CONCLUIDA' });
    const f = await como(A).post(`/ordens-servico/${os.id}/faturar`, { vencimento: '2026-12-20', parcelas: 2, contaBancariaId: conta, emitirCobranca: true });
    expect(f.status).toBe(201);
    const foto = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
    expect((await como(A).post(`/ordens-servico/${os.id}/anexos`, { nome: 'defeito.png', conteudoBase64: foto.toString('base64') })).status).toBeLessThan(300);
    // NFS-e autorizada desta OS (XML mínimo, só o que o DANFSe lê).
    const chave = '3' + '5'.repeat(49);
    const xml = `<?xml version="1.0" encoding="UTF-8"?><NFSe><infNFSe Id="NFS${chave}"><xLocEmi>Campinas</xLocEmi><nNFSe>42</nNFSe><dhProc>2026-12-14T10:00:00-03:00</dhProc><emit><CNPJ>11222333000181</CNPJ><xNome>NEXTAN</xNome></emit><valores><vLiq>200.00</vLiq></valores><DPS><infDPS><tpAmb>2</tpAmb><nDPS>9</nDPS><serv><xDescServ>Formatação</xDescServ></serv><valores><vServ>200.00</vServ></valores></infDPS></DPS></infNFSe></NFSe>`;
    const owner = new Pool({ connectionString: OWNER_URL });
    const [{ empresa_id: empresaId }] = (await owner.query('select empresa_id from ordens_servico where id = $1', [os.id])).rows;
    const nota = (
      await owner.query(
        `insert into notas_servico (empresa_id, os_id, pessoa_id, ambiente, serie, numero_dps, id_dps, valor, descricao, codigo_tributacao, status, numero, chave_acesso, xml_nfse)
         values ($1, $2, $3, 'homologacao', '900', 9999, 'DPS-teste-os-email', 200, 'Formatação', '010701', 'EMITIDA', '42', $4, $5) returning id`,
        [empresaId, os.id, clienteComEmail, chave, xml],
      )
    ).rows[0];
    await owner.end();

    const r = (await como(A).get(`/ordens-servico/${os.id}/email`)).body;
    const tipos = r.documentos.map((d: any) => [d.tipo, d.marcado]);
    expect(tipos).toEqual([
      ['OS', true],
      ['BOLETO', true],
      ['BOLETO', true],
      ['NFSE', true],
      ['FOTO', false],
    ]);
    expect(r.documentos[1].nome).toContain('1/2');
    expect(r.documentos[3]).toMatchObject({ id: `nfse:${nota.id}`, nome: 'Nota fiscal de serviço (NFS-e) nº 42' });

    // Documento de outra OS é recusado.
    expect((await como(A).post(`/ordens-servico/${os.id}/email`, { para: 'maria@cliente.com', assunto: 'OS', mensagem: 'Oi', documentos: ['boleto:00000000-0000-0000-0000-000000000000'] })).status).toBe(400);

    // Só o 1º boleto, a nota e a foto (sem o PDF da OS).
    const docs = [r.documentos[1].id, r.documentos[3].id, r.documentos[4].id];
    const e = await como(A).post(`/ordens-servico/${os.id}/email`, { para: 'maria@cliente.com', assunto: 'Documentos', mensagem: 'Seguem.', documentos: docs });
    expect(e.status).toBe(200);
    const m = caixa.enviados[caixa.enviados.length - 1].mensagem;
    const nomes = m.anexos!.map((a) => a.nome);
    expect(nomes).not.toContain(`OS-${os.numero}.pdf`);
    expect(nomes).toEqual(expect.arrayContaining(['NFSe-42.pdf', `NFSe-42-${chave}.xml`, 'defeito.png']));
    const pdfNota = m.anexos!.find((a) => a.nome === 'NFSe-42.pdf')!;
    expect((pdfNota.conteudo as Buffer).subarray(0, 5).toString()).toBe('%PDF-');
    expect(m.html).toContain('NFS-e nº 42');
    expect(m.html).toContain('vence em 20/12/2026');
    expect(m.html).not.toContain('vence em 20/01/2027');
    expect(m.texto).toContain('Anexos: ');
    expect(m.texto).toContain('defeito.png');

    // Sem a lista: como antes, só o PDF da OS.
    await como(A).post(`/ordens-servico/${os.id}/email`, { para: 'maria@cliente.com', assunto: 'OS', mensagem: 'Oi' });
    expect(caixa.enviados[caixa.enviados.length - 1].mensagem.anexos!.map((a) => a.nome)).toEqual([`OS-${os.numero}.pdf`]);
  });

  it('logo da empresa: enviada em Dados da empresa, vai embutida no e-mail da OS e no do boleto', async () => {
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
    expect((await como(A).get('/empresa')).body.logoVersao).toBeNull();
    expect((await como(A).get('/empresa/logo')).status).toBe(404);
    expect((await como(A).put('/empresa/logo', { conteudoBase64: Buffer.from('não é imagem').toString('base64') })).status).toBe(400);
    const r = await como(A).put('/empresa/logo', { conteudoBase64: `data:image/png;base64,${png.toString('base64')}` });
    expect(r.status).toBe(200);
    expect((await como(A).get('/empresa')).body.logoVersao).toBe(r.body.logoVersao);
    const img = await como(A).get('/empresa/logo');
    expect(img.status).toBe(200);
    expect(img.headers['content-type']).toBe('image/png');
    // A outra empresa não vê a logo desta.
    expect((await como(B).get('/empresa/logo')).status).toBe(404);
    expect((await como(B).get('/empresa')).body.logoVersao).toBeNull();

    const os = (await como(A).post('/ordens-servico', { clienteId: clienteComEmail, solicitacao: 'Teste da logo' })).body;
    expect((await como(A).get(`/ordens-servico/${os.id}/pdf`)).status).toBe(200);
    await como(A).post(`/ordens-servico/${os.id}/email`, { para: 'maria@cliente.com', assunto: 'OS', mensagem: 'Oi' });
    const m = caixa.enviados[caixa.enviados.length - 1];
    expect(m.mensagem.anexos).toHaveLength(2);
    expect(m.mensagem.anexos![1]).toMatchObject({ tipo: 'image/png', cid: 'logo-empresa@erp' });
    expect(m.mensagem.html).toContain('cid:logo-empresa@erp');
    expect(m.bruto.toString()).toMatch(/Content-Disposition: inline/);

    const l = await novoLancamento(clienteComEmail, 'Boleto com logo');
    await como(A).post(`/lancamentos/${l.id}/cobrar`);
    const b = caixa.enviados[caixa.enviados.length - 1];
    expect(b.mensagem.assunto).toContain('boleto');
    expect(b.mensagem.html).toContain('cid:logo-empresa@erp');
    expect(b.mensagem.anexos?.some((a) => a.cid === 'logo-empresa@erp')).toBe(true);

    expect((await como(A).delete('/empresa/logo')).status).toBe(200);
    expect((await como(A).get('/empresa')).body.logoVersao).toBeNull();
  });

  it('log de e-mails enviados: abertura pela imagem, devolução e confirmação de leitura', async () => {
    const r = await como(A).post('/mensagens', { pessoaId: clienteComEmail, para: 'maria@cliente.com', assunto: 'Log 1', texto: 'Primeira <linha>' });
    expect(r.status).toBe(201);
    const enviado = caixa.enviados[caixa.enviados.length - 1].mensagem;
    const codigo = enviado.html!.match(/http:\/\/erp\.teste\/api\/email\/aberto\/([0-9a-f]{80})/)![1];
    expect(enviado.html).toContain('Primeira &lt;linha&gt;');
    expect(enviado.confirmacaoLeituraPara).toBe('financeiro@nextan.com.br');
    expect(caixa.enviados[caixa.enviados.length - 1].bruto.toString()).toMatch(/Disposition-Notification-To: financeiro@nextan.com.br/);

    // A imagem é pública (sem login) e sempre responde um GIF, mesmo com código inválido.
    const img = await http.get(`/api/email/aberto/${codigo}`);
    expect(img.status).toBe(200);
    expect(img.headers['content-type']).toMatch(/image\/gif/);
    await http.get(`/api/email/aberto/${codigo}`);
    expect((await http.get('/api/email/aberto/qualquer')).status).toBe(200);

    let log = (await como(A).get('/mensagens/enviadas?busca=Log 1')).body;
    expect(log.itens[0]).toMatchObject({ assunto: 'Log 1', status: 'ENVIADA', aberturas: 2, rastreado: true, autor: 'Admin A' });
    expect(log.itens[0].abertaEm).toBeTruthy();
    expect((await como(A).get('/mensagens/enviadas?situacao=ABERTA')).body.itens.map((i: any) => i.assunto)).toContain('Log 1');

    // Devolução: o servidor do cliente recusa e manda o aviso para a caixa geral.
    const r2 = await como(A).post('/mensagens', { pessoaId: clienteComEmail, para: 'naoexiste@cliente.com', assunto: 'Log 2', texto: 'x' });
    caixa.caixaDeEntrada.push(
      Buffer.from(
        [
          'From: Mail Delivery System <MAILER-DAEMON@mx.cliente.com>',
          'To: financeiro@nextan.com.br',
          'Subject: Undelivered Mail Returned to Sender',
          'Message-ID: <bounce1@mx.cliente.com>',
          'MIME-Version: 1.0',
          'Content-Type: multipart/report; report-type=delivery-status; boundary="XX"',
          '',
          '--XX',
          'Content-Type: text/plain',
          '',
          'Não foi possível entregar.',
          '--XX',
          'Content-Type: message/delivery-status',
          '',
          'Reporting-MTA: dns; mx.cliente.com',
          '',
          'Final-Recipient: rfc822; naoexiste@cliente.com',
          'Action: failed',
          'Status: 5.1.1',
          'Diagnostic-Code: smtp; 550 5.1.1 User unknown',
          '--XX',
          'Content-Type: text/rfc822-headers',
          '',
          `Message-ID: ${r2.body.idMensagem}`,
          'Subject: Log 2',
          '--XX--',
          '',
        ].join('\r\n'),
      ),
    );
    // Confirmação de leitura do primeiro e-mail.
    caixa.caixaDeEntrada.push(
      Buffer.from(
        [
          'From: Maria <maria@cliente.com>',
          'To: financeiro@nextan.com.br',
          'Subject: Lido: Log 1',
          'Message-ID: <mdn1@cliente.com>',
          'MIME-Version: 1.0',
          'Content-Type: multipart/report; report-type=disposition-notification; boundary="YY"',
          '',
          '--YY',
          'Content-Type: text/plain',
          '',
          'Sua mensagem foi lida.',
          '--YY',
          'Content-Type: message/disposition-notification',
          '',
          'Final-Recipient: rfc822; maria@cliente.com',
          `Original-Message-ID: ${r.body.idMensagem}`,
          'Disposition: manual-action/MDN-sent-manually; displayed',
          '--YY--',
          '',
        ].join('\r\n'),
      ),
    );
    const s = await como(A).post('/email/sincronizar');
    expect(s.body.registradas).toBe(0); // avisos não viram mensagem de cliente
    log = (await como(A).get('/mensagens/enviadas?situacao=ERRO')).body;
    const devolvido = log.itens.find((i: any) => i.assunto === 'Log 2');
    expect(devolvido).toMatchObject({ status: 'DEVOLVIDA' });
    expect(devolvido.erro).toContain('550 5.1.1 User unknown');
    const lido = (await como(A).get('/mensagens/enviadas?busca=Log 1')).body.itens[0];
    expect(lido.leituraConfirmadaEm).toBeTruthy();
    expect((await como(A).get('/mensagens/nao-lidas')).body.itens.some((i: any) => /Lido|Undelivered/.test(i.assunto))).toBe(false);

    // Outra empresa não vê o log desta.
    expect((await como(B).get('/mensagens/enviadas')).body.total).toBe(0);
  });

  it('e-mail de envio do usuário: envio à mão sai pela caixa dele; boleto continua pela geral', async () => {
    const [admin] = (await como(A).get('/usuarios')).body;
    expect((await como(A).post(`/email/usuarios/${admin.id}/testar`)).status).toBe(400);
    expect((await como(A).patch(`/usuarios/${admin.id}`, { emailEnvio: 'admin@nextan.com.br' })).body.message).toMatch(/senha do e-mail de envio/);
    const u = await como(A).patch(`/usuarios/${admin.id}`, { emailEnvio: 'Admin@Nextan.com.br', emailEnvioSenha: 'senha-dele' });
    expect(u.body).toMatchObject({ emailEnvio: 'admin@nextan.com.br', emailEnvioSenhaConfigurada: true });
    expect(JSON.stringify(u.body)).not.toContain('senha-dele');
    expect((await como(A).post(`/email/usuarios/${admin.id}/testar`)).body).toEqual({ smtp: 'ok (simulado)' });

    const r = await como(A).post('/mensagens', { pessoaId: clienteComEmail, para: 'maria@cliente.com', assunto: 'Pela caixa do usuário', texto: 'Oi' });
    expect(r.body.de).toBe('Admin A <admin@nextan.com.br>');
    const m = caixa.enviados[caixa.enviados.length - 1].mensagem;
    expect(m.de).toEqual({ nome: 'Admin A', endereco: 'admin@nextan.com.br' });
    expect(m.responderPara).toEqual(['admin@nextan.com.br', 'financeiro@nextan.com.br']);

    const l = await novoLancamento(clienteComEmail, 'Boleto pela geral');
    await como(A).post(`/lancamentos/${l.id}/cobrar`);
    const b = caixa.enviados[caixa.enviados.length - 1].mensagem;
    expect(b.de.endereco).toBe('financeiro@nextan.com.br');
    expect(b.confirmacaoLeituraPara).toBeFalsy();

    // Tirar o e-mail próprio volta para a caixa geral e apaga a senha.
    const sem = await como(A).patch(`/usuarios/${admin.id}`, { emailEnvio: null });
    expect(sem.body).toMatchObject({ emailEnvio: null, emailEnvioSenhaConfigurada: false });
    await como(A).post('/mensagens', { pessoaId: clienteComEmail, para: 'maria@cliente.com', assunto: 'De volta à geral', texto: 'Oi' });
    expect(caixa.enviados[caixa.enviados.length - 1].mensagem.de.endereco).toBe('financeiro@nextan.com.br');
  });
});

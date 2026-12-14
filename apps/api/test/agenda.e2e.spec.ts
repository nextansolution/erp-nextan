/** Agenda: marcar pela tela, pelo assistente e pelo WhatsApp (com Confirmar), aviso no WhatsApp com botões de resposta. Meta e Claude simulados. */
const OWNER_URL = process.env.TEST_MIGRATION_DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/erp_nextan_test';
const APP_URL = process.env.TEST_DATABASE_URL ?? 'postgres://erp_app:erp_app@localhost:5432/erp_nextan_test';
process.env.DATABASE_URL = APP_URL;
process.env.PERMITIR_CADASTRO = 'true';
process.env.ROTINAS_DESLIGADAS = 'true';
process.env.WHATSAPP_SIMULADO = 'true';
process.env.EMAIL_SIMULADO = 'true';

import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Pool } from 'pg';
import request from 'supertest';
import { AvisoAgendaService } from '../src/agenda/aviso-agenda';
import { AppModule } from '../src/app.module';
import { CLIENTE_ANTHROPIC } from '../src/assistente/assistente.service';
import { hoje, instante, noFuso, somarDias } from '../src/common/datas';
import { rodarMigracoes } from '../src/db/migrate';
import { TransporteWhatsapp, TransporteWhatsappSimulado } from '../src/whatsapp/cloud-api';
import { WhatsappService } from '../src/whatsapp/whatsapp.service';
import { ModulosService } from '../src/modulos/modulos.service';

type Bloco = { type: 'text'; text: string } | { type: 'tool_use'; id: string; name: string; input: unknown };
type Passo = Bloco[] | ((pedido: any) => Bloco[]);

class ClaudeFalso {
  roteiro: Passo[] = [];
  pedidos: any[] = [];
  messages = {
    create: async (pedido: any) => {
      this.pedidos.push(structuredClone(pedido));
      const passo = this.roteiro.shift();
      if (!passo) throw new Error('roteiro acabou');
      const content = typeof passo === 'function' ? passo(pedido) : passo;
      return { id: 'msg', type: 'message', role: 'assistant', model: pedido.model, content, stop_reason: content.some((b) => b.type === 'tool_use') ? 'tool_use' : 'end_turn', usage: { input_tokens: 10, output_tokens: 5 } };
    },
  };
}
const ultimoResultado = (pedido: any) => {
  const m = pedido.messages[pedido.messages.length - 1];
  return m.content[m.content.length - 1];
};

describe('ERP NEXTAN, agenda', () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  const claude = new ClaudeFalso();
  const meta = new TransporteWhatsappSimulado();
  let whats: WhatsappService;
  let avisos: AvisoAgendaService;
  let A: string;
  let B: string;
  let L: string;
  let empresaA: string;
  let adminId: string;
  let tecnicoId: string;
  let cliente: string;
  const amanha = somarDias(hoje(), 1);
  const CEL_ADMIN = '5541999991111';
  const CEL_TECNICO = '5541988882222';

  const como = (token: string) => ({
    get: (url: string) => http.get(`/api${url}`).set('Authorization', `Bearer ${token}`),
    post: (url: string, corpo: object = {}) => http.post(`/api${url}`).set('Authorization', `Bearer ${token}`).send(corpo),
    put: (url: string, corpo: object = {}) => http.put(`/api${url}`).set('Authorization', `Bearer ${token}`).send(corpo),
    patch: (url: string, corpo: object = {}) => http.patch(`/api${url}`).set('Authorization', `Bearer ${token}`).send(corpo),
  });
  let seq = 0;
  /** Mensagem do celular da equipe, como se viesse da Meta (sem passar pelo webhook). */
  const doCelular = async (usuario: { id: string; nome: string; perfil: any }, numero: string, m: { texto?: string; botaoId?: string }) =>
    whats.atender(
      { id: usuario.id, empresaId: empresaA, nome: usuario.nome, perfil: usuario.perfil },
      numero,
      { idExterno: `wamid.ag.${++seq}`, tipo: m.botaoId ? 'botao' : 'texto', texto: m.texto, botaoId: m.botaoId },
      async (e) => {
        await meta.enviar({ phoneNumberId: '1', token: 't' }, numero, e);
      },
    );
  const ultimoPara = (n: string) => meta.enviados.filter((e) => e.para === n).at(-1)!.envio as any;

  beforeAll(async () => {
    const owner = new Pool({ connectionString: OWNER_URL });
    await owner.query('drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;');
    await owner.end();
    await rodarMigracoes(OWNER_URL);
    const mod = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(CLIENTE_ANTHROPIC).useValue(claude).overrideProvider(TransporteWhatsapp).useValue(meta).compile();
    app = mod.createNestApplication({ rawBody: true });
    app.setGlobalPrefix('api');
    await app.init();
    whats = app.get(WhatsappService);
    avisos = app.get(AvisoAgendaService);
    http = request(app.getHttpServer());
    const ra = (await http.post('/api/auth/cadastro').send({ empresa: { razaoSocial: 'NEXTAN', cnpj: '11222333000181' }, admin: { nome: 'Cleverson', email: 'a@a.com', senha: 'senha-forte-123' } })).body;
    A = ra.token;
    empresaA = ra.usuario?.empresaId ?? ra.empresa?.id;
    B = (await http.post('/api/auth/cadastro').send({ empresa: { razaoSocial: 'Outra', cnpj: '11444777000161' }, admin: { nome: 'Admin B', email: 'b@b.com', senha: 'senha-forte-123' } })).body.token;

    adminId = (await como(A).get('/usuarios')).body[0].id;
    await como(A).patch(`/usuarios/${adminId}`, { whatsapp: CEL_ADMIN });
    tecnicoId = (await como(A).post('/usuarios', { nome: 'Técnico João', email: 't@a.com', senha: 'senha-forte-123', perfil: 'OPERACIONAL', whatsapp: CEL_TECNICO })).body.id;
    await como(A).post('/usuarios', { nome: 'Leitor', email: 'l@a.com', senha: 'senha-forte-123', perfil: 'LEITURA' });
    L = (await http.post('/api/auth/login').send({ email: 'l@a.com', senha: 'senha-forte-123' })).body.token;
    cliente = (await como(A).post('/pessoas', { tipoPessoa: 'PF', documento: '52998224725', nome: 'Padaria Pão Bom' })).body.id;
    expect((await como(A).put('/whatsapp/conta', { phoneNumberId: '123456789', token: 'token', appSecret: 'segredo', modeloAgenda: 'lembrete_agenda' })).status).toBe(200);
  });

  beforeEach(() => {
    claude.roteiro = [];
    claude.pedidos = [];
  });

  afterAll(async () => {
    await app?.close();
  });

  it('converte data e hora de Brasília para o instante certo', () => {
    expect(instante('2026-12-10', '10:00').toISOString()).toBe('2026-12-10T13:00:00.000Z');
    expect(noFuso(new Date('2026-12-10T13:00:00Z'))).toMatchObject({ data: '2026-12-10', hora: '10:00', diaSemana: 4 });
  });

  it('marca pela tela, lista por período e calcula o aviso 30 min antes', async () => {
    const r = await como(A).post('/agenda', { titulo: 'Reunião com a padaria', data: amanha, horaInicio: '10:00', pessoaId: cliente, local: 'No cliente' });
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ responsavelId: adminId, avisoMinutos: 30, status: 'AGENDADO' });
    expect(new Date(r.body.avisoEm).toISOString()).toBe(instante(amanha, '09:30').toISOString());
    expect(new Date(r.body.fim).toISOString()).toBe(instante(amanha, '11:00').toISOString());

    const lista = (await como(A).get(`/agenda?de=${hoje()}&ate=${amanha}`)).body;
    expect(lista.dados).toHaveLength(1);
    expect(lista.dados[0]).toMatchObject({ data: amanha, horaInicio: '10:00', horaFim: '11:00', pessoa: 'Padaria Pão Bom', responsavel: 'Cleverson' });
    // Outra empresa não vê; leitura não marca.
    expect((await como(B).get(`/agenda?de=${hoje()}&ate=${amanha}`)).body.dados).toHaveLength(0);
    expect((await como(L).post('/agenda', { titulo: 'x', data: amanha, horaInicio: '10:00' })).status).toBe(403);
    // Sem hora e sem "dia inteiro": erro em português.
    const sem = await como(A).post('/agenda', { titulo: 'Sem hora', data: amanha });
    expect(sem.status).toBe(400);
    expect(JSON.stringify(sem.body)).toContain('Informe a hora');
  });

  it('assistente: "marque uma reunião amanhã às 10h" vira proposta, e só grava ao confirmar', async () => {
    claude.roteiro = [
      (pedido) => {
        expect(pedido.system).toMatch(/agora são \d{2}:\d{2}/);
        expect(pedido.tools.map((t: any) => t.name)).toContain('propor_compromisso');
        return [{ type: 'tool_use', id: 't1', name: 'propor_compromisso', input: { titulo: 'Reunião com fornecedor', data: amanha, hora: '14:00', avisoMinutos: 60, motivo: 'Reunião pedida' } }];
      },
      (pedido) => {
        expect(ultimoResultado(pedido).content).toContain('Nada foi gravado');
        return [{ type: 'text', text: 'Confira e confirme.' }];
      },
    ];
    const r = await como(A).post('/assistente/conversar', { mensagens: [{ papel: 'usuario', texto: 'marque uma reunião com o fornecedor amanhã às 14h, me avisa 1 hora antes' }] });
    expect(r.status).toBe(200);
    const p = r.body.propostas[0];
    expect(p).toMatchObject({ tipo: 'COMPROMISSO', requisicao: { metodo: 'POST', caminho: '/agenda' } });
    expect(p.detalhes.join(' ')).toContain('14:00 às 15:00');
    expect(p.detalhes.join(' ')).toContain('1 h antes');
    const antes = (await como(A).get(`/agenda?de=${amanha}&ate=${amanha}`)).body.dados.length;
    const c = await como(A).post(p.requisicao.caminho, p.requisicao.corpo);
    expect(c.status).toBe(201);
    expect(c.body.origem).toBe('ASSISTENTE');
    expect((await como(A).get(`/agenda?de=${amanha}&ate=${amanha}`)).body.dados.length).toBe(antes + 1);
  });

  it('WhatsApp: pede por texto, confirma no botão e recebe a confirmação com o aviso', async () => {
    claude.roteiro = [
      [{ type: 'tool_use', id: 't1', name: 'propor_compromisso', input: { titulo: 'Visita técnica', data: amanha, hora: '16:30', pessoaId: cliente, motivo: 'Visita' } }],
      [{ type: 'text', text: 'Montei o compromisso:' }],
    ];
    const tecnico = { id: tecnicoId, nome: 'Técnico João', perfil: 'OPERACIONAL' };
    await doCelular(tecnico, CEL_TECNICO, { texto: 'marca uma visita na padaria amanhã às 16h30' });
    const botoes = ultimoPara(CEL_TECNICO);
    expect(botoes.tipo).toBe('botoes');
    expect(botoes.texto).toContain('Agendar: Visita técnica');
    await doCelular(tecnico, CEL_TECNICO, { botaoId: botoes.botoes[0].id });
    const ok = ultimoPara(CEL_TECNICO).texto;
    expect(ok).toContain('✅ Feito');
    expect(ok).toContain('30 min antes');
    const lista = (await como(A).get(`/agenda?de=${amanha}&ate=${amanha}&responsavelId=${tecnicoId}`)).body.dados;
    expect(lista).toHaveLength(1);
    expect(lista[0]).toMatchObject({ titulo: 'Visita técnica', origem: 'WHATSAPP', horaInicio: '16:30' });
  });

  it('aviso sai no WhatsApp do responsável com botões; "Lembrar em 15 min" e "Desmarcar" respondem por lá', async () => {
    const c = (await como(A).get(`/agenda?de=${amanha}&ate=${amanha}&responsavelId=${tecnicoId}`)).body.dados[0];
    const antes = meta.enviados.length;
    // Ainda não deu a hora.
    expect(await avisos.enviarPendentes(empresaA, new Date(instante(amanha, '15:00')))).toBe(0);
    // Deu a hora (16:00 = 30 min antes): o técnico escreveu há pouco, então vai mensagem com botões.
    expect(await avisos.enviarPendentes(empresaA, new Date(instante(amanha, '16:00')))).toBe(1);
    const aviso = ultimoPara(CEL_TECNICO);
    expect(meta.enviados.length).toBe(antes + 1);
    expect(aviso.tipo).toBe('botoes');
    expect(aviso.texto).toContain('Lembrete da agenda');
    expect(aviso.texto).toContain('Visita técnica');
    expect(aviso.botoes.map((b: any) => b.id)).toEqual([`agenda:ok:${c.id}`, `agenda:adiar:${c.id}`, `agenda:desmarcar:${c.id}`]);
    // Não sai duas vezes.
    expect(await avisos.enviarPendentes(empresaA, new Date(instante(amanha, '16:01')))).toBe(0);

    const tecnico = { id: tecnicoId, nome: 'Técnico João', perfil: 'OPERACIONAL' };
    await doCelular(tecnico, CEL_TECNICO, { botaoId: `agenda:adiar:${c.id}` });
    expect(ultimoPara(CEL_TECNICO).texto).toContain('15 minutos');
    const adiado = (await como(A).get(`/agenda/${c.id}`)).body;
    expect(adiado.avisoEnviadoEm).toBeNull();
    expect(new Date(adiado.avisoEm).getTime()).toBeGreaterThan(Date.now() + 14 * 60_000);

    // O próprio técnico desmarca pelo botão do aviso.
    await doCelular(tecnico, CEL_TECNICO, { botaoId: `agenda:desmarcar:${c.id}` });
    expect(ultimoPara(CEL_TECNICO).texto).toContain('❌ Desmarcado');
    expect((await como(A).get(`/agenda/${c.id}`)).body.status).toBe('CANCELADO');
    // Desmarcado some da lista padrão e o aviso adiado não sai mais.
    expect((await como(A).get(`/agenda?de=${amanha}&ate=${amanha}&responsavelId=${tecnicoId}`)).body.dados).toHaveLength(0);
    expect(await avisos.enviarPendentes(empresaA, new Date(Date.now() + 20 * 60_000))).toBe(0);
  });

  it('fora da janela de 24 h usa o modelo aprovado, com os botões de resposta no modelo', async () => {
    // O admin nunca escreveu para o número: só o modelo pode iniciar a conversa.
    const c = (await como(A).post('/agenda', { titulo: 'Ligar para o contador', data: amanha, horaInicio: '08:00', avisoMinutos: 15 })).body;
    expect(await avisos.enviarPendentes(empresaA, new Date(instante(amanha, '07:45')))).toBe(1);
    const e = ultimoPara(CEL_ADMIN);
    expect(e).toMatchObject({ tipo: 'modelo', nome: 'lembrete_agenda', botoes: [`agenda:ok:${c.id}`, `agenda:adiar:${c.id}`, `agenda:desmarcar:${c.id}`] });
    expect(e.parametros[0]).toBe('Ligar para o contador');
  });

  it('responsável sem WhatsApp: o erro do aviso fica no compromisso', async () => {
    const leitor = (await como(A).get('/agenda/responsaveis')).body.find((x: any) => x.nome === 'Leitor');
    expect(leitor.temWhatsapp).toBe(false);
    const c = (await como(A).post('/agenda', { titulo: 'Treinamento', data: amanha, horaInicio: '18:00', responsavelId: leitor.id })).body;
    await avisos.enviarPendentes(empresaA, new Date(instante(amanha, '17:30')));
    expect((await como(A).get(`/agenda/${c.id}`)).body.avisoErro).toContain('não tem WhatsApp');
  });

  it('assistente remarca e desmarca pelo id achado na agenda', async () => {
    const c = (await como(A).post('/agenda', { titulo: 'Reunião de equipe', data: amanha, horaInicio: '09:00', horaFim: '09:30' })).body;
    claude.roteiro = [
      [{ type: 'tool_use', id: 't1', name: 'listar_compromissos', input: { de: amanha, ate: amanha, busca: 'equipe' } }],
      (pedido) => {
        expect(ultimoResultado(pedido).content).toContain(c.id);
        return [{ type: 'tool_use', id: 't2', name: 'propor_remarcar_compromisso', input: { compromissoId: c.id, data: amanha, hora: '15:00', motivo: 'Remarcar' } }];
      },
      [{ type: 'text', text: 'Confirme.' }],
    ];
    const r = await como(A).post('/assistente/conversar', { mensagens: [{ papel: 'usuario', texto: 'passa a reunião de equipe de amanhã para as 15h' }] });
    const p = r.body.propostas[0];
    expect(p.tipo).toBe('REMARCAR');
    expect(p.detalhes.join(' ')).toContain('15:00 às 15:30');
    const feito = await como(A).post(p.requisicao.caminho, p.requisicao.corpo);
    expect(feito.status).toBe(200);
    const depois = (await como(A).get(`/agenda/${c.id}`)).body;
    expect(depois).toMatchObject({ horaInicio: '15:00', horaFim: '15:30', avisoEnviadoEm: null });
    expect(new Date(depois.avisoEm).toISOString()).toBe(instante(amanha, '14:30').toISOString());
    expect((await como(A).post(`/agenda/${c.id}/cancelar`)).body.status).toBe('CANCELADO');
    const aud = (await como(A).get('/auditoria?entidade=compromisso')).body;
    expect(JSON.stringify(aud)).toContain('CANCELAR');
  });
  it('com o módulo Agenda desligado: rotas dão 403, o assistente não oferece a agenda e os avisos esperam', async () => {
    const c = (await como(A).post('/agenda', { titulo: 'Antes de desligar', data: amanha, horaInicio: '20:00' })).body;
    const owner = new Pool({ connectionString: OWNER_URL });
    await owner.query(`update empresas set modulos_desligados = '["agenda"]' where id = $1`, [empresaA]);
    await owner.end();
    (app.get(ModulosService) as any).cache.clear();
    expect((await como(A).get('/agenda')).status).toBe(403);
    claude.roteiro = [
      (pedido) => {
        expect(pedido.tools.map((t: any) => t.name)).not.toContain('propor_compromisso');
        expect(pedido.system).toContain('não marque compromissos');
        return [{ type: 'text', text: 'A agenda não está ligada.' }];
      },
    ];
    expect((await como(A).post('/assistente/conversar', { mensagens: [{ papel: 'usuario', texto: 'marca reunião amanhã 10h' }] })).status).toBe(200);
    expect(await avisos.enviarPendentes(empresaA, new Date(instante(amanha, '19:30')))).toBe(0);
    expect(await avisos.responder({ id: adminId, empresaId: empresaA, nome: 'Cleverson', perfil: 'ADMIN' }, 'ok', c.id)).toContain('não está ligada');
  });
});

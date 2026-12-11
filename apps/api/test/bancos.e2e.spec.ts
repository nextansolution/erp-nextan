/**
 * Cadastro dos bancos com integração: credenciais por banco (só entrada, cifradas)
 * e o botão "Testar conexão".
 */
const OWNER_URL = process.env.TEST_MIGRATION_DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/erp_nextan_test';
const APP_URL = process.env.TEST_DATABASE_URL ?? 'postgres://erp_app:erp_app@localhost:5432/erp_nextan_test';
process.env.DATABASE_URL = APP_URL;
process.env.PERMITIR_CADASTRO = 'true';
process.env.ROTINAS_DESLIGADAS = 'true';

import 'reflect-metadata';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Pool } from 'pg';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { ContasBancariasController } from '../src/bancos/contas.controller';
import { testarConexao } from '../src/bancos/conexao';
import { rodarMigracoes } from '../src/db/migrate';

/** Gera um certificado de teste (autoassinado) e a chave dele. */
function gerarCertificado(cn = 'teste') {
  const dir = mkdtempSync(join(tmpdir(), 'cert-'));
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', join(dir, 'k.pem'), '-out', join(dir, 'c.pem'), '-days', '30', '-subj', `/CN=${cn}`], { stdio: 'ignore' });
  return { certificado: readFileSync(join(dir, 'c.pem'), 'utf8'), chavePrivada: readFileSync(join(dir, 'k.pem'), 'utf8') };
}

describe('Bancos com integração', () => {
  const um = gerarCertificado();
  const outro = gerarCertificado();
  const tokenOk = async () => ({ status: 200, corpo: JSON.stringify({ access_token: 'abc', expires_in: 86400 }) });

  describe('testarConexao', () => {
    it('Cora: avisa quando o Client ID não é o do certificado, sem chamar o banco', async () => {
      const doCert = gerarCertificado('int-certo123');
      let chamou = false;
      const r = await testarConexao('CORA', 'homologacao', { clientId: 'int-errado456', ...doCert }, async () => {
        chamou = true;
        return { status: 200, corpo: '{"access_token":"x"}' };
      });
      expect(chamou).toBe(false);
      expect(r.ok).toBe(false);
      expect(r.etapas.at(-1)!.nome).toBe('Client ID');
      expect(r.etapas.at(-1)!.detalhe).toContain('int-certo123');
      const ok = await testarConexao('CORA', 'homologacao', { clientId: ' int-certo123 ', ...doCert }, async () => ({ status: 200, corpo: '{"access_token":"x"}' }));
      expect(ok.ok).toBe(true);
    });

    it('aponta os campos que faltam', async () => {
      const r = await testarConexao('CORA', 'homologacao', { clientId: 'int-1' }, tokenOk);
      expect(r.ok).toBe(false);
      expect(r.etapas[0].detalhe).toContain('Certificado');
    });

    it('recusa certificado inválido, chave de outro certificado e certificado vencido', async () => {
      expect((await testarConexao('CORA', 'homologacao', { clientId: 'int-1', certificado: 'lixo', chavePrivada: um.chavePrivada }, tokenOk)).etapas[1].ok).toBe(false);
      const trocada = await testarConexao('CORA', 'homologacao', { clientId: 'int-1', certificado: um.certificado, chavePrivada: outro.chavePrivada }, tokenOk);
      expect(trocada.ok).toBe(false);
      expect(trocada.etapas.find((e) => e.nome === 'Chave privada')!.detalhe).toContain('Não é a chave');
      const daqui60 = new Date(Date.now() + 60 * 86400000);
      const vencido = await testarConexao('CORA', 'homologacao', { clientId: 'int-1', ...um }, tokenOk, daqui60);
      expect(vencido.etapas.find((e) => e.nome === 'Certificado')!.detalhe).toContain('Venceu');
    });

    it('Cora: pede o token no endereço do ambiente, com o certificado', async () => {
      const chamadas: any[] = [];
      const r = await testarConexao('CORA', 'producao', { clientId: 'int-1', ...um }, async (url, corpo, cert, key) => {
        chamadas.push({ url, corpo, cert, key });
        return tokenOk();
      });
      expect(r.ok).toBe(true);
      expect(chamadas[0].url).toBe('https://matls-clients.api.cora.com.br/token');
      expect(chamadas[0].corpo).toBe('grant_type=client_credentials&client_id=int-1');
      expect(chamadas[0].cert).toBe(um.certificado);
      expect(JSON.stringify(r)).not.toContain('abc'); // o token nunca sai
      const recusado = await testarConexao('CORA', 'homologacao', { clientId: 'int-1', ...um }, async (url) => {
        expect(url).toContain('stage');
        return { status: 401, corpo: '{}' };
      });
      expect(recusado.ok).toBe(false);
      expect(recusado.etapas.at(-1)!.detalhe).toContain('recusou');
      const comMotivo = await testarConexao('CORA', 'homologacao', { clientId: 'int-1', ...um }, async () => ({
        status: 401,
        corpo: JSON.stringify({ error: 'invalid_client', error_description: 'Invalid client' }),
      }));
      expect(comMotivo.etapas.at(-1)!.detalhe).toContain('invalid_client: Invalid client');
      const semRede = await testarConexao('CORA', 'homologacao', { clientId: 'int-1', ...um }, async () => {
        throw new Error('getaddrinfo ENOTFOUND');
      });
      expect(semRede.etapas.at(-1)!.detalhe).toContain('Não foi possível falar com o banco');
    });

    it('C6: confere os dados (o teste direto entra com a emissão)', async () => {
      const r = await testarConexao('C6', 'homologacao', { clientId: 'c6', clientSecret: 's', ...um }, async () => {
        throw new Error('não deveria chamar');
      });
      expect(r.ok).toBe(true);
    });
  });

  describe('API', () => {
    let app: INestApplication;
    let http: ReturnType<typeof request>;
    let A: string;
    let B: string;
    const como = (token: string) => ({
      get: (url: string) => http.get(`/api${url}`).set('Authorization', `Bearer ${token}`),
      post: (url: string, corpo: object = {}) => http.post(`/api${url}`).set('Authorization', `Bearer ${token}`).send(corpo),
      patch: (url: string, corpo: object) => http.patch(`/api${url}`).set('Authorization', `Bearer ${token}`).send(corpo),
    });

    beforeAll(async () => {
      const owner = new Pool({ connectionString: OWNER_URL });
      await owner.query('drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;');
      await owner.end();
      await rodarMigracoes(OWNER_URL);
      const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
      app = mod.createNestApplication();
      app.setGlobalPrefix('api');
      await app.init();
      app.get(ContasBancariasController).pedirToken = tokenOk;
      http = request(app.getHttpServer());
      A = (await http.post('/api/auth/cadastro').send({ empresa: { razaoSocial: 'NEXTAN', cnpj: '11222333000181' }, admin: { nome: 'Admin A', email: 'a@a.com', senha: 'senha-forte-123' } })).body.token;
      B = (await http.post('/api/auth/cadastro').send({ empresa: { razaoSocial: 'Outra', cnpj: '11444777000161' }, admin: { nome: 'Admin B', email: 'b@b.com', senha: 'senha-forte-123' } })).body.token;
    });
    afterAll(async () => {
      await app?.close();
    });

    it('lista os bancos e o que cada um pede', async () => {
      const bancos = (await como(A).get('/contas-bancarias/bancos')).body;
      expect(bancos.find((b: any) => b.provedor === 'CORA').campos.map((c: any) => c.chave)).toEqual(['clientId', 'certificado', 'chavePrivada']);
      expect(bancos.find((b: any) => b.provedor === 'C6').campos.map((c: any) => c.chave)).toContain('clientSecret');
    });

    it('guarda as credenciais sem devolvê-las, junta campo a campo e testa a conexão', async () => {
      const c = (await como(A).post('/contas-bancarias', { nome: 'Cora', provedor: 'CORA', agencia: '0001', conta: '123456', credenciais: { clientId: 'int-1', certificado: um.certificado, lixo: 'x' } })).body;
      expect(c.credenciaisConfiguradas).toBe(false);
      expect(c.credenciaisPreenchidas).toEqual(['clientId', 'certificado']);
      expect(JSON.stringify(c)).not.toContain('BEGIN');
      expect((await como(A).post(`/contas-bancarias/${c.id}/testar`)).body.ok).toBe(false);

      // Mandar só a chave privada mantém o resto.
      const d = (await como(A).patch(`/contas-bancarias/${c.id}`, { credenciais: { clientId: '', chavePrivada: um.chavePrivada } })).body;
      expect(d.credenciaisConfiguradas).toBe(true);
      const t = (await como(A).post(`/contas-bancarias/${c.id}/testar`)).body;
      expect(t.ok).toBe(true);
      expect(JSON.stringify(t)).not.toContain('BEGIN');

      // Trocar de banco apaga as credenciais do banco antigo.
      const e = (await como(A).patch(`/contas-bancarias/${c.id}`, { provedor: 'C6' })).body;
      expect(e.credenciaisPreenchidas).toEqual([]);

      // Outra empresa não testa a conta de A.
      expect((await como(B).post(`/contas-bancarias/${c.id}/testar`)).status).toBe(404);
    });
  });
});

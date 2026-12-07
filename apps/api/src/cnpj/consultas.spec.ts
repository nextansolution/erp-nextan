import { consultarCep, consultarCnpj } from './consultas';

/** Simula as fontes públicas: cada URL devolve um status e um corpo, ou falha de rede. */
function simular(rotas: Record<string, { status: number; corpo?: unknown } | 'rede'>) {
  const chamadas: string[] = [];
  jest.spyOn(global, 'fetch').mockImplementation(async (url: any) => {
    const u = String(url);
    chamadas.push(u);
    const chave = Object.keys(rotas).find((k) => u.includes(k));
    const r = chave ? rotas[chave] : { status: 500 };
    if (r === 'rede') throw new TypeError('fetch failed');
    return new Response(JSON.stringify(r.corpo ?? {}), { status: r.status, headers: { 'content-type': 'application/json' } });
  });
  return chamadas;
}

const cnpja = {
  company: { name: 'PETROLEO BRASILEIRO S A PETROBRAS' },
  alias: 'Petrobras - Edise',
  emails: [{ address: 'CC-RFISC@petrobras.com.br' }],
  phones: [{ area: '21', number: '21660000' }],
  address: { zip: '20031170', street: 'Avenida Republica do Chile', number: '65', details: null, district: 'Centro', city: 'Rio de Janeiro', state: 'RJ', municipality: 3304557 },
  status: { id: 2, text: 'Ativa' },
};
const cnpjws = {
  razao_social: 'PETROLEO BRASILEIRO S A PETROBRAS',
  estabelecimento: {
    nome_fantasia: 'PETROBRAS - EDISE',
    email: 'cc-rfisc@petrobras.com.br',
    ddd1: '21',
    telefone1: '21660000',
    cep: '20031170',
    tipo_logradouro: 'AVENIDA',
    logradouro: 'REPUBLICA DO CHILE',
    numero: '65',
    complemento: null,
    bairro: 'CENTRO',
    cidade: { nome: 'Rio de Janeiro', ibge_id: 3304557 },
    estado: { sigla: 'RJ' },
    situacao_cadastral: 'Ativa',
  },
};

describe('consulta de CNPJ e CEP com fontes de reserva', () => {
  afterEach(() => jest.restoreAllMocks());

  it('usa a BrasilAPI quando ela responde', async () => {
    simular({ 'brasilapi.com.br/api/cnpj': { status: 200, corpo: { razao_social: 'NEXTAN LTDA', ddd_telefone_1: '(11) 4000-0000', municipio: 'SAO PAULO', uf: 'SP', codigo_municipio_ibge: 3550308 } } });
    const r = await consultarCnpj('33000167000101');
    expect(r).toMatchObject({ tipo: 'ok', dados: { nome: 'NEXTAN LTDA', telefone: '1140000000', codigoIbge: '3550308', fonte: 'BrasilAPI' } });
  });

  it('se a BrasilAPI bloquear o servidor (403), busca na CNPJá', async () => {
    const chamadas = simular({ 'brasilapi.com.br': { status: 403 }, 'open.cnpja.com': { status: 200, corpo: cnpja } });
    const r = await consultarCnpj('33000167000101');
    expect(r).toEqual({
      tipo: 'ok',
      dados: {
        tipoPessoa: 'PJ',
        documento: '33000167000101',
        nome: 'PETROLEO BRASILEIRO S A PETROBRAS',
        nomeFantasia: 'Petrobras - Edise',
        email: 'cc-rfisc@petrobras.com.br',
        telefone: '2121660000',
        cep: '20031170',
        logradouro: 'Avenida Republica do Chile',
        numero: '65',
        complemento: null,
        bairro: 'Centro',
        cidade: 'Rio de Janeiro',
        uf: 'RJ',
        codigoIbge: '3304557',
        situacaoReceita: 'Ativa',
        fonte: 'CNPJá',
      },
    });
    expect(chamadas).toHaveLength(2);
  });

  it('cai para a CNPJ.ws quando as duas primeiras falham', async () => {
    simular({ 'brasilapi.com.br': 'rede', 'open.cnpja.com': { status: 429 }, 'publica.cnpj.ws': { status: 200, corpo: cnpjws } });
    const r = await consultarCnpj('33000167000101');
    expect(r).toMatchObject({ tipo: 'ok', dados: { logradouro: 'AVENIDA REPUBLICA DO CHILE', cidade: 'Rio de Janeiro', telefone: '2121660000', fonte: 'CNPJ.ws' } });
  });

  it('diferencia "não encontrado" de "fora do ar"', async () => {
    simular({ 'brasilapi.com.br': { status: 404 }, 'open.cnpja.com': { status: 404 }, 'publica.cnpj.ws': { status: 404 } });
    expect(await consultarCnpj('33000167000101')).toEqual({ tipo: 'nao_encontrado' });
    jest.restoreAllMocks();
    simular({ 'brasilapi.com.br': 'rede', 'open.cnpja.com': { status: 500 }, 'publica.cnpj.ws': { status: 403 } });
    expect(await consultarCnpj('33000167000101')).toEqual({ tipo: 'indisponivel' });
  });

  it('CEP: usa o ViaCEP de reserva e entende o { erro: true }', async () => {
    simular({ 'brasilapi.com.br': { status: 403 }, 'viacep.com.br/ws/01001000': { status: 200, corpo: { logradouro: 'Praça da Sé', bairro: 'Sé', localidade: 'São Paulo', uf: 'SP' } } });
    expect(await consultarCep('01001000')).toEqual({ tipo: 'ok', dados: { cep: '01001000', logradouro: 'Praça da Sé', bairro: 'Sé', cidade: 'São Paulo', uf: 'SP' } });
    jest.restoreAllMocks();
    simular({ 'brasilapi.com.br': { status: 404 }, 'viacep.com.br': { status: 200, corpo: { erro: true } } });
    expect(await consultarCep('99999999')).toEqual({ tipo: 'nao_encontrado' });
  });
});

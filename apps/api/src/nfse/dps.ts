/**
 * Monta o XML da DPS (Declaração de Prestação de Serviço) do padrão nacional da NFS-e.
 * A DPS é o "pedido" de nota: o ERP manda a DPS assinada e o governo devolve a NFS-e.
 *
 * Leiaute 1.01. Há duas variações em uso ao mesmo tempo:
 * - 'atual': o que vale na produção (XSD de 09/02/2026);
 * - 'rtc': o da reforma tributária (NT 009), já exigido na produção restrita (XSD de 24/11/2026),
 *   que pede os campos finNFSe e indDest. Quando a produção mudar, basta trocar o leiaute dela.
 */

export type Leiaute = 'atual' | 'rtc';
export const NS_NFSE = 'http://www.sped.fazenda.gov.br/nfse';
export const VERSAO_APLICATIVO = 'ERP-NEXTAN-1.0';

export interface Endereco {
  codigoIbge: string;
  cep: string;
  logradouro: string;
  numero?: string | null;
  complemento?: string | null;
  bairro?: string | null;
}

export interface DadosDps {
  ambiente: 'homologacao' | 'producao';
  leiaute: Leiaute;
  /** Data/hora da emissão (o horário de Brasília vai no XML). */
  emitidaEm: Date;
  serie: string;
  numero: number;
  /** Data de competência AAAA-MM-DD (não pode ser futura). */
  competencia: string;
  prestador: {
    cnpj: string;
    inscricaoMunicipal?: string | null;
    codigoMunicipio: string;
    telefone?: string | null;
    email?: string | null;
    opcaoSimples: '1' | '2' | '3';
    regimeApuracaoSimples?: string | null;
    regimeEspecial: string;
  };
  tomador?: {
    documento: string;
    nome: string;
    endereco?: Endereco | null;
    telefone?: string | null;
    email?: string | null;
  } | null;
  servico: {
    codigoMunicipioPrestacao: string;
    codigoTributacao: string;
    codigoNbs?: string | null;
    descricao: string;
  };
  valores: {
    valor: string;
    issRetido: boolean;
    aliquotaIss?: string | null;
    percentualTributosSimples?: string | null;
  };
}

const so = (t: string | null | undefined) => (t ?? '').replace(/\D/g, '');

/** Escapa texto para o XML e tira caracteres que o XSD não aceita (controle) e espaços sobrando. */
export function textoXml(t: string, max: number): string {
  const limpo = t
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, ' ')
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .trim()
    .slice(0, max);
  return limpo.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

const tag = (nome: string, conteudo: string | null | undefined) => (conteudo === null || conteudo === undefined || conteudo === '' ? '' : `<${nome}>${conteudo}</${nome}>`);

/** Data e hora no fuso de Brasília, no formato do XSD (AAAA-MM-DDThh:mm:ss-03:00). */
export function dataHoraBrasilia(d: Date): string {
  const local = new Date(d.getTime() - 3 * 3600_000);
  return `${local.toISOString().slice(0, 19)}-03:00`;
}

/**
 * Id da DPS: "DPS" + município (7) + tipo de inscrição (1 = CPF, 2 = CNPJ) + CNPJ/CPF (14)
 * + série (5) + número (15). Ex.: DPS3550308211222333000181000010000000000000001.
 */
export function idDps(codigoMunicipio: string, documento: string, serie: string, numero: number): string {
  const doc = documento.toUpperCase().replace(/[^0-9A-Z]/g, '');
  return `DPS${codigoMunicipio}${doc.length === 14 ? '2' : '1'}${doc.padStart(14, '0')}${serie.padStart(5, '0')}${String(numero).padStart(15, '0')}`;
}

function pessoa(doc: string): string {
  const d = so(doc);
  return d.length === 14 ? tag('CNPJ', d) : tag('CPF', d);
}

function endereco(e: Endereco): string {
  return (
    '<end>' +
    `<endNac>${tag('cMun', e.codigoIbge)}${tag('CEP', so(e.cep))}</endNac>` +
    tag('xLgr', textoXml(e.logradouro, 255)) +
    tag('nro', textoXml(e.numero || 'S/N', 60)) +
    tag('xCpl', e.complemento ? textoXml(e.complemento, 156) : '') +
    tag('xBairro', textoXml(e.bairro || 'Centro', 60)) +
    '</end>'
  );
}

/** Endereço só vai se estiver completo o bastante para o governo aceitar. */
const enderecoCompleto = (e?: Endereco | null): e is Endereco => !!e && /^\d{7}$/.test(e.codigoIbge ?? '') && so(e.cep).length === 8 && !!e.logradouro?.trim();

const telefone = (t?: string | null) => {
  const d = so(t);
  return d.length >= 6 && d.length <= 20 ? d : '';
};

/**
 * Percentual aproximado de tributos do Simples quando a empresa não informa: 6%, a alíquota da
 * 1ª faixa do Anexo III (serviços). É só informativo para o cliente (Lei 12.741), não muda imposto.
 */
export const PERCENTUAL_SIMPLES_PADRAO = '6';

export function montarDps(d: DadosDps): { id: string; xml: string } {
  const id = idDps(d.prestador.codigoMunicipio, d.prestador.cnpj, d.serie, d.numero);
  const p = d.prestador;
  const regTrib =
    '<regTrib>' +
    tag('opSimpNac', p.opcaoSimples) +
    (p.opcaoSimples === '3' ? tag('regApTribSN', p.regimeApuracaoSimples || '1') : '') +
    tag('regEspTrib', p.regimeEspecial || '0') +
    '</regTrib>';
  const prest =
    '<prest>' +
    pessoa(p.cnpj) +
    tag('IM', p.inscricaoMunicipal ? textoXml(p.inscricaoMunicipal, 15) : '') +
    tag('fone', telefone(p.telefone)) +
    tag('email', p.email ? textoXml(p.email, 80) : '') +
    regTrib +
    '</prest>';

  const t = d.tomador;
  const toma = t
    ? '<toma>' +
      pessoa(t.documento) +
      tag('xNome', textoXml(t.nome, 300)) +
      (enderecoCompleto(t.endereco) ? endereco(t.endereco) : '') +
      tag('fone', telefone(t.telefone)) +
      tag('email', t.email ? textoXml(t.email, 80) : '') +
      '</toma>'
    : '';

  const s = d.servico;
  const serv =
    '<serv>' +
    `<locPrest>${tag('cLocPrestacao', s.codigoMunicipioPrestacao)}</locPrest>` +
    '<cServ>' +
    tag('cTribNac', s.codigoTributacao) +
    tag('cNBS', s.codigoNbs || '') +
    tag('xDescServ', textoXml(s.descricao, 2000)) +
    '</cServ>' +
    '</serv>';

  const v = d.valores;
  const simples = p.opcaoSimples !== '1';
  // Total aproximado de tributos (Lei 12.741), com regra própria para cada tipo de empresa:
  // ME/EPP do Simples: só o percentual do Simples (pTotTribSN); o indicador "não informar" é recusado (E0712).
  // Não optante: nem o indicador nem o percentual do Simples (E0713); vão os percentuais federal, estadual e municipal.
  // MEI: o indicador "não informar" (indTotTrib = 0).
  const pct = (x: string | null | undefined) => Number(x ?? 0).toFixed(2);
  const totTrib =
    p.opcaoSimples === '3'
      ? `<totTrib>${tag('pTotTribSN', pct(v.percentualTributosSimples || PERCENTUAL_SIMPLES_PADRAO))}</totTrib>`
      : p.opcaoSimples === '1'
        ? `<totTrib><pTotTrib>${tag('pTotTribFed', pct(v.percentualTributosSimples))}${tag('pTotTribEst', '0.00')}${tag('pTotTribMun', pct(v.aliquotaIss))}</pTotTrib></totTrib>`
        : '<totTrib><indTotTrib>0</indTotTrib></totTrib>';
  const valores =
    '<valores>' +
    `<vServPrest>${tag('vServ', Number(v.valor).toFixed(2))}</vServPrest>` +
    '<trib>' +
    '<tribMun>' +
    tag('tribISSQN', '1') +
    tag('tpRetISSQN', v.issRetido ? '2' : '1') +
    tag('pAliq', v.aliquotaIss ? Number(v.aliquotaIss).toFixed(2) : '') +
    '</tribMun>' +
    totTrib +
    '</trib>' +
    '</valores>';

  const rtc = d.leiaute === 'rtc';
  // Desde 07/12/2026 a produção restrita (Release 3 da NT 009) só aceita versao="1.02" (erro E1235
  // com 1.01). O conteúdo continua o do pacote XSD de 24/11/2026; a produção segue na 1.01.
  const xml =
    `<DPS xmlns="${NS_NFSE}" versao="${rtc ? '1.02' : '1.01'}">` +
    `<infDPS Id="${id}">` +
    tag('tpAmb', d.ambiente === 'producao' ? '1' : '2') +
    tag('dhEmi', dataHoraBrasilia(d.emitidaEm)) +
    tag('verAplic', VERSAO_APLICATIVO) +
    tag('serie', d.serie) +
    tag('nDPS', String(d.numero)) +
    tag('dCompet', d.competencia) +
    tag('tpEmit', '1') +
    (rtc ? tag('finNFSe', '0') : '') +
    tag('cLocEmi', p.codigoMunicipio) +
    prest +
    toma +
    (rtc ? tag('indDest', '0') : '') +
    serv +
    valores +
    '</infDPS>' +
    '</DPS>';
  return { id, xml };
}

/** Pedido de cancelamento da NFS-e (evento e101101). */
export function montarCancelamento(e: {
  ambiente: 'homologacao' | 'producao';
  emitidoEm: Date;
  cnpj: string;
  chaveAcesso: string;
  /** 1 erro na emissão, 2 serviço não prestado, 9 outros. */
  codigoMotivo: '1' | '2' | '9';
  motivo: string;
  /** Mesmo leiaute da DPS: no 'rtc' (produção restrita desde 07/12/2026) o pedido vai na versão 1.02. */
  leiaute?: Leiaute;
}): { id: string; xml: string } {
  // Id = "PRE" + chave de acesso (50) + código do evento (6).
  const id = `PRE${e.chaveAcesso}101101`;
  const xml =
    `<pedRegEvento xmlns="${NS_NFSE}" versao="${e.leiaute === 'rtc' ? '1.02' : '1.01'}">` +
    `<infPedReg Id="${id}">` +
    tag('tpAmb', e.ambiente === 'producao' ? '1' : '2') +
    tag('verAplic', VERSAO_APLICATIVO) +
    tag('dhEvento', dataHoraBrasilia(e.emitidoEm)) +
    pessoa(e.cnpj).replace('<CNPJ>', '<CNPJAutor>').replace('</CNPJ>', '</CNPJAutor>').replace('<CPF>', '<CPFAutor>').replace('</CPF>', '</CPFAutor>') +
    tag('chNFSe', e.chaveAcesso) +
    '<e101101>' +
    '<xDesc>Cancelamento de NFS-e</xDesc>' +
    tag('cMotivo', e.codigoMotivo) +
    tag('xMotivo', textoXml(e.motivo, 255)) +
    '</e101101>' +
    '</infPedReg>' +
    '</pedRegEvento>';
  return { id, xml };
}

/** Lê os campos que interessam do XML da NFS-e devolvido pelo governo. */
export function lerNfse(xml: string): { numero: string | null; chave: string | null; dataProcessamento: string | null } {
  const pega = (nome: string) => xml.match(new RegExp(`<(?:\\w+:)?${nome}>([^<]*)</(?:\\w+:)?${nome}>`))?.[1] ?? null;
  const chave = xml.match(/<infNFSe[^>]*\sId="NFS(\w{50})"/)?.[1] ?? null;
  return { numero: pega('nNFSe'), chave, dataProcessamento: pega('dhProc') };
}

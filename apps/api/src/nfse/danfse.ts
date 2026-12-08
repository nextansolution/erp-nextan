/**
 * Dados do DANFSe (Documento Auxiliar da NFS-e, NT 008) lidos do XML da NFS-e autorizada.
 * O governo desligou a API que gerava o PDF; o ERP imprime a partir destes dados
 * (tela /imprimir/nfse/[id]).
 */

/** Texto da primeira ocorrência da tag dentro do trecho (sem atributos, já sem escapes de XML). */
function pega(xml: string | null | undefined, tag: string): string | null {
  if (!xml) return null;
  const m = xml.match(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`));
  if (!m) return null;
  return m[1]
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .trim();
}

/** Trecho de um grupo (ex.: <emit>…</emit>). */
const bloco = (xml: string | null | undefined, tag: string) => pega(xml, tag);

function endereco(b: string | null) {
  if (!b) return null;
  return {
    logradouro: pega(b, 'xLgr'),
    numero: pega(b, 'nro'),
    complemento: pega(b, 'xCpl'),
    bairro: pega(b, 'xBairro'),
    codigoMunicipio: pega(b, 'cMun'),
    uf: pega(b, 'UF'),
    cep: pega(b, 'CEP'),
  };
}

const OPCAO_SIMPLES: Record<string, string> = { '1': 'Não optante', '2': 'Optante - Microempreendedor Individual (MEI)', '3': 'Optante - Microempresa ou Empresa de Pequeno Porte (ME/EPP)' };
const REGIME_SN: Record<string, string> = {
  '1': 'Regime de apuração dos tributos federais e municipal pelo SN',
  '2': 'Regime de apuração dos tributos federais pelo SN e o ISSQN pela NFS-e conforme legislação municipal',
  '3': 'Regime de apuração dos tributos federais e municipal pela NFS-e conforme legislações federal e municipal',
};
const REGIME_ESPECIAL: Record<string, string> = {
  '0': 'Nenhum',
  '1': 'Ato Cooperado (Cooperativa)',
  '2': 'Estimativa',
  '3': 'Microempresa Municipal',
  '4': 'Notário ou Registrador',
  '5': 'Profissional Autônomo',
  '6': 'Sociedade de Profissionais',
  '9': 'Outros',
};
const TRIBUTACAO_ISSQN: Record<string, string> = { '1': 'Operação tributável', '2': 'Imunidade', '3': 'Exportação de serviço', '4': 'Não incidência' };

export function dadosDanfse(xmlNfse: string) {
  const inf = bloco(xmlNfse, 'infNFSe') ?? '';
  const antesDaDps = inf.split('<DPS')[0];
  const dps = bloco(inf, 'infDPS') ?? '';
  const emit = bloco(antesDaDps, 'emit');
  const valNfse = bloco(antesDaDps, 'valores');
  const prest = bloco(dps, 'prest');
  const toma = bloco(dps, 'toma');
  const serv = bloco(dps, 'serv');
  const valDps = bloco(dps, 'valores');
  const totTrib = bloco(valDps, 'totTrib');
  const pTot = bloco(totTrib, 'pTotTrib');
  const vTot = bloco(totTrib, 'vTotTrib');
  const regTrib = bloco(prest, 'regTrib');
  const opSimples = pega(regTrib, 'opSimpNac');

  const chave = xmlNfse.match(/<infNFSe[^>]*\sId="NFS(\w{50})"/)?.[1] ?? null;
  const ambiente = pega(dps, 'tpAmb') === '1' ? 'producao' : 'homologacao';
  const vServ = pega(valDps, 'vServ');

  // Lei 12.741: total aproximado de tributos, como veio na DPS.
  const br = (x: string | null) => (x ?? '0').replace('.', ',');
  let tributosAproximados: string | null = null;
  if (pega(totTrib, 'pTotTribSN')) tributosAproximados = `${br(pega(totTrib, 'pTotTribSN'))}% (Simples Nacional)`;
  else if (pTot) tributosAproximados = `Federais ${br(pega(pTot, 'pTotTribFed'))}% · Estaduais ${br(pega(pTot, 'pTotTribEst'))}% · Municipais ${br(pega(pTot, 'pTotTribMun'))}%`;
  else if (vTot) tributosAproximados = `Federais R$ ${br(pega(vTot, 'vTotTribFed'))} · Estaduais R$ ${br(pega(vTot, 'vTotTribEst'))} · Municipais R$ ${br(pega(vTot, 'vTotTribMun'))}`;

  return {
    chave,
    ambiente,
    ambienteGerador: pega(antesDaDps, 'ambGer') === '1' ? 'Prefeitura' : 'Sefin Nacional NFS-e',
    numero: pega(antesDaDps, 'nNFSe'),
    competencia: pega(dps, 'dCompet'),
    emitidaEm: pega(antesDaDps, 'dhProc'),
    numeroDps: pega(dps, 'nDPS'),
    serieDps: pega(dps, 'serie'),
    dpsEmitidaEm: pega(dps, 'dhEmi'),
    municipioEmissor: pega(antesDaDps, 'xLocEmi'),
    prestador: {
      documento: pega(emit, 'CNPJ') ?? pega(emit, 'CPF'),
      inscricaoMunicipal: pega(emit, 'IM'),
      nome: pega(emit, 'xNome'),
      telefone: pega(emit, 'fone'),
      email: pega(emit, 'email'),
      endereco: endereco(bloco(emit, 'enderNac')),
      simplesNacional: opSimples ? (OPCAO_SIMPLES[opSimples] ?? opSimples) : null,
      regimeApuracao: pega(regTrib, 'regApTribSN') ? REGIME_SN[pega(regTrib, 'regApTribSN')!] : null,
    },
    tomador: toma
      ? {
          documento: pega(toma, 'CNPJ') ?? pega(toma, 'CPF') ?? pega(toma, 'NIF'),
          inscricaoMunicipal: pega(toma, 'IM'),
          nome: pega(toma, 'xNome'),
          telefone: pega(toma, 'fone'),
          email: pega(toma, 'email'),
          endereco: endereco(bloco(toma, 'end')),
        }
      : null,
    servico: {
      codigoTributacao: pega(serv, 'cTribNac'),
      codigoMunicipal: pega(serv, 'cTribMun'),
      descricaoTributacao: pega(antesDaDps, 'xTribNac'),
      nbs: pega(serv, 'cNBS'),
      localPrestacao: pega(antesDaDps, 'xLocPrestacao'),
      descricao: pega(serv, 'xDescServ'),
    },
    issqn: {
      tributacao: TRIBUTACAO_ISSQN[pega(valDps, 'tribISSQN') ?? '1'] ?? null,
      municipioIncidencia: pega(antesDaDps, 'xLocIncid'),
      regimeEspecial: REGIME_ESPECIAL[pega(regTrib, 'regEspTrib') ?? '0'] ?? null,
      baseCalculo: pega(valNfse, 'vBC'),
      aliquota: pega(valNfse, 'pAliqAplic'),
      retido: pega(valDps, 'tpRetISSQN') === '2',
      valor: pega(valNfse, 'vISSQN'),
    },
    valores: {
      servico: vServ,
      descontoIncondicionado: pega(valDps, 'vDescIncond'),
      descontoCondicionado: pega(valDps, 'vDescCond'),
      retencoes: pega(valNfse, 'vTotalRet'),
      liquido: pega(valNfse, 'vLiq') ?? vServ,
    },
    tributosAproximados,
    informacoesComplementares: pega(antesDaDps, 'xOutInf') ?? pega(serv, 'xInfComp'),
  };
}

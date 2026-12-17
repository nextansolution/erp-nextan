import { DOMParser } from '@xmldom/xmldom';
import { strFromU8, unzipSync } from 'fflate';

/** Uma planilha lida: títulos das colunas e as linhas, tudo como texto. */
export interface Tabela {
  /** Nome do arquivo (no zip, com a pasta: "cadastros/clientes.csv"). */
  nome: string;
  cabecalho: string[];
  linhas: string[][];
}

/** Limites para não travar o servidor com arquivo enorme ou zip-bomba. */
const MAX_LINHAS = 50_000;
const MAX_DESCOMPACTADO = 60 * 1024 * 1024;

/**
 * Texto do arquivo. Sistemas brasileiros exportam ora em UTF-8, ora em Latin-1 (Windows-1252):
 * tenta UTF-8 e, se tiver byte inválido, lê como Windows-1252 (o "Ã§" no lugar de "ç" some).
 */
export function decodificar(bytes: Uint8Array): string {
  let t: string;
  try {
    t = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    t = new TextDecoder('windows-1252').decode(bytes);
  }
  return t.replace(/^\uFEFF/, '');
}

/** Separador mais provável (";" no Excel brasileiro, "," no resto do mundo, tab no copiar-colar). */
function separador(primeira: string): string {
  const conta = (s: string) => primeira.split(s).length - 1;
  return [';', ',', '\t', '|'].sort((a, b) => conta(b) - conta(a))[0];
}

/** CSV com aspas, aspas dobradas e quebra de linha dentro de aspas. */
export function lerCsv(texto: string, nome = 'planilha.csv'): Tabela {
  const fimPrimeira = texto.search(/\r?\n/);
  const sep = separador(fimPrimeira < 0 ? texto : texto.slice(0, fimPrimeira));
  const linhas: string[][] = [];
  let linha: string[] = [];
  let campo = '';
  let aspas = false;
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i];
    if (aspas) {
      if (c === '"') {
        if (texto[i + 1] === '"') {
          campo += '"';
          i++;
        } else aspas = false;
      } else campo += c;
    } else if (c === '"' && campo === '') aspas = true;
    else if (c === sep) {
      linha.push(campo);
      campo = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && texto[i + 1] === '\n') i++;
      linha.push(campo);
      linhas.push(linha);
      linha = [];
      campo = '';
      if (linhas.length > MAX_LINHAS + 1) throw new Error(`A planilha passa de ${MAX_LINHAS} linhas. Divida em arquivos menores.`);
    } else campo += c;
  }
  if (campo !== '' || linha.length) {
    linha.push(campo);
    linhas.push(linha);
  }
  return montar(nome, linhas);
}

function montar(nome: string, todas: string[][]): Tabela {
  const naoVazias = todas.filter((l) => l.some((c) => c.trim() !== ''));
  const [cab = [], ...linhas] = naoVazias;
  return { nome, cabecalho: cab.map((c) => c.trim()), linhas: linhas.map((l) => l.map((c) => c.trim())) };
}

const filhos = (n: any, tag: string): any[] => Array.from(n.getElementsByTagName(tag) as ArrayLike<any>);
const textoNo = (n: any): string => filhos(n, 't').map((t) => t.textContent ?? '').join('');

/** Coluna "AB" → 27 (base 1). */
function indiceColuna(ref: string): number {
  const letras = ref.replace(/\d+/g, '');
  let n = 0;
  for (const l of letras) n = n * 26 + (l.charCodeAt(0) - 64);
  return n - 1;
}

/** Data do Excel (número de dias desde 1899-12-30) em AAAA-MM-DD. */
function dataExcel(serial: number): string {
  const d = new Date(Math.round((serial - 25569) * 86400 * 1000));
  return d.toISOString().slice(0, 10);
}

/**
 * Lê a primeira aba de um .xlsx (que é um zip de XMLs). Só o que importa para migrar:
 * texto, números e datas. Fórmulas valem o último resultado salvo.
 */
export function lerXlsx(arquivos: Record<string, Uint8Array>, nome: string): Tabela {
  const xml = (caminho: string) => (arquivos[caminho] ? new DOMParser().parseFromString(strFromU8(arquivos[caminho]), 'text/xml') : null);
  const compartilhados = xml('xl/sharedStrings.xml');
  const textos = compartilhados ? filhos(compartilhados, 'si').map(textoNo) : [];

  // Estilos de data: para saber se um número é data.
  const estilos = xml('xl/styles.xml');
  const formatosData = new Set<number>([14, 15, 16, 17, 22, 27, 30, 36, 45, 46, 47, 50, 57]);
  if (estilos) for (const f of filhos(estilos, 'numFmt')) if (/[dy]/i.test(f.getAttribute('formatCode') ?? '') && !/\[/.test(f.getAttribute('formatCode') ?? '')) formatosData.add(Number(f.getAttribute('numFmtId')));
  const xfs = estilos ? filhos(filhos(estilos, 'cellXfs')[0] ?? estilos, 'xf').map((x) => Number(x.getAttribute('numFmtId') ?? 0)) : [];

  const primeira = Object.keys(arquivos)
    .filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/.test(k))
    .sort((a, b) => Number(a.match(/\d+/)![0]) - Number(b.match(/\d+/)![0]))[0];
  const planilha = primeira ? xml(primeira) : null;
  if (!planilha) throw new Error('Não achei nenhuma aba dentro do arquivo Excel.');

  const linhas: string[][] = [];
  for (const row of filhos(planilha, 'row')) {
    const l: string[] = [];
    for (const c of filhos(row, 'c')) {
      const col = indiceColuna(c.getAttribute('r') ?? 'A');
      const tipo = c.getAttribute('t');
      const v = filhos(c, 'v')[0]?.textContent ?? '';
      let valor = v;
      if (tipo === 's') valor = textos[Number(v)] ?? '';
      else if (tipo === 'inlineStr') valor = textoNo(c);
      else if (tipo === 'b') valor = v === '1' ? 'Sim' : 'Não';
      else if (v !== '' && tipo !== 'str' && tipo !== 'e' && formatosData.has(xfs[Number(c.getAttribute('s') ?? 0)] ?? -1)) valor = dataExcel(Number(v));
      while (l.length < col) l.push('');
      l[col] = valor;
    }
    linhas.push(l);
    if (linhas.length > MAX_LINHAS + 1) throw new Error(`A planilha passa de ${MAX_LINHAS} linhas. Divida em arquivos menores.`);
  }
  const t = montar(nome, linhas);
  const largura = t.cabecalho.length;
  t.linhas = t.linhas.map((l) => (l.length < largura ? [...l, ...Array(largura - l.length).fill('')] : l));
  return t;
}

function descompactar(bytes: Uint8Array): Record<string, Uint8Array> {
  let total = 0;
  return unzipSync(bytes, {
    filter: (f) => {
      // Sem pastas, sem caminhos que sobem de pasta, sem lixo do Mac.
      if (f.name.endsWith('/') || f.name.includes('..') || f.name.startsWith('/') || f.name.startsWith('__MACOSX')) return false;
      total += f.originalSize;
      if (total > MAX_DESCOMPACTADO) throw new Error('O arquivo compactado é grande demais (mais de 60 MB descompactado).');
      return true;
    },
  });
}

/**
 * Lê o que o usuário enviou: CSV/TXT, Excel (.xlsx) ou um .zip com vários deles
 * (como o backup do VHSYS). Devolve uma tabela por arquivo.
 */
export function lerArquivo(nome: string, bytes: Uint8Array): Tabela[] {
  const ext = nome.toLowerCase().split('.').pop() ?? '';
  const ehZip = bytes[0] === 0x50 && bytes[1] === 0x4b;
  if (ext === 'xls') throw new Error('Arquivo .xls (Excel antigo) não é lido. Abra no Excel e salve como .xlsx ou .csv.');
  if (ehZip && ext !== 'zip') return [lerXlsx(descompactar(bytes), nome)];
  if (ehZip) {
    const arquivos = descompactar(bytes);
    const tabelas: Tabela[] = [];
    for (const [caminho, conteudo] of Object.entries(arquivos)) {
      const e = caminho.toLowerCase().split('.').pop();
      if (e === 'csv' || e === 'txt') tabelas.push(lerCsv(decodificar(conteudo), caminho));
      else if (e === 'xlsx') tabelas.push(lerXlsx(descompactar(conteudo), caminho));
    }
    if (!tabelas.length) throw new Error('O zip não tem nenhuma planilha (.csv ou .xlsx).');
    return tabelas.sort((a, b) => a.nome.localeCompare(b.nome));
  }
  if (!['csv', 'txt', 'tsv'].includes(ext)) throw new Error('Envie uma planilha .csv, .xlsx ou o .zip do backup.');
  return [lerCsv(decodificar(bytes), nome)];
}

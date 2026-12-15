import PDFDocument from 'pdfkit';
import QRCode from 'qrcode';
import { CID_LOGO, Logo } from '../empresa/logo';

/**
 * PDF e e-mail (HTML) da OS, montados no servidor: o mesmo conteúdo da tela de impressão
 * (/imprimir/os/[id]), para ir anexado no e-mail ao cliente.
 */

export const ROXO = '#66419b';
export const CINZA = '#64748b';
export const TEXTO = '#0f172a';

const STATUS: Record<string, string> = {
  ABERTA: 'Aberta',
  EM_ANDAMENTO: 'Em andamento',
  AGUARDANDO: 'Aguardando',
  CONCLUIDA: 'Concluída',
  FATURADA: 'Faturada',
  CANCELADA: 'Cancelada',
  AGRUPADA: 'Agrupada',
};

// toLocaleString põe espaço não separável depois do "R$": troca por espaço comum.
export const reais = (v: string | number) => Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }).replace(/ /g, ' ');
const dataBr = (d?: string | Date | null) => {
  if (!d) return '';
  const s = d instanceof Date ? d.toISOString() : d;
  return new Date(s.length === 10 ? s + 'T12:00' : s).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
};
export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const qtd = (v: string | number) => Number(v).toLocaleString('pt-BR');

export function documento(d?: string | null) {
  const n = (d ?? '').replace(/\D/g, '');
  if (n.length === 14) return n.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, '$1.$2.$3/$4-$5');
  if (n.length === 11) return n.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4');
  return d ?? '';
}
export function telefone(t?: string | null) {
  const n = (t ?? '').replace(/\D/g, '');
  if (n.length === 11) return n.replace(/(\d{2})(\d{5})(\d{4})/, '($1) $2-$3');
  if (n.length === 10) return n.replace(/(\d{2})(\d{4})(\d{4})/, '($1) $2-$3');
  return t ?? '';
}

/** Endereço como guardado em empresas/pessoas. */
export interface Endereco {
  cep?: string | null;
  logradouro?: string | null;
  numero?: string | null;
  complemento?: string | null;
  bairro?: string | null;
  cidade?: string | null;
  uf?: string | null;
}

/** "Rua X, 123, Sala 2 · Centro · Curitiba/PR · CEP 80000-000" (vazio se não houver endereço). Igual a `enderecoEmLinha` da tela. */
export function enderecoEmLinha(e: Endereco) {
  const rua = [e.logradouro, e.numero, e.complemento].filter((x) => x?.trim()).join(', ');
  const cidade = [e.cidade, e.uf].filter((x) => x?.trim()).join('/');
  const cep = (e.cep ?? '').replace(/\D/g, '');
  return [rua, e.bairro?.trim(), cidade, cep.length === 8 ? `CEP ${cep.slice(0, 5)}-${cep.slice(5)}` : e.cep ?? ''].filter(Boolean).join(' · ');
}

/** Telefone, WhatsApp (se for outro número), e-mail e site. */
export function contatosEmLinha(x: { telefone?: string | null; whatsapp?: string | null; email?: string | null; site?: string | null }) {
  const tel = (x.telefone ?? '').replace(/\D/g, '');
  const zap = (x.whatsapp ?? '').replace(/\D/g, '');
  return [x.telefone ? `Tel. ${telefone(x.telefone)}` : '', zap && zap !== tel ? `WhatsApp ${telefone(x.whatsapp)}` : '', x.email ?? '', x.site ?? '']
    .filter(Boolean)
    .join(' · ');
}

export interface EmpresaOs extends Endereco {
  razaoSocial: string;
  nomeFantasia: string | null;
  cnpj: string | null;
  inscricaoEstadual?: string | null;
  telefone: string | null;
  whatsapp?: string | null;
  email: string | null;
  site?: string | null;
  segmento: string;
  camposObservacao: { id: string; rotulo: string; emOs: boolean; imprimir: boolean }[];
  ordemCamposOs: string[];
}

export interface PixOs {
  valor: number;
  codigo: string;
  /** Pix é só a entrada (meio com várias parcelas). */
  entrada: boolean;
}

/** A OS como `OsService.carregar` devolve (só o que o documento usa). */
export interface OsDoc {
  numero: number;
  /** Ainda é orçamento: o documento sai como "Orçamento". */
  orcamento?: boolean;
  status: string;
  dataAbertura: string;
  previsao: string | null;
  concluidaEm: Date | string | null;
  equipamento: string | null;
  solicitacao: string;
  solucao: string | null;
  observacoesExtras: Record<string, string>;
  condicaoPagamento: string | null;
  garantiaDias: number | null;
  desconto: string;
  total: string;
  totalServicos: string;
  totalProdutos: string;
  itens: { tipo: string; descricao: string; quantidade: string; valorUnitario: string }[];
  cliente: Endereco & {
    nome: string;
    nomeFantasia: string | null;
    documento: string | null;
    telefone: string | null;
    inscricaoEstadual?: string | null;
    whatsapp?: string | null;
    email?: string | null;
  };
  tecnico: { nome: string } | null;
}

/** Valor do Pix na hora: à vista ou a entrada (parcela do dia 0) de um meio Pix. Igual a `valorPixNaHora` da tela. */
export function valorPixNaHora(meio: { forma: string; dias: number[] } | undefined | null, total: number) {
  if (!meio || meio.forma !== 'PIX' || meio.dias[0] !== 0 || !(total > 0)) return 0;
  const c = Math.round(total * 100);
  const n = meio.dias.length;
  const base = Math.floor(c / n);
  return (base + (c - base * n)) / 100;
}

function rotulos(empresa: EmpresaOs) {
  const informatica = empresa.segmento === 'INFORMATICA';
  return { solicitacao: informatica ? 'Problema relatado' : 'Solicitação', solucao: informatica ? 'Laudo técnico' : 'Serviço realizado' };
}

/** Blocos de texto na ordem que a empresa arrastou; vazios ficam de fora, menos solicitação e solução. */
function blocos(os: OsDoc, empresa: EmpresaOs) {
  const r = rotulos(empresa);
  const lista = [
    { id: 'equipamento', rotulo: 'Equipamentos', texto: os.equipamento, sempre: false },
    { id: 'solicitacao', rotulo: r.solicitacao, texto: os.solicitacao, sempre: true },
    { id: 'solucao', rotulo: r.solucao, texto: os.solucao, sempre: true },
    ...(empresa.camposObservacao ?? [])
      .filter((c) => c.emOs && c.imprimir)
      .map((c) => ({ id: c.id, rotulo: c.rotulo, texto: os.observacoesExtras?.[c.id] ?? null, sempre: false })),
  ];
  const pos = new Map((empresa.ordemCamposOs ?? []).map((id, k) => [id, k]));
  return lista
    .map((b, k) => ({ b, k: pos.has(b.id) ? pos.get(b.id)! : 1000 + k }))
    .sort((a, b) => a.k - b.k)
    .map((x) => x.b)
    .filter((b) => b.sempre || b.texto);
}

function grupos(os: OsDoc) {
  return [
    { titulo: 'Serviços', itens: os.itens.filter((i) => i.tipo !== 'PRODUTO'), total: os.totalServicos },
    { titulo: 'Produtos e peças', itens: os.itens.filter((i) => i.tipo === 'PRODUTO'), total: os.totalProdutos },
  ].filter((g) => g.itens.length);
}

function garantiaAte(dias: number | null, base: Date | string | null) {
  if (dias == null || !base) return null;
  const s = base instanceof Date ? base.toISOString() : base;
  const d = new Date(s.slice(0, 10) + 'T12:00');
  d.setDate(d.getDate() + Number(dias));
  return d.toLocaleDateString('pt-BR');
}

/** PDF da OS em A4, no mesmo desenho da impressão. */
export async function pdfDaOs(os: OsDoc, empresa: EmpresaOs, pix: PixOs | null, logo: Logo | null): Promise<Buffer> {
  const doc = new PDFDocument({ size: 'A4', margin: 40, info: { Title: tituloOs(os), Author: empresa.nomeFantasia || empresa.razaoSocial } });
  const partes: Buffer[] = [];
  doc.on('data', (b: Buffer) => partes.push(b));
  const fim = new Promise<Buffer>((ok) => doc.on('end', () => ok(Buffer.concat(partes))));

  const esq = doc.page.margins.left;
  const larg = doc.page.width - doc.page.margins.left - doc.page.margins.right;
  const dir = esq + larg;
  const linha = (y: number, cor = '#e2e8f0', espessura = 0.7) => doc.moveTo(esq, y).lineTo(dir, y).lineWidth(espessura).strokeColor(cor).stroke();
  const titulo = (t: string, x: number, y: number, w?: number, align: 'left' | 'right' = 'left') =>
    doc.font('Helvetica-Bold').fontSize(7.5).fillColor(CINZA).text(t.toUpperCase(), x, y, { width: w, characterSpacing: 0.3, align });
  const garantirEspaco = (altura: number) => {
    if (doc.y + altura > doc.page.height - doc.page.margins.bottom) doc.addPage();
  };

  // Cabeçalho: logo + dados da empresa | número, data e situação.
  const topo = doc.y;
  // Logo da empresa (Dados da empresa); sem logo, o nome dela no lugar.
  let logoOk = false;
  if (logo) {
    try {
      doc.image(logo.conteudo, esq, topo, { fit: [larg * 0.5, 30] });
      logoOk = true;
    } catch {
      /* imagem que o PDF não lê: segue com o nome */
    }
  }
  if (!logoOk) doc.font('Helvetica-Bold').fontSize(16).fillColor(ROXO).text(empresa.nomeFantasia || empresa.razaoSocial, esq, topo + 6, { width: larg * 0.6 });
  const larguraEmpresa = larg * 0.64;
  doc.font('Helvetica-Bold').fontSize(8).fillColor(TEXTO).text(empresa.razaoSocial, esq, topo + 36, { width: larguraEmpresa });
  const linhasEmpresa = [
    [empresa.cnpj ? `CNPJ ${documento(empresa.cnpj)}` : '', empresa.inscricaoEstadual?.trim() ? `IE ${empresa.inscricaoEstadual.trim()}` : ''].filter(Boolean).join(' · '),
    enderecoEmLinha(empresa),
    contatosEmLinha(empresa),
  ].filter(Boolean);
  doc.font('Helvetica').fontSize(8).fillColor(CINZA);
  for (const l of linhasEmpresa) doc.text(l, { width: larguraEmpresa });
  const yEsq = doc.y;
  doc.font('Helvetica-Bold').fontSize(20).fillColor(ROXO).text(tituloOs(os), esq, topo, { width: larg, align: 'right' });
  doc.font('Helvetica').fontSize(8).fillColor(CINZA).text(`Data${os.orcamento ? '' : ' da OS'}: ${dataBr(os.dataAbertura)}`, { width: larg, align: 'right' });
  doc.text(STATUS[os.status] ?? os.status, { width: larg, align: 'right' });
  let y = Math.max(yEsq, doc.y) + 8;
  linha(y, ROXO, 1.5);
  y += 10;

  // Cliente e atendimento.
  const meia = larg / 2 - 8;
  titulo('Cliente', esq, y, meia);
  doc.font('Helvetica-Bold').fontSize(10).fillColor(TEXTO).text(os.cliente.nomeFantasia || os.cliente.nome, esq, doc.y + 2, { width: meia });
  const cli = os.cliente;
  const docCli = documento(cli.documento);
  const linhasCliente = [
    cli.nomeFantasia && cli.nomeFantasia !== cli.nome ? cli.nome : '',
    [docCli ? `${docCli.length > 14 ? 'CNPJ' : 'CPF'} ${docCli}` : '', cli.inscricaoEstadual?.trim() ? `IE ${cli.inscricaoEstadual.trim()}` : ''].filter(Boolean).join(' · '),
    enderecoEmLinha(cli),
    contatosEmLinha(cli),
  ].filter(Boolean);
  doc.font('Helvetica').fontSize(8).fillColor(CINZA);
  for (const l of linhasCliente) doc.text(l, { width: meia });
  const yCli = doc.y;
  const xAt = esq + larg / 2 + 8;
  titulo('Atendimento', xAt, y, meia);
  doc.font('Helvetica').fontSize(9).fillColor(TEXTO).text(`Técnico: ${os.tecnico?.nome ?? '-'}`, xAt, y + 11, { width: meia });
  if (os.previsao) doc.text(`Entrega: ${dataBr(os.previsao)}`, { width: meia });
  if (os.concluidaEm) doc.text(`Concluída em: ${dataBr(os.concluidaEm)}`, { width: meia });
  y = Math.max(yCli, doc.y) + 10;
  linha(y);
  doc.y = y + 10;

  // Textos (solicitação, laudo, observações impressas).
  for (const b of blocos(os, empresa)) {
    garantirEspaco(40);
    titulo(b.rotulo, esq, doc.y, larg);
    doc.font('Helvetica').fontSize(9.5).fillColor(TEXTO).text(b.texto || ' ', esq, doc.y + 2, { width: larg });
    doc.y += 8;
    linha(doc.y);
    doc.y += 10;
  }

  // Itens.
  const cQtd = 50;
  const cUnit = 80;
  const cTot = 80;
  const cDesc = larg - cQtd - cUnit - cTot;
  for (const g of grupos(os)) {
    garantirEspaco(50);
    const yH = doc.y;
    titulo(g.titulo, esq, yH, cDesc);
    titulo('Qtd.', esq + cDesc, yH, cQtd, 'right');
    titulo('Unitário', esq + cDesc + cQtd, yH, cUnit, 'right');
    titulo('Total', esq + cDesc + cQtd + cUnit, yH, cTot, 'right');
    doc.y = yH + 12;
    linha(doc.y);
    doc.y += 4;
    for (const i of g.itens) {
      garantirEspaco(20);
      const yI = doc.y;
      doc.font('Helvetica').fontSize(9).fillColor(TEXTO).text(i.descricao, esq, yI, { width: cDesc - 6 });
      const yFim = doc.y;
      doc.text(qtd(i.quantidade), esq + cDesc, yI, { width: cQtd, align: 'right' });
      doc.text(reais(i.valorUnitario), esq + cDesc + cQtd, yI, { width: cUnit, align: 'right' });
      doc.text(reais(Number(i.quantidade) * Number(i.valorUnitario)), esq + cDesc + cQtd + cUnit, yI, { width: cTot, align: 'right' });
      doc.y = Math.max(yFim, doc.y) + 3;
      linha(doc.y, '#f1f5f9');
      doc.y += 4;
    }
    doc.y += 6;
  }
  const gs = grupos(os);
  if (gs.length) {
    garantirEspaco(60);
    doc.font('Helvetica').fontSize(9).fillColor(TEXTO);
    for (const g of gs) doc.text(`${g.titulo}: ${reais(g.total)}`, esq, doc.y, { width: larg, align: 'right' });
    if (Number(os.desconto) > 0) doc.text(`Desconto: -${reais(os.desconto)}`, esq, doc.y, { width: larg, align: 'right' });
    doc.font('Helvetica-Bold').fontSize(12).fillColor(ROXO).text(`Total: ${reais(os.total)}`, esq, doc.y + 2, { width: larg, align: 'right' });
    doc.y += 10;
  }

  // Pagamento e garantia.
  if (os.condicaoPagamento || os.garantiaDias != null) {
    garantirEspaco(50);
    linha(doc.y);
    const yP = doc.y + 10;
    let yFim = yP;
    if (os.condicaoPagamento) {
      titulo('Condição de pagamento', esq, yP, meia);
      doc.font('Helvetica').fontSize(9.5).fillColor(TEXTO).text(os.condicaoPagamento, esq, yP + 11, { width: meia });
      yFim = doc.y;
    }
    if (os.garantiaDias != null) {
      const ate = garantiaAte(os.garantiaDias, os.concluidaEm ?? os.previsao);
      titulo('Garantia', xAt, yP, meia);
      doc.font('Helvetica').fontSize(9.5).fillColor(TEXTO).text(`${os.garantiaDias} dias${ate ? ` (até ${ate})` : ', a contar da entrega'}`, xAt, yP + 11, { width: meia });
      yFim = Math.max(yFim, doc.y);
    }
    doc.y = yFim + 10;
  }

  // Pix com QR code.
  if (pix) {
    garantirEspaco(120);
    linha(doc.y);
    const yQ = doc.y + 10;
    const qr = await QRCode.toBuffer(pix.codigo, { type: 'png', margin: 1, width: 300, errorCorrectionLevel: 'M' });
    doc.image(qr, esq, yQ, { width: 96, height: 96 });
    const xT = esq + 110;
    const wT = larg - 110;
    titulo(pix.entrada ? 'Entrada no Pix' : 'Pague com Pix', xT, yQ, wT);
    doc.font('Helvetica-Bold').fontSize(13).fillColor(TEXTO).text(reais(pix.valor), xT, yQ + 12, { width: wT });
    doc.font('Helvetica').fontSize(8).fillColor(CINZA).text('Aponte a câmera do app do banco ou use o Pix copia e cola:', xT, doc.y + 2, { width: wT });
    doc.font('Courier').fontSize(7).text(pix.codigo, xT, doc.y + 3, { width: wT });
    doc.y = Math.max(doc.y, yQ + 96) + 10;
  }

  // Assinaturas.
  garantirEspaco(70);
  const yA = Math.max(doc.y + 40, doc.y);
  const wA = larg / 2 - 20;
  doc.moveTo(esq, yA).lineTo(esq + wA, yA).lineWidth(0.7).strokeColor('#94a3b8').stroke();
  doc.moveTo(dir - wA, yA).lineTo(dir, yA).stroke();
  doc.font('Helvetica').fontSize(8).fillColor(CINZA).text('Técnico responsável', esq, yA + 4, { width: wA, align: 'center' });
  doc.text('Cliente: nome, assinatura e data', dir - wA, yA + 4, { width: wA, align: 'center' });

  doc.end();
  return fim;
}

/** Faixa branca com a logo da empresa no topo do e-mail (sem logo, não aparece). */
export function cabecalhoLogo(nomeEmpresa: string, temLogo: boolean) {
  if (!temLogo) return '';
  return `<tr><td style="padding:20px 24px 16px;background:#ffffff"><img src="cid:${CID_LOGO}" alt="${esc(nomeEmpresa)}" height="40" style="display:block;border:0;height:40px;width:auto;max-width:240px"></td></tr>`;
}

/** Nome do arquivo anexado. */
export const nomePdfOs = (numero: number, orcamento = false) => `${orcamento ? 'Orcamento' : 'OS'}-${numero}.pdf`;
/** Nome do documento: "Orçamento" enquanto o cliente não aprovou, senão "Ordem de serviço". */
export const nomeDocOs = (os: { orcamento?: boolean }) => (os.orcamento ? 'Orçamento' : 'Ordem de serviço');
/** Título curto do cabeçalho: "Orçamento 14" ou "OS 14". */
export const tituloOs = (os: { numero: number; orcamento?: boolean }) => `${os.orcamento ? 'Orçamento' : 'OS'} ${os.numero}`;

/** Mensagem inicial sugerida (o usuário pode mudar antes de enviar). */
export function mensagemPadraoOs(os: OsDoc) {
  return [`Olá, ${os.cliente.nomeFantasia || os.cliente.nome}.`, '', `Seguem os documentos ${os.orcamento ? 'do orçamento' : 'da ordem de serviço'} nº ${os.numero}, anexados a este e-mail.`, '', 'Qualquer dúvida, é só responder este e-mail.'].join(
    '\n',
  );
}

/** Boleto escolhido para ir no e-mail da OS (linha digitável, Pix e link do PDF no corpo). */
export interface BoletoNoEmail {
  valor: string;
  /** AAAA-MM-DD */
  vencimento: string;
  parcela: string | null;
  linhaDigitavel: string | null;
  pixCopiaCola: string | null;
  urlPdf: string | null;
  /** Identificador da imagem do QR code do Pix (cid), quando há Pix. */
  cidQr: string | null;
}

/** NFS-e escolhida para ir no e-mail da OS. */
export interface NotaNoEmail {
  numero: string | null;
  teste: boolean;
  url: string | null;
}

/** O que o usuário escolheu mandar junto: arquivos anexados, boletos e notas. */
export interface DocumentosNoEmail {
  anexos: string[];
  boletos: BoletoNoEmail[];
  notas: NotaNoEmail[];
}

const SO_OS = (os: OsDoc): DocumentosNoEmail => ({ anexos: [nomePdfOs(os.numero, os.orcamento)], boletos: [], notas: [] });

/** Corpo do e-mail: a mensagem do usuário + resumo da OS + boletos/notas escolhidos. Versão em texto (para quem não lê HTML) e em HTML. */
export function emailDaOs(os: OsDoc, empresa: EmpresaOs, pix: PixOs | null, mensagem: string, temLogo: boolean, docs: DocumentosNoEmail = SO_OS(os)) {
  const nomeEmpresa = empresa.nomeFantasia || empresa.razaoSocial;
  const r = rotulos(empresa);
  const itens = os.itens.map((i) => ({ desc: i.descricao, qtd: qtd(i.quantidade), total: reais(Number(i.quantidade) * Number(i.valorUnitario)) }));

  const texto = [
    mensagem.trim(),
    '',
    `--- ${nomeDocOs(os)} nº ${os.numero} (${dataBr(os.dataAbertura)}) ---`,
    ...(os.equipamento ? [`Equipamentos: ${os.equipamento}`] : []),
    `${r.solicitacao}: ${os.solicitacao}`,
    ...(os.solucao ? [`${r.solucao}: ${os.solucao}`] : []),
    '',
    ...itens.map((i) => `- ${i.qtd}x ${i.desc}: ${i.total}`),
    ...(Number(os.desconto) > 0 ? [`Desconto: -${reais(os.desconto)}`] : []),
    `Total: ${reais(os.total)}`,
    ...(os.condicaoPagamento ? [`Pagamento: ${os.condicaoPagamento}`] : []),
    ...(pix ? ['', `${pix.entrada ? 'Entrada no Pix' : 'Pix'} de ${reais(pix.valor)} (copia e cola no app do banco):`, pix.codigo] : []),
    ...(os.garantiaDias != null ? [`Garantia: ${os.garantiaDias} dias a partir da entrega`] : []),
    ...docs.boletos.flatMap((b, k) => [
      '',
      `--- Boleto${docs.boletos.length > 1 ? ` ${k + 1}` : ''}${b.parcela ? ` (${b.parcela})` : ''}: ${reais(b.valor)}, vencimento ${dataBr(b.vencimento)} ---`,
      ...(b.linhaDigitavel ? ['Linha digitável:', b.linhaDigitavel] : []),
      ...(b.pixCopiaCola ? ['Pix copia e cola:', b.pixCopiaCola] : []),
      ...(b.urlPdf ? [`Boleto em PDF: ${b.urlPdf}`] : []),
    ]),
    ...docs.notas.flatMap((n) => ['', `Nota fiscal de serviço (NFS-e) nº ${n.numero ?? '-'}${n.teste ? ' (ambiente de testes, sem valor fiscal)' : ''}`, ...(n.url ? [`Consulte a nota em: ${n.url}`] : [])]),
    ...(docs.anexos.length ? ['', `Anexos: ${docs.anexos.join(', ')}.`] : []),
    '',
    nomeEmpresa,
  ].join('\n');

  const paragrafos = esc(mensagem.trim())
    .split(/\n{2,}/)
    .map((p) => `<p style="margin:0 0 12px">${p.replace(/\n/g, '<br>')}</p>`)
    .join('');
  const campo = (rotulo: string, valor: string) =>
    `<tr><td style="padding:6px 0;color:${CINZA};font-size:12px;text-transform:uppercase;letter-spacing:.3px;vertical-align:top;width:150px">${esc(rotulo)}</td><td style="padding:6px 0;white-space:pre-wrap">${esc(valor)}</td></tr>`;
  const linhasItens = itens
    .map(
      (i) =>
        `<tr><td style="padding:8px 0;border-bottom:1px solid #f1f5f9">${esc(i.desc)}</td><td style="padding:8px 0 8px 12px;border-bottom:1px solid #f1f5f9;text-align:right;white-space:nowrap;color:${CINZA}">${esc(i.qtd)}x</td><td style="padding:8px 0 8px 12px;border-bottom:1px solid #f1f5f9;text-align:right;white-space:nowrap">${esc(i.total)}</td></tr>`,
    )
    .join('');

  const html = `<!DOCTYPE html><html lang="pt-BR"><body style="margin:0;padding:0;background:#f4f2f8">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f2f8;padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border-radius:12px;overflow:hidden;font-family:Manrope,Arial,Helvetica,sans-serif;color:${TEXTO};font-size:15px;line-height:1.5">
${cabecalhoLogo(nomeEmpresa, temLogo)}
<tr><td style="background:${ROXO};padding:20px 24px;color:#ffffff">
<div style="font-size:13px;opacity:.85">${esc(nomeEmpresa)}</div>
<div style="font-size:22px;font-weight:bold">${nomeDocOs(os)} nº ${os.numero}</div>
<div style="font-size:13px;opacity:.85">${esc(dataBr(os.dataAbertura))} · ${esc(STATUS[os.status] ?? os.status)}</div>
</td></tr>
<tr><td style="padding:24px">
${paragrafos}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:8px 0 16px;border-top:1px solid #e2e8f0">
${os.equipamento ? campo('Equipamentos', os.equipamento) : ''}
${campo(r.solicitacao, os.solicitacao)}
${os.solucao ? campo(r.solucao, os.solucao) : ''}
</table>
${
  itens.length
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 8px">${linhasItens}</table>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">
${Number(os.desconto) > 0 ? `<tr><td style="padding:2px 0;text-align:right;color:${CINZA}">Desconto: -${esc(reais(os.desconto))}</td></tr>` : ''}
<tr><td style="padding:6px 0;text-align:right;font-size:20px;font-weight:bold;color:${ROXO}">Total: ${esc(reais(os.total))}</td></tr>
</table>`
    : ''
}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:8px">
${os.condicaoPagamento ? campo('Pagamento', os.condicaoPagamento) : ''}
${os.garantiaDias != null ? campo('Garantia', `${os.garantiaDias} dias a partir da entrega`) : ''}
</table>
${
  pix
    ? `<div style="margin:16px 0;padding:16px;border-radius:8px;background:#f4f2f8">
<div style="font-size:12px;color:${CINZA};text-transform:uppercase;letter-spacing:.3px">${pix.entrada ? 'Entrada no Pix' : 'Pague com Pix'}</div>
<div style="font-size:20px;font-weight:bold;margin:2px 0 8px">${esc(reais(pix.valor))}</div>
<div style="font-size:13px;color:${CINZA};margin-bottom:6px">Pix copia e cola${docs.anexos.includes(nomePdfOs(os.numero, os.orcamento)) ? ' (o QR code está no PDF anexado)' : ''}:</div>
<div style="font-family:monospace;font-size:12px;background:#ffffff;border:1px solid #e2e8f0;padding:10px;border-radius:6px;word-break:break-all">${esc(pix.codigo)}</div>
</div>`
    : ''
}
${docs.boletos.map((b, k) => blocoBoleto(b, k, docs.boletos.length)).join('')}
${docs.notas
  .map(
    (n) => `<div style="margin:16px 0;padding:16px;border-radius:8px;border:1px solid #e2e8f0">
<div style="font-size:12px;color:${CINZA};text-transform:uppercase;letter-spacing:.3px">Nota fiscal de serviço</div>
<div style="font-size:16px;font-weight:bold;margin:2px 0">NFS-e nº ${esc(n.numero ?? '-')}${n.teste ? ` <span style="font-size:12px;color:#b45309;font-weight:normal">(ambiente de testes, sem valor fiscal)</span>` : ''}</div>
${n.url ? `<a href="${esc(n.url)}" style="color:${ROXO};font-size:14px">Consultar a nota no portal do governo</a>` : ''}
</div>`,
  )
  .join('')}
${
  docs.anexos.length
    ? `<div style="margin-top:16px;padding:12px 16px;border:1px dashed ${ROXO};border-radius:8px;font-size:14px">📎 ${docs.anexos.length > 1 ? 'Arquivos anexados' : 'Arquivo anexado'}: ${docs.anexos.map((a) => `<b>${esc(a)}</b>`).join(', ')}</div>`
    : ''
}
</td></tr>
<tr><td style="padding:16px 24px;background:#faf9fc;color:${CINZA};font-size:12px;border-top:1px solid #eee">
${esc(empresa.razaoSocial)}${empresa.cnpj ? ` · CNPJ ${esc(documento(empresa.cnpj))}` : ''}${empresa.telefone ? ` · ${esc(telefone(empresa.telefone))}` : ''}${enderecoEmLinha(empresa) ? `<br>${esc(enderecoEmLinha(empresa))}` : ''}<br>Para falar com a gente, é só responder este e-mail.
</td></tr>
</table></td></tr></table></body></html>`;

  return { texto, html };
}

/** Cartão de um boleto no e-mail da OS: valor, vencimento, linha digitável, Pix (com QR code embutido) e botão do PDF. */
function blocoBoleto(b: BoletoNoEmail, k: number, total: number) {
  const rotulo = `Boleto${total > 1 ? ` ${k + 1}` : ''}${b.parcela ? ` · ${b.parcela}` : ''}`;
  const caixa = (t: string) =>
    `<div style="font-family:monospace;font-size:12px;background:#ffffff;border:1px solid #e2e8f0;padding:10px;border-radius:6px;word-break:break-all">${esc(t)}</div>`;
  return `<div style="margin:16px 0;padding:16px;border-radius:8px;background:#f4f2f8">
<div style="font-size:12px;color:${CINZA};text-transform:uppercase;letter-spacing:.3px">${esc(rotulo)}</div>
<div style="font-size:20px;font-weight:bold;margin:2px 0 8px">${esc(reais(b.valor))} <span style="font-size:14px;font-weight:normal;color:${CINZA}">vence em ${esc(dataBr(b.vencimento))}</span></div>
${b.linhaDigitavel ? `<div style="font-size:13px;color:${CINZA};margin:8px 0 6px">Linha digitável:</div>${caixa(b.linhaDigitavel)}` : ''}
${b.pixCopiaCola ? `${b.cidQr ? `<div style="margin:12px 0 4px"><img src="cid:${b.cidQr}" alt="QR code do Pix" width="160" height="160" style="display:block;border:0"></div>` : ''}<div style="font-size:13px;color:${CINZA};margin:8px 0 6px">Pix copia e cola:</div>${caixa(b.pixCopiaCola)}` : ''}
${b.urlPdf ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin-top:12px"><tr><td style="background:${ROXO};border-radius:6px"><a href="${esc(b.urlPdf)}" style="display:inline-block;padding:10px 18px;color:#ffffff;text-decoration:none;font-weight:bold;font-size:14px">Abrir boleto em PDF</a></td></tr></table>` : ''}
</div>`;
}

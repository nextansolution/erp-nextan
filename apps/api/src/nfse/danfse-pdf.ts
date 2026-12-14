import PDFDocument from 'pdfkit';
import QRCode from 'qrcode';
import type { Logo } from '../empresa/logo';
import { documento, reais, telefone } from '../os/os-documento';
import { dadosDanfse } from './danfse';
import { urlConsultaPublica } from './nfse.service';

/**
 * DANFSe em PDF (A4), no mesmo leiaute da tela /imprimir/nfse/[id] (NT 008), montado no servidor
 * para ir anexado no e-mail. O governo desligou a API que gerava o PDF.
 */

type Dados = ReturnType<typeof dadosDanfse>;

const dataBr = (d?: string | null) => (d ? new Date(d.length === 10 ? d + 'T12:00' : d).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' }) : '-');
const dataHoraBr = (d?: string | null) => (d ? new Date(d).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' }) : '-');
const moeda = (v?: string | null) => (v ? reais(v) : '-');
const cep = (v?: string | null) => (v ? v.replace(/^(\d{5})(\d{3})$/, '$1-$2') : '');
const endereco = (e: Dados['prestador']['endereco'] | null | undefined) => (e ? [e.logradouro, e.numero, e.complemento, e.bairro].filter(Boolean).join(', ') : '');

/** Nome do arquivo anexado. */
export const nomePdfNfse = (numero: string | null) => `NFSe-${numero ?? 'sem-numero'}.pdf`;

export async function pdfDaNfse(d: Dados, opcoes: { cancelada?: boolean; logo?: Logo | null } = {}): Promise<Buffer> {
  const doc = new PDFDocument({ size: 'A4', margin: 24, info: { Title: `NFS-e ${d.numero ?? ''}`, Author: d.prestador.nome ?? '' } });
  const partes: Buffer[] = [];
  doc.on('data', (b: Buffer) => partes.push(b));
  const fim = new Promise<Buffer>((ok) => doc.on('end', () => ok(Buffer.concat(partes))));

  const esq = doc.page.margins.left;
  const larg = doc.page.width - doc.page.margins.left - doc.page.margins.right;
  const teste = d.ambiente !== 'producao';
  const borda = '#94a3b8';
  let y = doc.page.margins.top;

  // Cabeçalho: logo | título | município e ambiente.
  const altCab = 44;
  doc.rect(esq, y, larg, altCab).fillAndStroke('#f1f5f9', borda);
  if (opcoes.logo) {
    try {
      doc.image(opcoes.logo.conteudo, esq + 6, y + 7, { fit: [larg / 3 - 12, altCab - 14] });
    } catch {
      /* imagem que o PDF não lê: segue sem logo */
    }
  }
  doc.fillColor('#0f172a').font('Helvetica-Bold').fontSize(9);
  doc.text('DANFSe v2.0', esq + larg / 3, y + 6, { width: larg / 3, align: 'center' });
  doc.text('Documento Auxiliar da NFS-e', { width: larg / 3, align: 'center' });
  if (teste) doc.fillColor('#dc2626').text('NFS-e SEM VALIDADE JURÍDICA', { width: larg / 3, align: 'center' });
  doc.fillColor('#0f172a').font('Helvetica').fontSize(8).text(d.municipioEmissor ?? '', esq + (2 * larg) / 3, y + 6, { width: larg / 3 - 6, align: 'right' });
  doc.fontSize(6).text(d.ambienteGerador, { width: larg / 3 - 6, align: 'right' });
  doc.text(teste ? 'Produção restrita (homologação)' : 'Produção', { width: larg / 3 - 6, align: 'right' });
  y += altCab;

  /** Título cinza de um bloco. */
  const titulo = (t: string, w = larg, x = esq) => {
    doc.rect(x, y, w, 11).fillAndStroke('#f1f5f9', borda);
    doc.fillColor('#0f172a').font('Helvetica-Bold').fontSize(7).text(t.toUpperCase(), x + 4, y + 2.5, { width: w - 8, lineBreak: false });
    y += 11;
  };
  /** Uma linha de campos (rótulo em cima, valor embaixo), com larguras em "colunas" de `cols`. */
  const linhaCampos = (campos: { r: string; v?: string | null; span?: number; destaque?: boolean }[], cols = 4, w = larg, x = esq) => {
    const col = w / cols;
    const medidas = campos.map((c) => {
      const cw = col * (c.span ?? 1) - 6;
      doc.font('Helvetica-Bold').fontSize(5.5);
      const hr = doc.heightOfString(c.r.toUpperCase(), { width: cw });
      doc.font(c.destaque ? 'Helvetica-Bold' : 'Helvetica').fontSize(c.destaque ? 9 : 7);
      return { hr, hv: doc.heightOfString(c.v || '-', { width: cw }) };
    });
    const hRot = Math.max(...medidas.map((m) => m.hr));
    const h = Math.max(20, ...medidas.map((m) => hRot + 4 + m.hv)) + 3;
    let cx = x;
    for (const c of campos) {
      const cw = col * (c.span ?? 1);
      doc.rect(cx, y, cw, h).lineWidth(0.5).stroke(borda);
      doc.fillColor('#0f172a').font('Helvetica-Bold').fontSize(5.5).text(c.r.toUpperCase(), cx + 3, y + 2.5, { width: cw - 6 });
      doc.font(c.destaque ? 'Helvetica-Bold' : 'Helvetica').fontSize(c.destaque ? 9 : 7).text(c.v || '-', cx + 3, y + 3.5 + hRot, { width: cw - 6 });
      cx += cw;
    }
    y += h;
  };

  // Dados da NFS-e + QR code de consulta.
  const wQr = 100;
  const wDados = larg - wQr;
  const yDados = y;
  titulo('Dados da NFS-e', wDados);
  linhaCampos([{ r: 'Chave de acesso da NFS-e', v: d.chave, span: 3 }], 3, wDados);
  linhaCampos(
    [
      { r: 'Número da NFS-e', v: d.numero },
      { r: 'Competência da NFS-e', v: dataBr(d.competencia) },
      { r: 'Data e hora da emissão da NFS-e', v: dataHoraBr(d.emitidaEm) },
    ],
    3,
    wDados,
  );
  linhaCampos(
    [
      { r: 'Número da DPS', v: d.numeroDps },
      { r: 'Série da DPS', v: d.serieDps },
      { r: 'Data e hora da emissão da DPS', v: dataHoraBr(d.dpsEmitidaEm) },
    ],
    3,
    wDados,
  );
  linhaCampos(
    [
      { r: 'Emitente da NFS-e', v: 'Prestador do serviço' },
      { r: 'Situação da NFS-e', v: opcoes.cancelada ? 'Cancelada' : 'Autorizada' },
      { r: 'Finalidade', v: 'NFS-e regular' },
    ],
    3,
    wDados,
  );
  const xQr = esq + wDados;
  doc.rect(xQr, yDados, wQr, y - yDados).lineWidth(0.5).stroke(borda);
  if (d.chave) {
    const qr = await QRCode.toBuffer(urlConsultaPublica(d.chave), { type: 'png', margin: 0, width: 240, errorCorrectionLevel: 'M' });
    doc.image(qr, xQr + (wQr - 62) / 2, yDados + 6, { width: 62, height: 62 });
  }
  doc
    .font('Helvetica')
    .fontSize(5)
    .fillColor('#0f172a')
    .text('A autenticidade desta NFS-e pode ser verificada pela leitura deste código QR ou pela consulta da chave de acesso no portal nacional da NFS-e.', xQr + 5, yDados + 72, {
      width: wQr - 10,
      align: 'center',
    });

  const p = d.prestador;
  titulo('Prestador / Fornecedor');
  linhaCampos([
    { r: 'CNPJ / CPF / NIF', v: documento(p.documento) },
    { r: 'Indicador municipal (inscrição)', v: p.inscricaoMunicipal },
    { r: 'Telefone', v: p.telefone ? telefone(p.telefone) : '' },
    { r: 'E-mail', v: p.email },
  ]);
  linhaCampos([
    { r: 'Nome / nome empresarial', v: p.nome, span: 2 },
    { r: 'Município / sigla UF', v: [d.municipioEmissor, p.endereco?.uf].filter(Boolean).join(' / ') },
    { r: 'Código IBGE / CEP', v: [p.endereco?.codigoMunicipio, cep(p.endereco?.cep)].filter(Boolean).join(' / ') },
  ]);
  linhaCampos([
    { r: 'Endereço', v: endereco(p.endereco), span: 2 },
    { r: 'Simples Nacional na data de competência', v: p.simplesNacional },
    { r: 'Regime de apuração tributária pelo SN', v: p.regimeApuracao },
  ]);

  const t = d.tomador;
  titulo('Tomador / Adquirente');
  if (t) {
    linhaCampos([
      { r: 'CNPJ / CPF / NIF', v: documento(t.documento) },
      { r: 'Indicador municipal (inscrição)', v: t.inscricaoMunicipal },
      { r: 'Telefone', v: t.telefone ? telefone(t.telefone) : '' },
      { r: 'E-mail', v: t.email },
    ]);
    linhaCampos([
      { r: 'Nome / nome empresarial', v: t.nome, span: 2 },
      { r: 'Código IBGE / CEP', v: [t.endereco?.codigoMunicipio, cep(t.endereco?.cep)].filter(Boolean).join(' / '), span: 2 },
    ]);
    linhaCampos([{ r: 'Endereço', v: endereco(t.endereco), span: 4 }]);
  } else linhaCampos([{ r: 'Tomador', v: 'Tomador não identificado na NFS-e', span: 4 }]);

  titulo('Intermediário da operação');
  linhaCampos([{ r: 'Intermediário', v: 'Não identificado na NFS-e', span: 4 }]);

  titulo('Serviço prestado');
  linhaCampos([
    { r: 'Código de tributação nacional / municipal', v: [d.servico.codigoTributacao, d.servico.codigoMunicipal].filter(Boolean).join(' / ') },
    { r: 'Código da NBS', v: d.servico.nbs },
    { r: 'Local da prestação / sigla UF / país', v: [d.servico.localPrestacao, p.endereco?.uf, 'Brasil'].filter(Boolean).join(' / '), span: 2 },
  ]);
  linhaCampos([{ r: 'Descrição do código de tributação nacional', v: d.servico.descricaoTributacao, span: 4 }]);
  linhaCampos([{ r: 'Descrição do serviço', v: d.servico.descricao, span: 4 }]);

  titulo('Tributação municipal (ISSQN)');
  linhaCampos([
    { r: 'Tipo de tributação do ISSQN', v: d.issqn.tributacao },
    { r: 'Município de incidência do ISSQN', v: d.issqn.municipioIncidencia },
    { r: 'Regime especial de tributação', v: d.issqn.regimeEspecial },
    { r: 'Retenção do ISSQN', v: d.issqn.retido ? 'Retido pelo tomador' : 'Não retido' },
  ]);
  linhaCampos([
    { r: 'BC ISSQN', v: moeda(d.issqn.baseCalculo) },
    { r: 'Alíquota aplicada', v: d.issqn.aliquota ? `${d.issqn.aliquota}%` : '-' },
    { r: 'ISSQN apurado', v: moeda(d.issqn.valor) },
    { r: 'Desconto incondicionado', v: moeda(d.valores.descontoIncondicionado) },
  ]);

  titulo('Valor total da NFS-e');
  linhaCampos([
    { r: 'Valor da operação / serviço', v: moeda(d.valores.servico) },
    { r: 'Desconto condicionado', v: moeda(d.valores.descontoCondicionado) },
    { r: 'Total das retenções (ISSQN / federais)', v: moeda(d.valores.retencoes) },
    { r: 'Valor líquido da NFS-e', v: moeda(d.valores.liquido), destaque: true },
  ]);

  titulo('Informações complementares');
  linhaCampos([{ r: 'Totais aproximados dos tributos (Lei 12.741/2012)', v: d.tributosAproximados, span: 4 }]);
  if (d.informacoesComplementares) linhaCampos([{ r: 'Outras informações', v: d.informacoesComplementares, span: 4 }]);

  if (d.chave) doc.font('Helvetica').fontSize(6).fillColor('#64748b').text(`Consulta: ${urlConsultaPublica(d.chave)}`, esq, y + 4, { width: larg });

  if (opcoes.cancelada) {
    doc.save();
    doc.rotate(-45, { origin: [doc.page.width / 2, doc.page.height / 2] });
    doc.font('Helvetica-Bold').fontSize(72).fillColor('#94a3b8').opacity(0.5).text('CANCELADA', 0, doc.page.height / 2 - 40, { width: doc.page.width, align: 'center' });
    doc.restore();
  }

  doc.end();
  return fim;
}

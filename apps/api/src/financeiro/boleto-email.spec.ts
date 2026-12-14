import { CID_QR_PIX, emailDoBoleto } from './boleto-email';

const base = {
  empresa: { nome: 'NEXTAN', razaoSocial: 'NEXTAN SOLUTION LTDA', cnpj: '12345678000199', telefone: '41999998888' },
  cliente: 'Cliente <Teste>',
  descricao: 'OS 12',
  valor: '5.00',
  vencimento: '2027-01-04',
  linhaDigitavel: '40390000076082929602313578892013816810000000500',
  pixCopiaCola: '00020101021226810014br.gov.bcb.pix',
  urlPdf: 'https://exemplo.com/boleto.pdf',
  nota: { linhas: ['Nota fiscal de serviço (NFS-e) nº 3', 'Chave de acesso: 4125'], teste: true, url: null },
  temLogo: true,
};

describe('e-mail do boleto', () => {
  it('monta o HTML com faixa roxa, valor, QR do Pix, botão e rodapé da empresa', () => {
    const { html, texto } = emailDoBoleto(base);
    expect(html).toContain('Boleto de R$ 5,00');
    expect(html).toContain('Vencimento em 04/01/2027');
    expect(html).toContain('#66419b');
    expect(html).toContain(`cid:${CID_QR_PIX}`);
    expect(html).toContain('cid:logo-empresa@erp');
    expect(html).toContain('Abrir boleto em PDF');
    expect(html).toContain('CNPJ 12.345.678/0001-99');
    expect(html).toContain('Cliente &lt;Teste&gt;');
    expect(texto).toContain('Linha digitável do boleto:');
    expect(texto).toContain('Valor: R$ 5,00');
  });

  it('sem Pix, logo, PDF e nota, não mostra esses blocos', () => {
    const { html } = emailDoBoleto({ ...base, pixCopiaCola: null, urlPdf: null, nota: null, temLogo: false });
    expect(html).not.toContain('cid:');
    expect(html).not.toContain('Abrir boleto em PDF');
    expect(html).not.toContain('NFS-e');
  });
});

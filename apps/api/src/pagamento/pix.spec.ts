import { chavePixSchema, codigoPix, crc16 } from './pix';

describe('Pix copia e cola', () => {
  it('gera o exemplo do manual do Banco Central (sem valor), com o CRC certo', () => {
    const c = codigoPix({ chave: '123e4567-e12b-12d1-a456-426655440000', nome: 'Fulano de Tal', cidade: 'BRASILIA' });
    expect(c).toBe('00020126580014br.gov.bcb.pix0136123e4567-e12b-12d1-a456-4266554400005204000053039865802BR5913Fulano de Tal6008BRASILIA62070503***63041D3D');
  });

  it('leva o valor, tira acentos, corta nome/cidade e fecha com CRC válido', () => {
    const c = codigoPix({ chave: '11222333000181', nome: 'Nextan Soluções em Tecnologia LTDA', cidade: 'São José dos Campos', valor: 150.5, txid: 'OS-123' });
    expect(c).toContain('5406150.50');
    expect(c).toContain('5925Nextan Solucoes em Tecnol');
    expect(c).toContain('6015Sao Jose dos Ca');
    expect(c).toContain('62090505OS123');
    expect(crc16(c.slice(0, -4))).toBe(c.slice(-4));
  });

  it('aceita as chaves no formato que as pessoas digitam', () => {
    expect(chavePixSchema.parse('11.222.333/0001-81')).toBe('11222333000181');
    expect(chavePixSchema.parse('529.982.247-25')).toBe('52998224725');
    expect(chavePixSchema.parse('(11) 98765-4321')).toBe('+5511987654321');
    expect(chavePixSchema.parse('+55 11 98765-4321')).toBe('+5511987654321');
    expect(chavePixSchema.parse('Financeiro@Nextan.com.br')).toBe('financeiro@nextan.com.br');
    expect(chavePixSchema.safeParse('qualquer coisa').success).toBe(false);
  });
});

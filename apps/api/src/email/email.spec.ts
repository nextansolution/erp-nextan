import { simpleParser } from 'mailparser';
import { listaDeEmails } from './email.service';
import { montarBruto } from './transporte';

describe('e-mail', () => {
  it('separa listas de e-mails digitadas', () => {
    expect(listaDeEmails('Maria@Cliente.com; contas@cliente.com, maria@cliente.com')).toEqual(['maria@cliente.com', 'contas@cliente.com']);
    expect(listaDeEmails('não é e-mail')).toEqual([]);
    expect(listaDeEmails(null)).toEqual([]);
  });

  it('monta o e-mail com os cabeçalhos que costuram a conversa', async () => {
    const bruto = await montarBruto({
      de: { nome: 'Financeiro NEXTAN', endereco: 'financeiro@nextan.com.br' },
      para: ['maria@cliente.com'],
      assunto: 'Re: Boleto de dezembro',
      texto: 'Olá, Maria. Recebemos, obrigado!',
      html: '<p>Olá, Maria.</p>',
      idMensagem: '<abc@nextan.com.br>',
      emRespostaA: '<resp1@cliente.com>',
      referencias: ['<orig@nextan.com.br>', '<resp1@cliente.com>'],
    });
    const e = await simpleParser(bruto);
    expect(e.messageId).toBe('<abc@nextan.com.br>');
    expect(e.inReplyTo).toBe('<resp1@cliente.com>');
    expect(e.references).toEqual(['<orig@nextan.com.br>', '<resp1@cliente.com>']);
    expect(e.subject).toBe('Re: Boleto de dezembro');
    expect(e.text?.trim()).toBe('Olá, Maria. Recebemos, obrigado!');
    expect(e.from?.value[0]).toEqual({ name: 'Financeiro NEXTAN', address: 'financeiro@nextan.com.br' });
  });
});

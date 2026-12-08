import Anthropic from '@anthropic-ai/sdk';
import { Inject, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { CLIENTE_ANTHROPIC, type ClienteAnthropic } from '../assistente/assistente.service';
import { config } from '../config';
import { NcmService } from './ncm.service';
import { REGIMES } from './tabelas';

export interface SugestaoFiscal {
  ncm: { codigo: string; descricao: string | null; motivo: string; conferido: boolean }[];
  cest: { codigo: string; motivo: string } | null;
  cClassTrib: { codigo: string; motivo: string } | null;
  codigoServico: { codigo: string; motivo: string } | null;
  nbs: { codigo: string; motivo: string } | null;
  aviso: string;
}

const FERRAMENTA: Anthropic.Tool = {
  name: 'sugerir_fiscal',
  description: 'Devolve a sugestão de classificação fiscal do produto ou serviço.',
  input_schema: {
    type: 'object',
    properties: {
      ncm: {
        type: 'array',
        description: 'Até 3 NCMs de 8 dígitos (só números), do mais provável para o menos provável. Vazio para serviço.',
        items: { type: 'object', properties: { codigo: { type: 'string' }, motivo: { type: 'string' } }, required: ['codigo', 'motivo'] },
      },
      cest: { type: ['object', 'null'], properties: { codigo: { type: 'string' }, motivo: { type: 'string' } }, description: 'CEST de 7 dígitos, só se o produto costuma ter substituição tributária; senão null.' },
      cClassTrib: {
        type: ['object', 'null'],
        properties: { codigo: { type: 'string' }, motivo: { type: 'string' } },
        description: 'Classificação tributária do IBS/CBS (6 dígitos). Use 000001 (tributação integral) salvo motivo claro, como Cesta Básica (200003) ou alimentos/higiene com redução de 60% (200034/200035).',
      },
      codigoServico: { type: ['object', 'null'], properties: { codigo: { type: 'string' }, motivo: { type: 'string' } }, description: 'Item da lista da LC 116/2003 (ex.: 14.01), só para serviço.' },
      nbs: { type: ['object', 'null'], properties: { codigo: { type: 'string' }, motivo: { type: 'string' } }, description: 'NBS de 9 dígitos, só para serviço.' },
      aviso: { type: 'string', description: 'Uma frase curta sobre o que o contador deve conferir.' },
    },
    required: ['ncm', 'cest', 'cClassTrib', 'codigoServico', 'nbs', 'aviso'],
  },
};

const so = (v: unknown, n: number) => {
  const d = String(v ?? '').replace(/\D/g, '');
  return d.length === n ? d : null;
};

/** Sugestão de NCM/CEST/cClassTrib pelo Claude. Só sugere: quem salva é o usuário. */
@Injectable()
export class SugestaoFiscalService {
  private readonly log = new Logger('SugestaoFiscal');
  constructor(
    @Inject(CLIENTE_ANTHROPIC) private readonly claude: ClienteAnthropic,
    private readonly ncm: NcmService,
  ) {}

  async sugerir(descricao: string, tipo: 'PRODUTO' | 'SERVICO', regime: string | null): Promise<SugestaoFiscal> {
    if (!this.claude) throw new ServiceUnavailableException('A sugestão com IA ainda não foi ligada: falta configurar a chave da API da Anthropic no servidor.');
    let msg: Anthropic.Message;
    try {
      msg = await this.claude.messages.create({
        model: config.anthropicModelo,
        max_tokens: 2000,
        system:
          'Você é um assistente fiscal brasileiro que ajuda a cadastrar produtos e serviços num ERP. ' +
          'Sugira a classificação fiscal mais provável. Use apenas códigos que você conhece; se não tiver segurança, diga no motivo. ' +
          'Responda sempre pela ferramenta sugerir_fiscal, em português simples.',
        tools: [FERRAMENTA],
        tool_choice: { type: 'tool', name: 'sugerir_fiscal' },
        messages: [
          {
            role: 'user',
            content: `Tipo: ${tipo === 'SERVICO' ? 'serviço' : 'produto'}\nRegime da empresa: ${REGIMES.find((r) => r.codigo === regime)?.descricao ?? 'não informado'}\nDescrição: ${descricao}`,
          },
        ],
      });
    } catch (e) {
      this.log.error(`Falha na sugestão fiscal: ${e instanceof Error ? e.message : e}`);
      throw new ServiceUnavailableException('Não foi possível pedir a sugestão agora. Tente de novo em instantes.');
    }
    const uso = msg.content.find((b): b is Anthropic.ToolUseBlock => b.type === 'tool_use');
    const r: any = uso?.input ?? {};

    // Confere cada NCM na tabela oficial: descarta o que não existe.
    const ncm: SugestaoFiscal['ncm'] = [];
    for (const n of Array.isArray(r.ncm) ? r.ncm.slice(0, 3) : []) {
      const codigo = so(n?.codigo, 8);
      if (!codigo || ncm.some((x) => x.codigo === codigo)) continue;
      const oficial = await this.ncm.descrever(codigo);
      if (oficial === null) continue; // não existe na tabela
      ncm.push({ codigo, descricao: oficial?.completa ?? null, motivo: String(n.motivo ?? ''), conferido: !!oficial });
    }
    const par = (v: any, n: number) => (v && so(v.codigo, n) ? { codigo: so(v.codigo, n)!, motivo: String(v.motivo ?? '') } : null);
    const servico = r.codigoServico && /^\d{1,2}\.\d{2}$/.test(String(r.codigoServico.codigo ?? '').trim()) ? { codigo: String(r.codigoServico.codigo).trim(), motivo: String(r.codigoServico.motivo ?? '') } : null;
    return {
      ncm: tipo === 'PRODUTO' ? ncm : [],
      cest: tipo === 'PRODUTO' ? par(r.cest, 7) : null,
      cClassTrib: par(r.cClassTrib, 6),
      codigoServico: tipo === 'SERVICO' ? servico : null,
      nbs: tipo === 'SERVICO' ? par(r.nbs, 9) : null,
      aviso: String(r.aviso ?? 'Confira com o seu contador antes de emitir notas.'),
    };
  }
}

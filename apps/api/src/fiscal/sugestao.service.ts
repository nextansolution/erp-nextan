import Anthropic from '@anthropic-ai/sdk';
import { HttpException, Inject, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { ajustarPedido, ProvedorIa } from '../ia/provedor';
import { config } from '../config';
import { UsoIaService } from '../uso-ia/uso-ia.service';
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
    private readonly ia: ProvedorIa,
    private readonly ncm: NcmService,
    private readonly usoIa: UsoIaService,
  ) {}

  async sugerir(u: { id: string; empresaId: string }, descricao: string, tipo: 'PRODUTO' | 'SERVICO', regime: string | null): Promise<SugestaoFiscal> {
    const ia = await this.ia.obter(u.empresaId);
    if (!ia.cliente) throw new ServiceUnavailableException(ia.motivo);
    const cliente = ia.cliente;
    let msg: Anthropic.Message;
    try {
      msg = await this.usoIa.medir(u, 'SUGESTAO_FISCAL', ia.modelo, async (medidor) => {
        const r = await cliente.messages.create(ajustarPedido({
        model: ia.modelo,
        max_tokens: 2000,
        system:
          'Você é um assistente fiscal brasileiro que ajuda a cadastrar produtos e serviços num ERP. ' +
          'Sugira a classificação fiscal mais provável. Use apenas códigos que você conhece; se não tiver segurança, diga no motivo. ' +
          'Responda sempre pela ferramenta sugerir_fiscal, em português simples.',
        tools: [FERRAMENTA],
        // O Opus 5.5 não aceita forçar a ferramenta (tool_choice "tool"): o pedido vai no system.
        tool_choice: { type: 'auto' },
        messages: [
          {
            role: 'user',
            content: `Tipo: ${tipo === 'SERVICO' ? 'serviço' : 'produto'}\nRegime da empresa: ${REGIMES.find((r) => r.codigo === regime)?.descricao ?? 'não informado'}\nDescrição: ${descricao}`,
          },
        ],
      }, ia.local));
        medidor.somar(r.usage);
        return r;
      });
    } catch (e) {
      if (e instanceof HttpException && e.getStatus() === 402) throw e; // franquia de IA acabou: o aviso vai como está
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

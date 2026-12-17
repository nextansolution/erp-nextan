import Anthropic from '@anthropic-ai/sdk';
import { HttpException, Injectable, Logger } from '@nestjs/common';
import { ajustarPedido, ProvedorIa } from '../ia/provedor';
import { UsoIaService } from '../uso-ia/uso-ia.service';
import { CAMPOS, NOMES_TIPOS, TIPOS_MIGRACAO, TipoMigracao } from './campos';
import type { Tabela } from './leitura';

export interface MapeamentoIa {
  tipo: TipoMigracao;
  mapeamento: (string | null)[];
  tipoItem: 'PRODUTO' | 'SERVICO' | null;
  nota: string;
}

const FERRAMENTA: Anthropic.Tool = {
  name: 'mapear_colunas',
  description: 'Devolve o que a planilha contém e a qual campo do ERP cada coluna corresponde.',
  input_schema: {
    type: 'object',
    properties: {
      tipo: { type: 'string', enum: [...TIPOS_MIGRACAO], description: 'O que a planilha contém.' },
      colunas: {
        type: 'array',
        description: 'Uma entrada por coluna da planilha, na mesma ordem.',
        items: {
          type: 'object',
          properties: {
            indice: { type: 'integer' },
            campo: { type: ['string', 'null'], description: 'id do campo do ERP, ou null para ignorar a coluna.' },
          },
          required: ['indice', 'campo'],
        },
      },
      tipoItem: { type: ['string', 'null'], enum: ['PRODUTO', 'SERVICO', null], description: 'Só para produtos sem coluna de tipo: se a lista parece toda de produtos ou de serviços.' },
      nota: { type: 'string', description: 'Até 2 frases simples para o usuário: o que foi reconhecido e o que ele deve conferir.' },
    },
    required: ['tipo', 'colunas', 'tipoItem', 'nota'],
  },
};

/**
 * A IA olha os títulos e algumas linhas da planilha e diz qual coluna é qual campo do ERP.
 * Só os títulos e até 5 exemplos por coluna vão para a IA, não a planilha inteira.
 */
@Injectable()
export class MapeadorIa {
  private readonly log = new Logger('MigracaoIa');
  constructor(
    private readonly ia: ProvedorIa,
    private readonly usoIa: UsoIaService,
  ) {}

  /** null = sem IA configurada (o mapeamento pelos títulos continua valendo). */
  async mapear(u: { id: string; empresaId: string }, t: Tabela, tipo: TipoMigracao | null, sistema: string | null): Promise<MapeamentoIa | null> {
    const ia = await this.ia.obter(u.empresaId);
    if (!ia.cliente) return null;
    const cliente = ia.cliente;

    const exemplos = t.cabecalho.map((titulo, i) => {
      const valores = [...new Set(t.linhas.map((l) => (l[i] ?? '').trim()).filter(Boolean))].slice(0, 5).map((v) => v.slice(0, 60));
      return `${i}. "${titulo}": ${valores.length ? valores.map((v) => JSON.stringify(v)).join(', ') : '(vazia)'}`;
    });
    const tipos = (tipo ? [tipo] : TIPOS_MIGRACAO).map(
      (tp) => `${tp} (${NOMES_TIPOS[tp]}):\n${CAMPOS[tp].map((c) => `  - ${c.id}: ${c.rotulo}${c.obrigatorio ? ' (obrigatório)' : ''}${c.dica ? ` — ${c.dica}` : ''}`).join('\n')}`,
    );
    let msg: Anthropic.Message;
    try {
      msg = await this.usoIa.medir(u, 'MIGRACAO', ia.modelo, async (medidor) => {
        const r = await cliente.messages.create(
          ajustarPedido(
            {
              model: ia.modelo,
              max_tokens: 3000,
              system:
                'Você ajuda a migrar dados de outro sistema para um ERP brasileiro. Recebe os títulos e exemplos de cada coluna de uma planilha exportada ' +
                'e diz a qual campo do ERP cada coluna corresponde. Use cada campo no máximo uma vez; coluna sem correspondência fica null. ' +
                'Prefira a coluna com os dados mais completos quando duas servirem (ex.: "Razão social" para nome, não "Contato"). ' +
                'Valores e datas serão convertidos depois: não se preocupe com o formato. Responda sempre pela ferramenta mapear_colunas, em português simples.',
              tools: [FERRAMENTA],
              tool_choice: { type: 'auto' },
              messages: [
                {
                  role: 'user',
                  content:
                    `Sistema de origem: ${sistema || 'não informado'}\nArquivo: ${t.nome} (${t.linhas.length} linhas)\n\n` +
                    `${tipo ? `A planilha contém: ${tipo}` : 'Descubra o que a planilha contém, entre os tipos abaixo.'}\n\nCampos do ERP:\n${tipos.join('\n\n')}\n\n` +
                    `Colunas da planilha (índice, título e exemplos):\n${exemplos.join('\n')}`,
                },
              ],
            },
            ia.local,
          ),
        );
        medidor.somar(r.usage);
        return r;
      });
    } catch (e) {
      if (e instanceof HttpException && e.getStatus() === 402) throw e; // franquia de IA acabou
      this.log.warn(`IA não mapeou a planilha: ${e instanceof Error ? e.message : e}`);
      return null;
    }
    const uso = msg.content.find((b): b is Anthropic.ToolUseBlock => b.type === 'tool_use');
    const r: any = uso?.input;
    if (!r || !Array.isArray(r.colunas)) return null;
    const tipoFinal: TipoMigracao = tipo ?? (TIPOS_MIGRACAO.includes(r.tipo) ? r.tipo : 'PESSOAS');
    const mapeamento: (string | null)[] = t.cabecalho.map(() => null);
    for (const c of r.colunas) if (Number.isInteger(c?.indice) && c.indice >= 0 && c.indice < mapeamento.length) mapeamento[c.indice] = typeof c.campo === 'string' ? c.campo : null;
    return { tipo: tipoFinal, mapeamento, tipoItem: r.tipoItem === 'SERVICO' || r.tipoItem === 'PRODUTO' ? r.tipoItem : null, nota: String(r.nota ?? '').slice(0, 500) };
  }
}

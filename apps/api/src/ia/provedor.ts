import { Inject, Injectable } from '@nestjs/common';
import Anthropic from '@anthropic-ai/sdk';
import { decifrar } from '../common/cripto';
import { config } from '../config';
import { DbService } from '../db/db.service';
import { configIa } from '../db/schema';

/** Cliente da API da Anthropic. null = sem chave no servidor. */
export const CLIENTE_ANTHROPIC = Symbol('CLIENTE_ANTHROPIC');
/** Cliente da IA gratuita local (Ollama, que fala o mesmo formato da API da Anthropic). null = não instalada. */
export const CLIENTE_IA_LOCAL = Symbol('CLIENTE_IA_LOCAL');
export type ClienteAnthropic = Pick<Anthropic, 'messages'> | null;

export type IaResolvida =
  | { cliente: NonNullable<ClienteAnthropic>; modelo: string; local: boolean; nome: string }
  | { cliente: null; motivo: string };

/** Texto de cada opção, mostrado na tela de Integrações. */
export const OPCOES_IA = {
  LOCAL: {
    nome: 'IA gratuita no servidor',
    observacoes: [
      'Custo: nenhum por mensagem. Roda no próprio servidor (Ollama, modelo aberto), usando memória e processador dele.',
      'Velocidade: lenta sem placa de vídeo. Uma resposta pode levar de 30 segundos a alguns minutos.',
      'Qualidade: boa para frases simples ("gastei 120 de gasolina"); erra mais em pedidos longos, nomes parecidos e contas.',
      'Foto: lê foto de cupom e boleto com dificuldade. PDF não lê (mande foto).',
      'Para que serve: testar o ERP sem gastar. Não é indicada para vender para clientes.',
    ],
  },
  ANTHROPIC: {
    nome: 'Claude (Anthropic)',
    observacoes: [
      'Custo: cobrado por uso na conta da Anthropic (centavos por conversa, varia com o tamanho). Precisa de uma chave da API, criada em console.anthropic.com.',
      'Velocidade: rápida, segundos por resposta.',
      'Qualidade: a melhor para entender áudio transcrito, foto de cupom, boleto em PDF e perguntas sobre o financeiro.',
      'Foto e PDF: lê os dois.',
      'Para que serve: uso no dia a dia e para vender o ERP. Os dados vão para a Anthropic pela API oficial, que não usa esses dados para treinar modelos.',
    ],
  },
} as const;

/**
 * Escolhe a IA de cada empresa (Configurações > Integrações > Inteligência artificial).
 * Sem escolha salva: usa a chave da Anthropic do servidor, se houver; senão, a IA local.
 */
@Injectable()
export class ProvedorIa {
  private readonly clientes = new Map<string, Anthropic>();

  constructor(
    private readonly dbs: DbService,
    @Inject(CLIENTE_ANTHROPIC) private readonly anthropicServidor: ClienteAnthropic,
    @Inject(CLIENTE_IA_LOCAL) private readonly local: ClienteAnthropic,
  ) {}

  async obter(empresaId: string): Promise<IaResolvida> {
    const [c] = await this.dbs.comEmpresa(empresaId, (tx) => tx.select().from(configIa));
    if (c?.provedor === 'LOCAL') return this.usarLocal();
    if (c?.provedor === 'ANTHROPIC' && c.chaveAnthropicCifrada) {
      const chave = decifrar<{ chave: string }>(c.chaveAnthropicCifrada).chave;
      return { cliente: this.clienteAnthropic(chave), modelo: c.modeloAnthropic, local: false, nome: OPCOES_IA.ANTHROPIC.nome };
    }
    if (this.anthropicServidor) return { cliente: this.anthropicServidor, modelo: c?.modeloAnthropic ?? config.anthropicModelo, local: false, nome: OPCOES_IA.ANTHROPIC.nome };
    if (c?.provedor === 'ANTHROPIC') return { cliente: null, motivo: 'A IA escolhida é o Claude (Anthropic), mas falta colar a chave em Configurações > Integrações > Inteligência artificial.' };
    return this.usarLocal();
  }

  private usarLocal(): IaResolvida {
    if (!this.local) return { cliente: null, motivo: 'A IA gratuita ainda não foi instalada no servidor (serviço ollama). Ou escolha o Claude em Configurações > Integrações.' };
    return { cliente: this.local, modelo: config.iaLocalModelo, local: true, nome: OPCOES_IA.LOCAL.nome };
  }

  /** Cliente com uma chave qualquer (também usado no "Testar" da tela). */
  clienteAnthropic(chave: string) {
    let c = this.clientes.get(chave);
    if (!c) {
      c = new Anthropic({ apiKey: chave, maxRetries: 2, timeout: 120_000 });
      this.clientes.set(chave, c);
    }
    return c;
  }
}

/**
 * A IA local entende o formato da Anthropic, mas não tudo: sem `output_config`,
 * sem `tool_choice` e sem ferramentas "strict". Tira esses campos quando é ela.
 */
export function ajustarPedido<T extends Record<string, any>>(pedido: T, local: boolean): T {
  if (!local) return pedido;
  const { output_config, tool_choice, ...resto }: Record<string, any> = pedido;
  if (resto.tools) resto.tools = resto.tools.map(({ strict, ...t }: any) => t);
  // O qwen3 "pensa" antes de responder, e o pensamento gasta os tokens da resposta (vinha vazia)
  // e deixa tudo mais lento na CPU. Para o uso do ERP a resposta direta basta.
  resto.thinking = { type: 'disabled' };
  return resto as T;
}

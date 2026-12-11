import { Injectable, Logger } from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { config } from '../config';

/** Dados de acesso ao número da empresa na Cloud API da Meta, já decifrados. */
export interface AcessoWhatsapp {
  phoneNumberId: string;
  token: string;
}

export type Botao = { id: string; titulo: string };

/** O que pode ir para o WhatsApp. */
export type Envio =
  | { tipo: 'texto'; texto: string }
  /** Mensagem com até 3 botões de resposta (ex.: Confirmar / Cancelar). */
  | { tipo: 'botoes'; texto: string; botoes: Botao[] }
  /** PDF por link público (ex.: boleto no banco). */
  | { tipo: 'documento'; link: string; nomeArquivo: string; legenda?: string }
  /** Modelo aprovado na Meta: o único jeito de iniciar conversa fora da janela de 24 h. */
  | {
      tipo: 'modelo';
      nome: string;
      idioma: string;
      parametros: string[];
      documento?: { link: string; nomeArquivo: string };
      /** Ids que voltam quando a pessoa toca nos botões de resposta rápida do modelo (na ordem dos botões cadastrados na Meta). */
      botoes?: string[];
    };

export interface Midia {
  dados: Buffer;
  tipo: string;
}

/**
 * Fala com a WhatsApp Cloud API (graph.facebook.com). Só a API oficial da Meta:
 * nada de WhatsApp Web ou bibliotecas não oficiais.
 */
export abstract class TransporteWhatsapp {
  abstract enviar(acesso: AcessoWhatsapp, para: string, envio: Envio): Promise<{ id: string }>;
  abstract baixarMidia(acesso: AcessoWhatsapp, midiaId: string): Promise<Midia>;
  /** Botão "Testar conexão": confere o token pedindo à Meta os dados do número. */
  abstract consultarNumero(acesso: AcessoWhatsapp): Promise<{ numero: string; nome: string }>;
}

/** Confere a assinatura X-Hub-Signature-256 que a Meta manda em cada aviso (HMAC do corpo com o segredo do app). */
export function assinaturaValida(corpoBruto: Buffer, assinatura: string | undefined, appSecret: string): boolean {
  if (!assinatura?.startsWith('sha256=')) return false;
  const esperado = Buffer.from(createHmac('sha256', appSecret).update(corpoBruto).digest('hex'));
  const recebido = Buffer.from(assinatura.slice(7));
  return esperado.length === recebido.length && timingSafeEqual(esperado, recebido);
}

/** Monta o corpo do POST /messages da Cloud API. */
export function corpoMensagem(para: string, e: Envio): Record<string, unknown> {
  const base = { messaging_product: 'whatsapp', recipient_type: 'individual', to: para };
  switch (e.tipo) {
    case 'texto':
      return { ...base, type: 'text', text: { body: e.texto.slice(0, 4096), preview_url: false } };
    case 'botoes':
      return {
        ...base,
        type: 'interactive',
        interactive: {
          type: 'button',
          body: { text: e.texto.slice(0, 1024) },
          action: { buttons: e.botoes.slice(0, 3).map((b) => ({ type: 'reply', reply: { id: b.id.slice(0, 256), title: b.titulo.slice(0, 20) } })) },
        },
      };
    case 'documento':
      return { ...base, type: 'document', document: { link: e.link, filename: e.nomeArquivo, ...(e.legenda ? { caption: e.legenda.slice(0, 1024) } : {}) } };
    case 'modelo':
      return {
        ...base,
        type: 'template',
        template: {
          name: e.nome,
          language: { code: e.idioma },
          components: [
            ...(e.documento ? [{ type: 'header', parameters: [{ type: 'document', document: { link: e.documento.link, filename: e.documento.nomeArquivo } }] }] : []),
            ...(e.parametros.length ? [{ type: 'body', parameters: e.parametros.map((t) => ({ type: 'text', text: t })) }] : []),
            ...(e.botoes ?? []).map((id, i) => ({ type: 'button', sub_type: 'quick_reply', index: String(i), parameters: [{ type: 'payload', payload: id }] })),
          ],
        },
      };
  }
}

@Injectable()
export class TransporteCloudApi extends TransporteWhatsapp {
  private readonly log = new Logger('WhatsApp');

  async enviar(a: AcessoWhatsapp, para: string, e: Envio) {
    const r = await fetch(`${config.whatsappApiUrl}/${a.phoneNumberId}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${a.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(corpoMensagem(para, e)),
      signal: AbortSignal.timeout(20_000),
    });
    const j: any = await r.json().catch(() => ({}));
    if (!r.ok) {
      const m = j?.error?.error_data?.details ?? j?.error?.message ?? `HTTP ${r.status}`;
      this.log.warn(`Envio para ${para.slice(0, 4)}… recusado pela Meta: ${m}`);
      throw new Error(`A Meta recusou a mensagem: ${m}`);
    }
    return { id: String(j?.messages?.[0]?.id ?? '') };
  }

  async baixarMidia(a: AcessoWhatsapp, midiaId: string): Promise<Midia> {
    const auth = { Authorization: `Bearer ${a.token}` };
    const info = await fetch(`${config.whatsappApiUrl}/${encodeURIComponent(midiaId)}`, { headers: auth, signal: AbortSignal.timeout(20_000) });
    const j: any = await info.json().catch(() => ({}));
    if (!info.ok || !j?.url) throw new Error('Não foi possível localizar o arquivo na Meta');
    const arq = await fetch(j.url, { headers: auth, signal: AbortSignal.timeout(60_000) });
    if (!arq.ok) throw new Error('Não foi possível baixar o arquivo da Meta');
    return { dados: Buffer.from(await arq.arrayBuffer()), tipo: j.mime_type ?? arq.headers.get('content-type') ?? 'application/octet-stream' };
  }

  async consultarNumero(a: AcessoWhatsapp) {
    const r = await fetch(`${config.whatsappApiUrl}/${encodeURIComponent(a.phoneNumberId)}?fields=display_phone_number,verified_name`, {
      headers: { Authorization: `Bearer ${a.token}` },
      signal: AbortSignal.timeout(20_000),
    });
    const j: any = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j?.error?.message ?? `HTTP ${r.status}`);
    return { numero: String(j.display_phone_number ?? ''), nome: String(j.verified_name ?? '') };
  }
}

/** Não fala com a Meta: guarda o que seria enviado (homologação, simulador e testes). */
@Injectable()
export class TransporteWhatsappSimulado extends TransporteWhatsapp {
  readonly enviados: { para: string; envio: Envio }[] = [];
  /** Arquivos que o "celular" mandou, por id (o simulador e os testes guardam aqui). */
  readonly midias = new Map<string, Midia>();

  async enviar(_a: AcessoWhatsapp, para: string, envio: Envio) {
    this.enviados.push({ para, envio });
    return { id: `wamid.simulado.${this.enviados.length}.${Date.now()}` };
  }

  async consultarNumero(a: AcessoWhatsapp) {
    return { numero: `(simulado) ${a.phoneNumberId}`, nome: 'Número simulado' };
  }

  async baixarMidia(_a: AcessoWhatsapp, midiaId: string) {
    const m = this.midias.get(midiaId);
    if (!m) throw new Error('Arquivo não encontrado (simulado)');
    return m;
  }
}

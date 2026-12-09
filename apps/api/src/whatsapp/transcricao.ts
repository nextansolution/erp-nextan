import { Injectable, Logger } from '@nestjs/common';
import { config } from '../config';

/**
 * Transforma o áudio do WhatsApp em texto. A API do Claude não ouve áudio, então
 * usamos o Whisper (programa gratuito de transcrição) rodando no próprio servidor,
 * num endereço compatível com a API da OpenAI (POST /v1/audio/transcriptions).
 * Sem WHISPER_URL, o ERP responde pedindo para mandar por texto.
 */
export abstract class Transcritor {
  abstract get ativo(): boolean;
  abstract transcrever(audio: Buffer, tipo: string): Promise<string>;
}

@Injectable()
export class TranscritorWhisper extends Transcritor {
  private readonly log = new Logger('Transcricao');

  get ativo() {
    return !!config.whisperUrl;
  }

  async transcrever(audio: Buffer, tipo: string): Promise<string> {
    const form = new FormData();
    const ext = tipo.includes('ogg') ? 'ogg' : tipo.includes('mpeg') ? 'mp3' : tipo.includes('mp4') ? 'm4a' : 'ogg';
    form.append('file', new Blob([new Uint8Array(audio)], { type: tipo }), `audio.${ext}`);
    form.append('model', config.whisperModelo);
    form.append('language', 'pt');
    form.append('response_format', 'json');
    const r = await fetch(`${config.whisperUrl.replace(/\/$/, '')}/v1/audio/transcriptions`, {
      method: 'POST',
      body: form,
      headers: config.whisperChave ? { Authorization: `Bearer ${config.whisperChave}` } : {},
      signal: AbortSignal.timeout(120_000),
    });
    if (!r.ok) {
      this.log.warn(`Whisper respondeu ${r.status}`);
      throw new Error('Não consegui transcrever o áudio agora');
    }
    const j: any = await r.json();
    return String(j?.text ?? '').trim();
  }
}

/** Para testes e homologação: o "áudio" é o próprio texto em UTF-8. */
export class TranscritorSimulado extends Transcritor {
  get ativo() {
    return true;
  }
  async transcrever(audio: Buffer) {
    return audio.toString('utf8').trim();
  }
}

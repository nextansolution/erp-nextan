import { BadRequestException, PipeTransform } from '@nestjs/common';
import { z, ZodType } from 'zod';

// Mensagens padrão do Zod em português.
z.config(z.locales.ptBR());

/** Valida o corpo/consulta com um schema Zod e devolve erros em português. */
export class ZodPipe<T> implements PipeTransform {
  constructor(private readonly schema: ZodType<T>) {}

  transform(valor: unknown): T {
    const r = this.schema.safeParse(valor);
    if (!r.success) {
      throw new BadRequestException({
        mensagem: 'Dados inválidos',
        erros: r.error.issues.map((i) => ({ campo: i.path.join('.'), mensagem: i.message })),
      });
    }
    return r.data;
  }
}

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

/**
 * Igual a `.partial()`, mas sem os valores padrão. Para edição (PATCH): campo que não
 * veio fica como está, em vez de voltar ao padrão do cadastro.
 */
export function parcial<S extends z.ZodRawShape>(o: z.ZodObject<S>) {
  const shape: Record<string, z.ZodType> = {};
  for (const [k, v] of Object.entries(o.shape)) shape[k] = (v instanceof z.ZodDefault ? (v.unwrap() as z.ZodType) : (v as z.ZodType)).optional();
  return z.object(shape) as unknown as ReturnType<z.ZodObject<S>['partial']>;
}

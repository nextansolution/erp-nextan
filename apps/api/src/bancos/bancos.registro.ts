import { BadRequestException, Injectable } from '@nestjs/common';
import { ProvedorBanco } from './provedor';
import { SimuladoProvedor } from './simulado.provedor';
import { CoraProvedor } from './cora.provedor';

type Provedor = 'CORA' | 'C6' | 'SIMULADO' | 'MANUAL';

@Injectable()
export class BancosRegistro {
  private readonly provedores: Partial<Record<Provedor, ProvedorBanco>> = {
    SIMULADO: new SimuladoProvedor(),
    CORA: new CoraProvedor(),
    // C6 entra aqui assim que o manual da API chegar.
  };

  obter(p: Provedor): ProvedorBanco {
    const prov = this.provedores[p];
    if (!prov) throw new BadRequestException(`Integração com ${p} ainda não está ativa`);
    return prov;
  }

  /** Para testes e para ligar novos bancos. */
  registrar(p: Provedor, prov: ProvedorBanco) {
    this.provedores[p] = prov;
  }
}

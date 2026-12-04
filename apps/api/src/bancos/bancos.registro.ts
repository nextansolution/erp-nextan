import { BadRequestException, Injectable } from '@nestjs/common';
import { ProvedorBanco } from './provedor';
import { SimuladoProvedor } from './simulado.provedor';

type Provedor = 'CORA' | 'C6' | 'SIMULADO' | 'MANUAL';

@Injectable()
export class BancosRegistro {
  private readonly provedores: Partial<Record<Provedor, ProvedorBanco>> = {
    SIMULADO: new SimuladoProvedor(),
    // CORA e C6 entram aqui assim que as credenciais de homologação chegarem.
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

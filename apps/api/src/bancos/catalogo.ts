/**
 * O que cada banco pede para a integração por API. A tela de contas bancárias
 * monta o formulário a partir daqui, então um banco novo só precisa entrar nesta lista.
 */
export type TipoCampo = 'texto' | 'segredo' | 'pem';

export interface CampoCredencial {
  chave: string;
  rotulo: string;
  tipo: TipoCampo;
  ajuda?: string;
  obrigatorio: boolean;
}

export interface BancoCatalogo {
  provedor: 'CORA' | 'C6' | 'SIMULADO' | 'MANUAL';
  nome: string;
  integrado: boolean;
  comoObter: string;
  documentacao?: string;
  campos: CampoCredencial[];
  /** Endereço de obter token por ambiente, quando o banco tem teste automático. */
  token?: { homologacao: string; producao: string };
}

export const CATALOGO: BancoCatalogo[] = [
  {
    provedor: 'CORA',
    nome: 'Cora',
    integrado: true,
    comoObter:
      'No app da Cora ou no Cora Web, em Integrações via API, escolha "Integração Direta". A Cora entrega o Client ID, o certificado (certificate.pem) e a chave privada (private-key.key). Homologação e produção têm credenciais diferentes.',
    documentacao: 'https://developers.cora.com.br/docs/client-credentials-int-direta',
    campos: [
      { chave: 'clientId', rotulo: 'Client ID', tipo: 'texto', obrigatorio: true, ajuda: 'Começa com "int-".' },
      { chave: 'certificado', rotulo: 'Certificado (certificate.pem)', tipo: 'pem', obrigatorio: true },
      { chave: 'chavePrivada', rotulo: 'Chave privada (private-key.key)', tipo: 'pem', obrigatorio: true },
    ],
    token: {
      homologacao: 'https://matls-clients.api.stage.cora.com.br/token',
      producao: 'https://matls-clients.api.cora.com.br/token',
    },
  },
  {
    provedor: 'C6',
    nome: 'C6 Bank',
    integrado: true,
    comoObter:
      'Peça a ativação das APIs de cobrança (boleto e Pix) ao C6 Bank. Ele entrega o Client ID, o Client Secret e um arquivo compactado com o certificado e a chave privada: abra o arquivo e cole aqui o conteúdo de cada um.',
    documentacao: 'https://www.c6bank.com.br/blog/guia-ativacao-apis-c6-bank',
    campos: [
      { chave: 'clientId', rotulo: 'Client ID', tipo: 'texto', obrigatorio: true },
      { chave: 'clientSecret', rotulo: 'Client Secret', tipo: 'segredo', obrigatorio: true },
      { chave: 'certificado', rotulo: 'Certificado (.crt ou .pem)', tipo: 'pem', obrigatorio: true },
      { chave: 'chavePrivada', rotulo: 'Chave privada (.key)', tipo: 'pem', obrigatorio: true },
    ],
  },
  {
    provedor: 'SIMULADO',
    nome: 'Simulado (testes)',
    integrado: true,
    comoObter: 'Não precisa de credenciais: serve para testar a cobrança sem banco de verdade.',
    campos: [],
  },
  {
    provedor: 'MANUAL',
    nome: 'Manual (sem integração)',
    integrado: false,
    comoObter: 'Conta sem API: o boleto é emitido no site do banco e a baixa é feita à mão no ERP.',
    campos: [],
  },
];

export function bancoDoCatalogo(p: string) {
  return CATALOGO.find((b) => b.provedor === p);
}

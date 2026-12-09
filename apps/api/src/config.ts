/** Configuração lida das variáveis de ambiente (ver .env.example na raiz). */
export const config = {
  porta: Number(process.env.PORT ?? 3333),
  databaseUrl: process.env.DATABASE_URL ?? 'postgres://erp_app:erp_app@localhost:5432/erp_nextan',
  jwtSegredo: process.env.JWT_SECRET ?? 'troque-este-segredo-em-producao',
  jwtExpiracao: process.env.JWT_EXPIRES_IN ?? '12h',
  /** Libera o cadastro público de novas empresas (modo SaaS). Na NEXTAN fica desligado após o 1º cadastro. */
  permitirCadastro: (process.env.PERMITIR_CADASTRO ?? 'true') === 'true',
  corsOrigem: process.env.CORS_ORIGIN ?? 'http://localhost:3000',
  brasilApiUrl: process.env.BRASILAPI_URL ?? 'https://brasilapi.com.br/api',
  /** Consultas de reserva, usadas quando a BrasilAPI falha ou bloqueia o servidor. */
  cnpjaUrl: process.env.CNPJA_URL ?? 'https://open.cnpja.com',
  cnpjWsUrl: process.env.CNPJWS_URL ?? 'https://publica.cnpj.ws',
  viaCepUrl: process.env.VIACEP_URL ?? 'https://viacep.com.br/ws',
  /** Séries temporais do Banco Central (IPCA = 433, IGP-M = 189). */
  bcbUrl: process.env.BCB_URL ?? 'https://api.bcb.gov.br/dados/serie',
  /** Não envia nem lê e-mail de verdade: guarda em memória (desenvolvimento e testes). */
  emailSimulado: process.env.EMAIL_SIMULADO === 'true',
  /** De quantos em quantos segundos o ERP lê a caixa de entrada atrás de respostas. */
  emailLeituraSegundos: Number(process.env.EMAIL_LEITURA_SEGUNDOS ?? 120),
  /** Assistente (Claude). Sem chave, o assistente fica desligado e o resto do ERP funciona normalmente. */
  anthropicChave: process.env.ANTHROPIC_API_KEY ?? '',
  anthropicModelo: process.env.ANTHROPIC_MODELO ?? 'claude-opus-5-5',
  /** IA gratuita no próprio servidor (Ollama). Vazio = não instalada. */
  iaLocalUrl: process.env.IA_LOCAL_URL ?? '',
  iaLocalModelo: process.env.IA_LOCAL_MODELO ?? 'qwen3-vl:8b',
  /** WhatsApp Cloud API (Meta). WHATSAPP_SIMULADO=true não fala com a Meta: guarda em memória (homologação e testes). */
  whatsappSimulado: process.env.WHATSAPP_SIMULADO === 'true',
  whatsappApiUrl: process.env.WHATSAPP_API_URL ?? 'https://graph.facebook.com/v23.0',
  /** Transcrição de áudio (Whisper, API compatível com a da OpenAI). Vazio = áudio desligado. */
  whisperUrl: process.env.WHISPER_URL ?? '',
  whisperModelo: process.env.WHISPER_MODELO ?? 'Systran/faster-whisper-small',
  whisperChave: process.env.WHISPER_CHAVE ?? '',
};

if (process.env.NODE_ENV === 'production' && config.jwtSegredo.startsWith('troque')) {
  throw new Error('Defina JWT_SECRET em produção.');
}

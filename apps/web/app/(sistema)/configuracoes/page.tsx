import { redirect } from 'next/navigation';

/** Endereço antigo das contas bancárias: as configurações agora ficam no grupo Configurações do menu. */
export default function Configuracoes() {
  redirect('/contas-bancarias');
}

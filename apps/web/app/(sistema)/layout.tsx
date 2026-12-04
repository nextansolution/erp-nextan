'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { lerSessao, sair, Sessao } from '@/lib/api';

const MENU = [
  { href: '/inicio', rotulo: 'Início' },
  { href: '/pessoas?papel=cliente', rotulo: 'Clientes', base: '/pessoas' },
  { href: '/contratos', rotulo: 'Contratos' },
  { href: '/cobrancas', rotulo: 'Cobranças' },
  { href: '/itens', rotulo: 'Produtos e serviços' },
  { href: '/configuracoes', rotulo: 'Contas bancárias', admin: true },
  { href: '/usuarios', rotulo: 'Usuários', admin: true },
];
// Próximas fases: Ordens de serviço, Pedidos, Financeiro completo, Relatórios.

export default function LayoutSistema({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const caminho = usePathname();
  const [sessao, setSessao] = useState<Sessao | null>(null);
  const [menuAberto, setMenuAberto] = useState(false);

  useEffect(() => {
    const s = lerSessao();
    if (!s) router.replace('/login');
    else setSessao(s);
  }, [router]);

  if (!sessao) return null;

  return (
    <div className="min-h-screen md:flex">
      <aside className={`bg-marca text-white md:block md:w-60 md:shrink-0 ${menuAberto ? 'block' : 'hidden'}`}>
        <div className="p-5 text-lg font-semibold">ERP NEXTAN</div>
        <nav className="space-y-1 px-3">
          {MENU.filter((m) => !m.admin || sessao.usuario.perfil === 'ADMIN').map((m) => {
            const ativo = caminho.startsWith(m.base ?? m.href);
            return (
              <Link
                key={m.href}
                href={m.href}
                onClick={() => setMenuAberto(false)}
                className={`block rounded-md px-3 py-2 text-sm ${ativo ? 'bg-white/20 font-medium' : 'hover:bg-white/10'}`}
              >
                {m.rotulo}
              </Link>
            );
          })}
        </nav>
      </aside>
      <div className="flex-1">
        <header className="flex items-center justify-between border-b bg-white px-4 py-3">
          <button className="md:hidden" onClick={() => setMenuAberto(!menuAberto)} aria-label="Menu">
            ☰
          </button>
          <span className="text-sm text-slate-600">{sessao.empresa.nome}</span>
          <div className="flex items-center gap-3 text-sm">
            <span>{sessao.usuario.nome}</span>
            <button onClick={sair} className="text-marca underline">
              Sair
            </button>
          </div>
        </header>
        <main className="mx-auto max-w-6xl p-4 md:p-8">{children}</main>
      </div>
    </div>
  );
}

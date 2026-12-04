'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Logo } from '@/components/Logo';
import { lerSessao, sair, Sessao } from '@/lib/api';

const MENU = [
  { href: '/inicio', rotulo: 'Início' },
  { href: '/pessoas?papel=cliente', rotulo: 'Clientes', base: '/pessoas' },
  { href: '/contratos', rotulo: 'Contratos' },
  { href: '/os', rotulo: 'Ordens de serviço' },
  { href: '/pedidos', rotulo: 'Pedidos de venda' },
  { href: '/cobrancas', rotulo: 'Cobranças' },
  { href: '/pagar', rotulo: 'Contas a pagar' },
  { href: '/itens', rotulo: 'Produtos e serviços' },
  { href: '/configuracoes', rotulo: 'Contas bancárias', admin: true },
  { href: '/usuarios', rotulo: 'Usuários', admin: true },
];
// Próxima fase: Relatórios.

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
      <aside className={`border-r border-slate-200 bg-white md:block md:min-h-screen md:w-60 md:shrink-0 ${menuAberto ? 'block' : 'hidden'}`}>
        <div className="px-6 pb-6 pt-6">
          <Logo className="h-9" />
        </div>
        <nav className="space-y-1 px-3">
          {MENU.filter((m) => !m.admin || sessao.usuario.perfil === 'ADMIN').map((m) => {
            const ativo = caminho.startsWith(m.base ?? m.href);
            return (
              <Link
                key={m.href}
                href={m.href}
                onClick={() => setMenuAberto(false)}
                className={`block rounded-lg px-3 py-2 text-sm ${ativo ? 'bg-marca-clara font-semibold text-marca' : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'}`}
              >
                {m.rotulo}
              </Link>
            );
          })}
        </nav>
      </aside>
      <div className="flex-1">
        <header className="flex items-center justify-between border-b border-slate-200 bg-white px-4 py-3 md:px-8">
          <button className="md:hidden" onClick={() => setMenuAberto(!menuAberto)} aria-label="Menu">
            ☰
          </button>
          <span className="text-sm font-medium text-slate-600">{sessao.empresa.nome}</span>
          <div className="flex items-center gap-3 text-sm">
            <span className="flex items-center gap-2">
              <span className="fundo-marca flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold text-white">
                {sessao.usuario.nome.trim().charAt(0).toUpperCase()}
              </span>
              {sessao.usuario.nome}
            </span>
            <button onClick={sair} className="text-slate-500 hover:text-marca">
              Sair
            </button>
          </div>
        </header>
        <main className="mx-auto max-w-6xl p-4 md:p-8">{children}</main>
      </div>
    </div>
  );
}

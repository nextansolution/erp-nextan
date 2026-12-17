'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  MailCheck,
  BellRing,
  Bot,
  Building2,
  Blocks,
  CalendarDays,
  Handshake,
  ChartColumn,
  ChevronDown,
  CircleDollarSign,
  FileCheck,
  FileText,
  HandCoins,
  House,
  Landmark,
  LucideIcon,
  Mail,
  Menu,
  NotebookPen,
  Package,
  PanelLeftClose,
  PanelLeftOpen,
  Plug,
  Sparkles,
  Receipt,
  ReceiptText,
  Scale,
  ScanBarcode,
  Settings,
  ShoppingCart,
  UserCog,
  Users,
  Wallet,
  Wrench,
  X,
  CreditCard,
  Upload,
} from 'lucide-react';
import { CSSProperties, useEffect, useState } from 'react';
import { AvisosMensagens } from '@/components/AvisosMensagens';
import { Logo } from '@/components/Logo';
import { RotularTabelas } from '@/components/RotularTabelas';
import { lerSessao, sair, Sessao } from '@/lib/api';
import { useModulos } from '@/lib/modulos';

/** secao: subtítulo dentro do grupo (ex.: Configurações > Financeiro). */
/** modulo: módulo vendável a que a tela pertence (apps/api/src/modulos/catalogo.ts); desligado na empresa, o item some e a tela fica bloqueada. */
type Item = { href: string; rotulo: string; icone: LucideIcon; base?: string; admin?: boolean; secao?: string; modulo?: string };
type Grupo = { grupo: string; icone: LucideIcon; itens: Item[] };

const MENU: (Item | Grupo)[] = [
  { href: '/inicio', rotulo: 'Início', icone: House },
  { href: '/assistente', rotulo: 'Assistente', icone: Bot, modulo: 'ia' },
  { href: '/agenda', rotulo: 'Agenda', icone: CalendarDays, modulo: 'agenda' },
  { href: '/pessoas?papel=cliente', rotulo: 'Clientes', icone: Users, base: '/pessoas' },
  { href: '/crm', rotulo: 'CRM (em breve)', icone: Handshake, modulo: 'crm' },
  { href: '/os', rotulo: 'Ordens de serviço', icone: Wrench, modulo: 'os' },
  { href: '/pedidos', rotulo: 'Pedidos de venda', icone: ShoppingCart, modulo: 'pedidos' },
  { href: '/itens', rotulo: 'Produtos e serviços', icone: Package },
  { href: '/relatorios', rotulo: 'Relatórios', icone: ChartColumn },
  {
    grupo: 'Financeiro',
    icone: CircleDollarSign,
    itens: [
      { href: '/contratos', rotulo: 'Contratos', icone: FileText, modulo: 'contratos' },
      { href: '/receber', rotulo: 'Contas a receber', icone: HandCoins, modulo: 'financeiro' },
      { href: '/cobrancas', rotulo: 'Cobrança', icone: BellRing, modulo: 'financeiro' },
      { href: '/pagar', rotulo: 'Contas a pagar', icone: Wallet, modulo: 'financeiro' },
    ],
  },
  {
    grupo: 'Fiscal',
    icone: FileCheck,
    itens: [
      { href: '/fiscal/nfse', rotulo: 'NFS-e', icone: ReceiptText, modulo: 'nfse' },
      { href: '/fiscal/nfe', rotulo: 'NF-e', icone: Receipt, modulo: 'nfe' },
      { href: '/fiscal/nfce', rotulo: 'NFC-e (em breve)', icone: ScanBarcode, modulo: 'nfce' },
      { href: '/perfis-fiscais', rotulo: 'Perfis fiscais', icone: Scale },
    ],
  },
  {
    grupo: 'Configurações',
    icone: Settings,
    itens: [
      { href: '/empresa', rotulo: 'Dados da empresa', icone: Building2, admin: true },
      { href: '/observacoes', rotulo: 'Observações', icone: NotebookPen, admin: true },
      { href: '/email', rotulo: 'E-mail da empresa', icone: Mail, admin: true },
      { href: '/email/enviados', rotulo: 'E-mails enviados', icone: MailCheck },
      { href: '/integracoes', rotulo: 'Integrações', icone: Plug, admin: true },
      { href: '/uso-ia', rotulo: 'Uso de IA', icone: Sparkles, admin: true, modulo: 'ia' },
      { href: '/usuarios', rotulo: 'Usuários', icone: UserCog, admin: true },
      { href: '/modulos', rotulo: 'Módulos', icone: Blocks, admin: true },
      { href: '/importar', rotulo: 'Importar dados', icone: Upload, admin: true },
      { href: '/meios-pagamento', rotulo: 'Meios de pagamento', icone: CreditCard, admin: true, secao: 'Financeiro', modulo: 'financeiro' },
      { href: '/contas-bancarias', rotulo: 'Contas bancárias e Pix', icone: Landmark, admin: true, secao: 'Financeiro', modulo: 'financeiro' },
    ],
  },
];

/** Guarda neste navegador se o menu fica recolhido (só ícones) no computador. */
const CHAVE_MENU = 'erp-nextan-menu-recolhido';
/** Grupos do menu que o usuário fechou (abertos por padrão). */
const CHAVE_GRUPOS = 'erp-nextan-menu-grupos-fechados';


export default function LayoutSistema({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const caminho = usePathname();
  const [sessao, setSessao] = useState<Sessao | null>(null);
  const [menuAberto, setMenuAberto] = useState(false);
  const [recolhido, setRecolhido] = useState(false);
  const [fechados, setFechados] = useState<string[]>([]);
  const modulos = useModulos();

  useEffect(() => {
    try {
      setRecolhido(localStorage.getItem(CHAVE_MENU) === '1');
      setFechados(JSON.parse(localStorage.getItem(CHAVE_GRUPOS) ?? '[]'));
    } catch {}
  }, []);

  function alternarGrupo(g: string) {
    const novo = fechados.includes(g) ? fechados.filter((x) => x !== g) : [...fechados, g];
    setFechados(novo);
    try {
      localStorage.setItem(CHAVE_GRUPOS, JSON.stringify(novo));
    } catch {}
  }

  function alternarRecolhido() {
    const novo = !recolhido;
    setRecolhido(novo);
    try {
      localStorage.setItem(CHAVE_MENU, novo ? '1' : '0');
    } catch {}
  }

  useEffect(() => {
    const s = lerSessao();
    if (!s) router.replace('/login');
    else setSessao(s);
  }, [router]);

  if (!sessao) return null;

  const podeVer = (m: Item) => (!m.admin || sessao.usuario.perfil === 'ADMIN') && modulos.ligado(m.modulo);
  // O item mais específico ganha (ex.: /email/enviados não acende também "E-mail da empresa").
  const TODOS = MENU.flatMap((x) => ('itens' in x ? x.itens : [x]));
  const prefixo = (m: Item) => m.base ?? m.href;
  const estaAtivo = (m: Item) => caminho.startsWith(prefixo(m)) && !TODOS.some((o) => prefixo(o).length > prefixo(m).length && caminho.startsWith(prefixo(o)));
  // Tela de um módulo desligado (ex.: link salvo): mostra o aviso em vez da tela.
  const bloqueado = TODOS.find((m) => m.modulo && !modulos.ligado(m.modulo) && estaAtivo(m));
  const link = (m: Item) => {
    const ativo = estaAtivo(m);
    const Icone = m.icone;
    return (
      <Link
        key={m.href}
        href={m.href}
        onClick={() => setMenuAberto(false)}
        title={recolhido ? m.rotulo : undefined}
        aria-label={m.rotulo}
        className={`flex items-center gap-3 rounded-lg px-3 py-3 text-base md:py-2 md:text-sm ${recolhido ? 'md:justify-center md:px-0' : ''} ${ativo ? 'bg-marca-clara font-semibold text-marca' : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'}`}
      >
        <Icone className="h-5 w-5 shrink-0" strokeWidth={ativo ? 2.25 : 1.75} aria-hidden />
        <span className={recolhido ? 'md:hidden' : ''}>{m.rotulo}</span>
      </Link>
    );
  };

  return (
    // --menu: largura do menu no computador; barras fixas no rodapé (ex.: assistente) usam para não ficar por baixo dele.
    <div className="min-h-screen md:flex" style={{ '--menu': recolhido ? '4.5rem' : '15rem' } as CSSProperties}>
      {/* Celular: o menu abre como gaveta por cima da tela, com fundo escurecido. */}
      {menuAberto && <div className="fixed inset-0 z-30 bg-black/30 md:hidden" onClick={() => setMenuAberto(false)} />}
      <aside
        className={`fixed inset-y-0 left-0 z-40 w-72 overflow-y-auto border-r border-slate-200 bg-white shadow-xl transition-transform md:sticky md:top-0 md:flex md:h-screen md:shrink-0 md:translate-x-0 md:flex-col md:shadow-none md:transition-[width] ${recolhido ? 'md:w-[4.5rem]' : 'md:w-60'} ${menuAberto ? 'translate-x-0' : '-translate-x-full'}`}
      >
        <div className={`flex h-[5.25rem] items-center ${recolhido ? 'md:justify-center md:px-0' : ''} px-6`}>
          {/* Recolhido: só o "n" da marca; no celular a gaveta mostra sempre o logo inteiro. */}
          <Logo className={`h-9 ${recolhido ? 'md:hidden' : ''}`} />
          {recolhido && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src="/icone.png" alt="NEXTAN" className="hidden h-9 w-9 rounded-lg md:block" />
          )}
        </div>
        <nav className="flex-1 space-y-1 px-3">
          {MENU.map((m) => {
            if (!('grupo' in m)) return podeVer(m) && link(m);
            const itens = m.itens.filter(podeVer);
            if (!itens.length) return null;
            const temAtivo = itens.some(estaAtivo);
            // A tela aberta mantém o grupo dela visível, mesmo que tenha sido fechado.
            const aberto = !fechados.includes(m.grupo) || temAtivo;
            const IconeGrupo = m.icone;
            return (
              <div key={m.grupo} className="pt-2">
                <button
                  onClick={() => alternarGrupo(m.grupo)}
                  aria-expanded={aberto}
                  className={`flex w-full items-center gap-3 rounded-lg px-3 py-3 text-base text-slate-600 hover:bg-slate-50 hover:text-slate-900 md:py-2 md:text-sm ${recolhido ? 'md:hidden' : ''}`}
                >
                  <IconeGrupo className="h-5 w-5 shrink-0" strokeWidth={1.75} aria-hidden />
                  <span className="flex-1 text-left font-medium">{m.grupo}</span>
                  <ChevronDown className={`h-4 w-4 transition-transform ${aberto ? 'rotate-180' : ''}`} aria-hidden />
                </button>
                {/* Menu recolhido: o grupo vira uma linha divisória e os ícones aparecem sempre. */}
                {recolhido && <div className="mx-3 mb-1 hidden border-t border-slate-200 md:block" />}
                <div className={`space-y-1 ${aberto ? '' : recolhido ? 'hidden md:block' : 'hidden'} ${recolhido ? 'md:ml-0 md:border-0 md:pl-0' : ''} ml-5 border-l border-slate-200 pl-2`}>
                  {itens.map((it, k) => (
                    <div key={it.href}>
                      {it.secao && it.secao !== itens[k - 1]?.secao && (
                        <p className={`px-3 pb-1 pt-3 text-xs font-semibold uppercase tracking-wide text-slate-400 ${recolhido ? 'md:hidden' : ''}`}>{it.secao}</p>
                      )}
                      {link(it)}
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </nav>
        {/* Só no computador: recolhe o menu para ficar apenas com os ícones. */}
        <div className="hidden border-t border-slate-200 p-3 md:block">
          <button
            onClick={alternarRecolhido}
            title={recolhido ? 'Expandir menu' : 'Recolher menu'}
            className={`flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm text-slate-500 hover:bg-slate-50 hover:text-slate-900 ${recolhido ? 'justify-center px-0' : ''}`}
          >
            {recolhido ? <PanelLeftOpen className="h-5 w-5" aria-hidden /> : <PanelLeftClose className="h-5 w-5" aria-hidden />}
            {!recolhido && <span>Recolher menu</span>}
          </button>
        </div>
      </aside>
      <div className="min-w-0 flex-1">
        <header className="sticky top-0 z-20 flex items-center justify-between border-b border-slate-200 bg-white px-4 py-3 md:static md:px-8">
          <button className="-ml-2 px-2 py-1 text-xl md:hidden" onClick={() => setMenuAberto(!menuAberto)} aria-label="Menu">
            {menuAberto ? <X className="h-6 w-6" /> : <Menu className="h-6 w-6" />}
          </button>
          <span className="truncate px-2 text-sm font-medium text-slate-600">{sessao.empresa.nome}</span>
          <div className="flex items-center gap-3 text-sm">
            <AvisosMensagens />
            <span className="flex items-center gap-2">
              <span className="fundo-marca flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold text-white">
                {sessao.usuario.nome.trim().charAt(0).toUpperCase()}
              </span>
              <span className="hidden sm:inline">{sessao.usuario.nome}</span>
            </span>
            <button onClick={sair} className="text-slate-500 hover:text-marca">
              Sair
            </button>
          </div>
        </header>
        <main className="mx-auto max-w-6xl p-4 md:p-8">
          {bloqueado ? (
            <section className="rounded-xl border border-slate-200 bg-white p-6 text-center shadow-sm">
              <h1 className="mb-2 text-lg font-semibold">{bloqueado.rotulo.replace(' (em breve)', '')}</h1>
              <p className="text-sm text-slate-600">Este módulo não está ligado para a sua empresa. Fale com a NEXTAN para contratar.</p>
            </section>
          ) : (
            children
          )}
        </main>
        <RotularTabelas />
      </div>
    </div>
  );
}

import type { Metadata } from 'next';
import { Manrope } from 'next/font/google';
import './globals.css';

const manrope = Manrope({ subsets: ['latin'], variable: '--fonte-manrope', display: 'swap' });

export const metadata: Metadata = { title: 'ERP NEXTAN', description: 'Contratos, cobrança e financeiro', icons: { icon: '/icone.png' } };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR" className={manrope.variable}>
      <body className="font-sans">{children}</body>
    </html>
  );
}

import type { NextConfig } from 'next';

const API_URL = process.env.API_URL ?? 'http://localhost:3333';

const nextConfig: NextConfig = {
  // O repasse para a API desiste em 30 s por padrão e devolve "erro 500". A IA gratuita no
  // servidor (sem placa de vídeo) pode levar minutos para responder, então esperamos até 10 min.
  experimental: { proxyTimeout: 600_000 },
  // O navegador chama /api/... no mesmo endereço do site; o Next repassa para a API.
  async rewrites() {
    return [{ source: '/api/:path*', destination: `${API_URL}/api/:path*` }];
  },
};

export default nextConfig;

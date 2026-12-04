import type { NextConfig } from 'next';

const API_URL = process.env.API_URL ?? 'http://localhost:3333';

const nextConfig: NextConfig = {
  // O navegador chama /api/... no mesmo endereço do site; o Next repassa para a API.
  async rewrites() {
    return [{ source: '/api/:path*', destination: `${API_URL}/api/:path*` }];
  },
};

export default nextConfig;

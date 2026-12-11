'use client';

import { useEffect, useState } from 'react';
import { api, lerSessao } from './api';

export type ModuloEmpresa = { id: string; nome: string; descricao: string; emBreve: boolean; ligado: boolean };
export type Modulos = { plataforma: boolean; modulos: ModuloEmpresa[] };

/** Lido uma vez por carregamento da página; recarregarModulos() força ler de novo (ex.: a NEXTAN mudou a própria empresa). */
let pedido: Promise<Modulos> | null = null;
let tokenDoPedido: string | undefined;
const ouvintes = new Set<(m: Modulos) => void>();

function carregar() {
  // Outro login (outra empresa) no mesmo navegador: lê de novo.
  const token = lerSessao()?.token;
  if (token !== tokenDoPedido) pedido = null;
  tokenDoPedido = token;
  pedido ??= api<Modulos>('/modulos').catch(() => {
    pedido = null;
    return { plataforma: false, modulos: [] };
  });
  return pedido;
}

export function recarregarModulos() {
  pedido = null;
  carregar().then((m) => ouvintes.forEach((f) => f(m)));
}

/**
 * Módulos da empresa logada. Enquanto não carregou, `ligado` responde true (nada some e volta piscando).
 * Módulo que não está na lista (ex.: telas do núcleo) também conta como ligado.
 */
export function useModulos() {
  const [m, setM] = useState<Modulos | null>(null);
  useEffect(() => {
    let vivo = true;
    carregar().then((x) => vivo && setM(x));
    ouvintes.add(setM);
    return () => {
      vivo = false;
      ouvintes.delete(setM);
    };
  }, []);
  const ligado = (id?: string) => !id || !m || m.modulos.find((x) => x.id === id)?.ligado !== false;
  return { carregado: !!m, plataforma: m?.plataforma ?? false, modulos: m?.modulos ?? [], ligado };
}

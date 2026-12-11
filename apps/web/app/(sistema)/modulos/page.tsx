'use client';

import { useEffect, useState } from 'react';
import { Aviso, Cabecalho, Selo } from '@/components/ui';
import { api, formatarDocumento } from '@/lib/api';
import { ModuloEmpresa, recarregarModulos, useModulos } from '@/lib/modulos';


type Empresa = { id: string; razaoSocial: string; nomeFantasia: string | null; cnpj: string; modulos: ModuloEmpresa[] };

/** Chave liga/desliga grande, fácil de tocar no celular. */
function Chave({ ligado, onChange, rotulo, ocupado }: { ligado: boolean; onChange: (v: boolean) => void; rotulo: string; ocupado?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={ligado}
      aria-label={rotulo}
      disabled={ocupado}
      onClick={() => onChange(!ligado)}
      className={`relative h-7 w-12 shrink-0 rounded-full transition-colors disabled:opacity-50 ${ligado ? 'fundo-marca' : 'bg-slate-300'}`}
    >
      <span className={`absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition-all ${ligado ? 'left-[1.375rem]' : 'left-0.5'}`} />
    </button>
  );
}

/** Módulos contratados. A empresa vê os dela; a NEXTAN liga e desliga os de cada empresa. */
export default function Modulos() {
  const { modulos, plataforma, carregado } = useModulos();
  const [empresas, setEmpresas] = useState<Empresa[] | null>(null);
  const [ocupado, setOcupado] = useState('');
  const [msg, setMsg] = useState<{ tipo: 'ok' | 'erro'; texto: string } | null>(null);

  useEffect(() => {
    if (plataforma) api<Empresa[]>('/modulos/plataforma/empresas').then(setEmpresas).catch((e) => setMsg({ tipo: 'erro', texto: e.message }));
  }, [plataforma]);

  async function alterar(e: Empresa, m: ModuloEmpresa, ligado: boolean) {
    setOcupado(`${e.id}:${m.id}`);
    try {
      const nova = await api<ModuloEmpresa[]>(`/modulos/plataforma/empresas/${e.id}`, { metodo: 'PATCH', corpo: { modulo: m.id, ligado } });
      setEmpresas((l) => l?.map((x) => (x.id === e.id ? { ...x, modulos: nova } : x)) ?? null);
      setMsg({ tipo: 'ok', texto: `${m.nome} ${ligado ? 'ligado' : 'desligado'} para ${e.nomeFantasia || e.razaoSocial}.` });
      recarregarModulos(); // se foi a própria NEXTAN, o menu já muda.
    } catch (err: any) {
      setMsg({ tipo: 'erro', texto: err.message });
    } finally {
      setOcupado('');
    }
  }

  return (
    <>
      <Cabecalho titulo="Módulos" />
      {msg && <Aviso tipo={msg.tipo}>{msg.texto}</Aviso>}
      <section className="mb-6 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
        <h2 className="mb-1 font-medium">Módulos da sua empresa</h2>
        <p className="mb-4 text-sm text-slate-600">
          Clientes, produtos e serviços, relatórios, usuários e configurações estão sempre incluídos. Para ligar outro módulo, fale com a NEXTAN.
        </p>
        {!carregado ? (
          <p className="text-sm text-slate-500">Carregando…</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {modulos.map((m) => (
              <li key={m.id} className="flex items-start justify-between gap-3 py-3">
                <div className="min-w-0">
                  <div className="font-medium">{m.nome}</div>
                  <div className="text-sm text-slate-500">{m.descricao}</div>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1">
                  <Selo texto={m.ligado ? 'Ligado' : 'Desligado'} cor={m.ligado ? 'verde' : 'cinza'} />
                  {m.emBreve && <Selo texto="Em breve" cor="azul" />}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {plataforma && (
        <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
          <h2 className="mb-1 font-medium">Módulos das empresas (só a NEXTAN vê)</h2>
          <p className="mb-4 text-sm text-slate-600">
            Desligar um módulo esconde as telas dele e bloqueia o acesso; nada é apagado. Ao ligar de novo, os dados voltam como estavam.
          </p>
          {!empresas ? (
            <p className="text-sm text-slate-500">Carregando…</p>
          ) : (
            <div className="space-y-4">
              {empresas.map((e) => (
                <div key={e.id} className="rounded-lg border border-slate-200 p-3 sm:p-4">
                  <div className="mb-2">
                    <div className="font-medium">{e.nomeFantasia || e.razaoSocial}</div>
                    <div className="text-xs text-slate-500">{formatarDocumento(e.cnpj)}</div>
                  </div>
                  <ul className="grid gap-x-6 sm:grid-cols-2">
                    {e.modulos.map((m) => (
                      <li key={m.id} className="flex items-center justify-between gap-3 border-t border-slate-100 py-2 text-sm">
                        <span>
                          {m.nome}
                          {m.emBreve && <span className="ml-2 text-xs text-slate-400">(em breve)</span>}
                        </span>
                        <Chave ligado={m.ligado} rotulo={`${m.nome} para ${e.razaoSocial}`} ocupado={ocupado === `${e.id}:${m.id}`} onChange={(v) => alterar(e, m, v)} />
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </>
  );
}

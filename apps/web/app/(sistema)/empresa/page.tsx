'use client';

import { BarraSalvar } from '@/components/BarraSalvar';
import { FormEvent, useEffect, useState } from 'react';
import { Aviso, Botao, Cabecalho, Campo, Selecao } from '@/components/ui';
import { api, ErroApi, formatarDocumento, lerSessao } from '@/lib/api';
import { EnviarLogo } from '@/components/LogoEmpresa';
import { SEGMENTOS } from '@/lib/os';
import { REGIMES } from '@/lib/fiscal';

export default function DadosEmpresa() {
  const [f, setF] = useState<any>(null);
  const [aviso, setAviso] = useState<{ tipo: 'erro' | 'ok'; texto: string } | null>(null);
  const [campos, setCampos] = useState<Record<string, string>>({});
  const [ocupado, setOcupado] = useState(false);

  const aplicar = (e: any) => setF({ ...e, nomeFantasia: e.nomeFantasia ?? '', email: e.email ?? '', telefone: e.telefone ?? '', garantiaPadraoDias: e.garantiaPadraoDias ?? '', regimeTributario: e.regimeTributario ?? '', inscricaoEstadual: e.inscricaoEstadual ?? '', inscricaoMunicipal: e.inscricaoMunicipal ?? '' });
  useEffect(() => {
    api('/empresa').then(aplicar);
  }, []);

  async function salvar(e: FormEvent) {
    e.preventDefault();
    setAviso(null);
    setCampos({});
    setOcupado(true);
    try {
      const r = await api('/empresa', {
        metodo: 'PATCH',
        corpo: {
          razaoSocial: f.razaoSocial,
          nomeFantasia: f.nomeFantasia || null,
          email: f.email || null,
          telefone: f.telefone || null,
          segmento: f.segmento,
          garantiaPadraoDias: f.garantiaPadraoDias === '' ? null : Number(f.garantiaPadraoDias),
          regimeTributario: f.regimeTributario || null,
          inscricaoEstadual: f.inscricaoEstadual.trim() || null,
          inscricaoMunicipal: f.inscricaoMunicipal.trim() || null,
        },
      });
      aplicar(r);
      setAviso({ tipo: 'ok', texto: 'Dados da empresa salvos.' });
    } catch (e: any) {
      if (e instanceof ErroApi) setCampos(e.campos);
      setAviso({ tipo: 'erro', texto: e.message });
    } finally {
      setOcupado(false);
    }
  }

  if (!f) return <p className="text-sm text-slate-500">Carregando…</p>;
  const set = (k: string, v: any) => setF({ ...f, [k]: v });

  return (
    <form onSubmit={salvar} className="space-y-6">
      <Cabecalho titulo="Dados da empresa">
      </Cabecalho>
      {aviso && <Aviso tipo={aviso.tipo}>{aviso.texto}</Aviso>}

      <section className="grid gap-4 rounded-xl border border-slate-200 bg-white p-6 shadow-sm md:grid-cols-2">
        <Campo rotulo="Razão social" required value={f.razaoSocial} onChange={(e) => set('razaoSocial', e.target.value)} erro={campos.razaoSocial} />
        <Campo rotulo="Nome fantasia" value={f.nomeFantasia} onChange={(e) => set('nomeFantasia', e.target.value)} />
        <Campo rotulo="CNPJ" disabled value={formatarDocumento(f.cnpj)} />
        <Campo rotulo="Telefone" inputMode="tel" value={f.telefone} onChange={(e) => set('telefone', e.target.value)} />
        <Campo rotulo="E-mail" type="email" className="md:col-span-2" value={f.email} onChange={(e) => set('email', e.target.value)} erro={campos.email} />
      </section>

      <EnviarLogo empresa={f} admin={lerSessao()?.usuario.perfil === 'ADMIN'} aoMudar={(v) => setF((x: any) => ({ ...x, logoVersao: v }))} />

      <section className="grid gap-4 rounded-xl border border-slate-200 bg-white p-6 shadow-sm md:grid-cols-3">
        <h2 className="font-medium md:col-span-3">Dados fiscais</h2>
        <div>
          <Selecao rotulo="Regime tributário" value={f.regimeTributario} onChange={(e) => set('regimeTributario', e.target.value)}>
            <option value="">Escolha…</option>
            {REGIMES.map((r) => (
              <option key={r.codigo} value={r.codigo}>
                {r.descricao}
              </option>
            ))}
          </Selecao>
          <p className="mt-1 text-xs text-slate-500">Com o regime, o ERP já preenche a parte fiscal dos produtos sozinho. Na dúvida, pergunte ao seu contador.</p>
        </div>
        <Campo rotulo="Inscrição estadual" inputMode="numeric" placeholder="Para emitir NF-e" value={f.inscricaoEstadual} onChange={(e) => set('inscricaoEstadual', e.target.value)} erro={campos.inscricaoEstadual} />
        <Campo rotulo="Inscrição municipal" inputMode="numeric" placeholder="Para emitir NFS-e" value={f.inscricaoMunicipal} onChange={(e) => set('inscricaoMunicipal', e.target.value)} erro={campos.inscricaoMunicipal} />
      </section>

      <section className="grid gap-4 rounded-xl border border-slate-200 bg-white p-6 shadow-sm md:grid-cols-2">
        <h2 className="font-medium md:col-span-2">Ordem de serviço</h2>
        <div>
          <Selecao rotulo="Tipo de empresa" value={f.segmento} onChange={(e) => set('segmento', e.target.value)}>
            {Object.entries(SEGMENTOS).map(([v, s]) => (
              <option key={v} value={v}>
                {s.rotulo}
              </option>
            ))}
          </Selecao>
          <p className="mt-1 text-xs text-slate-500">{SEGMENTOS[f.segmento]?.efeito}</p>
        </div>
        <div>
          <Campo
            rotulo="Garantia padrão (dias)"
            type="number"
            min={0}
            max={3650}
            inputMode="numeric"
            placeholder="Ex.: 90"
            value={f.garantiaPadraoDias}
            onChange={(e) => set('garantiaPadraoDias', e.target.value)}
            erro={campos.garantiaPadraoDias}
          />
          <p className="mt-1 text-xs text-slate-500">Já vem preenchida em cada OS nova. Dá para mudar em cada OS.</p>
        </div>
      </section>

      <BarraSalvar>
          <Botao disabled={ocupado}>Salvar</Botao>
      </BarraSalvar>
    </form>
  );
}

'use client';

import { BarraSalvar } from '@/components/BarraSalvar';
import { FormEvent, useEffect, useState } from 'react';
import { Aviso, Botao, Cabecalho, Campo, Selecao } from '@/components/ui';
import { api, ErroApi, formatarDocumento, lerSessao, somenteDigitos } from '@/lib/api';
import { EnviarLogo } from '@/components/LogoEmpresa';
import { SEGMENTOS } from '@/lib/os';
import { REGIMES } from '@/lib/fiscal';

const TEXTOS = ['nomeFantasia', 'email', 'telefone', 'whatsapp', 'site', 'inscricaoEstadual', 'inscricaoMunicipal', 'logradouro', 'numero', 'complemento', 'bairro', 'cidade', 'uf'];
const formatarCep = (c: string) => {
  const d = somenteDigitos(c);
  return d.length === 8 ? `${d.slice(0, 5)}-${d.slice(5)}` : c;
};

export default function DadosEmpresa() {
  const [f, setF] = useState<any>(null);
  const [aviso, setAviso] = useState<{ tipo: 'erro' | 'ok'; texto: string } | null>(null);
  const [campos, setCampos] = useState<Record<string, string>>({});
  const [ocupado, setOcupado] = useState(false);

  const [buscando, setBuscando] = useState(false);

  const aplicar = (e: any) =>
    setF({
      ...e,
      ...Object.fromEntries(TEXTOS.map((k) => [k, e[k] ?? ''])),
      cep: e.cep ? formatarCep(e.cep) : '',
      garantiaPadraoDias: e.garantiaPadraoDias ?? '',
      regimeTributario: e.regimeTributario ?? '',
    });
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
          cep: somenteDigitos(f.cep) || null,
          ...Object.fromEntries(['logradouro', 'numero', 'complemento', 'bairro', 'cidade', 'uf', 'whatsapp', 'site'].map((k) => [k, f[k].trim() || null])),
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

  /** Endereço (e contatos que faltarem) pelo CNPJ, na Receita. Só preenche a tela: grava ao salvar. */
  async function buscarCnpj() {
    setBuscando(true);
    try {
      const d = await api(`/consultas/cnpj/${somenteDigitos(f.cnpj)}`);
      setF((x: any) => ({
        ...x,
        ...Object.fromEntries(['logradouro', 'numero', 'complemento', 'bairro', 'cidade', 'uf'].map((k) => [k, d[k] || x[k]])),
        cep: d.cep ? formatarCep(d.cep) : x.cep,
        telefone: x.telefone || d.telefone || '',
        email: x.email || d.email || '',
      }));
      setAviso({ tipo: 'ok', texto: 'Endereço preenchido pela Receita. Confira e salve.' });
    } catch (e: any) {
      setAviso({ tipo: 'erro', texto: e.message });
    } finally {
      setBuscando(false);
    }
  }

  async function buscarCep() {
    const cep = somenteDigitos(f.cep);
    if (cep.length !== 8) return;
    try {
      const d = await api(`/consultas/cep/${cep}`);
      setF((x: any) => ({ ...x, logradouro: d.logradouro || x.logradouro, bairro: d.bairro || x.bairro, cidade: d.cidade || x.cidade, uf: d.uf || x.uf }));
    } catch {
      /* CEP não encontrado: segue manual */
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
        <Campo rotulo="WhatsApp" inputMode="tel" placeholder="Se for outro número" value={f.whatsapp} onChange={(e) => set('whatsapp', e.target.value)} erro={campos.whatsapp} />
        <Campo rotulo="E-mail" type="email" value={f.email} onChange={(e) => set('email', e.target.value)} erro={campos.email} />
        <Campo rotulo="Site" placeholder="www.suaempresa.com.br" className="md:col-span-2" value={f.site} onChange={(e) => set('site', e.target.value)} erro={campos.site} />
      </section>

      <section className="grid gap-4 rounded-xl border border-slate-200 bg-white p-6 shadow-sm md:grid-cols-6">
        <div className="flex flex-wrap items-center justify-between gap-2 md:col-span-6">
          <div>
            <h2 className="font-medium">Endereço</h2>
            <p className="text-xs text-slate-500">Sai no topo da OS, do orçamento e do pedido impressos, junto com telefone e e-mail.</p>
          </div>
          <Botao type="button" variante="secundario" onClick={buscarCnpj} disabled={buscando}>
            {buscando ? 'Buscando…' : 'Preencher pelo CNPJ'}
          </Botao>
        </div>
        <Campo rotulo="CEP" inputMode="numeric" value={f.cep} onChange={(e) => set('cep', e.target.value)} onBlur={buscarCep} erro={campos.cep} />
        <Campo className="md:col-span-4" rotulo="Logradouro" value={f.logradouro} onChange={(e) => set('logradouro', e.target.value)} erro={campos.logradouro} />
        <Campo rotulo="Número" value={f.numero} onChange={(e) => set('numero', e.target.value)} erro={campos.numero} />
        <Campo className="md:col-span-2" rotulo="Complemento" value={f.complemento} onChange={(e) => set('complemento', e.target.value)} erro={campos.complemento} />
        <Campo className="md:col-span-2" rotulo="Bairro" value={f.bairro} onChange={(e) => set('bairro', e.target.value)} erro={campos.bairro} />
        <Campo rotulo="Cidade" value={f.cidade} onChange={(e) => set('cidade', e.target.value)} erro={campos.cidade} />
        <Campo rotulo="UF" maxLength={2} value={f.uf} onChange={(e) => set('uf', e.target.value.toUpperCase())} erro={campos.uf} />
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

'use client';

import { BarraSalvar } from '@/components/BarraSalvar';
import { useParams, useRouter } from 'next/navigation';
import { FormEvent, useEffect, useState } from 'react';
import { Aviso, Botao, Cabecalho, Caixa, Campo, Selecao } from '@/components/ui';
import { api } from '@/lib/api';

const VAZIO = { codigo: '', descricao: '', tipo: 'SERVICO', unidade: 'UN', preco: '0,00', ncm: '', codigoServico: '', observacoes: '', ativo: true };

export default function FormItem() {
  const { id } = useParams<{ id: string }>();
  const novo = id === 'novo';
  const router = useRouter();
  const [f, setF] = useState(VAZIO);
  const [erro, setErro] = useState('');
  const [ok, setOk] = useState('');
  const [campos, setCampos] = useState<Record<string, string>>({});

  useEffect(() => {
    if (novo) return;
    api(`/itens/${id}`).then((i) =>
      setF({
        ...VAZIO,
        ...Object.fromEntries(Object.entries(i).filter(([k, v]) => k in VAZIO && v !== null)),
        preco: Number(i.preco).toLocaleString('pt-BR', { minimumFractionDigits: 2 }),
      }),
    );
  }, [id, novo]);

  const txt = (k: keyof typeof VAZIO) => ({
    value: f[k] as string,
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value }),
    erro: campos[k],
  });

  async function salvar(e: FormEvent) {
    e.preventDefault();
    setErro('');
    setOk('');
    setCampos({});
    const corpo = { ...f, ncm: f.ncm || null, codigoServico: f.codigoServico || null };
    try {
      const i = await api(novo ? '/itens' : `/itens/${id}`, { metodo: novo ? 'POST' : 'PATCH', corpo });
      if (novo) router.replace(`/itens/${i.id}`);
      else setOk('Item salvo.');
    } catch (e: any) {
      setErro(e.message);
      setCampos(e.campos ?? {});
    }
  }

  return (
    <form onSubmit={salvar} className="space-y-6">
      <Cabecalho titulo={novo ? 'Novo item' : f.descricao}>
        <Botao type="button" variante="secundario" onClick={() => router.push('/itens')}>
          Voltar
        </Botao>
      </Cabecalho>
      <Aviso>{erro}</Aviso>
      <Aviso tipo="ok">{ok}</Aviso>
      <section className="grid gap-4 rounded-xl border border-slate-200 bg-white p-6 shadow-sm md:grid-cols-4">
        <Selecao rotulo="Tipo" value={f.tipo} onChange={(e) => setF({ ...f, tipo: e.target.value })}>
          <option value="SERVICO">Serviço</option>
          <option value="PRODUTO">Produto</option>
        </Selecao>
        <Campo rotulo="Código" required {...txt('codigo')} />
        <Campo className="md:col-span-2" rotulo="Descrição" required {...txt('descricao')} />
        <Campo rotulo="Preço (R$)" required {...txt('preco')} />
        <Campo rotulo="Unidade" required {...txt('unidade')} />
        {f.tipo === 'PRODUTO' ? (
          <Campo rotulo="NCM (8 dígitos)" {...txt('ncm')} />
        ) : (
          <Campo rotulo="Código de serviço (LC 116)" {...txt('codigoServico')} />
        )}
        <div className="flex items-end">
          <Caixa rotulo="Ativo" marcado={f.ativo} onChange={(v) => setF({ ...f, ativo: v })} />
        </div>
      </section>

      <BarraSalvar>
          <Botao type="button" variante="secundario" onClick={() => router.push('/itens')}>
            Voltar
          </Botao>
          <Botao>Salvar</Botao>
      </BarraSalvar>
    </form>
  );
}

'use client';

import { useParams } from 'next/navigation';
import QRCode from 'qrcode';
import { ReactNode, useEffect, useState } from 'react';
import { LogoEmpresa } from '@/components/LogoEmpresa';
import { api, formatarDocumento, formatarMoeda, formatarTelefone } from '@/lib/api';

/** Consulta pública da nota no portal nacional (o QR code do DANFSe aponta para cá). */
const urlConsulta = (chave: string) => `https://www.nfse.gov.br/ConsultaPublica/?tpc=1&chave=${chave}`;
const dataBr = (d?: string | null) => (d ? new Date(d.length === 10 ? d + 'T12:00' : d).toLocaleDateString('pt-BR') : '-');
const dataHoraBr = (d?: string | null) => (d ? new Date(d).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' }) : '-');
const competencia = (d?: string | null) => (d ? dataBr(d) : '-');
const moeda = (v?: string | null) => (v ? formatarMoeda(v) : '-');
const cep = (v?: string | null) => (v ? v.replace(/^(\d{5})(\d{3})$/, '$1-$2') : '');
const endereco = (e: any) => (e ? [e.logradouro, e.numero, e.complemento, e.bairro].filter(Boolean).join(', ') : '');

/** Um campo do DANFSe: rótulo pequeno em negrito e o conteúdo embaixo (NT 008). */
function C({ r, children, span = 1 }: { r: string; children: ReactNode; span?: number }) {
  return (
    <div className="border-b border-r border-slate-300 px-1.5 py-1" style={{ gridColumn: `span ${span}` }}>
      <div className="text-[6pt] font-bold uppercase leading-tight">{r}</div>
      <div className="min-h-[9pt] break-words text-[7pt] leading-tight">{children || '-'}</div>
    </div>
  );
}

/** Bloco do DANFSe com título em cinza claro. */
function Bloco({ titulo, children, cols = 4 }: { titulo: string; children: ReactNode; cols?: number }) {
  return (
    <section className="border-l border-t border-slate-400">
      <h2 className="border-b border-r border-slate-400 bg-slate-100 px-1.5 py-0.5 text-[7pt] font-bold uppercase">{titulo}</h2>
      <div className="grid" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
        {children}
      </div>
    </section>
  );
}

/**
 * DANFSe (Documento Auxiliar da NFS-e) em uma folha A4, no leiaute da NT 008. O governo desligou
 * a API do PDF, então o ERP monta a partir do XML autorizado. Imprimir ou salvar em PDF.
 */
export default function ImprimirNfse() {
  const { id } = useParams<{ id: string }>();
  const [d, setD] = useState<any>(null);
  const [qr, setQr] = useState('');
  const [erro, setErro] = useState('');
  const [empresa, setEmpresa] = useState<any>(null);
  useEffect(() => {
    api('/empresa').then(setEmpresa).catch(() => undefined);
  }, []);

  useEffect(() => {
    api(`/nfse/notas/${id}/danfse`)
      .then(async (r) => {
        setD(r);
        if (r.chave) setQr(await QRCode.toDataURL(urlConsulta(r.chave), { margin: 0, width: 240, errorCorrectionLevel: 'M' }));
      })
      .catch((e) => setErro(e.message));
  }, [id]);

  if (erro) return <p className="p-8 text-sm text-red-700">{erro}</p>;
  if (!d) return <p className="p-8 text-sm text-slate-500">Carregando…</p>;
  const teste = d.ambiente !== 'producao';
  const cancelada = d.status === 'CANCELADA';
  const p = d.prestador;
  const t = d.tomador;

  return (
    <main className="relative mx-auto max-w-[210mm] bg-white p-6 text-slate-900 print:p-0" style={{ fontFamily: 'Arial, "Microsoft Sans Serif", sans-serif' }}>
      <style>{`@page { size: A4; margin: 2mm; } @media print { body { background: white; } }`}</style>
      <div className="mb-4 flex justify-end gap-2 print:hidden">
        <button onClick={() => window.print()} className="fundo-marca rounded-lg px-4 py-2 text-sm font-semibold text-white">
          Imprimir / salvar PDF
        </button>
      </div>

      {cancelada && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <span className="-rotate-45 text-[72pt] font-bold text-slate-400/60">CANCELADA</span>
        </div>
      )}

      <div className="border border-slate-500">
        {/* Cabeçalho */}
        <header className="grid grid-cols-3 items-center border-b border-slate-400 bg-slate-100 px-2 py-2">
          <div>{empresa && <LogoEmpresa empresa={empresa} className="h-8" />}</div>
          <div className="text-center">
            <div className="text-[9pt] font-bold">DANFSe v2.0</div>
            <div className="text-[9pt] font-bold">Documento Auxiliar da NFS-e</div>
            {teste && <div className="text-[9pt] font-bold text-red-600">NFS-e SEM VALIDADE JURÍDICA</div>}
          </div>
          <div className="text-right">
            <div className="text-[8pt]">{d.municipioEmissor ?? ''}</div>
            <div className="text-[6pt]">{d.ambienteGerador}</div>
            <div className="text-[6pt]">{teste ? 'Produção restrita (homologação)' : 'Produção'}</div>
          </div>
        </header>

        {/* Dados da NFS-e + QR code */}
        <div className="grid grid-cols-[1fr_auto]">
          <Bloco titulo="Dados da NFS-e" cols={3}>
            <C r="Chave de acesso da NFS-e" span={3}>
              <span className="font-mono">{d.chave}</span>
            </C>
            <C r="Número da NFS-e">{d.numero}</C>
            <C r="Competência da NFS-e">{competencia(d.competencia)}</C>
            <C r="Data e hora da emissão da NFS-e">{dataHoraBr(d.emitidaEm)}</C>
            <C r="Número da DPS">{d.numeroDps}</C>
            <C r="Série da DPS">{d.serieDps}</C>
            <C r="Data e hora da emissão da DPS">{dataHoraBr(d.dpsEmitidaEm)}</C>
            <C r="Emitente da NFS-e">Prestador do serviço</C>
            <C r="Situação da NFS-e">{cancelada ? 'Cancelada' : 'Autorizada'}</C>
            <C r="Finalidade">NFS-e regular</C>
          </Bloco>
          <div className="flex w-[34mm] flex-col items-center justify-center border-b border-slate-400 p-1.5 text-center">
            {qr && <img src={qr} alt="QR code de consulta da NFS-e" className="h-[24mm] w-[24mm]" />}
            <p className="mt-1 text-[5.5pt] leading-tight">
              A autenticidade desta NFS-e pode ser verificada pela leitura deste código QR ou pela consulta da chave de acesso no portal nacional da NFS-e.
            </p>
          </div>
        </div>

        <Bloco titulo="Prestador / Fornecedor">
          <C r="CNPJ / CPF / NIF">{formatarDocumento(p.documento)}</C>
          <C r="Indicador municipal (inscrição)">{p.inscricaoMunicipal}</C>
          <C r="Telefone">{p.telefone ? formatarTelefone(p.telefone) : ''}</C>
          <C r="E-mail">{p.email}</C>
          <C r="Nome / nome empresarial" span={2}>
            {p.nome}
          </C>
          <C r="Município / sigla UF">{[d.municipioEmissor, p.endereco?.uf].filter(Boolean).join(' / ')}</C>
          <C r="Código IBGE / CEP">{[p.endereco?.codigoMunicipio, cep(p.endereco?.cep)].filter(Boolean).join(' / ')}</C>
          <C r="Endereço" span={2}>
            {endereco(p.endereco)}
          </C>
          <C r="Simples Nacional na data de competência">{p.simplesNacional}</C>
          <C r="Regime de apuração tributária pelo SN">{p.regimeApuracao}</C>
        </Bloco>

        <Bloco titulo="Tomador / Adquirente">
          {t ? (
            <>
              <C r="CNPJ / CPF / NIF">{formatarDocumento(t.documento)}</C>
              <C r="Indicador municipal (inscrição)">{t.inscricaoMunicipal}</C>
              <C r="Telefone">{t.telefone ? formatarTelefone(t.telefone) : ''}</C>
              <C r="E-mail">{t.email}</C>
              <C r="Nome / nome empresarial" span={2}>
                {t.nome}
              </C>
              <C r="Código IBGE / CEP" span={2}>
                {[t.endereco?.codigoMunicipio, cep(t.endereco?.cep)].filter(Boolean).join(' / ')}
              </C>
              <C r="Endereço" span={4}>
                {endereco(t.endereco)}
              </C>
            </>
          ) : (
            <C r="Tomador" span={4}>
              Tomador não identificado na NFS-e
            </C>
          )}
        </Bloco>

        <Bloco titulo="Intermediário da operação" cols={1}>
          <C r="Intermediário">Não identificado na NFS-e</C>
        </Bloco>

        <Bloco titulo="Serviço prestado">
          <C r="Código de tributação nacional / municipal">{[d.servico.codigoTributacao, d.servico.codigoMunicipal].filter(Boolean).join(' / ')}</C>
          <C r="Código da NBS">{d.servico.nbs}</C>
          <C r="Local da prestação / sigla UF / país" span={2}>
            {[d.servico.localPrestacao, p.endereco?.uf, 'Brasil'].filter(Boolean).join(' / ')}
          </C>
          <C r="Descrição do código de tributação nacional" span={4}>
            {d.servico.descricaoTributacao}
          </C>
          <C r="Descrição do serviço" span={4}>
            <span className="whitespace-pre-wrap">{d.servico.descricao}</span>
          </C>
        </Bloco>

        <Bloco titulo="Tributação municipal (ISSQN)">
          <C r="Tipo de tributação do ISSQN">{d.issqn.tributacao}</C>
          <C r="Município de incidência do ISSQN">{d.issqn.municipioIncidencia}</C>
          <C r="Regime especial de tributação">{d.issqn.regimeEspecial}</C>
          <C r="Retenção do ISSQN">{d.issqn.retido ? 'Retido pelo tomador' : 'Não retido'}</C>
          <C r="BC ISSQN">{moeda(d.issqn.baseCalculo)}</C>
          <C r="Alíquota aplicada">{d.issqn.aliquota ? `${d.issqn.aliquota}%` : '-'}</C>
          <C r="ISSQN apurado">{moeda(d.issqn.valor)}</C>
          <C r="Desconto incondicionado">{moeda(d.valores.descontoIncondicionado)}</C>
        </Bloco>

        <Bloco titulo="Valor total da NFS-e">
          <C r="Valor da operação / serviço">{moeda(d.valores.servico)}</C>
          <C r="Desconto condicionado">{moeda(d.valores.descontoCondicionado)}</C>
          <C r="Total das retenções (ISSQN / federais)">{moeda(d.valores.retencoes)}</C>
          <div className="border-b border-r border-slate-300 bg-slate-100 px-1.5 py-1">
            <div className="text-[6pt] font-bold uppercase leading-tight">Valor líquido da NFS-e</div>
            <div className="text-[9pt] font-bold">{moeda(d.valores.liquido)}</div>
          </div>
        </Bloco>

        <Bloco titulo="Informações complementares" cols={1}>
          <C r="Totais aproximados dos tributos (Lei 12.741/2012)">{d.tributosAproximados}</C>
          {d.informacoesComplementares && <C r="Outras informações">{d.informacoesComplementares}</C>}
        </Bloco>
      </div>
      <p className="mt-2 text-[6pt] text-slate-500">Consulta: {d.chave ? urlConsulta(d.chave) : ''}</p>
    </main>
  );
}

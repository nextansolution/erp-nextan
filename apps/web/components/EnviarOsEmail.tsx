'use client';

import { Barcode, FileText, Image as ImageIcon, ReceiptText } from 'lucide-react';
import { ReactNode, useEffect, useState } from 'react';
import { Dialogo } from '@/components/Dialogo';
import { Aviso, Botao, Campo } from '@/components/ui';
import { api, apiArquivo } from '@/lib/api';

export type DocumentoOs = { id: string; tipo: 'OS' | 'BOLETO' | 'NFSE' | 'FOTO'; nome: string; detalhe: string; marcado: boolean };

/** Ícone de cada tipo de documento na escolha do e-mail. */
function IconeDocumento({ tipo }: { tipo: DocumentoOs['tipo'] }) {
  const Icone = { OS: FileText, BOLETO: Barcode, NFSE: ReceiptText, FOTO: ImageIcon }[tipo];
  return <Icone className="h-4 w-4 shrink-0 text-marca" aria-hidden />;
}

/**
 * Janela "Enviar a OS por e-mail": busca o rascunho (destinatário, assunto, mensagem e os documentos
 * já emitidos para a OS), o usuário revisa, marca o que vai junto e clica em Enviar. Nada sai sozinho.
 * Usada na lista de OS e depois do faturamento (fatura + boleto + nota + e-mail de uma vez).
 */
export function EnviarOsEmail({
  os,
  aoFechar,
  aoEnviar,
  topo,
}: {
  os: { id: string; numero: number };
  aoFechar: () => void;
  /** Recebe o texto do aviso de sucesso. */
  aoEnviar: (texto: string) => void;
  /** Texto acima do formulário (ex.: o que acabou de ser feito). */
  topo?: ReactNode;
}) {
  const [email, setEmail] = useState<{ para: string; assunto: string; texto: string; documentos: DocumentoOs[]; marcados: string[] } | null>(null);
  const [erro, setErro] = useState('');
  const [ocupado, setOcupado] = useState(false);

  useEffect(() => {
    api(`/ordens-servico/${os.id}/email`)
      .then((r: any) => {
        const documentos: DocumentoOs[] = r.documentos ?? [];
        setEmail({ para: r.para, assunto: r.assunto, texto: r.mensagem, documentos, marcados: documentos.filter((d) => d.marcado).map((d) => d.id) });
      })
      .catch((e) => setErro(e.message));
  }, [os.id]);

  /** Abre o PDF da OS, para conferir antes de enviar. */
  async function verPdf() {
    const janela = window.open('', '_blank');
    try {
      const url = await apiArquivo(`/ordens-servico/${os.id}/pdf`);
      if (janela) janela.location.href = url;
      else window.location.href = url;
    } catch (e: any) {
      janela?.close();
      setErro(e.message);
    }
  }

  async function enviar() {
    if (!email) return;
    setErro('');
    setOcupado(true);
    try {
      const m = await api<any>(`/ordens-servico/${os.id}/email`, {
        metodo: 'POST',
        corpo: { para: email.para, assunto: email.assunto, mensagem: email.texto, documentos: email.marcados },
      });
      if (m.status === 'ERRO') throw new Error(`O servidor de e-mail recusou: ${m.erro}`);
      const n = email.marcados.length;
      aoEnviar(`E-mail da OS ${os.numero} enviado para ${email.para}${n ? `, com ${n === 1 ? '1 documento' : `${n} documentos`}` : ''}.`);
    } catch (e: any) {
      setErro(e.message);
    } finally {
      setOcupado(false);
    }
  }

  return (
    <Dialogo titulo={`Enviar a OS ${os.numero} por e-mail`} aoFechar={aoFechar}>
      {erro && <Aviso>{erro}</Aviso>}
      {topo}
      {!email ? (
        <p className="py-6 text-center text-sm text-slate-500">{erro ? 'Não foi possível preparar o e-mail.' : 'Preparando o e-mail…'}</p>
      ) : (
        <div className="space-y-3">
          <Campo rotulo="Para" type="email" value={email.para} onChange={(e) => setEmail({ ...email, para: e.target.value })} placeholder="e-mail do cliente" />
          <Campo rotulo="Assunto" value={email.assunto} onChange={(e) => setEmail({ ...email, assunto: e.target.value })} />
          <label className="block text-sm">
            <span className="mb-1 block font-medium text-slate-700">Mensagem</span>
            <textarea
              rows={7}
              value={email.texto}
              onChange={(e) => setEmail({ ...email, texto: e.target.value })}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 outline-none focus:border-marca focus:ring-2 focus:ring-marca/20"
            />
          </label>
          <fieldset className="rounded-lg border border-dashed border-marca/40 bg-marca/5 px-3 py-2 text-sm">
            <legend className="px-1 font-medium text-slate-700">O que enviar junto</legend>
            <ul className="divide-y divide-marca/10">
              {email.documentos.map((d) => {
                const marcado = email.marcados.includes(d.id);
                return (
                  <li key={d.id} className="flex items-center gap-3 py-2">
                    <label className="flex min-w-0 flex-1 cursor-pointer items-start gap-3">
                      <input
                        type="checkbox"
                        className="mt-0.5 h-5 w-5 shrink-0 accent-marca"
                        checked={marcado}
                        onChange={() => setEmail({ ...email, marcados: marcado ? email.marcados.filter((x) => x !== d.id) : [...email.marcados, d.id] })}
                      />
                      <span className="min-w-0">
                        <span className="flex items-center gap-1.5 font-medium text-slate-800">
                          <IconeDocumento tipo={d.tipo} /> {d.nome}
                        </span>
                        <span className="block text-xs text-slate-500">{d.detalhe}</span>
                      </span>
                    </label>
                    {d.tipo === 'OS' && (
                      <button type="button" onClick={verPdf} className="shrink-0 text-xs text-marca underline">
                        Ver
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
            {email.documentos.length === 1 && <p className="pb-1 text-xs text-slate-500">Boletos, notas fiscais e fotos desta OS aparecem aqui quando existirem.</p>}
          </fieldset>
          <p className="text-xs text-slate-500">
            Abaixo da sua mensagem, o e-mail mostra o resumo da OS e, de cada boleto marcado, a linha digitável, o Pix e o link do PDF. A nota vai em PDF e XML. Sai pela caixa de e-mail da
            empresa e fica no histórico do cliente. A observação interna e as observações marcadas "só a equipe" não vão.
          </p>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Botao type="button" variante="secundario" onClick={aoFechar}>
              Voltar
            </Botao>
            <Botao type="button" disabled={ocupado || !email.para.trim()} onClick={enviar}>
              {ocupado ? 'Enviando…' : 'Enviar'}
            </Botao>
          </div>
        </div>
      )}
    </Dialogo>
  );
}

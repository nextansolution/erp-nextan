import { formatarDocumento, formatarTelefone } from '@/lib/api';
import { LogoEmpresa } from './LogoEmpresa';

/**
 * Topo das impressões (OS, orçamento, pedido): quem emite e para quem.
 * Mostra só o que estiver preenchido no cadastro, então não sobra "—" nem linha vazia.
 */

type ComEndereco = {
  logradouro?: string | null;
  numero?: string | null;
  complemento?: string | null;
  bairro?: string | null;
  cidade?: string | null;
  uf?: string | null;
  cep?: string | null;
};

const cepBr = (c?: string | null) => {
  const d = (c ?? '').replace(/\D/g, '');
  return d.length === 8 ? `${d.slice(0, 5)}-${d.slice(5)}` : (c ?? '');
};

function partesEndereco(e: ComEndereco) {
  const rua = [e.logradouro, e.numero, e.complemento].filter((x) => x?.trim()).join(', ');
  const cidade = [e.cidade, e.uf].filter((x) => x?.trim()).join('/');
  return [rua, e.bairro?.trim(), cidade, e.cep ? `CEP ${cepBr(e.cep)}` : ''].filter((x): x is string => !!x);
}

/** Endereço numa linha que só quebra entre as partes (o CEP não fica partido no meio). */
function Endereco({ de }: { de: ComEndereco }) {
  const partes = partesEndereco(de);
  if (!partes.length) return null;
  return (
    <div>
      {partes.map((x, k) => (
        <span key={k}>
          {k > 0 && ' · '}
          <span className={x.startsWith('CEP') ? 'whitespace-nowrap' : undefined}>{x}</span>
        </span>
      ))}
    </div>
  );
}

/** Telefone, WhatsApp (se for outro número), e-mail e site, separados por " · ". */
function contatos(x: { telefone?: string | null; whatsapp?: string | null; email?: string | null; site?: string | null }) {
  const tel = (x.telefone ?? '').replace(/\D/g, '');
  const zap = (x.whatsapp ?? '').replace(/\D/g, '');
  return [
    x.telefone ? `Tel. ${formatarTelefone(x.telefone)}` : '',
    zap && zap !== tel ? `WhatsApp ${formatarTelefone(x.whatsapp)}` : '',
    x.email ?? '',
    x.site ?? '',
  ]
    .filter(Boolean)
    .join(' · ');
}

export function EmpresaImpressa({ empresa }: { empresa: any }) {
  const contato = contatos(empresa);
  const ie = empresa.inscricaoEstadual?.trim();
  return (
    <div className="min-w-0">
      <LogoEmpresa empresa={empresa} className="h-10" />
      <div className="mt-2 space-y-0.5 text-xs text-slate-600">
        <div className="font-semibold text-slate-800">{empresa.razaoSocial}</div>
        <div>
          CNPJ {formatarDocumento(empresa.cnpj)}
          {ie && ` · IE ${ie}`}
        </div>
        <Endereco de={empresa} />
        {contato && <div>{contato}</div>}
      </div>
    </div>
  );
}

export function ClienteImpresso({ cliente }: { cliente: any }) {
  const nome = cliente.nomeFantasia || cliente.nome;
  const doc = formatarDocumento(cliente.documento);
  const ie = cliente.inscricaoEstadual?.trim();
  const contato = contatos(cliente);
  return (
    <div className="min-w-0">
      <div className="text-xs font-semibold uppercase text-slate-500">Cliente</div>
      <div className="font-medium">{nome}</div>
      <div className="space-y-0.5 text-xs text-slate-600">
        {cliente.nomeFantasia && cliente.nomeFantasia !== cliente.nome && <div>{cliente.nome}</div>}
        {(doc || ie) && (
          <div>
            {doc && `${doc.length > 14 ? 'CNPJ' : 'CPF'} ${doc}`}
            {doc && ie && ' · '}
            {ie && `IE ${ie}`}
          </div>
        )}
        <Endereco de={cliente} />
        {contato && <div>{contato}</div>}
      </div>
    </div>
  );
}

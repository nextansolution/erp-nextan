import type { Tabela } from './leitura';
import { converterItem, converterLancamento, converterPessoa, Valores } from './planilha';
import { origem, Pacote, pacoteVazio, RegLinhaItem } from './registros';
import { chave, data, digitos, dinheiro, juntar, numero, texto } from './valores';

/**
 * Backup do VHSYS (Configurações > Backup): um zip com planilhas CSV por pasta
 * (cadastros/, financeiro/, vendas/, servicos/). Os documentos apontam para o cliente
 * pelo NOME, não pelo ID; o motor liga pelo nome.
 */

const base = (nome: string) => nome.toLowerCase().split('/').pop()!.replace(/\.csv$/, '');

/** O zip é um backup do VHSYS? (os nomes dos arquivos são fixos). */
export function ehBackupVhsys(tabelas: Tabela[]): boolean {
  const nomes = new Set(tabelas.map((t) => base(t.nome)));
  const conhecidos = ['clientes', 'produtos', 'contasreceber', 'contaspagar', 'ordensservico', 'servicosrecorrentes', 'pedidos'];
  return conhecidos.filter((n) => nomes.has(n)).length >= 3 || tabelas.some((t) => t.cabecalho.some((c) => /mantem o vinculo ao cadastro/.test(chave(c))));
}

/** Lê uma coluna pelo começo do título (sem acento, minúsculo), aceitando variações. */
function leitor(t: Tabela) {
  const titulos = t.cabecalho.map(chave);
  const cache = new Map<string, number>();
  const indice = (nomes: string[]) => {
    const k = nomes.join('|');
    if (!cache.has(k)) {
      let i = -1;
      for (const n of nomes.map(chave)) {
        i = titulos.findIndex((x) => x === n);
        if (i < 0) i = titulos.findIndex((x) => x.startsWith(n + ' ') || x.startsWith(n));
        if (i >= 0) break;
      }
      cache.set(k, i);
    }
    return cache.get(k)!;
  };
  return (linha: string[], ...nomes: string[]) => {
    const i = indice(nomes);
    return i >= 0 ? (linha[i] ?? '').trim() : '';
  };
}

const tabela = (tabelas: Tabela[], nome: string) => tabelas.find((t) => base(t.nome) === nome);

/** Agrupa as linhas de uma planilha filha (itens, parcelas) pelo número do documento. */
function porDocumento(t: Tabela | undefined, ...coluna: string[]) {
  const m = new Map<string, string[][]>();
  if (!t) return { m, col: (_l: string[], ..._n: string[]) => '' };
  const col = leitor(t);
  for (const l of t.linhas) {
    const k = digitos(col(l, ...coluna));
    if (!m.has(k)) m.set(k, []);
    m.get(k)!.push(l);
  }
  return { m, col };
}

function itensDe(t: Tabela | undefined, doc: string, tipo: 'PRODUTO' | 'SERVICO', colDoc: string, colDesc: string[], colQtd: string[]): RegLinhaItem[] {
  const { m, col } = porDocumento(t, colDoc);
  return (m.get(doc) ?? [])
    .map((l) => {
      const qtd = numero(col(l, ...colQtd)) ?? 1;
      const total = numero(col(l, 'valor total'));
      let unit = numero(col(l, 'valor unitario'));
      if (unit === null && total !== null) unit = qtd ? total / qtd : total;
      return { descricao: texto(col(l, ...colDesc), 200) ?? 'Item', quantidade: (qtd > 0 ? qtd : 1).toFixed(3), valorUnitario: dinheiro(unit ?? 0), tipo };
    })
    .filter((i) => Number(i.valorUnitario) !== 0 || i.descricao !== 'Item');
}

/** "3x: 05/03/2026 R$ 449,90 (PIX); ..." a partir das parcelas do documento. */
function textoParcelas(t: Tabela | undefined, doc: string, colDoc: string, colData: string[], colValor: string[], colForma: string[]): string | null {
  const { m, col } = porDocumento(t, colDoc);
  const ps = m.get(doc) ?? [];
  if (!ps.length) return null;
  const br = (d: string | null | undefined) => (d ? d.split('-').reverse().join('/') : '?');
  const partes = ps.map((l) => {
    const v = numero(col(l, ...colValor));
    const forma = texto(col(l, ...colForma), 30);
    return `${br(data(col(l, ...colData)))} R$ ${(v ?? 0).toFixed(2).replace('.', ',')}${forma ? ` (${forma})` : ''}`;
  });
  return texto(`${ps.length}x: ${partes.join('; ')}`, 200);
}

const FREQUENCIA = { 1: 'MENSAL', 2: 'BIMESTRAL', 3: 'TRIMESTRAL', 6: 'SEMESTRAL', 12: 'ANUAL' } as const;

/** Backup do VHSYS → registros do ERP. */
export function converterVhsys(tabelas: Tabela[]): Pacote {
  const p = pacoteVazio();
  const usados = new Set<string>();
  const usar = (nome: string) => {
    const t = tabela(tabelas, nome);
    if (t) usados.add(t.nome);
    return t;
  };

  // Contas bancárias: só o nome, agência e conta (as credenciais de API se cadastram no ERP).
  const bancos = usar('bancos');
  if (bancos) {
    const c = leitor(bancos);
    bancos.linhas.forEach((l, i) => {
      const nome = texto(c(l, 'nome'), 100);
      if (!nome) return;
      const multa = numero(c(l, 'multa'));
      p.contas.push({ ...origem(bancos.nome, i + 2, `vhsys:banco:${c(l, 'codigo') || chave(nome)}`), nome, agencia: texto(c(l, 'agencia'), 10), conta: texto(c(l, 'conta'), 20), multaPercentual: multa !== null ? multa.toFixed(2) : null, ativo: !/inativ/.test(chave(c(l, 'situacao'))) });
    });
  }

  const clientes = usar('clientes');
  if (clientes) {
    const c = leitor(clientes);
    clientes.linhas.forEach((l, i) => {
      const pf = chave(c(l, 'tipo pessoa')).startsWith('pf');
      const v: Valores = {
        nome: c(l, 'razao social', 'nome'),
        nomeFantasia: c(l, 'fantasia'),
        documento: c(l, 'cnpj cpf', 'cpf'),
        tipoPessoa: c(l, 'tipo pessoa'),
        papel: c(l, 'tipo cadastro'),
        email: c(l, 'e mail', 'email'),
        telefone: c(l, 'telefone'),
        whatsapp: c(l, 'celular'),
        // No VHSYS a mesma coluna é IE (empresa) ou RG (pessoa física): RG não entra.
        inscricaoEstadual: pf ? '' : c(l, 'inscricao estadual'),
        inscricaoMunicipal: c(l, 'inscricao municipal'),
        cep: c(l, 'cep'),
        logradouro: c(l, 'endereco'),
        numero: c(l, 'numero'),
        complemento: c(l, 'complemento'),
        bairro: c(l, 'bairro'),
        cidade: c(l, 'cidade'),
        uf: c(l, 'uf'),
        codigoIbge: c(l, 'codigo ibge'),
        situacao: c(l, 'situacao'),
        observacoes: juntar([c(l, 'observacoes'), c(l, 'contato') && `Contato: ${c(l, 'contato')}`, c(l, 'site') && `Site: ${c(l, 'site')}`], '\n') ?? '',
      };
      const id = c(l, 'id');
      p.pessoas.push(converterPessoa(v, origem(clientes.nome, i + 2, id ? `vhsys:cliente:${id}` : undefined)));
    });
  }

  const produtos = usar('produtos');
  if (produtos) {
    const c = leitor(produtos);
    produtos.linhas.forEach((l, i) => {
      const codigo = c(l, 'codigo do produto', 'codigo');
      const v: Valores = {
        codigo,
        descricao: c(l, 'nome do produto', 'nome'),
        tipo: c(l, 'tipo'),
        unidade: c(l, 'unidade'),
        preco: c(l, 'valor venda'),
        ncm: c(l, 'ncm'),
        gtin: c(l, 'codigo de barras'),
        cest: c(l, 'codigo cest', 'cest'),
        situacao: c(l, 'situacao'),
        observacoes: c(l, 'observacoes'),
      };
      p.itens.push(converterItem(v, origem(produtos.nome, i + 2, codigo ? `vhsys:produto:${chave(codigo)}` : undefined)));
    });
  }

  // Contratos (serviços recorrentes): o VHSYS já gerou as mensalidades até "Prox. Mês".
  // O contrato começa no ERP nesse mês, sem proporcional, para não cobrar duas vezes.
  const recorrentes = usar('servicosrecorrentes');
  const recItens = usar('servicosrecorrentes_servicos');
  if (recorrentes) {
    const c = leitor(recorrentes);
    const filhos = porDocumento(recItens, 'servico');
    recorrentes.linhas.forEach((l, i) => {
      const num = digitos(c(l, 'servico'));
      const o = origem(recorrentes.nome, i + 2, num ? `vhsys:contrato:${num}` : undefined);
      const linhas = filhos.m.get(num) ?? [];
      const fc = filhos.col;
      const itens: RegLinhaItem[] = linhas.map((x) => ({
        descricao: texto(juntar([fc(x, 'nome'), fc(x, 'observacao')], ' - '), 200) ?? 'Mensalidade',
        quantidade: '1.000',
        valorUnitario: dinheiro(numero(fc(x, 'valor total')) ?? 0),
        tipo: 'SERVICO' as const,
      }));
      const total = numero(c(l, 'valor total')) ?? 0;
      const desconto = numero(c(l, 'valor desconto')) ?? 0;
      if (!itens.length && total > 0) itens.push({ descricao: texto(c(l, 'referencia'), 200) ?? 'Mensalidade', quantidade: '1.000', valorUnitario: dinheiro(total + desconto), tipo: 'SERVICO' });
      if (desconto > 0) itens.push({ descricao: 'Desconto', quantidade: '1.000', valorUnitario: dinheiro(-desconto), tipo: 'SERVICO' });
      const soma = itens.reduce((s, x) => s + Number(x.valorUnitario), 0);
      if (total > 0 && Math.abs(soma - total) > 0.01) o.avisos.push(`Soma dos serviços (R$ ${soma.toFixed(2)}) diferente do total no VHSYS (R$ ${total.toFixed(2)})`);
      if (!itens.length) o.erros.push('Contrato sem serviços e sem valor');

      const freqs = [...new Set(linhas.map((x) => Number(digitos(fc(x, 'frequencia')) || 1)))];
      const periodicidade = (FREQUENCIA as any)[freqs[0] ?? 1] ?? 'MENSAL';
      if (freqs.length > 1) o.avisos.push('Serviços com frequências diferentes: ficou a do primeiro');

      const inicioVhsys = data(c(l, 'data inicio'));
      const proximos = linhas.map((x) => data(fc(x, 'prox mes'))).filter((d): d is string => !!d).sort();
      const proximo = proximos[0] ? `${proximos[0].slice(0, 7)}-01` : null;
      const dataInicio = [inicioVhsys, proximo].filter((d): d is string => !!d).sort().pop() ?? null;
      if (!dataInicio) o.erros.push('Sem data de início');
      const dia = Math.min(28, Math.max(1, Number(digitos(c(l, 'vencimento'))) || 10));
      const sit = chave(c(l, 'situacao'));
      const br = (d: string | null | undefined) => (d ? d.split('-').reverse().join('/') : '');
      p.contratos.push({
        ...o,
        numeroOrigem: num ? Number(num) : null,
        cliente: { nome: c(l, 'cliente'), documento: null },
        descricao: texto(c(l, 'referencia'), 200) ?? texto(itens[0]?.descricao, 200) ?? 'Contrato',
        dataInicio: dataInicio ?? '',
        dataFim: data(c(l, 'data final')) ?? null,
        diaVencimento: dia,
        periodicidade,
        status: /cancel|encerr|finaliz|inativ/.test(sit) ? 'ENCERRADO' : /suspen|paralis/.test(sit) ? 'SUSPENSO' : 'ATIVO',
        itens,
        observacoes: juntar(
          [
            inicioVhsys && `Início no VHSYS: ${br(inicioVhsys)}.`,
            proximo && `Mensalidades até ${br(proximos[0]).slice(3)} exclusive já geradas no VHSYS; o ERP cobra a partir de ${br(proximo).slice(3)}.`,
            c(l, 'observacoes'),
            c(l, 'observacoes internas'),
          ],
          '\n',
        ),
      });
    });
  }

  const statusOs = (s: string) => {
    const t = chave(s);
    if (/cancel/.test(t)) return 'CANCELADA' as const;
    if (/agrup|fatur/.test(t)) return 'FATURADA' as const;
    if (/atendid|conclu|finaliz|entreg/.test(t)) return 'CONCLUIDA' as const;
    if (/aprov|andamento|execu/.test(t)) return 'EM_ANDAMENTO' as const;
    if (/aguard|pendent/.test(t)) return 'AGUARDANDO' as const;
    return 'ABERTA' as const;
  };
  const ordens = usar('ordensservico');
  if (ordens) {
    const c = leitor(ordens);
    const pecas = usar('ordensservico_produtos');
    const servicos = usar('ordensservico_servicos');
    const parcelas = usar('ordensservico_parcelas');
    ordens.linhas.forEach((l, i) => {
      const num = digitos(c(l, 'ordem'));
      const o = origem(ordens.nome, i + 2, num ? `vhsys:os:${num}` : undefined);
      const itens = [...itensDe(servicos, num, 'SERVICO', 'ordem', ['servico'], ['qtde']), ...itensDe(pecas, num, 'PRODUTO', 'ordem', ['produto'], ['qtde'])];
      const despesas = numero(c(l, 'valor despesas')) ?? 0;
      if (despesas > 0) itens.push({ descricao: 'Despesas', quantidade: '1.000', valorUnitario: dinheiro(despesas), tipo: 'SERVICO' });
      const sit = c(l, 'situacao');
      const aberta = data(c(l, 'data da os')) ?? data(c(l, 'data cadastro'));
      if (!aberta) o.erros.push('Sem data da OS');
      p.os.push({
        ...o,
        numeroOrigem: num ? Number(num) : null,
        cliente: { nome: c(l, 'cliente'), documento: null },
        status: statusOs(sit),
        orcamento: /orc/.test(chave(c(l, 'tipo ordem'))),
        dataAbertura: aberta ?? '',
        previsao: data(c(l, 'data da entrega')) ?? null,
        solicitacao: texto(c(l, 'problema'), 5000) ?? texto(c(l, 'referencia'), 5000) ?? 'Importada do VHSYS',
        solucao: texto(c(l, 'laudo'), 5000),
        equipamento: texto(juntar([c(l, 'equipamento'), c(l, 'recebimento') && `Recebido: ${c(l, 'recebimento')}`], '\n'), 5000),
        garantiaDias: Number(digitos(c(l, 'garantia'))) || null,
        desconto: dinheiro(numero(c(l, 'valor desconto')) ?? 0),
        condicaoPagamento: textoParcelas(parcelas, num, 'ordem', ['data'], ['valor'], ['forma de pagamento']),
        observacoes: juntar([/agrup/.test(chave(sit)) && 'Agrupada em outra OS no VHSYS (a cobrança está na OS que juntou).', c(l, 'observacoes'), c(l, 'observacoes internas') && `Internas: ${c(l, 'observacoes internas')}`], '\n'),
        itens,
      });
    });
  }

  const statusPedido = (s: string) => {
    const t = chave(s);
    if (/cancel/.test(t)) return 'CANCELADO' as const;
    if (/atendid|fatur|conclu|entreg/.test(t)) return 'FATURADO' as const;
    return 'APROVADO' as const;
  };
  const pedidos = usar('pedidos');
  if (pedidos) {
    const c = leitor(pedidos);
    const prod = usar('pedidos_produtos');
    const parc = usar('pedidos_parcelas');
    pedidos.linhas.forEach((l, i) => {
      const num = digitos(c(l, 'pedido'));
      const o = origem(pedidos.nome, i + 2, num ? `vhsys:pedido:${num}` : undefined);
      p.pedidos.push({
        ...o,
        numeroOrigem: num ? Number(num) : null,
        cliente: { nome: c(l, 'cliente'), documento: null },
        status: statusPedido(c(l, 'situacao')),
        data: data(c(l, 'data do pedido')) ?? null,
        previsaoEntrega: data(c(l, 'prazo de entrega')) ?? null,
        desconto: dinheiro(numero(c(l, 'valor desconto')) ?? 0),
        frete: dinheiro(numero(c(l, 'valor frete')) ?? 0),
        condicaoPagamento: textoParcelas(parc, num, 'id pedido', ['data parcela'], ['valor parcela'], ['forma pagamento']),
        observacoes: juntar([c(l, 'referencia'), c(l, 'observacoes'), c(l, 'observacoes internas') && `Internas: ${c(l, 'observacoes internas')}`], '\n'),
        itens: itensDe(prod, num, 'PRODUTO', 'pedido', ['produto'], ['qtde']),
      });
    });
  }

  // Orçamentos viram pedidos "Orçamento" com número novo; os atendidos já viraram pedido no VHSYS.
  const orcamentos = usar('orcamentos');
  if (orcamentos) {
    const c = leitor(orcamentos);
    const prod = usar('orcamentos_produtos');
    const parc = usar('orcamentos_parcelas');
    orcamentos.linhas.forEach((l, i) => {
      const num = digitos(c(l, 'orcamento'));
      const o = origem(orcamentos.nome, i + 2, num ? `vhsys:orcamento:${num}` : undefined);
      const sit = chave(c(l, 'situacao'));
      if (/atendid|cancel/.test(sit)) o.avisos.push(/cancel/.test(sit) ? 'Orçamento cancelado no VHSYS' : 'Orçamento já atendido no VHSYS (virou pedido)');
      p.pedidos.push({
        ...o,
        numeroOrigem: null,
        cliente: { nome: c(l, 'cliente'), documento: null },
        status: /atendid|cancel/.test(sit) ? 'CANCELADO' : 'ORCAMENTO',
        data: data(c(l, 'data do orcamento')) ?? null,
        previsaoEntrega: null,
        desconto: dinheiro(numero(c(l, 'valor desconto')) ?? 0),
        frete: dinheiro(numero(c(l, 'valor frete')) ?? 0),
        condicaoPagamento: textoParcelas(parc, num, 'orcamento', ['data'], ['valor'], ['forma de pagamento']),
        observacoes: juntar([`Orçamento ${num} do VHSYS.`, c(l, 'referencia'), c(l, 'observacoes'), c(l, 'observacoes internas') && `Internas: ${c(l, 'observacoes internas')}`], '\n'),
        itens: itensDe(prod, num, 'PRODUTO', 'orcamento', ['produto'], ['qtde']),
      });
    });
  }

  for (const [nome, tipo] of [['contasreceber', 'RECEBER'], ['contaspagar', 'PAGAR']] as const) {
    const t = usar(nome);
    if (!t) continue;
    const c = leitor(t);
    t.linhas.forEach((l, i) => {
      const descricao = c(l, 'nome receita', 'nome despesa', 'descricao');
      const v: Valores = {
        pessoaNome: c(l, tipo === 'RECEBER' ? 'cliente' : 'fornecedor'),
        descricao,
        valor: c(l, 'valor'),
        vencimento: c(l, 'vencimento'),
        situacao: c(l, 'situacao'),
        pagoEm: c(l, 'data de pagamento', 'data pagamento'),
        categoria: c(l, 'categoria'),
        documento: c(l, 'nro documento'),
        contaNome: c(l, 'conta'),
        observacoes: juntar([c(l, 'observacoes'), c(l, 'forma de pagamento') && `Forma: ${c(l, 'forma de pagamento')}`, c(l, 'centro de custos') && `Centro de custos: ${c(l, 'centro de custos')}`], '\n') ?? '',
      };
      const r = converterLancamento(v, origem(t.nome, i + 2), tipo);
      const os = descricao.match(/^ordem de servi\S*\s+(\d+)/i);
      const ped = descricao.match(/^pedido\s+(\d+)/i);
      if (tipo === 'RECEBER' && os) r.vinculo = { tipo: 'OS', chave: `vhsys:os:${os[1]}` };
      else if (tipo === 'RECEBER' && ped) r.vinculo = { tipo: 'PEDIDO', chave: `vhsys:pedido:${ped[1]}` };
      p.lancamentos.push(r);
    });
  }

  for (const t of tabelas) if (!usados.has(t.nome)) p.ignorados.push({ arquivo: t.nome, motivo: 'Arquivo não reconhecido no backup do VHSYS' });
  return p;
}

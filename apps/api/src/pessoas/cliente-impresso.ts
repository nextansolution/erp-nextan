import { pessoas } from '../db/schema';

/** Dados do cliente que saem no topo da OS/pedido impressos e no PDF: documento, contatos e endereço. */
export const dadosClienteImpresso = {
  id: pessoas.id,
  nome: pessoas.nome,
  nomeFantasia: pessoas.nomeFantasia,
  documento: pessoas.documento,
  inscricaoEstadual: pessoas.inscricaoEstadual,
  telefone: pessoas.telefone,
  whatsapp: pessoas.whatsapp,
  email: pessoas.email,
  cep: pessoas.cep,
  logradouro: pessoas.logradouro,
  numero: pessoas.numero,
  complemento: pessoas.complemento,
  bairro: pessoas.bairro,
  cidade: pessoas.cidade,
  uf: pessoas.uf,
};

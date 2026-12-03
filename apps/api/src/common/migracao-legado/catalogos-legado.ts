import { mapearFormaPagamentoLegado, type FormaPagamentoLegado } from '@torres/shared';
import { digitosLegado, textoLegado } from './cadastros-legado';
import { converterTimestampLegado } from './datas-legado';

/**
 * De-paras puros do domínio `catalogos` da migração (#178): formas de pagamento, categorias,
 * fornecedores e produtos. A carga (`carga-catalogos.ts`) resolve as FKs pelo de-para.
 */

type Texto = string | null | undefined;

/** Datas de criação e alteração originais (hora de São Paulo → UTC). */
export function datasOriginais(
  createdAt: Texto,
  updatedAt: Texto,
): { createdAt?: Date; updatedAt?: Date } {
  return {
    ...(createdAt ? { createdAt: converterTimestampLegado(createdAt) } : {}),
    ...(updatedAt ? { updatedAt: converterTimestampLegado(updatedAt) } : {}),
  };
}

/** Número decimal lido como texto do legado (`numeric::text`); vazio vira `null`. */
export function decimalLegado(valor: Texto | number): number | null {
  if (valor === null || valor === undefined || valor === '') return null;
  const numero = Number(valor);
  return Number.isFinite(numero) ? numero : null;
}

// Formas de pagamento (#309)

export interface FormaPagamentoLegadoLinha extends Omit<FormaPagamentoLegado, 'taxa_percentual'> {
  id: number;
  taxa_percentual: string | number | null;
}

export interface FormaPagamentoMontada {
  /** Chave natural no sistema novo: nome (sem diferenciar maiúsculas) + finalidade. */
  nome: string;
  finalidade: 'RECEBER' | 'PAGAR';
  dados: Record<string, unknown>;
}

/**
 * `formas_pgto` → `FormaPagamento`, pelas regras da #309 (`mapearFormaPagamentoLegado`). `null`
 * para as que não migram (inativas que não são do sistema).
 */
export function montarFormaPagamentoLegado(
  linha: FormaPagamentoLegadoLinha,
): FormaPagamentoMontada | null {
  const migrada = mapearFormaPagamentoLegado({
    ...linha,
    taxa_percentual: decimalLegado(linha.taxa_percentual),
  });
  if (!migrada) return null;
  const finalidade = migrada.dados.finalidade === 'pagar' ? 'PAGAR' : 'RECEBER';
  return {
    nome: migrada.dados.nome,
    finalidade,
    dados: {
      nome: migrada.dados.nome,
      finalidade,
      tipo: migrada.dados.tipo.toUpperCase(),
      prazoRecebimentoDias: migrada.dados.prazoRecebimentoDias,
      maxParcelas: migrada.dados.maxParcelas,
      taxaPercentual: migrada.dados.taxaPercentual,
      movimentaContaBancaria: migrada.dados.movimentaContaBancaria,
      sistema: migrada.sistema,
      ativo: migrada.ativo,
    },
  };
}

// Categorias

export interface CategoriaLegadoLinha {
  id: number;
  nome: Texto;
  descricao: Texto;
  cor: Texto;
  tipo: Texto;
}

const TIPO_CATEGORIA: Readonly<Record<string, 'PRODUTO' | 'SERVICO'>> = {
  produto: 'PRODUTO',
  servico: 'SERVICO',
};

export interface CategoriaMontada {
  nome: string;
  tipo: 'PRODUTO' | 'SERVICO';
  dados: {
    nome: string;
    tipo: 'PRODUTO' | 'SERVICO';
    cor: string | null;
    descricao: string | null;
  };
}

/** `categorias` → `Categoria`. `null` sem nome. O tipo desconhecido vira PRODUTO. */
export function montarCategoriaLegado(linha: CategoriaLegadoLinha): CategoriaMontada | null {
  const nome = textoLegado(linha.nome);
  if (!nome) return null;
  const tipo = TIPO_CATEGORIA[(linha.tipo ?? '').trim().toLowerCase()] ?? 'PRODUTO';
  return {
    nome,
    tipo,
    dados: { nome, tipo, cor: textoLegado(linha.cor), descricao: textoLegado(linha.descricao) },
  };
}

// Fornecedores

export interface FornecedorLegadoLinha {
  id: number;
  nome: Texto;
  nome_fantasia: Texto;
  documento: Texto;
  email: Texto;
  telefone: Texto;
  celular: Texto;
  contato: Texto;
  endereco: Texto;
  logradouro: Texto;
  numero: Texto;
  complemento: Texto;
  bairro: Texto;
  cidade: Texto;
  uf: Texto;
  cep: Texto;
  observacoes: Texto;
  ativo: boolean | null;
  created_at: Texto;
  updated_at: Texto;
}

export interface FornecedorMontado {
  dados: Record<string, unknown>;
  avisos: string[];
}

const UF = /^[A-Z]{2}$/;

/**
 * `fornecedores` → `Fornecedor`. Documento, telefones e CEP só com dígitos, sem validar o
 * CNPJ/CPF (o cadastro migrado continua editável); documento com tamanho fora de 11/14 gera aviso.
 * Sem `logradouro`, o texto livre `endereco` vai para o logradouro.
 */
export function montarFornecedorLegado(linha: FornecedorLegadoLinha): FornecedorMontado | null {
  const nome = textoLegado(linha.nome);
  if (!nome) return null;
  const avisos: string[] = [];
  const documento = digitosLegado(linha.documento);
  if (documento && documento.length !== 11 && documento.length !== 14) {
    avisos.push('DOCUMENTO_FORA_DO_PADRAO');
  }
  const ufTexto = textoLegado(linha.uf)?.toUpperCase() ?? null;
  const uf = ufTexto && UF.test(ufTexto) ? ufTexto : null;
  if (ufTexto && !uf) avisos.push('UF_INVALIDA');
  return {
    dados: {
      nome,
      nomeFantasia: textoLegado(linha.nome_fantasia),
      documento,
      email: textoLegado(linha.email)?.toLowerCase() ?? null,
      contato: textoLegado(linha.contato),
      telefone: digitosLegado(linha.telefone),
      celular: digitosLegado(linha.celular),
      cep: digitosLegado(linha.cep),
      logradouro: textoLegado(linha.logradouro) ?? textoLegado(linha.endereco),
      numero: textoLegado(linha.numero),
      complemento: textoLegado(linha.complemento),
      bairro: textoLegado(linha.bairro),
      cidade: textoLegado(linha.cidade),
      uf,
      observacoes: textoLegado(linha.observacoes),
      ativo: linha.ativo !== false,
      ...datasOriginais(linha.created_at, linha.updated_at),
    },
    avisos,
  };
}

// Produtos (#302)

export interface ProdutoLegadoLinha {
  id: number;
  categoria_id: number | null;
  nome: Texto;
  descricao: Texto;
  codigo_barras: Texto;
  sku: Texto;
  tipo: Texto;
  preco_custo: Texto;
  preco_venda: Texto;
  estoque_minimo: Texto;
  estoque_atual: Texto;
  controla_estoque: boolean | null;
  ncm: Texto;
  tem_foto: boolean | null;
  ativo: boolean | null;
  codigo_fornecedor: Texto;
  marca: Texto;
  created_at: Texto;
  updated_at: Texto;
}

const TIPO_PRODUTO: Readonly<Record<string, string>> = {
  produto: 'PRODUTO',
  revenda: 'REVENDA',
  uso_consumo: 'USO_CONSUMO',
  servico: 'SERVICO',
};

export interface ProdutoMontado {
  dados: Record<string, unknown>;
  avisos: string[];
}

/**
 * `produtos` → `Produto` (sem `categoriaId`, que a carga resolve). A margem de lucro não migra
 * (#302: é calculada). O saldo (`estoqueAtual`) é o `estoque_atual` do legado, fonte da verdade
 * do saldo (#304); o histórico de movimentações vem com o domínio de estoque.
 */
export function montarProdutoLegado(linha: ProdutoLegadoLinha): ProdutoMontado | null {
  const nome = textoLegado(linha.nome);
  if (!nome) return null;
  const tipo = TIPO_PRODUTO[(linha.tipo ?? '').trim().toLowerCase()];
  if (!tipo) throw new Error(`Tipo de produto do legado sem de-para: ${linha.tipo}`);
  const avisos: string[] = [];
  if (linha.tem_foto) avisos.push('FOTO_NAO_MIGRADA');
  return {
    dados: {
      nome,
      tipo,
      marca: textoLegado(linha.marca),
      codigoBarras: textoLegado(linha.codigo_barras),
      sku: textoLegado(linha.sku),
      codigoFornecedor: textoLegado(linha.codigo_fornecedor),
      precoCusto: decimalLegado(linha.preco_custo),
      precoVenda: decimalLegado(linha.preco_venda) ?? 0,
      estoqueMinimo: decimalLegado(linha.estoque_minimo) ?? 0,
      estoqueAtual: decimalLegado(linha.estoque_atual) ?? 0,
      controlaEstoque: linha.controla_estoque !== false,
      ncm: textoLegado(linha.ncm),
      descricao: textoLegado(linha.descricao),
      ativo: linha.ativo !== false,
      ...datasOriginais(linha.created_at, linha.updated_at),
    },
    avisos,
  };
}

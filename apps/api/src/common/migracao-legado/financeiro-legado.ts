import { dataOuNula, digitosLegado, textoLegado } from './cadastros-legado';
import { datasOriginais, decimalLegado } from './catalogos-legado';
import { converterDataLegado, converterTimestampLegado } from './datas-legado';

/**
 * De-paras puros do domínio `financeiro` da migração (#178): plano de contas (#306), contas
 * bancárias (#310), cargos e funcionários (beneficiários do contas a pagar), contas a receber
 * (#307), contas a pagar (#308) e receitas de profissionais (#313). A carga
 * (`carga-financeiro.ts`) resolve as FKs.
 */

type Texto = string | null | undefined;

// Plano de contas (#306)

export interface PlanoContaLegadoLinha {
  id: number;
  pai_id: number | null;
  codigo: Texto;
  nome: Texto;
  tipo: Texto;
  natureza: Texto;
  nivel: number | null;
  ativo: boolean | null;
  created_at: Texto;
  updated_at: Texto;
}

const TIPOS_PLANO: Readonly<Record<string, string>> = {
  D: 'DESPESA',
  R: 'RECEITA',
  A: 'ATIVO',
  P: 'PASSIVO',
  C: 'CUSTO',
  X: 'APURACAO',
};

/** `null` sem código, nome ou com tipo desconhecido. `pessoal` não migra (todas `false`, #306). */
export function montarPlanoContaLegado(
  linha: PlanoContaLegadoLinha,
): { codigo: string; dados: Record<string, unknown> } | null {
  const codigo = textoLegado(linha.codigo);
  const nome = textoLegado(linha.nome);
  const tipo = TIPOS_PLANO[(linha.tipo ?? '').trim().toUpperCase()];
  if (!codigo || !nome || !tipo) return null;
  const natureza = (linha.natureza ?? '').trim().toLowerCase();
  return {
    codigo,
    dados: {
      codigo,
      nome,
      tipo,
      natureza: natureza === 'devedora' ? 'DEVEDORA' : natureza === 'credora' ? 'CREDORA' : null,
      nivel: linha.nivel ?? 1,
      ativo: linha.ativo !== false,
      ...datasOriginais(linha.created_at, linha.updated_at),
    },
  };
}

// Contas bancárias (#310)

export interface ContaBancariaLegadoLinha {
  id: number;
  nome: Texto;
  banco: Texto;
  agencia: Texto;
  conta: Texto;
  tipo: Texto;
  saldo_atual: Texto;
  ativo: boolean | null;
  created_at: Texto;
  updated_at: Texto;
}

const TIPOS_CONTA_BANCARIA = new Set(['CAIXA', 'CORRENTE', 'POUPANCA', 'INVESTIMENTO']);

/**
 * Conta sem o saldo: o saldo de abertura (decisão da #310 e do dev na #178) é calculado pela
 * carga, para o saldo da conta no novo bater com o `saldo_atual` do legado.
 */
export function montarContaBancariaLegado(
  linha: ContaBancariaLegadoLinha,
): { nome: string; dados: Record<string, unknown> } | null {
  const nome = textoLegado(linha.nome);
  if (!nome) return null;
  const tipo = (linha.tipo ?? '').normalize('NFD').replaceAll(/[̀-ͯ]/g, '').trim().toUpperCase();
  return {
    nome,
    dados: {
      nome,
      tipo: TIPOS_CONTA_BANCARIA.has(tipo) ? tipo : 'CORRENTE',
      banco: textoLegado(linha.banco),
      agencia: textoLegado(linha.agencia),
      conta: textoLegado(linha.conta),
      ativo: linha.ativo !== false,
      ...datasOriginais(linha.created_at, linha.updated_at),
    },
  };
}

/**
 * Saldo de abertura que faz o saldo da conta no novo (saldo inicial + recebimentos − pagamentos
 * desde a data do saldo inicial, #46) igualar o `saldo_atual` do legado. Em centavos, sem erro
 * de ponto flutuante.
 */
export function saldoDeAbertura(saldoAtual: number, recebido: number, pago: number): number {
  const centavos = (valor: number) => Math.round(valor * 100);
  return (centavos(saldoAtual) - centavos(recebido) + centavos(pago)) / 100;
}

// Cargos e funcionários (beneficiários do contas a pagar)

export interface CargoLegadoLinha {
  id: number;
  nome: Texto;
  descricao: Texto;
  departamento: Texto;
  salario_base: Texto;
  created_at: Texto;
  updated_at: Texto;
}

export function montarCargoLegado(
  linha: CargoLegadoLinha,
): { nome: string; dados: Record<string, unknown> } | null {
  const nome = textoLegado(linha.nome);
  if (!nome) return null;
  return {
    nome,
    dados: {
      nome,
      descricao: textoLegado(linha.descricao),
      departamento: textoLegado(linha.departamento),
      salarioBase: decimalLegado(linha.salario_base),
      ...datasOriginais(linha.created_at, linha.updated_at),
    },
  };
}

export interface FuncionarioLegadoLinha {
  id: number;
  cargo_id: number | null;
  nome: Texto;
  cpf: Texto;
  rg: Texto;
  data_nascimento: Texto;
  data_admissao: Texto;
  data_demissao: Texto;
  telefone: Texto;
  email: Texto;
  endereco: Texto;
  salario: Texto;
  tipo_contrato: Texto;
  carga_horaria: number | null;
  pis: Texto;
  ctps: Texto;
  banco: Texto;
  agencia: Texto;
  conta: Texto;
  observacoes: Texto;
  ativo: boolean | null;
  created_at: Texto;
  updated_at: Texto;
}

const TIPOS_CONTRATO = new Set(['CLT', 'PJ', 'ESTAGIO', 'TEMPORARIO', 'AUTONOMO']);

/** Funcionário sem o cargo (a carga resolve). `null` sem nome. Datas inválidas viram aviso. */
export function montarFuncionarioLegado(
  linha: FuncionarioLegadoLinha,
): { dados: Record<string, unknown>; avisos: string[] } | null {
  const nome = textoLegado(linha.nome);
  if (!nome) return null;
  const avisos: string[] = [];
  const tipoContrato = (linha.tipo_contrato ?? '')
    .normalize('NFD')
    .replaceAll(/[̀-ͯ]/g, '')
    .trim()
    .toUpperCase();
  if (tipoContrato && !TIPOS_CONTRATO.has(tipoContrato)) avisos.push('TIPO_CONTRATO_DESCONHECIDO');
  return {
    avisos,
    dados: {
      nome,
      cpf: digitosLegado(linha.cpf),
      rg: textoLegado(linha.rg),
      dataNascimento: dataOuNula(linha.data_nascimento, 'DATA_NASCIMENTO', avisos),
      dataAdmissao: dataOuNula(linha.data_admissao, 'DATA_ADMISSAO', avisos),
      dataDemissao: dataOuNula(linha.data_demissao, 'DATA_DEMISSAO', avisos),
      telefone: digitosLegado(linha.telefone),
      email: textoLegado(linha.email)?.toLowerCase() ?? null,
      endereco: textoLegado(linha.endereco),
      salario: decimalLegado(linha.salario),
      tipoContrato: TIPOS_CONTRATO.has(tipoContrato) ? tipoContrato : null,
      cargaHoraria: linha.carga_horaria,
      pis: digitosLegado(linha.pis),
      ctps: textoLegado(linha.ctps),
      banco: textoLegado(linha.banco),
      agencia: textoLegado(linha.agencia),
      conta: textoLegado(linha.conta),
      observacoes: linha.observacoes?.trim() || null,
      ativo: linha.ativo !== false,
      ...datasOriginais(linha.created_at, linha.updated_at),
    },
  };
}

// Títulos (#307, #308, #313)

/**
 * Data de título. O ano com dois dígitos (ex.: `0026-10-15`, erro de digitação do legado) vira
 * 20xx, com aviso (decisão do dev na #178).
 */
export function dataTituloLegado(valor: string, avisos: string[], campo: string): Date {
  const ano = /^00(\d{2})-/.exec(valor);
  if (ano) {
    avisos.push(`${campo}_ANO_CORRIGIDO`);
    return converterDataLegado(`20${ano[1]}${valor.slice(4)}`);
  }
  return converterDataLegado(valor);
}

/** Competência `AAAA-MM` da cobrança do contrato: o mês do vencimento (decisão do dev na #178). */
export function competenciaDoVencimento(vencimento: Date): string {
  return vencimento.toISOString().slice(0, 7);
}

/** Parcela do legado: `0`/vazio não é parcela; o total é pelo menos 1. */
function parcelas(parcela: number | null, total: number | null) {
  return {
    numeroParcela: parcela && parcela > 0 ? parcela : null,
    totalParcelas: Math.max(total ?? 1, 1),
  };
}

const STATUS_RECEBER: Readonly<Record<string, string>> = {
  pendente: 'PENDENTE',
  recebido: 'RECEBIDO',
  cancelado: 'CANCELADO',
};

export interface ContaReceberLegadoLinha {
  id: number;
  cliente_id: number | null;
  plano_conta_id: number | null;
  conta_bancaria_id: number | null;
  contrato_sala_id: number | null;
  usuario_pagamento_id: number | null;
  plano_conta_juros_id: number | null;
  descricao: Texto;
  valor: Texto;
  valor_recebido: Texto;
  data_emissao: string;
  data_vencimento: string;
  data_recebimento: string | null;
  forma_pagamento: Texto;
  documento: Texto;
  parcela: number | null;
  total_parcelas: number | null;
  status: Texto;
  observacoes: Texto;
  juros: Texto;
  desconto_pgto: Texto;
  grupo_parcela: string | null;
  created_at: Texto;
  updated_at: Texto;
}

export interface TituloMontado {
  /** Campos do título, sem as FKs (a carga resolve). */
  dados: Record<string, unknown>;
  /** Baixa única do título (decisão do dev na #178), quando ele foi pago/recebido. */
  baixa: Record<string, unknown> | null;
  avisos: string[];
}

/**
 * Título de contas a receber (#307). `null` com status desconhecido. Recebido gera uma baixa com o
 * valor recebido, a data, os juros e o desconto do próprio título: as movimentações do legado não
 * viram baixa (decisão do dev na #178).
 */
export function montarContaReceberLegado(linha: ContaReceberLegadoLinha): TituloMontado | null {
  const status = STATUS_RECEBER[(linha.status ?? '').trim().toLowerCase()];
  if (!status) return null;
  const avisos: string[] = [];
  const dataVencimento = dataTituloLegado(linha.data_vencimento, avisos, 'VENCIMENTO');
  const dataRecebimento =
    status === 'RECEBIDO' && linha.data_recebimento
      ? dataTituloLegado(linha.data_recebimento, avisos, 'RECEBIMENTO')
      : null;
  if (linha.plano_conta_juros_id != null) avisos.push('PLANO_DE_CONTAS_DOS_JUROS_NAO_MIGRADO');
  const valor = decimalLegado(linha.valor) ?? 0;
  return {
    avisos,
    dados: {
      descricao: textoLegado(linha.descricao) ?? 'Título do legado',
      valor,
      dataVencimento,
      dataEmissao: dataTituloLegado(linha.data_emissao, avisos, 'EMISSAO'),
      documento: textoLegado(linha.documento),
      ...parcelas(linha.parcela, linha.total_parcelas),
      grupoParcelaId: linha.grupo_parcela,
      status,
      dataRecebimento,
      observacoes: linha.observacoes?.trim() || null,
      ...datasOriginais(linha.created_at, linha.updated_at),
    },
    baixa: dataRecebimento
      ? {
          dataRecebimento,
          valorRecebido: decimalLegado(linha.valor_recebido) ?? valor,
          juros: decimalLegado(linha.juros) ?? 0,
          desconto: decimalLegado(linha.desconto_pgto) ?? 0,
          documento: textoLegado(linha.documento),
          ...(linha.updated_at ? { createdAt: converterTimestampLegado(linha.updated_at) } : {}),
        }
      : null,
  };
}

export interface ContaPagarLegadoLinha {
  id: number;
  fornecedor_id: number | null;
  funcionario_id: number | null;
  plano_conta_id: number | null;
  conta_bancaria_id: number | null;
  plano_conta_juros_id: number | null;
  descricao: Texto;
  valor: Texto;
  valor_pago: Texto;
  data_emissao: string;
  data_vencimento: string;
  data_pagamento: string | null;
  forma_pagamento: Texto;
  documento: Texto;
  parcela: number | null;
  total_parcelas: number | null;
  status: Texto;
  observacoes: Texto;
  comprovante_url: Texto;
  juros: Texto;
  desconto_pgto: Texto;
  grupo_parcela: string | null;
  created_at: Texto;
  updated_at: Texto;
}

const STATUS_PAGAR: Readonly<Record<string, string>> = {
  pendente: 'PENDENTE',
  pago: 'PAGO',
  cancelado: 'CANCELADO',
};

/**
 * Título de contas a pagar (#308). Entra aprovado (o legado não tem aprovação; decisão do dev na
 * #178). Pago gera uma baixa com os valores do título; a diferença entre o valor pago e o valor
 * com juros e desconto fica como divergência. O comprovante (arquivo fora do backup) fica como
 * caminho nas observações da baixa, com aviso.
 */
export function montarContaPagarLegado(linha: ContaPagarLegadoLinha): TituloMontado | null {
  const status = STATUS_PAGAR[(linha.status ?? '').trim().toLowerCase()];
  if (!status) return null;
  const avisos: string[] = [];
  const dataVencimento = dataTituloLegado(linha.data_vencimento, avisos, 'VENCIMENTO');
  const dataPagamento =
    status === 'PAGO' && linha.data_pagamento
      ? dataTituloLegado(linha.data_pagamento, avisos, 'PAGAMENTO')
      : null;
  if (linha.plano_conta_juros_id != null) avisos.push('PLANO_DE_CONTAS_DOS_JUROS_NAO_MIGRADO');
  const comprovante = textoLegado(linha.comprovante_url);
  if (comprovante) avisos.push('COMPROVANTE_NAO_MIGRADO');
  const datas = datasOriginais(linha.created_at, linha.updated_at);
  const valor = decimalLegado(linha.valor) ?? 0;
  const juros = decimalLegado(linha.juros) ?? 0;
  const desconto = decimalLegado(linha.desconto_pgto) ?? 0;
  const valorPago = decimalLegado(linha.valor_pago) ?? valor;
  const divergencia = Math.round((valorPago - (valor + juros - desconto)) * 100) / 100;
  return {
    avisos,
    dados: {
      descricao: textoLegado(linha.descricao) ?? 'Título do legado',
      valor,
      dataVencimento,
      dataEmissao: dataTituloLegado(linha.data_emissao, avisos, 'EMISSAO'),
      documento: textoLegado(linha.documento),
      ...parcelas(linha.parcela, linha.total_parcelas),
      grupoParcelaId: linha.grupo_parcela,
      status,
      aprovacao: 'APROVADA',
      aprovadoEm: datas.createdAt ?? null,
      observacoes: linha.observacoes?.trim() || null,
      ...datas,
    },
    baixa: dataPagamento
      ? {
          dataPagamento,
          valorPago,
          juros,
          desconto,
          documento: textoLegado(linha.documento),
          observacoes: comprovante ? `Comprovante no sistema anterior: ${comprovante}` : null,
          divergencia: divergencia === 0 ? null : divergencia,
          justificativaDivergencia: divergencia === 0 ? null : 'Valor pago no sistema anterior',
          ...(linha.updated_at ? { createdAt: converterTimestampLegado(linha.updated_at) } : {}),
        }
      : null,
  };
}

export interface ReceitaProfissionalLegadoLinha {
  id: number;
  profissional_id: number;
  cliente_id: number | null;
  agendamento_id: number | null;
  plano_conta_id: number | null;
  usuario_pagamento_id: number | null;
  descricao: Texto;
  valor: Texto;
  valor_recebido: Texto;
  data_emissao: string;
  data_vencimento: string;
  data_recebimento: string | null;
  forma_pagamento: Texto;
  parcela: number | null;
  total_parcelas: number | null;
  status: Texto;
  observacoes: Texto;
  comprovante_url: Texto;
  created_at: Texto;
  updated_at: Texto;
}

/** Só vira link o caminho `http(s)` ou que começa com `/` (#313). */
function comprovanteLink(valor: Texto): string | null {
  const url = textoLegado(valor);
  return url && (/^https?:\/\//i.test(url) || url.startsWith('/')) ? url : null;
}

/**
 * Receita de profissional (#313): `ContaReceber` com profissional, sem baixa (a tela de receitas
 * usa o próprio título). Estornado vira `ESTORNADO`, com a data da última alteração e o motivo
 * das observações. `null` com status desconhecido.
 */
export function montarReceitaProfissionalLegado(
  linha: ReceitaProfissionalLegadoLinha,
): { dados: Record<string, unknown>; avisos: string[] } | null {
  const status = (linha.status ?? '').trim().toLowerCase();
  if (status !== 'recebido' && status !== 'estornado') return null;
  const avisos: string[] = [];
  const estornado = status === 'estornado';
  const observacoes = linha.observacoes?.trim() || null;
  return {
    avisos,
    dados: {
      descricao: textoLegado(linha.descricao) ?? 'Receita do legado',
      valor: decimalLegado(linha.valor_recebido) ?? decimalLegado(linha.valor) ?? 0,
      dataEmissao: dataTituloLegado(linha.data_emissao, avisos, 'EMISSAO'),
      dataVencimento: dataTituloLegado(linha.data_vencimento, avisos, 'VENCIMENTO'),
      dataRecebimento: linha.data_recebimento
        ? dataTituloLegado(linha.data_recebimento, avisos, 'RECEBIMENTO')
        : null,
      ...parcelas(linha.parcela, linha.total_parcelas),
      status: estornado ? 'ESTORNADO' : 'RECEBIDO',
      estornadoEm:
        estornado && linha.updated_at ? converterTimestampLegado(linha.updated_at) : null,
      motivoEstorno: estornado ? observacoes : null,
      observacoes: estornado ? null : observacoes,
      comprovanteUrl: comprovanteLink(linha.comprovante_url),
      ...datasOriginais(linha.created_at, linha.updated_at),
    },
  };
}

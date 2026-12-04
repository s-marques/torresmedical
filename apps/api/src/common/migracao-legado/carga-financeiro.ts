import type { OpcoesCarga } from './carga-cadastros';
import type { ContextoMigracao } from './contexto-migracao';
import { contarNoLegado, type FonteLegado } from './fonte-legado';
import {
  competenciaDoVencimento,
  montarCargoLegado,
  montarContaBancariaLegado,
  montarContaPagarLegado,
  montarContaReceberLegado,
  montarFuncionarioLegado,
  montarPlanoContaLegado,
  montarReceitaProfissionalLegado,
  saldoDeAbertura,
  type CargoLegadoLinha,
  type ContaBancariaLegadoLinha,
  type ContaPagarLegadoLinha,
  type ContaReceberLegadoLinha,
  type FuncionarioLegadoLinha,
  type PlanoContaLegadoLinha,
  type ReceitaProfissionalLegadoLinha,
} from './financeiro-legado';
import type { EntidadeLegado } from './plano-de-carga';

/**
 * Domínio `financeiro` da migração (#178): plano de contas (#306), contas bancárias com o saldo
 * de abertura (#310), cargos e funcionários (beneficiários do contas a pagar), contas a receber
 * (#307) com a baixa e a cobrança do contrato, contas a pagar (#308) com a baixa e as receitas de
 * profissionais (#313). Pré-requisitos: `cadastros`, `catalogos`, `agenda` e `gestao-profissionais`.
 *
 * Decisões do dev na #178: uma baixa por título pago/recebido, com os valores do próprio título (as
 * movimentações do legado não viram baixa); o saldo de abertura de cada conta faz o saldo bater
 * com o `saldo_atual` do legado; títulos a pagar entram aprovados; a competência da cobrança do
 * contrato é o mês do vencimento.
 *
 * As entidades com ":" (`receber:baixas`, `receber:cobrancas`, `pagar:baixas`) usam o id do título.
 */
export const ENTIDADES_FINANCEIRO: readonly EntidadeLegado[] = [
  { nome: 'plano_contas', modelo: 'planoConta' },
  { nome: 'contas_bancarias', modelo: 'contaBancaria' },
  { nome: 'cargos', modelo: 'cargo' },
  { nome: 'funcionarios', modelo: 'funcionario', dependeDe: ['cargos'] },
  { nome: 'receber', modelo: 'contaReceber', dependeDe: ['plano_contas', 'contas_bancarias'] },
  { nome: 'receber:baixas', modelo: 'contaReceberBaixa', dependeDe: ['receber'] },
  { nome: 'receber:cobrancas', modelo: 'contratoSalaCobranca', dependeDe: ['receber'] },
  {
    nome: 'pagar',
    modelo: 'contaPagar',
    dependeDe: ['plano_contas', 'contas_bancarias', 'funcionarios'],
  },
  { nome: 'pagar:baixas', modelo: 'contaPagarBaixa', dependeDe: ['pagar'] },
  { nome: 'receber_profissionais', modelo: 'contaReceber', dependeDe: ['plano_contas'] },
];

export const MOTIVOS_RECUSA_FINANCEIRO = {
  semNome: 'SEM_NOME',
  dadosInvalidos: 'CODIGO_NOME_OU_TIPO_INVALIDO',
  statusDesconhecido: 'STATUS_DESCONHECIDO',
  pacienteNaoMigrado: 'PACIENTE_NAO_MIGRADO',
  profissionalNaoMigrado: 'PROFISSIONAL_NAO_MIGRADO',
  tituloNaoMigrado: 'TITULO_NAO_MIGRADO',
  semData: 'SEM_DATA_DE_BAIXA',
  contratoNaoMigrado: 'CONTRATO_NAO_MIGRADO',
  /** Outro título do mesmo contrato já é a cobrança do mês: este migra como título avulso. */
  competenciaJaCobrada: 'COMPETENCIA_JA_COBRADA',
} as const;

const CONTAGENS: Readonly<Record<string, string>> = {
  plano_contas: 'select count(*)::text as total from plano_contas where tenant_id = $1',
  contas_bancarias: 'select count(*)::text as total from contas_bancarias where tenant_id = $1',
  cargos: 'select count(*)::text as total from cargos where tenant_id = $1',
  funcionarios: 'select count(*)::text as total from funcionarios where tenant_id = $1',
  receber: 'select count(*)::text as total from receber where tenant_id = $1',
  'receber:baixas': `select count(*)::text as total from receber
     where tenant_id = $1 and status = 'recebido'`,
  'receber:cobrancas': `select count(*)::text as total from receber
     where tenant_id = $1 and contrato_sala_id is not null and status <> 'cancelado'`,
  pagar: 'select count(*)::text as total from pagar where tenant_id = $1',
  'pagar:baixas': `select count(*)::text as total from pagar
     where tenant_id = $1 and status = 'pago'`,
  receber_profissionais:
    'select count(*)::text as total from receber_profissionais where tenant_id = $1',
};

const SEM_EXCLUIDOS = { deletedAt: null };

type Finalidade = 'RECEBER' | 'PAGAR';

export function contagensFinanceiro(
  fonte: FonteLegado,
  { tenantId }: OpcoesCarga,
): Promise<Record<string, number>> {
  return contarNoLegado(fonte, tenantId, CONTAGENS);
}

export async function carregarFinanceiro(
  ctx: ContextoMigracao,
  fonte: FonteLegado,
  opcoes: OpcoesCarga,
): Promise<void> {
  await ctx.exigirDominio('cadastros', ['clientes', 'profissionais', 'usuarios']);
  await ctx.exigirDominio('catalogos', ['formas_pgto', 'fornecedores']);
  await ctx.exigirDominio('agenda', ['agendamentos']);
  await ctx.exigirDominio('gestao-profissionais', ['contratos_sala']);
  const formas = new FormasPorTexto(ctx);
  await carregarPlanoContas(ctx, fonte, opcoes);
  const contas = await carregarContasBancarias(ctx, fonte, opcoes);
  await carregarFuncionarios(ctx, fonte, opcoes);
  await carregarReceber(ctx, fonte, opcoes, formas);
  await carregarPagar(ctx, fonte, opcoes, formas);
  await carregarReceitasProfissionais(ctx, fonte, opcoes, formas);
  await conferirSaldos(ctx, contas);
}

/**
 * Forma de pagamento pelo texto gravado no título do legado, com a mesma finalidade. "Permuta"
 * (qualquer grafia) é a forma de sistema PERMUTA; "Transferência" e "Transferência Bancária" são a
 * mesma forma (#313).
 */
export class FormasPorTexto {
  private readonly cache = new Map<string, string | null>();

  constructor(private readonly ctx: ContextoMigracao) {}

  async id(texto: string | null | undefined, finalidade: Finalidade): Promise<string | null> {
    const nome = texto?.trim();
    if (!nome) return null;
    const chave = `${finalidade}|${nome.toLowerCase()}`;
    if (!this.cache.has(chave)) this.cache.set(chave, await this.buscar(nome, finalidade));
    return this.cache.get(chave)!;
  }

  private async buscar(nome: string, finalidade: Finalidade): Promise<string | null> {
    const prisma = this.ctx.prisma;
    if (nome.toLowerCase() === 'permuta') {
      const permuta = await prisma.formaPagamento.findFirst({
        where: { tipo: 'PERMUTA', sistema: true, finalidade, ...SEM_EXCLUIDOS },
        select: { id: true },
        orderBy: { createdAt: 'asc' },
      });
      if (permuta) return permuta.id;
    }
    const transferencia = ['transferência', 'transferência bancária'].includes(nome.toLowerCase());
    const nomes = transferencia ? [nome, 'Transferência', 'Transferência Bancária'] : [nome];
    for (const candidato of nomes) {
      const forma = await prisma.formaPagamento.findFirst({
        where: { nome: { equals: candidato, mode: 'insensitive' }, finalidade, ...SEM_EXCLUIDOS },
        select: { id: true },
        orderBy: { createdAt: 'asc' },
      });
      if (forma) return forma.id;
    }
    return null;
  }
}

/** FK opcional do próprio domínio ou de outro: sem de-para, fica vazia e o relatório avisa. */
async function opcional(
  ctx: ContextoMigracao,
  origem: { entidade: string; legadoId: number },
  destino: string,
  legadoId: number | null,
  aviso: string,
): Promise<string | null> {
  if (legadoId == null) return null;
  const id = await ctx.idDeOutroDominio(destino, legadoId);
  if (!id) ctx.avisar(origem.entidade, origem.legadoId, aviso);
  return id;
}

export async function carregarPlanoContas(
  ctx: ContextoMigracao,
  fonte: FonteLegado,
  { tenantId }: OpcoesCarga,
): Promise<void> {
  // Pais antes das filhas.
  const linhas = await fonte.consultar<PlanoContaLegadoLinha>(
    `select id, pai_id, codigo, nome, tipo, natureza, nivel, ativo, created_at, updated_at
       from plano_contas where tenant_id = $1 order by nivel, id`,
    [tenantId],
  );
  for (const linha of linhas) {
    const plano = montarPlanoContaLegado(linha);
    if (!plano) {
      ctx.recusar('plano_contas', linha.id, MOTIVOS_RECUSA_FINANCEIRO.dadosInvalidos);
      continue;
    }
    // Conta com o mesmo código já cadastrada no novo: só vincula (o código é único).
    const existente = await ctx.vinculoExistente('plano_contas', linha.id, async () => {
      const mesmoCodigo = await ctx.prisma.planoConta.findUnique({
        where: { codigo: plano.codigo },
        select: { id: true },
      });
      return mesmoCodigo?.id ?? null;
    });
    if (existente) {
      await ctx.vincular('plano_contas', linha.id, existente);
      continue;
    }
    await ctx.upsertPorLegadoId('plano_contas', linha.id, {
      ...plano.dados,
      contaPaiId: await opcional(
        ctx,
        { entidade: 'plano_contas', legadoId: linha.id },
        'plano_contas',
        linha.pai_id,
        'CONTA_PAI_NAO_MIGRADA',
      ),
    });
  }
}

interface ContaMigrada {
  legadoId: number;
  novoId: string;
  saldoAtual: number;
}

/**
 * Contas bancárias com o saldo de abertura: `saldo_atual` do legado menos o efeito das baixas que
 * esta carga grava (um título recebido ou pago por baixa). A data do saldo inicial é a da primeira
 * baixa da conta, para o saldo do novo (#46) contar todas. Fica não confirmado até a clínica
 * informar o saldo real (#310). A conta que já existia no novo só é vinculada, sem ajuste.
 */
export async function carregarContasBancarias(
  ctx: ContextoMigracao,
  fonte: FonteLegado,
  { tenantId }: OpcoesCarga,
): Promise<ContaMigrada[]> {
  const linhas = await fonte.consultar<
    ContaBancariaLegadoLinha & { data_saldo_inicial: string | null }
  >(
    `select id, nome, banco, agencia, conta, tipo, saldo_atual::text as saldo_atual, ativo,
            data_saldo_inicial, created_at, updated_at
       from contas_bancarias where tenant_id = $1 order by id`,
    [tenantId],
  );
  const efeitos = await fonte.consultar<{
    conta_bancaria_id: number;
    recebido: string;
    pago: string;
    primeira: string | null;
  }>(
    `select conta_bancaria_id, sum(recebido)::text as recebido, sum(pago)::text as pago,
            min(data)::text as primeira
       from (select conta_bancaria_id, coalesce(valor_recebido, valor) as recebido, 0 as pago,
                    data_recebimento as data
               from receber
              where tenant_id = $1 and status = 'recebido' and conta_bancaria_id is not null
                and data_recebimento is not null
             union all
             select conta_bancaria_id, 0, coalesce(valor_pago, valor), data_pagamento
               from pagar
              where tenant_id = $1 and status = 'pago' and conta_bancaria_id is not null
                and data_pagamento is not null) baixas
      group by conta_bancaria_id`,
    [tenantId],
  );
  const efeitoPorConta = new Map(efeitos.map((e) => [e.conta_bancaria_id, e]));
  const migradas: ContaMigrada[] = [];
  for (const linha of linhas) {
    const conta = montarContaBancariaLegado(linha);
    if (!conta) {
      ctx.recusar('contas_bancarias', linha.id, MOTIVOS_RECUSA_FINANCEIRO.semNome);
      continue;
    }
    const existente = await ctx.vinculoExistente('contas_bancarias', linha.id, async () => {
      const mesmoNome = await ctx.prisma.contaBancaria.findFirst({
        where: { nome: { equals: conta.nome, mode: 'insensitive' }, ...SEM_EXCLUIDOS },
        select: { id: true },
        orderBy: { createdAt: 'asc' },
      });
      return mesmoNome?.id ?? null;
    });
    if (existente) {
      await ctx.vincular('contas_bancarias', linha.id, existente);
      ctx.avisar('contas_bancarias', linha.id, 'SALDO_NAO_AJUSTADO_CONTA_JA_EXISTENTE');
      continue;
    }
    const efeito = efeitoPorConta.get(linha.id);
    const saldoAtual = Number(linha.saldo_atual ?? 0);
    const dataSaldo = efeito?.primeira ?? linha.data_saldo_inicial;
    const { novoId } = await ctx.upsertPorLegadoId('contas_bancarias', linha.id, {
      ...conta.dados,
      saldoInicial: saldoDeAbertura(
        saldoAtual,
        Number(efeito?.recebido ?? 0),
        Number(efeito?.pago ?? 0),
      ),
      dataSaldoInicial: dataSaldo ? new Date(`${dataSaldo.slice(0, 10)}T00:00:00.000Z`) : null,
      saldoInicialConfirmado: false,
    });
    migradas.push({ legadoId: linha.id, novoId, saldoAtual });
  }
  return migradas;
}

export async function carregarFuncionarios(
  ctx: ContextoMigracao,
  fonte: FonteLegado,
  { tenantId }: OpcoesCarga,
): Promise<void> {
  const cargos = await fonte.consultar<CargoLegadoLinha>(
    `select id, nome, descricao, departamento, salario_base::text as salario_base, created_at,
            updated_at
       from cargos where tenant_id = $1 order by id`,
    [tenantId],
  );
  for (const linha of cargos) {
    const cargo = montarCargoLegado(linha);
    if (!cargo) {
      ctx.recusar('cargos', linha.id, MOTIVOS_RECUSA_FINANCEIRO.semNome);
      continue;
    }
    const existente = await ctx.vinculoExistente('cargos', linha.id, async () => {
      const mesmoNome = await ctx.prisma.cargo.findFirst({
        where: { nome: { equals: cargo.nome, mode: 'insensitive' }, ...SEM_EXCLUIDOS },
        select: { id: true },
        orderBy: { createdAt: 'asc' },
      });
      return mesmoNome?.id ?? null;
    });
    if (existente) await ctx.vincular('cargos', linha.id, existente);
    else await ctx.upsertPorLegadoId('cargos', linha.id, cargo.dados);
  }

  const funcionarios = await fonte.consultar<FuncionarioLegadoLinha>(
    `select id, cargo_id, nome, cpf, rg, data_nascimento::text as data_nascimento,
            data_admissao::text as data_admissao, data_demissao::text as data_demissao, telefone,
            email, endereco, salario::text as salario, tipo_contrato, carga_horaria, pis, ctps,
            banco, agencia, conta, observacoes, ativo, created_at, updated_at
       from funcionarios where tenant_id = $1 order by id`,
    [tenantId],
  );
  for (const linha of funcionarios) {
    const funcionario = montarFuncionarioLegado(linha);
    if (!funcionario) {
      ctx.recusar('funcionarios', linha.id, MOTIVOS_RECUSA_FINANCEIRO.semNome);
      continue;
    }
    // Funcionário com o mesmo CPF já cadastrado no novo: só vincula.
    const cpf = funcionario.dados.cpf as string | null;
    const existente = await ctx.vinculoExistente('funcionarios', linha.id, async () => {
      if (!cpf) return null;
      const mesmoCpf = await ctx.prisma.funcionario.findFirst({
        where: { cpf, ...SEM_EXCLUIDOS },
        select: { id: true },
        orderBy: { createdAt: 'asc' },
      });
      return mesmoCpf?.id ?? null;
    });
    if (existente) {
      await ctx.vincular('funcionarios', linha.id, existente);
      continue;
    }
    await ctx.upsertPorLegadoId('funcionarios', linha.id, {
      ...funcionario.dados,
      cargoId: await opcional(
        ctx,
        { entidade: 'funcionarios', legadoId: linha.id },
        'cargos',
        linha.cargo_id,
        'CARGO_NAO_MIGRADO',
      ),
    });
    for (const aviso of funcionario.avisos) ctx.avisar('funcionarios', linha.id, aviso);
  }
}

export async function carregarReceber(
  ctx: ContextoMigracao,
  fonte: FonteLegado,
  { tenantId }: OpcoesCarga,
  formas: FormasPorTexto,
): Promise<void> {
  const linhas = await fonte.consultar<ContaReceberLegadoLinha>(
    `select id, cliente_id, plano_conta_id, conta_bancaria_id, contrato_sala_id,
            usuario_pagamento_id, plano_conta_juros_id, descricao, valor::text as valor,
            valor_recebido::text as valor_recebido, data_emissao::text as data_emissao,
            data_vencimento::text as data_vencimento, data_recebimento::text as data_recebimento,
            forma_pagamento, documento, parcela, total_parcelas, status, observacoes,
            juros::text as juros, desconto_pgto::text as desconto_pgto,
            grupo_parcela::text as grupo_parcela, created_at, updated_at
       from receber where tenant_id = $1 order by id`,
    [tenantId],
  );
  // Primeiro título de cada contrato e mês: é a cobrança da competência (#169).
  const cobrancas = new Set<string>();
  for (const linha of linhas) {
    const recebido = (linha.status ?? '').trim().toLowerCase() === 'recebido';
    const cobravel =
      linha.contrato_sala_id != null && (linha.status ?? '').trim().toLowerCase() !== 'cancelado';
    const recusarTudo = (motivo: string) => {
      ctx.recusar('receber', linha.id, motivo);
      const dependente = MOTIVOS_RECUSA_FINANCEIRO.tituloNaoMigrado;
      if (recebido) ctx.recusar('receber:baixas', linha.id, dependente);
      if (cobravel) ctx.recusar('receber:cobrancas', linha.id, dependente);
    };
    const titulo = montarContaReceberLegado(linha);
    if (!titulo) {
      recusarTudo(MOTIVOS_RECUSA_FINANCEIRO.statusDesconhecido);
      continue;
    }
    const pacienteId =
      linha.cliente_id == null ? null : await ctx.idDeOutroDominio('clientes', linha.cliente_id);
    if (linha.cliente_id != null && !pacienteId) {
      recusarTudo(MOTIVOS_RECUSA_FINANCEIRO.pacienteNaoMigrado);
      continue;
    }
    const origem = { entidade: 'receber', legadoId: linha.id };
    const contratoSalaId = await opcional(
      ctx,
      origem,
      'contratos_sala',
      linha.contrato_sala_id,
      'CONTRATO_NAO_MIGRADO',
    );
    const formaPagamentoId = await formas.id(linha.forma_pagamento, 'RECEBER');
    if (linha.forma_pagamento?.trim() && !formaPagamentoId) {
      ctx.avisar('receber', linha.id, 'FORMA_DE_PAGAMENTO_NAO_ENCONTRADA');
    }
    const contaBancariaId = await opcional(
      ctx,
      origem,
      'contas_bancarias',
      linha.conta_bancaria_id,
      'CONTA_BANCARIA_NAO_MIGRADA',
    );
    const usuarioId = await opcional(
      ctx,
      origem,
      'usuarios',
      linha.usuario_pagamento_id,
      'USUARIO_DA_BAIXA_NAO_MIGRADO',
    );
    const competencia = contratoSalaId
      ? competenciaDoVencimento(titulo.dados.dataVencimento as Date)
      : null;
    const { novoId } = await ctx.upsertPorLegadoId('receber', linha.id, {
      ...titulo.dados,
      pacienteId,
      planoContaId: await opcional(
        ctx,
        origem,
        'plano_contas',
        linha.plano_conta_id,
        'PLANO_DE_CONTAS_NAO_MIGRADO',
      ),
      contaBancariaId,
      contratoSalaId,
      competencia,
      formaPagamentoId,
      usuarioBaixaId: titulo.baixa ? usuarioId : null,
    });
    for (const aviso of titulo.avisos) ctx.avisar('receber', linha.id, aviso);

    if (recebido) {
      if (titulo.baixa) {
        await ctx.upsertPorLegadoId('receber:baixas', linha.id, {
          ...titulo.baixa,
          contaReceberId: novoId,
          formaPagamentoId,
          contaBancariaId,
          usuarioId,
        });
      } else {
        ctx.recusar('receber:baixas', linha.id, MOTIVOS_RECUSA_FINANCEIRO.semData);
      }
    }
    if (cobravel) {
      await registrarCobranca(ctx, linha.id, novoId, contratoSalaId, competencia, cobrancas);
    }
  }
}

/**
 * Registro da cobrança do contrato na competência, para o gerador mensal (#169) não cobrar de novo
 * o mês que o legado já cobrou. Outro título do mesmo contrato e mês migra como título avulso.
 */
async function registrarCobranca(
  ctx: ContextoMigracao,
  legadoId: number,
  contaReceberId: string,
  contratoSalaId: string | null,
  competencia: string | null,
  cobrancas: Set<string>,
): Promise<void> {
  const entidade = 'receber:cobrancas';
  if (!contratoSalaId || !competencia) {
    ctx.recusar(entidade, legadoId, MOTIVOS_RECUSA_FINANCEIRO.contratoNaoMigrado);
    return;
  }
  const chave = `${contratoSalaId}|${competencia}`;
  if (cobrancas.has(chave)) {
    ctx.recusar(entidade, legadoId, MOTIVOS_RECUSA_FINANCEIRO.competenciaJaCobrada);
    ctx.avisar('receber', legadoId, 'TITULO_AVULSO_DO_CONTRATO');
    return;
  }
  cobrancas.add(chave);
  // A clínica já registrou a cobrança desse mês no novo: só vincula, e o relatório avisa.
  const existente = await ctx.vinculoExistente(entidade, legadoId, async () => {
    const registrada = await ctx.prisma.contratoSalaCobranca.findUnique({
      where: { contratoSalaId_competencia: { contratoSalaId, competencia } },
      select: { id: true },
    });
    return registrada?.id ?? null;
  });
  if (existente) {
    await ctx.vincular(entidade, legadoId, existente);
    ctx.avisar('receber', legadoId, 'COBRANCA_DO_MES_JA_REGISTRADA_NO_NOVO');
    return;
  }
  await ctx.upsertPorLegadoId(entidade, legadoId, { contratoSalaId, competencia, contaReceberId });
}

export async function carregarPagar(
  ctx: ContextoMigracao,
  fonte: FonteLegado,
  { tenantId }: OpcoesCarga,
  formas: FormasPorTexto,
): Promise<void> {
  const linhas = await fonte.consultar<ContaPagarLegadoLinha>(
    `select id, fornecedor_id, funcionario_id, plano_conta_id, conta_bancaria_id,
            plano_conta_juros_id, descricao, valor::text as valor, valor_pago::text as valor_pago,
            data_emissao::text as data_emissao, data_vencimento::text as data_vencimento,
            data_pagamento::text as data_pagamento, forma_pagamento, documento, parcela,
            total_parcelas, status, observacoes, comprovante_url, juros::text as juros,
            desconto_pgto::text as desconto_pgto, grupo_parcela::text as grupo_parcela,
            created_at, updated_at
       from pagar where tenant_id = $1 order by id`,
    [tenantId],
  );
  for (const linha of linhas) {
    const pago = (linha.status ?? '').trim().toLowerCase() === 'pago';
    const titulo = montarContaPagarLegado(linha);
    if (!titulo) {
      ctx.recusar('pagar', linha.id, MOTIVOS_RECUSA_FINANCEIRO.statusDesconhecido);
      if (pago) ctx.recusar('pagar:baixas', linha.id, MOTIVOS_RECUSA_FINANCEIRO.tituloNaoMigrado);
      continue;
    }
    const origem = { entidade: 'pagar', legadoId: linha.id };
    const funcionario = linha.funcionario_id != null;
    const beneficiarioId = funcionario
      ? await opcional(ctx, origem, 'funcionarios', linha.funcionario_id, 'FUNCIONARIO_NAO_MIGRADO')
      : await opcional(ctx, origem, 'fornecedores', linha.fornecedor_id, 'FORNECEDOR_NAO_MIGRADO');
    const formaPagamentoId = await formas.id(linha.forma_pagamento, 'PAGAR');
    if (linha.forma_pagamento?.trim() && !formaPagamentoId) {
      ctx.avisar('pagar', linha.id, 'FORMA_DE_PAGAMENTO_NAO_ENCONTRADA');
    }
    const contaBancariaId = await opcional(
      ctx,
      origem,
      'contas_bancarias',
      linha.conta_bancaria_id,
      'CONTA_BANCARIA_NAO_MIGRADA',
    );
    // `compra_id`: o domínio `compras-estoque`, que roda depois, liga a compra ao título.
    const { novoId } = await ctx.upsertPorLegadoId('pagar', linha.id, {
      ...titulo.dados,
      beneficiarioTipo: funcionario ? 'FUNCIONARIO' : 'FORNECEDOR',
      fornecedorId: funcionario ? null : beneficiarioId,
      funcionarioId: funcionario ? beneficiarioId : null,
      planoContaId: await opcional(
        ctx,
        origem,
        'plano_contas',
        linha.plano_conta_id,
        'PLANO_DE_CONTAS_NAO_MIGRADO',
      ),
      formaPagamentoId,
    });
    for (const aviso of titulo.avisos) ctx.avisar('pagar', linha.id, aviso);

    if (!pago) continue;
    if (!titulo.baixa) {
      ctx.recusar('pagar:baixas', linha.id, MOTIVOS_RECUSA_FINANCEIRO.semData);
      continue;
    }
    await ctx.upsertPorLegadoId('pagar:baixas', linha.id, {
      ...titulo.baixa,
      contaPagarId: novoId,
      formaPagamentoId,
      contaBancariaId,
    });
  }
}

export async function carregarReceitasProfissionais(
  ctx: ContextoMigracao,
  fonte: FonteLegado,
  { tenantId }: OpcoesCarga,
  formas: FormasPorTexto,
): Promise<void> {
  const entidade = 'receber_profissionais';
  const linhas = await fonte.consultar<ReceitaProfissionalLegadoLinha>(
    `select id, profissional_id, cliente_id, agendamento_id, plano_conta_id, usuario_pagamento_id,
            descricao, valor::text as valor, valor_recebido::text as valor_recebido,
            data_emissao::text as data_emissao, data_vencimento::text as data_vencimento,
            data_recebimento::text as data_recebimento, forma_pagamento, parcela, total_parcelas,
            status, observacoes, comprovante_url, created_at, updated_at
       from receber_profissionais where tenant_id = $1 order by id`,
    [tenantId],
  );
  for (const linha of linhas) {
    const receita = montarReceitaProfissionalLegado(linha);
    if (!receita) {
      ctx.recusar(entidade, linha.id, MOTIVOS_RECUSA_FINANCEIRO.statusDesconhecido);
      continue;
    }
    const profissionalId = await ctx.idDeOutroDominio('profissionais', linha.profissional_id);
    if (!profissionalId) {
      ctx.recusar(entidade, linha.id, MOTIVOS_RECUSA_FINANCEIRO.profissionalNaoMigrado);
      continue;
    }
    const origem = { entidade, legadoId: linha.id };
    const formaPagamentoId = await formas.id(linha.forma_pagamento, 'RECEBER');
    if (linha.forma_pagamento?.trim() && !formaPagamentoId) {
      ctx.avisar(entidade, linha.id, 'FORMA_DE_PAGAMENTO_NAO_ENCONTRADA');
    }
    await ctx.upsertPorLegadoId(entidade, linha.id, {
      ...receita.dados,
      profissionalId,
      pacienteId: await opcional(ctx, origem, 'clientes', linha.cliente_id, 'PACIENTE_NAO_MIGRADO'),
      agendamentoId: await opcional(
        ctx,
        origem,
        'agendamentos',
        linha.agendamento_id,
        'AGENDAMENTO_NAO_MIGRADO',
      ),
      planoContaId: await opcional(
        ctx,
        origem,
        'plano_contas',
        linha.plano_conta_id,
        'PLANO_DE_CONTAS_NAO_MIGRADO',
      ),
      usuarioBaixaId: await opcional(
        ctx,
        origem,
        'usuarios',
        linha.usuario_pagamento_id,
        'USUARIO_DA_BAIXA_NAO_MIGRADO',
      ),
      formaPagamentoId,
    });
    for (const aviso of receita.avisos) ctx.avisar(entidade, linha.id, aviso);
  }
}

/**
 * Confere, com a mesma regra do saldo da conta no novo (#46), se o saldo de cada conta migrada
 * bate com o `saldo_atual` do legado. Diferença (ex.: título recusado) vira aviso.
 */
async function conferirSaldos(ctx: ContextoMigracao, contas: readonly ContaMigrada[]) {
  for (const conta of contas) {
    const atual = await ctx.prisma.contaBancaria.findUniqueOrThrow({ where: { id: conta.novoId } });
    const desde = atual.dataSaldoInicial ? { gte: atual.dataSaldoInicial } : undefined;
    const [recebido, pago] = await Promise.all([
      ctx.prisma.contaReceberBaixa.aggregate({
        _sum: { valorRecebido: true },
        where: {
          ...SEM_EXCLUIDOS,
          contaBancariaId: conta.novoId,
          dataRecebimento: desde,
          contaReceber: { ...SEM_EXCLUIDOS, profissionalId: null },
        },
      }),
      ctx.prisma.contaPagarBaixa.aggregate({
        _sum: { valorPago: true },
        where: {
          ...SEM_EXCLUIDOS,
          contaBancariaId: conta.novoId,
          dataPagamento: desde,
          contaPagar: SEM_EXCLUIDOS,
        },
      }),
    ]);
    const saldo = saldoDeAbertura(
      Number(atual.saldoInicial),
      -Number(recebido._sum.valorRecebido ?? 0),
      -Number(pago._sum.valorPago ?? 0),
    );
    if (saldo !== saldoDeAbertura(conta.saldoAtual, 0, 0)) {
      ctx.avisar('contas_bancarias', conta.legadoId, 'SALDO_DIFERENTE_DO_LEGADO');
    }
  }
}

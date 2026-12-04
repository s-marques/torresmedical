import type { OpcoesCarga } from './carga-cadastros';
import {
  datasHorarioLegado,
  montarBypassAgenteLegado,
  montarDocumentoConhecimentoLegado,
  montarHorarioFuncionamentoLegado,
  montarInstrucaoExtraLegado,
  type BypassAgenteLegadoLinha,
  type DocumentoConhecimentoLegadoLinha,
  type HorarioFuncionamentoLegadoLinha,
  type InstrucaoExtraLegadoLinha,
} from './configuracoes-legado';
import type { ContextoMigracao } from './contexto-migracao';
import { contarNoLegado, type FonteLegado } from './fonte-legado';
import { MigracaoLegadoError } from './migracao-legado.error';
import type { EntidadeLegado } from './plano-de-carga';

/**
 * Domínio `configuracoes` da migração (#178): horário de funcionamento da empresa (aba Horários de
 * Minha Empresa), base de conhecimento, instruções extras e bypass do agente de IA. Pré-requisito:
 * `cadastros` (profissional do documento da base de conhecimento) e a empresa cadastrada.
 *
 * Idempotência: o horário pelo dia da semana da empresa; instruções extras pelo título e bypass
 * pelo telefone (o que a clínica já cadastrou no novo só é vinculado, sem alteração); documentos da
 * base de conhecimento pelo id do legado.
 */
export const ENTIDADES_CONFIGURACOES: readonly EntidadeLegado[] = [
  { nome: 'horarios_funcionamento', modelo: 'horarioFuncionamento' },
  { nome: 'knowledge_base', modelo: 'documentoConhecimento' },
  { nome: 'instrucoes_extras', modelo: 'agenteInstrucaoExtra' },
  { nome: 'agente_bypass_telefones', modelo: 'bypassAgente' },
];

export const MOTIVOS_RECUSA_CONFIGURACOES = {
  horarioInvalido: 'HORARIO_INVALIDO',
} as const;

const SEM_EXCLUIDOS = { deletedAt: null };

export function contagensConfiguracoes(
  fonte: FonteLegado,
  { tenantId }: OpcoesCarga,
): Promise<Record<string, number>> {
  return contarNoLegado(
    fonte,
    tenantId,
    Object.fromEntries(
      ENTIDADES_CONFIGURACOES.map(({ nome }) => [
        nome,
        `select count(*)::text as total from ${nome} where tenant_id = $1`,
      ]),
    ),
  );
}

export async function carregarConfiguracoes(
  ctx: ContextoMigracao,
  fonte: FonteLegado,
  opcoes: OpcoesCarga,
): Promise<void> {
  await carregarHorariosFuncionamento(ctx, fonte, opcoes);
  await carregarBaseConhecimento(ctx, fonte, opcoes);
  await carregarInstrucoesExtras(ctx, fonte, opcoes);
  await carregarBypassAgente(ctx, fonte, opcoes);
}

type Intervalo = { inicio: string; fim: string; ordem: number };

function mesmosIntervalos(atuais: readonly Intervalo[], novos: readonly Intervalo[]): boolean {
  const chave = (lista: readonly Intervalo[]) =>
    lista
      .map(({ inicio, fim, ordem }) => JSON.stringify([ordem, inicio, fim]))
      .sort((a, b) => a.localeCompare(b))
      .join(';');
  return chave(atuais) === chave(novos);
}

export async function carregarHorariosFuncionamento(
  ctx: ContextoMigracao,
  fonte: FonteLegado,
  { tenantId }: OpcoesCarga,
): Promise<void> {
  const linhas = await fonte.consultar<HorarioFuncionamentoLegadoLinha>(
    `select id, dia_semana, hora_inicio_1::text as hora_inicio_1, hora_fim_1::text as hora_fim_1,
            hora_inicio_2::text as hora_inicio_2, hora_fim_2::text as hora_fim_2, ativo,
            created_at, updated_at
       from horarios_funcionamento where tenant_id = $1 order by dia_semana, id`,
    [tenantId],
  );
  if (linhas.length === 0) return;
  const empresa = await ctx.prisma.empresa.findFirst({
    where: SEM_EXCLUIDOS,
    select: { id: true },
    orderBy: { createdAt: 'asc' },
  });
  if (!empresa) {
    throw new MigracaoLegadoError(
      'EMPRESA_INEXISTENTE',
      'Cadastre a empresa (Minha Empresa) antes de migrar o horário de funcionamento',
    );
  }

  for (const linha of linhas) {
    const horario = montarHorarioFuncionamentoLegado(linha);
    if (!horario) {
      ctx.recusar('horarios_funcionamento', linha.id, MOTIVOS_RECUSA_CONFIGURACOES.horarioInvalido);
      continue;
    }
    for (const aviso of horario.avisos) ctx.avisar('horarios_funcionamento', linha.id, aviso);

    // O dia que a clínica já configurou no novo prevalece (um registro por empresa e dia).
    const existente = await ctx.vinculoExistente('horarios_funcionamento', linha.id, async () => {
      const registro = await ctx.prisma.horarioFuncionamento.findUnique({
        where: { empresaId_diaSemana: { empresaId: empresa.id, diaSemana: horario.diaSemana } },
        select: { id: true },
      });
      return registro?.id ?? null;
    });
    if (existente) {
      await ctx.vincular('horarios_funcionamento', linha.id, existente);
      continue;
    }

    const { novoId } = await ctx.upsertPorLegadoId('horarios_funcionamento', linha.id, {
      empresaId: empresa.id,
      ...horario.dados,
      ...datasHorarioLegado(linha),
    });
    const atuais = await ctx.prisma.horarioIntervalo.findMany({
      where: { horarioId: novoId },
      select: { inicio: true, fim: true, ordem: true },
    });
    if (mesmosIntervalos(atuais, horario.intervalos)) continue;
    await ctx.prisma.horarioIntervalo.deleteMany({ where: { horarioId: novoId } });
    if (horario.intervalos.length > 0) {
      await ctx.prisma.horarioIntervalo.createMany({
        data: horario.intervalos.map((intervalo) => ({ horarioId: novoId, ...intervalo })),
      });
    }
    await ctx.auditar({
      action: 'UPDATE',
      entity: 'HorarioFuncionamento',
      entityId: novoId,
      before: { intervalos: atuais },
      after: { intervalos: horario.intervalos },
    });
  }
}

export async function carregarBaseConhecimento(
  ctx: ContextoMigracao,
  fonte: FonteLegado,
  { tenantId }: OpcoesCarga,
): Promise<void> {
  const linhas = await fonte.consultar<DocumentoConhecimentoLegadoLinha>(
    `select id, profissional_id, categoria, titulo, conteudo, ativo, created_at, updated_at
       from knowledge_base where tenant_id = $1 order by id`,
    [tenantId],
  );
  for (const linha of linhas) {
    const documento = montarDocumentoConhecimentoLegado(linha);
    if (!documento.ok) {
      ctx.recusar('knowledge_base', linha.id, documento.codigo);
      continue;
    }
    for (const aviso of documento.avisos) ctx.avisar('knowledge_base', linha.id, aviso);
    let profissionalId: string | null = null;
    if (linha.profissional_id != null) {
      profissionalId = await ctx.idDeOutroDominio('profissionais', linha.profissional_id);
      // Sem o profissional, o documento vale para todos ("Geral"), como no cadastro do novo.
      if (!profissionalId) ctx.avisar('knowledge_base', linha.id, 'PROFISSIONAL_NAO_MIGRADO');
    }
    await ctx.upsertPorLegadoId('knowledge_base', linha.id, { ...documento.dados, profissionalId });
  }
}

export async function carregarInstrucoesExtras(
  ctx: ContextoMigracao,
  fonte: FonteLegado,
  { tenantId }: OpcoesCarga,
): Promise<void> {
  const linhas = await fonte.consultar<InstrucaoExtraLegadoLinha>(
    `select id, titulo, conteudo, ativo, created_at, updated_at
       from instrucoes_extras where tenant_id = $1 order by ordem, id`,
    [tenantId],
  );
  for (const linha of linhas) {
    const instrucao = montarInstrucaoExtraLegado(linha);
    if (!instrucao.ok) {
      ctx.recusar('instrucoes_extras', linha.id, instrucao.codigo);
      continue;
    }
    const existente = await ctx.vinculoExistente('instrucoes_extras', linha.id, async () => {
      const registro = await ctx.prisma.agenteInstrucaoExtra.findFirst({
        where: { titulo: { equals: instrucao.titulo, mode: 'insensitive' }, ...SEM_EXCLUIDOS },
        select: { id: true },
        orderBy: { createdAt: 'asc' },
      });
      return registro?.id ?? null;
    });
    if (existente) {
      await ctx.vincular('instrucoes_extras', linha.id, existente);
      continue;
    }
    await ctx.upsertPorLegadoId('instrucoes_extras', linha.id, instrucao.dados);
  }
}

export async function carregarBypassAgente(
  ctx: ContextoMigracao,
  fonte: FonteLegado,
  { tenantId }: OpcoesCarga,
): Promise<void> {
  const linhas = await fonte.consultar<BypassAgenteLegadoLinha>(
    `select id, telefone, nome, cargo, ativo, created_at, updated_at
       from agente_bypass_telefones where tenant_id = $1 order by id`,
    [tenantId],
  );
  for (const linha of linhas) {
    const bypass = montarBypassAgenteLegado(linha);
    if (!bypass.ok) {
      ctx.recusar('agente_bypass_telefones', linha.id, bypass.codigo);
      continue;
    }
    // Telefone único entre os não excluídos (regra do cadastro): o que já existe só é vinculado.
    const existente = await ctx.vinculoExistente('agente_bypass_telefones', linha.id, async () => {
      const registro = await ctx.prisma.bypassAgente.findFirst({
        where: { telefone: bypass.telefone, ...SEM_EXCLUIDOS },
        select: { id: true },
      });
      return registro?.id ?? null;
    });
    if (existente) {
      await ctx.vincular('agente_bypass_telefones', linha.id, existente);
      continue;
    }
    await ctx.upsertPorLegadoId('agente_bypass_telefones', linha.id, bypass.dados);
  }
}

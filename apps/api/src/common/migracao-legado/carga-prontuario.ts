import {
  montarAtendimentosLegado,
  type AgendamentoLegado,
  type EvolucaoLegado,
  type ReceitaLegado,
} from './atendimento-legado';
import type { OpcoesCarga } from './carga-cadastros';
import type { ContextoMigracao } from './contexto-migracao';
import { contarNoLegado, type FonteLegado } from './fonte-legado';
import type { EntidadeLegado } from './plano-de-carga';
import { montarProntuarioLegado, type ProntuarioLegadoLinha } from './prontuario-legado';

/**
 * Domínio `prontuario` da migração (#178): resumo clínico do paciente (`prontuarios`) e as
 * evoluções e receitas, que no legado não têm atendimento. Regra da #290
 * (`montarAtendimentosLegado`): um atendimento sintético por agendamento com evolução, não
 * assinado, com profissional e datas originais. Pré-requisitos: `cadastros` e `agenda`.
 *
 * `evolucoes_atendimento:atendimentos` é o atendimento sintético; o id do legado é o do agendamento.
 */
export const ENTIDADES_PRONTUARIO: readonly EntidadeLegado[] = [
  { nome: 'prontuarios', modelo: 'prontuario' },
  { nome: 'evolucoes_atendimento:atendimentos', modelo: 'atendimento' },
  {
    nome: 'evolucoes_atendimento',
    modelo: 'atendimentoEvolucao',
    dependeDe: ['evolucoes_atendimento:atendimentos'],
  },
  {
    nome: 'receitas',
    modelo: 'atendimentoReceita',
    dependeDe: ['evolucoes_atendimento:atendimentos'],
  },
];

export const AVISO_PRONTUARIO_SEM_CONTEUDO = 'PRONTUARIO_SEM_CONTEUDO';

export const MOTIVOS_RECUSA_PRONTUARIO = {
  pacienteNaoMigrado: 'PACIENTE_NAO_MIGRADO',
  /** Todos os campos clínicos vazios (no legado, todos os prontuários): nada a migrar. */
  agendamentoNaoMigrado: 'AGENDAMENTO_NAO_MIGRADO',
  semEvolucaoValida: 'SEM_EVOLUCAO_VALIDA',
} as const;

const CONTAGENS_PRONTUARIO: Readonly<Record<string, string>> = {
  prontuarios: 'select count(*)::text as total from prontuarios where tenant_id = $1',
  'evolucoes_atendimento:atendimentos': `select count(distinct id_agendamento)::text as total
     from evolucoes_atendimento where tenant_id = $1`,
  evolucoes_atendimento:
    'select count(*)::text as total from evolucoes_atendimento where tenant_id = $1',
  receitas: 'select count(*)::text as total from receitas where tenant_id = $1',
};

export function contagensProntuario(
  fonte: FonteLegado,
  { tenantId }: OpcoesCarga,
): Promise<Record<string, number>> {
  return contarNoLegado(fonte, tenantId, CONTAGENS_PRONTUARIO);
}

export async function carregarProntuario(
  ctx: ContextoMigracao,
  fonte: FonteLegado,
  opcoes: OpcoesCarga,
): Promise<void> {
  await ctx.exigirDominio('cadastros', ['clientes', 'profissionais']);
  await ctx.exigirDominio('agenda', ['agendamentos']);
  await carregarProntuarios(ctx, fonte, opcoes);
  await carregarAtendimentos(ctx, fonte, opcoes);
}

export async function carregarProntuarios(
  ctx: ContextoMigracao,
  fonte: FonteLegado,
  { tenantId }: OpcoesCarga,
): Promise<void> {
  const linhas = await fonte.consultar<ProntuarioLegadoLinha>(
    `select id, cliente_id, tipo_sanguineo, alergias, medicamentos_uso, doencas_cronicas,
            cirurgias_anteriores, antecedentes_familiares, observacoes, alertas_clinicos,
            created_at, updated_at
       from prontuarios where tenant_id = $1 order by id`,
    [tenantId],
  );
  for (const linha of linhas) {
    const pacienteId = await ctx.idDeOutroDominio('clientes', linha.cliente_id);
    if (!pacienteId) {
      ctx.recusar('prontuarios', linha.id, MOTIVOS_RECUSA_PRONTUARIO.pacienteNaoMigrado);
      continue;
    }
    const { dados, vazio } = montarProntuarioLegado(linha);
    // Sem conteúdo clínico também migra (o dev pediu em 04/12/2026 tudo que o novo aceita).
    if (vazio) ctx.avisar('prontuarios', linha.id, AVISO_PRONTUARIO_SEM_CONTEUDO);
    // O prontuário é um por paciente (id = paciente): o que a clínica já preencheu prevalece,
    // também ao reexecutar.
    const existente = await ctx.vinculoExistente('prontuarios', linha.id, async () => {
      const preenchido = await ctx.prisma.prontuario.findUnique({
        where: { id: pacienteId },
        select: { id: true },
      });
      return preenchido?.id ?? null;
    });
    if (existente) {
      await ctx.vincular('prontuarios', linha.id, existente);
      continue;
    }
    await ctx.upsertPorLegadoId('prontuarios', linha.id, { ...dados, id: pacienteId });
  }
}

export async function carregarAtendimentos(
  ctx: ContextoMigracao,
  fonte: FonteLegado,
  { tenantId }: OpcoesCarga,
): Promise<void> {
  const evolucoes = await fonte.consultar<{
    id: number;
    id_agendamento: number | null;
    tipo: string | null;
    descricao: string | null;
    created_at: string;
  }>(
    `select id, id_agendamento, tipo, descricao, created_at
       from evolucoes_atendimento where tenant_id = $1 order by id`,
    [tenantId],
  );
  const receitas = await fonte.consultar<{
    id: number;
    cliente_id: number;
    profissional_id: number;
    tipo: string | null;
    medicamentos: unknown;
    observacoes: string | null;
    validade_dias: number | null;
    created_at: string;
  }>(
    `select id, cliente_id, profissional_id, tipo, medicamentos, observacoes, validade_dias,
            created_at
       from receitas where tenant_id = $1 order by id`,
    [tenantId],
  );
  const agendamentosLegado = await fonte.consultar<{
    id: number;
    cliente_id: number;
    profissional_id: number;
    data_hora: string;
  }>(
    `select a.id, a.cliente_id, a.profissional_id, a.data_hora
       from agendamentos a
      where a.tenant_id = $1
        and a.id in (select e.id_agendamento from evolucoes_atendimento e where e.tenant_id = $1)
      order by a.id`,
    [tenantId],
  );

  // Agendamentos que migraram (com paciente e profissional): os demais ficam fora e as evoluções
  // deles são recusadas pela regra da #290 (AGENDAMENTO_NAO_ENCONTRADO).
  const agendamentos: AgendamentoLegado[] = [];
  const agendamentoNovo = new Map<string, string>();
  for (const a of agendamentosLegado) {
    const agendamentoId = await ctx.idDeOutroDominio('agendamentos', a.id);
    const pacienteId = await ctx.idDeOutroDominio('clientes', a.cliente_id);
    const profissionalId = await ctx.idDeOutroDominio('profissionais', a.profissional_id);
    if (!agendamentoId || !pacienteId || !profissionalId) continue;
    agendamentos.push({
      idLegado: String(a.id),
      pacienteId,
      profissionalId,
      dataHora: a.data_hora,
    });
    agendamentoNovo.set(String(a.id), agendamentoId);
  }

  const receitasLegado: ReceitaLegado[] = [];
  for (const r of receitas) {
    receitasLegado.push({
      idLegado: String(r.id),
      // Sem de-para, nenhum atendimento casa (a regra recusa com RECEITA_SEM_ATENDIMENTO).
      pacienteId: (await ctx.idDeOutroDominio('clientes', r.cliente_id)) ?? `legado:${r.id}`,
      profissionalId:
        (await ctx.idDeOutroDominio('profissionais', r.profissional_id)) ?? `legado:${r.id}`,
      tipo: r.tipo,
      medicamentos: r.medicamentos,
      observacoes: r.observacoes,
      validadeDias: r.validade_dias,
      createdAt: r.created_at,
    });
  }

  const resultado = montarAtendimentosLegado({
    agendamentos,
    evolucoes: evolucoes.map((e): EvolucaoLegado => ({
      idLegado: String(e.id),
      agendamentoIdLegado: e.id_agendamento == null ? null : String(e.id_agendamento),
      tipo: e.tipo ?? '',
      descricao: e.descricao,
      createdAt: e.created_at,
    })),
    receitas: receitasLegado,
  });
  for (const recusa of resultado.recusados) {
    ctx.recusar(recusa.origem, recusa.idLegado, recusa.motivo);
  }
  recusarAtendimentosNaoMontados(ctx, evolucoes, agendamentoNovo, resultado.atendimentos);

  for (const atendimento of resultado.atendimentos) {
    const atendimentoId = await gravarAtendimento(
      ctx,
      atendimento,
      agendamentoNovo.get(atendimento.agendamentoIdLegado)!,
    );
    for (const evolucao of atendimento.evolucoes) {
      await ctx.upsertPorLegadoId('evolucoes_atendimento', evolucao.idLegado, {
        atendimentoId,
        tipo: evolucao.tipo,
        texto: evolucao.texto,
        createdAt: evolucao.createdAt,
      });
    }
    for (const receita of atendimento.receitas) {
      await ctx.upsertPorLegadoId('receitas', receita.idLegado, {
        atendimentoId,
        tipo: receita.tipo,
        controlada: receita.controlada,
        validadeDias: receita.validadeDias,
        texto: receita.texto,
        observacoes: receita.observacoes,
        createdAt: receita.createdAt,
      });
    }
  }
}

/** Agendamento com evolução que não virou atendimento: explica na reconciliação. */
function recusarAtendimentosNaoMontados(
  ctx: ContextoMigracao,
  evolucoes: readonly { id_agendamento: number | null }[],
  agendamentoNovo: ReadonlyMap<string, string>,
  montados: readonly { agendamentoIdLegado: string }[],
): void {
  const comAtendimento = new Set(montados.map((a) => a.agendamentoIdLegado));
  const citados = new Set(
    evolucoes.filter((e) => e.id_agendamento != null).map((e) => String(e.id_agendamento)),
  );
  for (const id of citados) {
    if (comAtendimento.has(id)) continue;
    ctx.recusar(
      'evolucoes_atendimento:atendimentos',
      id,
      agendamentoNovo.has(id)
        ? MOTIVOS_RECUSA_PRONTUARIO.semEvolucaoValida
        : MOTIVOS_RECUSA_PRONTUARIO.agendamentoNaoMigrado,
    );
  }
}

/**
 * Um atendimento por agendamento (`agendamentoId` é único): se a clínica já abriu o atendimento
 * desse agendamento no sistema novo, ele não é alterado, só recebe as evoluções e receitas.
 */
async function gravarAtendimento(
  ctx: ContextoMigracao,
  atendimento: ReturnType<typeof montarAtendimentosLegado>['atendimentos'][number],
  agendamentoId: string,
): Promise<string> {
  const entidade = 'evolucoes_atendimento:atendimentos';
  const legadoId = atendimento.agendamentoIdLegado;
  const existente = await ctx.vinculoExistente(entidade, legadoId, async () => {
    const aberto = await ctx.prisma.atendimento.findUnique({
      where: { agendamentoId },
      select: { id: true },
    });
    return aberto?.id ?? null;
  });
  if (existente) {
    await ctx.vincular(entidade, legadoId, existente);
    return existente;
  }
  const { novoId } = await ctx.upsertPorLegadoId(entidade, legadoId, {
    pacienteId: atendimento.pacienteId,
    profissionalId: atendimento.profissionalId,
    agendamentoId,
    status: atendimento.status,
    createdAt: atendimento.createdAt,
    finalizadoEm: atendimento.finalizadoEm,
    assinadoEm: atendimento.assinadoEm,
  });
  return novoId;
}

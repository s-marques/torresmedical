import type { OpcoesCarga } from './carga-cadastros';
import type { ContextoMigracao } from './contexto-migracao';
import { contarNoLegado, type FonteLegado } from './fonte-legado';
import {
  montarContratoSalaLegado,
  montarDiaContratoLegado,
  montarProtocoloLegado,
  type ContratoSalaLegadoCompleto,
  type ProtocoloLegadoLinha,
} from './gestao-profissionais-legado';
import type { EntidadeLegado } from './plano-de-carga';

/**
 * Domínio `gestao-profissionais` da migração (#178): protocolos (`prescricoes_modelos` e
 * `protocolo_itens`, #289) e contratos de sala com os dias (#312). Pré-requisitos: `cadastros`
 * (salas, profissionais e pacientes) e `catalogos` (produtos dos itens de protocolo).
 *
 * Idempotência: protocolo pelo nome (único no cadastro, sem diferenciar maiúsculas): o que já
 * existe no sistema novo só é vinculado; itens, contratos e dias pelo id do legado.
 */
export const ENTIDADES_GESTAO_PROFISSIONAIS: readonly EntidadeLegado[] = [
  { nome: 'prescricoes_modelos', modelo: 'protocolo' },
  { nome: 'protocolo_itens', modelo: 'protocoloItem', dependeDe: ['prescricoes_modelos'] },
  { nome: 'contratos_sala', modelo: 'contratoSala' },
  { nome: 'contratos_sala_dias', modelo: 'contratoSalaDia', dependeDe: ['contratos_sala'] },
];

export const MOTIVOS_RECUSA_GESTAO_PROFISSIONAIS = {
  semNome: 'SEM_NOME',
  protocoloNaoMigrado: 'PROTOCOLO_NAO_MIGRADO',
  produtoNaoMigrado: 'PRODUTO_NAO_MIGRADO',
  /** O mesmo produto já está no protocolo (o novo não repete produto no protocolo). */
  produtoRepetidoNoProtocolo: 'PRODUTO_REPETIDO_NO_PROTOCOLO',
  salaNaoMigrada: 'SALA_NAO_MIGRADA',
  locatarioNaoMigrado: 'LOCATARIO_NAO_MIGRADO',
  contratoNaoMigrado: 'CONTRATO_NAO_MIGRADO',
} as const;

const CONTAGENS: Readonly<Record<string, string>> = {
  prescricoes_modelos:
    'select count(*)::text as total from prescricoes_modelos where tenant_id = $1',
  protocolo_itens: 'select count(*)::text as total from protocolo_itens where tenant_id = $1',
  contratos_sala: 'select count(*)::text as total from contratos_sala where tenant_id = $1',
  // `contratos_sala_dias` não tem tenant: conta pelos contratos do tenant.
  contratos_sala_dias: `select count(*)::text as total from contratos_sala_dias d
     join contratos_sala c on c.id = d.contrato_id where c.tenant_id = $1`,
};

const SEM_EXCLUIDOS = { deletedAt: null };

export function contagensGestaoProfissionais(
  fonte: FonteLegado,
  { tenantId }: OpcoesCarga,
): Promise<Record<string, number>> {
  return contarNoLegado(fonte, tenantId, CONTAGENS);
}

export async function carregarGestaoProfissionais(
  ctx: ContextoMigracao,
  fonte: FonteLegado,
  opcoes: OpcoesCarga,
): Promise<void> {
  await ctx.exigirDominio('cadastros', ['salas', 'profissionais', 'clientes']);
  await ctx.exigirDominio('catalogos', ['produtos']);
  await carregarProtocolos(ctx, fonte, opcoes);
  await carregarContratos(ctx, fonte, opcoes);
}

export async function carregarProtocolos(
  ctx: ContextoMigracao,
  fonte: FonteLegado,
  { tenantId }: OpcoesCarga,
): Promise<void> {
  const linhas = await fonte.consultar<ProtocoloLegadoLinha>(
    `select id, nome, conteudo, tipo, profissional_id, ativo, categoria, sessoes,
            valor_sessao::text as valor_sessao, valor_total::text as valor_total, total_semanas,
            created_at
       from prescricoes_modelos where tenant_id = $1 order by id`,
    [tenantId],
  );
  // Nome repetido no legado vira um protocolo só: o primeiro (menor id) é gravado, os outros
  // só apontam para ele, também ao reexecutar.
  const porNome = new Map<string, string>();
  for (const linha of linhas) {
    const protocolo = montarProtocoloLegado(linha);
    if (!protocolo) {
      ctx.recusar('prescricoes_modelos', linha.id, MOTIVOS_RECUSA_GESTAO_PROFISSIONAIS.semNome);
      continue;
    }
    const chave = protocolo.nome.toLowerCase();
    const primeiro = porNome.get(chave);
    if (primeiro) {
      await ctx.vincular('prescricoes_modelos', linha.id, primeiro);
      continue;
    }
    // Protocolo com o mesmo nome já cadastrado no sistema novo: só vincula, também ao reexecutar.
    const existente = await ctx.vinculoExistente('prescricoes_modelos', linha.id, async () => {
      const mesmoNome = await ctx.prisma.protocolo.findFirst({
        where: { nome: { equals: protocolo.nome, mode: 'insensitive' }, ...SEM_EXCLUIDOS },
        select: { id: true },
        orderBy: { createdAt: 'asc' },
      });
      return mesmoNome?.id ?? null;
    });
    if (existente) {
      await ctx.vincular('prescricoes_modelos', linha.id, existente);
      porNome.set(chave, existente);
      continue;
    }
    const profissionalId =
      linha.profissional_id == null
        ? null
        : await ctx.idDeOutroDominio('profissionais', linha.profissional_id);
    if (linha.profissional_id != null && !profissionalId) {
      ctx.avisar('prescricoes_modelos', linha.id, 'PROFISSIONAL_NAO_MIGRADO');
    }
    const { novoId } = await ctx.upsertPorLegadoId('prescricoes_modelos', linha.id, {
      ...protocolo.dados,
      profissionalId,
    });
    porNome.set(chave, novoId);
    for (const aviso of protocolo.avisos) ctx.avisar('prescricoes_modelos', linha.id, aviso);
  }

  const itens = await fonte.consultar<{
    id: number;
    protocolo_id: number;
    produto_id: number;
    quantidade: number | null;
    valor_unitario: string | null;
    ordem: number | null;
  }>(
    `select id, protocolo_id, produto_id, quantidade, valor_unitario::text as valor_unitario, ordem
       from protocolo_itens where tenant_id = $1 order by protocolo_id, ordem, id`,
    [tenantId],
  );
  for (const item of itens) {
    const protocoloId = await ctx.novoIdSeMigrado('prescricoes_modelos', item.protocolo_id);
    if (!protocoloId) {
      ctx.recusar(
        'protocolo_itens',
        item.id,
        MOTIVOS_RECUSA_GESTAO_PROFISSIONAIS.protocoloNaoMigrado,
      );
      continue;
    }
    const produtoId = await ctx.idDeOutroDominio('produtos', item.produto_id);
    if (!produtoId) {
      ctx.recusar(
        'protocolo_itens',
        item.id,
        MOTIVOS_RECUSA_GESTAO_PROFISSIONAIS.produtoNaoMigrado,
      );
      continue;
    }
    if (!(await ctx.novoIdSeMigrado('protocolo_itens', item.id))) {
      const repetido = await ctx.prisma.protocoloItem.findUnique({
        where: { protocoloId_produtoId: { protocoloId, produtoId } },
        select: { id: true },
      });
      if (repetido) {
        ctx.recusar(
          'protocolo_itens',
          item.id,
          MOTIVOS_RECUSA_GESTAO_PROFISSIONAIS.produtoRepetidoNoProtocolo,
        );
        continue;
      }
    }
    await ctx.upsertPorLegadoId('protocolo_itens', item.id, {
      protocoloId,
      produtoId,
      quantidade: item.quantidade ?? 1,
      valorUnitario: Number(item.valor_unitario ?? 0),
      posicao: item.ordem ?? 0,
    });
  }
}

export async function carregarContratos(
  ctx: ContextoMigracao,
  fonte: FonteLegado,
  { tenantId }: OpcoesCarga,
): Promise<void> {
  const contratos = await fonte.consultar<ContratoSalaLegadoCompleto>(
    `select id, sala_id, profissional_id, cliente_id, tipo_contrato, valor::text as valor,
            dia_vencimento, data_inicio, data_fim, status, observacoes, arquivo_contrato,
            tipo_receita, especialidade, indice_reajuste, permite_indicacao, participa_eventos,
            data_encerramento, observacao_encerramento,
            quantidade_horas::text as quantidade_horas,
            quantidade_turnos::text as quantidade_turnos, created_at, updated_at
       from contratos_sala where tenant_id = $1 order by id`,
    [tenantId],
  );
  for (const linha of contratos) {
    const contrato = montarContratoSalaLegado(linha);
    const salaId = await ctx.idDeOutroDominio('salas', linha.sala_id);
    if (!salaId) {
      ctx.recusar('contratos_sala', linha.id, MOTIVOS_RECUSA_GESTAO_PROFISSIONAIS.salaNaoMigrada);
      continue;
    }
    const profissional = contrato.locatarioTipo === 'PROFISSIONAL';
    const locatarioId = await ctx.idDeOutroDominio(
      profissional ? 'profissionais' : 'clientes',
      contrato.locatarioLegadoId,
    );
    if (!locatarioId) {
      ctx.recusar(
        'contratos_sala',
        linha.id,
        MOTIVOS_RECUSA_GESTAO_PROFISSIONAIS.locatarioNaoMigrado,
      );
      continue;
    }
    await ctx.upsertPorLegadoId('contratos_sala', linha.id, {
      ...contrato.dados,
      salaId,
      profissionalId: profissional ? locatarioId : null,
      pacienteId: profissional ? null : locatarioId,
    });
    for (const aviso of contrato.avisos) ctx.avisar('contratos_sala', linha.id, aviso);
  }

  const dias = await fonte.consultar<{
    id: number;
    contrato_id: number;
    dia_semana: number;
    hora_inicio: string;
    hora_fim: string;
  }>(
    `select d.id, d.contrato_id, d.dia_semana, d.hora_inicio::text as hora_inicio,
            d.hora_fim::text as hora_fim
       from contratos_sala_dias d join contratos_sala c on c.id = d.contrato_id
      where c.tenant_id = $1 order by d.contrato_id, d.dia_semana, d.id`,
    [tenantId],
  );
  for (const dia of dias) {
    const contratoId = await ctx.novoIdSeMigrado('contratos_sala', dia.contrato_id);
    if (!contratoId) {
      ctx.recusar(
        'contratos_sala_dias',
        dia.id,
        MOTIVOS_RECUSA_GESTAO_PROFISSIONAIS.contratoNaoMigrado,
      );
      continue;
    }
    await ctx.upsertPorLegadoId('contratos_sala_dias', dia.id, {
      ...montarDiaContratoLegado(dia),
      contratoId,
    });
  }
}

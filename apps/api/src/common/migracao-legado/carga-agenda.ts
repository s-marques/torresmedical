import { randomUUID } from 'node:crypto';
import {
  MOTIVOS_RECUSA_AGENDA,
  classificarConfirmacaoLegado,
  montarAgendamentoLegado,
  montarBloqueioLegado,
  montarCancelamentoLegado,
  montarHorarioLegado,
  montarPacoteItemLegado,
  montarPacoteLegado,
  montarTipoAgendamentoLegado,
  type AgendamentoLegadoLinha,
  type BloqueioLegadoLinha,
  type ConfirmacaoLegadoLinha,
  type HorarioLegadoLinha,
  type PacoteItemLegadoLinha,
  type PacoteLegadoLinha,
  type TipoAgendamentoLegadoLinha,
} from './agenda-legado';
import { textoLegado } from './cadastros-legado';
import type { OpcoesCarga } from './carga-cadastros';
import { datasOriginais } from './catalogos-legado';
import type { ContextoMigracao } from './contexto-migracao';
import { contarNoLegado, type FonteLegado } from './fonte-legado';
import type { EntidadeLegado } from './plano-de-carga';

/**
 * Domínio `agenda` da migração (#178): tipos de agendamento e modelos de confirmação, horários e
 * bloqueios dos profissionais, pacotes, agendamentos (com série de recorrência e cancelamento) e o
 * histórico de confirmações. Pré-requisitos: domínios `cadastros` (pacientes e profissionais) e
 * `catalogos` (produtos e formas de pagamento).
 *
 * Entidades com ":" não são tabelas do legado: separam destinos de uma mesma tabela (a confirmação
 * vira envio ou resposta; o agendamento cancelado gera um `Cancelamento`; cada série de recorrência
 * ganha um uuid). Cada uma tem a própria linha na reconciliação.
 */
export const ENTIDADES_AGENDA: readonly EntidadeLegado[] = [
  { nome: 'tipos_agendamento', modelo: 'tipoAgendamento' },
  { nome: 'modelos_confirmacao', modelo: 'modeloConfirmacao', dependeDe: ['tipos_agendamento'] },
  { nome: 'horarios', modelo: 'horarioAtendimento' },
  { nome: 'bloqueios', modelo: 'bloqueioAgenda' },
  { nome: 'pacotes', modelo: 'pacote' },
  { nome: 'pacote_itens', modelo: 'pacoteItem', dependeDe: ['pacotes'] },
  // Só o de-para (série legada → uuid de `Agendamento.recorrenciaId`); não há tabela de séries.
  { nome: 'agendamentos:recorrencias', modelo: 'agendamento' },
  {
    nome: 'agendamentos',
    modelo: 'agendamento',
    dependeDe: ['tipos_agendamento', 'pacotes', 'agendamentos:recorrencias'],
  },
  { nome: 'agendamentos:cancelamentos', modelo: 'cancelamento', dependeDe: ['agendamentos'] },
  {
    nome: 'confirmacoes_agendamentos:envios',
    modelo: 'envioConfirmacao',
    dependeDe: ['agendamentos'],
  },
  {
    nome: 'confirmacoes_agendamentos:respostas',
    modelo: 'respostaConfirmacao',
    dependeDe: ['agendamentos'],
  },
  { nome: 'pacote_utilizacoes', modelo: 'pacoteUso', dependeDe: ['agendamentos', 'pacote_itens'] },
];

const RESPOSTAS_LEGADO = `lower(trim(status)) in ('confirmado', 'reagendar', 'cancelado')`;

/** Contagem no legado de cada entidade (as com ":" filtram a tabela de origem). */
const CONTAGENS_AGENDA: Readonly<Record<string, string>> = {
  tipos_agendamento: 'select count(*)::text as total from tipos_agendamento where tenant_id = $1',
  modelos_confirmacao:
    'select count(*)::text as total from modelos_confirmacao where tenant_id = $1',
  horarios: 'select count(*)::text as total from horarios where tenant_id = $1',
  bloqueios: 'select count(*)::text as total from bloqueios where tenant_id = $1',
  pacotes: 'select count(*)::text as total from pacotes where tenant_id = $1',
  pacote_itens: 'select count(*)::text as total from pacote_itens where tenant_id = $1',
  'agendamentos:recorrencias':
    'select count(distinct recorrencia_id)::text as total from agendamentos where tenant_id = $1',
  agendamentos: 'select count(*)::text as total from agendamentos where tenant_id = $1',
  'agendamentos:cancelamentos': `select count(*)::text as total from agendamentos
     where tenant_id = $1 and lower(trim(status)) = 'cancelado'`,
  'confirmacoes_agendamentos:envios': `select count(*)::text as total from confirmacoes_agendamentos
     where tenant_id = $1 and not (${RESPOSTAS_LEGADO})`,
  'confirmacoes_agendamentos:respostas': `select count(*)::text as total
     from confirmacoes_agendamentos where tenant_id = $1 and ${RESPOSTAS_LEGADO}`,
  pacote_utilizacoes: 'select count(*)::text as total from pacote_utilizacoes where tenant_id = $1',
};

const SEM_EXCLUIDOS = { deletedAt: null };

export function contagensAgenda(
  fonte: FonteLegado,
  { tenantId }: OpcoesCarga,
): Promise<Record<string, number>> {
  return contarNoLegado(fonte, tenantId, CONTAGENS_AGENDA);
}

export async function carregarAgenda(
  ctx: ContextoMigracao,
  fonte: FonteLegado,
  opcoes: OpcoesCarga,
): Promise<void> {
  await ctx.exigirDominio('cadastros', ['clientes', 'profissionais']);
  await ctx.exigirDominio('catalogos', ['produtos', 'formas_pgto']);
  const tipos = await carregarTiposAgendamento(ctx, fonte, opcoes);
  await carregarModelosConfirmacao(ctx, fonte, opcoes, tipos);
  await carregarHorarios(ctx, fonte, opcoes);
  await carregarBloqueios(ctx, fonte, opcoes);
  await carregarPacotes(ctx, fonte, opcoes);
  await carregarAgendamentos(ctx, fonte, opcoes, tipos);
  await carregarConfirmacoes(ctx, fonte, opcoes);
  await carregarUsosDePacote(ctx, fonte, opcoes);
}

/**
 * Tipo de agendamento do sistema novo pelo nome, sem diferenciar maiúsculas (`agendamentos.tipo`
 * e `modelos_confirmacao.tipo_agendamento` citam o tipo pelo nome, sem FK).
 */
class TiposPorNome {
  private readonly cache = new Map<string, string | null>();

  constructor(private readonly ctx: ContextoMigracao) {}

  async id(nome: string): Promise<string | null> {
    const chave = nome.toLowerCase();
    if (!this.cache.has(chave)) {
      const tipo = await this.ctx.prisma.tipoAgendamento.findFirst({
        where: { nome: { equals: nome, mode: 'insensitive' }, ...SEM_EXCLUIDOS },
        select: { id: true },
        orderBy: { createdAt: 'asc' },
      });
      this.cache.set(chave, tipo?.id ?? null);
    }
    return this.cache.get(chave) ?? null;
  }

  registrar(nome: string, id: string): void {
    this.cache.set(nome.toLowerCase(), id);
  }
}

/** Tipos: o que já existe no sistema novo (mesmo nome) só é vinculado; o resto é criado. */
export async function carregarTiposAgendamento(
  ctx: ContextoMigracao,
  fonte: FonteLegado,
  { tenantId }: OpcoesCarga,
): Promise<TiposPorNome> {
  const tipos = new TiposPorNome(ctx);
  const linhas = await fonte.consultar<TipoAgendamentoLegadoLinha>(
    `select id, nome, permite_procedimento, cor, duracao_padrao, ativo, permite_pacote,
            is_soroterapia, created_at
       from tipos_agendamento where tenant_id = $1 order by id`,
    [tenantId],
  );
  for (const linha of linhas) {
    const tipo = montarTipoAgendamentoLegado(linha);
    if (!tipo) {
      ctx.recusar('tipos_agendamento', linha.id, MOTIVOS_RECUSA_AGENDA.semNome);
      continue;
    }
    const existente = await tipos.id(tipo.nome);
    if (existente) {
      await ctx.vincular('tipos_agendamento', linha.id, existente);
    } else {
      const { novoId } = await ctx.upsertPorLegadoId('tipos_agendamento', linha.id, tipo.dados);
      tipos.registrar(tipo.nome, novoId);
    }
  }
  return tipos;
}

export async function carregarModelosConfirmacao(
  ctx: ContextoMigracao,
  fonte: FonteLegado,
  { tenantId }: OpcoesCarga,
  tipos: TiposPorNome,
): Promise<void> {
  const linhas = await fonte.consultar<{
    id: number;
    tipo_agendamento: string | null;
    msg1_texto: string | null;
    msg2_texto: string | null;
    msg3_texto: string | null;
    lembrete_texto: string | null;
    lembrete_nao_confirmou_texto: string | null;
    created_at: string | null;
    updated_at: string | null;
  }>(
    `select id, tipo_agendamento, msg1_texto, msg2_texto, msg3_texto, lembrete_texto,
            lembrete_nao_confirmou_texto, created_at, updated_at
       from modelos_confirmacao where tenant_id = $1 order by id`,
    [tenantId],
  );
  for (const linha of linhas) {
    const nomeTipo = textoLegado(linha.tipo_agendamento);
    const tipoAgendamentoId = nomeTipo ? await tipos.id(nomeTipo) : null;
    if (!tipoAgendamentoId) {
      ctx.recusar('modelos_confirmacao', linha.id, MOTIVOS_RECUSA_AGENDA.tipoNaoMigrado);
      continue;
    }
    // Um modelo por tipo: o que a clínica já configurou no sistema novo prevalece.
    const existente = await ctx.prisma.modeloConfirmacao.findUnique({
      where: { tipoAgendamentoId },
      select: { id: true },
    });
    if (existente) {
      await ctx.vincular('modelos_confirmacao', linha.id, existente.id);
      continue;
    }
    await ctx.upsertPorLegadoId('modelos_confirmacao', linha.id, {
      tipoAgendamentoId,
      msg1: linha.msg1_texto ?? '',
      msg2: linha.msg2_texto ?? '',
      msg3: linha.msg3_texto ?? '',
      lembreteConfirmado: linha.lembrete_texto ?? '',
      lembreteNaoConfirmado: linha.lembrete_nao_confirmou_texto ?? '',
      ...datasOriginais(linha.created_at, linha.updated_at),
    });
  }
}

/** Profissional migrado pelo domínio `cadastros`; recusa a linha quando não migrou. */
async function profissionalOuRecusa(
  ctx: ContextoMigracao,
  entidade: string,
  legadoId: number,
  profissionalLegadoId: number | null,
): Promise<string | null> {
  const id =
    profissionalLegadoId == null
      ? null
      : await ctx.idDeOutroDominio('profissionais', profissionalLegadoId);
  if (!id) ctx.recusar(entidade, legadoId, MOTIVOS_RECUSA_AGENDA.profissionalNaoMigrado);
  return id;
}

export async function carregarHorarios(
  ctx: ContextoMigracao,
  fonte: FonteLegado,
  { tenantId }: OpcoesCarga,
): Promise<void> {
  const linhas = await fonte.consultar<HorarioLegadoLinha>(
    `select id, profissional_id, dia_semana, hora_inicio, hora_fim, intervalo_inicio,
            intervalo_fim, ativo, created_at
       from horarios where tenant_id = $1 order by id`,
    [tenantId],
  );
  for (const linha of linhas) {
    const horario = montarHorarioLegado(linha);
    if (!horario) {
      ctx.recusar('horarios', linha.id, MOTIVOS_RECUSA_AGENDA.horarioInvalido);
      continue;
    }
    const profissionalId = await profissionalOuRecusa(
      ctx,
      'horarios',
      linha.id,
      linha.profissional_id,
    );
    if (!profissionalId) continue;
    await ctx.upsertPorLegadoId('horarios', linha.id, { ...horario, profissionalId });
  }
}

export async function carregarBloqueios(
  ctx: ContextoMigracao,
  fonte: FonteLegado,
  { tenantId }: OpcoesCarga,
): Promise<void> {
  const linhas = await fonte.consultar<BloqueioLegadoLinha>(
    `select id, profissional_id, data_inicio, data_fim, motivo, recorrente, created_at
       from bloqueios where tenant_id = $1 order by id`,
    [tenantId],
  );
  for (const linha of linhas) {
    const profissionalId = await profissionalOuRecusa(
      ctx,
      'bloqueios',
      linha.id,
      linha.profissional_id,
    );
    if (!profissionalId) continue;
    const bloqueio = montarBloqueioLegado(linha);
    await ctx.upsertPorLegadoId('bloqueios', linha.id, { ...bloqueio.dados, profissionalId });
    for (const aviso of bloqueio.avisos) ctx.avisar('bloqueios', linha.id, aviso);
  }
}

export async function carregarPacotes(
  ctx: ContextoMigracao,
  fonte: FonteLegado,
  { tenantId }: OpcoesCarga,
): Promise<void> {
  const pacotes = await fonte.consultar<PacoteLegadoLinha>(
    `select id, cliente_id, profissional_id, nome, descricao, quantidade_total, quantidade_usada,
            valor_total::text as valor_total, data_inicio, data_vencimento, status, observacoes,
            created_at, updated_at
       from pacotes where tenant_id = $1 order by id`,
    [tenantId],
  );
  for (const linha of pacotes) {
    const dados = montarPacoteLegado(linha);
    if (!dados) {
      ctx.recusar('pacotes', linha.id, MOTIVOS_RECUSA_AGENDA.semNome);
      continue;
    }
    const pacienteId = await ctx.idDeOutroDominio('clientes', linha.cliente_id);
    if (!pacienteId) {
      ctx.recusar('pacotes', linha.id, MOTIVOS_RECUSA_AGENDA.pacienteNaoMigrado);
      continue;
    }
    const profissionalId =
      linha.profissional_id == null
        ? null
        : await ctx.idDeOutroDominio('profissionais', linha.profissional_id);
    if (linha.profissional_id != null && !profissionalId) {
      ctx.avisar('pacotes', linha.id, 'PROFISSIONAL_NAO_MIGRADO');
    }
    await ctx.upsertPorLegadoId('pacotes', linha.id, { ...dados, pacienteId, profissionalId });
  }

  const itens = await fonte.consultar<PacoteItemLegadoLinha>(
    `select id, pacote_id, produto_id, nome, quantidade_total, valor_unitario::text as valor_unitario
       from pacote_itens where tenant_id = $1 order by pacote_id, id`,
    [tenantId],
  );
  const posicoes = new Map<number, number>();
  for (const linha of itens) {
    const pacoteId = await ctx.novoIdSeMigrado('pacotes', linha.pacote_id);
    if (!pacoteId) {
      ctx.recusar('pacote_itens', linha.id, MOTIVOS_RECUSA_AGENDA.pacoteNaoMigrado);
      continue;
    }
    const produtoId =
      linha.produto_id == null ? null : await ctx.idDeOutroDominio('produtos', linha.produto_id);
    if (!produtoId) {
      ctx.recusar('pacote_itens', linha.id, MOTIVOS_RECUSA_AGENDA.itemSemProduto);
      continue;
    }
    const posicao = posicoes.get(linha.pacote_id) ?? 0;
    posicoes.set(linha.pacote_id, posicao + 1);
    await ctx.upsertPorLegadoId('pacote_itens', linha.id, {
      ...montarPacoteItemLegado(linha, posicao),
      pacoteId,
      produtoId,
    });
  }
}

export async function carregarAgendamentos(
  ctx: ContextoMigracao,
  fonte: FonteLegado,
  { tenantId }: OpcoesCarga,
  tipos: TiposPorNome,
): Promise<void> {
  const linhas = await fonte.consultar<AgendamentoLegadoLinha>(
    `select id, cliente_id, profissional_id, data_hora, duracao, status, tipo, observacoes,
            valor::text as valor, confirmado, data_confirmacao, cancelado_em, motivo_cancelamento,
            recorrencia_id, pacote_id, produto_id, convenio_id, created_at, updated_at
       from agendamentos where tenant_id = $1 order by id`,
    [tenantId],
  );
  const outro = await ctx.prisma.motivoCancelamento.findFirst({
    where: { tipo: 'CONSULTA', codigo: 'outro', ...SEM_EXCLUIDOS },
    select: { id: true, nome: true },
  });

  for (const linha of linhas) {
    const montado = montarAgendamentoLegado(linha);
    if ('recusa' in montado) {
      recusarAgendamento(ctx, linha, montado.recusa);
      continue;
    }
    // Data anterior a 2000 (os agendamentos de 1968 e 1981) migra como está, com aviso.
    ctx.conferirData('agendamentos', linha.id, 'inicio', montado.dados.inicio as Date);
    const pacienteId = await ctx.idDeOutroDominio('clientes', linha.cliente_id);
    const profissionalId = await ctx.idDeOutroDominio('profissionais', linha.profissional_id);
    if (!pacienteId || !profissionalId) {
      recusarAgendamento(
        ctx,
        linha,
        pacienteId
          ? MOTIVOS_RECUSA_AGENDA.profissionalNaoMigrado
          : MOTIVOS_RECUSA_AGENDA.pacienteNaoMigrado,
      );
      continue;
    }
    const referencias = await referenciasDoAgendamento(ctx, linha, montado.nomeTipo, tipos);
    const { novoId } = await ctx.upsertPorLegadoId('agendamentos', linha.id, {
      ...montado.dados,
      pacienteId,
      profissionalId,
      ...referencias,
    });
    if (montado.cancelado) {
      const cancelamento = montarCancelamentoLegado(linha);
      await ctx.upsertPorLegadoId('agendamentos:cancelamentos', linha.id, {
        tipo: 'CONSULTA',
        entidade: 'Agendamento',
        entidadeId: novoId,
        motivoId: outro?.id ?? null,
        motivoNome: outro?.nome ?? 'Outro',
        observacao: cancelamento.observacao,
        canceladoEm: cancelamento.canceladoEm,
        profissionalId,
      });
    }
  }
}

/** Recusa o agendamento e, se ele é cancelado, o cancelamento que ele geraria. */
function recusarAgendamento(
  ctx: ContextoMigracao,
  linha: AgendamentoLegadoLinha,
  motivo: string,
): void {
  ctx.recusar('agendamentos', linha.id, motivo);
  if ((linha.status ?? '').trim().toLowerCase() === 'cancelado') {
    ctx.recusar(
      'agendamentos:cancelamentos',
      linha.id,
      MOTIVOS_RECUSA_AGENDA.agendamentoNaoMigrado,
    );
  }
}

/**
 * FKs opcionais do agendamento: tipo (pelo nome), procedimento, convênio, pacote e série. A falta
 * de uma delas não impede a migração: o campo fica vazio e o relatório avisa.
 */
async function referenciasDoAgendamento(
  ctx: ContextoMigracao,
  linha: AgendamentoLegadoLinha,
  nomeTipo: string | null,
  tipos: TiposPorNome,
): Promise<Record<string, string | null>> {
  const opcional = async (
    entidade: string,
    legadoId: number | null,
    aviso: string,
    outroDominio = true,
  ): Promise<string | null> => {
    if (legadoId == null) return null;
    const id = outroDominio
      ? await ctx.idDeOutroDominio(entidade, legadoId)
      : await ctx.novoIdSeMigrado(entidade, legadoId);
    if (!id) ctx.avisar('agendamentos', linha.id, aviso);
    return id;
  };

  const tipoAgendamentoId = nomeTipo ? await tipos.id(nomeTipo) : null;
  if (nomeTipo && !tipoAgendamentoId) ctx.avisar('agendamentos', linha.id, 'TIPO_DESCONHECIDO');

  let recorrenciaId: string | null = null;
  if (linha.recorrencia_id != null) {
    recorrenciaId = await ctx.novoIdSeMigrado('agendamentos:recorrencias', linha.recorrencia_id);
    if (!recorrenciaId) {
      recorrenciaId = randomUUID();
      await ctx.vincular('agendamentos:recorrencias', linha.recorrencia_id, recorrenciaId);
    }
  }

  return {
    tipoAgendamentoId,
    produtoId: await opcional('produtos', linha.produto_id, 'PRODUTO_NAO_MIGRADO'),
    convenioFormaPagamentoId: await opcional(
      'formas_pgto',
      linha.convenio_id,
      'CONVENIO_NAO_MIGRADO',
    ),
    pacoteId: await opcional('pacotes', linha.pacote_id, 'PACOTE_NAO_MIGRADO', false),
    recorrenciaId,
  };
}

/**
 * Histórico de confirmações (#288). Os reenvios da mesma etapa viram tentativas sequenciais, na
 * ordem de envio do legado. As respostas vão para `RespostaConfirmacao`.
 */
export async function carregarConfirmacoes(
  ctx: ContextoMigracao,
  fonte: FonteLegado,
  { tenantId }: OpcoesCarga,
): Promise<void> {
  const linhas = await fonte.consultar<ConfirmacaoLegadoLinha>(
    `select id, agendamento_id, canal, status, mensagem, respondido_em, created_at
       from confirmacoes_agendamentos where tenant_id = $1
      order by agendamento_id, created_at, id`,
    [tenantId],
  );
  const tentativas = new Map<string, number>();
  for (const linha of linhas) {
    const classificada = classificarConfirmacaoLegado(linha);
    const entidade =
      classificada?.destino === 'resposta'
        ? 'confirmacoes_agendamentos:respostas'
        : 'confirmacoes_agendamentos:envios';
    if (!classificada) {
      ctx.recusar(entidade, linha.id, MOTIVOS_RECUSA_AGENDA.confirmacaoDesconhecida);
      continue;
    }
    const agendamentoId = await ctx.novoIdSeMigrado('agendamentos', linha.agendamento_id);
    if (!agendamentoId) {
      ctx.recusar(entidade, linha.id, MOTIVOS_RECUSA_AGENDA.agendamentoNaoMigrado);
      continue;
    }

    if (classificada.destino === 'resposta') {
      await ctx.upsertPorLegadoId(entidade, linha.id, {
        agendamentoId,
        tipo: classificada.tipo,
        canal: classificada.canal,
        respondidoEm: classificada.respondidoEm,
        createdAt: classificada.createdAt,
      });
      continue;
    }

    const chave = `${linha.agendamento_id}:${classificada.etapa}`;
    const tentativa = (tentativas.get(chave) ?? 0) + 1;
    tentativas.set(chave, tentativa);
    const dados = {
      agendamentoId,
      etapa: classificada.etapa,
      status: classificada.status,
      tentativa,
      erro: classificada.erro,
      manual: classificada.manual,
      createdAt: classificada.createdAt,
    };
    // Envio que o sistema novo já fez para este agendamento ocupa a tentativa: não sobrescreve.
    if (!(await ctx.novoIdSeMigrado(entidade, linha.id))) {
      const ocupado = await ctx.prisma.envioConfirmacao.findUnique({
        where: {
          agendamentoId_etapa_tentativa: {
            agendamentoId,
            etapa: classificada.etapa,
            tentativa,
          },
        },
        select: { id: true },
      });
      if (ocupado) {
        ctx.recusar(entidade, linha.id, MOTIVOS_RECUSA_AGENDA.envioJaRegistrado);
        continue;
      }
    }
    await ctx.upsertPorLegadoId(entidade, linha.id, dados);
  }
}

export async function carregarUsosDePacote(
  ctx: ContextoMigracao,
  fonte: FonteLegado,
  { tenantId }: OpcoesCarga,
): Promise<void> {
  const linhas = await fonte.consultar<{
    id: number;
    pacote_id: number;
    agendamento_id: number | null;
    pacote_item_id: number | null;
    profissional_id: number | null;
    agendamento_profissional_id: number | null;
    data_uso: string | null;
    quantidade: number | null;
    observacoes: string | null;
    created_at: string | null;
  }>(
    `select u.id, u.pacote_id, u.agendamento_id, u.pacote_item_id, u.profissional_id,
            a.profissional_id as agendamento_profissional_id, u.data_uso, u.quantidade,
            u.observacoes, u.created_at
       from pacote_utilizacoes u left join agendamentos a on a.id = u.agendamento_id
      where u.tenant_id = $1 order by u.id`,
    [tenantId],
  );
  for (const linha of linhas) {
    const pacoteId = await ctx.novoIdSeMigrado('pacotes', linha.pacote_id);
    if (!pacoteId) {
      ctx.recusar('pacote_utilizacoes', linha.id, MOTIVOS_RECUSA_AGENDA.pacoteNaoMigrado);
      continue;
    }
    const profissionalId = await profissionalOuRecusa(
      ctx,
      'pacote_utilizacoes',
      linha.id,
      linha.profissional_id ?? linha.agendamento_profissional_id,
    );
    if (!profissionalId) continue;
    const agendamentoId =
      linha.agendamento_id == null
        ? null
        : await ctx.novoIdSeMigrado('agendamentos', linha.agendamento_id);
    if (linha.agendamento_id != null && !agendamentoId) {
      ctx.avisar('pacote_utilizacoes', linha.id, 'AGENDAMENTO_NAO_MIGRADO');
    }
    const quando = linha.data_uso ?? linha.created_at;
    const datas = datasOriginais(linha.created_at, null);
    await ctx.upsertPorLegadoId('pacote_utilizacoes', linha.id, {
      pacoteId,
      profissionalId,
      agendamentoId,
      pacoteItemId:
        linha.pacote_item_id == null
          ? null
          : await ctx.novoIdSeMigrado('pacote_itens', linha.pacote_item_id),
      quantidade: linha.quantidade ?? 1,
      observacoes: textoLegado(linha.observacoes),
      ...(quando ? { dataUso: datasOriginais(quando, null).createdAt } : {}),
      ...datas,
    });
  }
}

import type { OpcoesCarga } from './carga-cadastros';
import { canalLegado } from './carga-whatsapp';
import type { ContextoMigracao } from './contexto-migracao';
import {
  codigoOpcaoNegocio,
  montarEnvioLegado,
  montarEstagioLegado,
  montarMensagemAutoLegado,
  montarNegocioLegado,
  montarOpcaoCrm,
  montarPesquisaLegado,
  type EnvioLegadoLinha,
  type EstagioLegadoLinha,
  type MensagemAutoLegadoLinha,
  type NegocioLegadoLinha,
  type OpcaoCrmLegadoLinha,
  type PesquisaLegadoLinha,
} from './crm-legado';
import { textoLegado } from './cadastros-legado';
import { datasOriginais } from './catalogos-legado';
import { contarNoLegado, type FonteLegado } from './fonte-legado';
import type { EntidadeLegado } from './plano-de-carga';

/**
 * Domínio `crm` da migração (#178): opções do CRM (origens e motivos de perda), funil e negócios
 * (#295), Pesquisa NPS (#296) e a mensagem automática de aniversário com o histórico de envios
 * (#298). Pré-requisitos: `cadastros` (pacientes, usuários e profissionais), `agenda` e
 * `prontuario` (agendamentos e atendimentos, para ligar a pesquisa).
 *
 * - `crm_opcoes` vira duas entidades: `crm_opcoes:origem` (lista única com as origens de cliente)
 *   e `crm_opcoes:motivo_perda`. Os 6 tipos de atividade não migram: a tabela `atividades` está
 *   vazia e o novo usa um enum fixo (dev, 03/12/2026).
 * - Origem, motivo, funil, estágio e mensagem automática que já existem no novo (mesmo código ou
 *   nome) só são vinculados.
 */
export const ENTIDADES_CRM: readonly EntidadeLegado[] = [
  { nome: 'crm_opcoes:origem', modelo: 'origemCliente' },
  { nome: 'crm_opcoes:motivo_perda', modelo: 'motivoPerda' },
  { nome: 'pipelines', modelo: 'pipeline' },
  { nome: 'estagios', modelo: 'estagioPipeline', dependeDe: ['pipelines'] },
  {
    nome: 'negocios',
    modelo: 'negocio',
    dependeDe: ['estagios', 'crm_opcoes:origem', 'crm_opcoes:motivo_perda'],
  },
  { nome: 'pesquisa_satisfacao', modelo: 'pesquisaNps' },
  { nome: 'mensagens_auto', modelo: 'mensagemAutomatica' },
  { nome: 'campanha_envios_log', modelo: 'envioCampanha', dependeDe: ['mensagens_auto'] },
];

export const MOTIVOS_RECUSA_CRM = {
  opcaoSemNome: 'OPCAO_SEM_NOME',
  pipelineSemNome: 'PIPELINE_SEM_NOME',
  pipelineNaoMigrado: 'PIPELINE_NAO_MIGRADO',
  estagioNaoMigrado: 'ESTAGIO_NAO_MIGRADO',
  automacaoNaoMigrada: 'AUTOMACAO_NAO_MIGRADA',
  pacienteNaoMigrado: 'PACIENTE_NAO_MIGRADO',
  envioRepetidoNoDia: 'ENVIO_REPETIDO_NO_DIA',
} as const;

/** Lembrete do relatório: a automação entra no canal "Legado", que não envia (dev, 03/12/2026). */
export const AVISO_TROCAR_CANAL = 'TROCAR_CANAL_ANTES_DO_CORTE';

const CONTAGENS: Readonly<Record<string, string>> = {
  'crm_opcoes:origem':
    "select count(*)::text as total from crm_opcoes where tenant_id = $1 and tipo = 'origem'",
  'crm_opcoes:motivo_perda':
    "select count(*)::text as total from crm_opcoes where tenant_id = $1 and tipo = 'motivo_perda'",
  pipelines: 'select count(*)::text as total from pipelines where tenant_id = $1',
  estagios: 'select count(*)::text as total from estagios where tenant_id = $1',
  negocios: 'select count(*)::text as total from negocios where tenant_id = $1',
  pesquisa_satisfacao:
    'select count(*)::text as total from pesquisa_satisfacao where tenant_id = $1',
  mensagens_auto: 'select count(*)::text as total from mensagens_auto where tenant_id = $1',
  campanha_envios_log:
    'select count(*)::text as total from campanha_envios_log where tenant_id = $1',
};

export async function contagensCrm(
  fonte: FonteLegado,
  { tenantId }: OpcoesCarga,
): Promise<Record<string, number>> {
  return contarNoLegado(fonte, tenantId, CONTAGENS);
}

export async function carregarCrm(
  ctx: ContextoMigracao,
  fonte: FonteLegado,
  opcoes: OpcoesCarga,
): Promise<void> {
  await ctx.exigirDominio('cadastros', ['clientes', 'usuarios', 'profissionais']);
  await ctx.exigirDominio('agenda', ['agendamentos']);
  await ctx.exigirDominio('prontuario', ['evolucoes_atendimento:atendimentos']);
  const origens = await carregarOrigens(ctx, fonte, opcoes);
  const motivos = await carregarMotivosPerda(ctx, fonte, opcoes);
  const pipelines = await carregarPipelines(ctx, fonte, opcoes);
  const estagios = await carregarEstagios(ctx, fonte, opcoes, pipelines);
  await carregarNegocios(ctx, fonte, opcoes, { pipelines, estagios, origens, motivos });
  await carregarPesquisas(ctx, fonte, opcoes);
  const automacoes = await carregarMensagensAuto(ctx, fonte, opcoes);
  await carregarEnvios(ctx, fonte, opcoes, automacoes);
}

// ---------------------------------------------------------------- opções do CRM

type ModeloOpcao = 'origemCliente' | 'motivoPerda';

interface DelegateOpcao {
  findFirst(args: unknown): Promise<{ id: string; ordem: number } | null>;
  findUnique(args: unknown): Promise<{ ordem: number } | null>;
  aggregate(args: unknown): Promise<{ _max: { ordem: number | null } }>;
}

/**
 * Ordem do registro: a mesma ao reexecutar (sem falso "alterado"); na criação, depois do último da
 * lista, como o cadastro faz.
 */
async function ordemNoFim(
  delegate: DelegateOpcao,
  novoId: string | null,
  proxima: { valor: number | null },
): Promise<number> {
  if (novoId) {
    const atual = await delegate.findUnique({ where: { id: novoId }, select: { ordem: true } });
    if (atual) return atual.ordem;
  }
  if (proxima.valor === null) {
    const { _max } = await delegate.aggregate({ _max: { ordem: true } });
    proxima.valor = (_max.ordem ?? 0) + 1;
  }
  return proxima.valor++;
}

/**
 * Opções de um tipo de `crm_opcoes` → origem de cliente ou motivo de perda. A que já existe com o
 * mesmo código (gerado do nome ou igual ao valor do legado) só é vinculada. Devolve o id novo de
 * cada valor do legado (a chave gravada no negócio).
 */
async function carregarOpcoes(
  ctx: ContextoMigracao,
  fonte: FonteLegado,
  tenantId: number,
  tipo: 'origem' | 'motivo_perda',
  modelo: ModeloOpcao,
): Promise<Map<string, string>> {
  const entidade = `crm_opcoes:${tipo}`;
  const delegate = (ctx.prisma as unknown as Record<ModeloOpcao, DelegateOpcao>)[modelo];
  const linhas = await fonte.consultar<OpcaoCrmLegadoLinha>(
    `select id, valor, label, ativo, created_at
       from crm_opcoes where tenant_id = $1 and tipo = $2 order by posicao, id`,
    [tenantId, tipo],
  );
  const porValor = new Map<string, string>();
  const proxima = { valor: null as number | null };
  for (const linha of linhas) {
    const opcao = montarOpcaoCrm(linha);
    if (!opcao) {
      ctx.recusar(entidade, linha.id, MOTIVOS_RECUSA_CRM.opcaoSemNome);
      continue;
    }
    const valor = textoLegado(linha.valor);
    const existente =
      (await origemDeCadastros(ctx, entidade, linha.id)) ??
      (await ctx.vinculoExistente(entidade, linha.id, async () => {
        const registro = await delegate.findFirst({
          where: { codigo: { in: [opcao.codigo, valor ?? opcao.codigo] }, deletedAt: null },
          select: { id: true, ordem: true },
        });
        return registro?.id ?? null;
      }));
    let novoId: string;
    if (existente) {
      await ctx.vincular(entidade, linha.id, existente);
      novoId = existente;
    } else {
      const ordem = await ordemNoFim(
        delegate,
        await ctx.novoIdSeMigrado(entidade, linha.id),
        proxima,
      );
      const { ativa, ...base } = opcao;
      const dados = modelo === 'origemCliente' ? { ...base, ativa, ordem } : { ...base, ordem };
      novoId = (await ctx.upsertPorLegadoId(entidade, linha.id, dados)).novoId;
    }
    if (valor) porValor.set(valor, novoId);
  }
  return porValor;
}

/**
 * Ao reexecutar: a opção vinculada a uma origem que o domínio `cadastros` migrou (`origens_cliente`)
 * continua só vinculada. Sem isso, o `CREATE` do `system` daquela origem faria a opção do CRM
 * sobrescrevê-la.
 */
async function origemDeCadastros(
  ctx: ContextoMigracao,
  entidade: string,
  legadoId: number,
): Promise<string | null> {
  const novoId = await ctx.novoIdSeMigrado(entidade, legadoId);
  if (!novoId) return null;
  const deOutraEntidade = await ctx.prisma.migracaoLegadoId.findFirst({
    where: { novoId, entidade: { not: entidade } },
    select: { id: true },
  });
  return deOutraEntidade ? novoId : null;
}

async function carregarOrigens(
  ctx: ContextoMigracao,
  fonte: FonteLegado,
  { tenantId }: OpcoesCarga,
): Promise<Map<string, string>> {
  return carregarOpcoes(ctx, fonte, tenantId, 'origem', 'origemCliente');
}

async function carregarMotivosPerda(
  ctx: ContextoMigracao,
  fonte: FonteLegado,
  { tenantId }: OpcoesCarga,
): Promise<Map<string, string>> {
  return carregarOpcoes(ctx, fonte, tenantId, 'motivo_perda', 'motivoPerda');
}

// ---------------------------------------------------------------- funil

/**
 * Funis; o que já existe com o mesmo nome no novo só é vinculado. O legado tem `ativo=false` no
 * único funil, mas ele migra visível (#295), porque o novo não tem a flag.
 */
async function carregarPipelines(
  ctx: ContextoMigracao,
  fonte: FonteLegado,
  { tenantId }: OpcoesCarga,
): Promise<Map<number, string>> {
  const linhas = await fonte.consultar<{
    id: number;
    nome: string | null;
    created_at: string | null;
    updated_at: string | null;
  }>('select id, nome, created_at, updated_at from pipelines where tenant_id = $1 order by id', [
    tenantId,
  ]);
  const pipelines = new Map<number, string>();
  const proxima = { valor: null as number | null };
  const delegate = ctx.prisma.pipeline as unknown as DelegateOpcao;
  for (const linha of linhas) {
    const nome = textoLegado(linha.nome);
    if (!nome) {
      ctx.recusar('pipelines', linha.id, MOTIVOS_RECUSA_CRM.pipelineSemNome);
      continue;
    }
    const existente = await ctx.vinculoExistente('pipelines', linha.id, async () => {
      const registro = await ctx.prisma.pipeline.findFirst({
        where: { nome: { equals: nome, mode: 'insensitive' }, deletedAt: null },
        select: { id: true },
      });
      return registro?.id ?? null;
    });
    if (existente) {
      await ctx.vincular('pipelines', linha.id, existente);
      pipelines.set(linha.id, existente);
      continue;
    }
    const ordem = await ordemNoFim(
      delegate,
      await ctx.novoIdSeMigrado('pipelines', linha.id),
      proxima,
    );
    const { novoId } = await ctx.upsertPorLegadoId('pipelines', linha.id, {
      nome,
      ordem,
      ...datasOriginais(linha.created_at, linha.updated_at),
    });
    pipelines.set(linha.id, novoId);
  }
  return pipelines;
}

/**
 * Estágios na ordem do legado (posição e id, porque há posições repetidas). O estágio que já existe
 * com o mesmo nome no funil só é vinculado.
 */
async function carregarEstagios(
  ctx: ContextoMigracao,
  fonte: FonteLegado,
  { tenantId }: OpcoesCarga,
  pipelines: Map<number, string>,
): Promise<Map<number, string>> {
  const linhas = await fonte.consultar<EstagioLegadoLinha>(
    `select id, pipeline_id, nome, cor, marco, created_at, updated_at
       from estagios where tenant_id = $1 order by pipeline_id, posicao, id`,
    [tenantId],
  );
  const estagios = new Map<number, string>();
  const ordens = new Map<number, number>();
  for (const linha of linhas) {
    const ordem = (ordens.get(linha.pipeline_id) ?? 0) + 1;
    ordens.set(linha.pipeline_id, ordem);
    const pipelineId = pipelines.get(linha.pipeline_id);
    if (!pipelineId) {
      ctx.recusar('estagios', linha.id, MOTIVOS_RECUSA_CRM.pipelineNaoMigrado);
      continue;
    }
    const estagio = montarEstagioLegado(linha, ordem);
    if (!estagio.ok) {
      ctx.recusar('estagios', linha.id, estagio.codigo);
      continue;
    }
    const existente = await ctx.vinculoExistente('estagios', linha.id, async () => {
      const registro = await ctx.prisma.estagioPipeline.findFirst({
        where: {
          pipelineId,
          nome: { equals: estagio.dados.nome as string, mode: 'insensitive' },
          deletedAt: null,
        },
        select: { id: true },
      });
      return registro?.id ?? null;
    });
    if (existente) {
      await ctx.vincular('estagios', linha.id, existente);
      estagios.set(linha.id, existente);
      continue;
    }
    const { novoId } = await ctx.upsertPorLegadoId('estagios', linha.id, {
      ...estagio.dados,
      pipelineId,
    });
    estagios.set(linha.id, novoId);
  }
  return estagios;
}

// ---------------------------------------------------------------- negócios

interface MapasNegocio {
  pipelines: Map<number, string>;
  estagios: Map<number, string>;
  origens: Map<string, string>;
  motivos: Map<string, string>;
}

/**
 * Negócios (#295): o cliente vira contato do tipo paciente. Origem e motivo pelo código da opção do
 * CRM; motivo fora da lista ("Não informado") fica vazio, com aviso.
 */
async function carregarNegocios(
  ctx: ContextoMigracao,
  fonte: FonteLegado,
  { tenantId }: OpcoesCarga,
  mapas: MapasNegocio,
): Promise<void> {
  const linhas = await fonte.consultar<NegocioLegadoLinha>(
    `select id, pipeline_id, estagio_id, cliente_id, responsavel_id, titulo, valor::text as valor,
            data_previsao_fechamento, status, motivo_perda, observacoes, origem, indicado_por,
            data_primeiro_contato, data_visita, data_proposta, data_contrato, created_at, updated_at
       from negocios where tenant_id = $1 order by id`,
    [tenantId],
  );
  for (const linha of linhas) {
    const pipelineId = mapas.pipelines.get(linha.pipeline_id);
    const estagioId = mapas.estagios.get(linha.estagio_id);
    if (!pipelineId || !estagioId) {
      ctx.recusar('negocios', linha.id, MOTIVOS_RECUSA_CRM.estagioNaoMigrado);
      continue;
    }
    const negocio = montarNegocioLegado(linha);
    if (!negocio.ok) {
      ctx.recusar('negocios', linha.id, negocio.codigo);
      continue;
    }
    for (const aviso of negocio.avisos) ctx.avisar('negocios', linha.id, aviso);
    const contatoId = await idOuAviso(ctx, 'clientes', linha.cliente_id, linha.id, 'PACIENTE');
    const responsavelId = await idOuAviso(
      ctx,
      'usuarios',
      linha.responsavel_id,
      linha.id,
      'RESPONSAVEL',
    );
    await ctx.upsertPorLegadoId('negocios', linha.id, {
      ...negocio.dados,
      pipelineId,
      estagioId,
      contatoTipo: contatoId ? 'PACIENTE' : null,
      contatoId,
      responsavelId,
      origemClienteId: opcaoOuAviso(ctx, mapas.origens, linha.origem, linha.id, 'ORIGEM'),
      motivoPerdaId: opcaoOuAviso(ctx, mapas.motivos, linha.motivo_perda, linha.id, 'MOTIVO_PERDA'),
    });
  }
}

/** Id novo de outro domínio; FK preenchida no legado sem de-para vira aviso `<ROTULO>_NAO_MIGRADO`. */
async function idOuAviso(
  ctx: ContextoMigracao,
  entidade: string,
  legadoId: number | null,
  negocioId: number,
  rotulo: string,
): Promise<string | null> {
  if (legadoId == null) return null;
  const novoId = await ctx.idDeOutroDominio(entidade, legadoId);
  if (!novoId) ctx.avisar('negocios', negocioId, `${rotulo}_NAO_MIGRADO`);
  return novoId;
}

/** Opção do CRM pelo código; código fora da lista vira aviso `<ROTULO>_FORA_DA_LISTA` (#295). */
function opcaoOuAviso(
  ctx: ContextoMigracao,
  mapa: Map<string, string>,
  valor: string | null | undefined,
  negocioId: number,
  rotulo: string,
): string | null {
  const codigo = codigoOpcaoNegocio(valor);
  if (!codigo) return null;
  const novoId = mapa.get(codigo);
  if (!novoId) ctx.avisar('negocios', negocioId, `${rotulo}_FORA_DA_LISTA`);
  return novoId ?? null;
}

// ---------------------------------------------------------------- Pesquisa NPS

/**
 * Pesquisas respondidas (#296), com paciente, profissional e data originais. A ligação é o
 * atendimento sintético do agendamento (domínio `prontuario`) e, sempre, o agendamento. O
 * atendimento que já tem outra pesquisa fica só com o agendamento (o atendimento é único).
 */
async function carregarPesquisas(
  ctx: ContextoMigracao,
  fonte: FonteLegado,
  { tenantId }: OpcoesCarga,
): Promise<void> {
  const linhas = await fonte.consultar<PesquisaLegadoLinha>(
    `select id, agendamento_id, cliente_id, profissional_id, nota, comentario, status, enviado_em,
            respondido_em, created_at
       from pesquisa_satisfacao where tenant_id = $1 order by id`,
    [tenantId],
  );
  for (const linha of linhas) {
    const pesquisa = montarPesquisaLegado(linha);
    if (!pesquisa.ok) {
      ctx.recusar('pesquisa_satisfacao', linha.id, pesquisa.codigo);
      continue;
    }
    const vinculo = async (entidade: string, legadoId: number | null, rotulo: string) => {
      if (legadoId == null) return null;
      const novoId = await ctx.idDeOutroDominio(entidade, legadoId);
      if (!novoId) ctx.avisar('pesquisa_satisfacao', linha.id, `${rotulo}_NAO_MIGRADO`);
      return novoId;
    };
    const pacienteId = await vinculo('clientes', linha.cliente_id, 'PACIENTE');
    const profissionalId = await vinculo('profissionais', linha.profissional_id, 'PROFISSIONAL');
    const agendamentoId = await vinculo('agendamentos', linha.agendamento_id, 'AGENDAMENTO');
    const atendimentoId = await atendimentoLivre(ctx, linha);
    await ctx.upsertPorLegadoId('pesquisa_satisfacao', linha.id, {
      ...pesquisa.dados,
      atendimentoId,
      agendamentoId,
      pacienteId,
      profissionalId,
    });
  }
}

/** Atendimento sintético do agendamento, se ele existe e não tem outra pesquisa. */
async function atendimentoLivre(
  ctx: ContextoMigracao,
  linha: PesquisaLegadoLinha,
): Promise<string | null> {
  if (linha.agendamento_id == null) return null;
  const atendimentoId = await ctx.idDeOutroDominio(
    'evolucoes_atendimento:atendimentos',
    linha.agendamento_id,
  );
  if (!atendimentoId) return null;
  const propria = await ctx.novoIdSeMigrado('pesquisa_satisfacao', linha.id);
  const outra = await ctx.prisma.pesquisaNps.findFirst({
    where: { atendimentoId, ...(propria ? { id: { not: propria } } : {}) },
    select: { id: true },
  });
  if (outra) {
    ctx.avisar('pesquisa_satisfacao', linha.id, 'ATENDIMENTO_COM_OUTRA_PESQUISA');
    return null;
  }
  return atendimentoId;
}

// ---------------------------------------------------------------- campanhas

/**
 * Mensagens automáticas (#298) no canal "Legado" (dev, 03/12/2026): ativas como no legado, com o
 * aviso para trocar o canal antes do corte. A que já existe com o mesmo nome só é vinculada.
 */
async function carregarMensagensAuto(
  ctx: ContextoMigracao,
  fonte: FonteLegado,
  { tenantId }: OpcoesCarga,
): Promise<Map<number, string>> {
  const linhas = await fonte.consultar<MensagemAutoLegadoLinha>(
    `select id, nome, tipo_mensagem, mensagem, filtro_clientes, dias_apos_compra, destino_tipo,
            horario_envio::text as horario_envio, dias_semana, ativo, ultimo_envio, created_at,
            updated_at
       from mensagens_auto where tenant_id = $1 order by id`,
    [tenantId],
  );
  const automacoes = new Map<number, string>();
  let canalId: string | null = null;
  for (const linha of linhas) {
    const automacao = montarMensagemAutoLegado(linha);
    if (!automacao.ok) {
      ctx.recusar('mensagens_auto', linha.id, automacao.codigo);
      continue;
    }
    const existente = await ctx.vinculoExistente('mensagens_auto', linha.id, async () => {
      const registro = await ctx.prisma.mensagemAutomatica.findFirst({
        where: {
          nome: { equals: automacao.dados.nome as string, mode: 'insensitive' },
          deletedAt: null,
        },
        select: { id: true },
      });
      return registro?.id ?? null;
    });
    if (existente) {
      await ctx.vincular('mensagens_auto', linha.id, existente);
      automacoes.set(linha.id, existente);
      continue;
    }
    canalId ??= await canalLegado(ctx);
    if (automacao.dados.ativa) ctx.avisar('mensagens_auto', linha.id, AVISO_TROCAR_CANAL);
    const { novoId } = await ctx.upsertPorLegadoId('mensagens_auto', linha.id, {
      ...automacao.dados,
      canalId,
    });
    automacoes.set(linha.id, novoId);
  }
  return automacoes;
}

/**
 * Histórico de envios (#298): um por paciente por dia (a unicidade do novo). No legado, 24 linhas de
 * 6 pacientes se repetem no mesmo dia: fica a primeira de cada dia e as outras são recusadas. O envio que já
 * existe no novo para o mesmo paciente e dia só é vinculado.
 */
async function carregarEnvios(
  ctx: ContextoMigracao,
  fonte: FonteLegado,
  { tenantId }: OpcoesCarga,
  automacoes: Map<number, string>,
): Promise<void> {
  const linhas = await fonte.consultar<EnvioLegadoLinha>(
    `select id, cliente_id, campanha_id, tipo, enviado_em
       from campanha_envios_log where tenant_id = $1 order by id`,
    [tenantId],
  );
  const vistos = new Set<string>();
  for (const linha of linhas) {
    const envio = montarEnvioLegado(linha);
    if (!envio.ok) {
      ctx.recusar('campanha_envios_log', linha.id, envio.codigo);
      continue;
    }
    const mensagemAutomaticaId =
      linha.campanha_id == null ? undefined : automacoes.get(linha.campanha_id);
    if (!mensagemAutomaticaId) {
      ctx.recusar('campanha_envios_log', linha.id, MOTIVOS_RECUSA_CRM.automacaoNaoMigrada);
      continue;
    }
    const pacienteId =
      linha.cliente_id == null ? null : await ctx.idDeOutroDominio('clientes', linha.cliente_id);
    if (!pacienteId) {
      ctx.recusar('campanha_envios_log', linha.id, MOTIVOS_RECUSA_CRM.pacienteNaoMigrado);
      continue;
    }
    const chave = `${mensagemAutomaticaId}|${pacienteId}|${envio.chaveDia}`;
    if (vistos.has(chave)) {
      ctx.recusar('campanha_envios_log', linha.id, MOTIVOS_RECUSA_CRM.envioRepetidoNoDia);
      continue;
    }
    vistos.add(chave);
    const dados = { ...envio.dados, mensagemAutomaticaId, pacienteId };
    const existente = await ctx.vinculoExistente('campanha_envios_log', linha.id, async () => {
      const registro = await ctx.prisma.envioCampanha.findFirst({
        where: { mensagemAutomaticaId, pacienteId, dia: envio.dados.dia as Date },
        select: { id: true },
      });
      return registro?.id ?? null;
    });
    if (existente) {
      await ctx.vincular('campanha_envios_log', linha.id, existente);
      continue;
    }
    await ctx.upsertPorLegadoId('campanha_envios_log', linha.id, dados);
  }
}

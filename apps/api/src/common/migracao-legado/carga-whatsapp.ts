import { rotuloOrigemAnuncio } from '../../modules/comercial-atendimento/whatsapp/anuncios-whatsapp.service';
import type { OpcoesCarga } from './carga-cadastros';
import type { ContextoMigracao } from './contexto-migracao';
import { converterTimestampLegado } from './datas-legado';
import { contarNoLegado, type FonteLegado } from './fonte-legado';
import type { EntidadeLegado } from './plano-de-carga';
import {
  agruparContatos,
  montarAnuncioLegado,
  montarConversaLegado,
  montarMensagemLegado,
  montarRegraAgenteLegado,
  montarTagLegado,
  originalDaEdicao,
  telefoneDaConversa,
  telefoneForaDoPadrao,
  type AnuncioLegadoLinha,
  type ConversaLegadoLinha,
  type MensagemLegadoLinha,
  type RegraAgenteLegadoLinha,
  type TagLegadoLinha,
} from './whatsapp-legado';

/**
 * Domínio `whatsapp` da migração (#178): tags, contatos e conversas, tags das conversas, mensagens
 * (#293), origem de anúncio (#294) e regras do agente (#297). Pré-requisito: `cadastros` (pacientes
 * e usuários).
 *
 * - `conversas:contato` usa o id da primeira conversa do número: um contato por telefone.
 * - As conversas vão para o canal "Legado", criado pela carga (o legado não tem canais, #173).
 * - `conversa_tags` não tem id no novo (chave conversa + tag): o de-para aponta para a conversa.
 * - Os eventos de edição de mensagem (`metadata.edicao_de`) entram na mensagem original.
 */
export const ENTIDADES_WHATSAPP: readonly EntidadeLegado[] = [
  { nome: 'tags', modelo: 'tagAtendimento' },
  { nome: 'conversas:contato', modelo: 'contatoWhatsapp' },
  { nome: 'conversas', modelo: 'conversaWhatsapp', dependeDe: ['conversas:contato'] },
  { nome: 'conversa_tags', modelo: 'conversaTag', dependeDe: ['conversas', 'tags'] },
  { nome: 'mensagens', modelo: 'mensagemWhatsapp', dependeDe: ['conversas'] },
  {
    nome: 'whatsapp_anuncio_origem',
    modelo: 'anuncioOrigemWhatsapp',
    dependeDe: ['conversas', 'mensagens'],
  },
  { nome: 'regras_agente', modelo: 'agenteRegra' },
];

export const MOTIVOS_RECUSA_WHATSAPP = {
  tagSemNome: 'TAG_SEM_NOME',
  statusDesconhecido: 'STATUS_DESCONHECIDO',
  semTelefone: 'SEM_TELEFONE',
  conversaNaoMigrada: 'CONVERSA_NAO_MIGRADA',
  tagNaoMigrada: 'TAG_NAO_MIGRADA',
  mensagemInvalida: 'REMETENTE_TIPO_OU_STATUS_DESCONHECIDO',
  edicaoIncorporada: 'EDICAO_INCORPORADA',
  semIdExterno: 'SEM_ID_EXTERNO',
} as const;

/** Canal que recebe as conversas do legado (sem número real; dev, #293). */
export const CANAL_LEGADO = { nome: 'Legado', numero: '' } as const;

const CONTAGENS: Readonly<Record<string, string>> = {
  tags: 'select count(*)::text as total from tags where tenant_id = $1',
  conversas: 'select count(*)::text as total from conversas where tenant_id = $1',
  conversa_tags: 'select count(*)::text as total from conversa_tags where tenant_id = $1',
  mensagens: 'select count(*)::text as total from mensagens where tenant_id = $1',
  whatsapp_anuncio_origem:
    'select count(*)::text as total from whatsapp_anuncio_origem where tenant_id = $1',
  regras_agente: 'select count(*)::text as total from regras_agente where tenant_id = $1',
};

async function lerConversas(fonte: FonteLegado, tenantId: number): Promise<ConversaLegadoLinha[]> {
  return fonte.consultar<ConversaLegadoLinha>(
    `select id, cliente_id, telefone_cliente, nome_cliente, foto_url, atendente_id, status,
            ultimo_mensagem_em, transferido_de, transferido_em, observacao_bot, created_at, updated_at
       from conversas where tenant_id = $1 order by id`,
    [tenantId],
  );
}

/** No legado, os contatos são os números distintos das conversas (normalizados). */
export async function contagensWhatsapp(
  fonte: FonteLegado,
  { tenantId }: OpcoesCarga,
): Promise<Record<string, number>> {
  const contagens = await contarNoLegado(fonte, tenantId, CONTAGENS);
  const conversas = await lerConversas(fonte, tenantId);
  return { ...contagens, 'conversas:contato': agruparContatos(conversas).size };
}

export async function carregarWhatsapp(
  ctx: ContextoMigracao,
  fonte: FonteLegado,
  opcoes: OpcoesCarga,
): Promise<void> {
  await ctx.exigirDominio('cadastros', ['clientes', 'usuarios']);
  const usuarios = new UsuariosDoLegado(ctx);
  const tags = await carregarTags(ctx, fonte, opcoes);
  const anuncios = await lerAnuncios(fonte, opcoes.tenantId);
  const conversas = await carregarConversas(ctx, fonte, opcoes, usuarios, anuncios);
  await carregarConversaTags(ctx, fonte, opcoes, conversas, tags, usuarios);
  const mensagens = await carregarMensagens(ctx, fonte, opcoes, conversas, usuarios);
  await carregarAnuncios(ctx, anuncios, conversas, mensagens);
  await carregarRegrasAgente(ctx, fonte, opcoes);
}

/** Usuário novo pelo id do legado, com cache (as mensagens repetem poucos atendentes). */
class UsuariosDoLegado {
  private readonly cache = new Map<number, string | null>();

  constructor(private readonly ctx: ContextoMigracao) {}

  async novoId(legadoId: number | null): Promise<string | null> {
    if (legadoId == null) return null;
    if (!this.cache.has(legadoId)) {
      this.cache.set(legadoId, await this.ctx.idDeOutroDominio('usuarios', legadoId));
    }
    return this.cache.get(legadoId)!;
  }
}

/** Tags de atendimento; a que já existe com o mesmo nome no novo só é vinculada. */
async function carregarTags(
  ctx: ContextoMigracao,
  fonte: FonteLegado,
  { tenantId }: OpcoesCarga,
): Promise<Map<number, string>> {
  const linhas = await fonte.consultar<TagLegadoLinha>(
    'select id, nome, cor, ativo, created_at from tags where tenant_id = $1 order by id',
    [tenantId],
  );
  const tags = new Map<number, string>();
  for (const linha of linhas) {
    const dados = montarTagLegado(linha);
    if (!dados) {
      ctx.recusar('tags', linha.id, MOTIVOS_RECUSA_WHATSAPP.tagSemNome);
      continue;
    }
    const existente = await ctx.vinculoExistente('tags', linha.id, async () => {
      const tag = await ctx.prisma.tagAtendimento.findFirst({
        where: { nome: { equals: dados.nome as string, mode: 'insensitive' }, deletedAt: null },
        select: { id: true },
      });
      return tag?.id ?? null;
    });
    if (existente) {
      await ctx.vincular('tags', linha.id, existente);
      tags.set(linha.id, existente);
      continue;
    }
    tags.set(linha.id, (await ctx.upsertPorLegadoId('tags', linha.id, dados)).novoId);
  }
  return tags;
}

/** Canal "Legado": o mesmo a cada execução (não excluído, mesmo nome e número vazio). */
export async function canalLegado(ctx: ContextoMigracao): Promise<string> {
  const existente = await ctx.prisma.canalWhatsapp.findFirst({
    where: { ...CANAL_LEGADO, deletedAt: null },
    select: { id: true },
  });
  if (existente) return existente.id;
  return (await ctx.criarAuditado('canalWhatsapp', 'CanalWhatsapp', { ...CANAL_LEGADO })).id;
}

type ResumoAnuncio = {
  anuncioOrigem: string;
  anuncioTitulo: string | null;
  anuncioUrl: string | null;
};

/** Resumo do clique mais recente de cada conversa, como o `AnunciosWhatsappService` grava. */
function resumosDeAnuncio(anuncios: readonly AnuncioLegadoLinha[]): Map<number, ResumoAnuncio> {
  const recentes = new Map<number, AnuncioLegadoLinha>();
  for (const anuncio of anuncios) {
    const atual = recentes.get(anuncio.conversa_id);
    if (!atual || new Date(anuncio.criado_em) >= new Date(atual.criado_em)) {
      recentes.set(anuncio.conversa_id, anuncio);
    }
  }
  return new Map(
    [...recentes].map(([conversaId, anuncio]) => [
      conversaId,
      {
        anuncioOrigem: rotuloOrigemAnuncio(anuncio.source_app ?? ''),
        anuncioTitulo: anuncio.titulo?.trim() || null,
        anuncioUrl: anuncio.source_url?.trim() || null,
      },
    ]),
  );
}

/** Contatos (um por número) e conversas. Devolve a conversa nova de cada conversa do legado. */
async function carregarConversas(
  ctx: ContextoMigracao,
  fonte: FonteLegado,
  { tenantId }: OpcoesCarga,
  usuarios: UsuariosDoLegado,
  anuncios: readonly AnuncioLegadoLinha[],
): Promise<Map<number, string>> {
  const linhas = await lerConversas(fonte, tenantId);
  const contatos = await carregarContatos(ctx, linhas);
  const canalId = await canalLegado(ctx);
  // Só os cliques que migram (com id externo) entram no resumo.
  const resumos = resumosDeAnuncio(anuncios.filter((anuncio) => montarAnuncioLegado(anuncio)));
  const conversas = new Map<number, string>();
  for (const linha of linhas) {
    const dados = montarConversaLegado(linha);
    if (!dados) {
      ctx.recusar('conversas', linha.id, MOTIVOS_RECUSA_WHATSAPP.statusDesconhecido);
      continue;
    }
    const telefone = telefoneDaConversa(linha);
    const contatoId = telefone ? contatos.get(telefone) : undefined;
    if (!contatoId) {
      ctx.recusar('conversas', linha.id, MOTIVOS_RECUSA_WHATSAPP.semTelefone);
      continue;
    }
    const atendenteId = await usuarios.novoId(linha.atendente_id);
    if (linha.atendente_id != null && !atendenteId) {
      ctx.avisar('conversas', linha.id, 'ATENDENTE_NAO_MIGRADO');
    }
    const transferidaDeId = await usuarios.novoId(linha.transferido_de);
    if (linha.transferido_de != null && !transferidaDeId) {
      ctx.avisar('conversas', linha.id, 'TRANSFERIDA_DE_NAO_MIGRADO');
    }
    const { novoId } = await ctx.upsertPorLegadoId('conversas', linha.id, {
      ...dados,
      contatoId,
      canalId,
      atendenteId,
      transferidaDeId,
      anuncioOrigem: null,
      anuncioTitulo: null,
      anuncioUrl: null,
      ...resumos.get(linha.id),
    });
    conversas.set(linha.id, novoId);
  }
  return conversas;
}

/**
 * Um contato por número. O que já existe no novo com o mesmo telefone só é vinculado (não é
 * sobrescrito). Devolve o contato novo de cada telefone.
 */
async function carregarContatos(
  ctx: ContextoMigracao,
  linhas: readonly ConversaLegadoLinha[],
): Promise<Map<string, string>> {
  const contatos = new Map<string, string>();
  for (const contato of agruparContatos(linhas).values()) {
    const existente = await ctx.vinculoExistente(
      'conversas:contato',
      contato.legadoId,
      async () => {
        const registro = await ctx.prisma.contatoWhatsapp.findUnique({
          where: { telefone: contato.telefone },
          select: { id: true },
        });
        return registro?.id ?? null;
      },
    );
    if (existente) {
      await ctx.vincular('conversas:contato', contato.legadoId, existente);
      contatos.set(contato.telefone, existente);
      continue;
    }
    if (telefoneForaDoPadrao(contato.telefone)) {
      ctx.avisar('conversas:contato', contato.legadoId, 'TELEFONE_FORA_DO_PADRAO');
    }
    const pacienteId =
      contato.clienteId == null ? null : await ctx.idDeOutroDominio('clientes', contato.clienteId);
    if (contato.clienteId != null && !pacienteId) {
      ctx.avisar('conversas:contato', contato.legadoId, 'PACIENTE_NAO_MIGRADO');
    }
    const { novoId } = await ctx.upsertPorLegadoId('conversas:contato', contato.legadoId, {
      telefone: contato.telefone,
      nome: contato.nome,
      fotoUrl: contato.fotoUrl,
      pacienteId,
    });
    contatos.set(contato.telefone, novoId);
  }
  return contatos;
}

interface ConversaTagLegadoLinha {
  id: number;
  conversa_id: number;
  tag_id: number;
  usuario_id: number | null;
  created_at: string | null;
}

async function carregarConversaTags(
  ctx: ContextoMigracao,
  fonte: FonteLegado,
  { tenantId }: OpcoesCarga,
  conversas: ReadonlyMap<number, string>,
  tags: ReadonlyMap<number, string>,
  usuarios: UsuariosDoLegado,
): Promise<void> {
  const linhas = await fonte.consultar<ConversaTagLegadoLinha>(
    `select id, conversa_id, tag_id, usuario_id, created_at
       from conversa_tags where tenant_id = $1 order by id`,
    [tenantId],
  );
  for (const linha of linhas) {
    const conversaId = conversas.get(linha.conversa_id);
    const tagId = tags.get(linha.tag_id);
    if (!conversaId) {
      ctx.recusar('conversa_tags', linha.id, MOTIVOS_RECUSA_WHATSAPP.conversaNaoMigrada);
      continue;
    }
    if (!tagId) {
      ctx.recusar('conversa_tags', linha.id, MOTIVOS_RECUSA_WHATSAPP.tagNaoMigrada);
      continue;
    }
    const aplicadaPorId = await usuarios.novoId(linha.usuario_id);
    if (linha.usuario_id != null && !aplicadaPorId) {
      ctx.avisar('conversa_tags', linha.id, 'USUARIO_NAO_MIGRADO');
    }
    await ctx.registrarComposto('conversa_tags', linha.id, conversaId, async () => {
      const chave = { conversaId_tagId: { conversaId, tagId } };
      if (await ctx.prisma.conversaTag.findUnique({ where: chave })) return null;
      return ctx.prisma.conversaTag.create({
        data: {
          conversaId,
          tagId,
          aplicadaPorId,
          ...(linha.created_at ? { createdAt: converterTimestampLegado(linha.created_at) } : {}),
        },
      });
    });
  }
}

/**
 * Mensagens, na ordem do id (a citação aponta sempre para uma anterior). Devolve a mensagem nova
 * de cada mensagem do legado; o evento de edição aponta para a original.
 */
async function carregarMensagens(
  ctx: ContextoMigracao,
  fonte: FonteLegado,
  { tenantId }: OpcoesCarga,
  conversas: ReadonlyMap<number, string>,
  usuarios: UsuariosDoLegado,
): Promise<Map<number, string>> {
  const linhas = await fonte.consultar<MensagemLegadoLinha>(
    `select id, conversa_id, remetente, remetente_id, tipo, conteudo, media_url, whatsapp_id,
            reply_to_id, status, metadata, created_at
       from mensagens where tenant_id = $1 order by id`,
    [tenantId],
  );
  const eventosPorOriginal = new Map<number, MensagemLegadoLinha[]>();
  const originalDoEvento = new Map<number, number>();
  for (const linha of linhas) {
    const original = originalDaEdicao(linha);
    if (original == null) continue;
    eventosPorOriginal.set(original, [...(eventosPorOriginal.get(original) ?? []), linha]);
    originalDoEvento.set(linha.id, original);
  }

  const mensagens = new Map<number, string>();
  for (const linha of linhas) {
    if (originalDoEvento.has(linha.id)) {
      ctx.recusar('mensagens', linha.id, MOTIVOS_RECUSA_WHATSAPP.edicaoIncorporada);
      continue;
    }
    const conversaId = conversas.get(linha.conversa_id);
    if (!conversaId) {
      ctx.recusar('mensagens', linha.id, MOTIVOS_RECUSA_WHATSAPP.conversaNaoMigrada);
      continue;
    }
    const montada = montarMensagemLegado(linha, eventosPorOriginal.get(linha.id));
    if (!montada) {
      ctx.recusar('mensagens', linha.id, MOTIVOS_RECUSA_WHATSAPP.mensagemInvalida);
      continue;
    }
    for (const aviso of montada.avisos) ctx.avisar('mensagens', linha.id, aviso);
    const autor = montada.dados.autor === 'ATENDENTE' ? linha.remetente_id : null;
    const autorUsuarioId = await usuarios.novoId(autor);
    if (autor != null && !autorUsuarioId) ctx.avisar('mensagens', linha.id, 'AUTOR_NAO_MIGRADO');
    const citada =
      linha.reply_to_id == null
        ? null
        : (originalDoEvento.get(linha.reply_to_id) ?? linha.reply_to_id);
    const respondeAId = citada == null ? null : (mensagens.get(citada) ?? null);
    if (citada != null && !respondeAId) ctx.avisar('mensagens', linha.id, 'CITACAO_NAO_MIGRADA');
    const { novoId } = await ctx.upsertPorLegadoId('mensagens', linha.id, {
      ...montada.dados,
      conversaId,
      autorUsuarioId,
      respondeAId,
    });
    mensagens.set(linha.id, novoId);
  }
  for (const [evento, original] of originalDoEvento) {
    const novoId = mensagens.get(original);
    if (novoId) mensagens.set(evento, novoId);
  }
  return mensagens;
}

async function lerAnuncios(fonte: FonteLegado, tenantId: number): Promise<AnuncioLegadoLinha[]> {
  return fonte.consultar<AnuncioLegadoLinha>(
    `select id, mensagem_id, conversa_id, wa_message_id, source_app, source_type, source_id,
            source_url, media_url, titulo, corpo, ctwa_clid, conversion_source, criado_em
       from whatsapp_anuncio_origem where tenant_id = $1 order by id`,
    [tenantId],
  );
}

/** Cliques em anúncio (#294); o que já existe com o mesmo id externo só é vinculado. */
async function carregarAnuncios(
  ctx: ContextoMigracao,
  linhas: readonly AnuncioLegadoLinha[],
  conversas: ReadonlyMap<number, string>,
  mensagens: ReadonlyMap<number, string>,
): Promise<void> {
  for (const linha of linhas) {
    const dados = montarAnuncioLegado(linha);
    if (!dados) {
      ctx.recusar('whatsapp_anuncio_origem', linha.id, MOTIVOS_RECUSA_WHATSAPP.semIdExterno);
      continue;
    }
    const conversaId = conversas.get(linha.conversa_id);
    if (!conversaId) {
      ctx.recusar('whatsapp_anuncio_origem', linha.id, MOTIVOS_RECUSA_WHATSAPP.conversaNaoMigrada);
      continue;
    }
    const existente = await ctx.vinculoExistente('whatsapp_anuncio_origem', linha.id, async () => {
      const registro = await ctx.prisma.anuncioOrigemWhatsapp.findUnique({
        where: { idExternoMensagem: dados.idExternoMensagem as string },
        select: { id: true },
      });
      return registro?.id ?? null;
    });
    if (existente) {
      await ctx.vincular('whatsapp_anuncio_origem', linha.id, existente);
      continue;
    }
    const mensagemId =
      linha.mensagem_id == null ? null : (mensagens.get(linha.mensagem_id) ?? null);
    if (linha.mensagem_id != null && !mensagemId) {
      ctx.avisar('whatsapp_anuncio_origem', linha.id, 'MENSAGEM_NAO_MIGRADA');
    }
    await ctx.upsertPorLegadoId('whatsapp_anuncio_origem', linha.id, {
      ...dados,
      conversaId,
      mensagemId,
    });
  }
}

/** Regras do agente (#297); a que já existe com o mesmo nome no novo só é vinculada. */
async function carregarRegrasAgente(
  ctx: ContextoMigracao,
  fonte: FonteLegado,
  { tenantId }: OpcoesCarga,
): Promise<void> {
  const linhas = await fonte.consultar<RegraAgenteLegadoLinha>(
    `select id, nome, descricao, tipo, gatilho, condicao, acao, mensagem_cliente, mensagem_log,
            ativo, ordem, modo, created_at, updated_at
       from regras_agente where tenant_id = $1 order by id`,
    [tenantId],
  );
  for (const linha of linhas) {
    const regra = montarRegraAgenteLegado(linha);
    if (!regra.ok) {
      ctx.recusar('regras_agente', linha.id, regra.codigo);
      continue;
    }
    for (const aviso of regra.avisos) ctx.avisar('regras_agente', linha.id, aviso);
    const existente = await ctx.vinculoExistente('regras_agente', linha.id, async () => {
      const registro = await ctx.prisma.agenteRegra.findFirst({
        where: { nome: regra.dados.nome as string, deletedAt: null },
        select: { id: true },
      });
      return registro?.id ?? null;
    });
    if (existente) {
      await ctx.vincular('regras_agente', linha.id, existente);
      continue;
    }
    await ctx.upsertPorLegadoId('regras_agente', linha.id, regra.dados);
  }
}

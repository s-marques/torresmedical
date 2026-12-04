import { agenteCondicaoSchema, normalizarTelefoneWhatsapp } from '@torres/shared';
import { textoLegado } from './cadastros-legado';
import { datasOriginais } from './catalogos-legado';
import { converterTimestampLegado } from './datas-legado';

/**
 * De-paras puros do domínio `whatsapp` da migração (#178), conforme
 * `docs/decisoes/whatsapp-legado-de-para.md` (#293), a origem de anúncio (#294) e as regras do
 * agente (#297). A carga (`carga-whatsapp.ts`) resolve as FKs. Conteúdo de mensagem é dado pessoal:
 * nenhum aviso ou recusa leva texto da conversa.
 */

type Texto = string | null | undefined;

/** Texto gravado pelo legado quando a mensagem foi apagada. */
export const TEXTO_MENSAGEM_APAGADA = '[Mensagem apagada]';

// ---------------------------------------------------------------- tags

export interface TagLegadoLinha {
  id: number;
  nome: Texto;
  cor: Texto;
  ativo: boolean | null;
  created_at: Texto;
}

/** Tag de atendimento. A inativa entra excluída (`deletedAt` = criação), para não aparecer na tela. */
export function montarTagLegado(linha: TagLegadoLinha): Record<string, unknown> | null {
  const nome = textoLegado(linha.nome);
  if (!nome) return null;
  const datas = datasOriginais(linha.created_at, null);
  return {
    nome,
    cor: textoLegado(linha.cor) ?? '#64748b',
    ...datas,
    deletedAt: linha.ativo === false ? (datas.createdAt ?? null) : null,
  };
}

// ---------------------------------------------------------------- contatos e conversas

export interface ConversaLegadoLinha {
  id: number;
  cliente_id: number | null;
  telefone_cliente: Texto;
  nome_cliente: Texto;
  foto_url: Texto;
  atendente_id: number | null;
  status: Texto;
  ultimo_mensagem_em: Texto;
  transferido_de: number | null;
  transferido_em: Texto;
  observacao_bot: Texto;
  created_at: Texto;
  updated_at: Texto;
}

/** Telefone do contato (`normalizarTelefoneWhatsapp`); `null` sem nenhum dígito. */
export function telefoneDaConversa(
  linha: Pick<ConversaLegadoLinha, 'telefone_cliente'>,
): string | null {
  const telefone = normalizarTelefoneWhatsapp(linha.telefone_cliente ?? '');
  return telefone || null;
}

/** Número que não tem o formato brasileiro com DDI (12 ou 13 dígitos começando por 55). */
export function telefoneForaDoPadrao(telefone: string): boolean {
  return !/^55\d{10,11}$/.test(telefone);
}

export interface ContatoMontado {
  /** Conversa do legado que dá o id do contato no de-para: a primeira do número. */
  legadoId: number;
  telefone: string;
  nome: string | null;
  fotoUrl: string | null;
  /** Paciente do legado: o da conversa mais recente que tem um. */
  clienteId: number | null;
}

/**
 * Um contato por número normalizado (1.371 no legado para 1.641 conversas). Nome, foto e paciente
 * vêm da conversa mais recente (maior id) que os tem preenchidos.
 */
export function agruparContatos(
  conversas: readonly ConversaLegadoLinha[],
): Map<string, ContatoMontado> {
  const contatos = new Map<string, ContatoMontado>();
  const ordenadas = [...conversas].sort((a, b) => a.id - b.id);
  for (const conversa of ordenadas) {
    const telefone = telefoneDaConversa(conversa);
    if (!telefone) continue;
    const atual = contatos.get(telefone) ?? {
      legadoId: conversa.id,
      telefone,
      nome: null,
      fotoUrl: null,
      clienteId: null,
    };
    contatos.set(telefone, {
      ...atual,
      nome: textoLegado(conversa.nome_cliente) ?? atual.nome,
      fotoUrl: textoLegado(conversa.foto_url) ?? atual.fotoUrl,
      clienteId: conversa.cliente_id ?? atual.clienteId,
    });
  }
  return contatos;
}

const STATUS_CONVERSA: Readonly<Record<string, string>> = {
  aguardando: 'AGUARDANDO',
  em_atendimento: 'EM_ATENDIMENTO',
  finalizada: 'FINALIZADA',
  bot: 'BOT',
};

/** Conversa sem contato, canal, atendente e anúncio (a carga resolve). `null` com status desconhecido. */
export function montarConversaLegado(linha: ConversaLegadoLinha): Record<string, unknown> | null {
  const status = STATUS_CONVERSA[(linha.status ?? '').trim().toLowerCase()];
  if (!status) return null;
  return {
    status,
    naoLidas: 0,
    ultimaMensagemEm: linha.ultimo_mensagem_em
      ? converterTimestampLegado(linha.ultimo_mensagem_em)
      : null,
    transferidaEm: linha.transferido_em ? converterTimestampLegado(linha.transferido_em) : null,
    observacaoBot: textoLegado(linha.observacao_bot),
    ...datasOriginais(linha.created_at, linha.updated_at),
  };
}

// ---------------------------------------------------------------- mensagens

interface EdicaoLegado {
  text?: unknown;
  edited_at?: unknown;
}

export interface MetadataMensagemLegado {
  edits?: EdicaoLegado[];
  edicao_de?: number;
  editada?: boolean;
  apagada?: boolean;
  conteudo_original?: string;
  deleted_at?: string;
}

export interface MensagemLegadoLinha {
  id: number;
  conversa_id: number;
  remetente: Texto;
  remetente_id: number | null;
  tipo: Texto;
  conteudo: Texto;
  media_url: Texto;
  whatsapp_id: Texto;
  reply_to_id: number | null;
  status: Texto;
  metadata: MetadataMensagemLegado | null;
  created_at: string;
}

const REMETENTES: Readonly<Record<string, { direcao: string; autor: string }>> = {
  cliente: { direcao: 'RECEBIDA', autor: 'CLIENTE' },
  celular: { direcao: 'ENVIADA', autor: 'CELULAR' },
  atendente: { direcao: 'ENVIADA', autor: 'ATENDENTE' },
  bot: { direcao: 'ENVIADA', autor: 'ASSISTENTE_VIRTUAL' },
  sistema: { direcao: 'ENVIADA', autor: 'SISTEMA' },
};

/** `media` é placeholder sem tipo conhecido: vira texto com mídia indisponível (dev, 03/12/2026). */
const TIPOS: Readonly<Record<string, string>> = {
  text: 'TEXTO',
  texto: 'TEXTO',
  media: 'TEXTO',
  audio: 'AUDIO',
  image: 'IMAGEM',
  document: 'DOCUMENTO',
  video: 'VIDEO',
  sticker: 'FIGURINHA',
  interactive: 'INTERATIVA',
  button_reply: 'RESPOSTA_BOTAO',
  list_reply: 'RESPOSTA_LISTA',
  contact: 'CONTATO',
  location: 'LOCALIZACAO',
  revogacao: 'REVOGADA',
  reaction: 'REACAO',
};

/** Tipos que sempre têm mídia: sem o arquivo, ficam com `midiaIndisponivel`. */
const TIPOS_COM_MIDIA = new Set(['media', 'audio', 'image', 'document', 'video', 'sticker']);

const STATUS_MENSAGEM: Readonly<Record<string, string>> = {
  sent: 'ENVIADA',
  delivered: 'ENTREGUE',
  read: 'LIDA',
  failed: 'FALHA',
};

/** `received` não indica direção: recebida do cliente = ENTREGUE; enviada sem confirmação = ENVIADA. */
function statusMensagem(status: string, direcao: string): string | undefined {
  if (status === 'received') return direcao === 'RECEBIDA' ? 'ENTREGUE' : 'ENVIADA';
  return STATUS_MENSAGEM[status];
}

/** Id da mensagem original quando a linha é um evento de edição (`metadata.edicao_de`). */
export function originalDaEdicao(linha: Pick<MensagemLegadoLinha, 'metadata'>): number | null {
  const original = linha.metadata?.edicao_de;
  return typeof original === 'number' ? original : null;
}

export interface Edicao {
  texto: string;
  editadaEm: string;
}

function instanteIso(valor: unknown, padrao: Date): Date {
  if (typeof valor !== 'string' || !valor) return padrao;
  const data = new Date(valor);
  return Number.isNaN(data.getTime()) ? padrao : data;
}

interface EstadoEdicao {
  conteudo: string;
  edicoes: Edicao[] | null;
  editadaEm: Date | null;
}

/**
 * Edições. O legado tem dois formatos:
 * - `metadata.edits` (atendente): o histórico já está na mensagem e vai como está;
 * - eventos de edição em linhas separadas (`metadata.edicao_de`): o texto passa a ser o da última
 *   edição e `edicoes` guarda o texto anterior de cada uma (dev, 03/12/2026).
 */
function aplicarEdicoes(
  linha: MensagemLegadoLinha,
  conteudo: string,
  eventos: readonly MensagemLegadoLinha[],
  enviadaEm: Date,
): EstadoEdicao {
  const edits = Array.isArray(linha.metadata?.edits) ? linha.metadata.edits : [];
  if (edits.length > 0) {
    const edicoes = edits.map((edicao) => ({
      texto: typeof edicao.text === 'string' ? edicao.text : '',
      editadaEm: instanteIso(edicao.edited_at, enviadaEm).toISOString(),
    }));
    return { conteudo, edicoes, editadaEm: new Date(edicoes.at(-1)!.editadaEm) };
  }
  if (eventos.length === 0) return { conteudo, edicoes: null, editadaEm: null };
  const ordenados = [...eventos].sort((a, b) => a.id - b.id);
  let anterior = conteudo;
  const edicoes = ordenados.map((evento) => {
    const edicao = {
      texto: anterior,
      editadaEm: converterTimestampLegado(evento.created_at).toISOString(),
    };
    anterior = evento.conteudo ?? '';
    return edicao;
  });
  return { conteudo: anterior, edicoes, editadaEm: new Date(edicoes.at(-1)!.editadaEm) };
}

export interface MensagemMontada {
  dados: Record<string, unknown>;
  avisos: string[];
}

/**
 * Mensagem sem conversa, autor e citação (a carga resolve). `eventos` são as linhas de edição desta
 * mensagem. Apagada (`metadata.apagada` ou `deleted_at`): o texto vai para `conteudoOriginal` e o
 * conteúdo fica "[Mensagem apagada]". `null` com remetente, tipo ou status desconhecido.
 */
export function montarMensagemLegado(
  linha: MensagemLegadoLinha,
  eventos: readonly MensagemLegadoLinha[] = [],
): MensagemMontada | null {
  const remetente = REMETENTES[(linha.remetente ?? '').trim().toLowerCase()];
  const tipoLegado = (linha.tipo ?? '').trim().toLowerCase();
  const tipo = TIPOS[tipoLegado];
  if (!remetente || !tipo) return null;
  const status = statusMensagem((linha.status ?? '').trim().toLowerCase(), remetente.direcao);
  if (!status) return null;

  const avisos: string[] = [];
  const enviadaEm = converterTimestampLegado(linha.created_at);
  const midiaIndisponivel =
    Boolean(textoLegado(linha.media_url)) || TIPOS_COM_MIDIA.has(tipoLegado);
  if (midiaIndisponivel) avisos.push('MIDIA_NAO_MIGRADA');

  const original = tipo === 'REVOGADA' ? '' : (linha.conteudo ?? '');
  const edicao = aplicarEdicoes(linha, original, eventos, enviadaEm);
  const metadata = linha.metadata ?? {};
  const apagada = metadata.apagada === true || typeof metadata.deleted_at === 'string';
  const apagadaEm = apagada ? instanteIso(metadata.deleted_at, enviadaEm) : null;
  const conteudoOriginal = apagada
    ? (metadata.conteudo_original ??
      (edicao.conteudo === TEXTO_MENSAGEM_APAGADA ? null : edicao.conteudo))
    : null;

  return {
    avisos,
    dados: {
      direcao: remetente.direcao,
      autor: remetente.autor,
      status,
      tipo,
      conteudo: apagada ? TEXTO_MENSAGEM_APAGADA : edicao.conteudo,
      idExterno: textoLegado(linha.whatsapp_id),
      midiaIndisponivel,
      editadaEm: edicao.editadaEm,
      edicoes: edicao.edicoes,
      apagadaEm,
      conteudoOriginal,
      enviadaEm,
      createdAt: enviadaEm,
    },
  };
}

// ---------------------------------------------------------------- origem de anúncio

export interface AnuncioLegadoLinha {
  id: number | string;
  mensagem_id: number | null;
  conversa_id: number;
  wa_message_id: Texto;
  source_app: Texto;
  source_type: Texto;
  source_id: Texto;
  source_url: Texto;
  media_url: Texto;
  titulo: Texto;
  corpo: Texto;
  ctwa_clid: Texto;
  conversion_source: Texto;
  criado_em: Date | string;
}

/** Clique em anúncio (#294), sem conversa e mensagem. `null` sem o id da mensagem no provedor. */
export function montarAnuncioLegado(linha: AnuncioLegadoLinha): Record<string, unknown> | null {
  const idExternoMensagem = textoLegado(linha.wa_message_id);
  if (!idExternoMensagem) return null;
  const cliqueEm = new Date(linha.criado_em);
  return {
    idExternoMensagem,
    origemApp: textoLegado(linha.source_app) ?? '',
    tipo: textoLegado(linha.source_type) ?? '',
    anuncioId: textoLegado(linha.source_id) ?? '',
    url: textoLegado(linha.source_url) ?? '',
    midiaUrl: textoLegado(linha.media_url) ?? '',
    titulo: textoLegado(linha.titulo) ?? '',
    corpo: textoLegado(linha.corpo) ?? '',
    ctwaClid: textoLegado(linha.ctwa_clid) ?? '',
    fonteConversao: textoLegado(linha.conversion_source) ?? '',
    cliqueEm,
    createdAt: cliqueEm,
  };
}

// ---------------------------------------------------------------- regras do agente

export interface RegraAgenteLegadoLinha {
  id: number;
  nome: Texto;
  descricao: Texto;
  tipo: Texto;
  gatilho: Texto;
  condicao: unknown;
  acao: Texto;
  mensagem_cliente: Texto;
  mensagem_log: Texto;
  ativo: boolean | null;
  ordem: number | null;
  modo: Texto;
  created_at: Date | string | null;
  updated_at: Date | string | null;
}

const TIPOS_REGRA = new Set(['POS_RESPOSTA', 'PRE_TOOL']);
const ACOES_REGRA = new Set(['BLOQUEAR', 'SUBSTITUIR', 'ALERTAR']);
const MODOS_REGRA = new Set(['ATIVO', 'OBSERVACAO']);
const GATILHOS_REGRA = new Set(['qualquer', 'agendamento', 'venda']);

/** Nome em snake_case sem acento (o cadastro aceita só `[a-z0-9_]`; dev, 03/12/2026). */
export function nomeDeRegra(nome: string): string {
  return nome
    .normalize('NFD')
    .replaceAll(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replaceAll(/[^a-z0-9_]+/g, '_');
}

function enumLegado(valor: Texto, validos: ReadonlySet<string>): string | null {
  const normalizado = (valor ?? '').trim().toUpperCase();
  return validos.has(normalizado) ? normalizado : null;
}

export type RegraMontada =
  | { ok: true; dados: Record<string, unknown>; avisos: string[] }
  | { ok: false; codigo: 'REGRA_INVALIDA' | 'CONDICAO_INVALIDA' };

/** Regra do agente (#297). A condição passa pelo mesmo schema Zod do cadastro. */
export function montarRegraAgenteLegado(linha: RegraAgenteLegadoLinha): RegraMontada {
  const nomeLegado = textoLegado(linha.nome);
  const tipo = enumLegado(linha.tipo, TIPOS_REGRA);
  const acao = enumLegado(linha.acao, ACOES_REGRA);
  const modo = enumLegado(linha.modo ?? 'observacao', MODOS_REGRA);
  const gatilho = (linha.gatilho ?? '').trim().toLowerCase();
  if (!nomeLegado || !tipo || !acao || !modo || !GATILHOS_REGRA.has(gatilho)) {
    return { ok: false, codigo: 'REGRA_INVALIDA' };
  }
  const condicao = agenteCondicaoSchema.safeParse(linha.condicao);
  if (!condicao.success) return { ok: false, codigo: 'CONDICAO_INVALIDA' };
  const nome = nomeDeRegra(nomeLegado);
  const avisos = nome === nomeLegado ? [] : ['NOME_SEM_ACENTO'];
  return {
    ok: true,
    avisos,
    dados: {
      nome,
      descricao: textoLegado(linha.descricao) ?? '',
      tipo,
      gatilho,
      acao,
      ativo: linha.ativo ?? true,
      modo,
      ordem: linha.ordem ?? 0,
      condicao: condicao.data,
      mensagemCliente: textoLegado(linha.mensagem_cliente),
      mensagemLog: textoLegado(linha.mensagem_log),
      ...(linha.created_at ? { createdAt: new Date(linha.created_at) } : {}),
      ...(linha.updated_at ? { updatedAt: new Date(linha.updated_at) } : {}),
    },
  };
}

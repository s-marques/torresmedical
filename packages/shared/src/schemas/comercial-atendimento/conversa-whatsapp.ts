import { z } from 'zod';
import { listQuerySchema, searchSchema } from '../common/list-query';
import { erroObrigatorio } from '../common/obrigatorio';
import { paginatedResponseSchema } from '../common/pagination';
import { transferenciaIaSchema } from './atendimento-humano';

/** Situação da conversa (chips e badge da lista da tela WhatsApp, `/atendimento`). */
export const CONVERSA_WHATSAPP_STATUS = [
  'BOT',
  'AGUARDANDO',
  'EM_ATENDIMENTO',
  'FINALIZADA',
] as const;
export type ConversaWhatsappStatus = (typeof CONVERSA_WHATSAPP_STATUS)[number];

export const CONVERSA_WHATSAPP_ROTULO_STATUS: Readonly<Record<ConversaWhatsappStatus, string>> = {
  BOT: 'Bot',
  AGUARDANDO: 'Aguardando',
  EM_ATENDIMENTO: 'Em Atendimento',
  FINALIZADA: 'Finalizada',
};

/** Valores do filtro `status` na query string. */
export const CONVERSA_WHATSAPP_STATUS_FILTRO = [
  'bot',
  'aguardando',
  'em-atendimento',
  'finalizada',
] as const;
export type ConversaWhatsappStatusFiltro = (typeof CONVERSA_WHATSAPP_STATUS_FILTRO)[number];

export const CONVERSA_WHATSAPP_STATUS_DO_FILTRO: Readonly<
  Record<ConversaWhatsappStatusFiltro, ConversaWhatsappStatus>
> = {
  bot: 'BOT',
  aguardando: 'AGUARDANDO',
  'em-atendimento': 'EM_ATENDIMENTO',
  finalizada: 'FINALIZADA',
};

/** Modal "Buscar Conversas": a busca só começa a partir deste tamanho. */
export const BUSCA_CONVERSAS_MIN = 2;
export const BUSCA_CONVERSAS_MENSAGEM = `Digite pelo menos ${BUSCA_CONVERSAS_MIN} caracteres`;

const canalId = z.uuid({ error: 'Canal inválido' });

export const CONVERSA_WHATSAPP_SORT_FIELDS = ['ultimaMensagemEm'] as const;

/**
 * `GET /api/comercial-atendimento/conversas-whatsapp`: lista lateral (chips de canal e de
 * status) e modal "Buscar Conversas" (`search` por nome, telefone, tag ou palavra nas mensagens).
 */
export const listConversasWhatsappQuerySchema = listQuerySchema({
  sortFields: CONVERSA_WHATSAPP_SORT_FIELDS,
  defaultSort: 'ultimaMensagemEm:desc',
  filters: {
    search: searchSchema.refine(
      (valor) => valor === undefined || valor.length >= BUSCA_CONVERSAS_MIN,
      { error: BUSCA_CONVERSAS_MENSAGEM },
    ),
    status: z
      .enum(CONVERSA_WHATSAPP_STATUS_FILTRO, {
        error: 'Status deve ser bot, aguardando, em-atendimento ou finalizada',
      })
      .optional(),
    canalId: canalId.optional(),
    /** `true`: só as conversas que aguardam a recepção além do limite (alerta de sem resposta). */
    semResposta: z.enum(['true']).optional(),
  },
});

export type ListConversasWhatsappQuery = z.infer<typeof listConversasWhatsappQuerySchema>;

/** `GET /api/comercial-atendimento/conversas-whatsapp/contadores`: números dos chips de status. */
export const contadoresConversasWhatsappQuerySchema = z.object({ canalId: canalId.optional() });

export type ContadoresConversasWhatsappQuery = z.infer<
  typeof contadoresConversasWhatsappQuerySchema
>;

export const contadoresConversasWhatsappSchema = z.object({
  BOT: z.number().int(),
  AGUARDANDO: z.number().int(),
  EM_ATENDIMENTO: z.number().int(),
  FINALIZADA: z.number().int(),
  /** Aguardando a recepção além do limite configurado. */
  semResposta: z.number().int(),
});

export type ContadoresConversasWhatsapp = z.infer<typeof contadoresConversasWhatsappSchema>;

/** `POST /api/comercial-atendimento/conversas-whatsapp`: formulário "Nova conversa". */
export const novaConversaWhatsappSchema = z.strictObject({
  pacienteId: z.uuid({ error: erroObrigatorio('Paciente') }),
  canalId: z.uuid({ error: erroObrigatorio('Canal') }),
});

export type NovaConversaWhatsappInput = z.infer<typeof novaConversaWhatsappSchema>;

/** Prévia da última mensagem na lista: o resto aparece ao abrir a conversa. */
export const CONVERSA_WHATSAPP_PREVIA_MAX = 120;

/** Item da lista lateral. */
export const conversaWhatsappSchema = z.object({
  id: z.uuid(),
  status: z.enum(CONVERSA_WHATSAPP_STATUS),
  naoLidas: z.number().int(),
  ultimaMensagem: z.string().nullable(),
  ultimaMensagemEm: z.iso.datetime().nullable(),
  contato: z.object({ id: z.uuid(), nome: z.string().nullable(), telefone: z.string() }),
  canal: z.object({ id: z.uuid(), nome: z.string() }),
  /** Aguarda a recepção além do limite: alerta de conversa sem resposta. */
  semResposta: z.boolean(),
  createdAt: z.iso.datetime(),
});

export type ConversaWhatsapp = z.infer<typeof conversaWhatsappSchema>;

export const conversaWhatsappPageSchema = paginatedResponseSchema(conversaWhatsappSchema);

export type ConversaWhatsappPage = z.infer<typeof conversaWhatsappPageSchema>;

/**
 * Telefone do contato no padrão do WhatsApp: só dígitos, com o DDI 55 quando o número
 * brasileiro vem só com DDD (10 ou 11 dígitos). `(65) 99999-0000` → `5565999990000`.
 */
export function normalizarTelefoneWhatsapp(telefone: string): string {
  const digitos = telefone.replaceAll(/\D/g, '');
  return digitos.length === 10 || digitos.length === 11 ? `55${digitos}` : digitos;
}

/** Quem escreveu a mensagem (cor e legenda do balão no painel da conversa). */
export const MENSAGEM_WHATSAPP_AUTOR = [
  'CLIENTE',
  'ATENDENTE',
  'ASSISTENTE_VIRTUAL',
  'CELULAR',
  'CAMPANHA',
  'SISTEMA',
] as const;
export type MensagemWhatsappAutor = (typeof MENSAGEM_WHATSAPP_AUTOR)[number];

/** Legenda do balão enviado. Atendente mostra o nome do usuário; cliente não tem legenda. */
export const MENSAGEM_WHATSAPP_ROTULO_AUTOR: Readonly<
  Record<Exclude<MensagemWhatsappAutor, 'CLIENTE' | 'ATENDENTE'>, string>
> = {
  ASSISTENTE_VIRTUAL: 'Assistente Virtual',
  CELULAR: 'Enviado pelo celular',
  CAMPANHA: 'Campanha',
  SISTEMA: 'Sistema',
};

/** Pendente (na fila), enviada (✓), entregue (✓✓), lida (✓✓ azul) ou "Não enviada". */
export const MENSAGEM_WHATSAPP_STATUS = [
  'PENDENTE',
  'ENVIADA',
  'ENTREGUE',
  'LIDA',
  'FALHA',
] as const;
export type MensagemWhatsappStatus = (typeof MENSAGEM_WHATSAPP_STATUS)[number];

export const MENSAGEM_WHATSAPP_TIPO = [
  'TEXTO',
  'AUDIO',
  'IMAGEM',
  'DOCUMENTO',
  'VIDEO',
  'INTERATIVA',
  'RESPOSTA_BOTAO',
  'RESPOSTA_LISTA',
  'CONTATO',
  'FIGURINHA',
  'LOCALIZACAO',
  'REACAO',
  'REVOGADA',
] as const;
export type MensagemWhatsappTipo = (typeof MENSAGEM_WHATSAPP_TIPO)[number];

export const MENSAGEM_WHATSAPP_ROTULO_TIPO: Readonly<Record<MensagemWhatsappTipo, string>> = {
  TEXTO: 'Texto',
  AUDIO: 'Áudio',
  IMAGEM: 'Imagem',
  DOCUMENTO: 'Documento',
  VIDEO: 'Vídeo',
  INTERATIVA: 'Mensagem interativa',
  RESPOSTA_BOTAO: 'Resposta de botão',
  RESPOSTA_LISTA: 'Resposta de lista',
  CONTATO: 'Contato',
  FIGURINHA: 'Figurinha',
  LOCALIZACAO: 'Localização',
  REACAO: 'Reação',
  REVOGADA: 'Mensagem apagada',
};

/** Tipos que carregam um arquivo de mídia (`midia` na mensagem). */
export const MENSAGEM_WHATSAPP_TIPOS_COM_MIDIA = [
  'AUDIO',
  'IMAGEM',
  'DOCUMENTO',
  'VIDEO',
  'FIGURINHA',
] as const satisfies readonly MensagemWhatsappTipo[];

/** Texto gravado em `conteudo` quando o remetente apaga a mensagem. */
export const MENSAGEM_WHATSAPP_APAGADA = '[Mensagem apagada]';

/** `lat:-15.60,lng:-56.04` → coordenadas, ou `null` se o texto não estiver nesse formato. */
export function lerLocalizacaoWhatsapp(conteudo: string): { lat: number; lng: number } | null {
  const achado = /^lat:(-?\d+(?:\.\d+)?),lng:(-?\d+(?:\.\d+)?)$/.exec(conteudo.trim());
  if (!achado) return null;
  const lat = Number(achado[1]);
  const lng = Number(achado[2]);
  return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null;
}

/** "📇 Contato: Nome\n📱 5565…" → nome e número; o que não casar fica em `nome`. */
export function lerContatoWhatsapp(conteudo: string): { nome: string; telefone: string | null } {
  const linhas = conteudo.split('\n').map((linha) => linha.trim());
  const nome = linhas[0]?.replace(/^📇\s*Contato:\s*/u, '') ?? '';
  const telefone = linhas.find((linha) => linha.startsWith('📱'))?.replace(/^📱\s*/u, '') ?? null;
  return { nome: nome || conteudo, telefone: telefone || null };
}

export const MENSAGEM_WHATSAPP_MAX = 4096;

/** `POST /api/comercial-atendimento/conversas-whatsapp/:id/mensagens`: texto digitado no painel. */
export const enviarMensagemWhatsappSchema = z.strictObject({
  conteudo: z
    .string({ error: erroObrigatorio('Mensagem', 'f') })
    .trim()
    .min(1, { error: erroObrigatorio('Mensagem', 'f') })
    .max(MENSAGEM_WHATSAPP_MAX, {
      error: `A mensagem deve ter no máximo ${MENSAGEM_WHATSAPP_MAX} caracteres`,
    }),
});

export type EnviarMensagemWhatsappInput = z.infer<typeof enviarMensagemWhatsappSchema>;

/** `POST /api/comercial-atendimento/conversas-whatsapp/:id/transferir`. */
export const transferirConversaWhatsappSchema = z.strictObject({
  usuarioId: z.uuid({ error: erroObrigatorio('Usuário') }),
});

export type TransferirConversaWhatsappInput = z.infer<typeof transferirConversaWhatsappSchema>;

/** `POST /api/comercial-atendimento/conversas-whatsapp/:id/iniciar-em-outro-canal`. */
export const iniciarConversaEmOutroCanalSchema = z.strictObject({
  canalId: z.uuid({ error: erroObrigatorio('Canal') }),
});

export type IniciarConversaEmOutroCanalInput = z.infer<typeof iniciarConversaEmOutroCanalSchema>;

/**
 * `GET /api/comercial-atendimento/conversas-whatsapp/:id/canais-para-iniciar`: canais conectados
 * a que o usuário tem acesso, com a conversa não finalizada do mesmo contato em cada um. Se o
 * canal da própria conversa não estiver na lista, ele está desconectado (ex.: "Legado").
 */
export const canaisParaIniciarConversaSchema = z.object({
  canais: z.array(
    z.object({
      id: z.uuid(),
      nome: z.string(),
      numero: z.string(),
      conversaAberta: z
        .object({ id: z.uuid(), status: z.enum(CONVERSA_WHATSAPP_STATUS) })
        .nullable(),
    }),
  ),
});

export type CanaisParaIniciarConversa = z.infer<typeof canaisParaIniciarConversaSchema>;
export type CanalParaIniciarConversa = CanaisParaIniciarConversa['canais'][number];

export const MENSAGENS_WHATSAPP_SORT_FIELDS = ['enviadaEm'] as const;

/** `GET /api/comercial-atendimento/conversas-whatsapp/:id/mensagens`: as mais recentes primeiro. */
export const listMensagensWhatsappQuerySchema = listQuerySchema({
  sortFields: MENSAGENS_WHATSAPP_SORT_FIELDS,
  defaultSort: 'enviadaEm:desc',
  filters: {},
});

export type ListMensagensWhatsappQuery = z.infer<typeof listMensagensWhatsappQuerySchema>;

export const mensagemWhatsappSchema = z.object({
  id: z.uuid(),
  autor: z.enum(MENSAGEM_WHATSAPP_AUTOR),
  /** Nome do atendente (autor ATENDENTE). */
  autorNome: z.string().nullable(),
  status: z.enum(MENSAGEM_WHATSAPP_STATUS),
  tipo: z.enum(MENSAGEM_WHATSAPP_TIPO),
  conteudo: z.string(),
  duracaoSegundos: z.number().int().nullable(),
  enviadaEm: z.iso.datetime(),
  /** Id da mensagem no provedor (status, citações e deduplicação da integração). */
  idExterno: z.string().nullable(),
  /** Mídia da mensagem: abre por `GET …/mensagens/:id/midia`. `null` sem arquivo. */
  midia: z.object({ nome: z.string(), contentType: z.string() }).nullable(),
  /** Havia mídia, mas o arquivo não veio na migração: o balão mostra "Mídia indisponível". */
  midiaIndisponivel: z.boolean(),
  editadaEm: z.iso.datetime().nullable(),
  /** Texto de antes da exclusão. Só preenchido quando a mensagem foi apagada. */
  apagadaEm: z.iso.datetime().nullable(),
  conteudoOriginal: z.string().nullable(),
  /** Mensagem respondida (balão com "Cliente: …"). */
  citacao: z
    .object({
      autor: z.enum(MENSAGEM_WHATSAPP_AUTOR),
      autorNome: z.string().nullable(),
      tipo: z.enum(MENSAGEM_WHATSAPP_TIPO),
      conteudo: z.string(),
    })
    .nullable(),
});

export type MensagemWhatsapp = z.infer<typeof mensagemWhatsappSchema>;

export const mensagemWhatsappPageSchema = paginatedResponseSchema(mensagemWhatsappSchema);

export type MensagemWhatsappPage = z.infer<typeof mensagemWhatsappPageSchema>;

/** Tag aplicada à conversa (chip do painel direito). */
export const tagDaConversaSchema = z.object({
  id: z.uuid(),
  nome: z.string(),
  cor: z.string(),
  /** Quem aplicou a tag; `null` nas tags da migração sem autor. */
  aplicadaPor: z.string().nullable(),
});

export type TagDaConversa = z.infer<typeof tagDaConversaSchema>;

/** `GET /api/comercial-atendimento/conversas-whatsapp/:id`: cabeçalho e painel direito. */
export const conversaWhatsappDetalheSchema = z.object({
  id: z.uuid(),
  status: z.enum(CONVERSA_WHATSAPP_STATUS),
  naoLidas: z.number().int(),
  ultimaMensagemEm: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
  contato: z.object({
    id: z.uuid(),
    nome: z.string().nullable(),
    telefone: z.string(),
    /** E-mail e observações vêm do cadastro do paciente, quando o contato está vinculado. */
    email: z.string().nullable(),
    observacoes: z.string().nullable(),
    pacienteId: z.uuid().nullable(),
    fotoUrl: z.string().nullable(),
  }),
  canal: z.object({ id: z.uuid(), nome: z.string() }),
  atendente: z.object({ id: z.uuid(), nome: z.string() }).nullable(),
  /** Última transferência: de quem e quando. */
  transferencia: z.object({ de: z.string().nullable(), em: z.iso.datetime() }).nullable(),
  /** Resumo que o assistente virtual deixou para o atendente. */
  observacaoBot: z.string().nullable(),
  /** Motivo, intenção e dados coletados pela IA na transferência para a recepção. */
  transferenciaIa: transferenciaIaSchema.nullable(),
  /** Aguarda a recepção além do limite configurado. */
  semResposta: z.boolean(),
  /** "Veio de anúncio · Facebook": resumo do último clique, preenchido pela integração com o provedor. */
  anuncio: z
    .object({
      origem: z.string(),
      titulo: z.string().nullable(),
      url: z.string().nullable(),
      /** Id do anúncio na Meta, que agrupa as conversas por anúncio. */
      anuncioId: z.string().nullable(),
      corpo: z.string().nullable(),
      midiaUrl: z.string().nullable(),
      conversionSource: z.string().nullable(),
      cliqueEm: z.iso.datetime().nullable(),
      /** Quantos cliques de anúncio a conversa teve. */
      cliques: z.number().int().nonnegative(),
    })
    .nullable(),
  tags: z.array(tagDaConversaSchema),
});

export type ConversaWhatsappDetalhe = z.infer<typeof conversaWhatsappDetalheSchema>;

/**
 * Telefone do WhatsApp para exibição: `5565999979796` → `(65) 99997-9796`. Só os números
 * brasileiros (DDI 55, que `normalizarTelefoneWhatsapp` sempre acrescenta) recebem a máscara;
 * os demais ficam como vieram.
 */
export function formatarTelefoneWhatsapp(telefone: string): string {
  const partes = /^55(\d{2})(\d{4,5})(\d{4})$/.exec(telefone.replaceAll(/\D/g, ''));
  return partes ? `(${partes[1]}) ${partes[2]}-${partes[3]}` : telefone;
}

// ---------- Anúncios (Click-to-WhatsApp) ----------

const diaAnuncio = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, { error: 'Data inválida' });

/** Dias do período padrão do relatório por anúncio (Até = hoje). */
export const ANUNCIOS_WHATSAPP_PERIODO_PADRAO_DIAS = 30;

/** Período De/Até (inclusive, dias da clínica) do clique. */
export const listAnunciosWhatsappQuerySchema = z.object({
  de: diaAnuncio.optional(),
  ate: diaAnuncio.optional(),
});
export type ListAnunciosWhatsappQuery = z.infer<typeof listAnunciosWhatsappQuerySchema>;

/** Registro do clique em anúncio que trouxe a mensagem (usado pela integração com o provedor). */
export const registrarAnuncioWhatsappSchema = z.object({
  /** Id da mensagem no provedor (`wa_message_id`): o mesmo clique não é gravado duas vezes. */
  idExternoMensagem: z.string().min(1).max(200),
  origemApp: z.string().max(50).default(''),
  tipo: z.string().max(50).default(''),
  anuncioId: z.string().max(100).default(''),
  url: z.string().max(500).default(''),
  midiaUrl: z.string().max(500).default(''),
  titulo: z.string().max(255).default(''),
  corpo: z.string().max(2000).default(''),
  ctwaClid: z.string().max(500).default(''),
  fonteConversao: z.string().max(100).default(''),
  cliqueEm: z.iso.datetime(),
});
export type RegistrarAnuncioWhatsappInput = z.input<typeof registrarAnuncioWhatsappSchema>;

/** Uma linha por anúncio (`anuncioId`); cliques sem id ficam numa linha com `anuncioId` vazio. */
export const anuncioWhatsappResumoSchema = z.object({
  anuncioId: z.string(),
  titulo: z.string(),
  url: z.string(),
  origemApp: z.string(),
  cliques: z.number().int().nonnegative(),
  conversas: z.number().int().nonnegative(),
  primeiroCliqueEm: z.iso.datetime(),
  ultimoCliqueEm: z.iso.datetime(),
});
export type AnuncioWhatsappResumo = z.infer<typeof anuncioWhatsappResumoSchema>;

export const anunciosWhatsappResponseSchema = z.object({
  de: diaAnuncio,
  ate: diaAnuncio,
  data: z.array(anuncioWhatsappResumoSchema),
});
export type AnunciosWhatsappResponse = z.infer<typeof anunciosWhatsappResponseSchema>;

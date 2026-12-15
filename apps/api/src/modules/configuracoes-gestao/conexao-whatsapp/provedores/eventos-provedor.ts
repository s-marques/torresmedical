import { campo, objeto } from './cliente-provedor';

/** Tipos de mensagem que a integração reconhece (subconjunto de `MensagemWhatsappTipo`). */
export type TipoMensagemProvedor =
  'TEXTO' | 'IMAGEM' | 'AUDIO' | 'VIDEO' | 'DOCUMENTO' | 'FIGURINHA' | 'LOCALIZACAO' | 'CONTATO';

/** Mídia como o provedor entregou: o arquivo em base64 no webhook ou um link no S3 dele. */
export interface MidiaProvedor {
  base64: string | null;
  url: string | null;
  contentType: string | null;
  nomeArquivo: string | null;
}

/** Mensagem de uma conversa individual, já sem o formato do provedor (issue #376). */
export interface MensagemProvedor {
  tipo: 'MENSAGEM';
  idExterno: string;
  /** Número do contato (só dígitos, com DDI). */
  telefone: string;
  /** Enviada pelo próprio número do canal (celular da clínica), fora do sistema. */
  deMim: boolean;
  nomePerfil: string | null;
  enviadaEm: Date;
  tipoMensagem: TipoMensagemProvedor;
  /** Texto, legenda da mídia, `lat:<n>,lng:<n>` ou o cartão de contato. */
  conteudo: string;
  duracaoSegundos: number | null;
  /** Id no provedor da mensagem citada (resposta), quando houver. */
  respondeAIdExterno: string | null;
  midia: MidiaProvedor | null;
}

/** Confirmação de entrega ou leitura de mensagens enviadas (✓✓). */
export interface ReciboProvedor {
  tipo: 'RECIBO';
  idsExternos: string[];
  estado: 'ENTREGUE' | 'LIDA';
}

/** Evento de conexão (status do número). */
export interface ConexaoProvedor {
  tipo: 'CONEXAO';
  nome: string;
}

/** Motivo de descarte, para o log (sem dados da mensagem). */
export type MotivoIgnorado =
  'GRUPO' | 'SEM_NUMERO' | 'ECO_DA_API' | 'NAO_SUPORTADO' | 'FORMATO_INVALIDO';

export interface EventoIgnorado {
  tipo: 'IGNORADO';
  motivo: MotivoIgnorado;
}

export type EventoProvedor = MensagemProvedor | ReciboProvedor | ConexaoProvedor | EventoIgnorado;

const ignorado = (motivo: MotivoIgnorado): EventoIgnorado => ({ tipo: 'IGNORADO', motivo });

/** Corpo do webhook → evento normalizado, conforme o provedor do canal. */
export function converterEvento(
  provedor: 'DINASTI_API' | 'EVOLUTION_GO',
  corpo: unknown,
): EventoProvedor {
  return provedor === 'DINASTI_API'
    ? converterEventoDinasti(corpo)
    : converterEventoEvolution(corpo);
}

/**
 * DinastiAPI (docs/webhook-events.md): `{ eventType, userID, token, data: { type, event, base64,
 * mimeType, fileName, s3 } }`. A mensagem segue o whatsmeow em `data.event` (`Info` + `Message`).
 */
export function converterEventoDinasti(corpo: unknown): EventoProvedor {
  const raiz = objeto(corpo);
  const dados = objeto(raiz.data);
  const nome = texto(campo(raiz, 'eventType', 'type', 'event')) ?? texto(campo(dados, 'type'));
  if (!nome) return ignorado('FORMATO_INVALIDO');
  const evento = objeto(campo(dados, 'event'));

  if (nome === 'Message') {
    const info = objeto(campo(evento, 'Info'));
    // Com o eco ligado, o que o sistema enviou volta como mensagem própria.
    if (campo(info, 'IsFromAPI') === true) return ignorado('ECO_DA_API');
    const s3 = objeto(campo(dados, 's3'));
    return converterMensagem(info, objeto(campo(evento, 'Message')), evento, {
      base64: texto(campo(dados, 'base64')),
      url: texto(campo(s3, 'url')),
      contentType: texto(campo(dados, 'mimeType')) ?? texto(campo(s3, 'mimeType')),
      nomeArquivo: texto(campo(dados, 'fileName')) ?? texto(campo(s3, 'fileName')),
    });
  }
  if (nome === 'ReadReceipt' || nome === 'Receipt') {
    return converterRecibo(evento, campo(dados, 'state') ?? campo(evento, 'Type'));
  }
  return { tipo: 'CONEXAO', nome };
}

/**
 * Evolution Go (`pkg/whatsmeow/service/whatsmeow.go`): `{ event, data, state, instanceId,
 * instanceToken }`. Na mensagem, `data` é o `events.Message` do whatsmeow; a mídia vem dentro de
 * `data.Message` (`base64`, ou `mediaUrl` + `mimetype` com o MinIO ligado).
 */
export function converterEventoEvolution(corpo: unknown): EventoProvedor {
  const raiz = objeto(corpo);
  const nome = texto(campo(raiz, 'event', 'eventType', 'type'));
  if (!nome) return ignorado('FORMATO_INVALIDO');
  const dados = objeto(raiz.data);

  if (nome === 'Message') {
    const mensagem = objeto(campo(dados, 'Message'));
    return converterMensagem(objeto(campo(dados, 'Info')), mensagem, dados, {
      base64: texto(campo(mensagem, 'base64')),
      url: texto(campo(mensagem, 'mediaUrl')),
      contentType: texto(campo(mensagem, 'mimetype')),
      nomeArquivo: null,
    });
  }
  if (nome === 'Receipt')
    return converterRecibo(dados, campo(raiz, 'state') ?? campo(dados, 'Type'));
  return { tipo: 'CONEXAO', nome };
}

/** `Info` + `Message` do whatsmeow (iguais nos dois provedores) → mensagem normalizada. */
function converterMensagem(
  info: Record<string, unknown>,
  mensagemBruta: Record<string, unknown>,
  evento: Record<string, unknown>,
  midiaEntregue: MidiaProvedor,
): EventoProvedor {
  const idExterno = texto(campo(info, 'ID', 'Id'));
  if (!idExterno) return ignorado('FORMATO_INVALIDO');
  const chat = texto(campo(info, 'Chat')) ?? '';
  if (campo(info, 'IsGroup') === true || chat.endsWith('@g.us')) return ignorado('GRUPO');
  if (campo(evento, 'IsEdit') === true) return ignorado('NAO_SUPORTADO');

  const deMim = campo(info, 'IsFromMe') === true;
  // Contas com LID: o número vem no JID alternativo (`SenderAlt` / `RecipientAlt`).
  const candidatos = deMim
    ? [chat, campo(info, 'RecipientAlt')]
    : [chat, campo(info, 'Sender'), campo(info, 'SenderAlt')];
  const telefone = candidatos.map(telefoneDoJid).find((numero) => numero !== null) ?? null;
  if (!telefone) return ignorado('SEM_NUMERO');

  const conteudo = lerConteudo(desembrulhar(mensagemBruta));
  if (!conteudo) return ignorado('NAO_SUPORTADO');
  const temMidia =
    conteudo.tipo !== 'TEXTO' && conteudo.tipo !== 'LOCALIZACAO' && conteudo.tipo !== 'CONTATO';
  return {
    tipo: 'MENSAGEM',
    idExterno,
    telefone,
    deMim,
    nomePerfil: deMim ? null : texto(campo(info, 'PushName')),
    enviadaEm: dataDe(campo(info, 'Timestamp')),
    tipoMensagem: conteudo.tipo,
    conteudo: conteudo.texto,
    duracaoSegundos: conteudo.duracao,
    respondeAIdExterno: conteudo.citada,
    midia: temMidia
      ? {
          base64: midiaEntregue.base64,
          url: midiaEntregue.url,
          contentType: midiaEntregue.contentType ?? conteudo.contentType,
          nomeArquivo: midiaEntregue.nomeArquivo ?? conteudo.nomeArquivo,
        }
      : null,
  };
}

function converterRecibo(dados: Record<string, unknown>, estadoBruto: unknown): EventoProvedor {
  if (campo(dados, 'IsGroup') === true) return ignorado('GRUPO');
  const ids = campo(dados, 'MessageIDs', 'MessageIds');
  const idsExternos = Array.isArray(ids)
    ? ids.filter((id): id is string => typeof id === 'string' && id !== '')
    : [];
  const estado = estadoDoRecibo(estadoBruto);
  if (idsExternos.length === 0 || !estado) return ignorado('NAO_SUPORTADO');
  return { tipo: 'RECIBO', idsExternos, estado };
}

/**
 * Tipo do recibo no whatsmeow (`""` = entregue, `read`, `played`…) ou o `state` dos provedores
 * (`Delivered`, `Read`, `ReadSelf`). Leitura no próprio aparelho (`ReadSelf`) não conta.
 */
function estadoDoRecibo(valor: unknown): ReciboProvedor['estado'] | null {
  if (valor === undefined || valor === null || valor === '') return 'ENTREGUE';
  const nome = String(valor)
    .toLowerCase()
    .replaceAll(/[-_\s]/g, '');
  if (nome === 'delivered' || nome === 'delivery') return 'ENTREGUE';
  if (nome === 'read' || nome === 'played') return 'LIDA';
  return null;
}

/** Mensagens temporárias, de visualização única e documentos com legenda vêm embrulhados. */
function desembrulhar(mensagem: Record<string, unknown>): Record<string, unknown> {
  let atual = mensagem;
  for (let nivel = 0; nivel < 4; nivel += 1) {
    const embrulho = campo(
      atual,
      'ephemeralMessage',
      'viewOnceMessage',
      'viewOnceMessageV2',
      'viewOnceMessageV2Extension',
      'documentWithCaptionMessage',
    );
    if (embrulho === undefined) return atual;
    atual = objeto(campo(objeto(embrulho), 'message'));
  }
  return atual;
}

interface Conteudo {
  tipo: TipoMensagemProvedor;
  texto: string;
  duracao: number | null;
  citada: string | null;
  contentType: string | null;
  nomeArquivo: string | null;
}

const MIDIAS: readonly [string, TipoMensagemProvedor][] = [
  ['imageMessage', 'IMAGEM'],
  ['audioMessage', 'AUDIO'],
  ['videoMessage', 'VIDEO'],
  ['documentMessage', 'DOCUMENTO'],
  ['stickerMessage', 'FIGURINHA'],
];

function lerConteudo(mensagem: Record<string, unknown>): Conteudo | null {
  const conversa = texto(campo(mensagem, 'conversation'));
  if (conversa) return simples('TEXTO', conversa, null);

  const estendida = campo(mensagem, 'extendedTextMessage');
  if (estendida !== undefined) {
    const dados = objeto(estendida);
    const corpo = texto(campo(dados, 'text'));
    return corpo ? simples('TEXTO', corpo, citadaDe(dados)) : null;
  }

  for (const [chave, tipo] of MIDIAS) {
    const valor = campo(mensagem, chave);
    if (valor === undefined) continue;
    const dados = objeto(valor);
    const segundos = Number(campo(dados, 'seconds'));
    return {
      tipo,
      texto: texto(campo(dados, 'caption')) ?? '',
      duracao: Number.isFinite(segundos) && segundos > 0 ? Math.round(segundos) : null,
      citada: citadaDe(dados),
      contentType: texto(campo(dados, 'mimetype')),
      nomeArquivo: texto(campo(dados, 'fileName', 'title')),
    };
  }

  const local = campo(mensagem, 'locationMessage', 'liveLocationMessage');
  if (local !== undefined) {
    const dados = objeto(local);
    const lat = Number(campo(dados, 'degreesLatitude'));
    const lng = Number(campo(dados, 'degreesLongitude'));
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
    return simples('LOCALIZACAO', `lat:${lat},lng:${lng}`, citadaDe(dados));
  }

  const cartao = campo(mensagem, 'contactMessage');
  if (cartao !== undefined) {
    const dados = objeto(cartao);
    const nome = texto(campo(dados, 'displayName')) ?? '';
    const numero = /waid=(\d+)/.exec(texto(campo(dados, 'vcard')) ?? '')?.[1] ?? '';
    const corpo = [nome, numero].filter(Boolean).join(' ');
    return corpo ? simples('CONTATO', corpo, citadaDe(dados)) : null;
  }
  return null;
}

function simples(tipo: TipoMensagemProvedor, corpo: string, citada: string | null): Conteudo {
  return { tipo, texto: corpo, duracao: null, citada, contentType: null, nomeArquivo: null };
}

function citadaDe(dados: Record<string, unknown>): string | null {
  return texto(campo(objeto(campo(dados, 'contextInfo')), 'stanzaID', 'stanzaId'));
}

/**
 * Número de um JID de conversa individual (`5565999990000:3@s.whatsapp.net` → `5565999990000`).
 * Grupos, listas de transmissão, canais e JIDs `@lid` não têm número: `null`.
 */
export function telefoneDoJid(valor: unknown): string | null {
  if (typeof valor !== 'string') return null;
  const jid = valor.trim();
  if (!jid.endsWith('@s.whatsapp.net') && !jid.endsWith('@c.us')) return null;
  return /^(\d{8,15})[:@]/.exec(jid)?.[1] ?? null;
}

function dataDe(valor: unknown): Date {
  if (typeof valor === 'number' && Number.isFinite(valor) && valor > 0) {
    // Segundos (Unix) ou milissegundos.
    return new Date(valor < 1e12 ? valor * 1000 : valor);
  }
  if (typeof valor === 'string' && valor !== '') {
    const data = new Date(valor);
    if (!Number.isNaN(data.getTime()) && data.getUTCFullYear() > 2000) return data;
  }
  return new Date();
}

function texto(valor: unknown): string | null {
  return typeof valor === 'string' && valor.trim() !== '' ? valor : null;
}

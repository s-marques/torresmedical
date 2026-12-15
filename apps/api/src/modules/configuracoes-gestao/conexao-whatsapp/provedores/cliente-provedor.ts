import { BusinessException } from '../../../../common/errors/api.exception';

const TIMEOUT_MS = 15_000;

/** Estado da sessão do número no provedor. */
export interface EstadoSessao {
  /** Sessão autenticada: o celular leu o QR Code e o aparelho está vinculado. */
  logado: boolean;
  /** Número vinculado (só dígitos, com DDI), quando o provedor informa. */
  numero: string | null;
}

/**
 * Operações de conexão de um número (issue #375), iguais para DinastiAPI e Evolution Go: uma
 * instância por canal, criada com a credencial admin da integração (#374) e operada com o
 * token da própria instância.
 */
export interface ClienteProvedorWhatsapp {
  /** Cria a instância e devolve o id dela no provedor. */
  criarInstancia(dados: {
    nome: string;
    token: string;
    webhookUrl: string | null;
  }): Promise<string>;
  /** Inicia a sessão (o provedor passa a gerar o QR Code). */
  conectar(token: string, webhookUrl: string | null): Promise<void>;
  /** QR Code atual como `data:image/png;base64,…`, ou `null` se ainda não há. */
  qrCode(token: string): Promise<string | null>;
  estado(token: string, instanciaId: string): Promise<EstadoSessao>;
  /** Logout: o número sai dos aparelhos conectados e só volta com um QR Code novo. */
  desvincular(token: string): Promise<void>;
  excluirInstancia(instanciaId: string): Promise<void>;
  /**
   * Envia um texto (issue #376) com o id escolhido pelo sistema e devolve o id que o provedor
   * registrou (o mesmo, quando ele aceita o id).
   */
  enviarTexto(token: string, envio: EnvioTexto): Promise<string>;
  /** Atualiza o webhook e os eventos assinados de uma instância já criada. */
  assinarEventos(token: string, webhookUrl: string): Promise<void>;
}

export interface EnvioTexto {
  /** Só dígitos, com DDI. */
  telefone: string;
  texto: string;
  idExterno: string;
}

export interface RespostaProvedor {
  status: number;
  corpo: unknown;
}

const INDISPONIVEL = 'O servidor do WhatsApp não respondeu. Tente de novo em instantes.';
const RECUSOU = 'O servidor do WhatsApp recusou a operação.';

/**
 * Chamada HTTP ao provedor. Sem resposta: 422 `WHATSAPP_PROVEDOR_INDISPONIVEL` (o filtro troca a mensagem de 5xx pela genérica). Status fora de
 * 2xx só vira erro se não estiver em `aceitos`. URL, token e corpo nunca vão para mensagens de
 * erro nem para o log.
 */
export async function chamarProvedor(
  baseUrl: string,
  caminho: string,
  opcoes: {
    metodo?: 'GET' | 'POST' | 'PUT' | 'DELETE';
    cabecalhos: Record<string, string>;
    corpo?: unknown;
    aceitos?: readonly number[];
  },
): Promise<RespostaProvedor> {
  let resposta: Response;
  try {
    resposta = await fetch(`${baseUrl}${caminho}`, {
      method: opcoes.metodo ?? 'GET',
      headers: {
        ...opcoes.cabecalhos,
        ...(opcoes.corpo === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      body: opcoes.corpo === undefined ? undefined : JSON.stringify(opcoes.corpo),
      redirect: 'manual',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new BusinessException('WHATSAPP_PROVEDOR_INDISPONIVEL', INDISPONIVEL);
  }
  const corpo = await lerJson(resposta);
  const ok = resposta.status >= 200 && resposta.status < 300;
  if (!ok && !opcoes.aceitos?.includes(resposta.status)) throw provedorRecusou();
  return { status: resposta.status, corpo };
}

/** 422: o provedor respondeu com erro ou num formato inesperado. */
export function provedorRecusou(): BusinessException {
  return new BusinessException('WHATSAPP_PROVEDOR_RECUSOU', RECUSOU);
}

async function lerJson(resposta: Response): Promise<unknown> {
  try {
    return await resposta.json();
  } catch {
    return null;
  }
}

/** `corpo.data` quando o provedor envelopa a resposta (`{ data: … }`); senão o próprio corpo. */
export function dadosDe(corpo: unknown): Record<string, unknown> {
  const raiz = objeto(corpo);
  return objeto(raiz.data ?? raiz);
}

export function objeto(valor: unknown): Record<string, unknown> {
  return valor !== null && typeof valor === 'object' && !Array.isArray(valor)
    ? (valor as Record<string, unknown>)
    : {};
}

/** Primeiro campo presente entre os nomes (os provedores variam a caixa: `jid`, `Jid`, `JID`). */
export function campo(dados: Record<string, unknown>, ...nomes: string[]): unknown {
  const porNome = new Map(Object.entries(dados).map(([k, v]) => [k.toLowerCase(), v]));
  for (const nome of nomes) {
    const valor = porNome.get(nome.toLowerCase());
    if (valor !== undefined && valor !== null && valor !== '') return valor;
  }
  return undefined;
}

const DATA_URL_PNG = /^data:image\/png;base64,[A-Za-z0-9+/=]+$/;
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

/** QR Code como data URL PNG; aceita o base64 puro. Outro formato vira `null`. */
export function qrComoDataUrl(valor: unknown): string | null {
  if (typeof valor !== 'string') return null;
  const texto = valor.trim();
  if (DATA_URL_PNG.test(texto)) return texto;
  if (texto.length > 100 && BASE64.test(texto)) return `data:image/png;base64,${texto}`;
  return null;
}

/**
 * Número de um JID do WhatsApp (`5565999990000:12@s.whatsapp.net` → `5565999990000`). JID
 * `@lid` (identificador anônimo) não é número: `null`.
 */
export function numeroDoJid(valor: unknown): string | null {
  if (typeof valor !== 'string' || valor.includes('@lid')) return null;
  const numero = /^(\d{8,15})/.exec(valor.trim())?.[1];
  return numero ?? null;
}

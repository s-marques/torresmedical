import { createHmac, timingSafeEqual } from 'node:crypto';

export type Provedor = 'cloud-api' | 'dinastiapi';

export interface NumeroConfig {
  /** Nome curto usado nos comandos e nas evidências (ex.: clinica, dr-fulano). */
  rotulo: string;
  tipo: 'clinica' | 'profissional';
  provedor: Provedor;
  /** Cloud API (Meta): id do número no WhatsApp Manager e token de acesso. */
  phoneNumberId?: string;
  accessToken?: string;
  /** DinastiAPI: URL da instância e token do usuário/instância. */
  baseUrl?: string;
  token?: string;
  /** DinastiAPI: rota de envio de texto. Suposta, a confirmar no spec.yml do provedor. */
  enviarPath?: string;
}

export interface PocConfig {
  porta: number;
  /** Cloud API: segredo do app (assinatura do webhook) e token de verificação do handshake. */
  appSecret?: string;
  verifyToken?: string;
  graphVersion?: string;
  numeros: NumeroConfig[];
}

/** Só os 4 últimos dígitos: o log e as evidências nunca levam o telefone inteiro (LGPD). */
export function mascarar(telefone: string): string {
  const digitos = telefone.replaceAll(/\D/g, '');
  return digitos.length <= 4 ? '****' : `****${digitos.slice(-4)}`;
}

/** Confere o cabeçalho `X-Hub-Signature-256` (`sha256=<hmac do corpo bruto>`) da Cloud API. */
export function assinaturaValida(corpo: Buffer, cabecalho: string | undefined, segredo: string) {
  if (!cabecalho?.startsWith('sha256=')) return false;
  const esperado = createHmac('sha256', segredo).update(corpo).digest();
  const recebido = Buffer.from(cabecalho.slice('sha256='.length), 'hex');
  return recebido.length === esperado.length && timingSafeEqual(recebido, esperado);
}

export interface EventoRecebido {
  rotulo: string;
  mensagens: number;
  statusEntregas: number;
}

/**
 * Payload da Cloud API: `entry[].changes[].value`, com `metadata.phone_number_id` identificando
 * QUAL número recebeu (é assim que um único webhook atende vários números).
 */
export function lerWebhookCloudApi(payload: unknown, numeros: NumeroConfig[]): EventoRecebido[] {
  const porRotulo = new Map<string, EventoRecebido>();
  const entradas = (payload as { entry?: unknown[] } | null)?.entry ?? [];
  for (const entrada of entradas) {
    const mudancas = (entrada as { changes?: unknown[] }).changes ?? [];
    for (const mudanca of mudancas) {
      const valor = (mudanca as { value?: Record<string, unknown> }).value ?? {};
      const id = (valor.metadata as { phone_number_id?: string } | undefined)?.phone_number_id;
      const numero = numeros.find((n) => n.provedor === 'cloud-api' && n.phoneNumberId === id);
      const rotulo = numero?.rotulo ?? 'DESCONHECIDO';
      const atual = porRotulo.get(rotulo) ?? { rotulo, mensagens: 0, statusEntregas: 0 };
      atual.mensagens += Array.isArray(valor.messages) ? valor.messages.length : 0;
      atual.statusEntregas += Array.isArray(valor.statuses) ? valor.statuses.length : 0;
      porRotulo.set(rotulo, atual);
    }
  }
  return [...porRotulo.values()];
}

/** Só os nomes dos campos de primeiro nível: o payload da DinastiAPI não está documentado. */
export function formaDoPayload(payload: unknown): string[] {
  return payload && typeof payload === 'object' ? Object.keys(payload).sort() : [];
}

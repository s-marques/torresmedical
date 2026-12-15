import { Transactional, TransactionHost } from '@nestjs-cls/transactional';
import { Injectable, Logger } from '@nestjs/common';
import { z } from 'zod';
import type { Prisma } from '../../../generated/prisma/client';
import { EventPublisher } from '../../../common/messaging/event-publisher';
import type { PrismaAdapter } from '../../../common/prisma/prisma-transaction';
import { ArquivosService } from '../../../common/storage/arquivos.service';
import type { MensagemProvedor, ReciboProvedor } from './provedores/eventos-provedor';

/** Fato publicado quando o webhook guarda uma mensagem ou um recibo do provedor (só o id). */
export const EVENTO_WHATSAPP_RECEBIDO = 'configuracoes-gestao.evento-whatsapp.recebido';

/** Maior mídia guardada (o WhatsApp limita foto, áudio e vídeo a 16 MB). Acima disso, indisponível. */
export const MAX_MIDIA_BYTES = 20 * 1024 * 1024;

const USO_MIDIA = 'whatsapp-midia';
const TIMEOUT_DOWNLOAD_MS = 30_000;

/** Mídia depois do webhook: o arquivo já guardado, ou o link do S3 do provedor para baixar. */
export interface MidiaGuardada {
  arquivoId: string | null;
  url: string | null;
  contentType: string | null;
  nomeArquivo: string | null;
}

export type MensagemGuardada = Omit<MensagemProvedor, 'midia'> & { midia: MidiaGuardada | null };
export type EventoGuardado = MensagemGuardada | ReciboProvedor;

export interface EventoWhatsappRecebidoDto {
  id: string;
  canalId: string;
  evento: EventoGuardado;
}

const texto = z.string().nullable();
const eventoGuardadoSchema = z.discriminatedUnion('tipo', [
  z.object({
    tipo: z.literal('MENSAGEM'),
    idExterno: z.string(),
    telefone: z.string(),
    deMim: z.boolean(),
    nomePerfil: texto,
    enviadaEm: z.coerce.date(),
    tipoMensagem: z.enum([
      'TEXTO',
      'IMAGEM',
      'AUDIO',
      'VIDEO',
      'DOCUMENTO',
      'FIGURINHA',
      'LOCALIZACAO',
      'CONTATO',
    ]),
    conteudo: z.string(),
    duracaoSegundos: z.number().nullable(),
    respondeAIdExterno: texto,
    midia: z
      .object({ arquivoId: texto, url: texto, contentType: texto, nomeArquivo: texto })
      .nullable(),
  }),
  z.object({
    tipo: z.literal('RECIBO'),
    idsExternos: z.array(z.string()),
    estado: z.enum(['ENTREGUE', 'LIDA']),
  }),
]);

/**
 * Caixa de entrada do webhook do WhatsApp (issue #376). O webhook responde rápido: guarda o evento
 * já convertido (e a mídia que veio em base64) e publica só o id; o consumidor do comercial lê,
 * grava na conversa e apaga a linha. Telefone, texto e mídia nunca vão para o log.
 */
@Injectable()
export class EventosWhatsappRecebidosService {
  private readonly logger = new Logger(EventosWhatsappRecebidosService.name);

  constructor(
    private readonly txHost: TransactionHost<PrismaAdapter>,
    private readonly events: EventPublisher,
    private readonly arquivos: ArquivosService,
  ) {}

  @Transactional()
  async registrar(canalId: string, evento: MensagemProvedor | ReciboProvedor): Promise<string> {
    const guardado: EventoGuardado =
      evento.tipo === 'MENSAGEM' ? { ...evento, midia: await this.guardarMidia(evento) } : evento;
    const registro = await this.txHost.tx.eventoWhatsappRecebido.create({
      data: { canalId, dados: toJson(guardado) },
      select: { id: true },
    });
    await this.events.publish(EVENTO_WHATSAPP_RECEBIDO, { eventoId: registro.id });
    return registro.id;
  }

  /** `null` se já foi processado (linha apagada). */
  async ler(id: string): Promise<EventoWhatsappRecebidoDto | null> {
    const registro = await this.txHost.tx.eventoWhatsappRecebido.findUnique({ where: { id } });
    if (!registro) return null;
    const evento = eventoGuardadoSchema.safeParse(registro.dados);
    if (!evento.success) {
      this.logger.warn(`Evento do WhatsApp ${id} em formato inesperado; descartado`);
      return null;
    }
    return { id, canalId: registro.canalId, evento: evento.data };
  }

  async remover(id: string): Promise<void> {
    await this.txHost.tx.eventoWhatsappRecebido.deleteMany({ where: { id } });
  }

  /**
   * Baixa a mídia que o provedor deixou no S3 dele e guarda em `whatsapp-midia`. Melhor esforço:
   * sem resposta, link inválido ou arquivo grande demais, `null` (a mensagem fica com a mídia
   * indisponível).
   */
  async baixarMidia(midia: MidiaGuardada): Promise<string | null> {
    if (!midia.url || !/^https?:\/\//i.test(midia.url)) return null;
    try {
      const resposta = await fetch(midia.url, {
        redirect: 'manual',
        signal: AbortSignal.timeout(TIMEOUT_DOWNLOAD_MS),
      });
      const tamanho = Number(resposta.headers.get('content-length') ?? 0);
      if (!resposta.ok || tamanho > MAX_MIDIA_BYTES) return null;
      const conteudo = Buffer.from(await resposta.arrayBuffer());
      const contentType =
        midia.contentType ?? resposta.headers.get('content-type') ?? 'application/octet-stream';
      return await this.salvar(conteudo, contentType, midia.nomeArquivo);
    } catch {
      this.logger.warn('Não foi possível baixar a mídia de uma mensagem do WhatsApp');
      return null;
    }
  }

  private async guardarMidia(mensagem: MensagemProvedor): Promise<MidiaGuardada | null> {
    const midia = mensagem.midia;
    if (!midia) return null;
    const contentType = midia.contentType ?? 'application/octet-stream';
    const conteudo = midia.base64 ? decodificar(midia.base64) : null;
    const arquivoId = conteudo ? await this.salvar(conteudo, contentType, midia.nomeArquivo) : null;
    return {
      arquivoId,
      // Com o arquivo guardado, o link do provedor não é mais preciso.
      url: arquivoId ? null : midia.url,
      contentType: midia.contentType,
      nomeArquivo: midia.nomeArquivo,
    };
  }

  private async salvar(
    conteudo: Buffer,
    contentType: string,
    nomeArquivo: string | null,
  ): Promise<string | null> {
    if (conteudo.length === 0 || conteudo.length > MAX_MIDIA_BYTES) return null;
    const tipo = (contentType.split(';')[0] ?? '').trim().toLowerCase();
    const arquivo = await this.arquivos.salvarGerado({
      uso: USO_MIDIA,
      nomeOriginal: nomeArquivo ?? `midia.${extensaoDe(tipo)}`,
      contentType: tipo || 'application/octet-stream',
      conteudo,
      criadoPor: null,
    });
    return arquivo.id;
  }
}

/** Base64 puro ou data URL; acima do limite, `null` (sem decodificar). */
function decodificar(base64: string): Buffer | null {
  const puro = base64.slice(base64.indexOf(',') + 1).replaceAll(/\s/g, '');
  if (puro.length === 0 || (puro.length * 3) / 4 > MAX_MIDIA_BYTES) return null;
  return Buffer.from(puro, 'base64');
}

const EXTENSOES: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'audio/ogg': 'ogg',
  'audio/mpeg': 'mp3',
  'audio/mp4': 'm4a',
  'audio/aac': 'aac',
  'video/mp4': 'mp4',
  'video/3gpp': '3gp',
  'application/pdf': 'pdf',
};

function extensaoDe(contentType: string): string {
  return EXTENSOES[contentType] ?? 'bin';
}

function toJson(valor: EventoGuardado): Prisma.InputJsonObject {
  return JSON.parse(JSON.stringify(valor)) as Prisma.InputJsonObject;
}

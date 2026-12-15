import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { BaseConsumer, MessageConsumer } from '../../../common/messaging/message-consumer';
import type { MessageEnvelope } from '../../../common/messaging/message-envelope';
import { EVENTO_WHATSAPP_RECEBIDO } from '../../configuracoes-gestao/conexao-whatsapp/eventos-whatsapp-recebidos.service';
import { RecebimentoWhatsappService } from './recebimento-whatsapp.service';

const payloadSchema = z.object({ eventoId: z.uuid() });
type Payload = z.infer<typeof payloadSchema>;

/**
 * Grava na conversa a mensagem ou a confirmação de leitura que o webhook do canal guardou
 * (issue #376) e, para mensagem do cliente, publica `comercial.whatsapp.mensagem-recebida` (IA).
 * Idempotente pelo evento e pelo id da mensagem no provedor. Pode baixar mídia do S3 do provedor
 * (até 30 s), por isso o prazo maior.
 */
@Injectable()
@MessageConsumer({
  queue: 'comercial.receber-evento-whatsapp',
  events: [EVENTO_WHATSAPP_RECEBIDO],
  payloadSchema,
  transactionTimeoutMs: 45_000,
})
export class ReceberEventoWhatsappConsumer extends BaseConsumer<Payload> {
  constructor(private readonly recebimento: RecebimentoWhatsappService) {
    super();
  }

  async handle({ payload }: MessageEnvelope<Payload>): Promise<void> {
    await this.recebimento.processar(payload.eventoId);
  }
}

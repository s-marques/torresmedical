import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { BaseConsumer, MessageConsumer } from '../../../common/messaging/message-consumer';
import type { MessageEnvelope } from '../../../common/messaging/message-envelope';
import { COMANDO_ENVIAR_MENSAGEM } from './atendimento-whatsapp.service';
import { EnvioWhatsappService } from './envio-whatsapp.service';

const payloadSchema = z.object({ mensagemId: z.uuid() });
type Payload = z.infer<typeof payloadSchema>;

/**
 * Envia ao provedor do canal cada mensagem gravada como "Pendente" (issue #376). Idempotente pelo
 * status da mensagem; sem resposta do provedor, tenta de novo com backoff e, esgotadas as
 * tentativas, marca a mensagem com falha antes da DLQ. A transação inclui a chamada ao provedor
 * (até 15 s), por isso o prazo maior.
 */
@Injectable()
@MessageConsumer({
  queue: 'comercial.enviar-mensagem-whatsapp',
  events: [COMANDO_ENVIAR_MENSAGEM],
  payloadSchema,
  transactionTimeoutMs: 30_000,
})
export class EnviarMensagemWhatsappConsumer extends BaseConsumer<Payload> {
  constructor(private readonly envio: EnvioWhatsappService) {
    super();
  }

  async handle({ payload }: MessageEnvelope<Payload>): Promise<void> {
    await this.envio.enviar(payload.mensagemId);
  }

  override async onDeadLetter({ payload }: MessageEnvelope<Payload>): Promise<void> {
    await this.envio.marcarFalha(payload.mensagemId);
  }
}

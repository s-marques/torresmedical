import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { BaseConsumer, MessageConsumer } from '../../../../common/messaging/message-consumer';
import type { MessageEnvelope } from '../../../../common/messaging/message-envelope';
import {
  EVENTO_MENSAGEM_RECEBIDA,
  PrimeiroAtendimentoIaService,
} from './primeiro-atendimento-ia.service';

const payloadSchema = z.object({ conversaId: z.uuid(), mensagemId: z.uuid() });
type Payload = z.infer<typeof payloadSchema>;

/**
 * O recebimento pelo webhook do canal (#376) publica `comercial.whatsapp.mensagem-recebida` ao gravar uma
 * mensagem do cliente; este consumidor deixa a IA responder. Idempotente por mensagem. A transação
 * do `handle` inclui a chamada ao modelo (até 2 tentativas de 30 s), por isso o prazo maior.
 */
@Injectable()
@MessageConsumer({
  queue: 'comercial.responder-primeiro-atendimento',
  events: [EVENTO_MENSAGEM_RECEBIDA],
  payloadSchema,
  transactionTimeoutMs: 90_000,
})
export class ResponderPrimeiroAtendimentoConsumer extends BaseConsumer<Payload> {
  constructor(private readonly atendimento: PrimeiroAtendimentoIaService) {
    super();
  }

  async handle({ payload }: MessageEnvelope<Payload>): Promise<void> {
    await this.atendimento.processar(payload);
  }
}

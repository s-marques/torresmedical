import type { MessageEnvelope } from '../../../../common/messaging/message-envelope';
import { ResponderPrimeiroAtendimentoConsumer } from './responder-primeiro-atendimento.consumer';
import {
  EVENTO_MENSAGEM_RECEBIDA,
  type PrimeiroAtendimentoIaService,
} from './primeiro-atendimento-ia.service';

describe('ResponderPrimeiroAtendimentoConsumer', () => {
  it('entrega a mensagem recebida ao motor da IA', async () => {
    const processar = jest.fn().mockResolvedValue('RESPONDEU');
    const consumidor = new ResponderPrimeiroAtendimentoConsumer({
      processar,
    } as unknown as PrimeiroAtendimentoIaService);
    const payload = {
      conversaId: 'c0000000-0000-4000-8000-000000000001',
      mensagemId: 'a0000000-0000-4000-8000-000000000001',
    };

    await consumidor.handle({ payload } as MessageEnvelope<typeof payload>);

    expect(processar).toHaveBeenCalledWith(payload);
  });

  it('o evento segue o padrão <modulo>.<entidade>.<acao-no-passado>', () => {
    expect(EVENTO_MENSAGEM_RECEBIDA).toBe('comercial.whatsapp.mensagem-recebida');
  });
});

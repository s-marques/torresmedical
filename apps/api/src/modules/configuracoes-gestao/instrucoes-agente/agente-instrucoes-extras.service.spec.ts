import { txHostFalso } from '../../../../test/utils/tx-host-falso';
import { AgenteInstrucoesExtrasService } from './agente-instrucoes-extras.service';

describe('AgenteInstrucoesExtrasService', () => {
  it('ativas: só as ativas e não excluídas, em ordem de criação, com título e descrição', async () => {
    const extras = [{ titulo: 'Promoção', descricao: 'Check-up com desconto.' }];
    const fake = txHostFalso('agenteInstrucaoExtra', extras);
    const service = new AgenteInstrucoesExtrasService(fake.txHost);

    expect(await service.ativas()).toEqual(extras);
    expect(fake.delegate.findMany).toHaveBeenCalledWith({
      where: { ativo: true, deletedAt: null },
      orderBy: { createdAt: 'asc' },
      select: { titulo: true, descricao: true },
    });
  });
});

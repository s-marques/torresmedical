import { MensagensAutomaticasService } from './mensagens-automaticas.service';

const ID = '11111111-1111-4111-8111-111111111111';

function automacao() {
  return {
    id: ID,
    nome: 'Aniversariantes do Dia',
    tipoEnvio: 'TEXTO',
    canalId: '22222222-2222-4222-8222-222222222222',
    canal: { nome: 'Recepção' },
    filtro: 'ANIVERSARIANTES_DIA',
    origemClienteId: null,
    origemCliente: null,
    diasCompra: null,
    horario: '09:00',
    diasSemana: [0, 1, 2, 3, 4, 5, 6],
    ativa: true,
    mensagem: 'Feliz aniversário, {nome}!',
    ultimoEnvioEm: null,
    createdAt: new Date('2026-07-20T14:45:58.000Z'),
  };
}

describe('MensagensAutomaticasService', () => {
  it('o total enviado soma os envios do sistema novo e o histórico migrado do legado', async () => {
    const groupBy = jest.fn(async (_args: { where: unknown }) => [
      { mensagemAutomaticaId: ID, _count: { _all: 80 } },
    ]);
    const tx = {
      mensagemAutomatica: { findMany: jest.fn(async () => [automacao()]) },
      envioCampanha: { groupBy },
    };
    const service = new MensagensAutomaticasService({ tx } as never, {} as never, {} as never);

    const [dto] = await service.list();

    expect(dto?.totalEnviados).toBe(80);
    expect(groupBy.mock.calls[0]?.[0]?.where).toEqual({
      mensagemAutomaticaId: { in: [ID] },
      status: { in: ['ENFILEIRADO', 'ENVIADO'] },
    });
  });
});

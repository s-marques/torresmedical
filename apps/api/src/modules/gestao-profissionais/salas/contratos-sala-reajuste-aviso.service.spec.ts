import type { TransactionHost } from '@nestjs-cls/transactional';
import type { AuditService } from '../../../common/audit/audit.service';
import type { PrismaAdapter } from '../../../common/prisma/prisma-transaction';
import type { NotificadorReajusteContrato } from './contratos-sala-reajuste-aviso';
import { ContratosSalaReajusteAvisoService } from './contratos-sala-reajuste-aviso.service';

jest.mock('@nestjs-cls/transactional', () => ({
  ...jest.requireActual('@nestjs-cls/transactional'),
  Transactional: () => () => undefined,
}));

const HOJE = new Date('2026-11-26T15:00:00.000Z');

function contrato(id: string, proximo: string, avisoDe: string | null = null) {
  return {
    id,
    locatarioTipo: 'PROFISSIONAL',
    profissionalId: `prof-${id}`,
    pacienteId: null,
    proximoReajusteEm: new Date(`${proximo}T00:00:00.000Z`),
    avisoReajusteDe: avisoDe ? new Date(`${avisoDe}T00:00:00.000Z`) : null,
  };
}

function montar(contratos: ReturnType<typeof contrato>[], enviado = true) {
  const findMany = jest.fn().mockResolvedValue(contratos);
  const update = jest
    .fn()
    .mockImplementation(({ where, data }) => Promise.resolve({ id: where.id, ...data }));
  const txHost = {
    tx: { contratoSala: { findMany, update } },
  } as unknown as TransactionHost<PrismaAdapter>;
  const record = jest.fn().mockResolvedValue(undefined);
  const avisar = jest.fn().mockResolvedValue(enviado);
  const servico = new ContratosSalaReajusteAvisoService(
    txHost,
    { record } as unknown as AuditService,
    { avisar } as NotificadorReajusteContrato,
  );
  return { servico, findMany, update, record, avisar };
}

describe('ContratosSalaReajusteAvisoService', () => {
  it('busca os ativos com reajuste de hoje até hoje + 30 dias', async () => {
    const { servico, findMany } = montar([]);

    await servico.avisarDevidos(HOJE);

    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          status: 'ATIVO',
          deletedAt: null,
          proximoReajusteEm: {
            gte: new Date('2026-11-26T00:00:00.000Z'),
            lte: new Date('2026-12-26T00:00:00.000Z'),
          },
        }),
      }),
    );
  });

  it('avisa só com ids, marca a data avisada e audita', async () => {
    const { servico, avisar, update, record } = montar([contrato('c1', '2026-12-26')]);

    expect(await servico.avisarDevidos(HOJE)).toBe(1);

    expect(avisar).toHaveBeenCalledWith({
      contratoId: 'c1',
      locatarioTipo: 'PROFISSIONAL',
      profissionalId: 'prof-c1',
      pacienteId: null,
      proximoReajusteEm: '2026-12-26',
      diasRestantes: 30,
    });
    expect(update).toHaveBeenCalledWith({
      where: { id: 'c1' },
      data: { avisoReajusteDe: new Date('2026-12-26T00:00:00.000Z') },
    });
    expect(record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'UPDATE', entity: 'ContratoSala', entityId: 'c1' }),
    );
  });

  it('não avisa de novo a mesma data de reajuste (uma única vez)', async () => {
    const { servico, avisar, update } = montar([contrato('c1', '2026-12-26', '2026-12-26')]);

    expect(await servico.avisarDevidos(HOJE)).toBe(0);

    expect(avisar).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
  });

  it('avisa de novo quando a data de reajuste mudou depois do último aviso', async () => {
    const { servico, avisar } = montar([contrato('c1', '2027-01-05', '2026-12-26')]);

    expect(await servico.avisarDevidos(HOJE)).toBe(1);
    expect(avisar).toHaveBeenCalledTimes(1);
  });

  it('não marca o contrato quando o canal não entregou o aviso', async () => {
    const { servico, update, record } = montar([contrato('c1', '2026-12-01')], false);

    expect(await servico.avisarDevidos(HOJE)).toBe(0);

    expect(update).not.toHaveBeenCalled();
    expect(record).not.toHaveBeenCalled();
  });

  it('pula contrato sem próxima data', async () => {
    const semData = { ...contrato('c1', '2026-12-01'), proximoReajusteEm: null };
    const { servico, avisar } = montar([semData as unknown as ReturnType<typeof contrato>]);

    expect(await servico.avisarDevidos(HOJE)).toBe(0);
    expect(avisar).not.toHaveBeenCalled();
  });
});

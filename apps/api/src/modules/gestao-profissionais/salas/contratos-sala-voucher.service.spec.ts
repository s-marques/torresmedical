import type { TransactionHost } from '@nestjs-cls/transactional';
import type { PrismaAdapter } from '../../../common/prisma/prisma-transaction';
import { ContratosSalaVoucherService } from './contratos-sala-voucher.service';

const ID_CONTRATO = '0b9c1f7e-1a2b-4c3d-8e9f-0a1b2c3d4e5f';
const ID_PROF = '1b9c1f7e-1a2b-4c3d-8e9f-0a1b2c3d4e5f';
const ID_AGENDAMENTO = '2b9c1f7e-1a2b-4c3d-8e9f-0a1b2c3d4e5f';
const ID_USUARIO = '3b9c1f7e-1a2b-4c3d-8e9f-0a1b2c3d4e5f';

/** Primeiro dia do mês corrente (UTC): com fim aberto, a vigência tem 1 mês. */
function primeiroDiaDoMes(): Date {
  const hoje = new Date();
  return new Date(Date.UTC(hoje.getUTCFullYear(), hoje.getUTCMonth(), 1));
}

const CONTRATO = {
  id: ID_CONTRATO,
  numero: 12,
  vouchersMensais: 26,
  valorVoucher: 250,
  dataInicio: primeiroDiaDoMes(),
  dataFim: null as Date | null,
  vouchersAnteriores: 0,
};

function setup(usados: number[] = [], contrato: typeof CONTRATO | null = CONTRATO) {
  const uso = (numero: number, estornadoEm: Date | null = null) => ({
    id: `uso-${numero}`,
    contratoSalaId: ID_CONTRATO,
    agendamentoId: ID_AGENDAMENTO,
    numero,
    valor: 250,
    usadoEm: new Date('2026-12-01T12:00:00.000Z'),
    estornadoEm,
  });
  const contratoSala = {
    findFirst: jest.fn().mockResolvedValue(contrato),
    findMany: jest.fn().mockResolvedValue(contrato ? [contrato] : []),
  };
  const contratoSalaVoucherUso = {
    findMany: jest.fn().mockResolvedValue(usados.map((numero) => ({ numero }))),
    count: jest.fn().mockResolvedValue(usados.length),
    findFirst: jest.fn().mockResolvedValue(null),
    create: jest
      .fn()
      .mockImplementation(({ data }: { data: { numero: number } }) =>
        Promise.resolve(uso(data.numero)),
      ),
    update: jest
      .fn()
      .mockImplementation(({ data }: { data: { estornadoEm: Date } }) =>
        Promise.resolve(uso(1, data.estornadoEm)),
      ),
    aggregate: jest.fn().mockResolvedValue({ _sum: { valor: 750 } }),
  };
  const tx = { contratoSala, contratoSalaVoucherUso, $queryRaw: jest.fn().mockResolvedValue([]) };
  const service = new ContratosSalaVoucherService({
    tx,
  } as unknown as TransactionHost<PrismaAdapter>);
  return { service, contratoSala, uso: contratoSalaVoucherUso, tx, criarUso: uso };
}

describe('ContratosSalaVoucherService (#388)', () => {
  it('resumoDaProfissional: total = mensais × meses, saldo e valores equivalentes', async () => {
    const { service, contratoSala } = setup([1, 2, 3]);
    expect(await service.resumoDaProfissional(ID_PROF)).toEqual({
      contratoId: ID_CONTRATO,
      contratoNumero: 12,
      vouchersMensais: 26,
      valorVoucher: 250,
      total: 26,
      usados: 3,
      anteriores: 0,
      saldo: 23,
      valorTotal: 6500,
      valorConsumido: 750,
    });
    expect(contratoSala.findFirst.mock.calls[0][0].where).toMatchObject({
      profissionalId: ID_PROF,
      permuta: true,
      status: 'ATIVO',
      deletedAt: null,
    });
  });

  it('resumoDaProfissional e resumoDoContrato: nulos sem contrato de permuta', async () => {
    const { service } = setup([], null);
    expect(await service.resumoDaProfissional(ID_PROF)).toBeNull();
    expect(await service.resumoDoContrato(ID_CONTRATO)).toBeNull();
  });

  it('usar: pega o menor número livre, bloqueia o contrato e grava valor e usuário', async () => {
    const { service, uso, tx } = setup([1, 2, 4]);
    const { uso: criado, resumo } = await service.usar(ID_AGENDAMENTO, ID_PROF, ID_USUARIO);

    expect(tx.$queryRaw).toHaveBeenCalled();
    expect(uso.create).toHaveBeenCalledWith({
      data: {
        contratoSalaId: ID_CONTRATO,
        agendamentoId: ID_AGENDAMENTO,
        numero: 3,
        valor: 250,
        usuarioId: ID_USUARIO,
      },
    });
    expect(criado).toMatchObject({ numero: 3, valor: 250, contratoId: ID_CONTRATO });
    expect(resumo).toMatchObject({ usados: 4, saldo: 22 });
  });

  it('usar: 422 sem contrato de permuta vigente', async () => {
    const { service, uso } = setup([], null);
    await expect(service.usar(ID_AGENDAMENTO, ID_PROF, null)).rejects.toMatchObject({
      status: 422,
      code: 'VOUCHER_SEM_CONTRATO',
    });
    expect(uso.create).not.toHaveBeenCalled();
  });

  it('usar: 422 quando o saldo acabou', async () => {
    const todos = Array.from({ length: 26 }, (_, i) => i + 1);
    const { service, uso } = setup(todos);
    await expect(service.usar(ID_AGENDAMENTO, ID_PROF, null)).rejects.toMatchObject({
      status: 422,
      code: 'VOUCHER_SEM_SALDO',
    });
    expect(uso.create).not.toHaveBeenCalled();
  });

  it('anteriores ao sistema abatem o saldo sem mudar o valor consumido (#398)', async () => {
    const { service } = setup([1, 2], { ...CONTRATO, vouchersAnteriores: 20 });
    const resumo = await service.resumoDaProfissional(ID_PROF);
    expect(resumo).toMatchObject({
      total: 26,
      usados: 2,
      anteriores: 20,
      saldo: 4,
      valorConsumido: 500,
    });
  });

  it('usar: a numeração continua depois dos vouchers anteriores ao sistema (#398)', async () => {
    const { service, uso } = setup([21], { ...CONTRATO, vouchersAnteriores: 20 });
    const { uso: criado } = await service.usar(ID_AGENDAMENTO, ID_PROF, ID_USUARIO);

    expect(criado.numero).toBe(22);
    expect(uso.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ numero: 22 }),
    });
  });

  it('usar: 422 quando os anteriores ao sistema já esgotaram o saldo (#398)', async () => {
    const { service, uso } = setup([], { ...CONTRATO, vouchersAnteriores: 26 });
    await expect(service.usar(ID_AGENDAMENTO, ID_PROF, null)).rejects.toMatchObject({
      status: 422,
      code: 'VOUCHER_SEM_SALDO',
    });
    expect(uso.create).not.toHaveBeenCalled();
  });

  it('estornar: marca o voucher ativo como estornado; sem voucher ativo devolve nulo', async () => {
    const { service, uso, criarUso } = setup();
    expect(await service.estornar(ID_AGENDAMENTO)).toBeNull();
    expect(uso.update).not.toHaveBeenCalled();

    uso.findFirst.mockResolvedValue(criarUso(1));
    expect(await service.estornar(ID_AGENDAMENTO)).toMatchObject({ numero: 1 });
    expect(uso.update).toHaveBeenCalledWith({
      where: { id: 'uso-1' },
      data: { estornadoEm: expect.any(Date) },
    });
  });

  it('extratoDoContrato lista ativos e estornados, do mais recente ao mais antigo (#397)', async () => {
    const { service, uso } = setup();
    uso.findMany.mockResolvedValue([
      {
        id: 'uso-2',
        numero: 2,
        valor: 250,
        usadoEm: new Date('2026-12-03T12:00:00.000Z'),
        estornadoEm: new Date('2026-12-04T12:00:00.000Z'),
        agendamento: { numero: 1225 },
      },
      {
        id: 'uso-1',
        numero: 1,
        valor: 250,
        usadoEm: new Date('2026-12-02T12:00:00.000Z'),
        estornadoEm: null,
        agendamento: { numero: 1224 },
      },
    ]);

    expect(await service.extratoDoContrato(ID_CONTRATO)).toEqual([
      {
        id: 'uso-2',
        numero: 2,
        valor: 250,
        usadoEm: '2026-12-03T12:00:00.000Z',
        estornadoEm: '2026-12-04T12:00:00.000Z',
        agendamentoNumero: 1225,
      },
      {
        id: 'uso-1',
        numero: 1,
        valor: 250,
        usadoEm: '2026-12-02T12:00:00.000Z',
        estornadoEm: null,
        agendamentoNumero: 1224,
      },
    ]);
    expect(uso.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { contratoSalaId: ID_CONTRATO },
        orderBy: [{ usadoEm: 'desc' }, { numero: 'desc' }],
      }),
    );
  });

  it('usoDoAgendamento só considera o voucher não estornado', async () => {
    const { service, uso, criarUso } = setup();
    uso.findFirst.mockResolvedValue(criarUso(2));
    expect(await service.usoDoAgendamento(ID_AGENDAMENTO)).toMatchObject({ numero: 2 });
    expect(uso.findFirst).toHaveBeenCalledWith({
      where: { agendamentoId: ID_AGENDAMENTO, estornadoEm: null },
    });
  });

  it('valorConsumidoNoPeriodo soma só os não estornados do período', async () => {
    const { service, uso } = setup();
    const de = new Date('2026-12-01T00:00:00.000Z');
    const ate = new Date('2027-01-01T00:00:00.000Z');
    expect(await service.valorConsumidoNoPeriodo(de, ate)).toBe(750);
    expect(uso.aggregate).toHaveBeenCalledWith({
      where: { estornadoEm: null, usadoEm: { gte: de, lt: ate } },
      _sum: { valor: true },
    });
  });

  it('resumoGeral soma usados, saldo e valor consumido dos contratos de permuta ativos', async () => {
    const { service } = setup([1, 2]);
    expect(await service.resumoGeral()).toEqual({ usados: 2, saldo: 24, valorConsumido: 500 });
  });
});

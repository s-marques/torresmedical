import type { TransactionHost } from '@nestjs-cls/transactional';
import { Prisma } from '../../../generated/prisma/client';
import type { PrismaAdapter } from '../../../common/prisma/prisma-transaction';
import { ContasBancariasService, toContaBancaria } from './contas-bancarias.service';

const ID = '0b9c1f7e-1a2b-4c3d-8e9f-0a1b2c3d4e5f';
const CONTA = {
  id: ID,
  nome: 'Conta Teste',
  tipo: 'CORRENTE' as const,
  banco: 'Banco Teste',
  agencia: '0001',
  conta: '12345-6',
  saldoInicial: new Prisma.Decimal('1000'),
  dataSaldoInicial: null as Date | null,
  saldoInicialConfirmado: false,
  ativo: true,
  createdAt: new Date('2026-10-01T12:00:00.000Z'),
  updatedAt: new Date('2026-10-01T12:00:00.000Z'),
  deletedAt: null,
};

function setup({
  recebido = '300',
  pago = '450.25',
}: { recebido?: string | null; pago?: string | null } = {}) {
  const contaBancaria = {
    findMany: jest.fn().mockResolvedValue([CONTA]),
    findFirst: jest.fn().mockResolvedValue(CONTA),
    count: jest.fn().mockResolvedValue(1),
    create: jest.fn().mockResolvedValue(CONTA),
    update: jest.fn().mockResolvedValue(CONTA),
  };
  const contaReceberBaixa = {
    aggregate: jest.fn().mockResolvedValue({
      _sum: { valorRecebido: recebido === null ? null : new Prisma.Decimal(recebido) },
    }),
  };
  const contaPagarBaixa = {
    aggregate: jest
      .fn()
      .mockResolvedValue({ _sum: { valorPago: pago === null ? null : new Prisma.Decimal(pago) } }),
  };
  const txHost = {
    tx: { contaBancaria, contaReceberBaixa, contaPagarBaixa },
  } as unknown as TransactionHost<PrismaAdapter>;
  return {
    service: new ContasBancariasService(txHost),
    contaBancaria,
    contaReceberBaixa,
    contaPagarBaixa,
  };
}

describe('ContasBancariasService', () => {
  it('toContaBancaria converte decimais em texto e a data em AAAA-MM-DD', () => {
    expect(
      toContaBancaria(
        { ...CONTA, dataSaldoInicial: new Date('2026-09-01T00:00:00.000Z') },
        new Prisma.Decimal('12.5'),
      ),
    ).toMatchObject({ saldoInicial: '1000', dataSaldoInicial: '2026-09-01', saldo: '12.5' });
  });

  it('list traz o saldo: inicial + recebidos − pagos, só das ativas e não excluídas', async () => {
    const { service, contaBancaria } = setup();
    const res = await service.list({ search: undefined });
    expect(res).toMatchObject({ total: 1, data: [{ id: ID, saldo: '849.75' }] });
    expect(contaBancaria.findMany.mock.calls[0][0].where).toMatchObject({
      deletedAt: null,
      ativo: true,
    });
  });

  it('saldo sem movimentos é o saldo inicial', async () => {
    const { service } = setup({ recebido: null, pago: null });
    await expect(service.findById(ID)).resolves.toMatchObject({ saldo: '1000' });
  });

  it('saldo conta só movimentos a partir da data do saldo inicial', async () => {
    const { service, contaBancaria, contaReceberBaixa, contaPagarBaixa } = setup();
    const desde = new Date('2026-09-01T00:00:00.000Z');
    contaBancaria.findFirst.mockResolvedValue({ ...CONTA, dataSaldoInicial: desde });
    await service.findById(ID);
    expect(contaReceberBaixa.aggregate.mock.calls[0][0].where).toMatchObject({
      contaBancariaId: ID,
      dataRecebimento: { gte: desde },
      deletedAt: null,
      contaReceber: { deletedAt: null, profissionalId: null },
    });
    expect(contaPagarBaixa.aggregate.mock.calls[0][0].where).toMatchObject({
      contaBancariaId: ID,
      dataPagamento: { gte: desde },
      deletedAt: null,
    });
  });

  it('create converte a data do saldo inicial', async () => {
    const { service, contaBancaria } = setup();
    await service.create({
      nome: 'Conta Teste',
      tipo: 'CORRENTE',
      banco: null,
      agencia: null,
      conta: null,
      saldoInicial: 0,
      dataSaldoInicial: '2026-09-01',
      saldoInicialConfirmado: false,
    });
    expect(contaBancaria.create.mock.calls[0][0].data.dataSaldoInicial).toEqual(
      new Date('2026-09-01'),
    );
  });

  describe('update (#310)', () => {
    const ENTRADA = {
      nome: 'Conta Teste',
      tipo: 'CORRENTE' as const,
      banco: null,
      agencia: null,
      conta: null,
      saldoInicial: 1000,
      dataSaldoInicial: '2026-09-01' as string | null,
      saldoInicialConfirmado: true,
    };
    const CONFIRMADA = {
      ...CONTA,
      saldoInicialConfirmado: true,
      dataSaldoInicial: new Date('2026-09-01T00:00:00.000Z'),
    };

    it('confirma o saldo inicial e converte a data', async () => {
      const { service, contaBancaria } = setup();
      await service.update(ID, ENTRADA);
      expect(contaBancaria.update).toHaveBeenCalledWith({
        where: { id: ID },
        data: { ...ENTRADA, dataSaldoInicial: new Date('2026-09-01') },
      });
    });

    it('404 se a conta não existe ou foi excluída', async () => {
      const { service, contaBancaria } = setup();
      contaBancaria.findFirst.mockResolvedValue(null);
      await expect(service.update(ID, ENTRADA)).rejects.toMatchObject({ status: 404 });
      expect(contaBancaria.update).not.toHaveBeenCalled();
    });

    it('confirmada: recusa mudar o saldo inicial (409) e a data', async () => {
      const { service, contaBancaria } = setup();
      contaBancaria.findFirst.mockResolvedValue(CONFIRMADA);
      await expect(service.update(ID, { ...ENTRADA, saldoInicial: 1500 })).rejects.toMatchObject({
        status: 409,
        code: 'CONTA_BANCARIA_SALDO_CONFIRMADO',
      });
      await expect(
        service.update(ID, { ...ENTRADA, dataSaldoInicial: '2026-10-01' }),
      ).rejects.toMatchObject({ status: 409 });
      expect(contaBancaria.update).not.toHaveBeenCalled();
    });

    it('confirmada: aceita alterar os demais campos com o saldo e a data iguais', async () => {
      const { service, contaBancaria } = setup();
      contaBancaria.findFirst.mockResolvedValue(CONFIRMADA);
      await service.update(ID, { ...ENTRADA, nome: 'Outro nome', saldoInicial: 1000 });
      expect(contaBancaria.update).toHaveBeenCalledTimes(1);
    });

    it('confirmada: desmarcar a confirmação libera mudar o saldo inicial', async () => {
      const { service, contaBancaria } = setup();
      contaBancaria.findFirst.mockResolvedValue(CONFIRMADA);
      await service.update(ID, {
        ...ENTRADA,
        saldoInicial: 1500,
        saldoInicialConfirmado: false,
      });
      expect(contaBancaria.update).toHaveBeenCalledTimes(1);
    });

    it('não confirmada: muda o saldo inicial e a data à vontade', async () => {
      const { service, contaBancaria } = setup();
      await service.update(ID, { ...ENTRADA, saldoInicial: 2000, dataSaldoInicial: null });
      expect(contaBancaria.update.mock.calls[0][0].data).toMatchObject({
        saldoInicial: 2000,
        dataSaldoInicial: null,
      });
    });
  });

  it('remove marca deletedAt e devolve o estado anterior; 404 se não existe', async () => {
    const { service, contaBancaria } = setup();
    await expect(service.remove(ID)).resolves.toMatchObject({ id: ID });
    expect(contaBancaria.update).toHaveBeenCalledWith({
      where: { id: ID },
      data: { deletedAt: expect.any(Date) },
    });
    contaBancaria.findFirst.mockResolvedValue(null);
    await expect(service.remove(ID)).rejects.toMatchObject({ status: 404 });
  });

  it('garantirExiste recusa conta inexistente com detalhe no campo', async () => {
    const { service, contaBancaria } = setup();
    await expect(service.garantirExiste(ID)).resolves.toBeUndefined();
    contaBancaria.count.mockResolvedValue(0);
    await expect(service.garantirExiste(ID)).rejects.toMatchObject({ status: 404 });
  });
});

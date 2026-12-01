import type { CancelamentosService } from '../../../common/cancelamentos/cancelamentos.service';
import type { TransactionHost } from '@nestjs-cls/transactional';
import { Prisma } from '../../../generated/prisma/client';
import type { AuditService } from '../../../common/audit/audit.service';
import type { ExportService } from '../../../common/export/export.service';
import type { PrismaAdapter } from '../../../common/prisma/prisma-transaction';
import type { RequestContextService } from '../../../common/context/request-context.service';
import type { ContasBancariasService } from '../contas-bancarias/contas-bancarias.service';
import {
  CONTA_RECEBER_EXPORT_DEFINITIONS,
  ContasReceberService,
  toContaReceber,
  toReceita,
} from './contas-receber.service';
import { RECEITA_PROFISSIONAL_EXPORT_DEFINITIONS } from './receitas-profissionais';

const ID = '0b9c1f7e-1a2b-4c3d-8e9f-0a1b2c3d4e5f';
const PACIENTE_ID = '1c9c1f7e-1a2b-4c3d-8e9f-0a1b2c3d4e5f';
const CONTA = {
  id: ID,
  numero: 12,
  descricao: 'Mensalidade Outubro',
  pacienteId: PACIENTE_ID,
  paciente: { nome: 'Maria Teste' },
  profissionalId: null as string | null,
  profissional: null as { nome: string } | null,
  profissionalSacadoId: null as string | null,
  profissionalSacado: null as { nome: string } | null,
  contratoSalaId: null as string | null,
  contratoSala: null as { numero: number } | null,
  agendamentoId: null as string | null,
  agendamento: null as { numero: number } | null,
  estornadoEm: null as Date | null,
  motivoEstorno: null as string | null,
  usuarioBaixaId: null as string | null,
  usuarioBaixa: null as { nome: string } | null,
  comprovanteUrl: null as string | null,
  renegociadoDeId: null as string | null,
  renegociadoDe: null as { numero: number } | null,
  renegociacoes: [] as { numero: number }[],
  competencia: null as string | null,
  baixas: [] as {
    valorRecebido: Prisma.Decimal;
    juros: Prisma.Decimal;
    desconto: Prisma.Decimal;
  }[],
  valor: new Prisma.Decimal('150.5'),
  dataVencimento: new Date('2026-10-10T00:00:00.000Z'),
  formaPagamentoId: null,
  formaPagamento: null,
  planoContaId: null,
  planoConta: null,
  documento: null,
  totalParcelas: 1,
  numeroParcela: null as number | null,
  grupoParcelaId: null as string | null,
  dataEmissao: new Date('2026-10-01T00:00:00.000Z'),
  status: 'PENDENTE' as 'PENDENTE' | 'RECEBIDO' | 'CANCELADO' | 'PARCIAL' | 'RENEGOCIADO',
  contaBancariaId: null as string | null,
  contaBancaria: null as { nome: string } | null,
  dataRecebimento: null as Date | null,
  observacoes: null,
  createdAt: new Date('2026-10-01T12:00:00.000Z'),
  updatedAt: new Date('2026-10-01T12:00:00.000Z'),
  deletedAt: null,
};

function setup() {
  const contaReceber = {
    findMany: jest.fn().mockResolvedValue([CONTA]),
    findFirst: jest.fn().mockResolvedValue(CONTA),
    count: jest.fn().mockResolvedValue(1),
    create: jest.fn().mockResolvedValue(CONTA),
    update: jest.fn().mockResolvedValue(CONTA),
    groupBy: jest.fn().mockResolvedValue([]),
  };
  const contaReceberBaixa = {
    create: jest.fn().mockResolvedValue({}),
    findMany: jest.fn().mockResolvedValue([]),
    findFirst: jest.fn().mockResolvedValue(null),
    update: jest.fn().mockResolvedValue({}),
    updateMany: jest.fn().mockResolvedValue({ count: 0 }),
  };
  const formaPagamento = { findFirst: jest.fn().mockResolvedValue({ id: 'fp' }) };
  const txHost = {
    tx: { contaReceber, contaReceberBaixa, formaPagamento },
  } as unknown as TransactionHost<PrismaAdapter>;
  const exportService = {
    ensureWithinLimit: jest.fn(),
    export: jest.fn().mockResolvedValue({ filename: 'contas-receber.xlsx' }),
  };
  const audit = { record: jest.fn() };
  const contasBancarias = { garantirExiste: jest.fn().mockResolvedValue(undefined) };
  const cancelamentos = {
    registrar: jest.fn().mockResolvedValue({ motivo: 'Motivo fictício' }),
    registrarContratoCancelado: jest.fn(),
    registrarNegocioPerdido: jest.fn(),
  };
  const service = new ContasReceberService(
    txHost,
    exportService as unknown as ExportService,
    audit as unknown as AuditService,
    contasBancarias as unknown as ContasBancariasService,
    cancelamentos as unknown as CancelamentosService,
    { getUserId: () => 'usuario-ficticio' } as unknown as RequestContextService,
  );
  return {
    service,
    contaReceber,
    contaReceberBaixa,
    formaPagamento,
    exportService,
    audit,
    contasBancarias,
    cancelamentos,
  };
}

const ENTRADA = {
  descricao: 'Mensalidade Outubro',
  pacienteId: null,
  valor: 150.5,
  dataVencimento: '2026-10-10',
  formaPagamentoId: null,
  planoContaId: null,
  documento: null,
  totalParcelas: 1,
  dataEmissao: null,
  observacoes: null,
};
const CONTA_BANCARIA_ID = '2d9c1f7e-1a2b-4c3d-8e9f-0a1b2c3d4e5f';

describe('ContasReceberService: status Pago pelo modal grava a baixa total (#46, #165)', () => {
  it('com status Pago cria a conta A vencer e grava a baixa com conta (validada) e data', async () => {
    const { service, contaReceber, contaReceberBaixa, contasBancarias } = setup();
    await service.create({
      ...ENTRADA,
      status: 'RECEBIDO',
      contaBancariaId: CONTA_BANCARIA_ID,
      dataRecebimento: '2026-10-05',
    });
    expect(contasBancarias.garantirExiste).toHaveBeenCalledWith(CONTA_BANCARIA_ID);
    expect(contaReceber.create.mock.calls[0][0].data.status).toBe('PENDENTE');
    const baixa = contaReceberBaixa.create.mock.calls[0][0].data;
    expect(baixa.contaBancariaId).toBe(CONTA_BANCARIA_ID);
    expect(baixa.dataRecebimento).toEqual(new Date('2026-10-05'));
    expect(String(baixa.valorRecebido)).toBe('150.5');
  });

  it('com status Pago sem data usa a de hoje', async () => {
    const { service, contaReceberBaixa } = setup();
    await service.create({ ...ENTRADA, status: 'RECEBIDO' });
    const baixa = contaReceberBaixa.create.mock.calls[0][0].data;
    expect(baixa.contaBancariaId).toBeNull();
    expect(baixa.dataRecebimento).toEqual(new Date(new Date().toISOString().slice(0, 10)));
  });

  it('fora de Pago não grava baixa nem valida a conta bancária', async () => {
    const { service, contaReceberBaixa, contasBancarias } = setup();
    await service.create({
      ...ENTRADA,
      status: 'PENDENTE',
      contaBancariaId: CONTA_BANCARIA_ID,
      dataRecebimento: '2026-10-05',
    });
    expect(contasBancarias.garantirExiste).not.toHaveBeenCalled();
    expect(contaReceberBaixa.create).not.toHaveBeenCalled();
  });

  it('a competência padrão é o mês do vencimento e a informada prevalece', async () => {
    const { service, contaReceber } = setup();
    await service.create({ ...ENTRADA, status: 'PENDENTE' });
    expect(contaReceber.create.mock.calls[0][0].data.competencia).toBe('2026-10');
    await service.create({ ...ENTRADA, status: 'PENDENTE', competencia: '2026-09' });
    expect(contaReceber.create.mock.calls[1][0].data.competencia).toBe('2026-09');
  });

  it('na edição para Pago baixa só o saldo em aberto', async () => {
    const { service, contaReceber, contaReceberBaixa } = setup();
    contaReceber.findFirst.mockResolvedValue({
      ...CONTA,
      status: 'PARCIAL',
      baixas: [
        {
          valorRecebido: new Prisma.Decimal('50'),
          juros: new Prisma.Decimal(0),
          desconto: new Prisma.Decimal(0),
        },
      ],
    });
    await service.update(ID, {
      ...ENTRADA,
      profissionalSacadoId: null,
      competencia: null,
      valor: 150.5,
      status: 'RECEBIDO',
      contaBancariaId: null,
      dataRecebimento: '2026-10-07',
    });
    const baixa = contaReceberBaixa.create.mock.calls[0][0].data;
    expect(String(baixa.valorRecebido)).toBe('100.5');
    expect(baixa.dataRecebimento).toEqual(new Date('2026-10-07'));
  });

  it('toContaReceber traz a conta bancária e a data do recebimento', () => {
    expect(
      toContaReceber({
        ...CONTA,
        contaBancaria: { nome: 'Banco Teste' },
        contaBancariaId: CONTA_BANCARIA_ID,
        dataRecebimento: new Date('2026-10-05T00:00:00.000Z'),
      }),
    ).toMatchObject({ contaBancariaNome: 'Banco Teste', dataRecebimento: '2026-10-05' });
  });
});

describe('ContasReceberService', () => {
  it('toContaReceber converte decimal em texto, data em AAAA-MM-DD e traz o nome do cliente', () => {
    expect(toContaReceber(CONTA)).toMatchObject({
      valor: '150.5',
      dataVencimento: '2026-10-10',
      pacienteNome: 'Maria Teste',
      formaPagamentoNome: null,
      planoContaNome: null,
    });
  });

  it('create grava a conta com a data de vencimento convertida', async () => {
    const { service, contaReceber } = setup();
    const res = await service.create({
      descricao: 'Mensalidade Outubro',
      pacienteId: null,
      valor: 150.5,
      dataVencimento: '2026-10-10',
      formaPagamentoId: null,
      planoContaId: null,
      documento: null,
      totalParcelas: 1,
      dataEmissao: null,
      status: 'PENDENTE',
      observacoes: null,
    });
    expect(contaReceber.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ descricao: 'Mensalidade Outubro' }),
      }),
    );
    expect(contaReceber.create.mock.calls[0][0].data.dataVencimento).toBeInstanceOf(Date);
    expect(res.id).toBe(ID);
  });

  it('update busca a conta antes de alterar e remove recusa conta inexistente', async () => {
    const { service, contaReceber } = setup();
    await service.update(ID, {
      descricao: 'X',
      pacienteId: null,
      profissionalSacadoId: null,
      competencia: null,
      valor: 10,
      dataVencimento: '2026-11-01',
      formaPagamentoId: null,
      planoContaId: null,
      documento: null,
      totalParcelas: 1,
      dataEmissao: null,
      status: 'PENDENTE',
      observacoes: null,
      contaBancariaId: null,
      dataRecebimento: null,
    });
    expect(contaReceber.findFirst).toHaveBeenCalled();
    expect(contaReceber.update).toHaveBeenCalled();

    contaReceber.findFirst.mockResolvedValue(null);
    await expect(service.findById('inexistente')).rejects.toMatchObject({
      status: 404,
    });
  });

  it('remove marca deletedAt (exclusão lógica)', async () => {
    const { service, contaReceber } = setup();
    await service.remove(ID);
    expect(contaReceber.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { deletedAt: expect.any(Date) } }),
    );
  });

  it('list filtra por status, período de vencimento, busca e ordena por cliente', async () => {
    const { service, contaReceber } = setup();
    const page = await service.list({
      page: 1,
      pageSize: 10,
      sort: { field: 'cliente', direction: 'asc' },
      search: 'maria',
      status: 'PARCIAL',
      vencimentoDe: '2026-10-01',
      vencimentoAte: '2026-10-31',
    });
    const args = contaReceber.findMany.mock.calls[0][0];
    expect(args.where).toMatchObject({ status: 'PARCIAL', deletedAt: null });
    expect(args.where.dataVencimento).toEqual({
      gte: new Date('2026-10-01'),
      lte: new Date('2026-10-31'),
    });
    expect(args.where.OR).toHaveLength(4);
    expect(args.orderBy[0]).toEqual({ paciente: { nome: 'asc' } });
    expect(page.data[0]?.numero).toBe(12);
  });

  it('list com status VENCIDO filtra Pendentes com vencimento antes de hoje (não é status gravado)', async () => {
    const { service, contaReceber } = setup();
    await service.list({
      page: 1,
      pageSize: 10,
      sort: { field: 'dataVencimento', direction: 'asc' },
      search: undefined,
      status: 'VENCIDO',
    });
    const args = contaReceber.findMany.mock.calls[0][0];
    expect(args.where.status).toBe('PENDENTE');
    expect(args.where.AND[0].dataVencimento.lt).toBeInstanceOf(Date);
  });

  it('list com status A_VENCER filtra Pendentes com vencimento de hoje em diante', async () => {
    const { service, contaReceber } = setup();
    await service.list({
      page: 1,
      pageSize: 10,
      sort: { field: 'dataVencimento', direction: 'asc' },
      search: undefined,
      status: 'A_VENCER',
    });
    const args = contaReceber.findMany.mock.calls[0][0];
    expect(args.where.status).toBe('PENDENTE');
    expect(args.where.AND[0].dataVencimento.gte).toBeInstanceOf(Date);
  });

  it('list ordena a coluna # pelo número', async () => {
    const { service, contaReceber } = setup();
    await service.list({
      page: 1,
      pageSize: 10,
      sort: { field: 'id', direction: 'desc' },
      search: undefined,
    });
    expect(contaReceber.findMany.mock.calls[0][0].orderBy[0]).toEqual({ numero: 'desc' });
  });

  it('export aplica o limite e usa as colunas pedidas', async () => {
    const { service, exportService } = setup();
    await service.export({
      format: 'xlsx',
      search: undefined,
      sort: { field: 'dataVencimento', direction: 'asc' },
      columns: ['descricao', 'status'],
    });
    expect(exportService.ensureWithinLimit).toHaveBeenCalledWith(1);
    expect(
      exportService.export.mock.calls[0][0].columns.map((c: { key: string }) => c.key),
    ).toEqual(['descricao', 'status']);
    expect(CONTA_RECEBER_EXPORT_DEFINITIONS.map((c) => c.key)).toContain('cliente');
  });

  it('criarDeOrigemExterna cria a conta e grava a auditoria sem passar pelo interceptor', async () => {
    const { service, contaReceber, audit } = setup();
    const conta = await service.criarDeOrigemExterna({
      descricao: 'Aluguel de sala - Sala 1 - Dr. Teste - 10/2026',
      pacienteId: null,
      valor: 1500,
      dataVencimento: '2026-10-10',
      formaPagamentoId: null,
      planoContaId: null,
      documento: null,
      totalParcelas: 1,
      dataEmissao: null,
      status: 'PENDENTE',
      observacoes: null,
    });
    expect(contaReceber.create).toHaveBeenCalled();
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'CREATE', entity: 'ContaReceber', entityId: conta.id }),
    );
  });

  it('cancelarPendentesComVencimentoApos só cancela pendentes com vencimento depois da data', async () => {
    const { service, contaReceber, audit } = setup();
    contaReceber.findMany.mockResolvedValueOnce([CONTA]);
    const total = await service.cancelarPendentesComVencimentoApos([ID], '2026-10-01');
    expect(contaReceber.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ status: 'PENDENTE' }),
      }),
    );
    expect(contaReceber.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: ID }, data: { status: 'CANCELADO' } }),
    );
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'UPDATE', entity: 'ContaReceber', entityId: ID }),
    );
    expect(total).toBe(1);
  });

  it('cancelarPendentesComVencimentoApos não consulta o banco sem ids', async () => {
    const { service, contaReceber } = setup();
    const total = await service.cancelarPendentesComVencimentoApos([], '2026-10-01');
    expect(contaReceber.findMany).not.toHaveBeenCalled();
    expect(total).toBe(0);
  });
});

const PROFISSIONAL_ID = '3e9c1f7e-1a2b-4c3d-8e9f-0a1b2c3d4e5f';
const RECEITA = {
  ...CONTA,
  profissionalId: PROFISSIONAL_ID,
  profissional: { nome: 'Dra. Teste' },
  status: 'RECEBIDO' as const,
};
const QUERY_RECEITAS = {
  page: 1,
  pageSize: 10,
  search: undefined,
  sort: { field: 'dataVencimento' as const, direction: 'desc' as const },
};

describe('ContasReceberService: Receita Profissionais', () => {
  it('Contas a Receber do Torres não traz receitas de profissionais', async () => {
    const { service, contaReceber } = setup();
    await service.list({
      page: 1,
      pageSize: 10,
      sort: { field: 'dataVencimento', direction: 'asc' },
      search: undefined,
    });
    expect(contaReceber.findMany.mock.calls[0][0].where).toMatchObject({ profissionalId: null });
    await service.findById(ID);
    expect(contaReceber.findFirst.mock.calls[0][0].where).toMatchObject({ profissionalId: null });
  });

  it('lista só receitas de profissional, sem canceladas, com o escopo recebido', async () => {
    const { service, contaReceber } = setup();
    contaReceber.findMany.mockResolvedValue([RECEITA]);
    const page = await service.listarReceitas(QUERY_RECEITAS, { in: [PROFISSIONAL_ID] });
    const { where, orderBy } = contaReceber.findMany.mock.calls[0][0];
    expect(where.profissionalId).toEqual({ in: [PROFISSIONAL_ID] });
    expect(where.status).toEqual({ not: 'CANCELADO' });
    expect(orderBy).toEqual([{ dataVencimento: 'desc' }, { id: 'desc' }]);
    expect(page.data[0]).toMatchObject({
      profissionalId: PROFISSIONAL_ID,
      profissionalNome: 'Dra. Teste',
    });
  });

  it('sem escopo restrito nem filtro, pega qualquer receita de profissional', async () => {
    const { service, contaReceber } = setup();
    await service.listarReceitas(QUERY_RECEITAS, undefined);
    expect(contaReceber.findMany.mock.calls[0][0].where.profissionalId).toEqual({ not: null });
  });

  it('aplica filtros de status Vencido, forma de pagamento, período, busca e ordenação', async () => {
    const { service, contaReceber } = setup();
    await service.listarReceitas(
      {
        ...QUERY_RECEITAS,
        sort: { field: 'profissional', direction: 'asc' },
        status: 'VENCIDO',
        formaPagamentoId: 'f1',
        vencimentoDe: '2026-10-01',
        vencimentoAte: '2026-10-31',
        search: 'ana',
      },
      PROFISSIONAL_ID,
    );
    const { where, orderBy } = contaReceber.findMany.mock.calls[0][0];
    expect(where).toMatchObject({
      status: 'PENDENTE',
      formaPagamentoId: 'f1',
      profissionalId: PROFISSIONAL_ID,
    });
    expect(where.dataVencimento.lt).toBeInstanceOf(Date);
    expect(where.OR).toHaveLength(4);
    expect(orderBy[0]).toEqual({ profissional: { nome: 'asc' } });
  });

  it('ordena por paciente e por valor', async () => {
    const { service, contaReceber } = setup();
    await service.listarReceitas(
      { ...QUERY_RECEITAS, sort: { field: 'paciente', direction: 'asc' } },
      undefined,
    );
    expect(contaReceber.findMany.mock.calls[0][0].orderBy[0]).toEqual({
      paciente: { nome: 'asc' },
    });
    await service.listarReceitas(
      { ...QUERY_RECEITAS, sort: { field: 'valor', direction: 'desc' } },
      undefined,
    );
    expect(contaReceber.findMany.mock.calls[1][0].orderBy[0]).toEqual({ valor: 'desc' });
  });

  it('resume totais recebido e pendente, registros e o resumo por profissional', async () => {
    const { service, contaReceber } = setup();
    const OUTRO = '4f9c1f7e-1a2b-4c3d-8e9f-0a1b2c3d4e5f';
    contaReceber.groupBy.mockResolvedValue([
      {
        profissionalId: PROFISSIONAL_ID,
        status: 'RECEBIDO',
        _sum: { valor: new Prisma.Decimal('500') },
        _count: { _all: 2 },
      },
      {
        profissionalId: PROFISSIONAL_ID,
        status: 'PENDENTE',
        _sum: { valor: new Prisma.Decimal('100.5') },
        _count: { _all: 1 },
      },
      {
        profissionalId: OUTRO,
        status: 'RECEBIDO',
        _sum: { valor: new Prisma.Decimal('70') },
        _count: { _all: 1 },
      },
    ]);
    contaReceber.findMany.mockResolvedValue([
      { profissionalId: PROFISSIONAL_ID, profissional: { nome: 'Dra. Zeta' } },
      { profissionalId: OUTRO, profissional: { nome: 'Dr. Alfa' } },
    ]);
    const resumo = await service.resumirReceitas({ search: undefined }, undefined);
    expect(resumo).toEqual({
      totalRecebido: '570.00',
      totalPendente: '100.50',
      registros: 4,
      porProfissional: [
        {
          profissionalId: OUTRO,
          profissionalNome: 'Dr. Alfa',
          totalRecebido: '70.00',
          registros: 1,
        },
        {
          profissionalId: PROFISSIONAL_ID,
          profissionalNome: 'Dra. Zeta',
          totalRecebido: '500.00',
          registros: 3,
        },
      ],
    });
  });

  it('resumo sem registros zera os totais', async () => {
    const { service, contaReceber } = setup();
    contaReceber.findMany.mockResolvedValue([]);
    expect(await service.resumirReceitas({ search: undefined }, undefined)).toEqual({
      totalRecebido: '0.00',
      totalPendente: '0.00',
      registros: 0,
      porProfissional: [],
    });
  });

  it('exporta com as colunas pedidas e respeita o limite', async () => {
    const { service, contaReceber, exportService } = setup();
    contaReceber.findMany.mockResolvedValue([RECEITA]);
    await service.exportarReceitas(
      { ...QUERY_RECEITAS, format: 'xlsx', columns: ['profissional', 'valor'] },
      undefined,
    );
    expect(exportService.ensureWithinLimit).toHaveBeenCalledWith(1);
    const request = exportService.export.mock.calls[0][0];
    expect(request.filename).toBe('receita-profissionais');
    expect(request.columns.map((c: { key: string }) => c.key)).toEqual(['profissional', 'valor']);
    expect(request.rows[0].profissionalNome).toBe('Dra. Teste');
  });

  it('colunas de exportação trazem rótulo de status e valores da receita', () => {
    const receita = toReceita(RECEITA);
    const valores = Object.fromEntries(
      RECEITA_PROFISSIONAL_EXPORT_DEFINITIONS.map((c) => [c.key, c.value(receita)]),
    );
    expect(valores).toMatchObject({
      profissional: 'Dra. Teste',
      paciente: 'Maria Teste',
      formaPagamento: '',
      status: 'Recebido',
    });
  });

  it('toReceita devolve agendamento, usuário da baixa, comprovante e estorno', () => {
    const estornadoEm = new Date('2026-09-29T12:00:00.000Z');
    const receita = toReceita({
      ...RECEITA,
      status: 'ESTORNADO',
      agendamentoId: ID,
      agendamento: { numero: 82 },
      usuarioBaixaId: PACIENTE_ID,
      usuarioBaixa: { nome: 'Usuária Teste' },
      comprovanteUrl: '/uploads/comprovantes/a.pdf',
      estornadoEm,
      motivoEstorno: 'Estornado por cancelamento',
    });
    expect(receita).toMatchObject({
      status: 'ESTORNADO',
      agendamentoNumero: 82,
      usuarioBaixaNome: 'Usuária Teste',
      comprovanteUrl: '/uploads/comprovantes/a.pdf',
      estornadoEm: '2026-09-29T12:00:00.000Z',
      motivoEstorno: 'Estornado por cancelamento',
    });
    const valores = Object.fromEntries(
      RECEITA_PROFISSIONAL_EXPORT_DEFINITIONS.map((c) => [c.key, c.value(receita)]),
    );
    expect(valores).toMatchObject({ status: 'Estornado' });
  });

  it('buscarReceita responde 404 para conta que não é de profissional', async () => {
    const { service, contaReceber } = setup();
    contaReceber.findFirst.mockResolvedValue(null);
    await expect(service.buscarReceita(ID)).rejects.toMatchObject({ status: 404 });
    expect(contaReceber.findFirst.mock.calls[0][0].where).toMatchObject({
      id: ID,
      deletedAt: null,
      profissionalId: { not: null },
    });
  });

  it('atualizarReceita grava profissional e mantém a data de recebimento', async () => {
    const { service, contaReceber } = setup();
    contaReceber.findFirst.mockResolvedValue({
      ...RECEITA,
      dataRecebimento: new Date('2026-09-20'),
    });
    contaReceber.update.mockResolvedValue(RECEITA);
    const res = await service.atualizarReceita(ID, {
      ...ENTRADA,
      status: 'RECEBIDO',
      contaBancariaId: null,
      dataRecebimento: null,
      profissionalId: PROFISSIONAL_ID,
    });
    const { data } = contaReceber.update.mock.calls[0][0];
    expect(data.profissionalId).toBe(PROFISSIONAL_ID);
    expect(data.dataRecebimento).toEqual(new Date('2026-09-20'));
    expect(res.profissionalNome).toBe('Dra. Teste');
  });

  it('estornarBaixaReceita volta para Pendente e limpa conta e data', async () => {
    const { service, contaReceber } = setup();
    contaReceber.findFirst.mockResolvedValue(RECEITA);
    contaReceber.update.mockResolvedValue({ ...RECEITA, status: 'PENDENTE' });
    const res = await service.estornarBaixaReceita(ID);
    expect(contaReceber.update.mock.calls[0][0].data).toEqual({
      status: 'PENDENTE',
      contaBancariaId: null,
      dataRecebimento: null,
    });
    expect(res.status).toBe('PENDENTE');
  });

  it('estornarBaixaReceita recusa receita que não está recebida', async () => {
    const { service, contaReceber } = setup();
    contaReceber.findFirst.mockResolvedValue({ ...RECEITA, status: 'PENDENTE' });
    await expect(service.estornarBaixaReceita(ID)).rejects.toMatchObject({
      status: 422,
      code: 'RECEITA_NAO_RECEBIDA',
    });
    expect(contaReceber.update).not.toHaveBeenCalled();
  });

  it('removerReceita faz exclusão lógica', async () => {
    const { service, contaReceber } = setup();
    contaReceber.findFirst.mockResolvedValue(RECEITA);
    contaReceber.update.mockResolvedValue(RECEITA);
    await service.removerReceita(ID);
    expect(contaReceber.update.mock.calls[0][0].data.deletedAt).toBeInstanceOf(Date);
  });

  describe('cancelar (issue #162)', () => {
    const MOTIVO_ID = '5b9c1f7e-1a2b-4c3d-8e9f-0a1b2c3d4e5f';
    const ENTRADA = { motivoId: MOTIVO_ID, observacao: undefined };

    it('cancela a conta pendente e registra o motivo (cobrança)', async () => {
      const { service, contaReceber, cancelamentos } = setup();
      contaReceber.update.mockResolvedValue({ ...CONTA, status: 'CANCELADO' });

      const cancelada = await service.cancelar(ID, ENTRADA);

      expect(cancelamentos.registrar).toHaveBeenCalledWith({
        tipo: 'COBRANCA',
        entidade: 'ContaReceber',
        entidadeId: ID,
        motivoId: MOTIVO_ID,
        observacao: undefined,
      });
      expect(contaReceber.update).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: ID }, data: { status: 'CANCELADO' } }),
      );
      expect(cancelada.status).toBe('CANCELADO');
    });

    it.each(['RECEBIDO', 'CANCELADO'] as const)(
      'conta %s não pode ser cancelada (409)',
      async (status) => {
        const { service, contaReceber, cancelamentos } = setup();
        contaReceber.findFirst.mockResolvedValue({ ...CONTA, status });

        await expect(service.cancelar(ID, ENTRADA)).rejects.toMatchObject({
          code: 'CONTA_RECEBER_NAO_PENDENTE',
        });
        expect(cancelamentos.registrar).not.toHaveBeenCalled();
        expect(contaReceber.update).not.toHaveBeenCalled();
      },
    );

    it('cancelamento em cascata do contrato registra o motivo de sistema em cada parcela', async () => {
      const { service, contaReceber, audit, cancelamentos } = setup();
      contaReceber.findMany.mockResolvedValue([CONTA]);
      contaReceber.update.mockResolvedValue({ ...CONTA, status: 'CANCELADO' });

      const total = await service.cancelarPendentesComVencimentoApos([ID], '2026-10-01');

      expect(total).toBe(1);
      expect(cancelamentos.registrarContratoCancelado).toHaveBeenCalledWith('ContaReceber', ID);
      expect(audit.record).toHaveBeenCalledTimes(1);
    });
  });
});

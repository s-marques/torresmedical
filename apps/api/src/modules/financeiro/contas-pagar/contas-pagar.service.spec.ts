import type { CancelamentosService } from '../../../common/cancelamentos/cancelamentos.service';
import type { TransactionHost } from '@nestjs-cls/transactional';
import type { RequestContextService } from '../../../common/context/request-context.service';
import type { UsuariosService } from '../../configuracoes-gestao/usuarios/usuarios.service';
import { Prisma } from '../../../generated/prisma/client';
import type { ExportService } from '../../../common/export/export.service';
import type { PrismaAdapter } from '../../../common/prisma/prisma-transaction';
import type { ComprasService } from '../../compras-estoque/compras/compras.service';
import type { FornecedoresService } from '../../compras-estoque/fornecedores/fornecedores.service';
import type { FuncionariosService } from '../../regulatorio-qualidade/funcionarios/funcionarios.service';
import type { CentrosCustoService } from '../centros-custo/centros-custo.service';
import type { ContasPagarAnexosService } from './contas-pagar-anexos.service';
import type { ContasPagarDuplicidadeService } from './contas-pagar-duplicidade.service';
import { CONTA_PAGAR_EXPORT_DEFINITIONS, ContasPagarService } from './contas-pagar.service';

const ID = '0b9c1f7e-1a2b-4c3d-8e9f-0a1b2c3d4e5f';
const FORNECEDOR_ID = '1c9c1f7e-1a2b-4c3d-8e9f-0a1b2c3d4e5f';
const LANCADOR_ID = '3e9c1f7e-1a2b-4c3d-8e9f-0a1b2c3d4e5f';
const APROVADOR_ID = '4f9c1f7e-1a2b-4c3d-8e9f-0a1b2c3d4e5f';
const COMPRA_ID = '5a9c1f7e-1a2b-4c3d-8e9f-0a1b2c3d4e5f';
const CENTRO_ID = '2d9c1f7e-1a2b-4c3d-8e9f-0a1b2c3d4e5f';
const CONTA = {
  id: ID,
  numero: 9,
  descricao: 'Água Cuiaba',
  beneficiarioTipo: 'FORNECEDOR' as const,
  fornecedorId: FORNECEDOR_ID,
  funcionarioId: null,
  valor: new Prisma.Decimal('300.00'),
  dataVencimento: new Date('2026-11-10T00:00:00.000Z'),
  formaPagamentoId: null,
  formaPagamento: null,
  planoContaId: null,
  planoConta: null,
  centroCusto: null,
  competencia: null,
  centroCustoId: null,
  anexos: [] as { id: string; arquivoId: string; createdAt: Date }[],
  numeroParcela: null,
  grupoParcelaId: null,
  dataEmissao: new Date('2026-10-01T00:00:00.000Z'),
  compraId: null,
  aprovacao: 'APROVADA' as 'LANCADA' | 'APROVADA' | 'RECUSADA',
  lancadoPorId: LANCADOR_ID as string | null,
  aprovadoPorId: null as string | null,
  aprovadoEm: null as Date | null,
  recusadoPorId: null as string | null,
  recusadoEm: null as Date | null,
  motivoRecusa: null as string | null,
  documento: null,
  totalParcelas: 1,
  status: 'PENDENTE' as const,
  observacoes: null,
  baixas: [] as { valorPago: Prisma.Decimal }[],
  createdAt: new Date('2026-10-01T12:00:00.000Z'),
  updatedAt: new Date('2026-10-01T12:00:00.000Z'),
  deletedAt: null,
};

function setup() {
  const contaPagar = {
    findMany: jest.fn().mockResolvedValue([CONTA]),
    findFirst: jest.fn().mockResolvedValue(CONTA),
    findFirstOrThrow: jest.fn().mockResolvedValue(CONTA),
    count: jest.fn().mockResolvedValue(1),
    create: jest.fn().mockResolvedValue(CONTA),
    update: jest.fn().mockResolvedValue(CONTA),
  };
  const contaPagarBaixa = {
    create: jest.fn().mockResolvedValue({}),
    findMany: jest.fn().mockResolvedValue([]),
    findFirst: jest.fn().mockResolvedValue(null),
    update: jest.fn().mockResolvedValue({}),
    count: jest.fn().mockResolvedValue(0),
  };
  const formaPagamento = { findFirst: jest.fn().mockResolvedValue({ id: 'x' }) };
  const contaBancaria = { findFirst: jest.fn().mockResolvedValue({ id: 'x' }) };
  const txHost = {
    tx: { contaPagar, contaPagarBaixa, formaPagamento, contaBancaria },
  } as unknown as TransactionHost<PrismaAdapter>;
  const exportService = {
    ensureWithinLimit: jest.fn(),
    export: jest.fn().mockResolvedValue({ filename: 'contas-pagar.xlsx' }),
  };
  const fornecedores = {
    findById: jest.fn().mockResolvedValue({ id: FORNECEDOR_ID, nome: 'Distribuidora Alfa' }),
  };
  const funcionarios = { findById: jest.fn() };
  const centrosCusto = {
    findById: jest.fn().mockResolvedValue({ id: CENTRO_ID, nome: 'Administrativo', ativo: true }),
  };
  const duplicidade = {
    exigirConfirmacao: jest.fn().mockResolvedValue([]),
    registrarConfirmacao: jest.fn().mockResolvedValue(undefined),
  };
  const anexos = {
    validar: jest.fn().mockResolvedValue(undefined),
    sincronizar: jest.fn().mockResolvedValue(undefined),
    porConta: jest.fn().mockResolvedValue(new Map()),
  };
  const usuarios = {
    nomesPorIds: jest.fn().mockResolvedValue(new Map([[APROVADOR_ID, 'Gerente Teste']])),
  };
  const contexto = { getUserId: jest.fn().mockReturnValue(APROVADOR_ID) };
  const cancelamentos = {
    registrar: jest.fn().mockResolvedValue({ motivo: 'Motivo fictício' }),
    registrarContratoCancelado: jest.fn(),
    registrarNegocioPerdido: jest.fn(),
  };
  const compras = {
    findById: jest.fn().mockResolvedValue({ id: COMPRA_ID, numero: 77 }),
    numerosPorIds: jest.fn().mockResolvedValue(new Map([[COMPRA_ID, 77]])),
  };
  const service = new ContasPagarService(
    txHost,
    exportService as unknown as ExportService,
    fornecedores as unknown as FornecedoresService,
    funcionarios as unknown as FuncionariosService,
    centrosCusto as unknown as CentrosCustoService,
    duplicidade as unknown as ContasPagarDuplicidadeService,
    anexos as unknown as ContasPagarAnexosService,
    usuarios as unknown as UsuariosService,
    contexto as unknown as RequestContextService,
    cancelamentos as unknown as CancelamentosService,
    compras as unknown as ComprasService,
  );
  return {
    anexos,
    usuarios,
    contexto,
    service,
    contaPagar,
    contaPagarBaixa,
    exportService,
    fornecedores,
    funcionarios,
    centrosCusto,
    duplicidade,
    cancelamentos,
    compras,
  };
}

describe('ContasPagarService', () => {
  it('findById resolve o nome do fornecedor pelo service exportado (sem FK)', async () => {
    const { service, fornecedores } = setup();
    const res = await service.findById(ID);
    expect(fornecedores.findById).toHaveBeenCalledWith(FORNECEDOR_ID);
    expect(res).toMatchObject({
      valor: '300',
      dataVencimento: '2026-11-10',
      beneficiarioNome: 'Distribuidora Alfa',
      valorPago: '0',
    });
  });

  it('findById devolve beneficiarioNome nulo se o fornecedor foi excluído depois', async () => {
    const { service, fornecedores } = setup();
    fornecedores.findById.mockRejectedValue(new Error('404'));
    const res = await service.findById(ID);
    expect(res.beneficiarioNome).toBeNull();
  });

  it('create valida o fornecedor e grava fornecedorId/funcionarioId conforme o tipo', async () => {
    const { service, contaPagar, fornecedores } = setup();
    await service.create({
      descricao: 'Água Cuiaba',
      beneficiarioTipo: 'FORNECEDOR',
      beneficiarioId: FORNECEDOR_ID,
      valor: 300,
      dataVencimento: '2026-11-10',
      formaPagamentoId: null,
      planoContaId: null,
      documento: null,
      totalParcelas: 1,
      status: 'PENDENTE',
      observacoes: null,
      competencia: null,
      centroCustoId: null,
      anexosArquivoIds: [],
      numeroParcela: null,
      dataEmissao: null,
      compraId: null,
    });
    expect(fornecedores.findById).toHaveBeenCalledWith(FORNECEDOR_ID);
    expect(contaPagar.create.mock.calls[0][0].data).toMatchObject({
      fornecedorId: FORNECEDOR_ID,
      funcionarioId: null,
    });
    expect(contaPagar.create.mock.calls[0][0].data.dataVencimento).toBeInstanceOf(Date);
  });

  it('create com beneficiário FUNCIONARIO valida pelo service de funcionários', async () => {
    const { service, contaPagar, funcionarios } = setup();
    funcionarios.findById.mockResolvedValue({ id: 'x', nome: 'Fulano' });
    await service.create({
      descricao: 'Salário',
      beneficiarioTipo: 'FUNCIONARIO',
      beneficiarioId: 'x',
      valor: 100,
      dataVencimento: '2026-11-10',
      formaPagamentoId: null,
      planoContaId: null,
      documento: null,
      totalParcelas: 1,
      status: 'PENDENTE',
      observacoes: null,
      competencia: null,
      centroCustoId: null,
      anexosArquivoIds: [],
      numeroParcela: null,
      dataEmissao: null,
      compraId: null,
    });
    expect(funcionarios.findById).toHaveBeenCalledWith('x');
    expect(contaPagar.create.mock.calls[0][0].data).toMatchObject({
      fornecedorId: null,
      funcionarioId: 'x',
    });
  });

  it('remove marca deletedAt (exclusão lógica)', async () => {
    const { service, contaPagar } = setup();
    await service.remove(ID);
    expect(contaPagar.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { deletedAt: expect.any(Date) } }),
    );
  });

  it('baixar cria a baixa e quita a conta quando a soma atinge o valor', async () => {
    const { service, contaPagarBaixa, contaPagar } = setup();
    contaPagarBaixa.findMany.mockResolvedValueOnce([]).mockResolvedValueOnce([
      {
        valorPago: new Prisma.Decimal('300.00'),
        juros: new Prisma.Decimal(0),
        desconto: new Prisma.Decimal(0),
      },
    ]);
    await service.baixar(ID, {
      dataPagamento: '2026-11-04',
      valorPago: 300,
      juros: 0,
      desconto: 0,
      formaPagamentoId: null,
      contaBancariaId: null,
      documento: null,
      observacoes: null,
      comprovanteArquivoId: null,
      justificativaDivergencia: null,
      pagamentoParcial: false,
    });
    expect(contaPagarBaixa.create).toHaveBeenCalled();
    expect(contaPagar.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { status: 'PAGO' } }),
    );
  });

  it('baixar recusa conta já paga ou cancelada', async () => {
    const { service, contaPagar } = setup();
    contaPagar.findFirst.mockResolvedValue({ ...CONTA, status: 'PAGO' });
    await expect(
      service.baixar(ID, {
        dataPagamento: '2026-11-04',
        valorPago: 10,
        juros: 0,
        desconto: 0,
        formaPagamentoId: null,
        contaBancariaId: null,
        documento: null,
        observacoes: null,
        comprovanteArquivoId: null,
        justificativaDivergencia: null,
        pagamentoParcial: false,
      }),
    ).rejects.toMatchObject({ code: 'BUSINESS_RULE' });
  });

  it('baixar com saldo parcial mantém a conta Pendente', async () => {
    const { service, contaPagarBaixa, contaPagar } = setup();
    contaPagarBaixa.findMany.mockResolvedValueOnce([]).mockResolvedValueOnce([
      {
        valorPago: new Prisma.Decimal('100.00'),
        juros: new Prisma.Decimal(0),
        desconto: new Prisma.Decimal(0),
      },
    ]);
    await service.baixar(ID, {
      dataPagamento: '2026-11-04',
      valorPago: 100,
      juros: 0,
      desconto: 0,
      formaPagamentoId: null,
      contaBancariaId: null,
      documento: null,
      observacoes: null,
      comprovanteArquivoId: null,
      justificativaDivergencia: null,
      pagamentoParcial: true,
    });
    expect(contaPagar.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { status: 'PENDENTE' } }),
    );
  });

  it('cancelarBaixa exclui logicamente a baixa mais recente e recalcula o status', async () => {
    const { service, contaPagarBaixa, contaPagar } = setup();
    contaPagarBaixa.findFirst.mockResolvedValue({ id: 'baixa-1' });
    await service.cancelarBaixa(ID);
    expect(contaPagarBaixa.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'baixa-1' },
        data: { deletedAt: expect.any(Date) },
      }),
    );
    expect(contaPagar.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { status: 'PENDENTE' } }),
    );
  });

  it('cancelarBaixa recusa quando não há baixa', async () => {
    const { service, contaPagarBaixa } = setup();
    contaPagarBaixa.findFirst.mockResolvedValue(null);
    await expect(service.cancelarBaixa(ID)).rejects.toMatchObject({ code: 'BUSINESS_RULE' });
  });

  it('list filtra por status, período de vencimento e busca', async () => {
    const { service, contaPagar } = setup();
    await service.list({
      page: 1,
      pageSize: 10,
      sort: { field: 'dataVencimento', direction: 'asc' },
      search: 'agua',
      status: 'PENDENTE',
      vencimentoDe: '2026-11-01',
      vencimentoAte: '2026-11-30',
    });
    const args = contaPagar.findMany.mock.calls[0][0];
    expect(args.where).toMatchObject({ status: 'PENDENTE', deletedAt: null });
    expect(args.where.dataVencimento).toEqual({
      gte: new Date('2026-11-01'),
      lte: new Date('2026-11-30'),
    });
  });

  it('list com status VENCIDO filtra Pendentes com vencimento antes de hoje', async () => {
    const { service, contaPagar } = setup();
    await service.list({
      page: 1,
      pageSize: 10,
      sort: { field: 'dataVencimento', direction: 'asc' },
      search: undefined,
      status: 'VENCIDO',
    });
    const args = contaPagar.findMany.mock.calls[0][0];
    expect(args.where.status).toBe('PENDENTE');
    expect(args.where.dataVencimento.lt).toBeInstanceOf(Date);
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
    expect(CONTA_PAGAR_EXPORT_DEFINITIONS.map((c) => c.key)).toContain('beneficiario');
  });
});

const BAIXA = {
  dataPagamento: '2026-11-04',
  valorPago: 300,
  juros: 0,
  desconto: 0,
  formaPagamentoId: null,
  contaBancariaId: null,
  documento: null,
  observacoes: null,
  comprovanteArquivoId: null,
  justificativaDivergencia: null,
  pagamentoParcial: false,
};

const NOVA_CONTA = {
  descricao: 'Água Cuiaba',
  beneficiarioTipo: 'FORNECEDOR' as const,
  beneficiarioId: FORNECEDOR_ID,
  valor: 300,
  dataVencimento: '2026-11-10',
  formaPagamentoId: null,
  planoContaId: null,
  documento: null,
  totalParcelas: 1,
  status: 'PENDENTE' as const,
  observacoes: null,
  competencia: null,
  centroCustoId: null,
  anexosArquivoIds: [],
  numeroParcela: null,
  dataEmissao: null,
  compraId: null,
};

describe('ContasPagarService: divergência na baixa (#163)', () => {
  it('valor diferente do esperado sem justificativa é recusado e nada é gravado', async () => {
    const { service, contaPagarBaixa } = setup();
    await expect(service.baixar(ID, { ...BAIXA, valorPago: 320 })).rejects.toMatchObject({
      code: 'CONTA_PAGAR_BAIXA_DIVERGENTE',
    });
    expect(contaPagarBaixa.create).not.toHaveBeenCalled();
  });

  it('valor diferente com justificativa grava a divergência (a mais é positiva)', async () => {
    const { service, contaPagarBaixa } = setup();
    await service.baixar(ID, {
      ...BAIXA,
      valorPago: 320,
      justificativaDivergencia: 'Multa por atraso cobrada pelo fornecedor',
    });
    const data = contaPagarBaixa.create.mock.calls[0][0].data;
    expect(data.divergencia.toString()).toBe('20');
    expect(data.justificativaDivergencia).toBe('Multa por atraso cobrada pelo fornecedor');
    expect(data).not.toHaveProperty('pagamentoParcial');
  });

  it('o desconto abate o título: pagar o valor menos o desconto não gera divergência', async () => {
    const { service, contaPagarBaixa } = setup();
    // 300 − 18,60 de desconto = 281,40 pago quita o título.
    await service.baixar(ID, { ...BAIXA, valorPago: 281.4, desconto: 18.6 });
    const data = contaPagarBaixa.create.mock.calls[0][0].data;
    expect(data.divergencia).toBeNull();
    expect(data.justificativaDivergencia).toBeNull();
  });

  it('pagar o valor cheio com desconto informado é divergência (passa do que o título pede)', async () => {
    const { service, contaPagarBaixa } = setup();
    await expect(
      service.baixar(ID, { ...BAIXA, valorPago: 300, desconto: 18.6 }),
    ).rejects.toMatchObject({ code: 'CONTA_PAGAR_BAIXA_DIVERGENTE' });
    expect(contaPagarBaixa.create).not.toHaveBeenCalled();
  });

  it('os juros não abatem o título: pago com juros fecha o saldo', async () => {
    const { service, contaPagarBaixa } = setup();
    await service.baixar(ID, { ...BAIXA, valorPago: 315, juros: 15 });
    expect(contaPagarBaixa.create.mock.calls[0][0].data.divergencia).toBeNull();
  });

  it('baixa com desconto quita a conta (status Pago)', async () => {
    const { service, contaPagarBaixa, contaPagar } = setup();
    contaPagarBaixa.findMany.mockResolvedValueOnce([]).mockResolvedValueOnce([
      {
        valorPago: new Prisma.Decimal('281.40'),
        juros: new Prisma.Decimal(0),
        desconto: new Prisma.Decimal('18.60'),
      },
    ]);
    await service.baixar(ID, { ...BAIXA, valorPago: 281.4, desconto: 18.6 });
    expect(contaPagar.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { status: 'PAGO' } }),
    );
  });

  it('o saldo desconta as baixas anteriores', async () => {
    const { service, contaPagarBaixa } = setup();
    contaPagarBaixa.findMany.mockResolvedValue([
      {
        valorPago: new Prisma.Decimal('100.00'),
        juros: new Prisma.Decimal(0),
        desconto: new Prisma.Decimal(0),
      },
    ]);
    await service.baixar(ID, { ...BAIXA, valorPago: 200 });
    expect(contaPagarBaixa.create.mock.calls[0][0].data.divergencia).toBeNull();
  });

  it('pagamento parcial abaixo do esperado não é divergência', async () => {
    const { service, contaPagarBaixa } = setup();
    await service.baixar(ID, { ...BAIXA, valorPago: 100, pagamentoParcial: true });
    expect(contaPagarBaixa.create.mock.calls[0][0].data.divergencia).toBeNull();
  });

  it('pagamento parcial acima do esperado continua exigindo justificativa', async () => {
    const { service } = setup();
    await expect(
      service.baixar(ID, { ...BAIXA, valorPago: 350, pagamentoParcial: true }),
    ).rejects.toMatchObject({ code: 'CONTA_PAGAR_BAIXA_DIVERGENTE' });
  });

  it('baixa não parcial abaixo do esperado exige justificativa', async () => {
    const { service } = setup();
    await expect(service.baixar(ID, { ...BAIXA, valorPago: 100 })).rejects.toMatchObject({
      code: 'CONTA_PAGAR_BAIXA_DIVERGENTE',
    });
  });
});

describe('ContasPagarService: centro de custo, anexo e duplicidade (#163)', () => {
  it('create grava competência, centro de custo e anexo, e resolve o nome do centro', async () => {
    const { service, contaPagar, centrosCusto, anexos } = setup();
    contaPagar.create.mockResolvedValue({
      ...CONTA,
      competencia: '2026-11',
      centroCustoId: CENTRO_ID,
      centroCusto: { nome: 'Administrativo' },
    });
    contaPagar.findFirstOrThrow.mockResolvedValue({
      ...CONTA,
      competencia: '2026-11',
      centroCustoId: CENTRO_ID,
      centroCusto: { nome: 'Administrativo' },
    });
    const res = await service.create({
      ...NOVA_CONTA,
      competencia: '2026-11',
      centroCustoId: CENTRO_ID,
      anexosArquivoIds: [ID],
    });
    expect(centrosCusto.findById).toHaveBeenCalledWith(CENTRO_ID);
    expect(contaPagar.create.mock.calls[0][0].data).toMatchObject({
      competencia: '2026-11',
      centroCustoId: CENTRO_ID,
    });
    expect(contaPagar.create.mock.calls[0][0].data).not.toHaveProperty('anexosArquivoIds');
    expect(anexos.validar).toHaveBeenCalledWith([ID]);
    expect(anexos.sincronizar).toHaveBeenCalledWith(CONTA.id, [], [ID]);
    expect(res).toMatchObject({
      competencia: '2026-11',
      centroCustoId: CENTRO_ID,
      centroCustoNome: 'Administrativo',
      anexos: [],
    });
  });

  it('create recusa centro de custo inativo', async () => {
    const { service, centrosCusto, contaPagar } = setup();
    centrosCusto.findById.mockResolvedValue({ id: CENTRO_ID, nome: 'Antigo', ativo: false });
    await expect(service.create({ ...NOVA_CONTA, centroCustoId: CENTRO_ID })).rejects.toMatchObject(
      { code: 'BUSINESS_RULE' },
    );
    expect(contaPagar.create).not.toHaveBeenCalled();
  });

  it('create pede a confirmação da duplicidade e registra o que o usuário confirmou', async () => {
    const { service, contaPagar, duplicidade } = setup();
    const candidatos = [{ id: 'dup', motivos: ['MESMO_TITULO'] }];
    duplicidade.exigirConfirmacao.mockResolvedValue(candidatos);
    await service.create({ ...NOVA_CONTA, duplicidadeConfirmada: true });
    expect(duplicidade.exigirConfirmacao).toHaveBeenCalledWith(
      expect.objectContaining({ valor: 300 }),
      true,
    );
    expect(duplicidade.registrarConfirmacao).toHaveBeenCalledWith(CONTA.id, candidatos);
    expect(contaPagar.create.mock.calls[0][0].data).not.toHaveProperty('duplicidadeConfirmada');
  });

  it('create não grava nada se a duplicidade não foi confirmada', async () => {
    const { service, contaPagar, duplicidade } = setup();
    duplicidade.exigirConfirmacao.mockRejectedValue(
      Object.assign(new Error('dup'), { code: 'CONTA_PAGAR_POSSIVEL_DUPLICADA' }),
    );
    await expect(service.create(NOVA_CONTA)).rejects.toMatchObject({
      code: 'CONTA_PAGAR_POSSIVEL_DUPLICADA',
    });
    expect(contaPagar.create).not.toHaveBeenCalled();
  });

  it('update confere a duplicidade excluindo a própria conta', async () => {
    const { service, duplicidade } = setup();
    await service.update(ID, NOVA_CONTA);
    expect(duplicidade.exigirConfirmacao).toHaveBeenCalledWith(
      expect.objectContaining({ valor: 300 }),
      undefined,
      ID,
    );
    expect(duplicidade.registrarConfirmacao).toHaveBeenCalledWith(ID, []);
  });

  describe('cancelar (issue #162)', () => {
    const MOTIVO_ID = '5b9c1f7e-1a2b-4c3d-8e9f-0a1b2c3d4e5f';
    const ENTRADA = { motivoId: MOTIVO_ID, observacao: undefined };

    it('cancela a conta pendente sem baixa e registra o motivo (cobrança)', async () => {
      const { service, contaPagar, cancelamentos } = setup();
      contaPagar.update.mockResolvedValue({ ...CONTA, status: 'CANCELADO' });

      const cancelada = await service.cancelar(ID, { ...ENTRADA, observacao: 'Duplicada' });

      expect(cancelamentos.registrar).toHaveBeenCalledWith({
        tipo: 'COBRANCA',
        entidade: 'ContaPagar',
        entidadeId: ID,
        motivoId: MOTIVO_ID,
        observacao: 'Duplicada',
      });
      expect(contaPagar.update).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: ID }, data: { status: 'CANCELADO' } }),
      );
      expect(cancelada.status).toBe('CANCELADO');
    });

    it.each(['PAGO', 'CANCELADO'] as const)(
      'conta %s não pode ser cancelada (409)',
      async (status) => {
        const { service, contaPagar, cancelamentos } = setup();
        contaPagar.findFirst.mockResolvedValue({ ...CONTA, status });

        await expect(service.cancelar(ID, ENTRADA)).rejects.toMatchObject({
          code: 'CONTA_PAGAR_NAO_PENDENTE',
        });
        expect(cancelamentos.registrar).not.toHaveBeenCalled();
        expect(contaPagar.update).not.toHaveBeenCalled();
      },
    );

    it('conta com baixa parcial: cancele a baixa antes (409)', async () => {
      const { service, contaPagar, contaPagarBaixa, cancelamentos } = setup();
      contaPagarBaixa.count.mockResolvedValue(1);

      await expect(service.cancelar(ID, ENTRADA)).rejects.toMatchObject({
        code: 'CONTA_PAGAR_COM_BAIXA',
      });
      expect(cancelamentos.registrar).not.toHaveBeenCalled();
      expect(contaPagar.update).not.toHaveBeenCalled();
    });

    it('404 quando a conta não existe', async () => {
      const { service, contaPagar } = setup();
      contaPagar.findFirst.mockResolvedValue(null);
      await expect(service.cancelar(ID, ENTRADA)).rejects.toMatchObject({ status: 404 });
    });
  });
});

describe('ContasPagarService: aprovação antes da baixa (#164)', () => {
  const aguardando = { ...CONTA, aprovacao: 'LANCADA' as const };

  it('baixar recusa conta que não foi aprovada e nada é gravado', async () => {
    for (const aprovacao of ['LANCADA', 'RECUSADA'] as const) {
      const { service, contaPagar, contaPagarBaixa } = setup();
      contaPagar.findFirst.mockResolvedValue({ ...CONTA, aprovacao });
      await expect(service.baixar(ID, BAIXA)).rejects.toMatchObject({
        code: 'CONTA_PAGAR_NAO_APROVADA',
      });
      expect(contaPagarBaixa.create).not.toHaveBeenCalled();
    }
  });

  it('aprovar grava quem aprovou e quando, e devolve o nome do aprovador', async () => {
    const { service, contaPagar } = setup();
    contaPagar.findFirst.mockResolvedValue(aguardando);
    contaPagar.update.mockResolvedValue({
      ...CONTA,
      aprovacao: 'APROVADA',
      aprovadoPorId: APROVADOR_ID,
      aprovadoEm: new Date('2026-11-05T10:00:00.000Z'),
    });
    const conta = await service.aprovar(ID);
    expect(contaPagar.update.mock.calls[0][0].data).toMatchObject({
      aprovacao: 'APROVADA',
      aprovadoPorId: APROVADOR_ID,
      aprovadoEm: expect.any(Date),
      motivoRecusa: null,
    });
    expect(conta).toMatchObject({
      aprovacao: 'APROVADA',
      aprovadoPorNome: 'Gerente Teste',
      aprovadoEm: '2026-11-05T10:00:00.000Z',
    });
  });

  it('quem lançou a conta não aprova nem recusa a própria', async () => {
    const { service, contaPagar, contexto } = setup();
    contaPagar.findFirst.mockResolvedValue(aguardando);
    contexto.getUserId.mockReturnValue(LANCADOR_ID);
    await expect(service.aprovar(ID)).rejects.toMatchObject({
      code: 'CONTA_PAGAR_APROVADOR_IGUAL_LANCADOR',
    });
    await expect(service.recusar(ID, { motivo: 'Valor errado' })).rejects.toMatchObject({
      code: 'CONTA_PAGAR_APROVADOR_IGUAL_LANCADOR',
    });
    expect(contaPagar.update).not.toHaveBeenCalled();
  });

  it('só conta pendente e aguardando aprovação pode ser aprovada ou recusada', async () => {
    const { service, contaPagar } = setup();
    for (const conta of [
      { ...CONTA, aprovacao: 'APROVADA' as const },
      { ...aguardando, aprovacao: 'RECUSADA' as const },
      { ...aguardando, status: 'PAGO' as never },
      { ...aguardando, status: 'CANCELADO' as never },
    ]) {
      contaPagar.findFirst.mockResolvedValue(conta);
      await expect(service.aprovar(ID)).rejects.toMatchObject({
        code: 'CONTA_PAGAR_APROVACAO_INVALIDA',
      });
    }
  });

  it('recusar grava o motivo e quem recusou', async () => {
    const { service, contaPagar } = setup();
    contaPagar.findFirst.mockResolvedValue(aguardando);
    await service.recusar(ID, { motivo: 'Boleto em duplicidade' });
    expect(contaPagar.update.mock.calls[0][0].data).toMatchObject({
      aprovacao: 'RECUSADA',
      recusadoPorId: APROVADOR_ID,
      recusadoEm: expect.any(Date),
      motivoRecusa: 'Boleto em duplicidade',
    });
  });

  it('create grava quem lançou e a conta nasce aguardando aprovação', async () => {
    const { service, contaPagar, contexto } = setup();
    contexto.getUserId.mockReturnValue(LANCADOR_ID);
    await service.create(NOVA_CONTA);
    const { data } = contaPagar.create.mock.calls[0][0];
    expect(data.lancadoPorId).toBe(LANCADOR_ID);
    expect(data.aprovacao).toBeUndefined();
  });

  it('create e update recusam o status Pago em conta que não foi aprovada', async () => {
    const { service, contaPagar } = setup();
    await expect(service.create({ ...NOVA_CONTA, status: 'PAGO' })).rejects.toMatchObject({
      code: 'CONTA_PAGAR_NAO_APROVADA',
    });
    contaPagar.findFirst.mockResolvedValue(aguardando);
    await expect(service.update(ID, { ...NOVA_CONTA, status: 'PAGO' })).rejects.toMatchObject({
      code: 'CONTA_PAGAR_NAO_APROVADA',
    });
    expect(contaPagar.create).not.toHaveBeenCalled();
    expect(contaPagar.update).not.toHaveBeenCalled();
  });

  it('update de conta aprovada que muda o valor devolve a conta para aprovação sem trocar o lançador', async () => {
    const { service, contaPagar, contexto } = setup();
    contexto.getUserId.mockReturnValue(APROVADOR_ID);
    contaPagar.findFirst.mockResolvedValue({ ...CONTA, aprovadoPorId: APROVADOR_ID });
    await service.update(ID, { ...NOVA_CONTA, valor: 450 });
    const data = contaPagar.update.mock.calls[0][0].data;
    expect(data).toMatchObject({ aprovacao: 'LANCADA', aprovadoPorId: null, aprovadoEm: null });
    // Quem edita não vira o lançador: só quem criou a conta fica impedido de aprová-la.
    expect(data).not.toHaveProperty('lancadoPorId');
  });

  it('update de conta aprovada que não muda o que foi aprovado mantém a aprovação', async () => {
    const { service, contaPagar } = setup();
    await service.update(ID, { ...NOVA_CONTA, observacoes: 'Só uma observação' });
    expect(contaPagar.update.mock.calls[0][0].data.aprovacao).toBeUndefined();
  });

  it('update de conta recusada a reenvia para aprovação, limpando o motivo', async () => {
    const { service, contaPagar } = setup();
    contaPagar.findFirst.mockResolvedValue({
      ...CONTA,
      aprovacao: 'RECUSADA',
      motivoRecusa: 'Valor errado',
    });
    await service.update(ID, NOVA_CONTA);
    expect(contaPagar.update.mock.calls[0][0].data).toMatchObject({
      aprovacao: 'LANCADA',
      motivoRecusa: null,
      recusadoPorId: null,
    });
  });

  it('list filtra por situação de aprovação', async () => {
    const { service, contaPagar } = setup();
    await service.list({
      page: 1,
      pageSize: 10,
      sort: { field: 'dataVencimento', direction: 'asc' },
      aprovacao: 'LANCADA',
    } as never);
    expect(contaPagar.findMany.mock.calls[0][0].where).toMatchObject({ aprovacao: 'LANCADA' });
  });
});

describe('ContasPagarService: parcela, emissão e compra vinculada (#308)', () => {
  it('create sem emissão grava a data de hoje', async () => {
    const { service, contaPagar } = setup();
    await service.create(NOVA_CONTA);
    const { dataEmissao } = contaPagar.create.mock.calls[0][0].data;
    expect(dataEmissao.toISOString().slice(0, 10)).toBe(new Date().toISOString().slice(0, 10));
  });

  it('create grava emissão, parcela e valida a compra pelo service de compras', async () => {
    const { service, contaPagar, compras } = setup();
    const criada = { ...CONTA, numeroParcela: 2, totalParcelas: 3, compraId: COMPRA_ID };
    contaPagar.create.mockResolvedValue(criada);
    contaPagar.findFirstOrThrow.mockResolvedValue(criada);
    const res = await service.create({
      ...NOVA_CONTA,
      totalParcelas: 3,
      numeroParcela: 2,
      dataEmissao: '2026-09-15',
      compraId: COMPRA_ID,
    });
    expect(compras.findById).toHaveBeenCalledWith(COMPRA_ID);
    const data = contaPagar.create.mock.calls[0][0].data;
    expect(data).toMatchObject({ numeroParcela: 2, compraId: COMPRA_ID });
    expect(data.dataEmissao.toISOString().slice(0, 10)).toBe('2026-09-15');
    expect(res).toMatchObject({ numeroParcela: 2, compraId: COMPRA_ID, compraNumero: 77 });
  });

  it('create recusa compra inexistente e não grava', async () => {
    const { service, contaPagar, compras } = setup();
    compras.findById.mockRejectedValue(new Error('404'));
    await expect(service.create({ ...NOVA_CONTA, compraId: COMPRA_ID })).rejects.toThrow('404');
    expect(contaPagar.create).not.toHaveBeenCalled();
  });

  it('update sem emissão mantém a gravada e não revalida a compra já vinculada', async () => {
    const { service, contaPagar, compras } = setup();
    contaPagar.findFirst.mockResolvedValue({ ...CONTA, compraId: COMPRA_ID });
    await service.update(ID, { ...NOVA_CONTA, compraId: COMPRA_ID });
    expect(compras.findById).not.toHaveBeenCalled();
    expect(contaPagar.update.mock.calls[0][0].data).not.toHaveProperty('dataEmissao');
  });

  it('update com emissão nova grava a data informada', async () => {
    const { service, contaPagar } = setup();
    await service.update(ID, { ...NOVA_CONTA, dataEmissao: '2026-08-01' });
    const { dataEmissao } = contaPagar.update.mock.calls[0][0].data;
    expect(dataEmissao.toISOString().slice(0, 10)).toBe('2026-08-01');
  });

  it('list resolve o número das compras numa consulta só e filtra pelo grupo de parcelas', async () => {
    const { service, contaPagar, compras } = setup();
    const GRUPO = '6b9c1f7e-1a2b-4c3d-8e9f-0a1b2c3d4e5f';
    contaPagar.findMany.mockResolvedValue([
      { ...CONTA, compraId: COMPRA_ID, grupoParcelaId: GRUPO },
      { ...CONTA, id: LANCADOR_ID, compraId: COMPRA_ID, grupoParcelaId: GRUPO },
    ]);
    const res = await service.list({
      page: 1,
      pageSize: 10,
      sort: { field: 'dataEmissao', direction: 'asc' },
      search: undefined,
      grupoParcelaId: GRUPO,
    });
    expect(compras.numerosPorIds).toHaveBeenCalledTimes(1);
    expect(res.data.map((c) => c.compraNumero)).toEqual([77, 77]);
    expect(contaPagar.findMany.mock.calls[0][0].where).toMatchObject({ grupoParcelaId: GRUPO });
    expect(contaPagar.findMany.mock.calls[0][0].orderBy[0]).toEqual({ dataEmissao: 'asc' });
  });

  it('exportação traz Emissão e Parcela (x/y) antes do Status', () => {
    const chaves = CONTA_PAGAR_EXPORT_DEFINITIONS.map((c) => c.key);
    expect(chaves.slice(-3)).toEqual(['dataEmissao', 'parcela', 'status']);
    const parcela = CONTA_PAGAR_EXPORT_DEFINITIONS.find((c) => c.key === 'parcela');
    const conta = { numeroParcela: 3, totalParcelas: 12 } as never;
    expect(parcela?.value(conta)).toBe('3/12');
  });
});

describe('ContasPagarService: anexos da conta (#379)', () => {
  const ANEXO = { id: 'a1', arquivoId: ID, createdAt: new Date('2026-12-01T10:00:00.000Z') };
  const ARQUIVO_2 = '00000000-0000-4000-8000-0000000000b2';

  it('update com os mesmos anexos não mexe na lista nem devolve a conta para aprovação', async () => {
    const { service, contaPagar, anexos } = setup();
    contaPagar.findFirst.mockResolvedValue({ ...CONTA, anexos: [ANEXO] });
    await service.update(ID, { ...NOVA_CONTA, anexosArquivoIds: [ID] });
    expect(anexos.sincronizar).not.toHaveBeenCalled();
    expect(anexos.validar).not.toHaveBeenCalled();
    expect(contaPagar.update.mock.calls[0][0].data).not.toHaveProperty('aprovacao');
  });

  it('adicionar anexo em conta aprovada e não paga devolve a conta para aprovação', async () => {
    const { service, contaPagar, anexos } = setup();
    contaPagar.findFirst.mockResolvedValue({ ...CONTA, anexos: [ANEXO] });
    await service.update(ID, { ...NOVA_CONTA, anexosArquivoIds: [ID, ARQUIVO_2] });
    expect(anexos.validar).toHaveBeenCalledWith([ID, ARQUIVO_2]);
    expect(anexos.sincronizar).toHaveBeenCalledWith(ID, [ANEXO], [ID, ARQUIVO_2]);
    expect(contaPagar.update.mock.calls[0][0].data).toMatchObject({ aprovacao: 'LANCADA' });
  });

  it('remover anexo de conta aprovada também devolve a conta para aprovação', async () => {
    const { service, contaPagar, anexos } = setup();
    contaPagar.findFirst.mockResolvedValue({ ...CONTA, anexos: [ANEXO] });
    await service.update(ID, { ...NOVA_CONTA, anexosArquivoIds: [] });
    expect(anexos.sincronizar).toHaveBeenCalledWith(ID, [ANEXO], []);
    expect(contaPagar.update.mock.calls[0][0].data).toMatchObject({ aprovacao: 'LANCADA' });
  });

  it.each(['PAGO', 'CANCELADO'] as const)('conta %s: os anexos não mudam', async (status) => {
    const { service, contaPagar, anexos } = setup();
    contaPagar.findFirst.mockResolvedValue({ ...CONTA, status, anexos: [ANEXO] });
    await expect(
      service.update(ID, { ...NOVA_CONTA, status, anexosArquivoIds: [] }),
    ).rejects.toMatchObject({ code: 'CONTA_PAGAR_ANEXOS_BLOQUEADOS' });
    expect(anexos.sincronizar).not.toHaveBeenCalled();
    expect(contaPagar.update).not.toHaveBeenCalled();
  });

  it('conta recusada com anexo novo volta para aprovação (como qualquer edição)', async () => {
    const { service, contaPagar } = setup();
    contaPagar.findFirst.mockResolvedValue({ ...CONTA, aprovacao: 'RECUSADA', anexos: [] });
    await service.update(ID, { ...NOVA_CONTA, anexosArquivoIds: [ID] });
    expect(contaPagar.update.mock.calls[0][0].data).toMatchObject({ aprovacao: 'LANCADA' });
  });
});

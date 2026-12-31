import type { ArquivosService } from '../../../common/storage/arquivos.service';
import type { TransactionHost } from '@nestjs-cls/transactional';
import { Prisma } from '../../../generated/prisma/client';
import type { ExportService } from '../../../common/export/export.service';
import type { PrismaAdapter } from '../../../common/prisma/prisma-transaction';
import type { FormasPagamentoService } from '../../financeiro/formas-pagamento/formas-pagamento.service';
import type { PlanoContasService } from '../../financeiro/plano-contas/plano-contas.service';
import type { EstoqueService } from '../estoque/estoque.service';
import type { FornecedoresService } from '../fornecedores/fornecedores.service';
import { COMPRA_EXPORT_DEFINITIONS, ComprasService } from './compras.service';

const ID = '0b9c1f7e-1a2b-4c3d-8e9f-0a1b2c3d4e5f';
const FORNECEDOR_ID = '1c9c1f7e-1a2b-4c3d-8e9f-0a1b2c3d4e5f';
const PRODUTO_ID = '2d9c1f7e-1a2b-4c3d-8e9f-0a1b2c3d4e5f';
const CONTA_ID = '3e9c1f7e-1a2b-4c3d-8e9f-0a1b2c3d4e5f';
const FORMA_ID = '4f9c1f7e-1a2b-4c3d-8e9f-0a1b2c3d4e5f';
const CHAVE = '35261112345678000190550010000552521000552528';

function compra(status: 'PENDENTE' | 'RECEBIDA' | 'CANCELADA' = 'RECEBIDA') {
  return {
    id: ID,
    numero: 7,
    fornecedorId: FORNECEDOR_ID,
    fornecedor: { nome: 'Distribuidora Alfa' },
    numeroNf: '55252',
    serieNf: null,
    chaveNf: null,
    formaPagamentoId: null,
    formaPagamento: null,
    dataEmissao: new Date('2026-11-04T00:00:00.000Z'),
    dataEntrada: new Date('2026-11-05T00:00:00.000Z'),
    frete: new Prisma.Decimal('10'),
    desconto: new Prisma.Decimal('5'),
    valorTotal: new Prisma.Decimal('205'),
    status,
    observacoes: null,
    arquivoNfId: null,
    itens: [
      {
        id: 'i1',
        compraId: ID,
        produtoId: PRODUTO_ID,
        produto: { nome: 'Cadeira' },
        descricao: 'Cadeira Goah',
        quantidade: new Prisma.Decimal('2'),
        valorUnitario: new Prisma.Decimal('100'),
        planoContaId: CONTA_ID,
        createdAt: new Date('2026-11-05T12:00:00.000Z'),
      },
    ],
    createdAt: new Date('2026-11-05T12:00:00.000Z'),
    updatedAt: new Date('2026-11-05T12:00:00.000Z'),
    deletedAt: null,
  };
}

const INPUT = {
  fornecedorId: FORNECEDOR_ID,
  numeroNf: '55252',
  serieNf: null,
  chaveNf: null,
  formaPagamentoId: null,
  dataEmissao: '2026-11-04',
  dataEntrada: '2026-11-05',
  frete: 10,
  desconto: 5,
  observacoes: null,
  arquivoNfId: null,
  itens: [
    {
      produtoId: PRODUTO_ID,
      descricao: 'Cadeira Goah',
      quantidade: 2,
      valorUnitario: 100,
      planoContaId: CONTA_ID,
    },
  ],
};

function setup(status: 'PENDENTE' | 'RECEBIDA' | 'CANCELADA' = 'RECEBIDA') {
  const registro = compra(status);
  const tx = {
    compra: {
      findMany: jest.fn().mockResolvedValue([registro]),
      findFirst: jest.fn().mockResolvedValue(registro),
      count: jest.fn().mockResolvedValue(1),
      create: jest.fn().mockResolvedValue(registro),
      update: jest.fn().mockResolvedValue(registro),
    },
    compraItem: { deleteMany: jest.fn().mockResolvedValue({}) },
    produto: {
      findMany: jest.fn().mockResolvedValue([{ id: PRODUTO_ID }]),
      findFirst: jest.fn().mockResolvedValue({ id: PRODUTO_ID }),
    },
    fornecedor: { findFirst: jest.fn().mockResolvedValue({ id: FORNECEDOR_ID }) },
  };
  const exportService = {
    ensureWithinLimit: jest.fn(),
    export: jest.fn().mockResolvedValue({ filename: 'compras.xlsx' }),
  };
  const fornecedores = { findById: jest.fn().mockResolvedValue({ id: FORNECEDOR_ID }) };
  const planoContas = { findById: jest.fn().mockResolvedValue({ id: CONTA_ID, nome: 'Móveis' }) };
  const estoque = { movimentarCompra: jest.fn().mockResolvedValue(undefined) };
  const formasPagamento = {
    findById: jest.fn().mockResolvedValue({ id: FORMA_ID, finalidade: 'PAGAR' }),
  };
  const service = new ComprasService(
    { tx } as unknown as TransactionHost<PrismaAdapter>,
    exportService as unknown as ExportService,
    fornecedores as unknown as FornecedoresService,
    planoContas as unknown as PlanoContasService,
    estoque as unknown as EstoqueService,
    formasPagamento as unknown as FormasPagamentoService,
    { vincular: jest.fn().mockResolvedValue(true) } as unknown as ArquivosService,
  );
  return { service, tx, exportService, fornecedores, planoContas, estoque, formasPagamento };
}

/** Compra e itens repassados ao `EstoqueService`, que soma ou estorna e registra a movimentação. */
const movimento = (operacao: 'ENTRADA' | 'ESTORNO') => [
  expect.objectContaining({ id: ID, numero: 7, numeroNf: '55252', fornecedorId: FORNECEDOR_ID }),
  [expect.objectContaining({ produtoId: PRODUTO_ID, quantidade: new Prisma.Decimal('2') })],
  operacao,
];

describe('ComprasService', () => {
  it('findById monta a compra com datas, valores e nome da conta contábil', async () => {
    const { service, planoContas } = setup();
    const res = await service.findById(ID);
    expect(planoContas.findById).toHaveBeenCalledWith(CONTA_ID);
    expect(res).toMatchObject({
      numero: 7,
      fornecedorNome: 'Distribuidora Alfa',
      dataEmissao: '2026-11-04',
      dataEntrada: '2026-11-05',
      valorTotal: '205',
      itens: [{ produtoNome: 'Cadeira', valorTotal: '200', planoContaNome: 'Móveis' }],
    });
  });

  it('o nome da conta contábil fica nulo se a conta foi excluída depois', async () => {
    const { service, planoContas } = setup();
    planoContas.findById.mockRejectedValue(new Error('x'));
    const res = await service.findById(ID);
    expect(res.itens[0]?.planoContaNome).toBeNull();
  });

  it('create valida fornecedor, produto e conta; grava o total e soma no estoque', async () => {
    const { service, tx, fornecedores, planoContas, estoque } = setup();
    await service.create(INPUT);
    expect(fornecedores.findById).toHaveBeenCalledWith(FORNECEDOR_ID);
    expect(planoContas.findById).toHaveBeenCalledWith(CONTA_ID);
    expect(tx.compra.create.mock.calls[0]?.[0].data).toMatchObject({
      status: 'RECEBIDA',
      valorTotal: 205,
    });
    expect(estoque.movimentarCompra).toHaveBeenCalledWith(...movimento('ENTRADA'));
  });

  it('create grava a forma de pagamento e a chave da NF', async () => {
    const { service, tx, formasPagamento } = setup();
    tx.compra.findFirst.mockResolvedValue(null);
    await service.create({ ...INPUT, chaveNf: CHAVE, formaPagamentoId: FORMA_ID });
    expect(formasPagamento.findById).toHaveBeenCalledWith(FORMA_ID);
    expect(tx.compra.create.mock.calls[0]?.[0].data).toMatchObject({
      chaveNf: CHAVE,
      formaPagamentoId: FORMA_ID,
    });
  });

  it('create sem forma de pagamento nem chave não consulta nada extra', async () => {
    const { service, tx, formasPagamento } = setup();
    await service.create(INPUT);
    expect(formasPagamento.findById).not.toHaveBeenCalled();
    expect(tx.compra.findFirst).not.toHaveBeenCalled();
  });

  it('create recusa forma de pagamento que não é de pagar', async () => {
    const { service, tx, formasPagamento } = setup();
    formasPagamento.findById.mockResolvedValue({ id: FORMA_ID, finalidade: 'RECEBER' });
    await expect(service.create({ ...INPUT, formaPagamentoId: FORMA_ID })).rejects.toMatchObject({
      status: 422,
    });
    expect(tx.compra.create).not.toHaveBeenCalled();
  });

  it('create devolve 404 quando a forma de pagamento não existe', async () => {
    const { service, tx, formasPagamento } = setup();
    formasPagamento.findById.mockRejectedValue(
      Object.assign(new Error('Forma de pagamento não encontrada'), { status: 404 }),
    );
    await expect(service.create({ ...INPUT, formaPagamentoId: FORMA_ID })).rejects.toMatchObject({
      status: 404,
    });
    expect(tx.compra.create).not.toHaveBeenCalled();
  });

  it('create 409 DUPLICATE quando a chave já está em compra ativa', async () => {
    const { service, tx } = setup();
    tx.compra.findFirst.mockResolvedValue({ id: 'outra' });
    await expect(service.create({ ...INPUT, chaveNf: CHAVE })).rejects.toMatchObject({
      status: 409,
      code: 'DUPLICATE',
    });
    expect(tx.compra.findFirst.mock.calls[0]?.[0].where).toMatchObject({
      chaveNf: CHAVE,
      deletedAt: null,
      status: { not: 'CANCELADA' },
    });
    expect(tx.compra.create).not.toHaveBeenCalled();
  });

  it('update ignora a própria compra ao conferir a chave duplicada', async () => {
    const { service, tx } = setup();
    tx.compra.findFirst.mockResolvedValueOnce(compra()).mockResolvedValueOnce(null);
    await service.update(ID, { ...INPUT, chaveNf: CHAVE });
    expect(tx.compra.findFirst.mock.calls[1]?.[0].where).toMatchObject({ id: { not: ID } });
  });

  it('findById devolve a chave e o nome da forma de pagamento', async () => {
    const { service, tx } = setup();
    tx.compra.findFirst.mockResolvedValue({
      ...compra(),
      chaveNf: CHAVE,
      formaPagamentoId: FORMA_ID,
      formaPagamento: { nome: 'PIX' },
    });
    expect(await service.findById(ID)).toMatchObject({
      chaveNf: CHAVE,
      formaPagamentoId: FORMA_ID,
      formaPagamentoNome: 'PIX',
    });
  });

  it('create 404 quando algum produto não existe', async () => {
    const { service, tx } = setup();
    tx.produto.findMany.mockResolvedValue([]);
    await expect(service.create(INPUT)).rejects.toMatchObject({ status: 404 });
    expect(tx.compra.create).not.toHaveBeenCalled();
  });

  it('update devolve a entrada antiga e soma a nova', async () => {
    const { service, tx, estoque } = setup();
    await service.update(ID, INPUT);
    expect(tx.compraItem.deleteMany).toHaveBeenCalledWith({ where: { compraId: ID } });
    expect(estoque.movimentarCompra).toHaveBeenNthCalledWith(1, ...movimento('ESTORNO'));
    expect(estoque.movimentarCompra).toHaveBeenNthCalledWith(2, ...movimento('ENTRADA'));
  });

  it('update recusa compra cancelada', async () => {
    const { service, estoque } = setup('CANCELADA');
    await expect(service.update(ID, INPUT)).rejects.toMatchObject({ status: 422 });
    expect(estoque.movimentarCompra).not.toHaveBeenCalled();
  });

  it('cancelar devolve a entrada; recusa se já cancelada', async () => {
    const { service, tx, estoque } = setup();
    await service.cancelar(ID);
    expect(estoque.movimentarCompra).toHaveBeenCalledWith(...movimento('ESTORNO'));
    expect(tx.compra.update.mock.calls[0]?.[0].data).toEqual({ status: 'CANCELADA' });
    await expect(setup('CANCELADA').service.cancelar(ID)).rejects.toMatchObject({ status: 422 });
  });

  it('remove é lógico e não mexe no estoque de compra cancelada', async () => {
    const recebida = setup();
    await recebida.service.remove(ID);
    expect(recebida.tx.compra.update.mock.calls[0]?.[0].data.deletedAt).toBeInstanceOf(Date);
    expect(recebida.estoque.movimentarCompra).toHaveBeenCalledWith(...movimento('ESTORNO'));

    const cancelada = setup('CANCELADA');
    await cancelada.service.remove(ID);
    expect(cancelada.estoque.movimentarCompra).not.toHaveBeenCalled();
  });

  it('numerosPorIds devolve o número das compras numa consulta só, sem ids repetidos', async () => {
    const { service, tx } = setup();
    tx.compra.findMany.mockResolvedValue([{ id: ID, numero: 7 }]);
    const mapa = await service.numerosPorIds([ID, ID]);
    expect(mapa.get(ID)).toBe(7);
    expect(tx.compra.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: { in: [ID] } } }),
    );
    tx.compra.findMany.mockClear();
    expect((await service.numerosPorIds([])).size).toBe(0);
    expect(tx.compra.findMany).not.toHaveBeenCalled();
  });

  it('404 quando a compra não existe', async () => {
    const { service, tx } = setup();
    tx.compra.findFirst.mockResolvedValue(null);
    await expect(service.findById(ID)).rejects.toMatchObject({ status: 404 });
  });

  it('list ordena por fornecedor e busca por NF, fornecedor ou número', async () => {
    const { service, tx } = setup();
    const query = {
      page: 1,
      pageSize: 10,
      sort: { field: 'fornecedor' as const, direction: 'asc' as const },
      search: '123',
      status: 'RECEBIDA' as const,
    };
    const page = await service.list(query);
    expect(page.data).toHaveLength(1);
    const args = tx.compra.findMany.mock.calls[0]?.[0];
    expect(args.orderBy[0]).toEqual({ fornecedor: { nome: 'asc' } });
    expect(args.where.OR).toHaveLength(3);
    expect(args.where.status).toBe('RECEBIDA');
  });

  it('importarXml casa fornecedor e produto; item sem cadastro fica sem produto', async () => {
    const { service, tx } = setup();
    tx.produto.findFirst.mockResolvedValueOnce({ id: PRODUTO_ID }).mockResolvedValueOnce(null);
    const xml = `<infNFe><ide><nNF>1</nNF></ide><emit><CNPJ>11222333000181</CNPJ><xNome>F</xNome></emit>
      <det><prod><cProd>A</cProd><xProd>Item A</xProd><qCom>1</qCom><vUnCom>2</vUnCom></prod></det>
      <det><prod><cProd>B</cProd><xProd>Item B</xProd><qCom>3</qCom><vUnCom>4</vUnCom></prod></det></infNFe>`;
    const res = await service.importarXml(xml);
    expect(res.fornecedorId).toBe(FORNECEDOR_ID);
    expect(res.itens.map((i) => i.produtoId)).toEqual([PRODUTO_ID, null]);
    expect(res.chaveNf).toBeNull();
  });

  it('export usa as colunas do grid', async () => {
    const { service, exportService } = setup();
    await service.export({
      format: 'xlsx',
      columns: ['id', 'numeroNf'],
      sort: { field: 'id', direction: 'desc' },
    } as never);
    expect(exportService.export).toHaveBeenCalled();
    expect(COMPRA_EXPORT_DEFINITIONS.map((c) => c.key)).toEqual([
      'id',
      'dataEntrada',
      'fornecedor',
      'numeroNf',
      'valorTotal',
      'status',
    ]);
  });
});

import type { TransactionHost } from '@nestjs-cls/transactional';
import type { Lote } from '@torres/shared';
import { Prisma } from '../../../generated/prisma/client';
import type { PrismaAdapter } from '../../../common/prisma/prisma-transaction';
import type { ConsultaRelatorio } from '../../../common/relatorios/relatorio.types';
import type { LotesService } from '../../compras-estoque/lotes/lotes.service';
import {
  RelatoriosRegulatorio,
  SEM_FUNCIONARIO,
  SITUACAO_A_VENCER,
  SITUACAO_VENCIDO,
} from './relatorios-regulatorio';

const consulta = (filtros: ConsultaRelatorio['filtros'] = {}): ConsultaRelatorio => ({
  periodo: { de: '2026-12-01', ate: '2026-12-31' },
  intervalo: { gte: new Date('2026-12-01T03:00:00Z'), lt: new Date('2027-01-01T03:00:00Z') },
  filtros,
});

const HOJE = '2026-12-10';
const dia = (data: string) => new Date(`${data}T00:00:00Z`);

function criar(tx: Record<string, unknown>, lotes: Partial<LotesService> = {}) {
  const provedor = new RelatoriosRegulatorio(
    { tx } as unknown as TransactionHost<PrismaAdapter>,
    lotes as LotesService,
  );
  const definicao = (id: string) => {
    const r = provedor.relatorios.find((x) => x.id === id);
    if (!r) throw new Error(`relatório ${id} não registrado`);
    return r;
  };
  return { provedor, definicao };
}

describe('RelatoriosRegulatorio', () => {
  it('registra REG-01 a REG-04 com a permissão da tela dona dos dados', () => {
    const { provedor } = criar({});

    expect(provedor.relatorios.map((r) => [r.id, r.permissao])).toEqual([
      ['REG-01', 'regulatorio-qualidade.alvaras-licencas.ver'],
      ['REG-02', 'regulatorio-qualidade.treinamentos.ver'],
      ['REG-03', 'compras-estoque.lotes-validade.ver'],
      ['REG-04', 'regulatorio-qualidade.coleta-residuos.ver'],
    ]);
  });

  describe('REG-01 Documentos a Vencer', () => {
    it('lista licenças aplicáveis do período, com dias para vencer e situação', async () => {
      const findMany = jest.fn().mockResolvedValue([
        {
          dataVencimento: dia('2026-12-05'),
          numeroDocumento: 'A-1',
          orgaoEmissor: 'Vigilância',
          unidade: { nome: 'Unidade Centro' },
          tipoLicenca: { nome: 'Alvará Sanitário' },
        },
        {
          dataVencimento: dia('2026-12-20'),
          numeroDocumento: null,
          orgaoEmissor: null,
          unidade: { nome: 'Unidade Centro' },
          tipoLicenca: { nome: 'Corpo de Bombeiros' },
        },
        { dataVencimento: null, unidade: null, tipoLicenca: null },
      ]);
      const { provedor } = criar({ licenca: { findMany } });

      const linhas = await provedor.linhasDocumentos(consulta({ unidadeId: 'u1' }), HOJE);

      expect(findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            deletedAt: null,
            naoSeAplica: false,
            dataVencimento: { gte: dia('2026-12-01'), lte: dia('2026-12-31') },
            unidadeId: 'u1',
          },
        }),
      );
      expect(linhas).toEqual([
        expect.objectContaining({
          documento: 'Alvará Sanitário',
          diasParaVencer: -5,
          situacao: SITUACAO_VENCIDO,
        }),
        expect.objectContaining({
          documento: 'Corpo de Bombeiros',
          diasParaVencer: 10,
          situacao: SITUACAO_A_VENCER,
        }),
      ]);
    });

    it('vence hoje conta como "A vencer"', async () => {
      const findMany = jest.fn().mockResolvedValue([
        {
          dataVencimento: dia(HOJE),
          unidade: { nome: 'U' },
          tipoLicenca: { nome: 'T' },
        },
      ]);
      const { provedor } = criar({ licenca: { findMany } });

      const [linha] = await provedor.linhasDocumentos(consulta(), HOJE);

      expect(linha).toMatchObject({ diasParaVencer: 0, situacao: SITUACAO_A_VENCER });
    });

    it('busca ordena por vencimento e pagina', async () => {
      const findMany = jest.fn().mockResolvedValue(
        ['2026-12-20', '2026-12-05', '2026-12-12'].map((v) => ({
          dataVencimento: dia(v),
          unidade: { nome: 'U' },
          tipoLicenca: { nome: 'T' },
        })),
      );
      const { definicao } = criar({ licenca: { findMany } });
      const reg01 = definicao('REG-01');

      const pagina = await reg01.buscar(
        { ...consulta(), sort: { field: 'vencimento', direction: 'asc' } },
        { skip: 0, take: 2 },
      );
      const total = await reg01.contar(consulta());

      expect(pagina.map((l) => (l as { vencimento: Date }).vencimento)).toEqual([
        dia('2026-12-05'),
        dia('2026-12-12'),
      ]);
      expect(total).toBe(3);
    });
  });

  describe('REG-02 Treinamentos Pendentes', () => {
    it('lista treinamentos com vencimento no período e filtra por funcionário', async () => {
      const findMany = jest.fn().mockResolvedValue([
        {
          dataVencimento: dia('2026-12-01'),
          funcionario: { nome: 'Funcionário Teste' },
          tipoTreinamento: { nome: 'NR-32' },
        },
        { dataVencimento: dia('2026-12-30'), funcionario: null, tipoTreinamento: null },
        { dataVencimento: null, funcionario: { nome: 'X' }, tipoTreinamento: { nome: 'Y' } },
      ]);
      const { provedor } = criar({ treinamento: { findMany } });

      const linhas = await provedor.linhasTreinamentos(consulta({ funcionarioId: 'f1' }), HOJE);

      expect(findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ deletedAt: null, funcionarioId: 'f1' }),
        }),
      );
      expect(linhas).toEqual([
        expect.objectContaining({
          funcionario: 'Funcionário Teste',
          treinamento: 'NR-32',
          diasParaVencer: -9,
          situacao: SITUACAO_VENCIDO,
        }),
        expect.objectContaining({
          funcionario: SEM_FUNCIONARIO,
          diasParaVencer: 20,
          situacao: SITUACAO_A_VENCER,
        }),
      ]);
    });
  });

  describe('REG-03 Rastreabilidade de Lote', () => {
    const lote = (numero: string, status: Lote['status']): Lote => ({
      id: numero,
      produtoId: 'p1',
      produtoNome: 'Luva',
      produtoSku: null,
      numero,
      dataVencimento: '2027-02-01',
      quantidade: '12.500',
      status,
      createdAt: '2026-12-02T10:00:00.000Z',
    });

    it('lista os lotes do período e aplica o filtro de situação em memória', async () => {
      const paraRelatorio = jest
        .fn()
        .mockResolvedValue([lote('L1', 'VALIDO'), lote('L2', 'VENCENDO')]);
      const { provedor } = criar({}, { paraRelatorio });
      const c = consulta({ produtoId: 'p1', situacao: 'VENCENDO' });

      const linhas = await provedor.linhasLotes(c);

      expect(paraRelatorio).toHaveBeenCalledWith(c.intervalo, 'p1', expect.any(Date));
      expect(linhas).toEqual([
        {
          produto: 'Luva',
          sku: null,
          lote: 'L2',
          cadastro: new Date('2026-12-02T10:00:00.000Z'),
          vencimento: dia('2027-02-01'),
          quantidade: 12.5,
          situacao: 'Vencendo',
        },
      ]);
    });

    it('sem filtro de situação devolve todos', async () => {
      const paraRelatorio = jest
        .fn()
        .mockResolvedValue([lote('L1', 'VALIDO'), lote('L2', 'VENCIDO')]);
      const { provedor } = criar({}, { paraRelatorio });

      expect(await provedor.linhasLotes(consulta())).toHaveLength(2);
    });

    it('busca e contagem passam pelo relatório registrado', async () => {
      const paraRelatorio = jest.fn().mockResolvedValue([lote('L1', 'VALIDO')]);
      const { definicao } = criar({}, { paraRelatorio });
      const reg03 = definicao('REG-03');

      expect(await reg03.contar(consulta())).toBe(1);
      expect(await reg03.buscar(consulta(), { skip: 0, take: 10 })).toHaveLength(1);
    });
  });

  describe('REG-04 Coletas de Resíduo', () => {
    const coleta = {
      dataColeta: dia('2026-12-03'),
      proximaColeta: dia('2027-01-03'),
      empresaColetora: 'Coletora Teste',
      manifestoMtr: 'MTR-1',
      pesoKg: new Prisma.Decimal('12.30'),
      tipoResiduo: 'INFECTANTE' as const,
      responsavel: 'Resp. Teste',
    };

    it('lista as coletas do período, com o tipo traduzido, e aplica o filtro de tipo', async () => {
      const findMany = jest
        .fn()
        .mockResolvedValue([coleta, { ...coleta, pesoKg: null, tipoResiduo: 'QUIMICO' }]);
      const { provedor } = criar({ coletaResiduo: { findMany } });

      const linhas = await provedor.linhasColetas(consulta({ tipoResiduo: 'INFECTANTE' }));

      expect(findMany).toHaveBeenCalledWith({
        where: {
          deletedAt: null,
          dataColeta: { gte: dia('2026-12-01'), lte: dia('2026-12-31') },
          tipoResiduo: 'INFECTANTE',
        },
      });
      expect(linhas[0]).toMatchObject({ pesoKg: 12.3, manifestoMtr: 'MTR-1' });
      expect(linhas[1]).toMatchObject({ pesoKg: null });
      expect(linhas[0]?.tipoResiduo).not.toBe('INFECTANTE');
    });

    it('conta no banco e soma o peso no rodapé', async () => {
      const count = jest.fn().mockResolvedValue(4);
      const aggregate = jest
        .fn()
        .mockResolvedValue({ _sum: { pesoKg: new Prisma.Decimal('40.5') } });
      const { definicao } = criar({ coletaResiduo: { count, aggregate } });
      const reg04 = definicao('REG-04');

      expect(await reg04.contar(consulta())).toBe(4);
      expect(await reg04.totais?.(consulta())).toEqual({ pesoKg: 40.5 });
    });

    it('total do peso é 0 quando não há coletas', async () => {
      const aggregate = jest.fn().mockResolvedValue({ _sum: { pesoKg: null } });
      const { definicao } = criar({ coletaResiduo: { aggregate } });

      expect(await definicao('REG-04').totais?.(consulta())).toEqual({ pesoKg: 0 });
    });
  });
});

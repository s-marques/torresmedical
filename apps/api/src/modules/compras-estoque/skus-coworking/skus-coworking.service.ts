import { TransactionHost } from '@nestjs-cls/transactional';
import { forwardRef, Inject, Injectable } from '@nestjs/common';
import {
  precoNaData,
  SKU_CATEGORIA_ROTULOS,
  SKU_UNIDADE_ROTULOS,
  type CreateSkuCoworkingInput,
  type CreateSkuPrecoInput,
  type ExportSkusCoworkingQuery,
  type ListSkusCoworkingQuery,
  type LookupItem,
  type LookupQuery,
  type PrecoVigente,
  type SkuCoworking,
  type SkuCoworkingDetalhe,
  type SkuExportColumn,
  type SkuPreco,
  type UpdateSkuCoworkingInput,
} from '@torres/shared';
import { SKU_UNIDADE_DA_MODALIDADE } from '@torres/shared';
import type { Prisma } from '../../../generated/prisma/client';
import { BusinessException } from '../../../common/errors/api.exception';
import { ExportService, selectColumns } from '../../../common/export/export.service';
import type { ExportColumn, ExportFile } from '../../../common/export/export.types';
import {
  EntidadeLookupService,
  juntarDescricao,
  SELECIONAVEIS,
  type FonteLookup,
} from '../../../common/lookups/lookup-query';
import { paginate, searchWhere, type Page } from '../../../common/pagination/paginate';
import type { PrismaAdapter } from '../../../common/prisma/prisma-transaction';
import { hojeNaClinica } from '../../comercial-atendimento/pacotes/pacotes.service';
import { ContratosSalaService } from '../../gestao-profissionais/salas/contratos-sala.service';

const INCLUDE = {
  precos: { orderBy: { vigenciaInicio: 'desc' } },
} satisfies Prisma.SkuCoworkingInclude;
type SkuComPrecos = Prisma.SkuCoworkingGetPayload<{ include: typeof INCLUDE }>;

const NAO_EXCLUIDOS = { deletedAt: null } as const;

const dia = (data: Date): string => data.toISOString().slice(0, 10);
const diaUtc = (data: string): Date => new Date(`${data}T00:00:00Z`);

/** Colunas exportáveis, iguais às do grid. */
export const SKU_EXPORT_DEFINITIONS: readonly ExportColumn<SkuCoworking, SkuExportColumn>[] = [
  { key: 'codigo', header: 'Código', value: (s) => s.codigo },
  { key: 'nome', header: 'Nome', value: (s) => s.nome, width: 3 },
  { key: 'categoria', header: 'Categoria', value: (s) => SKU_CATEGORIA_ROTULOS[s.categoria] },
  { key: 'unidade', header: 'Unidade', value: (s) => SKU_UNIDADE_ROTULOS[s.unidade] },
  {
    key: 'precoVigente',
    header: 'Preço vigente (R$)',
    type: 'currency',
    value: (s) => s.precoVigente ?? '',
  },
  { key: 'ativo', header: 'Status', value: (s) => (s.ativo ? 'Ativo' : 'Inativo') },
];

/** Resumo do SKU para quem mostra o SKU de um contrato (módulo gestao-profissionais). */
export interface ResumoSku {
  id: string;
  codigo: string;
  nome: string;
}

/**
 * Catálogo de SKUs do coworking (issue #169): cadastro, preço com vigência e consulta do preço
 * que vale numa data. Dono da entidade; os contratos de sala e as vendas usam este service.
 */
@Injectable()
export class SkusCoworkingService extends EntidadeLookupService<
  LookupQuery<'skus-coworking'>,
  Prisma.SkuCoworkingWhereInput,
  SkuComPrecos
> {
  protected readonly naoEncontrado = 'SKU não encontrado';
  protected readonly fonte: FonteLookup<Prisma.SkuCoworkingWhereInput, SkuComPrecos> = {
    findMany: (args) => this.txHost.tx.skuCoworking.findMany({ ...args, include: INCLUDE }),
    count: (args) => this.txHost.tx.skuCoworking.count(args),
    findFirst: (args) => this.txHost.tx.skuCoworking.findFirst({ ...args, include: INCLUDE }),
  };

  constructor(
    private readonly txHost: TransactionHost<PrismaAdapter>,
    private readonly exportService: ExportService,
    @Inject(forwardRef(() => ContratosSalaService))
    private readonly contratos: ContratosSalaService,
  ) {
    super();
  }

  async list(query: ListSkusCoworkingQuery): Promise<Page<SkuCoworking>> {
    const where = this.where(query);
    const orderBy = this.orderBy(query.sort);
    const hoje = hojeNaClinica();
    const page = await paginate(query, {
      findMany: (p) =>
        this.txHost.tx.skuCoworking.findMany({ where, orderBy, include: INCLUDE, ...p }),
      count: () => this.txHost.tx.skuCoworking.count({ where }),
    });
    return { ...page, data: page.data.map((sku) => this.toDto(sku, hoje)) };
  }

  async detalhe(id: string): Promise<SkuCoworkingDetalhe> {
    return this.toDetalhe(await this.findById(id));
  }

  async create(input: CreateSkuCoworkingInput): Promise<SkuCoworkingDetalhe> {
    await this.garantirCodigoLivre(input.codigo);
    const criado = await this.txHost.tx.skuCoworking.create({
      data: {
        codigo: input.codigo,
        nome: input.nome,
        categoria: input.categoria,
        unidade: input.unidade,
        descricao: input.descricao,
        precos: { create: { valor: input.valor, vigenciaInicio: diaUtc(input.vigenciaInicio) } },
      },
      include: INCLUDE,
    });
    return this.toDetalhe(criado);
  }

  async update(id: string, input: UpdateSkuCoworkingInput): Promise<SkuCoworkingDetalhe> {
    const atual = await this.findById(id);
    if (input.codigo !== atual.codigo) await this.garantirCodigoLivre(input.codigo, id);
    if (input.unidade !== atual.unidade && (await this.contratos.contarPorSku(id)) > 0) {
      throw new BusinessException(
        'SKU_UNIDADE_EM_USO',
        'Não é possível trocar a unidade: há contratos de sala usando este SKU.',
        { status: 409 },
      );
    }
    const alterado = await this.txHost.tx.skuCoworking.update({
      where: { id },
      data: {
        codigo: input.codigo,
        nome: input.nome,
        categoria: input.categoria,
        unidade: input.unidade,
        descricao: input.descricao,
        ativo: input.ativo,
      },
      include: INCLUDE,
    });
    return this.toDetalhe(alterado);
  }

  /** Exclusão lógica. Só sem contratos de sala usando o SKU (o histórico de vendas é snapshot). */
  async remove(id: string): Promise<SkuCoworkingDetalhe> {
    await this.findById(id);
    if ((await this.contratos.contarPorSku(id)) > 0) {
      throw new BusinessException(
        'SKU_EM_USO',
        'Não é possível excluir: há contratos de sala usando este SKU. Inative-o.',
        { status: 409 },
      );
    }
    const excluido = await this.txHost.tx.skuCoworking.update({
      where: { id },
      data: { deletedAt: new Date(), ativo: false },
      include: INCLUDE,
    });
    return this.toDetalhe(excluido);
  }

  /** Novo preço a partir de uma data. Uma data só pode ter um preço por SKU. */
  async adicionarPreco(id: string, input: CreateSkuPrecoInput): Promise<SkuPreco> {
    const sku = await this.findById(id);
    const vigenciaInicio = diaUtc(input.vigenciaInicio);
    const repetido = await this.txHost.tx.skuCoworkingPreco.findUnique({
      where: { skuId_vigenciaInicio: { skuId: id, vigenciaInicio } },
    });
    if (repetido) {
      throw new BusinessException(
        'SKU_PRECO_DUPLICADO',
        'Já existe um preço deste SKU começando nesta data.',
        {
          status: 409,
          details: [{ field: 'vigenciaInicio', message: 'Já existe um preço nesta data' }],
        },
      );
    }
    const criado = await this.txHost.tx.skuCoworkingPreco.create({
      data: { skuId: id, valor: input.valor, vigenciaInicio },
    });
    const todos = [...sku.precos, criado];
    return this.precosDto(todos, hojeNaClinica()).find((p) => p.id === criado.id) as SkuPreco;
  }

  /** Preço que vale na `data` (padrão: hoje). `valor` é `null` se nenhum já começou. */
  async precoVigente(id: string, data = hojeNaClinica()): Promise<PrecoVigente> {
    const sku = await this.findById(id);
    const vigente = precoNaData(
      sku.precos.map((p) => ({ ...p, vigenciaInicio: dia(p.vigenciaInicio) })),
      data,
    );
    return {
      skuId: sku.id,
      unidade: sku.unidade,
      valor: vigente ? vigente.valor.toNumber() : null,
      vigenciaInicio: vigente?.vigenciaInicio ?? null,
    };
  }

  /** Código, nome e unidade de vários SKUs de uma vez, sem filtrar excluídos (contratos antigos). */
  async resumos(ids: readonly string[]): Promise<Map<string, ResumoSku>> {
    if (ids.length === 0) return new Map();
    const skus = await this.txHost.tx.skuCoworking.findMany({
      where: { id: { in: [...ids] } },
      select: { id: true, codigo: true, nome: true },
    });
    return new Map(skus.map((s) => [s.id, s]));
  }

  /** SKUs com a categoria e a unidade, para o relatório (inclui os excluídos: têm histórico). */
  async paraRelatorio(): Promise<
    Map<
      string,
      {
        codigo: string;
        nome: string;
        categoria: SkuCoworking['categoria'];
        unidade: SkuCoworking['unidade'];
      }
    >
  > {
    const skus = await this.txHost.tx.skuCoworking.findMany({
      select: { id: true, codigo: true, nome: true, categoria: true, unidade: true },
    });
    return new Map(skus.map((s) => [s.id, s]));
  }

  /** Catálogo do PDV: SKUs ativos com o preço de hoje. */
  async vendaveis(query: {
    page: number;
    pageSize: number;
    search?: string;
  }): Promise<Page<{ id: string; nome: string; detalhe: string; valor: number }>> {
    const where: Prisma.SkuCoworkingWhereInput = {
      ...SELECIONAVEIS,
      ...searchWhere(query.search, ['codigo', 'nome']),
    };
    const hoje = hojeNaClinica();
    const page = await paginate(query, {
      findMany: (p) =>
        this.txHost.tx.skuCoworking.findMany({
          where,
          orderBy: [{ nome: 'asc' }, { id: 'asc' }],
          include: INCLUDE,
          ...p,
        }),
      count: () => this.txHost.tx.skuCoworking.count({ where }),
    });
    return {
      ...page,
      data: page.data.map((sku) => ({
        id: sku.id,
        nome: `${sku.codigo} · ${sku.nome}`,
        detalhe: `${SKU_CATEGORIA_ROTULOS[sku.categoria]} · ${SKU_UNIDADE_ROTULOS[sku.unidade]}`,
        valor: this.precoDe(sku, hoje) ?? 0,
      })),
    };
  }

  async export(query: ExportSkusCoworkingQuery): Promise<ExportFile> {
    const where = this.where(query);
    this.exportService.ensureWithinLimit(await this.txHost.tx.skuCoworking.count({ where }));
    const rows = await this.txHost.tx.skuCoworking.findMany({
      where,
      orderBy: this.orderBy(query.sort),
      include: INCLUDE,
    });
    const hoje = hojeNaClinica();
    return this.exportService.export({
      format: query.format,
      title: 'Catálogo do Coworking',
      filename: 'catalogo-coworking',
      columns: selectColumns(SKU_EXPORT_DEFINITIONS, query.columns),
      rows: rows.map((sku) => this.toDto(sku, hoje)),
    });
  }

  protected filtro(query: LookupQuery<'skus-coworking'>): Prisma.SkuCoworkingWhereInput {
    return {
      ...SELECIONAVEIS,
      ...(query.modalidade && { unidade: SKU_UNIDADE_DA_MODALIDADE[query.modalidade] }),
      ...searchWhere(query.search, ['codigo', 'nome']),
    };
  }

  protected toItem(sku: SkuComPrecos): LookupItem {
    return {
      id: sku.id,
      label: `${sku.codigo} · ${sku.nome}`,
      descricao: juntarDescricao(
        SKU_CATEGORIA_ROTULOS[sku.categoria],
        SKU_UNIDADE_ROTULOS[sku.unidade],
      ),
    };
  }

  private where(query: Pick<ListSkusCoworkingQuery, 'search' | 'status' | 'categoria'>) {
    return {
      ...NAO_EXCLUIDOS,
      ...(query.status && { ativo: query.status === 'ativo' }),
      ...(query.categoria && { categoria: query.categoria }),
      ...searchWhere(query.search, ['codigo', 'nome', 'descricao']),
    } satisfies Prisma.SkuCoworkingWhereInput;
  }

  private orderBy(
    sort: ListSkusCoworkingQuery['sort'],
  ): Prisma.SkuCoworkingOrderByWithRelationInput[] {
    return [{ [sort.field]: sort.direction }, { id: sort.direction }];
  }

  /** O código é único mesmo entre os excluídos (a tabela tem índice único). */
  private async garantirCodigoLivre(codigo: string, ignorarId?: string): Promise<void> {
    const existente = await this.txHost.tx.skuCoworking.findUnique({
      where: { codigo },
      select: { id: true },
    });
    if (existente && existente.id !== ignorarId) {
      throw new BusinessException('SKU_CODIGO_DUPLICADO', 'Já existe um SKU com este código.', {
        status: 409,
        details: [{ field: 'codigo', message: 'Já existe um SKU com este código' }],
      });
    }
  }

  private precoDe(sku: SkuComPrecos, hoje: string): number | null {
    const vigente = precoNaData(
      sku.precos.map((p) => ({ valor: p.valor, vigenciaInicio: dia(p.vigenciaInicio) })),
      hoje,
    );
    return vigente ? vigente.valor.toNumber() : null;
  }

  private precosDto(precos: SkuComPrecos['precos'], hoje: string): SkuPreco[] {
    const ordenados = [...precos].sort(
      (a, b) => b.vigenciaInicio.getTime() - a.vigenciaInicio.getTime(),
    );
    const vigente = precoNaData(
      ordenados.map((p) => ({ id: p.id, vigenciaInicio: dia(p.vigenciaInicio) })),
      hoje,
    );
    return ordenados.map((p, i) => {
      const proximo = ordenados[i - 1];
      const fim = proximo ? new Date(proximo.vigenciaInicio.getTime() - 86_400_000) : null;
      return {
        id: p.id,
        valor: p.valor.toNumber(),
        vigenciaInicio: dia(p.vigenciaInicio),
        vigenciaFim: fim ? dia(fim) : null,
        vigente: p.id === vigente?.id,
        createdAt: p.createdAt.toISOString(),
      };
    });
  }

  toDto(sku: SkuComPrecos, hoje = hojeNaClinica()): SkuCoworking {
    return {
      id: sku.id,
      codigo: sku.codigo,
      nome: sku.nome,
      categoria: sku.categoria,
      unidade: sku.unidade,
      descricao: sku.descricao,
      ativo: sku.ativo,
      precoVigente: this.precoDe(sku, hoje),
      createdAt: sku.createdAt.toISOString(),
      updatedAt: sku.updatedAt.toISOString(),
    };
  }

  private toDetalhe(sku: SkuComPrecos): SkuCoworkingDetalhe {
    const hoje = hojeNaClinica();
    return { ...this.toDto(sku, hoje), precos: this.precosDto(sku.precos, hoje) };
  }
}

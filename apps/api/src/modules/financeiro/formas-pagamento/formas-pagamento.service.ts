import { TransactionHost } from '@nestjs-cls/transactional';
import { Injectable } from '@nestjs/common';
import {
  FORMA_PAGAMENTO_CAMPOS_PROTEGIDOS,
  FORMA_PAGAMENTO_ROTULO_FINALIDADE,
  FORMA_PAGAMENTO_ROTULO_TIPO,
  FORMA_PAGAMENTO_SISTEMA_PROTEGIDA,
  type CreateFormaPagamentoInput,
  type ExportFormasPagamentoQuery,
  type FinalidadePagamento,
  type FormaPagamentoExportColumn,
  type FormaPagamentoTipo,
  type ListFormasPagamentoQuery,
  type LookupItem,
  type LookupQuery,
  type UpdateFormaPagamentoInput,
} from '@torres/shared';
import type {
  FinalidadePagamento as FinalidadePagamentoPrisma,
  FormaPagamento,
  Prisma,
  TipoFormaPagamento,
} from '../../../generated/prisma/client';
import { BusinessException } from '../../../common/errors/api.exception';
import { ExportService, selectColumns } from '../../../common/export/export.service';
import type { ExportColumn, ExportFile } from '../../../common/export/export.types';
import {
  EntidadeLookupService,
  SELECIONAVEIS,
  type FonteLookup,
} from '../../../common/lookups/lookup-query';
import { paginate, searchWhere, toOrderBy, type Page } from '../../../common/pagination/paginate';
import type { PrismaAdapter } from '../../../common/prisma/prisma-transaction';

const FINALIDADE: Readonly<Record<FinalidadePagamento, FinalidadePagamentoPrisma>> = {
  receber: 'RECEBER',
  pagar: 'PAGAR',
};

const TIPO: Readonly<Record<FormaPagamentoTipo, TipoFormaPagamento>> = {
  dinheiro: 'DINHEIRO',
  pix: 'PIX',
  boleto: 'BOLETO',
  cartao_credito: 'CARTAO_CREDITO',
  cartao_debito: 'CARTAO_DEBITO',
  convenio: 'CONVENIO',
  cortesia: 'CORTESIA',
  permuta: 'PERMUTA',
  pagamento: 'PAGAMENTO',
  voucher: 'VOUCHER',
};

const NAO_EXCLUIDAS = { deletedAt: null } as const;

const TIPOS_CARTAO: readonly TipoFormaPagamento[] = ['CARTAO_CREDITO', 'CARTAO_DEBITO'];

/** Colunas exportáveis, iguais às do grid. */
export const FORMA_PAGAMENTO_EXPORT_DEFINITIONS: readonly ExportColumn<
  FormaPagamento,
  FormaPagamentoExportColumn
>[] = [
  { key: 'nome', header: 'Nome', value: (f) => f.nome, width: 3 },
  {
    key: 'finalidade',
    header: 'Finalidade',
    value: (f) => FORMA_PAGAMENTO_ROTULO_FINALIDADE[f.finalidade],
  },
  { key: 'tipo', header: 'Tipo', value: (f) => FORMA_PAGAMENTO_ROTULO_TIPO[f.tipo] },
  {
    key: 'prazoRecebimentoDias',
    header: 'Prazo (dias)',
    type: 'number',
    value: (f) => f.prazoRecebimentoDias,
  },
  { key: 'maxParcelas', header: 'Max. Parcelas', type: 'number', value: (f) => f.maxParcelas },
  {
    key: 'taxaPercentual',
    header: 'Taxa (%)',
    type: 'number',
    value: (f) => Number(f.taxaPercentual),
  },
  { key: 'ativo', header: 'Status', value: (f) => (f.ativo ? 'Ativo' : 'Inativo') },
];

/** Forma de pagamento do Financeiro (Vendas, Caixas, Contas, Receita Profissionais). */
@Injectable()
export class FormasPagamentoService extends EntidadeLookupService<
  LookupQuery<'formas-pagamento'>,
  Prisma.FormaPagamentoWhereInput,
  FormaPagamento
> {
  protected readonly naoEncontrado = 'Forma de pagamento não encontrada';
  protected readonly fonte: FonteLookup<Prisma.FormaPagamentoWhereInput, FormaPagamento> = {
    findMany: (args) => this.txHost.tx.formaPagamento.findMany(args),
    count: (args) => this.txHost.tx.formaPagamento.count(args),
    findFirst: (args) => this.txHost.tx.formaPagamento.findFirst(args),
  };

  constructor(
    private readonly txHost: TransactionHost<PrismaAdapter>,
    private readonly exportService: ExportService,
  ) {
    super();
  }

  list(query: ListFormasPagamentoQuery): Promise<Page<FormaPagamento>> {
    const where = this.where(query);
    const orderBy = toOrderBy(query.sort);
    return paginate(query, {
      findMany: (page) => this.txHost.tx.formaPagamento.findMany({ where, orderBy, ...page }),
      count: () => this.txHost.tx.formaPagamento.count({ where }),
    });
  }

  create(input: CreateFormaPagamentoInput): Promise<FormaPagamento> {
    return this.txHost.tx.formaPagamento.create({
      data: { ...input, finalidade: FINALIDADE[input.finalidade], tipo: TIPO[input.tipo] },
    });
  }

  /** Também serve ao botão Ativar/Desativar da linha (`{ ativo }`). */
  async update(id: string, input: UpdateFormaPagamentoInput): Promise<FormaPagamento> {
    const atual = await this.findById(id);
    if (atual.sistema) this.garantirCamposLivres(atual, input);
    return this.txHost.tx.formaPagamento.update({ where: { id }, data: this.dados(input) });
  }

  /** Exclusão lógica: a forma pode estar em vendas e contas já lançadas. */
  async remove(id: string): Promise<FormaPagamento> {
    const atual = await this.findById(id);
    if (atual.sistema) {
      throw new BusinessException(
        FORMA_PAGAMENTO_SISTEMA_PROTEGIDA,
        `A forma de pagamento "${atual.nome}" é do sistema e não pode ser excluída. Desative-a, se necessário.`,
      );
    }
    return this.txHost.tx.formaPagamento.update({
      where: { id },
      data: { deletedAt: new Date() },
    });
  }

  async export(query: ExportFormasPagamentoQuery): Promise<ExportFile> {
    const where = this.where(query);
    this.exportService.ensureWithinLimit(await this.txHost.tx.formaPagamento.count({ where }));
    const rows = await this.txHost.tx.formaPagamento.findMany({
      where,
      orderBy: toOrderBy(query.sort),
    });
    return this.exportService.export({
      format: query.format,
      title: 'Formas de Pagamento',
      filename: 'formas-pagamento',
      columns: selectColumns(FORMA_PAGAMENTO_EXPORT_DEFINITIONS, query.columns),
      rows,
    });
  }

  private where(
    query: Pick<ListFormasPagamentoQuery, 'search' | 'status' | 'finalidade' | 'tipo'>,
  ): Prisma.FormaPagamentoWhereInput {
    return {
      ...NAO_EXCLUIDAS,
      ativo: query.status ? query.status === 'ativo' : undefined,
      finalidade: query.finalidade ? FINALIDADE[query.finalidade] : undefined,
      tipo: query.tipo ? TIPO[query.tipo] : undefined,
      ...searchWhere(query.search, ['nome']),
    };
  }

  /** Forma de sistema: aceita `ativo`, prazo, parcelas e taxa; nome, tipo e finalidade ficam como estão. */
  private garantirCamposLivres(atual: FormaPagamento, input: UpdateFormaPagamentoInput): void {
    const valoresAtuais: Record<(typeof FORMA_PAGAMENTO_CAMPOS_PROTEGIDOS)[number], unknown> = {
      nome: atual.nome,
      finalidade: atual.finalidade === 'PAGAR' ? 'pagar' : 'receber',
      tipo: atual.tipo.toLowerCase(),
      movimentaContaBancaria: atual.movimentaContaBancaria,
    };
    const alterados = FORMA_PAGAMENTO_CAMPOS_PROTEGIDOS.filter(
      (campo) => input[campo] !== undefined && input[campo] !== valoresAtuais[campo],
    );
    if (alterados.length > 0) {
      throw new BusinessException(
        FORMA_PAGAMENTO_SISTEMA_PROTEGIDA,
        `A forma de pagamento "${atual.nome}" é do sistema: só é possível ativá-la ou desativá-la.`,
        { details: alterados.map((field) => ({ field, message: 'Campo protegido' })) },
      );
    }
  }

  private dados(input: UpdateFormaPagamentoInput): Prisma.FormaPagamentoUncheckedUpdateInput {
    const { finalidade, tipo, ...resto } = input;
    return {
      ...resto,
      finalidade: finalidade ? FINALIDADE[finalidade] : undefined,
      tipo: tipo ? TIPO[tipo] : undefined,
    };
  }

  /**
   * Formas de recebimento sem cartão, em ordem alfabética (aba Pagamento do Atendimento Médico,
   * #38): o cartão se lança pela Agenda, que tem bandeira, NSU e parcelas.
   */
  async paraRecebimentoSemCartao(): Promise<LookupItem[]> {
    const formas = await this.txHost.tx.formaPagamento.findMany({
      where: { ...SELECIONAVEIS, finalidade: 'RECEBER', tipo: { notIn: [...TIPOS_CARTAO] } },
      orderBy: [{ nome: 'asc' }, { id: 'asc' }],
    });
    return formas.map((forma) => this.toItem(forma));
  }

  /** Id da forma "Voucher" (tipo de sistema, issue #388) ativa para recebimento; `null` se não houver. */
  async idDoVoucher(): Promise<string | null> {
    const forma = await this.txHost.tx.formaPagamento.findFirst({
      where: { ...SELECIONAVEIS, finalidade: 'RECEBER', tipo: 'VOUCHER' },
      orderBy: { createdAt: 'asc' },
      select: { id: true },
    });
    return forma?.id ?? null;
  }

  /** A forma é a de Voucher (permuta)? 404 se não existir. */
  async ehVoucher(id: string): Promise<boolean> {
    return (await this.findById(id)).tipo === 'VOUCHER';
  }

  /** A forma é de cartão (crédito ou débito)? 404 se não existir. */
  async ehCartao(id: string): Promise<boolean> {
    return TIPOS_CARTAO.includes((await this.findById(id)).tipo);
  }

  protected filtro(query: LookupQuery<'formas-pagamento'>): Prisma.FormaPagamentoWhereInput {
    return {
      ...SELECIONAVEIS,
      finalidade: query.finalidade ? FINALIDADE[query.finalidade] : undefined,
      tipo: query.convenios ? { in: ['CONVENIO', 'PERMUTA'] } : undefined,
      ...searchWhere(query.search, ['nome']),
    };
  }

  protected toItem(forma: FormaPagamento): LookupItem {
    return {
      id: forma.id,
      label: forma.nome,
      descricao: FORMA_PAGAMENTO_ROTULO_FINALIDADE[forma.finalidade],
    };
  }
}

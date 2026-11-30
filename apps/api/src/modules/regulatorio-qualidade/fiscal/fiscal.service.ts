import { Transactional, TransactionHost } from '@nestjs-cls/transactional';
import { Injectable } from '@nestjs/common';
import {
  CONFIGURACAO_FISCAL_PADRAO,
  NOTA_FISCAL_STATUS_ROTULOS,
  NOTA_FISCAL_TIPO_ROTULOS,
  type ConfiguracaoFiscal as ConfiguracaoFiscalDto,
  type ConfiguracaoFiscalInput,
  type ExportNotasFiscaisQuery,
  type ListNotasFiscaisQuery,
  type NotaFiscal as NotaFiscalDto,
  type NotaFiscalExportColumn,
} from '@torres/shared';
import { AuditService } from '../../../common/audit/audit.service';
import { ExportService, selectColumns } from '../../../common/export/export.service';
import type { ExportColumn, ExportFile } from '../../../common/export/export.types';
import { paginate, searchWhere, toOrderBy, type Page } from '../../../common/pagination/paginate';
import type { PrismaAdapter } from '../../../common/prisma/prisma-transaction';
import type { ConfiguracaoFiscal, NotaFiscal, Prisma } from '../../../generated/prisma/client';

const NAO_EXCLUIDAS = { deletedAt: null } as const;

/** "Buscar notas fiscais..." procura no cliente e na série; um número procura também no Número. */
const CAMPOS_BUSCA = ['clienteNome', 'serie'] as const;

export function toNotaDto(nota: NotaFiscal): NotaFiscalDto {
  return {
    id: nota.id,
    tipo: nota.tipo,
    numero: nota.numero,
    serie: nota.serie,
    clienteNome: nota.clienteNome,
    valorTotal: Number(nota.valorTotal),
    status: nota.status,
    dataEmissao: nota.dataEmissao ? nota.dataEmissao.toISOString() : null,
    createdAt: nota.createdAt.toISOString(),
    updatedAt: nota.updatedAt.toISOString(),
  };
}

/** O CSC Token nunca sai da API: só se há um definido. */
export function toConfiguracaoDto(config: ConfiguracaoFiscal): ConfiguracaoFiscalDto {
  return {
    ambiente: config.ambiente,
    regimeTributario: config.regimeTributario,
    inscricaoEstadual: config.inscricaoEstadual,
    inscricaoMunicipal: config.inscricaoMunicipal,
    codigoMunicipioIbge: config.codigoMunicipioIbge,
    cnaePrincipal: config.cnaePrincipal,
    serieNfe: config.serieNfe,
    proximoNumeroNfe: config.proximoNumeroNfe,
    serieNfse: config.serieNfse,
    proximoNumeroNfse: config.proximoNumeroNfse,
    cscId: config.cscId,
    cscTokenDefinido: Boolean(config.cscToken),
    updatedAt: config.updatedAt.toISOString(),
  };
}

/** Colunas exportáveis, iguais às do grid. */
export const NOTA_FISCAL_EXPORT_DEFINITIONS: readonly ExportColumn<
  NotaFiscalDto,
  NotaFiscalExportColumn
>[] = [
  { key: 'tipo', header: 'Tipo', value: (n) => NOTA_FISCAL_TIPO_ROTULOS[n.tipo] },
  { key: 'numero', header: 'Número', type: 'number', value: (n) => n.numero },
  { key: 'serie', header: 'Série', value: (n) => n.serie ?? '' },
  { key: 'clienteNome', header: 'Cliente', value: (n) => n.clienteNome ?? '', width: 3 },
  { key: 'valorTotal', header: 'Valor', type: 'currency', value: (n) => n.valorTotal },
  { key: 'status', header: 'Status', value: (n) => NOTA_FISCAL_STATUS_ROTULOS[n.status] },
  { key: 'dataEmissao', header: 'Data Emissão', type: 'datetime', value: (n) => n.dataEmissao },
];

/**
 * Tela Fiscal (`/fiscal`, issue #66): lista e exporta as notas fiscais e guarda a configuração
 * fiscal da empresa. A emissão de NFSe e NFe/NFCe fica para outra issue.
 */
@Injectable()
export class FiscalService {
  constructor(
    private readonly txHost: TransactionHost<PrismaAdapter>,
    private readonly exportService: ExportService,
    private readonly audit: AuditService,
  ) {}

  async listNotas(query: ListNotasFiscaisQuery): Promise<Page<NotaFiscalDto>> {
    const where = this.where(query);
    const orderBy = toOrderBy(query.sort);
    const page = await paginate(query, {
      findMany: (p) => this.txHost.tx.notaFiscal.findMany({ where, orderBy, ...p }),
      count: () => this.txHost.tx.notaFiscal.count({ where }),
    });
    return { ...page, data: page.data.map(toNotaDto) };
  }

  async exportNotas(query: ExportNotasFiscaisQuery): Promise<ExportFile> {
    const where = this.where(query);
    this.exportService.ensureWithinLimit(await this.txHost.tx.notaFiscal.count({ where }));
    const rows = await this.txHost.tx.notaFiscal.findMany({
      where,
      orderBy: toOrderBy(query.sort),
    });
    return this.exportService.export({
      format: query.format,
      title: 'Notas Fiscais',
      filename: 'notas-fiscais',
      columns: selectColumns(NOTA_FISCAL_EXPORT_DEFINITIONS, query.columns),
      rows: rows.map(toNotaDto),
    });
  }

  /** Sem configuração salva, devolve os padrões dos prints (nada é gravado no `GET`). */
  async obterConfiguracao(empresaId: string): Promise<ConfiguracaoFiscalDto> {
    const config = await this.txHost.tx.configuracaoFiscal.findUnique({ where: { empresaId } });
    return config ? toConfiguracaoDto(config) : { ...CONFIGURACAO_FISCAL_PADRAO, updatedAt: null };
  }

  /**
   * Cria ou altera a configuração da empresa. Sem `@Audit` (a rota não tem `:id`): grava o
   * `audit_log` aqui, com o `before` de verdade. O CSC Token só é trocado quando vem preenchido.
   */
  @Transactional()
  async salvarConfiguracao(
    empresaId: string,
    input: ConfiguracaoFiscalInput,
  ): Promise<ConfiguracaoFiscalDto> {
    const { cscToken, ...campos } = input;
    const antes = await this.txHost.tx.configuracaoFiscal.findUnique({ where: { empresaId } });
    const dados = { ...campos, ...(cscToken ? { cscToken } : {}) };
    const depois = await this.txHost.tx.configuracaoFiscal.upsert({
      where: { empresaId },
      create: { empresaId, ...dados },
      update: dados,
    });
    await this.audit.record({
      action: antes ? 'UPDATE' : 'CREATE',
      entity: 'ConfiguracaoFiscal',
      entityId: depois.id,
      before: antes,
      after: depois,
    });
    return toConfiguracaoDto(depois);
  }

  private where(
    query: Pick<ListNotasFiscaisQuery, 'search' | 'tipo' | 'status'>,
  ): Prisma.NotaFiscalWhereInput {
    const busca = searchWhere(query.search, CAMPOS_BUSCA);
    const numero = query.search && /^\d{1,9}$/.test(query.search) ? Number(query.search) : null;
    return {
      ...NAO_EXCLUIDAS,
      ...(query.tipo && { tipo: query.tipo }),
      ...(query.status && { status: query.status }),
      ...(busca && { OR: [...busca.OR, ...(numero === null ? [] : [{ numero }])] }),
    };
  }
}

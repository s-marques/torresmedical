import { TransactionHost } from '@nestjs-cls/transactional';
import { Injectable } from '@nestjs/common';
import {
  COLETA_RESIDUO_TIPO_ROTULOS,
  COLETA_RESIDUO_TIPOS,
  ROTULO_LOTE_STATUS,
  type FiltroRelatorio,
} from '@torres/shared';
import type { PrismaAdapter } from '../../../common/prisma/prisma-transaction';
import {
  definirRelatorio,
  type ColunaRelatorioDef,
  type ConsultaRelatorio,
  type ProvedorRelatorios,
  type ReportDefinition,
} from '../../../common/relatorios/relatorio.types';
import { LotesService } from '../../compras-estoque/lotes/lotes.service';
import { hojeNaClinica } from '../../comercial-atendimento/pacotes/pacotes.service';
import { ordenarEPaginar } from '../../comercial-atendimento/relatorios/relatorios-comercial';

export const SITUACAO_VENCIDO = 'Vencido';
export const SITUACAO_A_VENCER = 'A vencer';
export const SEM_TIPO = 'Tipo removido';
export const SEM_UNIDADE = 'Unidade removida';
export const SEM_FUNCIONARIO = 'Funcionário removido';

const DIA_MS = 86_400_000;

const FILTRO_UNIDADE: FiltroRelatorio = {
  tipo: 'entidade',
  parametro: 'unidadeId',
  rotulo: 'Unidade',
  entidade: 'unidades',
};

const FILTRO_FUNCIONARIO: FiltroRelatorio = {
  tipo: 'entidade',
  parametro: 'funcionarioId',
  rotulo: 'Funcionário',
  entidade: 'funcionarios',
};

const FILTRO_PRODUTO: FiltroRelatorio = {
  tipo: 'entidade',
  parametro: 'produtoId',
  rotulo: 'Produto',
  entidade: 'produtos',
};

const FILTRO_SITUACAO_LOTE: FiltroRelatorio = {
  tipo: 'select',
  parametro: 'situacao',
  rotulo: 'Situação',
  opcoes: Object.entries(ROTULO_LOTE_STATUS).map(([valor, rotulo]) => ({ valor, rotulo })),
};

const FILTRO_TIPO_RESIDUO: FiltroRelatorio = {
  tipo: 'select',
  parametro: 'tipoResiduo',
  rotulo: 'Tipo de resíduo',
  opcoes: COLETA_RESIDUO_TIPOS.map((valor) => ({
    valor,
    rotulo: COLETA_RESIDUO_TIPO_ROTULOS[valor],
  })),
};

export interface LinhaDocumentoAVencer {
  documento: string;
  unidade: string;
  numero: string | null;
  orgaoEmissor: string | null;
  vencimento: Date;
  diasParaVencer: number;
  situacao: string;
}

export interface LinhaTreinamentoPendente {
  funcionario: string;
  treinamento: string;
  vencimento: Date;
  diasParaVencer: number;
  situacao: string;
}

export interface LinhaRastreabilidadeLote {
  produto: string;
  sku: string | null;
  lote: string;
  cadastro: Date;
  vencimento: Date;
  quantidade: number;
  situacao: string;
}

export interface LinhaColetaResiduo {
  data: Date;
  tipoResiduo: string;
  empresaColetora: string | null;
  manifestoMtr: string | null;
  pesoKg: number | null;
  proximaColeta: Date | null;
  responsavel: string | null;
}

/** `AAAA-MM-DD` como data de calendário (UTC), para as colunas `@db.Date`. */
const diaUtc = (data: string): Date => new Date(`${data}T00:00:00Z`);
const diasEntre = (de: Date, ate: Date): number =>
  Math.round((ate.getTime() - de.getTime()) / DIA_MS);
const arredondar = (valor: number, casas = 2): number => {
  const fator = 10 ** casas;
  return Math.round(valor * fator) / fator;
};

const situacaoPorDias = (dias: number): string => (dias < 0 ? SITUACAO_VENCIDO : SITUACAO_A_VENCER);

const coluna = <T>(
  key: keyof T & string,
  header: string,
  extra: Partial<ColunaRelatorioDef<T>> = {},
): ColunaRelatorioDef<T> => ({
  key,
  header,
  value: (linha) => linha[key] as never,
  ordenavel: true,
  ...extra,
});

/** Filtro de datas `@db.Date` do período De/Até (inclusivo nas duas pontas). */
const noPeriodo = ({ periodo }: ConsultaRelatorio) => ({
  gte: diaUtc(periodo.de),
  lte: diaUtc(periodo.ate),
});

/**
 * Relatórios da tela Relatórios Regulatórios (`/regulatorio/relatorios`): REG-01 a REG-04.
 * O inventário só traz os nomes; as colunas, os filtros e as regras são inferências a confirmar
 * com o cliente (ver README, "Relatórios Regulatórios").
 */
@Injectable()
export class RelatoriosRegulatorio implements ProvedorRelatorios {
  readonly relatorios: readonly ReportDefinition[];

  constructor(
    private readonly txHost: TransactionHost<PrismaAdapter>,
    private readonly lotes: LotesService,
  ) {
    this.relatorios = [
      this.documentosAVencer(),
      this.treinamentosPendentes(),
      this.rastreabilidadeDeLote(),
      this.coletasDeResiduo(),
    ];
  }

  /**
   * REG-01: alvarás e licenças (exceto "não se aplica") que vencem no período. Vencido é o
   * vencimento antes de hoje.
   */
  async linhasDocumentos(
    consulta: ConsultaRelatorio,
    hoje = hojeNaClinica(),
  ): Promise<LinhaDocumentoAVencer[]> {
    const licencas = await this.txHost.tx.licenca.findMany({
      where: {
        deletedAt: null,
        naoSeAplica: false,
        dataVencimento: noPeriodo(consulta),
        ...(consulta.filtros.unidadeId ? { unidadeId: consulta.filtros.unidadeId } : {}),
      },
      include: {
        unidade: { select: { nome: true } },
        tipoLicenca: { select: { nome: true } },
      },
    });
    return licencas.flatMap((l) => {
      if (!l.dataVencimento) return [];
      const dias = diasEntre(diaUtc(hoje), l.dataVencimento);
      return [
        {
          documento: l.tipoLicenca?.nome ?? SEM_TIPO,
          unidade: l.unidade?.nome ?? SEM_UNIDADE,
          numero: l.numeroDocumento,
          orgaoEmissor: l.orgaoEmissor,
          vencimento: l.dataVencimento,
          diasParaVencer: dias,
          situacao: situacaoPorDias(dias),
        },
      ];
    });
  }

  /**
   * REG-02: treinamentos com vencimento no período, vencidos ou a vencer. Treinamento sem
   * vencimento não tem como ficar pendente e fica de fora.
   */
  async linhasTreinamentos(
    consulta: ConsultaRelatorio,
    hoje = hojeNaClinica(),
  ): Promise<LinhaTreinamentoPendente[]> {
    const treinamentos = await this.txHost.tx.treinamento.findMany({
      where: {
        deletedAt: null,
        funcionario: { deletedAt: null },
        dataVencimento: noPeriodo(consulta),
        ...(consulta.filtros.funcionarioId
          ? { funcionarioId: consulta.filtros.funcionarioId }
          : {}),
      },
      include: {
        funcionario: { select: { nome: true } },
        tipoTreinamento: { select: { nome: true } },
      },
    });
    return treinamentos.flatMap((t) => {
      if (!t.dataVencimento) return [];
      const dias = diasEntre(diaUtc(hoje), t.dataVencimento);
      return [
        {
          funcionario: t.funcionario?.nome ?? SEM_FUNCIONARIO,
          treinamento: t.tipoTreinamento?.nome ?? SEM_TIPO,
          vencimento: t.dataVencimento,
          diasParaVencer: dias,
          situacao: situacaoPorDias(dias),
        },
      ];
    });
  }

  /**
   * REG-03: lotes cadastrados no período, com a validade e a situação. O lote não guarda compra,
   * baixa nem movimentação de origem, então não há histórico de movimentação.
   */
  async linhasLotes(
    { intervalo, filtros }: ConsultaRelatorio,
    agora = new Date(),
  ): Promise<LinhaRastreabilidadeLote[]> {
    const lotes = await this.lotes.paraRelatorio(intervalo, filtros.produtoId, agora);
    return lotes
      .filter((l) => !filtros.situacao || l.status === filtros.situacao)
      .map((l) => ({
        produto: l.produtoNome,
        sku: l.produtoSku ?? null,
        lote: l.numero,
        cadastro: new Date(l.createdAt),
        vencimento: diaUtc(l.dataVencimento),
        quantidade: Number(l.quantidade),
        situacao: ROTULO_LOTE_STATUS[l.status],
      }));
  }

  private whereColetas(consulta: ConsultaRelatorio) {
    return {
      deletedAt: null,
      dataColeta: noPeriodo(consulta),
      ...(consulta.filtros.tipoResiduo
        ? { tipoResiduo: consulta.filtros.tipoResiduo as (typeof COLETA_RESIDUO_TIPOS)[number] }
        : {}),
    };
  }

  /** REG-04: coletas de resíduo com a data da coleta no período. */
  async linhasColetas(consulta: ConsultaRelatorio): Promise<LinhaColetaResiduo[]> {
    const coletas = await this.txHost.tx.coletaResiduo.findMany({
      where: this.whereColetas(consulta),
    });
    return coletas.map((c) => ({
      data: c.dataColeta,
      tipoResiduo: COLETA_RESIDUO_TIPO_ROTULOS[c.tipoResiduo],
      empresaColetora: c.empresaColetora,
      manifestoMtr: c.manifestoMtr,
      pesoKg: c.pesoKg ? c.pesoKg.toNumber() : null,
      proximaColeta: c.proximaColeta,
      responsavel: c.responsavel,
    }));
  }

  private documentosAVencer(): ReportDefinition {
    return definirRelatorio<LinhaDocumentoAVencer>({
      id: 'REG-01',
      nome: 'Documentos a Vencer',
      permissao: 'regulatorio-qualidade.alvaras-licencas.ver',
      colunas: [
        coluna('documento', 'Documento', { width: 3 }),
        coluna('unidade', 'Unidade', { width: 2 }),
        coluna('numero', 'Número'),
        coluna('orgaoEmissor', 'Órgão emissor', { width: 2 }),
        coluna('vencimento', 'Vencimento', { type: 'date' }),
        coluna('diasParaVencer', 'Dias para vencer', { type: 'number' }),
        coluna('situacao', 'Situação'),
      ],
      ordenacaoPadrao: 'vencimento:asc',
      filtros: [FILTRO_UNIDADE],
      buscar: async (c, p) => ordenarEPaginar(await this.linhasDocumentos(c), c.sort, p),
      contar: async (c) => (await this.linhasDocumentos(c)).length,
    });
  }

  private treinamentosPendentes(): ReportDefinition {
    return definirRelatorio<LinhaTreinamentoPendente>({
      id: 'REG-02',
      nome: 'Treinamentos Pendentes',
      permissao: 'regulatorio-qualidade.treinamentos.ver',
      colunas: [
        coluna('funcionario', 'Funcionário', { width: 3 }),
        coluna('treinamento', 'Treinamento', { width: 3 }),
        coluna('vencimento', 'Vencimento', { type: 'date' }),
        coluna('diasParaVencer', 'Dias para vencer', { type: 'number' }),
        coluna('situacao', 'Situação'),
      ],
      ordenacaoPadrao: 'vencimento:asc',
      filtros: [FILTRO_FUNCIONARIO],
      buscar: async (c, p) => ordenarEPaginar(await this.linhasTreinamentos(c), c.sort, p),
      contar: async (c) => (await this.linhasTreinamentos(c)).length,
    });
  }

  private rastreabilidadeDeLote(): ReportDefinition {
    return definirRelatorio<LinhaRastreabilidadeLote>({
      id: 'REG-03',
      nome: 'Rastreabilidade de Lote',
      permissao: 'compras-estoque.lotes-validade.ver',
      colunas: [
        coluna('produto', 'Produto', { width: 3 }),
        coluna('sku', 'SKU'),
        coluna('lote', 'Lote'),
        coluna('cadastro', 'Cadastro', { type: 'date' }),
        coluna('vencimento', 'Vencimento', { type: 'date' }),
        coluna('quantidade', 'Quantidade', { type: 'number' }),
        coluna('situacao', 'Situação'),
      ],
      ordenacaoPadrao: 'cadastro:desc',
      filtros: [FILTRO_PRODUTO, FILTRO_SITUACAO_LOTE],
      buscar: async (c, p) => ordenarEPaginar(await this.linhasLotes(c), c.sort, p),
      contar: async (c) => (await this.linhasLotes(c)).length,
    });
  }

  private coletasDeResiduo(): ReportDefinition {
    return definirRelatorio<LinhaColetaResiduo>({
      id: 'REG-04',
      nome: 'Coletas de Resíduo',
      permissao: 'regulatorio-qualidade.coleta-residuos.ver',
      colunas: [
        coluna('data', 'Data da coleta', { type: 'date' }),
        coluna('tipoResiduo', 'Tipo de resíduo', { width: 2 }),
        coluna('empresaColetora', 'Empresa coletora', { width: 2 }),
        coluna('manifestoMtr', 'Manifesto (MTR)'),
        coluna('pesoKg', 'Peso (kg)', { type: 'number' }),
        coluna('proximaColeta', 'Próxima coleta', { type: 'date' }),
        coluna('responsavel', 'Responsável', { width: 2 }),
      ],
      ordenacaoPadrao: 'data:desc',
      filtros: [FILTRO_TIPO_RESIDUO],
      buscar: async (c, p) => ordenarEPaginar(await this.linhasColetas(c), c.sort, p),
      contar: (c) => this.txHost.tx.coletaResiduo.count({ where: this.whereColetas(c) }),
      totais: async (c) => {
        const { _sum } = await this.txHost.tx.coletaResiduo.aggregate({
          where: this.whereColetas(c),
          _sum: { pesoKg: true },
        });
        return { pesoKg: arredondar(_sum.pesoKg?.toNumber() ?? 0) };
      },
    });
  }
}

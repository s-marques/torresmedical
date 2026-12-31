import { TransactionHost } from '@nestjs-cls/transactional';
import { forwardRef, Inject, Injectable } from '@nestjs/common';
import {
  CONTRATO_MODALIDADE_ROTULOS,
  calcularProximoReajuste,
  descreverDiaContrato,
  descreverValorContrato,
  mensagemObrigatoria,
  skuAtendeModalidade,
  SKU_UNIDADE_ROTULOS,
  valorTotalMensal,
  type ContratoExportColumn,
  type ItemBusca,
  type ContratoSala as ContratoSalaDto,
  type CancelarContratoSalaInput,
  type CreateContratoSalaInput,
  type EncerrarContratoSalaInput,
  type ExportContratosSalaQuery,
  type ListContratosSalaQuery,
  type UpdateContratoSalaInput,
} from '@torres/shared';
import { CancelamentosService } from '../../../common/cancelamentos/cancelamentos.service';
import { EscopoDadosService } from '../../../common/auth/escopo-dados.service';
import { isUuid } from '../../../common/auth/tokens';
import { BusinessException } from '../../../common/errors/api.exception';
import { ErrorCode } from '../../../common/errors/error-codes';
import { ExportService, selectColumns } from '../../../common/export/export.service';
import type { ExportColumn, ExportFile } from '../../../common/export/export.types';
import { paginate, toOrderBy, type Page } from '../../../common/pagination/paginate';
import type { PrismaAdapter } from '../../../common/prisma/prisma-transaction';
import { ArquivosService } from '../../../common/storage/arquivos.service';
import type { ContratoSalaStatus, Prisma } from '../../../generated/prisma/client';
import { PacientesService } from '../../comercial-atendimento/pacientes/pacientes.service';
import { SkusCoworkingService } from '../../compras-estoque/skus-coworking/skus-coworking.service';
import { ContasReceberService } from '../../financeiro/contas-receber/contas-receber.service';
import { FormasPagamentoService } from '../../financeiro/formas-pagamento/formas-pagamento.service';
import { ProfissionaisService } from '../profissionais/profissionais.service';
import { AcessoProfissionalService } from '../profissionais/acesso-profissional.service';
import { competenciaAtual } from './competencia-cobranca';
import type { SalaEmUsoVerificador } from './sala-em-uso';

const NAO_EXCLUIDOS = { deletedAt: null } as const;
/** Quantos dígitos cabem no `numero` (int4) sem estourar. */
const NUMERO_CONTRATO_MAX_DIGITOS = 9;

const INCLUDE = {
  sala: { select: { nome: true, numero: true } },
  profissional: { select: { nome: true } },
  dias: { orderBy: { diaSemana: 'asc' } },
} satisfies Prisma.ContratoSalaInclude;

type ContratoComRelacoes = Prisma.ContratoSalaGetPayload<{ include: typeof INCLUDE }>;

/** Nomes que vêm de outros módulos, já resolvidos para a página. */
interface Nomes {
  skus: ReadonlyMap<string, { codigo: string; nome: string }>;
  pacientes: ReadonlyMap<string, string>;
  formas: ReadonlyMap<string, string>;
  pdfs: ReadonlyMap<string, string>;
}

const REMOVIDO = 'Cadastro removido';

const diaDoContrato = (dias: ContratoSalaDto['dias']) => dias.map(descreverDiaContrato).join(', ');

/** Colunas exportáveis, iguais às da tabela. */
export const CONTRATO_EXPORT_DEFINITIONS: readonly ExportColumn<
  ContratoSalaDto,
  ContratoExportColumn
>[] = [
  { key: 'sala', header: 'Sala', value: (c) => c.salaNome, width: 2 },
  { key: 'locatario', header: 'Locatário', value: (c) => c.locatarioNome, width: 3 },
  {
    key: 'modalidade',
    header: 'Tipo',
    value: (c) => CONTRATO_MODALIDADE_ROTULOS[c.modalidade],
    width: 2,
  },
  { key: 'dias', header: 'Dias', value: (c) => diaDoContrato(c.dias), width: 4 },
  { key: 'valor', header: 'Valor', value: (c) => descreverValorContrato(c), width: 2 },
  {
    key: 'vigencia',
    header: 'Vigência',
    value: (c) => (c.dataFim ? `${c.dataInicio} a ${c.dataFim}` : `${c.dataInicio} em diante`),
    width: 3,
  },
  { key: 'status', header: 'Status', value: (c) => c.status.toLowerCase() },
];

const diaISO = (data: Date) => data.toISOString().slice(0, 10);
const paraData = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

/** Mês seguinte a uma competência `AAAA-MM`. */
function proximoMes(competencia: string): string {
  const [ano = 0, mes = 1] = competencia.split('-').map(Number);
  return new Date(Date.UTC(ano, mes, 1)).toISOString().slice(0, 7);
}

/** Horas entre dois horários `HH:MM` do mesmo dia (0 se a saída não passa da entrada). */
function duracaoEmHoras(entrada: string, saida: string): number {
  const minutos = (hora: string) => {
    const [h = 0, m = 0] = hora.split(':').map(Number);
    return h * 60 + m;
  };
  return Math.max(0, minutos(saida) - minutos(entrada)) / 60;
}

/**
 * Contratos de aluguel de sala (aba Contratos da tela Salas). Também é o verificador da regra
 * "sala com contrato não pode ser excluída".
 */
@Injectable()
export class ContratosSalaService implements SalaEmUsoVerificador {
  constructor(
    private readonly txHost: TransactionHost<PrismaAdapter>,
    private readonly profissionais: ProfissionaisService,
    private readonly pacientes: PacientesService,
    private readonly formasPagamento: FormasPagamentoService,
    private readonly arquivos: ArquivosService,
    private readonly exportService: ExportService,
    private readonly contasReceber: ContasReceberService,
    private readonly escopo: EscopoDadosService,
    private readonly acesso: AcessoProfissionalService,
    private readonly cancelamentos: CancelamentosService,
    @Inject(forwardRef(() => SkusCoworkingService))
    private readonly skus: SkusCoworkingService,
  ) {}

  /**
   * Quantidade e receita dos contratos de sala por SKU nas competências `AAAA-MM` de `de` a `ate`
   * (issue #169). A receita é o das contas a receber geradas. A quantidade depende da modalidade:
   * Mensal = 1 mês por cobrança; Por Turno = os turnos contratados por cobrança; Hora Avulsa = as
   * horas lançadas em "Horas Utilizadas" no período. `skuId` nulo = contrato anterior ao catálogo.
   */
  async receitaPorSku(
    de: string,
    ate: string,
  ): Promise<Array<{ skuId: string | null; quantidade: number; receita: number }>> {
    const cobrancas = await this.contasReceber.somarPorContrato(de, ate);
    if (cobrancas.length === 0) return [];
    const contratos = await this.txHost.tx.contratoSala.findMany({
      where: { id: { in: cobrancas.map((c) => c.contratoSalaId) } },
      select: { id: true, skuId: true, modalidade: true, quantidadeMensal: true },
    });
    const dados = new Map(contratos.map((c) => [c.id, c]));
    const idsHora = contratos.filter((c) => c.modalidade === 'HORA').map((c) => c.id);
    const horas = idsHora.length
      ? await this.txHost.tx.contratoSalaHora.findMany({
          where: {
            contratoId: { in: idsHora },
            data: { gte: paraData(`${de}-01`), lt: paraData(`${proximoMes(ate)}-01`) },
          },
          select: { contratoId: true, entrada: true, saida: true },
        })
      : [];
    const horasPorContrato = new Map<string, number>();
    for (const h of horas) {
      horasPorContrato.set(
        h.contratoId,
        (horasPorContrato.get(h.contratoId) ?? 0) + duracaoEmHoras(h.entrada, h.saida),
      );
    }

    const porSku = new Map<string | null, { quantidade: number; receita: number }>();
    for (const cobranca of cobrancas) {
      const contrato = dados.get(cobranca.contratoSalaId);
      if (!contrato) continue;
      const quantidade =
        contrato.modalidade === 'HORA'
          ? (horasPorContrato.get(contrato.id) ?? 0)
          : contrato.modalidade === 'TURNO'
            ? cobranca.contas * Number(contrato.quantidadeMensal ?? 1)
            : cobranca.contas;
      const total = porSku.get(contrato.skuId) ?? { quantidade: 0, receita: 0 };
      total.quantidade += quantidade;
      total.receita += cobranca.valor;
      porSku.set(contrato.skuId, total);
    }
    return [...porSku].map(([skuId, total]) => ({ skuId, ...total }));
  }

  /** Contratos (não excluídos) que usam o SKU: trava a exclusão e a troca de unidade do SKU. */
  contarPorSku(skuId: string): Promise<number> {
    return this.txHost.tx.contratoSala.count({ where: { skuId, ...NAO_EXCLUIDOS } });
  }

  async emUso(ids: readonly string[]): Promise<ReadonlySet<string>> {
    const contratos = await this.txHost.tx.contratoSala.findMany({
      where: { salaId: { in: [...ids] }, ...NAO_EXCLUIDOS },
      select: { salaId: true },
      distinct: ['salaId'],
    });
    return new Set(contratos.map((c) => c.salaId));
  }

  /** Contratos que aguardam a assinatura do profissional (Painel "Hoje", #170). */
  contarAguardandoAssinatura(): Promise<number> {
    return this.txHost.tx.contratoSala.count({
      where: { ...NAO_EXCLUIDOS, status: 'AGUARDANDO_ASSINATURA' },
    });
  }

  async list(query: ListContratosSalaQuery): Promise<Page<ContratoSalaDto>> {
    const where = this.where(query);
    const page = await paginate(query, {
      findMany: (p) =>
        this.txHost.tx.contratoSala.findMany({
          where,
          orderBy: toOrderBy(query.sort),
          include: INCLUDE,
          ...p,
        }),
      count: () => this.txHost.tx.contratoSala.count({ where }),
    });
    const [nomes, semCobranca] = await Promise.all([
      this.resolverNomes(page.data),
      this.semCobrancaIds(page.data),
    ]);
    return { ...page, data: page.data.map((c) => this.toDto(c, nomes, semCobranca)) };
  }

  /**
   * Busca global do ⌘K (issue #159): nº do contrato ou dados do locatário (nome, CPF, telefone,
   * CRM). Aplica o escopo: perfil restrito só vê contratos dos seus profissionais.
   */
  async buscaGlobal(termo: string, limite: number): Promise<ItemBusca[]> {
    const digitos = termo.replaceAll(/\D/g, '');
    const [profissionalIds, pacienteIds] = await Promise.all([
      this.profissionais.idsPorBusca(termo),
      this.pacientes.idsPorBusca(termo),
    ]);
    const contratos = await this.txHost.tx.contratoSala.findMany({
      where: {
        ...NAO_EXCLUIDOS,
        sala: { deletedAt: null },
        profissionalId: this.escopo.filtroProfissional(),
        OR: [
          ...(digitos.length > 0 && digitos.length <= NUMERO_CONTRATO_MAX_DIGITOS
            ? [{ numero: Number(digitos) }]
            : []),
          { profissionalId: { in: profissionalIds } },
          { pacienteId: { in: pacienteIds } },
        ],
      },
      orderBy: [{ numero: 'desc' }],
      take: limite,
      include: INCLUDE,
    });
    const [nomes, semCobranca] = await Promise.all([
      this.resolverNomes(contratos),
      this.semCobrancaIds(contratos),
    ]);
    return contratos.map((c) => {
      const dto = this.toDto(c, nomes, semCobranca);
      return {
        id: dto.id,
        titulo: `Contrato nº ${dto.numero}`,
        descricao: `${dto.locatarioNome} · ${dto.salaNome}`,
        rota: `/salas?search=${dto.numero}`,
      };
    });
  }

  /**
   * Contratos ativos com vigência em algum dia de `[de, ate]` (`AAAA-MM-DD`), das salas não
   * excluídas. Base do Mapa de Ocupação, do Dashboard e dos locatários dos cards.
   */
  async ativosNoPeriodo(
    de: string,
    ate: string,
    salaIds?: readonly string[],
  ): Promise<ContratoSalaDto[]> {
    const contratos = await this.txHost.tx.contratoSala.findMany({
      where: {
        ...NAO_EXCLUIDOS,
        status: 'ATIVO',
        sala: { deletedAt: null },
        salaId: salaIds ? { in: [...salaIds] } : undefined,
        dataInicio: { lte: paraData(ate) },
        OR: [{ dataFim: null }, { dataFim: { gte: paraData(de) } }],
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      include: INCLUDE,
    });
    const [nomes, semCobranca] = await Promise.all([
      this.resolverNomes(contratos),
      this.semCobrancaIds(contratos),
    ]);
    return contratos.map((c) => this.toDto(c, nomes, semCobranca));
  }

  /**
   * Profissionais com contrato ativo, vigente em `dia` (`AAAA-MM-DD`), que permite indicação de
   * pacientes. Só eles entram em encaminhamentos (issue #146). Não aplica o escopo: quem chama
   * já aplicou o seu.
   */
  async profissionaisQuePermitemIndicacao(dia: string): Promise<ReadonlySet<string>> {
    const contratos = await this.txHost.tx.contratoSala.findMany({
      where: {
        ...NAO_EXCLUIDOS,
        status: 'ATIVO',
        permiteIndicacao: true,
        profissionalId: { not: null },
        sala: { deletedAt: null },
        dataInicio: { lte: paraData(dia) },
        OR: [{ dataFim: null }, { dataFim: { gte: paraData(dia) } }],
      },
      select: { profissionalId: true },
      distinct: ['profissionalId'],
    });
    return new Set(contratos.flatMap((c) => (c.profissionalId ? [c.profissionalId] : [])));
  }

  /**
   * Contratos (ativos, encerrados e cancelados) do profissional, para o detalhe do cadastro
   * (issue #140). Somente leitura; vale o escopo de dados do usuário.
   */
  async listarDoProfissional(profissionalId: string): Promise<ContratoSalaDto[]> {
    await this.profissionais.garantirExiste(profissionalId);
    this.escopo.garantirProfissional(profissionalId);
    const contratos = await this.txHost.tx.contratoSala.findMany({
      where: { ...NAO_EXCLUIDOS, sala: { deletedAt: null }, profissionalId },
      orderBy: [{ status: 'asc' }, { dataInicio: 'desc' }, { id: 'asc' }],
      include: INCLUDE,
    });
    const [nomes, semCobranca] = await Promise.all([
      this.resolverNomes(contratos),
      this.semCobrancaIds(contratos),
    ]);
    return contratos.map((c) => this.toDto(c, nomes, semCobranca));
  }

  async findById(id: string): Promise<ContratoSalaDto> {
    const contrato = await this.buscar(id);
    const [nomes, semCobranca] = await Promise.all([
      this.resolverNomes([contrato]),
      this.semCobrancaIds([contrato]),
    ]);
    return this.toDto(contrato, nomes, semCobranca);
  }

  async create(input: CreateContratoSalaInput): Promise<ContratoSalaDto> {
    if (!input.skuId) this.invalido('skuId', mensagemObrigatoria('SKU'));
    await this.validar(input, null);
    const criado = await this.txHost.tx.contratoSala.create({
      data: {
        ...this.dados(input),
        // Contrato de profissional pode nascer aguardando assinatura (issue #142).
        status: input.aguardandoAssinatura ? 'AGUARDANDO_ASSINATURA' : 'ATIVO',
        dias: { create: input.dias },
      },
      include: INCLUDE,
    });
    return this.toDto(
      criado,
      await this.resolverNomes([criado]),
      await this.semCobrancaIds([criado]),
    );
  }

  async update(id: string, input: UpdateContratoSalaInput): Promise<ContratoSalaDto> {
    const atual = await this.buscar(id);
    await this.validar(input, atual.skuId);
    const alterado = await this.txHost.tx.contratoSala.update({
      where: { id },
      data: { ...this.dados(input), dias: { deleteMany: {}, create: input.dias } },
      include: INCLUDE,
    });
    return this.toDto(
      alterado,
      await this.resolverNomes([alterado]),
      await this.semCobrancaIds([alterado]),
    );
  }

  /** Grava (ou remove, com `null`) o PDF do contrato, já enviado em `/api/arquivos`. */
  async definirPdf(id: string, arquivoId: string | null): Promise<ContratoSalaDto> {
    const atual = await this.buscar(id);
    if (arquivoId && arquivoId !== atual.pdfArquivoId) {
      if (!(await this.arquivos.vincular(arquivoId, 'contrato-sala'))) {
        throw new BusinessException('ARQUIVO_USO_INVALIDO', 'Arquivo inválido para este campo', {
          status: 400,
          details: [{ field: 'arquivoId', message: 'O arquivo enviado não é do tipo esperado' }],
        });
      }
    }
    const alterado = await this.txHost.tx.contratoSala.update({
      where: { id },
      data: { pdfArquivoId: arquivoId },
      include: INCLUDE,
    });
    return this.toDto(
      alterado,
      await this.resolverNomes([alterado]),
      await this.semCobrancaIds([alterado]),
    );
  }

  /** Término natural: o contrato ativo passa a "encerrado" na data informada. */
  encerrar(id: string, input: EncerrarContratoSalaInput): Promise<ContratoSalaDto> {
    return this.fechar(id, 'ENCERRADO', input.data, input.observacao);
  }

  /** Rescisão: o contrato ativo passa a "cancelado" na data informada, com o motivo. */
  cancelar(id: string, input: CancelarContratoSalaInput): Promise<ContratoSalaDto> {
    return this.fechar(id, 'CANCELADO', input.data, input.observacao ?? null, input.motivoId);
  }

  /**
   * Só contrato ativo muda de status. As parcelas pendentes com vencimento depois da data são
   * canceladas em Contas a Receber (módulo financeiro), pelos ids gravados em
   * `ContratoSalaCobranca` ao gerar cada cobrança.
   */
  private async fechar(
    id: string,
    status: ContratoSalaStatus,
    data: string,
    observacao: string | null,
    motivoId?: string,
  ): Promise<ContratoSalaDto> {
    const contrato = await this.buscar(id);
    if (contrato.status !== 'ATIVO') {
      throw new BusinessException(
        'CONTRATO_NAO_ATIVO',
        'Só é possível encerrar ou cancelar um contrato ativo.',
        { status: 409 },
      );
    }
    // Rescisão: o motivo da lista é obrigatório e o histórico guarda quem, quando e por quê (#162).
    const cancelamento =
      status === 'CANCELADO' && motivoId
        ? await this.cancelamentos.registrar({
            tipo: 'CONTRATO',
            entidade: 'ContratoSala',
            entidadeId: id,
            motivoId,
            observacao,
            profissionalId: contrato.profissionalId,
          })
        : null;
    const alterado = await this.txHost.tx.contratoSala.update({
      where: { id },
      data: {
        status,
        encerradoEm: paraData(data),
        motivoEncerramento: observacao ?? cancelamento?.motivo ?? null,
      },
      include: INCLUDE,
    });
    const cobrancas = await this.txHost.tx.contratoSalaCobranca.findMany({
      where: { contratoSalaId: id, contaReceberId: { not: null } },
      select: { contaReceberId: true },
    });
    const contaReceberIds = cobrancas
      .map((c) => c.contaReceberId)
      .filter((v): v is string => v !== null);
    await this.contasReceber.cancelarPendentesComVencimentoApos(contaReceberIds, data);
    // Sem outro contrato com acesso, o usuário do profissional é desativado (issue #156).
    if (alterado.profissionalId) await this.acesso.avaliar(alterado.profissionalId);
    return this.toDto(
      alterado,
      await this.resolverNomes([alterado]),
      await this.semCobrancaIds([alterado]),
    );
  }

  /** Exclusão lógica: cobranças e o histórico continuam apontando para o contrato. */
  async remove(id: string): Promise<ContratoSalaDto> {
    await this.buscar(id);
    const excluido = await this.txHost.tx.contratoSala.update({
      where: { id },
      data: { deletedAt: new Date() },
      include: INCLUDE,
    });
    return this.toDto(
      excluido,
      await this.resolverNomes([excluido]),
      await this.semCobrancaIds([excluido]),
    );
  }

  async export(query: ExportContratosSalaQuery): Promise<ExportFile> {
    const where = this.where(query);
    this.exportService.ensureWithinLimit(await this.txHost.tx.contratoSala.count({ where }));
    const rows = await this.txHost.tx.contratoSala.findMany({
      where,
      orderBy: toOrderBy(query.sort),
      include: INCLUDE,
    });
    const [nomes, semCobranca] = await Promise.all([
      this.resolverNomes(rows),
      this.semCobrancaIds(rows),
    ]);
    return this.exportService.export({
      format: query.format,
      title: 'Contratos de salas',
      filename: 'contratos-salas',
      columns: selectColumns(CONTRATO_EXPORT_DEFINITIONS, query.columns),
      rows: rows.map((c) => this.toDto(c, nomes, semCobranca)),
    });
  }

  private where(query: Pick<ListContratosSalaQuery, 'status' | 'salaId'>) {
    return {
      ...NAO_EXCLUIDOS,
      sala: { deletedAt: null },
      status: query.status,
      salaId: query.salaId,
      // Usuário restrito vê só os contratos dos seus profissionais (issue #153).
      profissionalId: this.escopo.filtroProfissional(),
    } satisfies Prisma.ContratoSalaWhereInput;
  }

  private async buscar(id: string): Promise<ContratoComRelacoes> {
    const contrato = isUuid(id)
      ? await this.txHost.tx.contratoSala.findFirst({
          where: { id, ...NAO_EXCLUIDOS },
          include: INCLUDE,
        })
      : null;
    if (!contrato) {
      throw new BusinessException(ErrorCode.NOT_FOUND, 'Contrato não encontrado', { status: 404 });
    }
    this.escopo.garantirProfissional(contrato.profissionalId);
    return contrato;
  }

  /** Sala, locatário e forma de pagamento precisam existir (os dois últimos são de outros módulos). */
  private async validar(input: CreateContratoSalaInput, skuAtualId: string | null): Promise<void> {
    // Usuário restrito só contrata para um profissional seu (issue #153).
    this.escopo.garantirProfissional(
      input.locatarioTipo === 'PROFISSIONAL' ? input.locatarioId : null,
    );
    const sala = await this.txHost.tx.sala.count({ where: { id: input.salaId, ...NAO_EXCLUIDOS } });
    if (sala === 0) this.invalido('salaId', 'Sala inválida');
    try {
      if (input.locatarioTipo === 'PROFISSIONAL') {
        await this.profissionais.garantirExiste(input.locatarioId);
      } else {
        await this.pacientes.findLookupById(input.locatarioId);
      }
    } catch (erro) {
      if (erro instanceof BusinessException && erro.getStatus() === 404) {
        this.invalido('locatarioId', 'Locatário inválido');
      }
      throw erro;
    }
    if (input.skuId) await this.validarSku(input, skuAtualId);
    if (input.aguardandoAssinatura && input.locatarioTipo !== 'PROFISSIONAL') {
      this.invalido('aguardandoAssinatura', 'Só o contrato de profissional aguarda assinatura');
    }
    if (input.formaPagamentoId) {
      try {
        await this.formasPagamento.findLookupById(input.formaPagamentoId);
      } catch (erro) {
        if (erro instanceof BusinessException && erro.getStatus() === 404) {
          this.invalido('formaPagamentoId', 'Forma de pagamento inválida');
        }
        throw erro;
      }
    }
  }

  /**
   * O SKU precisa existir, estar ativo (o contrato que já o usa pode mantê-lo inativo) e ter a
   * unidade da modalidade: Mensal → mês, Por Turno → período, Hora Avulsa → hora (issue #169).
   */
  private async validarSku(
    input: CreateContratoSalaInput,
    skuAtualId: string | null,
  ): Promise<void> {
    if (!input.skuId) return;
    let sku;
    try {
      sku = await this.skus.findById(input.skuId);
    } catch (erro) {
      if (erro instanceof BusinessException && erro.getStatus() === 404) {
        this.invalido('skuId', 'SKU inválido');
      }
      throw erro;
    }
    if (!sku.ativo && sku.id !== skuAtualId) this.invalido('skuId', 'O SKU está inativo');
    if (!skuAtendeModalidade(sku.unidade, input.modalidade)) {
      this.invalido(
        'skuId',
        `A unidade do SKU (${SKU_UNIDADE_ROTULOS[sku.unidade]}) não atende a modalidade do contrato`,
      );
    }
  }

  private invalido(field: string, message: string): never {
    throw new BusinessException('CONTRATO_INVALIDO', message, {
      status: 400,
      details: [{ field, message }],
    });
  }

  private dados(input: CreateContratoSalaInput) {
    const profissional = input.locatarioTipo === 'PROFISSIONAL';
    // Próxima data: data-base (padrão: o início do contrato) + periodicidade (issue #168).
    const proximoReajusteEm = calcularProximoReajuste(
      input.dataBaseReajuste ?? input.dataInicio,
      input.periodicidadeMeses,
      input.indiceReajuste,
    );
    return {
      salaId: input.salaId,
      // Na edição, SKU vazio (contrato anterior ao catálogo) mantém o que já está gravado.
      skuId: input.skuId ?? undefined,
      modalidade: input.modalidade,
      locatarioTipo: input.locatarioTipo,
      profissionalId: profissional ? input.locatarioId : null,
      pacienteId: profissional ? null : input.locatarioId,
      especialidade: input.especialidade,
      valorUnitario: input.valorUnitario,
      quantidadeMensal: input.modalidade === 'MENSAL' ? null : input.quantidadeMensal,
      permuta: input.permuta,
      // Vouchers só valem na permuta (#388).
      vouchersMensais: input.permuta ? input.vouchersMensais : null,
      valorVoucher: input.permuta ? input.valorVoucher : null,
      vouchersAnteriores: input.permuta ? input.vouchersAnteriores : 0,
      tipoReceita: input.tipoReceita,
      diaVencimento: input.diaVencimento,
      formaPagamentoId: input.formaPagamentoId,
      indiceReajuste: input.indiceReajuste,
      periodicidadeMeses: input.periodicidadeMeses,
      dataBaseReajuste: input.dataBaseReajuste ? paraData(input.dataBaseReajuste) : null,
      proximoReajusteEm: proximoReajusteEm ? paraData(proximoReajusteEm) : null,
      dataInicio: paraData(input.dataInicio),
      dataFim: input.dataFim ? paraData(input.dataFim) : null,
      permiteIndicacao: input.permiteIndicacao,
      participaEventos: input.participaEventos,
      observacoes: input.observacoes,
    } satisfies Prisma.ContratoSalaUncheckedCreateWithoutDiasInput;
  }

  /** Nomes de pacientes, formas de pagamento e PDFs da página (dos módulos donos, sem tabela direta). */
  private async resolverNomes(contratos: readonly ContratoComRelacoes[]): Promise<Nomes> {
    const unicos = (ids: Array<string | null>) => [...new Set(ids.filter((id) => id !== null))];
    const resolver = async (
      ids: string[],
      buscar: (id: string) => Promise<string>,
    ): Promise<Map<string, string>> =>
      new Map(
        await Promise.all(
          ids.map(async (id): Promise<[string, string]> => {
            try {
              return [id, await buscar(id)];
            } catch (erro) {
              if (erro instanceof BusinessException && erro.getStatus() === 404) {
                return [id, REMOVIDO];
              }
              throw erro;
            }
          }),
        ),
      );
    const [skus, pacientes, formas, pdfs] = await Promise.all([
      this.skus.resumos(unicos(contratos.map((c) => c.skuId))),
      resolver(
        unicos(contratos.map((c) => c.pacienteId)),
        async (id) => (await this.pacientes.findLookupById(id)).label,
      ),
      resolver(
        unicos(contratos.map((c) => c.formaPagamentoId)),
        async (id) => (await this.formasPagamento.findLookupById(id)).label,
      ),
      resolver(
        unicos(contratos.map((c) => c.pdfArquivoId)),
        async (id) => (await this.arquivos.findById(id)).nomeOriginal,
      ),
    ]);
    return { skus, pacientes, formas, pdfs };
  }

  /**
   * Contratos Por Turno, ativos e sem permuta, sem cobrança registrada (`ContratoSalaCobranca`)
   * no mês atual: só eles mostram o aviso "Contrato sem cobrança" (Mensal vai por "Gerar
   * Cobranças do Mês" e Hora Avulsa pelo modal "Horas Utilizadas").
   */
  private async semCobrancaIds(
    contratos: readonly ContratoComRelacoes[],
  ): Promise<ReadonlySet<string>> {
    const elegiveis = contratos.filter(
      (c) => c.status === 'ATIVO' && !c.permuta && c.modalidade === 'TURNO',
    );
    if (elegiveis.length === 0) return new Set();
    const competencia = competenciaAtual();
    const cobrancas = await this.txHost.tx.contratoSalaCobranca.findMany({
      where: { contratoSalaId: { in: elegiveis.map((c) => c.id) }, competencia },
      select: { contratoSalaId: true },
    });
    const cobrados = new Set(cobrancas.map((c) => c.contratoSalaId));
    return new Set(elegiveis.filter((c) => !cobrados.has(c.id)).map((c) => c.id));
  }

  private toDto(
    contrato: ContratoComRelacoes,
    nomes: Nomes,
    semCobranca: ReadonlySet<string>,
  ): ContratoSalaDto {
    const profissional = contrato.locatarioTipo === 'PROFISSIONAL';
    const locatarioId = (profissional ? contrato.profissionalId : contrato.pacienteId) ?? '';
    const valorUnitario = Number(contrato.valorUnitario);
    const quantidadeMensal =
      contrato.quantidadeMensal === null ? null : Number(contrato.quantidadeMensal);
    return {
      id: contrato.id,
      numero: contrato.numero,
      modalidade: contrato.modalidade,
      salaId: contrato.salaId,
      salaNome: contrato.sala.nome,
      salaNumero: contrato.sala.numero,
      skuId: contrato.skuId,
      skuCodigo: contrato.skuId ? (nomes.skus.get(contrato.skuId)?.codigo ?? null) : null,
      skuNome: contrato.skuId ? (nomes.skus.get(contrato.skuId)?.nome ?? null) : null,
      locatarioTipo: contrato.locatarioTipo,
      locatarioId,
      locatarioNome: profissional
        ? (contrato.profissional?.nome ?? REMOVIDO)
        : (nomes.pacientes.get(locatarioId) ?? REMOVIDO),
      especialidade: contrato.especialidade,
      valorUnitario,
      quantidadeMensal,
      valorTotalMensal: valorTotalMensal(contrato.modalidade, valorUnitario, quantidadeMensal),
      permuta: contrato.permuta,
      vouchersMensais: contrato.vouchersMensais,
      valorVoucher: contrato.valorVoucher === null ? null : Number(contrato.valorVoucher),
      vouchersAnteriores: contrato.vouchersAnteriores,
      tipoReceita: contrato.tipoReceita,
      diaVencimento: contrato.diaVencimento,
      formaPagamentoId: contrato.formaPagamentoId,
      formaPagamentoNome: contrato.formaPagamentoId
        ? (nomes.formas.get(contrato.formaPagamentoId) ?? null)
        : null,
      indiceReajuste: contrato.indiceReajuste,
      periodicidadeMeses: contrato.periodicidadeMeses,
      dataBaseReajuste: diaISO(contrato.dataBaseReajuste ?? contrato.dataInicio),
      proximoReajusteEm: contrato.proximoReajusteEm ? diaISO(contrato.proximoReajusteEm) : null,
      dataInicio: diaISO(contrato.dataInicio),
      dataFim: contrato.dataFim ? diaISO(contrato.dataFim) : null,
      dias: contrato.dias.map(({ diaSemana, inicio, fim }) => ({ diaSemana, inicio, fim })),
      permiteIndicacao: contrato.permiteIndicacao,
      participaEventos: contrato.participaEventos,
      observacoes: contrato.observacoes,
      status: contrato.status,
      assinadoEm: contrato.assinadoEm ? diaISO(contrato.assinadoEm) : null,
      semCobrancaNoMes: semCobranca.has(contrato.id),
      encerradoEm: contrato.encerradoEm ? diaISO(contrato.encerradoEm) : null,
      motivoEncerramento: contrato.motivoEncerramento,
      pdfArquivoId: contrato.pdfArquivoId,
      pdfNome: contrato.pdfArquivoId ? (nomes.pdfs.get(contrato.pdfArquivoId) ?? null) : null,
      createdAt: contrato.createdAt.toISOString(),
      updatedAt: contrato.updatedAt.toISOString(),
    };
  }
}

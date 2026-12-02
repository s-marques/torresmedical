import { TransactionHost } from '@nestjs-cls/transactional';
import { Injectable } from '@nestjs/common';
import {
  PACOTE_ROTULO_STATUS,
  somarItensPacote,
  statusExibicaoPacote,
  type CatalogoPacoteItem,
  type CatalogoPacoteQuery,
  type ExportPacotesQuery,
  type ListPacotesQuery,
  type Pacote,
  type PacoteExportColumn,
  type PacoteInput,
  type PacoteAgendamentoOpcao,
  type PacoteItem,
  type RegistrarUsoPacoteInput,
} from '@torres/shared';
import type { Prisma } from '../../../generated/prisma/client';
import { AuditService } from '../../../common/audit/audit.service';
import { EscopoDadosService } from '../../../common/auth/escopo-dados.service';
import { BusinessException } from '../../../common/errors/api.exception';
import { ErrorCode } from '../../../common/errors/error-codes';
import { ExportService, selectColumns } from '../../../common/export/export.service';
import type { ExportColumn, ExportFile } from '../../../common/export/export.types';
import { EXPORT_TIME_ZONE } from '../../../common/export/export-values';
import { paginate, type Page } from '../../../common/pagination/paginate';
import type { PrismaAdapter } from '../../../common/prisma/prisma-transaction';
import { ProdutosService } from '../../compras-estoque/produtos/produtos.service';
import { ProfissionaisService } from '../../gestao-profissionais/profissionais/profissionais.service';
import { PacientesService } from '../pacientes/pacientes.service';

const INCLUDE = {
  paciente: { select: { nome: true } },
  profissional: { select: { nome: true } },
  itens: { orderBy: { posicao: 'asc' } },
  usos: {
    orderBy: [{ dataUso: 'desc' }, { id: 'desc' }],
    include: {
      profissional: { select: { nome: true } },
      agendamento: {
        select: { id: true, numero: true, inicio: true, profissional: { select: { nome: true } } },
      },
    },
  },
} satisfies Prisma.PacoteInclude;
type PacoteCompleto = Prisma.PacoteGetPayload<{ include: typeof INCLUDE }>;

const NAO_EXCLUIDOS = { deletedAt: null } as const;
const ENTITY_AUDITORIA = 'Pacote';

/** Hoje (`AAAA-MM-DD`) no fuso da clínica, para decidir se o pacote está vencido. */
export function hojeNaClinica(agora = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: EXPORT_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(agora);
}

const paraData = (valor: string | null): Date | null =>
  valor ? new Date(`${valor}T00:00:00Z`) : null;
const deData = (valor: Date | null): string | null => valor?.toISOString().slice(0, 10) ?? null;

/** Os usos abatem os itens na ordem em que foram cadastrados (o modal de uso não escolhe item). */
function distribuirUsos(itens: readonly { quantidade: number }[], sessoesUsadas: number): number[] {
  let restante = sessoesUsadas;
  return itens.map((item) => {
    const usadas = Math.min(item.quantidade, restante);
    restante -= usadas;
    return usadas;
  });
}

export function toPacote(p: PacoteCompleto, hoje = hojeNaClinica()): Pacote {
  const saldo = p.sessoesTotal - p.sessoesUsadas;
  const dataVencimento = deData(p.dataVencimento);
  const usadasPorItem = distribuirUsos(p.itens, p.sessoesUsadas);
  return {
    id: p.id,
    pacienteId: p.pacienteId,
    cliente: p.paciente.nome,
    nome: p.nome,
    descricao: p.descricao,
    valorTotal: p.valorTotal.toString(),
    dataInicio: deData(p.dataInicio),
    dataVencimento,
    profissionalId: p.profissionalId,
    profissional: p.profissional?.nome ?? null,
    observacoes: p.observacoes,
    sessoesTotal: p.sessoesTotal,
    sessoesUsadas: p.sessoesUsadas,
    saldo,
    status: statusExibicaoPacote({ gravado: p.status, saldo, dataVencimento }, hoje),
    itens: p.itens.map((i, indice): PacoteItem => ({
      id: i.id,
      produtoId: i.produtoId,
      descricao: i.descricao,
      quantidade: i.quantidade,
      valorUnitario: i.valorUnitario.toString(),
      usadas: usadasPorItem[indice] ?? 0,
    })),
    usos: p.usos.map((u) => ({
      id: u.id,
      profissionalId: u.profissionalId,
      profissional: u.profissional.nome,
      quantidade: u.quantidade,
      observacoes: u.observacoes,
      data: u.dataUso.toISOString(),
      agendamentoId: u.agendamentoId,
      agendamento: u.agendamento && {
        id: u.agendamento.id,
        numero: u.agendamento.numero,
        inicio: u.agendamento.inicio.toISOString(),
        profissional: u.agendamento.profissional.nome,
      },
      pacoteItemId: u.pacoteItemId,
    })),
  };
}

/** Colunas exportáveis, iguais às do grid. */
export const PACOTE_EXPORT_DEFINITIONS: readonly ExportColumn<Pacote, PacoteExportColumn>[] = [
  { key: 'cliente', header: 'Cliente', value: (p) => p.cliente, width: 3 },
  { key: 'nome', header: 'Pacote', value: (p) => p.nome, width: 3 },
  { key: 'sessoes', header: 'Sessões', type: 'number', value: (p) => p.sessoesTotal },
  { key: 'saldo', header: 'Saldo', type: 'number', value: (p) => p.saldo },
  { key: 'valor', header: 'Valor', type: 'currency', value: (p) => p.valorTotal },
  { key: 'vencimento', header: 'Vencimento', type: 'date', value: (p) => p.dataVencimento },
  { key: 'status', header: 'Status', value: (p) => PACOTE_ROTULO_STATUS[p.status] },
];

/** Pacotes de sessões do Comercial/Atendimento (tela `/pacotes`). */
@Injectable()
export class PacotesService {
  constructor(
    private readonly txHost: TransactionHost<PrismaAdapter>,
    private readonly exportService: ExportService,
    private readonly pacientes: PacientesService,
    private readonly profissionais: ProfissionaisService,
    private readonly produtos: ProdutosService,
    private readonly audit: AuditService,
    private readonly escopo: EscopoDadosService,
  ) {}

  async list(query: ListPacotesQuery): Promise<Page<Pacote>> {
    const where = this.where(query);
    const orderBy = this.orderBy(query.sort);
    const hoje = hojeNaClinica();
    const page = await paginate(query, {
      findMany: (p) => this.txHost.tx.pacote.findMany({ where, orderBy, include: INCLUDE, ...p }),
      count: () => this.txHost.tx.pacote.count({ where }),
    });
    return { ...page, data: page.data.map((p) => toPacote(p, hoje)) };
  }

  async findById(id: string): Promise<Pacote> {
    return toPacote(await this.buscar(id));
  }

  async create(input: PacoteInput): Promise<Pacote> {
    await this.validarReferencias(input);
    const itens = await this.montarItens(input);
    const criado = await this.txHost.tx.pacote.create({
      data: {
        ...this.dados(input, itens),
        itens: { create: itens },
      },
      include: INCLUDE,
    });
    return toPacote(criado);
  }

  /** Substitui os itens. O total de sessões não pode ficar abaixo das já usadas. */
  async update(id: string, input: PacoteInput): Promise<Pacote> {
    const atual = await this.buscar(id);
    await this.validarReferencias(input);
    const itens = await this.montarItens(input);
    const dados = this.dados(input, itens);
    if (dados.sessoesTotal < atual.sessoesUsadas) {
      throw new BusinessException(
        ErrorCode.BUSINESS_RULE,
        `O pacote já tem ${atual.sessoesUsadas} sessão(ões) usada(s): o total de sessões dos itens não pode ser menor.`,
      );
    }
    const atualizado = await this.txHost.tx.pacote.update({
      where: { id },
      data: { ...dados, itens: { deleteMany: {}, create: itens } },
      include: INCLUDE,
    });
    return toPacote(atualizado);
  }

  /** Exclusão lógica: histórico comercial. */
  async remove(id: string): Promise<Pacote> {
    await this.buscar(id);
    const excluido = await this.txHost.tx.pacote.update({
      where: { id },
      data: { deletedAt: new Date() },
      include: INCLUDE,
    });
    return toPacote(excluido);
  }

  /**
   * Modal "Registrar Uso de Sessão": baixa a quantidade do saldo do pacote. Com `agendamentoId`, o
   * uso fica ligado ao agendamento de origem (do mesmo paciente, uma baixa por agendamento).
   */
  async registrarUso(id: string, input: RegistrarUsoPacoteInput): Promise<Pacote> {
    const pacote = await this.buscar(id);
    this.garantirUsavel(pacote, input.quantidade);
    await this.profissionais.garantirExiste(input.profissionalId);
    if (input.agendamentoId) await this.validarAgendamentoDoUso(pacote, input.agendamentoId);
    if (input.pacoteItemId) this.validarItemDoUso(pacote, input.pacoteItemId);
    return this.gravarUso(pacote, input);
  }

  /**
   * Baixa automática ao atender (#291): agendamento ligado a pacote que vira `ATENDIDO` consome
   * uma sessão. Idempotente (um uso por agendamento). Sem saldo, o atendimento segue sem baixa e
   * o retorno `false` permite avisar. Grava o `audit_log` do pacote, pois roda dentro da
   * requisição de outro recurso.
   */
  async baixarPorAgendamento(agendamento: {
    id: string;
    pacoteId: string | null;
    profissionalId: string;
    inicio: Date;
  }): Promise<boolean> {
    if (!agendamento.pacoteId) return false;
    const jaBaixado = await this.txHost.tx.pacoteUso.findFirst({
      where: { agendamentoId: agendamento.id },
      select: { id: true },
    });
    if (jaBaixado) return true;
    const pacote = await this.txHost.tx.pacote.findFirst({
      where: { id: agendamento.pacoteId, ...NAO_EXCLUIDOS },
      include: INCLUDE,
    });
    if (pacote?.status !== 'ATIVO' || pacote.sessoesUsadas >= pacote.sessoesTotal) return false;
    const depois = await this.gravarUso(pacote, {
      profissionalId: agendamento.profissionalId,
      quantidade: 1,
      observacoes: null,
      agendamentoId: agendamento.id,
      pacoteItemId: null,
      dataUso: null,
    });
    await this.audit.record({
      action: 'UPDATE',
      entity: ENTITY_AUDITORIA,
      entityId: pacote.id,
      before: toPacote(pacote),
      after: depois,
    });
    return true;
  }

  /** Desfaz a baixa automática quando o atendimento deixa de estar `ATENDIDO`. */
  async estornarPorAgendamento(agendamentoId: string): Promise<void> {
    const uso = await this.txHost.tx.pacoteUso.findFirst({ where: { agendamentoId } });
    if (!uso) return;
    const antes = await this.buscar(uso.pacoteId);
    const depois = await this.removerUso(uso.pacoteId, uso.id);
    await this.audit.record({
      action: 'UPDATE',
      entity: ENTITY_AUDITORIA,
      entityId: uso.pacoteId,
      before: toPacote(antes),
      after: depois,
    });
  }

  /** Agendamentos do paciente do pacote que ainda não deram baixa, para o modal de uso. */
  async agendamentosParaUso(id: string): Promise<PacoteAgendamentoOpcao[]> {
    const pacote = await this.buscar(id);
    const agendamentos = await this.txHost.tx.agendamento.findMany({
      where: {
        pacienteId: pacote.pacienteId,
        deletedAt: null,
        status: { notIn: ['CANCELADO', 'REAGENDAR', 'FALTOU'] },
        profissionalId: this.escopo.filtroProfissional(),
        OR: [{ pacoteId: id }, { pacoteId: null }],
        pacoteUsos: { none: {} },
      },
      orderBy: [{ inicio: 'desc' }, { numero: 'desc' }],
      take: 50,
      include: { profissional: { select: { nome: true } } },
    });
    return agendamentos.map((a) => ({
      id: a.id,
      numero: a.numero,
      inicio: a.inicio.toISOString(),
      profissionalId: a.profissionalId,
      profissional: a.profissional.nome,
      status: a.status,
    }));
  }

  private garantirUsavel(pacote: PacoteCompleto, quantidade: number): void {
    if (pacote.status === 'CANCELADO') {
      throw new BusinessException(
        ErrorCode.BUSINESS_RULE,
        'Não é possível usar sessão de um pacote cancelado.',
      );
    }
    const saldo = pacote.sessoesTotal - pacote.sessoesUsadas;
    if (quantidade > saldo) {
      throw new BusinessException(
        ErrorCode.BUSINESS_RULE,
        `O pacote tem apenas ${saldo} sessão(ões) de saldo.`,
      );
    }
  }

  /** Agendamento existe, é do paciente do pacote, não é de outro pacote e ainda não deu baixa. */
  private async validarAgendamentoDoUso(
    pacote: PacoteCompleto,
    agendamentoId: string,
  ): Promise<void> {
    const agendamento = await this.txHost.tx.agendamento.findFirst({
      where: { id: agendamentoId, deletedAt: null },
      select: { pacienteId: true, pacoteId: true, profissionalId: true },
    });
    if (!agendamento) {
      throw new BusinessException(ErrorCode.NOT_FOUND, 'Agendamento não encontrado', {
        status: 404,
      });
    }
    this.escopo.garantirProfissional(agendamento.profissionalId);
    if (agendamento.pacienteId !== pacote.pacienteId) {
      throw new BusinessException(
        ErrorCode.BUSINESS_RULE,
        'O agendamento não é do paciente do pacote.',
      );
    }
    if (agendamento.pacoteId && agendamento.pacoteId !== pacote.id) {
      throw new BusinessException(
        ErrorCode.BUSINESS_RULE,
        'O agendamento está ligado a outro pacote.',
      );
    }
    const jaBaixado = await this.txHost.tx.pacoteUso.findFirst({
      where: { agendamentoId },
      select: { id: true },
    });
    if (jaBaixado) {
      throw new BusinessException(
        'PACOTE_AGENDAMENTO_JA_BAIXADO',
        'Este agendamento já deu baixa em uma sessão de pacote.',
      );
    }
  }

  private validarItemDoUso(pacote: PacoteCompleto, pacoteItemId: string): void {
    if (!pacote.itens.some((i) => i.id === pacoteItemId)) {
      throw new BusinessException(ErrorCode.BUSINESS_RULE, 'O item não pertence ao pacote.');
    }
  }

  /** Cria o uso e soma ao saldo usado. Sempre dentro da transação da requisição. */
  private async gravarUso(pacote: PacoteCompleto, input: RegistrarUsoPacoteInput): Promise<Pacote> {
    await this.txHost.tx.pacoteUso.create({
      data: {
        pacoteId: pacote.id,
        profissionalId: input.profissionalId,
        quantidade: input.quantidade,
        observacoes: input.observacoes,
        agendamentoId: input.agendamentoId,
        pacoteItemId: input.pacoteItemId,
        ...(input.dataUso && { dataUso: new Date(input.dataUso) }),
      },
    });
    const atualizado = await this.txHost.tx.pacote.update({
      where: { id: pacote.id },
      data: { sessoesUsadas: { increment: input.quantidade } },
      include: INCLUDE,
    });
    // Duas requisições ao mesmo tempo: a transação do @Audit desfaz a que passar do total.
    if (atualizado.sessoesUsadas > atualizado.sessoesTotal) {
      throw new BusinessException(ErrorCode.BUSINESS_RULE, 'O pacote não tem saldo suficiente.');
    }
    return toPacote(atualizado);
  }

  /** Remove um uso do histórico (botão X) e devolve a quantidade ao saldo. */
  async removerUso(id: string, usoId: string): Promise<Pacote> {
    await this.buscar(id);
    const uso = await this.txHost.tx.pacoteUso.findFirst({ where: { id: usoId, pacoteId: id } });
    if (!uso) {
      throw new BusinessException(ErrorCode.NOT_FOUND, 'Uso de sessão não encontrado', {
        status: 404,
      });
    }
    await this.txHost.tx.pacoteUso.delete({ where: { id: usoId } });
    const atualizado = await this.txHost.tx.pacote.update({
      where: { id },
      data: { sessoesUsadas: { decrement: uso.quantidade } },
      include: INCLUDE,
    });
    return toPacote(atualizado);
  }

  async export(query: ExportPacotesQuery): Promise<ExportFile> {
    const where = this.where(query);
    this.exportService.ensureWithinLimit(await this.txHost.tx.pacote.count({ where }));
    const rows = await this.txHost.tx.pacote.findMany({
      where,
      orderBy: this.orderBy(query.sort),
      include: INCLUDE,
    });
    const hoje = hojeNaClinica();
    return this.exportService.export({
      format: query.format,
      title: 'Pacotes de Sessões',
      filename: 'pacotes',
      columns: selectColumns(PACOTE_EXPORT_DEFINITIONS, query.columns),
      rows: rows.map((p) => toPacote(p, hoje)),
    });
  }

  /** Produtos e procedimentos ativos para a busca do modal, com o preço de venda. */
  async catalogo(query: CatalogoPacoteQuery): Promise<Page<CatalogoPacoteItem>> {
    const r = await this.produtos.vendaveis(query);
    return {
      ...r,
      data: r.data.map((p) => ({
        id: p.id,
        nome: p.nome,
        categoria: p.categoria,
        valor: p.precoVenda,
      })),
    };
  }

  private async buscar(id: string): Promise<PacoteCompleto> {
    const pacote = await this.txHost.tx.pacote.findFirst({
      where: { id, ...NAO_EXCLUIDOS },
      include: INCLUDE,
    });
    if (!pacote) {
      throw new BusinessException(ErrorCode.NOT_FOUND, 'Pacote não encontrado', { status: 404 });
    }
    return pacote;
  }

  private async validarReferencias(input: PacoteInput): Promise<void> {
    await this.pacientes.findLookupById(input.pacienteId);
    if (input.profissionalId) await this.profissionais.garantirExiste(input.profissionalId);
  }

  /** Nome e preço unitário vêm sempre do cadastro do produto, nunca do front. */
  private async montarItens(
    input: PacoteInput,
  ): Promise<Prisma.PacoteItemUncheckedCreateWithoutPacoteInput[]> {
    const itens: Prisma.PacoteItemUncheckedCreateWithoutPacoteInput[] = [];
    for (const [posicao, item] of input.itens.entries()) {
      const produto = await this.produtos.findById(item.produtoId);
      itens.push({
        produtoId: produto.id,
        descricao: produto.nome,
        quantidade: item.quantidade,
        valorUnitario: produto.precoVenda,
        posicao,
      });
    }
    return itens;
  }

  private dados(
    input: PacoteInput,
    itens: readonly Prisma.PacoteItemUncheckedCreateWithoutPacoteInput[],
  ) {
    const soma = somarItensPacote(
      itens.map((i) => ({ quantidade: i.quantidade, valorUnitario: Number(i.valorUnitario) })),
    );
    return {
      pacienteId: input.pacienteId,
      nome: input.nome,
      descricao: input.descricao,
      valorTotal: input.valorTotal ?? soma,
      dataInicio: paraData(input.dataInicio),
      dataVencimento: paraData(input.dataVencimento),
      profissionalId: input.profissionalId,
      observacoes: input.observacoes,
      sessoesTotal: itens.reduce((total, i) => total + i.quantidade, 0),
    };
  }

  /**
   * Chips: Cancelado é gravado; Finalizado (saldo zerado) e Vencido (passou a data, com saldo)
   * são calculados; Ativo é o restante.
   */
  private where(query: Pick<ListPacotesQuery, 'search' | 'status'>): Prisma.PacoteWhereInput {
    const { sessoesTotal } = this.txHost.tx.pacote.fields;
    const hoje = new Date(`${hojeNaClinica()}T00:00:00Z`);
    const comSaldo: Prisma.PacoteWhereInput = { sessoesUsadas: { lt: sessoesTotal } };
    const porStatus: Record<NonNullable<ListPacotesQuery['status']>, Prisma.PacoteWhereInput> = {
      cancelado: { status: 'CANCELADO' },
      finalizado: { status: 'ATIVO', sessoesUsadas: { gte: sessoesTotal } },
      vencido: { status: 'ATIVO', ...comSaldo, dataVencimento: { lt: hoje } },
      ativo: {
        status: 'ATIVO',
        ...comSaldo,
        OR: [{ dataVencimento: null }, { dataVencimento: { gte: hoje } }],
      },
    };
    return {
      ...NAO_EXCLUIDOS,
      ...(query.status && porStatus[query.status]),
      ...(query.search && {
        AND: [
          {
            OR: [
              { nome: { contains: query.search, mode: 'insensitive' } },
              { paciente: { nome: { contains: query.search, mode: 'insensitive' } } },
            ],
          },
        ],
      }),
    };
  }

  private orderBy(sort: ListPacotesQuery['sort']): Prisma.PacoteOrderByWithRelationInput[] {
    const { field, direction } = sort;
    let principal: Prisma.PacoteOrderByWithRelationInput;
    if (field === 'cliente') principal = { paciente: { nome: direction } };
    else if (field === 'valor') principal = { valorTotal: direction };
    else if (field === 'vencimento') principal = { dataVencimento: direction };
    else if (field === 'criacao') principal = { createdAt: direction };
    else principal = { [field]: direction };
    return [principal, { id: direction }];
  }
}

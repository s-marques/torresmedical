import { TransactionHost } from '@nestjs-cls/transactional';
import { Injectable } from '@nestjs/common';
import { EscopoDadosService, semPermissao } from '../../../common/auth/escopo-dados.service';
import type { PrismaAdapter } from '../../../common/prisma/prisma-transaction';
import type { Atendimento } from '../../../generated/prisma/client';

/** Atendimento no Histórico do paciente (issue #386): só os campos de agenda. */
export type AtendimentoDoPaciente = Pick<
  Atendimento,
  | 'id'
  | 'profissionalId'
  | 'agendamentoId'
  | 'tipo'
  | 'status'
  | 'horario'
  | 'iniciadoEm'
  | 'createdAt'
>;

/**
 * Pacientes vinculados aos profissionais do escopo do usuário (issue #153): os que têm ao menos
 * um atendimento com um deles (definição confirmada pelo dev). Este módulo é o dono de
 * `Atendimento`; os outros módulos (tela Pacientes) usam este service exportado.
 */
@Injectable()
export class PacientesVinculadosService {
  constructor(
    private readonly txHost: TransactionHost<PrismaAdapter>,
    private readonly escopo: EscopoDadosService,
  ) {}

  /**
   * Ids, entre os informados, dos profissionais com ao menos um atendimento finalizado: a etapa
   * "Primeiro atendimento" do onboarding (issue #142). Não aplica o escopo: quem chama já aplicou o seu.
   */
  async profissionaisComAtendimentoFinalizado(
    profissionalIds: readonly string[],
  ): Promise<Set<string>> {
    if (profissionalIds.length === 0) return new Set();
    const grupos = await this.txHost.tx.atendimento.groupBy({
      by: ['profissionalId'],
      where: {
        profissionalId: { in: [...profissionalIds] },
        status: 'FINALIZADO',
        deletedAt: null,
      },
    });
    return new Set(grupos.map((g) => g.profissionalId));
  }

  /**
   * Quando o profissional fez o primeiro atendimento finalizado (issue #144); `null` se ainda
   * não houve. Não aplica o escopo: quem chama já aplicou o seu.
   */
  async primeiroAtendimentoFinalizado(profissionalId: string): Promise<Date | null> {
    const atendimento = await this.txHost.tx.atendimento.findFirst({
      where: { profissionalId, status: 'FINALIZADO', deletedAt: null },
      orderBy: [{ finalizadoEm: { sort: 'asc', nulls: 'last' } }, { createdAt: 'asc' }],
      select: { finalizadoEm: true, createdAt: true },
    });
    return atendimento ? (atendimento.finalizadoEm ?? atendimento.createdAt) : null;
  }

  /** Ids dos pacientes visíveis; `null` = todos (usuário sem restrição). */
  async idsNoEscopo(): Promise<string[] | null> {
    const profissionalIds = this.escopo.profissionalIds();
    if (profissionalIds === null) return null;
    if (profissionalIds.length === 0) return [];
    const grupos = await this.txHost.tx.atendimento.groupBy({
      by: ['pacienteId'],
      where: { profissionalId: { in: [...profissionalIds] }, deletedAt: null },
    });
    return grupos.map((g) => g.pacienteId);
  }

  /**
   * Pacientes cujo último atendimento finalizado caiu em `[gte, lt)`. Respeita o escopo: só conta
   * atendimentos dos profissionais do usuário (relatório "Pacientes sem retorno", COM-02).
   */
  async ultimosAtendimentos(intervalo: {
    gte: Date;
    lt: Date;
  }): Promise<{ pacienteId: string; ultimoEm: Date }[]> {
    const profissionalIds = this.escopo.profissionalIds();
    if (profissionalIds?.length === 0) return [];
    const grupos = await this.txHost.tx.atendimento.groupBy({
      by: ['pacienteId'],
      where: {
        status: 'FINALIZADO',
        finalizadoEm: { not: null },
        deletedAt: null,
        ...(profissionalIds ? { profissionalId: { in: [...profissionalIds] } } : {}),
      },
      _max: { finalizadoEm: true },
      having: { finalizadoEm: { _max: intervalo } },
    });
    return grupos.flatMap((g) =>
      g._max.finalizadoEm ? [{ pacienteId: g.pacienteId, ultimoEm: g._max.finalizadoEm }] : [],
    );
  }

  /**
   * Atendimentos do paciente para o Histórico da tela Pacientes (issue #386), do mais recente ao
   * mais antigo. Só os dados de agenda, sem o conteúdo clínico. Não aplica o escopo: quem chama
   * passa os profissionais permitidos (`null` = todos).
   */
  async doPaciente(
    pacienteId: string,
    profissionalIds: readonly string[] | null,
  ): Promise<AtendimentoDoPaciente[]> {
    if (profissionalIds?.length === 0) return [];
    return this.txHost.tx.atendimento.findMany({
      where: {
        pacienteId,
        deletedAt: null,
        ...(profissionalIds ? { profissionalId: { in: [...profissionalIds] } } : {}),
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select: {
        id: true,
        profissionalId: true,
        agendamentoId: true,
        tipo: true,
        status: true,
        horario: true,
        iniciadoEm: true,
        createdAt: true,
      },
    });
  }

  /** O paciente está no escopo? Sem restrição, sempre. */
  async permite(pacienteId: string): Promise<boolean> {
    const profissionalIds = this.escopo.profissionalIds();
    if (profissionalIds === null) return true;
    if (profissionalIds.length === 0) return false;
    const atendimentos = await this.txHost.tx.atendimento.count({
      where: { pacienteId, profissionalId: { in: [...profissionalIds] }, deletedAt: null },
    });
    return atendimentos > 0;
  }

  /** 403 quando o paciente não tem atendimento com um profissional do escopo. */
  async garantir(pacienteId: string): Promise<void> {
    if (!(await this.permite(pacienteId))) throw semPermissao();
  }
}

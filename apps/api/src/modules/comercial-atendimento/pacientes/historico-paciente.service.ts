import { TransactionHost } from '@nestjs-cls/transactional';
import { Injectable } from '@nestjs/common';
import type { PacienteHistorico, PacienteHistoricoItem } from '@torres/shared';
import { EscopoDadosService } from '../../../common/auth/escopo-dados.service';
import { isUuid } from '../../../common/auth/tokens';
import { BusinessException } from '../../../common/errors/api.exception';
import { ErrorCode } from '../../../common/errors/error-codes';
import type { PrismaAdapter } from '../../../common/prisma/prisma-transaction';
import type { Prisma } from '../../../generated/prisma/client';
import {
  PacientesVinculadosService,
  type AtendimentoDoPaciente,
} from '../../consultorio-assistencial/pacientes-vinculados/pacientes-vinculados.service';
import { ProfissionaisService } from '../../gestao-profissionais/profissionais/profissionais.service';

const DO_AGENDAMENTO = {
  id: true,
  numero: true,
  profissionalId: true,
  inicio: true,
  status: true,
  tipoAgendamento: { select: { nome: true } },
  produto: { select: { nome: true } },
  sala: { select: { nome: true } },
} satisfies Prisma.AgendamentoSelect;

type AgendamentoDoHistorico = Prisma.AgendamentoGetPayload<{ select: typeof DO_AGENDAMENTO }>;

function resumoAtendimento(a: AtendimentoDoPaciente): PacienteHistoricoItem['atendimento'] {
  return { id: a.id, tipo: a.tipo, status: a.status };
}

/** Quando o atendimento sem agendamento aconteceu: horário marcado, início ou criação. */
function dataDoAtendimento(a: AtendimentoDoPaciente): Date {
  return a.horario ?? a.iniciadoEm ?? a.createdAt;
}

/**
 * Histórico do paciente (botão "Histórico" da tela Pacientes, issue #386): agendamentos e
 * atendimentos, do mais recente ao mais antigo. Montado na leitura, então inclui o que veio da
 * migração do legado. O atendimento ligado a um agendamento entra no item do agendamento.
 *
 * Escopo (#153): o usuário restrito precisa ter o paciente vinculado (senão 403) e vê só os itens
 * dos seus profissionais.
 */
@Injectable()
export class HistoricoPacienteService {
  constructor(
    private readonly txHost: TransactionHost<PrismaAdapter>,
    private readonly escopo: EscopoDadosService,
    private readonly vinculados: PacientesVinculadosService,
    private readonly profissionais: ProfissionaisService,
  ) {}

  async listar(pacienteId: string): Promise<PacienteHistorico> {
    await this.garantirPaciente(pacienteId);
    await this.vinculados.garantir(pacienteId);
    const profissionalIds = this.escopo.profissionalIds();
    const [agendamentos, atendimentos] = await Promise.all([
      this.agendamentos(pacienteId, profissionalIds),
      this.vinculados.doPaciente(pacienteId, profissionalIds),
    ]);
    const nomes = await this.profissionais.nomesPorIds([
      ...new Set([
        ...agendamentos.map((a) => a.profissionalId),
        ...atendimentos.map((a) => a.profissionalId),
      ]),
    ]);
    const porAgendamento = new Map(
      atendimentos.flatMap((a) => (a.agendamentoId ? [[a.agendamentoId, a] as const] : [])),
    );
    const idsAgendamentos = new Set(agendamentos.map((a) => a.id));

    const itens: PacienteHistoricoItem[] = [
      ...agendamentos.map((a) => this.itemAgendamento(a, porAgendamento.get(a.id), nomes)),
      // Atendimento cujo agendamento não aparece (sem agendamento, ou agendamento excluído).
      ...atendimentos
        .filter((a) => !a.agendamentoId || !idsAgendamentos.has(a.agendamentoId))
        .map((a) => this.itemAtendimento(a, nomes)),
    ];
    itens.sort((x, y) => y.data.localeCompare(x.data) || y.id.localeCompare(x.id));
    return { data: itens };
  }

  private async agendamentos(
    pacienteId: string,
    profissionalIds: readonly string[] | null,
  ): Promise<AgendamentoDoHistorico[]> {
    if (profissionalIds?.length === 0) return [];
    return this.txHost.tx.agendamento.findMany({
      where: {
        pacienteId,
        deletedAt: null,
        ...(profissionalIds ? { profissionalId: { in: [...profissionalIds] } } : {}),
      },
      select: DO_AGENDAMENTO,
    });
  }

  private itemAgendamento(
    a: AgendamentoDoHistorico,
    atendimento: AtendimentoDoPaciente | undefined,
    nomes: ReadonlyMap<string, string>,
  ): PacienteHistoricoItem {
    return {
      id: a.id,
      origem: 'AGENDAMENTO',
      data: a.inicio.toISOString(),
      profissional: nomes.get(a.profissionalId) ?? null,
      agendamento: {
        numero: a.numero,
        status: a.status,
        tipoAgendamento: a.tipoAgendamento?.nome ?? null,
        procedimento: a.produto?.nome ?? null,
        sala: a.sala?.nome ?? null,
      },
      atendimento: atendimento ? resumoAtendimento(atendimento) : null,
    };
  }

  private itemAtendimento(
    a: AtendimentoDoPaciente,
    nomes: ReadonlyMap<string, string>,
  ): PacienteHistoricoItem {
    return {
      id: a.id,
      origem: 'ATENDIMENTO',
      data: dataDoAtendimento(a).toISOString(),
      profissional: nomes.get(a.profissionalId) ?? null,
      agendamento: null,
      atendimento: resumoAtendimento(a),
    };
  }

  private async garantirPaciente(pacienteId: string): Promise<void> {
    const existe = isUuid(pacienteId)
      ? await this.txHost.tx.paciente.findFirst({
          where: { id: pacienteId, deletedAt: null },
          select: { id: true },
        })
      : null;
    if (!existe) {
      throw new BusinessException(ErrorCode.NOT_FOUND, 'Paciente não encontrado', { status: 404 });
    }
  }
}

import { TransactionHost } from '@nestjs-cls/transactional';
import { Injectable } from '@nestjs/common';
import {
  statusExibicaoPacote,
  type AgendamentoStatus,
  type PacienteCanalOrigem,
  type PacoteStatus,
} from '@torres/shared';
import type { FiltroProfissional } from '../../../common/auth/escopo-dados.service';
import type { PrismaAdapter } from '../../../common/prisma/prisma-transaction';
import { hojeNaClinica } from '../pacotes/pacotes.service';

export interface IntervaloRelatorio {
  gte: Date;
  lt: Date;
}

/** Agendamento do período, só com o que os relatórios assistenciais calculam. */
export interface AgendamentoRelatorio {
  id: string;
  inicio: Date;
  status: AgendamentoStatus;
  profissionalId: string;
  pacienteId: string;
  chegadaEm: Date | null;
  entradaEm: Date | null;
  finalizadoEm: Date | null;
}

export interface PacoteSaldoRelatorio {
  pacienteId: string;
  paciente: string;
  pacote: string;
  sessoes: number;
  usadas: number;
  saldo: number;
  vencimento: Date | null;
  profissionalId: string | null;
  profissional: string | null;
  situacao: PacoteStatus;
}

export interface PacienteRelatorio {
  id: string;
  nome: string;
  telefone: string | null;
  cadastradoEm: Date;
  origemClienteId: string | null;
  canalOrigem: PacienteCanalOrigem | null;
}

/**
 * Leituras de Agendamento, Pacote e Paciente (donos: comercial-atendimento) para a tela
 * Relatórios Assistenciais (#43). Devolve linhas enxutas: o cálculo fica no módulo assistencial.
 * O escopo do usuário (#153) é aplicado por quem chama, pelos filtros recebidos.
 */
@Injectable()
export class DadosRelatorioAssistencialService {
  constructor(private readonly txHost: TransactionHost<PrismaAdapter>) {}

  /** Agendamentos com início em `[gte, lt)`, sem os excluídos. */
  agendamentos(
    intervalo: IntervaloRelatorio,
    profissionalId: FiltroProfissional,
  ): Promise<AgendamentoRelatorio[]> {
    return this.txHost.tx.agendamento.findMany({
      where: { deletedAt: null, inicio: intervalo, ...(profissionalId ? { profissionalId } : {}) },
      select: {
        id: true,
        inicio: true,
        status: true,
        profissionalId: true,
        pacienteId: true,
        chegadaEm: true,
        entradaEm: true,
        finalizadoEm: true,
      },
    });
  }

  /**
   * Pacotes criados no período. `pacienteIds` restringe aos pacientes do escopo (`null` = todos).
   * A situação segue a da tela Pacotes (ativo, finalizado, vencido ou cancelado).
   */
  async pacotes(
    intervalo: IntervaloRelatorio,
    filtros: { profissionalId?: string; pacienteIds: readonly string[] | null },
  ): Promise<PacoteSaldoRelatorio[]> {
    const pacotes = await this.txHost.tx.pacote.findMany({
      where: {
        deletedAt: null,
        createdAt: intervalo,
        ...(filtros.profissionalId ? { profissionalId: filtros.profissionalId } : {}),
        ...(filtros.pacienteIds ? { pacienteId: { in: [...filtros.pacienteIds] } } : {}),
      },
      include: { paciente: { select: { nome: true } }, profissional: { select: { nome: true } } },
    });
    const hoje = hojeNaClinica();
    return pacotes.map((p) => {
      const saldo = p.sessoesTotal - p.sessoesUsadas;
      const vencimento = p.dataVencimento?.toISOString().slice(0, 10) ?? null;
      return {
        pacienteId: p.pacienteId,
        paciente: p.paciente.nome,
        pacote: p.nome,
        sessoes: p.sessoesTotal,
        usadas: p.sessoesUsadas,
        saldo,
        vencimento: p.dataVencimento,
        profissionalId: p.profissionalId,
        profissional: p.profissional?.nome ?? null,
        situacao: statusExibicaoPacote(
          { gravado: p.status, saldo, dataVencimento: vencimento },
          hoje,
        ),
      };
    });
  }

  /** Pacientes (id → nome e origem), sem os excluídos. */
  async pacientes(ids: readonly string[]): Promise<Map<string, PacienteRelatorio>> {
    if (ids.length === 0) return new Map();
    const lista = await this.txHost.tx.paciente.findMany({
      where: { id: { in: [...ids] }, deletedAt: null },
      select: PACIENTE_SELECT,
    });
    return new Map(lista.map((p) => [p.id, toPacienteRelatorio(p)]));
  }

  /** Pacientes cadastrados no período. `pacienteIds` restringe ao escopo (`null` = todos). */
  async pacientesNovos(
    intervalo: IntervaloRelatorio,
    pacienteIds: readonly string[] | null,
  ): Promise<PacienteRelatorio[]> {
    const lista = await this.txHost.tx.paciente.findMany({
      where: {
        deletedAt: null,
        createdAt: intervalo,
        ...(pacienteIds ? { id: { in: [...pacienteIds] } } : {}),
      },
      select: PACIENTE_SELECT,
    });
    return lista.map(toPacienteRelatorio);
  }

  /** Nomes das origens de cliente (id → nome). */
  async nomesOrigens(ids: readonly (string | null)[]): Promise<Map<string, string>> {
    const validos = [...new Set(ids.flatMap((id) => (id ? [id] : [])))];
    if (validos.length === 0) return new Map();
    const origens = await this.txHost.tx.origemCliente.findMany({
      where: { id: { in: validos } },
      select: { id: true, nome: true },
    });
    return new Map(origens.map((o) => [o.id, o.nome]));
  }
}

const PACIENTE_SELECT = {
  id: true,
  nome: true,
  celular: true,
  telefone: true,
  createdAt: true,
  origemClienteId: true,
  canalOrigem: true,
} as const;

function toPacienteRelatorio(p: {
  id: string;
  nome: string;
  celular: string | null;
  telefone: string | null;
  createdAt: Date;
  origemClienteId: string | null;
  canalOrigem: PacienteCanalOrigem | null;
}): PacienteRelatorio {
  return {
    id: p.id,
    nome: p.nome,
    telefone: p.celular ?? p.telefone,
    cadastradoEm: p.createdAt,
    origemClienteId: p.origemClienteId,
    canalOrigem: p.canalOrigem,
  };
}

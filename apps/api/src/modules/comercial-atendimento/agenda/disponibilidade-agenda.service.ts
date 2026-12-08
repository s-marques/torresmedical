import { TransactionHost } from '@nestjs-cls/transactional';
import { Injectable } from '@nestjs/common';
import {
  minutosDoDia,
  type HorarioAtendimento,
  type HorarioLivre,
  type HorariosLivresQuery,
  type PeriodoDoDia,
} from '@torres/shared';
import { EscopoDadosService } from '../../../common/auth/escopo-dados.service';
import type { PrismaAdapter } from '../../../common/prisma/prisma-transaction';
import { TiposAgendamentoService } from '../../configuracoes-gestao/tipos-agendamento/tipos-agendamento.service';
import { horariosDoDia } from '../../gestao-profissionais/profissionais/disponibilidade-profissional';
import { ProfissionalAgendaService } from '../../gestao-profissionais/profissionais/profissional-agenda.service';
import {
  escolherSalaContratada,
  SalasService,
} from '../../gestao-profissionais/salas/salas.service';
import { somarDias } from '../confirmacoes/envio-confirmacao.service';
import { AgendaConflitosService } from './agenda-conflitos.service';
import { horaDeMinutos, instanteDeInicio, MINUTO_MS } from './agenda-tempo';

/** Dias olhados quando a busca não diz até quando (a IA procura nas próximas duas semanas). */
export const HORARIOS_LIVRES_DIAS_PADRAO = 14;

const MEIO_DIA = 12 * 60;
const SEIS_DA_TARDE = 18 * 60;

export interface BuscaHorarioLivre {
  profissionalId: string;
  duracaoMinutos: number;
  /** Primeiro e último dia (`AAAA-MM-DD`, inclusive), no fuso da clínica. */
  de: string;
  ate: string;
  periodo?: PeriodoDoDia | null;
  /** Só horários que começam depois deste instante (padrão: agora). */
  depoisDe?: Date;
  /** Agendamento sendo remarcado: não conflita consigo mesmo. */
  ignorarAgendamentoId?: string;
  /**
   * Agenda automática da IA: as reservas das **outras** conversas também ocupam o horário. Sem
   * isso (a tela Agenda), as reservas da IA não contam, como decidido na #175.
   */
  conversaDaIa?: string;
  limite: number;
}

export function noPeriodo(minuto: number, periodo: PeriodoDoDia | null | undefined): boolean {
  if (periodo === 'MANHA') return minuto < MEIO_DIA;
  if (periodo === 'TARDE') return minuto >= MEIO_DIA && minuto < SEIS_DA_TARDE;
  if (periodo === 'NOITE') return minuto >= SEIS_DA_TARDE;
  return true;
}

/**
 * Inícios possíveis (minutos desde as 00:00) nos horários de atendimento do dia, de `duracao` em
 * `duracao` minutos a partir do início de cada horário e da volta do almoço. O almoço e os
 * bloqueios são descartados depois, pela mesma regra da Agenda (#136).
 */
export function iniciosDoDia(
  horarios: readonly HorarioAtendimento[],
  data: string,
  duracao: number,
): number[] {
  const inicios = new Set<number>();
  for (const h of horariosDoDia(horarios, data)) {
    const fim = minutosDoDia(h.fim);
    const partidas = [minutosDoDia(h.inicio)];
    if (h.almocoFim) partidas.push(minutosDoDia(h.almocoFim));
    for (const partida of partidas) {
      for (let m = partida; m + duracao <= fim; m += duracao) inicios.add(m);
    }
  }
  return [...inicios].sort((a, b) => a - b);
}

/**
 * Serviço de disponibilidade da agenda (issue #175): horários em que o profissional atende, a sala
 * do contrato dele está livre e não há bloqueio, com a duração do tipo de agendamento. Usado pela
 * IA do WhatsApp e pela Agenda (`GET .../agendamentos/horarios-livres`). Cada horário passa pelas
 * mesmas regras da gravação (`AgendaConflitosService`), então o que aparece aqui pode ser gravado.
 *
 * Só oferece a sala do contrato do profissional: horário sem contrato fica de fora, para não gerar
 * uso avulso cobrado (decisão do dev na #175).
 */
@Injectable()
export class DisponibilidadeAgendaService {
  constructor(
    private readonly txHost: TransactionHost<PrismaAdapter>,
    private readonly agendaProfissional: ProfissionalAgendaService,
    private readonly salas: SalasService,
    private readonly conflitos: AgendaConflitosService,
    private readonly tipos: TiposAgendamentoService,
    private readonly escopo: EscopoDadosService,
  ) {}

  /** Endpoint da Agenda: aplica o escopo de dados e usa a duração do tipo quando não informada. */
  async listar(query: HorariosLivresQuery): Promise<HorarioLivre[]> {
    this.escopo.garantirProfissional(query.profissionalId);
    const tipo = query.tipoAgendamentoId
      ? await this.tipos.findById(query.tipoAgendamentoId)
      : null;
    return this.buscar({
      profissionalId: query.profissionalId,
      duracaoMinutos: query.duracaoMinutos ?? tipo?.duracaoMinutos ?? 30,
      de: query.de,
      ate: query.ate ?? somarDias(query.de, HORARIOS_LIVRES_DIAS_PADRAO - 1),
      periodo: query.periodo,
      limite: query.limite,
    });
  }

  /** Horários livres em ordem, até `limite`. Não aplica o escopo: quem chama já aplicou o seu. */
  async buscar(busca: BuscaHorarioLivre): Promise<HorarioLivre[]> {
    const horarios = await this.agendaProfissional.listarHorarios(busca.profissionalId);
    const depoisDe = (busca.depoisDe ?? new Date()).getTime();
    const livres: HorarioLivre[] = [];

    for (let data = busca.de; data <= busca.ate; data = somarDias(data, 1)) {
      const inicios = iniciosDoDia(horarios, data, busca.duracaoMinutos).filter((m) =>
        noPeriodo(m, busca.periodo),
      );
      if (inicios.length === 0) continue;
      const salasDoDia = await this.salas.contratadasNoDia(busca.profissionalId, data);
      if (salasDoDia.length === 0) continue;

      for (const minuto of inicios) {
        const hora = horaDeMinutos(minuto);
        const inicio = instanteDeInicio(data, hora);
        if (inicio.getTime() <= depoisDe) continue;
        const sala = escolherSalaContratada(
          salasDoDia,
          hora,
          horaDeMinutos(minuto + busca.duracaoMinutos),
        );
        if (!sala) continue;
        const candidato = { data, hora, inicio, salaId: sala.id, salaNome: sala.nome };
        if (!(await this.livre(busca, candidato))) continue;
        livres.push({
          data,
          hora,
          inicio: inicio.toISOString(),
          duracaoMinutos: busca.duracaoMinutos,
          salaId: sala.id,
          salaNome: sala.nome,
        });
        if (livres.length >= busca.limite) return livres;
      }
    }
    return livres;
  }

  /**
   * O horário ainda pode ser ocupado: sem conflito na agenda e, para a IA, sem reserva de outra
   * conversa. A agenda automática chama de novo depois de travar sala e profissional.
   */
  async livre(
    busca: Pick<
      BuscaHorarioLivre,
      'profissionalId' | 'duracaoMinutos' | 'ignorarAgendamentoId' | 'conversaDaIa'
    >,
    candidato: { data: string; hora: string; inicio: Date; salaId: string; salaNome: string },
  ): Promise<boolean> {
    const erro = await this.conflitos.conflito(
      {
        salaId: candidato.salaId,
        profissionalId: busca.profissionalId,
        data: candidato.data,
        hora: candidato.hora,
        inicio: candidato.inicio,
        duracaoMinutos: busca.duracaoMinutos,
        ignorarId: busca.ignorarAgendamentoId,
        // Mesmo gravando no almoço pela Agenda, a busca não oferece o almoço do profissional.
        considerarAlmoco: true,
      },
      candidato.salaNome,
    );
    if (erro) return false;
    if (busca.conversaDaIa === undefined) return true;
    return !(await this.reservadoPorOutraConversa(
      busca.conversaDaIa,
      busca.profissionalId,
      candidato.salaId,
      candidato.inicio,
      busca.duracaoMinutos,
    ));
  }

  /** Reserva da IA ainda valendo, de outra conversa, na mesma sala ou do mesmo profissional. */
  private async reservadoPorOutraConversa(
    conversaId: string,
    profissionalId: string,
    salaId: string,
    inicio: Date,
    duracaoMinutos: number,
  ): Promise<boolean> {
    const fim = new Date(inicio.getTime() + duracaoMinutos * MINUTO_MS);
    const reservas = await this.txHost.tx.propostaAgendaIa.count({
      where: {
        conversaId: { not: conversaId },
        status: 'OFERECIDA',
        acao: { in: ['AGENDAR', 'REMARCAR'] },
        expiraEm: { gt: new Date() },
        inicio: { lt: fim },
        fim: { gt: inicio },
        OR: [{ salaId }, { profissionalId }],
      },
    });
    return reservas > 0;
  }
}

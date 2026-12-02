import { TransactionHost } from '@nestjs-cls/transactional';
import { Injectable } from '@nestjs/common';
import {
  AGENDAMENTO_STATUS_CANCELAVEIS,
  INTENCOES_DE_AGENDA,
  MENSAGEM_TRANSFERENCIA,
  type AgendaIa,
  type DecisaoIa,
  type IntencaoIa,
  type MotivoTransferenciaIa,
  type PeriodoDoDia,
  type RespostaIa,
} from '@torres/shared';
import { CancelamentosService } from '../../../../common/cancelamentos/cancelamentos.service';
import { BusinessException } from '../../../../common/errors/api.exception';
import type { PrismaAdapter } from '../../../../common/prisma/prisma-transaction';
import type { PropostaAgendaIa } from '../../../../generated/prisma/client';
import { TiposAgendamentoService } from '../../../configuracoes-gestao/tipos-agendamento/tipos-agendamento.service';
import { ProfissionaisService } from '../../../gestao-profissionais/profissionais/profissionais.service';
import { AgendaConflitosService } from '../../agenda/agenda-conflitos.service';
import { dataHoraLocal, MINUTO_MS } from '../../agenda/agenda-tempo';
import { AgendaService } from '../../agenda/agenda.service';
import {
  DisponibilidadeAgendaService,
  HORARIOS_LIVRES_DIAS_PADRAO,
} from '../../agenda/disponibilidade-agenda.service';
import { somarDias } from '../../confirmacoes/envio-confirmacao.service';
import type { DecisaoDoAtendimento } from './decisor-ia';
import {
  contemHorario,
  nomeDoDia,
  TEXTO_AGENDAMENTO_NAO_ENCONTRADO,
  TEXTO_CANCELAMENTO_DESISTIU,
  TEXTO_PACIENTE_NAO_IDENTIFICADO,
  TEXTO_SEM_HORARIO,
  textoAgendado,
  textoCancelado,
  textoEscolherAgendamento,
  textoOferta,
  textoPedirConfirmacaoCancelamento,
  textoPerguntarProfissional,
  textoPerguntarTipo,
  textoRemarcado,
  type DescricaoDoAtendimento,
} from './mensagens-agenda-ia';
import type { ContextoAgendaDoPrompt, OpcaoDoPrompt } from './prompt-ia';

/** Quanto tempo o horário oferecido fica reservado para a conversa (decisão do dev na #175). */
export const RESERVA_MINUTOS = 10;
/** Proposta mais velha que isso não é mais lida como "a pergunta em aberto" da conversa. */
const PROPOSTA_EM_ABERTO_HORAS = 24;
/** Quantos agendamentos futuros a IA lista para a pessoa escolher qual remarcar ou cancelar. */
const AGENDAMENTOS_LISTADOS = 5;
/** Tentativas de reservar um horário quando outra conversa leva o encontrado. */
const TENTATIVAS_DE_RESERVA = 5;
/** Motivo da lista #162 usado quando o paciente cancela pela IA (decisão do dev na #175). */
export const MOTIVO_CANCELAMENTO_IA = 'paciente_sem_condicoes_de_comparecer';
export const OBSERVACAO_CANCELAMENTO_IA =
  'Cancelado pelo paciente na conversa com a IA do WhatsApp.';

/** Conversa vista pela agenda automática: só ids. */
export interface ConversaDaAgenda {
  id: string;
  pacienteId: string | null;
  /** Profissional do número (canal) em que a conversa entrou, quando o número é de um só. */
  profissionalDoCanal: string | null;
}

interface ItemDaLista {
  id: string;
  nome: string;
  duracaoMinutos?: number;
}

/** O que a IA pode oferecer nesta conversa, com os códigos que vão ao prompt. */
export interface ContextoDaAgenda {
  prompt: ContextoAgendaDoPrompt;
  profissionais: ReadonlyMap<string, ItemDaLista>;
  tipos: ReadonlyMap<string, ItemDaLista & { duracaoMinutos: number }>;
  propostaAberta: PropostaAgendaIa | null;
}

interface PedidoDeHorario {
  acao: 'AGENDAR' | 'REMARCAR';
  pacienteId: string;
  profissionalId: string;
  profissionalNome: string;
  tipoAgendamentoId: string | null;
  tipoNome: string | null;
  duracaoMinutos: number;
  de: string;
  periodo: PeriodoDoDia | null;
  depoisDe: Date;
  agendamentoId: string | null;
  /** Começo do texto quando o horário anterior foi ocupado antes da confirmação. */
  aviso?: string;
}

function hojeNaClinica(agora: Date): string {
  return dataHoraLocal(agora).data;
}

function decisao(
  intencao: IntencaoIa,
  tipo: DecisaoIa,
  texto: string,
  agendamentoId: string | null = null,
): DecisaoDoAtendimento {
  return {
    decisao: tipo,
    intencao,
    motivoTransferencia: null,
    texto,
    transferir: false,
    criarLead: false,
    profissionalDesejado: null,
    servico: null,
    agendamentoId,
  };
}

function transferencia(
  intencao: IntencaoIa,
  motivo: MotivoTransferenciaIa,
  texto: string,
): DecisaoDoAtendimento {
  return {
    decisao: 'TRANSFERIU',
    intencao,
    motivoTransferencia: motivo,
    texto,
    transferir: true,
    criarLead: false,
    profissionalDesejado: null,
    servico: null,
  };
}

/** Conflito de agenda (#136) ao gravar: o horário foi ocupado entre a oferta e o "sim". */
function horarioOcupado(erro: unknown): boolean {
  return erro instanceof BusinessException && erro.getStatus() === 409;
}

/**
 * Agenda automática da IA no WhatsApp (issue #175). O modelo só diz o que a pessoa quer
 * (profissional, tipo, dia, período, se aceitou); quem busca, reserva e grava é este service, com
 * as mesmas regras da Agenda (#136) e o motivo de cancelamento da lista (#162).
 *
 * Regras do legado mantidas (tabela `regras_agente`, decisão do dev): um horário por vez, nunca
 * horário que não veio da agenda e nada gravado sem o "sim" explícito do paciente. O horário
 * oferecido fica reservado por {@link RESERVA_MINUTOS} minutos para as outras conversas.
 */
@Injectable()
export class AgendamentoIaService {
  constructor(
    private readonly txHost: TransactionHost<PrismaAdapter>,
    private readonly agenda: AgendaService,
    private readonly disponibilidade: DisponibilidadeAgendaService,
    private readonly conflitos: AgendaConflitosService,
    private readonly profissionais: ProfissionaisService,
    private readonly tipos: TiposAgendamentoService,
    private readonly cancelamentos: CancelamentosService,
  ) {}

  /**
   * Profissionais e tipos que a IA pode agendar, com códigos curtos para o prompt. Com o número
   * ligado a um profissional, só ele.
   */
  async contexto(conversa: ConversaDaAgenda, agora = new Date()): Promise<ContextoDaAgenda> {
    const [todos, tipos, propostaAberta] = await Promise.all([
      this.profissionais.listarParaAgenda(),
      this.tipos.agendaveisPelaIa(),
      this.propostaAberta(conversa.id, agora),
    ]);
    const profissionais = conversa.profissionalDoCanal
      ? todos.filter((p) => p.id === conversa.profissionalDoCanal)
      : todos;
    const codProf = new Map(profissionais.map((p, i) => [`P${i + 1}`, p]));
    const codTipo = new Map(
      tipos.map((t, i) => [
        `T${i + 1}`,
        { id: t.id, nome: t.nome, duracaoMinutos: t.duracaoMinutos },
      ]),
    );
    const hoje = hojeNaClinica(agora);
    const opcoes = <T extends { nome: string }>(
      mapa: ReadonlyMap<string, T>,
      detalhe: (item: T) => string | null,
    ): OpcaoDoPrompt[] =>
      [...mapa].map(([codigo, item]) => ({ codigo, nome: item.nome, detalhe: detalhe(item) }));
    return {
      prompt: {
        hoje,
        diaDaSemana: nomeDoDia(hoje),
        profissionais: opcoes(codProf, (p) => p.especialidade),
        tipos: opcoes(codTipo, () => null),
        aguardandoResposta: propostaAberta !== null,
      },
      profissionais: codProf,
      tipos: codTipo,
      propostaAberta,
    };
  }

  /**
   * Decide o passo da agenda para a mensagem, ou `null` quando ela não é de agenda (o decisor da
   * #174 segue normalmente). Risco clínico nunca passa por aqui.
   */
  async tratar(
    conversa: ConversaDaAgenda,
    resposta: RespostaIa,
    ctx: ContextoDaAgenda,
    agora = new Date(),
  ): Promise<DecisaoDoAtendimento | null> {
    if (resposta.risco || resposta.intencao === 'RISCO_CLINICO') return null;
    const agenda = resposta.agenda;
    const proposta = ctx.propostaAberta;
    if (proposta && agenda?.respostaAOferta) {
      return this.responderOferta(conversa, proposta, agenda, resposta.intencao, agora);
    }
    if (!INTENCOES_DE_AGENDA.includes(resposta.intencao)) return null;
    if (!conversa.pacienteId) {
      return transferencia(
        resposta.intencao,
        'PACIENTE_NAO_IDENTIFICADO',
        TEXTO_PACIENTE_NAO_IDENTIFICADO,
      );
    }
    // Um pedido novo substitui o que estava em aberto (e libera o horário reservado).
    await this.liberarAbertas(conversa.id);
    if (resposta.intencao === 'AGENDAR') {
      return this.pedidoDeAgendamento(conversa, conversa.pacienteId, resposta, ctx, agora);
    }
    return this.pedidoSobreAgendamento(
      conversa,
      conversa.pacienteId,
      resposta.intencao === 'REMARCAR' ? 'REMARCAR' : 'CANCELAR',
      agenda,
      agora,
    );
  }

  private async pedidoDeAgendamento(
    conversa: ConversaDaAgenda,
    pacienteId: string,
    resposta: RespostaIa,
    ctx: ContextoDaAgenda,
    agora: Date,
  ): Promise<DecisaoDoAtendimento> {
    const agenda = resposta.agenda;
    const profissional = escolher(ctx.profissionais, agenda?.profissional);
    const tipo = escolher(ctx.tipos, agenda?.tipo);
    if (ctx.profissionais.size === 0 || ctx.tipos.size === 0) {
      // Nada configurado para a IA agendar: a recepção marca.
      return transferencia('AGENDAR', 'PEDIDO_DE_AGENDA', MENSAGEM_TRANSFERENCIA);
    }
    if (!profissional || !tipo) {
      const perguntaDoModelo = resposta.resposta && !contemHorario(resposta.resposta);
      const texto = perguntaDoModelo
        ? (resposta.resposta as string)
        : !profissional
          ? textoPerguntarProfissional([...ctx.profissionais.values()].map((p) => p.nome))
          : textoPerguntarTipo([...ctx.tipos.values()].map((t) => t.nome));
      return decisao('AGENDAR', 'RESPONDEU', texto);
    }
    return this.oferecer(conversa, {
      acao: 'AGENDAR',
      pacienteId,
      profissionalId: profissional.id,
      profissionalNome: profissional.nome,
      tipoAgendamentoId: tipo.id,
      tipoNome: tipo.nome,
      duracaoMinutos: tipo.duracaoMinutos,
      ...janelaPedida(agenda, agora),
      agendamentoId: null,
    });
  }

  /** Remarcar ou cancelar: acha o agendamento futuro do paciente (ou pergunta qual). */
  private async pedidoSobreAgendamento(
    conversa: ConversaDaAgenda,
    pacienteId: string,
    acao: 'REMARCAR' | 'CANCELAR',
    agenda: AgendaIa | null,
    agora: Date,
  ): Promise<DecisaoDoAtendimento> {
    const futuros = await this.txHost.tx.agendamento.findMany({
      where: {
        pacienteId,
        deletedAt: null,
        status: { in: [...AGENDAMENTO_STATUS_CANCELAVEIS] },
        inicio: { gt: agora },
      },
      orderBy: [{ inicio: 'asc' }, { numero: 'asc' }],
      take: AGENDAMENTOS_LISTADOS,
      include: {
        profissional: { select: { nome: true } },
        tipoAgendamento: { select: { nome: true } },
      },
    });
    if (futuros.length === 0) {
      return transferencia(acao, 'AGENDAMENTO_NAO_ENCONTRADO', TEXTO_AGENDAMENTO_NAO_ENCONTRADO);
    }
    const escolhido =
      futuros.length === 1 ? futuros[0] : agenda?.opcao ? futuros[agenda.opcao - 1] : undefined;
    if (!escolhido) {
      const lista = futuros.map((a) => ({
        inicio: a.inicio,
        profissionalNome: a.profissional.nome,
        tipoNome: a.tipoAgendamento?.nome ?? null,
      }));
      return decisao(
        acao,
        'RESPONDEU',
        textoEscolherAgendamento(lista, acao === 'REMARCAR' ? 'remarcar' : 'cancelar'),
      );
    }
    const descricao: DescricaoDoAtendimento = {
      inicio: escolhido.inicio,
      profissionalNome: escolhido.profissional.nome,
      tipoNome: escolhido.tipoAgendamento?.nome ?? null,
    };
    if (acao === 'CANCELAR') {
      await this.txHost.tx.propostaAgendaIa.create({
        data: {
          conversaId: conversa.id,
          acao: 'CANCELAR',
          pacienteId,
          agendamentoId: escolhido.id,
          expiraEm: new Date(agora.getTime() + RESERVA_MINUTOS * MINUTO_MS),
        },
      });
      return decisao(
        'CANCELAR',
        'OFERECEU_HORARIO',
        textoPedirConfirmacaoCancelamento(descricao),
        escolhido.id,
      );
    }
    return this.oferecer(conversa, {
      acao: 'REMARCAR',
      pacienteId,
      profissionalId: escolhido.profissionalId,
      profissionalNome: escolhido.profissional.nome,
      tipoAgendamentoId: escolhido.tipoAgendamentoId,
      tipoNome: escolhido.tipoAgendamento?.nome ?? null,
      duracaoMinutos: escolhido.duracaoMinutos,
      ...janelaPedida(agenda, agora),
      agendamentoId: escolhido.id,
    });
  }

  /**
   * Procura o próximo horário livre e o reserva para a conversa. Depois de travar sala e
   * profissional confere de novo: se outra conversa levou o horário no meio-tempo, tenta o seguinte.
   */
  private async oferecer(
    conversa: ConversaDaAgenda,
    pedido: PedidoDeHorario,
  ): Promise<DecisaoDoAtendimento> {
    const ate = somarDias(pedido.de, HORARIOS_LIVRES_DIAS_PADRAO - 1);
    let depoisDe = pedido.depoisDe;
    for (let tentativa = 0; tentativa < TENTATIVAS_DE_RESERVA; tentativa++) {
      const busca = {
        profissionalId: pedido.profissionalId,
        duracaoMinutos: pedido.duracaoMinutos,
        ignorarAgendamentoId: pedido.agendamentoId ?? undefined,
        conversaDaIa: conversa.id,
      };
      const [livre] = await this.disponibilidade.buscar({
        ...busca,
        de: pedido.de,
        ate,
        periodo: pedido.periodo,
        depoisDe,
        limite: 1,
      });
      if (!livre) break;
      const inicio = new Date(livre.inicio);
      await this.conflitos.travar(livre.salaId, pedido.profissionalId);
      const candidato = { ...livre, inicio };
      if (await this.disponibilidade.livre(busca, candidato)) {
        await this.reservar(conversa, pedido, livre.salaId, inicio);
        const texto = textoOferta(
          { inicio, profissionalNome: pedido.profissionalNome, tipoNome: pedido.tipoNome },
          pedido.acao === 'REMARCAR',
        );
        return decisao(
          pedido.acao,
          'OFERECEU_HORARIO',
          pedido.aviso ? `${pedido.aviso} ${texto}` : texto,
          pedido.agendamentoId,
        );
      }
      depoisDe = inicio;
    }
    return transferencia(pedido.acao, 'SEM_HORARIO_DISPONIVEL', TEXTO_SEM_HORARIO);
  }

  private async reservar(
    conversa: ConversaDaAgenda,
    pedido: PedidoDeHorario,
    salaId: string,
    inicio: Date,
  ): Promise<void> {
    await this.txHost.tx.propostaAgendaIa.create({
      data: {
        conversaId: conversa.id,
        acao: pedido.acao,
        pacienteId: pedido.pacienteId,
        agendamentoId: pedido.agendamentoId,
        profissionalId: pedido.profissionalId,
        salaId,
        tipoAgendamentoId: pedido.tipoAgendamentoId,
        inicio,
        fim: new Date(inicio.getTime() + pedido.duracaoMinutos * MINUTO_MS),
        periodo: pedido.periodo,
        expiraEm: new Date(Date.now() + RESERVA_MINUTOS * MINUTO_MS),
      },
    });
  }

  /** "Sim" ou "não" ao horário oferecido ou ao pedido de confirmação do cancelamento. */
  private async responderOferta(
    conversa: ConversaDaAgenda,
    proposta: PropostaAgendaIa,
    agenda: AgendaIa,
    intencao: IntencaoIa,
    agora: Date,
  ): Promise<DecisaoDoAtendimento> {
    await this.marcar(proposta.id, 'LIBERADA');
    if (agenda.respostaAOferta === 'RECUSA') {
      if (proposta.acao === 'CANCELAR') {
        return decisao(
          'CANCELAR',
          'RESPONDEU',
          TEXTO_CANCELAMENTO_DESISTIU,
          proposta.agendamentoId,
        );
      }
      // Outro horário: depois do recusado, ou no dia/período que a pessoa pediu agora.
      const pedido = await this.pedidoDaProposta(proposta);
      const novaJanela = agenda.data || agenda.periodo ? janelaPedida(agenda, agora) : null;
      return this.oferecer(conversa, {
        ...pedido,
        ...(novaJanela ?? { de: hojeNaClinica(agora), depoisDe: proposta.inicio ?? agora }),
        periodo: novaJanela?.periodo ?? pedido.periodo,
      });
    }
    if (proposta.acao === 'CANCELAR') return this.confirmarCancelamento(proposta, intencao);
    return this.confirmarHorario(conversa, proposta, agora);
  }

  private async confirmarHorario(
    conversa: ConversaDaAgenda,
    proposta: PropostaAgendaIa,
    agora: Date,
  ): Promise<DecisaoDoAtendimento> {
    const pedido = await this.pedidoDaProposta(proposta);
    const inicio = proposta.inicio as Date;
    const salaId = proposta.salaId as string;
    const { data, hora } = dataHoraLocal(inicio);
    const sala = await this.conflitos.travar(salaId, pedido.profissionalId);
    // Passou da reserva: outra conversa pode ter reservado o horário depois disso.
    const aindaLivre = await this.disponibilidade.livre(
      {
        profissionalId: pedido.profissionalId,
        duracaoMinutos: pedido.duracaoMinutos,
        ignorarAgendamentoId: pedido.agendamentoId ?? undefined,
        conversaDaIa: conversa.id,
      },
      { data, hora, inicio, salaId, salaNome: sala.nome },
    );
    if (!aindaLivre) return this.oferecerOutro(conversa, pedido, inicio, agora);
    try {
      const gravado =
        pedido.acao === 'AGENDAR'
          ? await this.agenda.criarPelaIa({
              pacienteId: pedido.pacienteId,
              profissionalId: pedido.profissionalId,
              salaId,
              tipoAgendamentoId: pedido.tipoAgendamentoId as string,
              data,
              hora,
              duracaoMinutos: pedido.duracaoMinutos,
            })
          : await this.agenda.remarcarPelaIa(pedido.agendamentoId as string, {
              salaId,
              data,
              hora,
            });
      await this.txHost.tx.propostaAgendaIa.update({
        where: { id: proposta.id },
        data: { status: 'CONFIRMADA', agendamentoId: gravado.id },
      });
      const descricao = {
        inicio,
        profissionalNome: gravado.profissionalNome,
        tipoNome: gravado.tipoNome,
      };
      return pedido.acao === 'AGENDAR'
        ? decisao('AGENDAR', 'AGENDOU', textoAgendado(descricao), gravado.id)
        : decisao('REMARCAR', 'REAGENDOU', textoRemarcado(descricao), gravado.id);
    } catch (erro) {
      if (!horarioOcupado(erro)) throw erro;
      return this.oferecerOutro(conversa, pedido, inicio, agora);
    }
  }

  private oferecerOutro(
    conversa: ConversaDaAgenda,
    pedido: PedidoDeHorario,
    recusado: Date,
    agora: Date,
  ): Promise<DecisaoDoAtendimento> {
    return this.oferecer(conversa, {
      ...pedido,
      de: hojeNaClinica(agora),
      depoisDe: recusado,
      aviso: 'Esse horário acabou de ser ocupado.',
    });
  }

  private async confirmarCancelamento(
    proposta: PropostaAgendaIa,
    intencao: IntencaoIa,
  ): Promise<DecisaoDoAtendimento> {
    const motivoId = await this.cancelamentos.motivoPorCodigo('CONSULTA', MOTIVO_CANCELAMENTO_IA);
    const agendamentoId = proposta.agendamentoId;
    if (!motivoId || !agendamentoId) {
      return transferencia(intencao, 'PEDIDO_DE_AGENDA', MENSAGEM_TRANSFERENCIA);
    }
    try {
      const cancelado = await this.agenda.cancelarPelaIa(
        agendamentoId,
        motivoId,
        OBSERVACAO_CANCELAMENTO_IA,
      );
      await this.marcar(proposta.id, 'CONFIRMADA');
      return decisao(
        'CANCELAR',
        'CANCELOU',
        textoCancelado({
          inicio: new Date(cancelado.inicio),
          profissionalNome: cancelado.profissionalNome,
          tipoNome: cancelado.tipoNome,
        }),
        cancelado.id,
      );
    } catch (erro) {
      // Já atendido, cancelado pela recepção... a recepção resolve com a pessoa.
      if (!(erro instanceof BusinessException)) throw erro;
      return transferencia('CANCELAR', 'PEDIDO_DE_AGENDA', MENSAGEM_TRANSFERENCIA);
    }
  }

  /** Remonta o pedido a partir da proposta (nomes e duração), para confirmar ou oferecer outro. */
  private async pedidoDaProposta(proposta: PropostaAgendaIa): Promise<PedidoDeHorario> {
    const profissionalId = proposta.profissionalId as string;
    const [profissional, tipo] = await Promise.all([
      this.profissionais.findById(profissionalId),
      proposta.tipoAgendamentoId ? this.tipos.findById(proposta.tipoAgendamentoId) : null,
    ]);
    const inicio = proposta.inicio as Date;
    const fim = proposta.fim as Date;
    return {
      acao: proposta.acao === 'REMARCAR' ? 'REMARCAR' : 'AGENDAR',
      pacienteId: proposta.pacienteId,
      profissionalId,
      profissionalNome: profissional.nome,
      tipoAgendamentoId: proposta.tipoAgendamentoId,
      tipoNome: tipo?.nome ?? null,
      duracaoMinutos: Math.round((fim.getTime() - inicio.getTime()) / MINUTO_MS),
      de: dataHoraLocal(inicio).data,
      periodo: (proposta.periodo as PeriodoDoDia | null) ?? null,
      depoisDe: inicio,
      agendamentoId: proposta.agendamentoId,
    };
  }

  /** A última proposta da conversa ainda sem resposta (a reserva pode ter vencido). */
  private propostaAberta(conversaId: string, agora: Date): Promise<PropostaAgendaIa | null> {
    return this.txHost.tx.propostaAgendaIa.findFirst({
      where: {
        conversaId,
        status: 'OFERECIDA',
        createdAt: { gt: new Date(agora.getTime() - PROPOSTA_EM_ABERTO_HORAS * 60 * MINUTO_MS) },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  private async liberarAbertas(conversaId: string): Promise<void> {
    await this.txHost.tx.propostaAgendaIa.updateMany({
      where: { conversaId, status: 'OFERECIDA' },
      data: { status: 'LIBERADA' },
    });
  }

  private async marcar(id: string, status: 'LIBERADA' | 'CONFIRMADA'): Promise<void> {
    await this.txHost.tx.propostaAgendaIa.update({ where: { id }, data: { status } });
  }
}

/** Item pelo código do prompt; sem código e com uma única opção, ela mesma. */
function escolher<T>(mapa: ReadonlyMap<string, T>, codigo: string | null | undefined): T | null {
  if (codigo) return mapa.get(codigo.toUpperCase()) ?? null;
  return mapa.size === 1 ? ([...mapa.values()][0] ?? null) : null;
}

/** De quando a busca parte: o dia pedido (nunca antes de hoje) e o período, a partir de agora. */
function janelaPedida(
  agenda: AgendaIa | null,
  agora: Date,
): { de: string; periodo: PeriodoDoDia | null; depoisDe: Date } {
  const hoje = hojeNaClinica(agora);
  const de = agenda?.data && agenda.data > hoje ? agenda.data : hoje;
  return { de, periodo: agenda?.periodo ?? null, depoisDe: agora };
}

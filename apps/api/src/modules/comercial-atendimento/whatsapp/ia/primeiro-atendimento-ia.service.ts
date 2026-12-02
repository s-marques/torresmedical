import { TransactionHost } from '@nestjs-cls/transactional';
import { Injectable, Logger } from '@nestjs/common';
import {
  MENSAGEM_MIDIA_NAO_SUPORTADA,
  MENSAGEM_PROTOCOLO_RISCO,
  MENSAGEM_TRANSFERENCIA,
  type DecisaoIa,
} from '@torres/shared';
import type { Prisma } from '../../../../generated/prisma/client';
import { EventPublisher } from '../../../../common/messaging/event-publisher';
import type { PrismaAdapter } from '../../../../common/prisma/prisma-transaction';
import { BypassAgenteService } from '../../../configuracoes-gestao/bypass-agente/bypass-agente.service';
import { AgenteInstrucoesExtrasService } from '../../../configuracoes-gestao/instrucoes-agente/agente-instrucoes-extras.service';
import { AgenteInstrucoesService } from '../../../configuracoes-gestao/instrucoes-agente/agente-instrucoes.service';
import { BaseConhecimentoService } from '../../../configuracoes-gestao/base-conhecimento/base-conhecimento.service';
import type { MensagemProvedorIa } from '../../../painel/assistente/provedor-ia';
import { AtendimentoHumanoService } from '../atendimento-humano.service';
import { COMANDO_ENVIAR_MENSAGEM } from '../atendimento-whatsapp.service';
import { AgendamentoIaService } from './agendamento-ia.service';
import { AnalisadorIaService } from './analisador-ia.service';
import { decidir, decisaoDireta, type DecisaoDoAtendimento } from './decisor-ia';
import { LeadsWhatsappService } from './leads-whatsapp.service';
import { detectarRiscoClinico } from './risco-clinico';

/** Fato publicado pela integração com o provedor quando chega uma mensagem (só ids). */
export const EVENTO_MENSAGEM_RECEBIDA = 'comercial.whatsapp.mensagem-recebida';

/** Mensagens anteriores da conversa enviadas ao modelo como contexto. */
export const MENSAGENS_DE_CONTEXTO = 12;

export interface MensagemRecebida {
  conversaId: string;
  mensagemId: string;
}

const COM_CONTATO_E_CANAL = {
  contato: true,
  canal: { select: { profissionalId: true } },
} satisfies Prisma.ConversaWhatsappInclude;

type ConversaDoBot = Prisma.ConversaWhatsappGetPayload<{ include: typeof COM_CONTATO_E_CANAL }>;

export type ResultadoProcessamento = 'IGNORADA' | DecisaoIa;

/**
 * Motor de conversa da IA de primeiro atendimento (issue #174). Para cada mensagem recebida de uma
 * conversa em `BOT`: confere bypass e risco, carrega o script publicado e a base indexada, pede a
 * análise ao modelo e executa a decisão (responder, transferir, criar lead). Cada mensagem gera no
 * máximo uma decisão (`decisoes_ia_whatsapp.mensagem_id` é único).
 *
 * Privacidade: nome, telefone e dados do paciente não vão ao modelo (só o texto da conversa), e o
 * conteúdo das mensagens nunca vai para log.
 */
@Injectable()
export class PrimeiroAtendimentoIaService {
  private readonly logger = new Logger(PrimeiroAtendimentoIaService.name);

  constructor(
    private readonly txHost: TransactionHost<PrismaAdapter>,
    private readonly events: EventPublisher,
    private readonly bypass: BypassAgenteService,
    private readonly instrucoes: AgenteInstrucoesService,
    private readonly extras: AgenteInstrucoesExtrasService,
    private readonly base: BaseConhecimentoService,
    private readonly analisador: AnalisadorIaService,
    private readonly leads: LeadsWhatsappService,
    private readonly agendaIa: AgendamentoIaService,
    private readonly humano: AtendimentoHumanoService,
  ) {}

  async processar({ conversaId, mensagemId }: MensagemRecebida): Promise<ResultadoProcessamento> {
    const tx = this.txHost.tx;
    const [conversa, mensagem] = await Promise.all([
      tx.conversaWhatsapp.findUnique({ where: { id: conversaId }, include: COM_CONTATO_E_CANAL }),
      tx.mensagemWhatsapp.findUnique({ where: { id: mensagemId } }),
    ]);
    if (!conversa || !mensagem || mensagem.conversaId !== conversa.id) return 'IGNORADA';
    if (mensagem.direcao !== 'RECEBIDA' || conversa.status !== 'BOT') return 'IGNORADA';
    if (await tx.decisaoIaWhatsapp.findUnique({ where: { mensagemId } })) return 'IGNORADA';
    // Chegou outra mensagem depois desta: a mais nova responde com o contexto completo.
    const maisNova = await tx.mensagemWhatsapp.count({
      where: { conversaId, direcao: 'RECEBIDA', enviadaEm: { gt: mensagem.enviadaEm } },
    });
    if (maisNova > 0) return 'IGNORADA';

    const decisao = await this.decisao(conversa, mensagem);
    const negocioId = decisao.criarLead
      ? await this.leads.criarParaConversa(
          conversaId,
          conversa.contato.nome,
          decisao.servico ?? decisao.profissionalDesejado,
        )
      : null;

    if (decisao.texto) await this.responder(conversaId, decisao.texto);
    if (decisao.transferir) {
      await this.humano.registrarTransferencia({
        conversaId,
        motivo: decisao.motivoTransferencia,
        intencao: decisao.intencao,
        profissionalDesejado: decisao.profissionalDesejado,
        servico: decisao.servico,
      });
    }
    await tx.decisaoIaWhatsapp.create({
      data: {
        conversaId,
        mensagemId,
        intencao: decisao.intencao,
        decisao: decisao.decisao,
        motivoTransferencia: decisao.motivoTransferencia,
        profissionalDesejado: decisao.profissionalDesejado,
        servico: decisao.servico,
        negocioId,
        agendamentoId: decisao.agendamentoId ?? null,
      },
    });
    // Só ids e o tipo da decisão: nada do conteúdo da conversa.
    this.logger.log(`IA WhatsApp: conversa ${conversaId} → ${decisao.decisao}`);
    return decisao.decisao;
  }

  private async decisao(
    conversa: ConversaDoBot,
    mensagem: { tipo: string; conteudo: string },
  ): Promise<DecisaoDoAtendimento> {
    if (await this.bypass.telefoneEmBypass(conversa.contato.telefone)) {
      return decisaoDireta('TRANSFERIU', 'NUMERO_EM_BYPASS', null);
    }
    if (mensagem.tipo !== 'TEXTO') {
      return decisaoDireta('TRANSFERIU', 'MIDIA_NAO_SUPORTADA', MENSAGEM_MIDIA_NAO_SUPORTADA);
    }
    if (detectarRiscoClinico(mensagem.conteudo)) {
      return decisaoDireta('RISCO', 'RISCO_CLINICO', MENSAGEM_PROTOCOLO_RISCO, 'RISCO_CLINICO');
    }
    const instrucao = await this.instrucoes.ativaPublicada();
    if (!instrucao) return decisaoDireta('TRANSFERIU', 'IA_INDISPONIVEL', MENSAGEM_TRANSFERENCIA);

    const conversaDaAgenda = {
      id: conversa.id,
      pacienteId: conversa.contato.pacienteId,
      profissionalDoCanal: conversa.canal.profissionalId,
    };
    const [extras, documentos, historico, agenda] = await Promise.all([
      this.extras.ativas(),
      this.base.indexadosParaIa(conversa.canal.profissionalId),
      this.historico(conversa.id),
      this.agendaIa.contexto(conversaDaAgenda),
    ]);
    const analise = await this.analisador.analisar({
      instrucao,
      extras,
      documentos,
      historico: historico.mensagens,
      primeiraResposta: !historico.iaJaRespondeu,
      pacienteCadastrado: conversa.contato.pacienteId !== null,
      agenda: agenda.prompt,
    });
    if (analise.tipo === 'indisponivel') {
      return decisaoDireta('TRANSFERIU', 'IA_INDISPONIVEL', MENSAGEM_TRANSFERENCIA);
    }
    if (analise.tipo === 'invalida') {
      return decisaoDireta('TRANSFERIU', 'RESPOSTA_INVALIDA', MENSAGEM_TRANSFERENCIA);
    }
    const daAgenda = await this.agendaIa.tratar(conversaDaAgenda, analise.resposta, agenda);
    return daAgenda ?? decidir(analise.resposta);
  }

  private async historico(
    conversaId: string,
  ): Promise<{ mensagens: MensagemProvedorIa[]; iaJaRespondeu: boolean }> {
    const recentes = await this.txHost.tx.mensagemWhatsapp.findMany({
      where: { conversaId, tipo: 'TEXTO' },
      orderBy: { enviadaEm: 'desc' },
      take: MENSAGENS_DE_CONTEXTO,
      select: { direcao: true, autor: true, conteudo: true },
    });
    const ordenadas = recentes.reverse().filter((m) => m.conteudo.trim() !== '');
    return {
      mensagens: ordenadas.map((m) => ({
        papel: m.direcao === 'RECEBIDA' ? 'user' : 'assistant',
        conteudo: m.conteudo,
      })),
      iaJaRespondeu: ordenadas.some((m) => m.autor === 'ASSISTENTE_VIRTUAL'),
    };
  }

  /** Grava a resposta identificada como IA e pede o envio ao provedor. */
  private async responder(conversaId: string, texto: string): Promise<void> {
    const tx = this.txHost.tx;
    const enviadaEm = new Date();
    const mensagem = await tx.mensagemWhatsapp.create({
      data: {
        conversaId,
        direcao: 'ENVIADA',
        autor: 'ASSISTENTE_VIRTUAL',
        status: 'PENDENTE',
        tipo: 'TEXTO',
        conteudo: texto,
        enviadaEm,
      },
    });
    await tx.conversaWhatsapp.update({
      where: { id: conversaId },
      data: { ultimaMensagemEm: enviadaEm },
    });
    await this.events.publish(COMANDO_ENVIAR_MENSAGEM, { mensagemId: mensagem.id });
  }
}

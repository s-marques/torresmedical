import { TransactionHost } from '@nestjs-cls/transactional';
import { Injectable } from '@nestjs/common';
import { normalizarTelefoneWhatsapp } from '@torres/shared';
import { EventPublisher } from '../../../common/messaging/event-publisher';
import type { PrismaAdapter } from '../../../common/prisma/prisma-transaction';
import { COMANDO_ENVIAR_MENSAGEM } from './atendimento-whatsapp.service';

export interface MensagemSaida {
  canalId: string;
  /** Vazio quando o destinatário não é paciente (ex.: o profissional). */
  pacienteId?: string;
  nome: string;
  telefone: string;
  conteudo: string;
}

/**
 * Mensagens que o sistema manda sozinho (campanhas e mensagens automáticas). Grava a mensagem
 * "Pendente" na conversa do paciente no canal e publica `comercial.whatsapp.enviar-mensagem`,
 * como o envio do atendente; quem fala com o provedor é o `EnvioWhatsappService` (#376).
 */
@Injectable()
export class MensagensSaidaWhatsappService {
  constructor(
    private readonly txHost: TransactionHost<PrismaAdapter>,
    private readonly events: EventPublisher,
  ) {}

  /**
   * O telefone pediu para não receber mensagens automáticas (opt-out, #177)? Campanhas,
   * confirmações e pesquisas conferem antes de gravar; cobrança e avisos de contrato não.
   */
  async contatoEmOptOut(telefone: string): Promise<boolean> {
    const contato = await this.txHost.tx.contatoWhatsapp.findUnique({
      where: { telefone: normalizarTelefoneWhatsapp(telefone) },
      select: { optOutEm: true },
    });
    return contato?.optOutEm != null;
  }

  /** Devolve o id da mensagem gravada. */
  async registrar(saida: MensagemSaida): Promise<string> {
    const tx = this.txHost.tx;
    const telefone = normalizarTelefoneWhatsapp(saida.telefone);
    const contato = await tx.contatoWhatsapp.upsert({
      where: { telefone },
      create: { telefone, nome: saida.nome, pacienteId: saida.pacienteId },
      update: {},
    });
    // Usa a conversa aberta do contato no canal; sem ela, abre uma já finalizada, para não
    // entrar na fila de atendimento. A resposta do cliente reabre a conversa (#376).
    const conversa =
      (await tx.conversaWhatsapp.findFirst({
        where: { contatoId: contato.id, canalId: saida.canalId, status: { not: 'FINALIZADA' } },
        orderBy: { createdAt: 'desc' },
      })) ??
      (await tx.conversaWhatsapp.create({
        data: { contatoId: contato.id, canalId: saida.canalId, status: 'FINALIZADA' },
      }));
    return this.gravar(conversa.id, saida.conteudo);
  }

  /**
   * Resposta automática numa conversa que já existe (segunda pergunta da pesquisa NPS, #410).
   * Devolve `null` se o contato pediu para não receber mensagens (opt-out).
   */
  async registrarNaConversa(conversaId: string, conteudo: string): Promise<string | null> {
    const conversa = await this.txHost.tx.conversaWhatsapp.findUnique({
      where: { id: conversaId },
      select: { contato: { select: { optOutEm: true } } },
    });
    if (!conversa || conversa.contato.optOutEm) return null;
    return this.gravar(conversaId, conteudo);
  }

  private async gravar(conversaId: string, conteudo: string): Promise<string> {
    const tx = this.txHost.tx;
    const enviadaEm = new Date();
    const mensagem = await tx.mensagemWhatsapp.create({
      data: {
        conversaId,
        direcao: 'ENVIADA',
        autor: 'CAMPANHA',
        status: 'PENDENTE',
        tipo: 'TEXTO',
        conteudo,
        enviadaEm,
      },
    });
    await tx.conversaWhatsapp.update({
      where: { id: conversaId },
      data: { ultimaMensagemEm: enviadaEm },
    });
    await this.events.publish(COMANDO_ENVIAR_MENSAGEM, { mensagemId: mensagem.id });
    return mensagem.id;
  }
}

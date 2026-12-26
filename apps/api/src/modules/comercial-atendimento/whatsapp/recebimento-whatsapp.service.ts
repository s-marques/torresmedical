import { TransactionHost } from '@nestjs-cls/transactional';
import { Injectable } from '@nestjs/common';
import type {
  ContatoWhatsapp,
  ConversaWhatsapp,
  MensagemWhatsappStatus,
} from '../../../generated/prisma/client';
import { AuditService } from '../../../common/audit/audit.service';
import { EventPublisher } from '../../../common/messaging/event-publisher';
import type { PrismaAdapter } from '../../../common/prisma/prisma-transaction';
import {
  EventosWhatsappRecebidosService,
  type MensagemGuardada,
} from '../../configuracoes-gestao/conexao-whatsapp/eventos-whatsapp-recebidos.service';
import type { ReciboProvedor } from '../../configuracoes-gestao/conexao-whatsapp/provedores/eventos-provedor';
import { PesquisaNpsService } from '../pesquisa-nps/pesquisa-nps.service';
import { EVENTO_MENSAGEM_RECEBIDA } from './ia/primeiro-atendimento-ia.service';
import { gravarTelefoneWhatsapp, variantesTelefoneWhatsapp } from './telefone-whatsapp';

/** Usuário do audit_log no que chega pelo provedor (sem request HTTP). */
const USUARIO_SISTEMA = 'system';

/** Status que cada confirmação pode substituir: o status só anda para a frente. */
const ANTERIORES: Record<ReciboProvedor['estado'], MensagemWhatsappStatus[]> = {
  ENTREGUE: ['PENDENTE', 'ENVIADA', 'FALHA'],
  LIDA: ['PENDENTE', 'ENVIADA', 'ENTREGUE', 'FALHA'],
};

export type ResultadoRecebimento = 'GRAVADA' | 'DUPLICADA' | 'RECIBO' | 'JA_PROCESSADO';

/**
 * Mensagens e confirmações que chegam pelo webhook do canal (issue #376), lidas da caixa de
 * entrada do configuracoes-gestao. Decisões do dev:
 * - Nota que responde a uma pesquisa NPS é gravada na pesquisa, sem reabrir a conversa nem
 *   acionar a IA (#410).
 * - Contato sem conversa, ou com a última finalizada: a mensagem do cliente abre (ou reabre) a
 *   conversa com a IA (`BOT`); se ela não souber responder, transfere para a recepção.
 * - O que é enviado do próprio celular do número entra com o autor `CELULAR`, sem contar como não
 *   lida e sem acionar a IA.
 * - A mesma mensagem reenviada pelo provedor não duplica (id do provedor no canal).
 * - Confirmação de entrega e leitura atualiza o ✓✓ das mensagens enviadas.
 * Telefone e conteúdo nunca vão para o log nem para a fila; a auditoria leva só ids e status.
 */
@Injectable()
export class RecebimentoWhatsappService {
  constructor(
    private readonly txHost: TransactionHost<PrismaAdapter>,
    private readonly recebidos: EventosWhatsappRecebidosService,
    private readonly events: EventPublisher,
    private readonly audit: AuditService,
    private readonly pesquisas: PesquisaNpsService,
  ) {}

  async processar(eventoId: string): Promise<ResultadoRecebimento> {
    const registro = await this.recebidos.ler(eventoId);
    if (!registro) {
      await this.recebidos.remover(eventoId);
      return 'JA_PROCESSADO';
    }
    const { canalId, evento } = registro;
    let resultado: ResultadoRecebimento;
    if (evento.tipo === 'RECIBO') {
      await this.registrarRecibo(canalId, evento);
      resultado = 'RECIBO';
    } else {
      resultado = (await this.registrarMensagem(canalId, evento)) ? 'GRAVADA' : 'DUPLICADA';
    }
    await this.recebidos.remover(eventoId);
    return resultado;
  }

  /** Devolve o id da mensagem gravada, ou `null` se ela já estava na conversa. */
  async registrarMensagem(canalId: string, recebida: MensagemGuardada): Promise<string | null> {
    const tx = this.txHost.tx;
    const duplicada = await tx.mensagemWhatsapp.findFirst({
      where: { idExterno: recebida.idExterno, conversa: { canalId } },
      select: { id: true },
    });
    if (duplicada) return null;

    const contato = await this.contato(recebida);
    // Nota da pesquisa NPS (#410) não é pedido de atendimento: não reabre conversa nem aciona a IA.
    const respondeuPesquisa =
      !recebida.deMim &&
      recebida.tipoMensagem === 'TEXTO' &&
      (await this.pesquisas.responderPeloWhatsapp({
        canalId,
        telefone: recebida.telefone,
        texto: recebida.conteudo,
      }));
    const conversa = await this.conversa(contato.id, canalId, recebida.deMim || respondeuPesquisa);
    const arquivoId =
      recebida.midia?.arquivoId ??
      (recebida.midia?.url ? await this.recebidos.baixarMidia(recebida.midia) : null);
    const respondeA = recebida.respondeAIdExterno
      ? await tx.mensagemWhatsapp.findFirst({
          where: { conversaId: conversa.id, idExterno: recebida.respondeAIdExterno },
          select: { id: true },
        })
      : null;

    const mensagem = await tx.mensagemWhatsapp.create({
      data: {
        conversaId: conversa.id,
        direcao: recebida.deMim ? 'ENVIADA' : 'RECEBIDA',
        autor: recebida.deMim ? 'CELULAR' : 'CLIENTE',
        status: 'ENVIADA',
        tipo: recebida.tipoMensagem,
        conteudo: recebida.conteudo,
        duracaoSegundos: recebida.duracaoSegundos,
        respondeAId: respondeA?.id ?? null,
        idExterno: recebida.idExterno,
        arquivoId,
        midiaIndisponivel: recebida.midia !== null && !arquivoId,
        enviadaEm: recebida.enviadaEm,
      },
    });
    const maisRecente =
      !conversa.ultimaMensagemEm || recebida.enviadaEm > conversa.ultimaMensagemEm;
    await tx.conversaWhatsapp.update({
      where: { id: conversa.id },
      data: {
        ...(maisRecente ? { ultimaMensagemEm: recebida.enviadaEm } : {}),
        ...(recebida.deMim ? {} : { naoLidas: { increment: 1 } }),
      },
    });
    await this.audit.record({
      action: 'CREATE',
      entity: 'MensagemWhatsapp',
      entityId: mensagem.id,
      after: {
        id: mensagem.id,
        conversaId: conversa.id,
        direcao: mensagem.direcao,
        autor: mensagem.autor,
        tipo: mensagem.tipo,
        idExterno: mensagem.idExterno,
      },
      userId: USUARIO_SISTEMA,
    });
    if (!recebida.deMim && !respondeuPesquisa) {
      await this.events.publish(
        EVENTO_MENSAGEM_RECEBIDA,
        { conversaId: conversa.id, mensagemId: mensagem.id },
        { userId: USUARIO_SISTEMA },
      );
    }
    return mensagem.id;
  }

  async registrarRecibo(canalId: string, recibo: ReciboProvedor): Promise<number> {
    const tx = this.txHost.tx;
    const mensagens = await tx.mensagemWhatsapp.findMany({
      where: {
        idExterno: { in: recibo.idsExternos },
        direcao: 'ENVIADA',
        status: { in: ANTERIORES[recibo.estado] },
        conversa: { canalId },
      },
      select: { id: true, status: true },
    });
    if (mensagens.length === 0) return 0;
    await tx.mensagemWhatsapp.updateMany({
      where: { id: { in: mensagens.map((m) => m.id) } },
      data: { status: recibo.estado },
    });
    for (const mensagem of mensagens) {
      await this.audit.record({
        action: 'UPDATE',
        entity: 'MensagemWhatsapp',
        entityId: mensagem.id,
        before: { status: mensagem.status },
        after: { status: recibo.estado },
        userId: USUARIO_SISTEMA,
      });
    }
    return mensagens.length;
  }

  /**
   * Contato pelo número, com ou sem o 9º dígito (o WhatsApp de números antigos vem sem ele). O
   * contato fica com o número como o WhatsApp mandou, que é o que entrega a resposta (#384).
   */
  private async contato(recebida: MensagemGuardada): Promise<ContatoWhatsapp> {
    const tx = this.txHost.tx;
    let existente = await tx.contatoWhatsapp.findFirst({
      where: { telefone: { in: variantesTelefoneWhatsapp(recebida.telefone) } },
      orderBy: { createdAt: 'asc' },
    });
    if (existente && (await gravarTelefoneWhatsapp(tx, this.audit, existente, recebida.telefone))) {
      existente = { ...existente, telefone: recebida.telefone };
    }
    if (existente) {
      if (!existente.nome && recebida.nomePerfil) {
        const atualizado = await tx.contatoWhatsapp.update({
          where: { id: existente.id },
          data: { nome: recebida.nomePerfil },
        });
        // audit_log é restrito ao administrador, como nas alterações pela tela.
        await this.audit.record({
          action: 'UPDATE',
          entity: 'ContatoWhatsapp',
          entityId: existente.id,
          before: { nome: existente.nome },
          after: { nome: atualizado.nome },
          userId: USUARIO_SISTEMA,
        });
        return atualizado;
      }
      return existente;
    }
    const contato = await tx.contatoWhatsapp.create({
      data: { telefone: recebida.telefone, nome: recebida.nomePerfil },
    });
    await this.audit.record({
      action: 'CREATE',
      entity: 'ContatoWhatsapp',
      entityId: contato.id,
      after: { id: contato.id },
      userId: USUARIO_SISTEMA,
    });
    return contato;
  }

  /**
   * Conversa aberta do contato no canal. Sem ela, a mensagem do cliente reabre a última (ex.: a
   * da campanha que ele respondeu) ou abre uma nova, as duas com a IA. Mensagem do próprio
   * celular não reabre: entra na última conversa, ou numa nova já finalizada.
   */
  private async conversa(
    contatoId: string,
    canalId: string,
    deMim: boolean,
  ): Promise<ConversaWhatsapp> {
    const tx = this.txHost.tx;
    const aberta = await tx.conversaWhatsapp.findFirst({
      where: { contatoId, canalId, status: { not: 'FINALIZADA' } },
      orderBy: { createdAt: 'desc' },
    });
    if (aberta) return aberta;
    const ultima = await tx.conversaWhatsapp.findFirst({
      where: { contatoId, canalId },
      orderBy: { createdAt: 'desc' },
    });
    if (ultima && deMim) return ultima;
    if (ultima) {
      const reaberta = await tx.conversaWhatsapp.update({
        where: { id: ultima.id },
        data: {
          status: 'BOT',
          atendenteId: null,
          aguardandoHumanoDesde: null,
          alertaSemRespostaEm: null,
        },
      });
      await this.audit.record({
        action: 'UPDATE',
        entity: 'ConversaWhatsapp',
        entityId: ultima.id,
        before: { status: ultima.status },
        after: { status: reaberta.status },
        userId: USUARIO_SISTEMA,
      });
      return reaberta;
    }
    const nova = await tx.conversaWhatsapp.create({
      data: { contatoId, canalId, status: deMim ? 'FINALIZADA' : 'BOT' },
    });
    await this.audit.record({
      action: 'CREATE',
      entity: 'ConversaWhatsapp',
      entityId: nova.id,
      after: { id: nova.id, contatoId, canalId, status: nova.status },
      userId: USUARIO_SISTEMA,
    });
    return nova;
  }
}

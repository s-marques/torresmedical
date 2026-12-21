import { TransactionHost } from '@nestjs-cls/transactional';
import { Injectable } from '@nestjs/common';
import type {
  CanaisParaIniciarConversa,
  CanalParaIniciarConversa,
  IniciarConversaEmOutroCanalInput,
} from '@torres/shared';
import { RequestContextService } from '../../../common/context/request-context.service';
import { BusinessException } from '../../../common/errors/api.exception';
import type { PrismaAdapter } from '../../../common/prisma/prisma-transaction';
import { CanaisWhatsappService } from '../../configuracoes-gestao/canais-whatsapp/canais-whatsapp.service';
import {
  AtendimentoWhatsappService,
  type ConversaWhatsappDetalheDto,
} from './atendimento-whatsapp.service';

/**
 * "Iniciar conversa" numa conversa Finalizada (issue #404, decisões do dev):
 * - Canal conectado: reabre a mesma conversa, já em atendimento com o usuário.
 * - Canal desconectado (ex.: "Legado", das conversas migradas): abre outra conversa com o mesmo
 *   contato num canal conectado; a antiga fica como histórico.
 * Nunca há duas conversas não finalizadas do contato no mesmo canal. Nada é enviado ao cliente.
 */
@Injectable()
export class IniciarConversaWhatsappService {
  constructor(
    private readonly txHost: TransactionHost<PrismaAdapter>,
    private readonly atendimento: AtendimentoWhatsappService,
    private readonly canais: CanaisWhatsappService,
    private readonly contexto: RequestContextService,
  ) {}

  async canaisParaIniciar(id: string): Promise<CanaisParaIniciarConversa> {
    const { contato } = await this.atendimento.detalhe(id);
    return { canais: await this.canaisDoContato(contato.id) };
  }

  /** Finalizada → Em Atendimento, com o usuário como atendente. O histórico e as tags continuam. */
  async reabrir(id: string): Promise<ConversaWhatsappDetalheDto> {
    const conversa = await this.finalizada(id);
    await this.garantirCanalLivre(conversa.contato.id, conversa.canal.id);
    await this.txHost.tx.conversaWhatsapp.update({
      where: { id },
      data: {
        status: 'EM_ATENDIMENTO',
        atendenteId: this.contexto.getUserId() ?? null,
        aguardandoHumanoDesde: null,
        alertaSemRespostaEm: null,
      },
    });
    return this.atendimento.detalhe(id);
  }

  /** Nova conversa com o contato da finalizada, em outro canal. Devolve a conversa criada. */
  async iniciarEmOutroCanal(
    id: string,
    { canalId }: IniciarConversaEmOutroCanalInput,
  ): Promise<ConversaWhatsappDetalheDto> {
    const { contato } = await this.finalizada(id);
    await this.garantirCanalLivre(contato.id, canalId);
    const criada = await this.txHost.tx.conversaWhatsapp.create({
      data: {
        contatoId: contato.id,
        canalId,
        status: 'EM_ATENDIMENTO',
        atendenteId: this.contexto.getUserId() ?? null,
      },
      select: { id: true },
    });
    return this.atendimento.detalhe(criada.id);
  }

  private async finalizada(id: string): Promise<ConversaWhatsappDetalheDto> {
    const conversa = await this.atendimento.detalhe(id);
    if (conversa.status !== 'FINALIZADA') {
      throw new BusinessException(
        'CONVERSA_NAO_FINALIZADA',
        'Só é possível iniciar conversa a partir de uma conversa finalizada.',
        { status: 409 },
      );
    }
    return conversa;
  }

  /** O canal está conectado, o usuário tem acesso e o contato não tem outra conversa nele. */
  private async garantirCanalLivre(contatoId: string, canalId: string): Promise<void> {
    const canal = (await this.canaisDoContato(contatoId)).find((c) => c.id === canalId);
    if (!canal) {
      throw new BusinessException(
        'CANAL_WHATSAPP_DESCONECTADO',
        'O canal do WhatsApp não está conectado.',
        { status: 409 },
      );
    }
    if (canal.conversaAberta) {
      throw new BusinessException(
        'CONVERSA_CONTATO_EM_ANDAMENTO',
        'Já existe uma conversa em andamento com este contato neste canal.',
        { status: 409 },
      );
    }
  }

  private async canaisDoContato(contatoId: string): Promise<CanalParaIniciarConversa[]> {
    const canais = await this.canais.conectados();
    const abertas = await this.txHost.tx.conversaWhatsapp.findMany({
      where: {
        contatoId,
        canalId: { in: canais.map((canal) => canal.id) },
        status: { not: 'FINALIZADA' },
      },
      select: { id: true, status: true, canalId: true },
      // A mais recente fica por último e vale no Map.
      orderBy: { createdAt: 'asc' },
    });
    const porCanal = new Map(abertas.map(({ canalId, ...aberta }) => [canalId, aberta]));
    return canais.map(({ id, nome, numero }) => ({
      id,
      nome,
      numero,
      conversaAberta: porCanal.get(id) ?? null,
    }));
  }
}

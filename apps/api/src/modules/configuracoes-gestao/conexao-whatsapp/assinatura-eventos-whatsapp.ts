import { Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { ClsService } from 'nestjs-cls';
import { ConexaoCanalWhatsappService } from './conexao-canal-whatsapp.service';

/**
 * Na subida da API, regrava o webhook e os eventos das instâncias que já existem nos provedores
 * (issue #376): os canais conectados antes passam a receber mensagens sem ler outro QR Code. Roda
 * em segundo plano e só com `WHATSAPP_WEBHOOK_BASE_URL` (sem ela não há webhook).
 */
@Injectable()
export class AssinaturaEventosWhatsapp implements OnApplicationBootstrap {
  private readonly logger = new Logger(AssinaturaEventosWhatsapp.name);

  constructor(
    private readonly cls: ClsService,
    private readonly conexao: ConexaoCanalWhatsappService,
  ) {}

  onApplicationBootstrap(): void {
    if (!process.env.WHATSAPP_WEBHOOK_BASE_URL?.trim()) return;
    void this.rodar();
  }

  /** Público para os testes. Nunca lança: o erro fica no log, só com o tipo. */
  async rodar(): Promise<number> {
    try {
      const total = await this.cls.run(() => this.conexao.assinarEventosDosCanais());
      if (total > 0) this.logger.log({ total }, 'Eventos do webhook do WhatsApp atualizados');
      return total;
    } catch (erro) {
      this.logger.error(
        { erro: erro instanceof Error ? erro.name : 'Erro' },
        'Falha ao atualizar os eventos do webhook do WhatsApp',
      );
      return 0;
    }
  }
}

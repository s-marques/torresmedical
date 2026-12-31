import { TransactionHost } from '@nestjs-cls/transactional';
import { Injectable, type OnModuleInit } from '@nestjs/common';
import { AtendimentoWhatsappService } from './whatsapp/atendimento-whatsapp.service';
import type { PrismaAdapter } from '../../common/prisma/prisma-transaction';
import { ArquivoAcessoRegistry } from '../../common/storage/arquivo-acesso.registry';

/** Quem pode ver os arquivos deste módulo: permissão da tela, escopo e vínculo atual. */
@Injectable()
export class WhatsappArquivosAcesso implements OnModuleInit {
  constructor(
    private readonly txHost: TransactionHost<PrismaAdapter>,
    private readonly registro: ArquivoAcessoRegistry,
    private readonly atendimento: AtendimentoWhatsappService,
  ) {}

  onModuleInit(): void {
    this.registro.registrar('whatsapp-midia', async (arquivoId, usuario) => {
      if (!usuario.permissoes.has('comercial-atendimento.whatsapp.ver')) return false;
      return this.atendimento.temAcessoAMidia(arquivoId);
    });
  }
}

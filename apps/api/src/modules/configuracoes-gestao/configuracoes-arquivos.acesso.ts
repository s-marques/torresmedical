import { TransactionHost } from '@nestjs-cls/transactional';
import { Injectable, type OnModuleInit } from '@nestjs/common';
import type { PrismaAdapter } from '../../common/prisma/prisma-transaction';
import { ArquivoAcessoRegistry } from '../../common/storage/arquivo-acesso.registry';

/** Quem pode ver os arquivos deste módulo: permissão da tela, escopo e vínculo atual. */
@Injectable()
export class ConfiguracoesArquivosAcesso implements OnModuleInit {
  constructor(
    private readonly txHost: TransactionHost<PrismaAdapter>,
    private readonly registro: ArquivoAcessoRegistry,
  ) {}

  onModuleInit(): void {
    // Avatar e logo aparecem em todas as telas: basta a sessão, só para o que está em uso.
    this.registro.registrar(
      'avatar',
      async (id) => (await this.txHost.tx.usuario.count({ where: { avatarArquivoId: id } })) > 0,
    );
    this.registro.registrar(
      'logo-empresa',
      async (id) => (await this.txHost.tx.empresa.count({ where: { logoArquivoId: id } })) > 0,
    );
  }
}

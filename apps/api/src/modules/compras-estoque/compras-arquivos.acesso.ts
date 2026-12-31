import { TransactionHost } from '@nestjs-cls/transactional';
import { Injectable, type OnModuleInit } from '@nestjs/common';
import type { PrismaAdapter } from '../../common/prisma/prisma-transaction';
import { ArquivoAcessoRegistry } from '../../common/storage/arquivo-acesso.registry';

/** Quem pode ver os arquivos deste módulo: permissão da tela, escopo e vínculo atual. */
@Injectable()
export class ComprasArquivosAcesso implements OnModuleInit {
  constructor(
    private readonly txHost: TransactionHost<PrismaAdapter>,
    private readonly registro: ArquivoAcessoRegistry,
  ) {}

  onModuleInit(): void {
    this.registro.registrar('nota-fiscal-compra', async (arquivoNfId, usuario) => {
      if (!usuario.permissoes.has('compras-estoque.entrada-compras.ver')) return false;
      const where = { arquivoNfId, deletedAt: null };
      return (await this.txHost.tx.compra.count({ where })) > 0;
    });
  }
}

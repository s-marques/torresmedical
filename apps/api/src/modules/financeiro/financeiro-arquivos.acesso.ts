import { TransactionHost } from '@nestjs-cls/transactional';
import { Injectable, type OnModuleInit } from '@nestjs/common';
import type { PrismaAdapter } from '../../common/prisma/prisma-transaction';
import { ArquivoAcessoRegistry } from '../../common/storage/arquivo-acesso.registry';

/** Quem pode ver os arquivos deste módulo: permissão da tela, escopo e vínculo atual. */
@Injectable()
export class FinanceiroArquivosAcesso implements OnModuleInit {
  constructor(
    private readonly txHost: TransactionHost<PrismaAdapter>,
    private readonly registro: ArquivoAcessoRegistry,
  ) {}

  onModuleInit(): void {
    this.registro.registrar('documento-conta-pagar', async (arquivoId, usuario) => {
      const pode =
        usuario.permissoes.has('financeiro.contas-pagar.ver') ||
        usuario.permissoes.has('financeiro.contas-pagar.aprovar');
      if (!pode) return false;
      const where = { arquivoId, deletedAt: null, contaPagar: { deletedAt: null } };
      return (await this.txHost.tx.contaPagarAnexo.count({ where })) > 0;
    });
    this.registro.registrar('comprovante-conta-pagar', async (comprovanteArquivoId, usuario) => {
      const pode =
        usuario.permissoes.has('financeiro.contas-pagar.ver') ||
        usuario.permissoes.has('financeiro.contas-pagar.aprovar');
      if (!pode) return false;
      const where = { comprovanteArquivoId, deletedAt: null, contaPagar: { deletedAt: null } };
      return (await this.txHost.tx.contaPagarBaixa.count({ where })) > 0;
    });
  }
}

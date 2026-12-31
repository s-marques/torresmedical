import { TransactionHost } from '@nestjs-cls/transactional';
import { Injectable, type OnModuleInit } from '@nestjs/common';
import { AtendimentoAcessoService } from './prontuarios/atendimento-acesso.service';
import type { PrismaAdapter } from '../../common/prisma/prisma-transaction';
import { ArquivoAcessoRegistry } from '../../common/storage/arquivo-acesso.registry';

/** Quem pode ver os arquivos deste módulo: permissão da tela, escopo e vínculo atual. */
@Injectable()
export class ProntuarioArquivosAcesso implements OnModuleInit {
  constructor(
    private readonly txHost: TransactionHost<PrismaAdapter>,
    private readonly registro: ArquivoAcessoRegistry,
    private readonly acesso: AtendimentoAcessoService,
  ) {}

  onModuleInit(): void {
    this.registro.registrar('anexo-atendimento', async (arquivoId, usuario) => {
      if (!usuario.permissoes.has('consultorio-assistencial.prontuarios.ver')) return false;
      const anexo = await this.txHost.tx.atendimentoAnexo.findFirst({
        where: { arquivoId, deletedAt: null },
        select: { atendimentoId: true, atendimento: { select: { pacienteId: true } } },
      });
      if (!anexo) return false;
      // Confere paciente e escopo, e registra o acesso ao prontuário.
      await this.acesso.carregar(anexo.atendimento.pacienteId, anexo.atendimentoId, 'ANEXOS');
      return true;
    });
  }
}

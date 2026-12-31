import { TransactionHost } from '@nestjs-cls/transactional';
import { Injectable, type OnModuleInit } from '@nestjs/common';
import { EscopoDadosService } from '../../common/auth/escopo-dados.service';
import type { PrismaAdapter } from '../../common/prisma/prisma-transaction';
import { ArquivoAcessoRegistry } from '../../common/storage/arquivo-acesso.registry';

/** Quem pode ver os arquivos deste módulo: permissão da tela, escopo e vínculo atual. */
@Injectable()
export class ProfissionaisArquivosAcesso implements OnModuleInit {
  constructor(
    private readonly txHost: TransactionHost<PrismaAdapter>,
    private readonly registro: ArquivoAcessoRegistry,
    private readonly escopo: EscopoDadosService,
  ) {}

  onModuleInit(): void {
    const colunas = {
      'foto-profissional': 'fotoArquivoId',
      'logo-receita': 'logoReceitaArquivoId',
    } as const;
    for (const [uso, coluna] of Object.entries(colunas)) {
      this.registro.registrar(uso as keyof typeof colunas, async (id, usuario) => {
        if (!usuario.permissoes.has('gestao-profissionais.profissionais.ver')) return false;
        const where = { [coluna]: id, deletedAt: null };
        return (await this.txHost.tx.profissional.count({ where })) > 0;
      });
    }
    this.registro.registrar('documento-profissional', async (arquivoId, usuario) => {
      if (!usuario.permissoes.has('gestao-profissionais.profissionais.ver')) return false;
      const documento = await this.txHost.tx.profissionalDocumento.findFirst({
        where: { arquivoId, deletedAt: null },
        select: { profissionalId: true },
      });
      if (!documento) return false;
      this.escopo.garantirProfissional(documento.profissionalId);
      return true;
    });
    this.registro.registrar('contrato-sala', async (pdfArquivoId, usuario) => {
      if (!usuario.permissoes.has('gestao-profissionais.salas.ver')) return false;
      const contrato = await this.txHost.tx.contratoSala.findFirst({
        where: { pdfArquivoId, deletedAt: null },
        select: { profissionalId: true },
      });
      if (!contrato) return false;
      this.escopo.garantirProfissional(contrato.profissionalId);
      return true;
    });
  }
}

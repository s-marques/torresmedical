import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import {
  ContextoMigracao,
  type AvisoMigracao,
  type ClientePrisma,
  type ContagemEntidade,
  type LinhaReconciliacao,
  type RecusaMigracao,
} from './contexto-migracao';
import { planoDeCarga, type EntidadeLegado } from './plano-de-carga';

/** A migração inteira pode ser longa: o padrão do Prisma (5 s) não serve. */
const TIMEOUT_TRANSACAO_MS = 60 * 60 * 1000;

export interface OpcoesMigracao {
  entidades: readonly EntidadeLegado[];
  /** Executa tudo e desfaz no fim; o relatório mostra o que seria gravado. */
  dryRun?: boolean;
  /** Linhas de cada tabela no legado (`select count(*)`), para o relatório de reconciliação. */
  contagensLegado?: Record<string, number>;
}

export interface RelatorioMigracao {
  dryRun: boolean;
  /** Ordem em que as entidades devem ser carregadas. */
  ordem: string[];
  contagens: Record<string, ContagemEntidade>;
  reconciliacao: LinhaReconciliacao[];
  /** Linhas do legado que não migraram, com o motivo (só ids, sem dados pessoais). */
  recusas: RecusaMigracao[];
  avisos: AvisoMigracao[];
}

/** Sinaliza o fim do dry-run para desfazer a transação, carregando o relatório. */
class DesfazerDryRun extends Error {
  constructor(readonly relatorio: RelatorioMigracao) {
    super('dry-run');
  }
}

/**
 * Base do script de migração do legado (#178): de-para id legado → uuid, ordem de carga por
 * dependência, dry-run e reconciliação. Não pertence a nenhum módulo de negócio: grava nas tabelas
 * pelos delegates do Prisma informados em cada `EntidadeLegado`.
 */
@Injectable()
export class MigracaoLegadoService {
  constructor(private readonly prisma: PrismaService) {}

  /** Plano de carga validado (dependências existentes, sem ciclo). */
  planejar(entidades: readonly EntidadeLegado[]): EntidadeLegado[] {
    return planoDeCarga(entidades);
  }

  /**
   * Roda `carga` numa transação única. Com `dryRun`, ou se `carga` lançar erro, nada é gravado.
   */
  async executar(
    opcoes: OpcoesMigracao,
    carga: (contexto: ContextoMigracao, ordem: EntidadeLegado[]) => Promise<void>,
  ): Promise<RelatorioMigracao> {
    const ordem = this.planejar(opcoes.entidades);
    const dryRun = opcoes.dryRun ?? false;
    try {
      return await this.prisma.$transaction(
        async (tx) => {
          const contexto = new ContextoMigracao(tx as unknown as ClientePrisma, ordem);
          await carga(contexto, ordem);
          const relatorio: RelatorioMigracao = {
            dryRun,
            ordem: ordem.map((e) => e.nome),
            contagens: Object.fromEntries(contexto.contagens),
            reconciliacao: await contexto.reconciliar(opcoes.contagensLegado ?? {}),
            recusas: contexto.recusas,
            avisos: contexto.avisos,
          };
          if (dryRun) throw new DesfazerDryRun(relatorio);
          return relatorio;
        },
        { timeout: TIMEOUT_TRANSACAO_MS, maxWait: 30_000 },
      );
    } catch (erro) {
      if (erro instanceof DesfazerDryRun) return erro.relatorio;
      throw erro;
    }
  }
}

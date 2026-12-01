import type { PrismaService } from '../prisma/prisma.service';
import { MigracaoLegadoError } from './migracao-legado.error';
import type { EntidadeLegado } from './plano-de-carga';

/** Cliente de uma transação do Prisma (ou o próprio client). */
export type ClientePrisma = Pick<PrismaService, 'migracaoLegadoId'> & Record<string, unknown>;

interface DelegateMigravel {
  findUnique(args: { where: { id: string } }): Promise<unknown>;
  create(args: { data: Record<string, unknown> }): Promise<{ id: string }>;
  update(args: { where: { id: string }; data: Record<string, unknown> }): Promise<unknown>;
}

export type IdLegado = number | bigint;

export interface ResultadoUpsert {
  novoId: string;
  acao: 'criado' | 'atualizado';
}

export interface ContagemEntidade {
  criados: number;
  atualizados: number;
}

export interface AvisoMigracao {
  entidade: string;
  legadoId: string;
  mensagem: string;
}

export interface LinhaReconciliacao {
  entidade: string;
  legado: number;
  novo: number;
  diferenca: number;
}

/** Janela em que uma data do legado é considerada plausível; fora dela vira aviso no relatório. */
export const ANO_MINIMO_PLAUSIVEL = 2000;
export const ANOS_FUTURO_PLAUSIVEL = 5;

function paraBigInt(valor: IdLegado): bigint {
  if (typeof valor === 'bigint') return valor;
  if (!Number.isSafeInteger(valor)) {
    throw new MigracaoLegadoError('LEGADO_ID_INVALIDO', `Id do legado inválido: ${valor}`);
  }
  return BigInt(valor);
}

/**
 * Operações disponíveis dentro de uma migração (`MigracaoLegadoService.executar`): todas rodam na
 * mesma transação, então o modo dry-run enxerga o que gravou e desfaz tudo no fim.
 */
export class ContextoMigracao {
  readonly contagens = new Map<string, ContagemEntidade>();
  readonly avisos: AvisoMigracao[] = [];
  private readonly porNome: Map<string, EntidadeLegado>;

  constructor(
    private readonly tx: ClientePrisma,
    entidades: readonly EntidadeLegado[],
    private readonly agora: () => Date = () => new Date(),
  ) {
    this.porNome = new Map(entidades.map((e) => [e.nome, e]));
    for (const e of entidades) this.contagens.set(e.nome, { criados: 0, atualizados: 0 });
  }

  /**
   * Cria o registro do legado ou, se já foi migrado, atualiza o mesmo registro: reexecutar não
   * duplica. `dados` é o payload do Prisma (FKs já resolvidas por `resolverNovoId`); datas originais
   * podem ir em `createdAt`/`updatedAt`.
   */
  async upsertPorLegadoId(
    entidade: string,
    legadoId: IdLegado,
    dados: Record<string, unknown>,
  ): Promise<ResultadoUpsert> {
    const definicao = this.definicao(entidade);
    const id = paraBigInt(legadoId);
    const delegate = this.delegate(definicao);

    const existente = await this.tx.migracaoLegadoId.findUnique({
      where: { entidade_legadoId: { entidade, legadoId: id } },
    });
    const contagem = this.contagens.get(entidade)!;

    if (existente && (await delegate.findUnique({ where: { id: existente.novoId } }))) {
      await delegate.update({ where: { id: existente.novoId }, data: dados });
      await this.tx.migracaoLegadoId.update({
        where: { id: existente.id },
        data: { migradoEm: this.agora() },
      });
      contagem.atualizados++;
      return { novoId: existente.novoId, acao: 'atualizado' };
    }

    const criado = await delegate.create({ data: dados });
    if (existente) {
      // De-para órfão (registro novo apagado depois): aponta para o registro recriado.
      await this.tx.migracaoLegadoId.update({
        where: { id: existente.id },
        data: { novoId: criado.id, novoModelo: definicao.modelo, migradoEm: this.agora() },
      });
    } else {
      await this.tx.migracaoLegadoId.create({
        data: { entidade, legadoId: id, novoModelo: definicao.modelo, novoId: criado.id },
      });
    }
    contagem.criados++;
    return { novoId: criado.id, acao: 'criado' };
  }

  /** uuid novo do registro migrado; falha se a entidade-pai ainda não foi carregada. */
  async resolverNovoId(entidade: string, legadoId: IdLegado): Promise<string> {
    this.definicao(entidade);
    const registro = await this.tx.migracaoLegadoId.findUnique({
      where: { entidade_legadoId: { entidade, legadoId: paraBigInt(legadoId) } },
    });
    if (!registro) {
      throw new MigracaoLegadoError(
        'DEPENDENCIA_NAO_MIGRADA',
        `${entidade} #${legadoId} ainda não foi migrado (carregue as entidades na ordem do plano)`,
      );
    }
    return registro.novoId;
  }

  /** Igual a `resolverNovoId`, mas devolve `null` quando a FK do legado é nula. */
  async resolverNovoIdOpcional(
    entidade: string,
    legadoId: IdLegado | null | undefined,
  ): Promise<string | null> {
    return legadoId == null ? null : this.resolverNovoId(entidade, legadoId);
  }

  /** Registra aviso (sem interromper) quando a data está fora da janela plausível. */
  conferirData(entidade: string, legadoId: IdLegado, campo: string, data: Date | null): void {
    if (!data) return;
    const ano = data.getUTCFullYear();
    const limite = this.agora().getUTCFullYear() + ANOS_FUTURO_PLAUSIVEL;
    if (ano < ANO_MINIMO_PLAUSIVEL || ano > limite) {
      this.avisos.push({
        entidade,
        legadoId: String(legadoId),
        mensagem: `${campo} fora da janela ${ANO_MINIMO_PLAUSIVEL}–${limite}: ${data.toISOString()}`,
      });
    }
  }

  /** Contagem legado × novo por entidade (o "novo" é o que o de-para tem hoje). */
  async reconciliar(contagensLegado: Record<string, number>): Promise<LinhaReconciliacao[]> {
    const linhas: LinhaReconciliacao[] = [];
    for (const nome of this.porNome.keys()) {
      const novo = await this.tx.migracaoLegadoId.count({ where: { entidade: nome } });
      const legado = contagensLegado[nome] ?? 0;
      linhas.push({ entidade: nome, legado, novo, diferenca: legado - novo });
    }
    return linhas;
  }

  private definicao(entidade: string): EntidadeLegado {
    const definicao = this.porNome.get(entidade);
    if (!definicao) {
      throw new MigracaoLegadoError(
        'ENTIDADE_DESCONHECIDA',
        `Entidade não registrada: ${entidade}`,
      );
    }
    return definicao;
  }

  private delegate(definicao: EntidadeLegado): DelegateMigravel {
    const delegate = this.tx[definicao.modelo] as DelegateMigravel | undefined;
    if (!delegate || typeof delegate.create !== 'function') {
      throw new MigracaoLegadoError(
        'MODELO_INEXISTENTE',
        `Modelo do Prisma inexistente: ${definicao.modelo}`,
      );
    }
    return delegate;
  }
}

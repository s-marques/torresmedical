import { Prisma } from '../../generated/prisma/client';
import { SYSTEM_USER_ID } from '../audit/audit.constants';
import { toAuditJson } from '../audit/audit-json';
import type { PrismaService } from '../prisma/prisma.service';
import { MigracaoLegadoError } from './migracao-legado.error';
import type { EntidadeLegado } from './plano-de-carga';

/** Cliente de uma transação do Prisma (ou o próprio client). */
export type ClientePrisma = Pick<PrismaService, 'migracaoLegadoId' | 'auditLog'> &
  Record<string, unknown>;

interface DelegateMigravel {
  findUnique(args: { where: { id: string } }): Promise<unknown>;
  create(args: { data: Record<string, unknown> }): Promise<{ id: string }>;
  update(args: { where: { id: string }; data: Record<string, unknown> }): Promise<unknown>;
}

export type IdLegado = number | bigint | string;

export interface ResultadoUpsert {
  novoId: string;
  acao: 'criado' | 'atualizado' | 'inalterado';
}

export interface ContagemEntidade {
  criados: number;
  atualizados: number;
  /** Já migrado e sem diferença: não é regravado nem auditado de novo. */
  inalterados: number;
  /** Registro que já existia no sistema novo (casado pela chave natural): só o de-para é gravado. */
  vinculados: number;
  /** Linhas do legado que não migraram; o motivo fica em `recusas`. */
  recusados: number;
}

export interface AvisoMigracao {
  entidade: string;
  legadoId: string;
  mensagem: string;
}

/** Linha do legado que não migrou. O motivo é um código estável, sem dados pessoais. */
export interface RecusaMigracao {
  entidade: string;
  legadoId: string;
  motivo: string;
}

export interface LinhaReconciliacao {
  entidade: string;
  legado: number;
  /** Registros do legado com de-para (criados, atualizados ou vinculados). */
  novo: number;
  recusados: number;
  /** `legado - novo`. */
  diferenca: number;
  /** `legado - novo - recusados`: deve ser zero (critério de aceite da #178). */
  naoExplicado: number;
}

export interface AuditoriaMigracao {
  action: 'CREATE' | 'UPDATE';
  entity: string;
  entityId: string;
  before?: unknown;
  after?: unknown;
}

/** Janela em que uma data do legado é considerada plausível; fora dela vira aviso no relatório. */
export const ANO_MINIMO_PLAUSIVEL = 2000;
export const ANOS_FUTURO_PLAUSIVEL = 5;

function paraBigInt(valor: IdLegado): bigint {
  if (typeof valor === 'bigint') return valor;
  if (typeof valor === 'string') {
    if (!/^\d{1,19}$/.test(valor)) {
      throw new MigracaoLegadoError('LEGADO_ID_INVALIDO', `Id do legado inválido: ${valor}`);
    }
    return BigInt(valor);
  }
  if (!Number.isSafeInteger(valor)) {
    throw new MigracaoLegadoError('LEGADO_ID_INVALIDO', `Id do legado inválido: ${valor}`);
  }
  return BigInt(valor);
}

/** Nome da entidade no audit_log: o informado ou o model do Prisma em PascalCase. */
export function entidadeDeAuditoria(definicao: EntidadeLegado): string {
  return (
    definicao.auditoria ?? definicao.modelo.charAt(0).toUpperCase() + definicao.modelo.slice(1)
  );
}

const NUMERO_DECIMAL = /^-?\d+(\.\d+)?$/;

/** Valor comparável: o JSON da auditoria, com decimal em número ("290.00" e Decimal(290) empatam). */
function comparavel(valor: unknown): string {
  const json = toAuditJson(valor);
  return JSON.stringify(
    typeof json === 'string' && NUMERO_DECIMAL.test(json) ? Number(json) : chavesOrdenadas(json),
  );
}

/** O jsonb do Postgres reordena as chaves dos objetos: a comparação não depende da ordem. */
function chavesOrdenadas(valor: unknown): unknown {
  if (Array.isArray(valor)) return valor.map(chavesOrdenadas);
  if (valor === null || typeof valor !== 'object') return valor;
  return Object.fromEntries(
    Object.keys(valor)
      .sort((a, b) => a.localeCompare(b))
      .map((chave) => [chave, chavesOrdenadas((valor as Record<string, unknown>)[chave])]),
  );
}

/** Algum campo de `dados` difere do registro gravado. */
export function mudou(anterior: unknown, dados: Record<string, unknown>): boolean {
  const atual = (anterior ?? {}) as Record<string, unknown>;
  return Object.entries(dados).some(
    ([campo, valor]) => comparavel(valor) !== comparavel(atual[campo]),
  );
}

function jsonOuNulo(valor: unknown): Prisma.InputJsonValue | typeof Prisma.DbNull {
  return toAuditJson(valor) ?? Prisma.DbNull;
}

/**
 * Operações disponíveis dentro de uma migração (`MigracaoLegadoService.executar`): todas rodam na
 * mesma transação, então o modo dry-run enxerga o que gravou e desfaz tudo no fim.
 * Cada criação e alteração grava o `audit_log` com o usuário `system` (CLAUDE.md, seção 4:
 * operação em lote sem request HTTP).
 */
export class ContextoMigracao {
  readonly contagens = new Map<string, ContagemEntidade>();
  readonly avisos: AvisoMigracao[] = [];
  readonly recusas: RecusaMigracao[] = [];
  private readonly porNome: Map<string, EntidadeLegado>;

  constructor(
    private readonly tx: ClientePrisma,
    entidades: readonly EntidadeLegado[],
    private readonly agora: () => Date = () => new Date(),
  ) {
    this.porNome = new Map(entidades.map((e) => [e.nome, e]));
    for (const e of entidades) {
      this.contagens.set(e.nome, {
        criados: 0,
        atualizados: 0,
        inalterados: 0,
        vinculados: 0,
        recusados: 0,
      });
    }
  }

  /**
   * Client da transação, para leituras (chave natural) e escritas que o contexto não cobre (ex.:
   * vínculos N:N). Quem escreve por aqui audita com `auditar`.
   */
  get prisma(): Prisma.TransactionClient {
    return this.tx as unknown as Prisma.TransactionClient;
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
    const auditoria = entidadeDeAuditoria(definicao);

    const existente = await this.tx.migracaoLegadoId.findUnique({
      where: { entidade_legadoId: { entidade, legadoId: id } },
    });
    const contagem = this.contagens.get(entidade)!;
    const anterior = existente
      ? await delegate.findUnique({ where: { id: existente.novoId } })
      : null;

    if (existente && anterior) {
      if (!mudou(anterior, dados)) {
        contagem.inalterados++;
        return { novoId: existente.novoId, acao: 'inalterado' };
      }
      const depois = await delegate.update({ where: { id: existente.novoId }, data: dados });
      await this.tx.migracaoLegadoId.update({
        where: { id: existente.id },
        data: { migradoEm: this.agora() },
      });
      await this.auditar({
        action: 'UPDATE',
        entity: auditoria,
        entityId: existente.novoId,
        before: anterior,
        after: depois,
      });
      contagem.atualizados++;
      return { novoId: existente.novoId, acao: 'atualizado' };
    }

    const criado = await delegate.create({ data: dados });
    await this.gravarDePara(definicao, id, criado.id, existente?.id);
    await this.auditar({ action: 'CREATE', entity: auditoria, entityId: criado.id, after: criado });
    contagem.criados++;
    return { novoId: criado.id, acao: 'criado' };
  }

  /**
   * Liga o id do legado a um registro que já existe no sistema novo (casado pela chave natural,
   * como o código da origem ou o e-mail do usuário). Não altera o registro: só o de-para.
   */
  async vincular(entidade: string, legadoId: IdLegado, novoId: string): Promise<void> {
    const definicao = this.definicao(entidade);
    const id = paraBigInt(legadoId);
    const existente = await this.tx.migracaoLegadoId.findUnique({
      where: { entidade_legadoId: { entidade, legadoId: id } },
    });
    if (existente?.novoId === novoId) {
      await this.tx.migracaoLegadoId.update({
        where: { id: existente.id },
        data: { migradoEm: this.agora() },
      });
    } else {
      await this.gravarDePara(definicao, id, novoId, existente?.id);
    }
    this.contagens.get(entidade)!.vinculados++;
  }

  /**
   * Linha do legado que vira registro de chave composta, sem `id` no novo (ex.: tag da conversa).
   * `criarSeFaltar` cria o registro e o devolve, ou devolve `null` se ele já existe. O de-para e a
   * auditoria apontam para `novoIdReferencia` (o registro-pai). Já existente na primeira carga
   * conta como vinculado; ao reexecutar, como inalterado.
   */
  async registrarComposto(
    entidade: string,
    legadoId: IdLegado,
    novoIdReferencia: string,
    criarSeFaltar: () => Promise<unknown>,
  ): Promise<void> {
    const definicao = this.definicao(entidade);
    const id = paraBigInt(legadoId);
    const existente = await this.tx.migracaoLegadoId.findUnique({
      where: { entidade_legadoId: { entidade, legadoId: id } },
    });
    const criado = await criarSeFaltar();
    if (criado) {
      await this.auditar({
        action: 'CREATE',
        entity: entidadeDeAuditoria(definicao),
        entityId: novoIdReferencia,
        after: criado,
      });
    }
    if (existente?.novoId !== novoIdReferencia) {
      await this.gravarDePara(definicao, id, novoIdReferencia, existente?.id);
    }
    const contagem = this.contagens.get(entidade)!;
    if (criado) contagem.criados++;
    else if (existente) contagem.inalterados++;
    else contagem.vinculados++;
  }

  /** Cria um registro sem id do legado (ex.: especialidade citada só por nome), com auditoria. */
  async criarAuditado(
    modelo: string,
    entidadeAuditoria: string,
    dados: Record<string, unknown>,
  ): Promise<{ id: string }> {
    const delegate = this.delegate({ nome: modelo, modelo });
    const criado = await delegate.create({ data: dados });
    await this.auditar({
      action: 'CREATE',
      entity: entidadeAuditoria,
      entityId: criado.id,
      after: criado,
    });
    return criado;
  }

  /** Grava o `audit_log` da migração (usuário `system`, sem request). */
  async auditar(registro: AuditoriaMigracao): Promise<void> {
    await this.tx.auditLog.create({
      data: {
        userId: SYSTEM_USER_ID,
        action: registro.action,
        entity: registro.entity,
        entityId: registro.entityId,
        before: jsonOuNulo(registro.before),
        after: jsonOuNulo(registro.after),
        requestId: null,
        ip: null,
      },
    });
  }

  /** Registra a linha do legado que não migrou, com um código de motivo (vai para a conciliação). */
  recusar(entidade: string, legadoId: IdLegado, motivo: string): void {
    this.definicao(entidade);
    this.recusas.push({ entidade, legadoId: String(legadoId), motivo });
    this.contagens.get(entidade)!.recusados++;
  }

  /** Aviso no relatório, sem interromper a carga. A mensagem não deve levar dado pessoal. */
  avisar(entidade: string, legadoId: IdLegado, mensagem: string): void {
    this.avisos.push({ entidade, legadoId: String(legadoId), mensagem });
  }

  /** uuid novo do registro migrado; falha se a entidade-pai ainda não foi carregada. */
  async resolverNovoId(entidade: string, legadoId: IdLegado): Promise<string> {
    const novoId = await this.novoIdSeMigrado(entidade, legadoId);
    if (!novoId) {
      throw new MigracaoLegadoError(
        'DEPENDENCIA_NAO_MIGRADA',
        `${entidade} #${legadoId} ainda não foi migrado (carregue as entidades na ordem do plano)`,
      );
    }
    return novoId;
  }

  /** Igual a `resolverNovoId`, mas devolve `null` quando a FK do legado é nula. */
  async resolverNovoIdOpcional(
    entidade: string,
    legadoId: IdLegado | null | undefined,
  ): Promise<string | null> {
    return legadoId == null ? null : this.resolverNovoId(entidade, legadoId);
  }

  /** uuid novo, ou `null` se o registro do legado não tem de-para (recusado ou ainda não carregado). */
  async novoIdSeMigrado(entidade: string, legadoId: IdLegado): Promise<string | null> {
    this.definicao(entidade);
    const registro = await this.tx.migracaoLegadoId.findUnique({
      where: { entidade_legadoId: { entidade, legadoId: paraBigInt(legadoId) } },
    });
    return registro?.novoId ?? null;
  }

  /**
   * Registro que já existia no sistema novo e a que o id do legado deve ficar só vinculado
   * (`vincular`), sem ser alterado: na primeira carga, o que `buscar` encontra pela chave natural;
   * ao reexecutar, o do de-para quando ele não foi criado pela migração (sem `CREATE` do `system`
   * no `audit_log`). `null` quando o registro é (ou será) da migração e pode ser gravado.
   */
  async vinculoExistente(
    entidade: string,
    legadoId: IdLegado,
    buscar: () => Promise<string | null>,
  ): Promise<string | null> {
    const novoId = await this.novoIdSeMigrado(entidade, legadoId);
    if (!novoId) return buscar();
    const criadoPelaMigracao = await this.tx.auditLog.findFirst({
      where: {
        action: 'CREATE',
        userId: SYSTEM_USER_ID,
        entity: entidadeDeAuditoria(this.definicao(entidade)),
        entityId: novoId,
      },
      select: { id: true },
    });
    return criadoPelaMigracao ? null : novoId;
  }

  /**
   * uuid novo de um registro migrado por **outro domínio** (ex.: o paciente, na carga da agenda).
   * Só lê o de-para; `null` se o registro não migrou (recusado lá).
   */
  async idDeOutroDominio(entidade: string, legadoId: IdLegado): Promise<string | null> {
    const registro = await this.tx.migracaoLegadoId.findUnique({
      where: { entidade_legadoId: { entidade, legadoId: paraBigInt(legadoId) } },
    });
    return registro?.novoId ?? null;
  }

  /**
   * Para a carga quando um domínio anterior ainda não rodou: alguma das `entidades` não tem
   * de-para. A carga de um domínio só lê o de-para dos outros, então a ordem dos domínios importa.
   */
  async exigirDominio(dominio: string, entidades: readonly string[]): Promise<void> {
    const faltando: string[] = [];
    for (const entidade of entidades) {
      const total = await this.tx.migracaoLegadoId.count({ where: { entidade } });
      if (total === 0) faltando.push(entidade);
    }
    if (faltando.length > 0) {
      throw new MigracaoLegadoError(
        'DOMINIO_PRE_REQUISITO',
        `Rode o domínio ${dominio} antes (sem de-para de ${faltando.join(', ')})`,
      );
    }
  }

  /** Registra aviso (sem interromper) quando a data está fora da janela plausível. */
  conferirData(entidade: string, legadoId: IdLegado, campo: string, data: Date | null): void {
    if (!data) return;
    const ano = data.getUTCFullYear();
    const limite = this.agora().getUTCFullYear() + ANOS_FUTURO_PLAUSIVEL;
    if (ano < ANO_MINIMO_PLAUSIVEL || ano > limite) {
      this.avisar(
        entidade,
        legadoId,
        `${campo} fora da janela ${ANO_MINIMO_PLAUSIVEL}–${limite}: ${data.toISOString()}`,
      );
    }
  }

  /** Contagem legado × novo por entidade (o "novo" é o que o de-para tem hoje). */
  async reconciliar(contagensLegado: Record<string, number>): Promise<LinhaReconciliacao[]> {
    const linhas: LinhaReconciliacao[] = [];
    for (const nome of this.porNome.keys()) {
      const novo = await this.tx.migracaoLegadoId.count({ where: { entidade: nome } });
      const legado = contagensLegado[nome] ?? 0;
      const recusados = this.contagens.get(nome)!.recusados;
      linhas.push({
        entidade: nome,
        legado,
        novo,
        recusados,
        diferenca: legado - novo,
        naoExplicado: legado - novo - recusados,
      });
    }
    return linhas;
  }

  private async gravarDePara(
    definicao: EntidadeLegado,
    legadoId: bigint,
    novoId: string,
    deParaId: string | undefined,
  ): Promise<void> {
    if (deParaId) {
      // De-para órfão (registro novo apagado depois) ou religado: aponta para o registro atual.
      await this.tx.migracaoLegadoId.update({
        where: { id: deParaId },
        data: { novoId, novoModelo: definicao.modelo, migradoEm: this.agora() },
      });
      return;
    }
    await this.tx.migracaoLegadoId.create({
      data: { entidade: definicao.nome, legadoId, novoModelo: definicao.modelo, novoId },
    });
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

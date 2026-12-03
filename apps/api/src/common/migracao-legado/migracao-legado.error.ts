export type CodigoMigracaoLegado =
  | 'ENTIDADE_DUPLICADA'
  | 'ENTIDADE_DESCONHECIDA'
  | 'DEPENDENCIA_CIRCULAR'
  | 'DEPENDENCIA_DESCONHECIDA'
  | 'DEPENDENCIA_NAO_MIGRADA'
  | 'MODELO_INEXISTENTE'
  | 'LEGADO_ID_INVALIDO'
  | 'EMPRESA_INEXISTENTE'
  | 'DOMINIO_DESCONHECIDO'
  | 'CONFIGURACAO_AUSENTE'
  | 'DOMINIO_PRE_REQUISITO';

/**
 * Erro da ferramenta de migração (roda em script, sem HTTP): por isso não é `BusinessException`
 * nem tem tradução no front.
 */
export class MigracaoLegadoError extends Error {
  constructor(
    readonly codigo: CodigoMigracaoLegado,
    mensagem: string,
  ) {
    super(mensagem);
    this.name = 'MigracaoLegadoError';
  }
}

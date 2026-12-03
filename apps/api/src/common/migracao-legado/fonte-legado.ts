import { Client, types, type CustomTypesConfig } from 'pg';

/**
 * Leitura do banco do legado (DrIntelli restaurado do backup). As cargas da #178 só leem por aqui:
 * nada é gravado no legado.
 */
export interface FonteLegado {
  /** Linhas de uma consulta parametrizada (`$1`, `$2`…). */
  consultar<T>(sql: string, parametros?: readonly unknown[]): Promise<T[]>;
  encerrar(): Promise<void>;
}

/** OIDs do Postgres lidos como texto: `timestamp` sem fuso e `date` (ver `datas-legado.ts`). */
const OID_DATE = 1082;
const OID_TIMESTAMP = 1114;

/**
 * Sem conversão automática para `Date`: o `Date` criado no fuso do processo embute um deslocamento.
 * As datas chegam como texto e `converterTimestampLegado`/`converterDataLegado` fazem a conversão.
 */
export const TIPOS_LEGADO: CustomTypesConfig = {
  getTypeParser: ((oid: number, formato?: 'text' | 'binary') =>
    oid === OID_DATE || oid === OID_TIMESTAMP
      ? (valor: string) => valor
      : types.getTypeParser(oid, formato)) as CustomTypesConfig['getTypeParser'],
};

/**
 * Conexão com o Postgres do legado. A sessão abre em modo somente leitura
 * (`default_transaction_read_only`): mesmo um SQL errado não altera o legado.
 */
export class FonteLegadoPg implements FonteLegado {
  private readonly cliente: Client;
  private conectado: Promise<unknown> | null = null;

  constructor(connectionString: string) {
    this.cliente = new Client({
      connectionString,
      options: '-c default_transaction_read_only=on',
      types: TIPOS_LEGADO,
      application_name: 'torres-migracao-legado',
    });
  }

  async consultar<T>(sql: string, parametros: readonly unknown[] = []): Promise<T[]> {
    this.conectado ??= this.cliente.connect();
    await this.conectado;
    const resultado = await this.cliente.query(sql, [...parametros]);
    return resultado.rows as T[];
  }

  async encerrar(): Promise<void> {
    if (this.conectado) await this.cliente.end();
  }
}

/**
 * Contagem de linhas no legado por entidade, para a reconciliação. Cada consulta recebe o tenant
 * em `$1` e devolve `total`. As consultas vêm de listas fixas no código, nunca de entrada externa.
 */
export async function contarNoLegado(
  fonte: FonteLegado,
  tenantId: number,
  consultas: Readonly<Record<string, string>>,
): Promise<Record<string, number>> {
  const contagens: Record<string, number> = {};
  for (const [entidade, sql] of Object.entries(consultas)) {
    const [linha] = await fonte.consultar<{ total: string }>(sql, [tenantId]);
    contagens[entidade] = Number(linha?.total ?? 0);
  }
  return contagens;
}

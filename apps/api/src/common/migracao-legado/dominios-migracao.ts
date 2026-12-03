import {
  ENTIDADES_CADASTROS,
  carregarCadastros,
  contagensCadastros,
  type OpcoesCarga,
} from './carga-cadastros';
import type { ContextoMigracao } from './contexto-migracao';
import type { FonteLegado } from './fonte-legado';
import { MigracaoLegadoError } from './migracao-legado.error';
import type { MigracaoLegadoService, RelatorioMigracao } from './migracao-legado.service';
import type { EntidadeLegado } from './plano-de-carga';

/**
 * Um domínio da migração (#178): um grupo de entidades carregado de uma vez, numa transação. As
 * entregas seguintes (agenda e prontuário, financeiro, contratos…) acrescentam domínios aqui.
 */
export interface DominioMigracao {
  descricao: string;
  entidades: readonly EntidadeLegado[];
  contagens(fonte: FonteLegado, opcoes: OpcoesCarga): Promise<Record<string, number>>;
  carga(ctx: ContextoMigracao, fonte: FonteLegado, opcoes: OpcoesCarga): Promise<void>;
}

export const DOMINIOS_MIGRACAO = {
  cadastros: {
    descricao: 'Origens, especialidades, salas, profissionais, serviços, pacientes e usuários',
    entidades: ENTIDADES_CADASTROS,
    contagens: contagensCadastros,
    carga: carregarCadastros,
  },
} as const satisfies Record<string, DominioMigracao>;

export type NomeDominioMigracao = keyof typeof DOMINIOS_MIGRACAO;

export function dominioMigracao(nome: string): DominioMigracao {
  if (!Object.hasOwn(DOMINIOS_MIGRACAO, nome)) {
    throw new MigracaoLegadoError(
      'DOMINIO_DESCONHECIDO',
      `Domínio desconhecido: ${nome}. Disponíveis: ${Object.keys(DOMINIOS_MIGRACAO).join(', ')}`,
    );
  }
  return DOMINIOS_MIGRACAO[nome as NomeDominioMigracao];
}

export interface PedidoMigracao extends OpcoesCarga {
  dominio: string;
  dryRun: boolean;
}

/** Conta as linhas no legado, carrega o domínio e devolve o relatório de conciliação. */
export async function executarDominio(
  pedido: PedidoMigracao,
  service: MigracaoLegadoService,
  fonte: FonteLegado,
): Promise<RelatorioMigracao> {
  const dominio = dominioMigracao(pedido.dominio);
  const opcoes = { tenantId: pedido.tenantId };
  const contagensLegado = await dominio.contagens(fonte, opcoes);
  return service.executar(
    { entidades: dominio.entidades, dryRun: pedido.dryRun, contagensLegado },
    (ctx) => dominio.carga(ctx, fonte, opcoes),
  );
}

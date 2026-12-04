import {
  ENTIDADES_CADASTROS,
  carregarCadastros,
  contagensCadastros,
  type OpcoesCarga,
} from './carga-cadastros';
import { ENTIDADES_AGENDA, carregarAgenda, contagensAgenda } from './carga-agenda';
import {
  ENTIDADES_GESTAO_PROFISSIONAIS,
  carregarGestaoProfissionais,
  contagensGestaoProfissionais,
} from './carga-gestao-profissionais';
import {
  ENTIDADES_COMPRAS_ESTOQUE,
  carregarComprasEstoque,
  contagensComprasEstoque,
} from './carga-compras-estoque';
import { ENTIDADES_CATALOGOS, carregarCatalogos, contagensCatalogos } from './carga-catalogos';
import { ENTIDADES_FINANCEIRO, carregarFinanceiro, contagensFinanceiro } from './carga-financeiro';
import {
  ENTIDADES_CONFIGURACOES,
  carregarConfiguracoes,
  contagensConfiguracoes,
} from './carga-configuracoes';
import { ENTIDADES_CRM, carregarCrm, contagensCrm } from './carga-crm';
import { ENTIDADES_WHATSAPP, carregarWhatsapp, contagensWhatsapp } from './carga-whatsapp';
import { ENTIDADES_PRONTUARIO, carregarProntuario, contagensProntuario } from './carga-prontuario';
import type { ContextoMigracao } from './contexto-migracao';
import type { FonteLegado } from './fonte-legado';
import { MigracaoLegadoError } from './migracao-legado.error';
import type { MigracaoLegadoService, RelatorioMigracao } from './migracao-legado.service';
import type { EntidadeLegado } from './plano-de-carga';

/**
 * Um domínio da migração (#178): um grupo de entidades carregado de uma vez, numa transação. As
 * entregas seguintes (financeiro, contratos…) acrescentam domínios aqui. Ordem de execução:
 * cadastros → catalogos → agenda → prontuario → gestao-profissionais → financeiro → compras-estoque → whatsapp → crm → configuracoes (cada um para se os
 * domínios de que depende não rodaram).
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
  catalogos: {
    descricao: 'Formas de pagamento, categorias, fornecedores e produtos',
    entidades: ENTIDADES_CATALOGOS,
    contagens: contagensCatalogos,
    carga: carregarCatalogos,
  },
  agenda: {
    descricao:
      'Tipos, modelos de confirmação, horários, bloqueios, pacotes, agendamentos e confirmações',
    entidades: ENTIDADES_AGENDA,
    contagens: contagensAgenda,
    carga: carregarAgenda,
  },
  prontuario: {
    descricao: 'Prontuários, atendimentos sintéticos, evoluções e receitas (#290)',
    entidades: ENTIDADES_PRONTUARIO,
    contagens: contagensProntuario,
    carga: carregarProntuario,
  },
  'gestao-profissionais': {
    descricao: 'Protocolos (#289) e contratos de sala com os dias (#312)',
    entidades: ENTIDADES_GESTAO_PROFISSIONAIS,
    contagens: contagensGestaoProfissionais,
    carga: carregarGestaoProfissionais,
  },
  financeiro: {
    descricao:
      'Plano de contas, contas bancárias, funcionários, contas a receber e a pagar e receitas de profissionais (#306 a #313)',
    entidades: ENTIDADES_FINANCEIRO,
    contagens: contagensFinanceiro,
    carga: carregarFinanceiro,
  },
  'compras-estoque': {
    descricao: 'Compras e itens (#303), histórico de estoque e saldo inicial dos produtos (#304)',
    entidades: ENTIDADES_COMPRAS_ESTOQUE,
    contagens: contagensComprasEstoque,
    carga: carregarComprasEstoque,
  },
  whatsapp: {
    descricao:
      'Tags, contatos, conversas, mensagens, origem de anúncio e regras do agente (#293, #294, #297)',
    entidades: ENTIDADES_WHATSAPP,
    contagens: contagensWhatsapp,
    carga: carregarWhatsapp,
  },
  crm: {
    descricao:
      'Origens e motivos do CRM, funil, negócios, Pesquisa NPS e a mensagem automática com o histórico de envios (#295, #296, #298)',
    entidades: ENTIDADES_CRM,
    contagens: contagensCrm,
    carga: carregarCrm,
  },
  configuracoes: {
    descricao:
      'Horário de funcionamento da empresa, base de conhecimento, instruções extras e bypass do agente',
    entidades: ENTIDADES_CONFIGURACOES,
    contagens: contagensConfiguracoes,
    carga: carregarConfiguracoes,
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

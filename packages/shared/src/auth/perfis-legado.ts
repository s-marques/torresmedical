import { encontrarTelaPorRota, type TelaId } from '../menu/menu';
import {
  PERFIL_ADMINISTRADOR,
  PERFIL_COMERCIAL,
  PERFIL_FINANCEIRO,
  PERFIL_GERENCIA,
  PERFIL_MEDICO,
  PERFIL_RECEPCAO,
  type AcessosPorTela,
  type PerfilPadrao,
} from './perfis-padrao';

/**
 * Perfis do sistema legado (DrIntelli) e o seu equivalente no novo (issue #300).
 * O legado guarda por perfil só as rotas liberadas (`paginas_permitidas`), sem ação. O novo
 * trabalha com permissões `<modulo>.<recurso>.<acao>`. Fonte do mapeamento usado pela
 * migração de usuários (#178) e do documento `docs/requisitos-cliente/mapeamento-perfis-legado.md`.
 */

export const PERFIL_ASSISTENTE_ADMINISTRATIVO = 'Assistente Administrativo';
export const PERFIL_CEO_LOCATARIO = 'CEO Locatário';
export const PERFIL_MARKETING = 'Marketing';

/** Rotas liberadas por perfil do legado (`perfis.paginas_permitidas`, backup de 30/11/2026). */
const ADM = 'Administrador';
const MED = 'Médico / Profissional';
const ASS = 'Polinny (Assistente ADM)';
const COM = 'Comercial / Recepção';
const CMP = 'Compras / Estoque';
const REG = 'Regulatório / RT';
const ATE = 'Atendente';
const CEO = 'CEO Locatário';
const MKT = 'Marketing';

export type PerfilLegado =
  | typeof ADM
  | typeof MED
  | typeof ASS
  | typeof COM
  | typeof CMP
  | typeof REG
  | typeof ATE
  | typeof CEO
  | typeof MKT;

/** Cada rota do legado e os perfis que a têm em `perfis.paginas_permitidas` (backup de 30/11/2026). */
const ROTAS_E_PERFIS: readonly (readonly [string, readonly PerfilLegado[]])[] = [
  ['/', [ADM, ASS, COM, CMP, REG, MKT]],
  ['/agenda', [ADM, MED, ASS, COM, ATE, CEO, MKT]],
  ['/agentes-ia', [ADM]],
  ['/agentes-ia/instrucoes', [ADM]],
  ['/alvaras', [ADM, REG]],
  ['/assistencial/relatorios', [ADM, CEO]],
  ['/atendimento', [ADM, ASS, COM, ATE, MKT]],
  ['/atendimento-medico', [ADM, MED, CEO, MKT]],
  ['/atividades', [ADM, ASS, COM]],
  ['/baixa-insumos', [ADM, ASS, CMP]],
  ['/base-conhecimento', [ADM]],
  ['/caixas', [ADM, ASS, CEO]],
  ['/campanhas', [ADM, COM]],
  ['/categorias', [ADM, ASS, CMP]],
  ['/clientes', [ADM, ASS, COM, ATE, CEO, MKT]],
  ['/coletas-residuo', [ADM, REG]],
  ['/compras', [ADM, ASS, CMP, ATE]],
  ['/conciliacao', [ADM, ASS, CEO]],
  ['/confirmacoes', [ADM, ASS, COM, ATE, MKT]],
  ['/crm', [ADM, ASS, COM, ATE]],
  ['/crm/relatorios', [ADM, ASS, COM]],
  ['/estoque/relatorios', [ADM, ASS, CMP]],
  ['/evolucoes', [ADM, MED, CEO]],
  ['/financeiro/relatorios', [ADM, ASS, CEO]],
  ['/fiscal', [ADM, REG]],
  ['/formas-pgto', [ADM, ASS]],
  ['/fornecedores', [ADM, ASS, CMP, ATE]],
  ['/funcionarios', [ADM, REG]],
  ['/gestao/relatorios', [ADM]],
  ['/grupos-whatsapp', [ASS]],
  ['/imoveis', [ADM]],
  ['/lotes', [ADM, CMP]],
  ['/mensalidades', [ADM, ASS, COM, CEO, MKT]],
  ['/nao-conformidades', [ADM, REG]],
  ['/negocios', [ADM, ASS, COM]],
  ['/pacotes', [ADM, ASS, COM, ATE]],
  ['/pagar', [ADM, ASS, CEO]],
  ['/patrimonio', [ADM]],
  ['/pedidos-compra', [ADM, CMP]],
  ['/perfis', [ADM]],
  ['/plano-contas', [ADM, ASS]],
  ['/prestadores', [ADM, ASS]],
  ['/produtos', [ADM, ASS, CMP, ATE]],
  ['/profissionais', [ADM]],
  ['/prontuarios', [ADM, MED, CEO]],
  ['/protocolos', [ADM, MED, CEO]],
  ['/receber', [ADM, ASS, CEO]],
  ['/receita-profissionais', [ADM, ASS]],
  ['/receita-profissionais/relatorios', [ADM, ASS]],
  ['/receituarios', [ADM, MED, CEO]],
  ['/regulatorio/relatorios', [ADM, REG]],
  ['/salas', [ADM, ASS, ATE]],
  ['/servicos-profissionais', [ADM, ASS]],
  ['/settings', [ADM]],
  ['/settings/empresa', [ADM]],
  ['/soroterapia', [ADM, MED]],
  ['/treinamentos', [ADM, REG]],
  ['/usuarios', [ADM]],
  ['/veiculos', [ADM]],
  ['/vendas', [ADM, ASS, COM, CEO]],
];

const PERFIS_LEGADO: readonly PerfilLegado[] = [ADM, MED, ASS, COM, CMP, REG, ATE, CEO, MKT];

/** Rotas liberadas por perfil do legado, na ordem alfabética das rotas. */
export const PAGINAS_PERFIL_LEGADO = Object.fromEntries(
  PERFIS_LEGADO.map((perfil) => [
    perfil,
    ROTAS_E_PERFIS.filter(([, perfis]) => perfis.includes(perfil)).map(([rota]) => rota),
  ]),
) as unknown as Readonly<Record<PerfilLegado, readonly string[]>>;

export interface EquivalenciaPerfilLegado {
  /** Perfil do novo que o usuário recebe na migração. */
  perfilNovo: string;
  /** Verdadeiro quando o perfil não tem usuários e o equivalente é só o mais próximo. */
  aproximado: boolean;
  motivo: string;
}

/** Perfil do legado → perfil do novo (decisões confirmadas na issue #300). */
export const EQUIVALENCIA_PERFIL_LEGADO: Readonly<Record<PerfilLegado, EquivalenciaPerfilLegado>> =
  {
    Administrador: {
      perfilNovo: PERFIL_ADMINISTRADOR,
      aproximado: false,
      motivo: 'Acesso total nos dois sistemas.',
    },
    'Médico / Profissional': {
      perfilNovo: PERFIL_MEDICO,
      aproximado: false,
      motivo: 'Agenda e área assistencial; o novo restringe aos profissionais vinculados.',
    },
    'Polinny (Assistente ADM)': {
      perfilNovo: PERFIL_ASSISTENTE_ADMINISTRATIVO,
      aproximado: false,
      motivo: 'Perfil personalizado criado a partir das 31 rotas do legado.',
    },
    'CEO Locatário': {
      perfilNovo: PERFIL_CEO_LOCATARIO,
      aproximado: false,
      motivo: 'Perfil personalizado criado a partir das 15 rotas do legado.',
    },
    Marketing: {
      perfilNovo: PERFIL_MARKETING,
      aproximado: false,
      motivo: 'Perfil personalizado criado a partir das 7 rotas do legado.',
    },
    'Comercial / Recepção': {
      perfilNovo: PERFIL_COMERCIAL,
      aproximado: true,
      motivo: 'Sem usuários. Usa /crm, /negocios e /campanhas, que a Recepção não tem.',
    },
    'Compras / Estoque': {
      perfilNovo: PERFIL_FINANCEIRO,
      aproximado: true,
      motivo:
        'Sem usuários e sem perfil criado. O Financeiro é o que mais cobre compras e estoque.',
    },
    'Regulatório / RT': {
      perfilNovo: PERFIL_GERENCIA,
      aproximado: true,
      motivo:
        'Sem usuários e sem perfil criado. A Gerência cobre o módulo Regulatório / Qualidade.',
    },
    Atendente: {
      perfilNovo: PERFIL_RECEPCAO,
      aproximado: true,
      motivo: 'Sem usuários e sem perfil criado. Agenda, pacientes e confirmações são da Recepção.',
    },
  };

/** Perfis criados para quem os usa no legado e não tem equivalente entre os padrão. */
const ASSISTENTE_ADMINISTRATIVO: AcessosPorTela = {
  'painel.painel': 'V',
  'comercial-atendimento.pipeline': 'V',
  'comercial-atendimento.negocios': 'C',
  'comercial-atendimento.atividades': 'C',
  'comercial-atendimento.pacientes': 'E',
  'comercial-atendimento.agenda': 'E',
  'comercial-atendimento.confirmacoes': 'E',
  'comercial-atendimento.vendas-pdv': 'E',
  'comercial-atendimento.pacotes': 'V',
  'comercial-atendimento.mensalidades': 'V',
  'comercial-atendimento.whatsapp': 'C',
  'comercial-atendimento.grupos-whatsapp': 'V',
  'comercial-atendimento.relatorios': 'L',
  'consultorio-assistencial.prestadores': 'V',
  'gestao-profissionais.salas': 'V',
  'gestao-profissionais.servicos-profissionais': 'V',
  'gestao-profissionais.receita-profissionais': 'L',
  'gestao-profissionais.relatorios': 'L',
  'financeiro.caixas': 'L',
  'financeiro.contas-receber': 'E',
  'financeiro.contas-pagar': 'E',
  'financeiro.conciliacao': 'E',
  'financeiro.formas-pagamento': 'V',
  'financeiro.plano-contas': 'V',
  'financeiro.relatorios': 'L',
  'compras-estoque.entrada-compras': 'E',
  'compras-estoque.fornecedores': 'E',
  'compras-estoque.produtos-servicos': 'V',
  'compras-estoque.categorias': 'V',
  'compras-estoque.baixa-insumos': 'C',
  'compras-estoque.relatorios': 'L',
};

const CEO_LOCATARIO: AcessosPorTela = {
  'comercial-atendimento.pacientes': 'V',
  'comercial-atendimento.agenda': 'V',
  'comercial-atendimento.vendas-pdv': 'L',
  'comercial-atendimento.mensalidades': 'L',
  'consultorio-assistencial.atendimento-medico': 'V',
  'consultorio-assistencial.receituarios': 'V',
  'consultorio-assistencial.prontuarios': 'V',
  'consultorio-assistencial.evolucao-voz': 'V',
  'consultorio-assistencial.relatorios': 'L',
  'gestao-profissionais.protocolos': 'V',
  'financeiro.caixas': 'L',
  'financeiro.contas-receber': 'L',
  'financeiro.contas-pagar': 'L',
  'financeiro.conciliacao': 'L',
  'financeiro.relatorios': 'L',
};

const MARKETING: AcessosPorTela = {
  'painel.painel': 'V',
  'comercial-atendimento.pacientes': 'V',
  'comercial-atendimento.agenda': 'V',
  'comercial-atendimento.confirmacoes': 'V',
  'comercial-atendimento.mensalidades': 'V',
  'comercial-atendimento.whatsapp': 'C',
  'consultorio-assistencial.atendimento-medico': 'V',
};

/**
 * Perfis personalizados (não padrão) vindos do legado. Podem ser ajustados ou excluídos na tela
 * Perfis de Acesso. A migration só os cria se não existirem e nunca mexe em perfil já ajustado.
 */
export const PERFIS_LEGADO_PERSONALIZADOS: readonly PerfilPadrao[] = [
  {
    nome: PERFIL_ASSISTENTE_ADMINISTRATIVO,
    descricao: 'Rotina administrativa: financeiro operacional, compras, agenda e vendas',
    escopoDados: 'TODOS',
    telas: ASSISTENTE_ADMINISTRATIVO,
    extras: [],
  },
  {
    nome: PERFIL_CEO_LOCATARIO,
    descricao: 'Acompanha o financeiro e consulta o assistencial, sem editar',
    escopoDados: 'TODOS',
    telas: CEO_LOCATARIO,
    extras: [],
  },
  {
    nome: PERFIL_MARKETING,
    descricao: 'Atendimento, agenda e confirmações; consulta pacientes',
    escopoDados: 'TODOS',
    telas: MARKETING,
    extras: [],
  },
];

/** Tela do novo para uma rota do legado (a rota pode vir com espaço no fim, como no banco). */
export function telaDaRotaLegado(rota: string): TelaId | undefined {
  return encontrarTelaPorRota(rota.trim())?.id;
}

/** Rotas distintas do legado, em ordem alfabética. */
export function rotasDoLegado(): string[] {
  return ROTAS_E_PERFIS.map(([rota]) => rota);
}

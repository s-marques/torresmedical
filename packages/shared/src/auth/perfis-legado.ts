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
export const PAGINAS_PERFIL_LEGADO = {
  Administrador: [
    '/',
    '/crm',
    '/negocios',
    '/atividades',
    '/clientes',
    '/agenda',
    '/confirmacoes',
    '/vendas',
    '/pacotes',
    '/mensalidades',
    '/atendimento',
    '/campanhas',
    '/crm/relatorios',
    '/atendimento-medico',
    '/receituarios',
    '/prontuarios',
    '/evolucoes',
    '/protocolos',
    '/soroterapia',
    '/salas',
    '/profissionais',
    '/prestadores',
    '/assistencial/relatorios',
    '/caixas',
    '/receber',
    '/pagar',
    '/conciliacao',
    '/formas-pgto',
    '/plano-contas',
    '/financeiro/relatorios',
    '/servicos-profissionais',
    '/receita-profissionais',
    '/receita-profissionais/relatorios',
    '/patrimonio',
    '/imoveis',
    '/veiculos',
    '/compras',
    '/fornecedores',
    '/produtos',
    '/categorias',
    '/baixa-insumos',
    '/lotes',
    '/pedidos-compra',
    '/estoque/relatorios',
    '/alvaras',
    '/funcionarios',
    '/treinamentos',
    '/nao-conformidades',
    '/coletas-residuo',
    '/fiscal',
    '/regulatorio/relatorios',
    '/gestao/relatorios',
    '/usuarios',
    '/perfis',
    '/agentes-ia',
    '/agentes-ia/instrucoes',
    '/base-conhecimento',
    '/settings',
    '/settings/empresa',
  ],
  'Médico / Profissional': [
    '/atendimento-medico',
    '/receituarios',
    '/prontuarios',
    '/evolucoes',
    '/protocolos',
    '/soroterapia',
    '/agenda',
  ],
  'Polinny (Assistente ADM)': [
    '/caixas',
    '/receber',
    '/pagar',
    '/conciliacao',
    '/formas-pgto',
    '/plano-contas',
    '/financeiro/relatorios',
    '/servicos-profissionais',
    '/receita-profissionais',
    '/receita-profissionais/relatorios',
    '/compras',
    '/fornecedores',
    '/produtos',
    '/categorias',
    '/estoque/relatorios',
    '/',
    '/crm',
    '/clientes',
    '/negocios',
    '/salas',
    '/agenda',
    '/confirmacoes',
    '/pacotes',
    '/atendimento',
    '/grupos-whatsapp',
    '/crm/relatorios',
    '/mensalidades',
    '/prestadores',
    '/baixa-insumos',
    '/atividades',
    '/vendas',
  ],
  'Comercial / Recepção': [
    '/',
    '/crm',
    '/negocios',
    '/atividades',
    '/clientes',
    '/agenda',
    '/confirmacoes',
    '/vendas',
    '/pacotes',
    '/mensalidades',
    '/atendimento',
    '/campanhas',
    '/crm/relatorios',
  ],
  'Compras / Estoque': [
    '/',
    '/compras',
    '/fornecedores',
    '/produtos',
    '/categorias',
    '/baixa-insumos',
    '/lotes',
    '/pedidos-compra',
    '/estoque/relatorios',
  ],
  'Regulatório / RT': [
    '/',
    '/alvaras',
    '/funcionarios',
    '/treinamentos',
    '/nao-conformidades',
    '/coletas-residuo',
    '/fiscal',
    '/regulatorio/relatorios',
  ],
  Atendente: [
    '/clientes',
    '/confirmacoes',
    '/agenda',
    '/pacotes',
    '/atendimento',
    '/compras',
    '/produtos',
    '/fornecedores',
    '/crm',
    '/salas',
  ],
  'CEO Locatário': [
    '/mensalidades',
    '/clientes',
    '/agenda',
    '/vendas',
    '/atendimento-medico',
    '/prontuarios',
    '/protocolos',
    '/receituarios',
    '/assistencial/relatorios',
    '/evolucoes',
    '/pagar',
    '/receber',
    '/caixas',
    '/conciliacao',
    '/financeiro/relatorios',
  ],
  Marketing: [
    '/atendimento',
    '/agenda',
    '/clientes',
    '/confirmacoes',
    '/mensalidades',
    '/atendimento-medico',
    '/',
  ],
} as const satisfies Record<string, readonly string[]>;

export type PerfilLegado = keyof typeof PAGINAS_PERFIL_LEGADO;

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

/** Rotas distintas do legado, na ordem em que aparecem. */
export function rotasDoLegado(): string[] {
  return [...new Set(Object.values(PAGINAS_PERFIL_LEGADO).flat())];
}

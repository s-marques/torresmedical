import type { ArquivoUso, Permissao } from '@torres/shared';

/**
 * Quem pode enviar cada uso: basta uma das permissões (as mesmas dos endpoints que vinculam o
 * arquivo). Lista vazia: nenhum usuário envia (gerado pelo sistema, ou ainda sem tela).
 */
export const PERMISSOES_UPLOAD: Record<ArquivoUso, readonly Permissao[]> = {
  avatar: ['configuracoes-gestao.configuracoes.editar'],
  'logo-empresa': ['configuracoes-gestao.minha-empresa.editar'],
  'foto-profissional': ['gestao-profissionais.profissionais.editar'],
  'logo-receita': ['gestao-profissionais.profissionais.editar'],
  'documento-profissional': ['gestao-profissionais.profissionais.editar'],
  'contrato-sala': ['gestao-profissionais.salas.editar'],
  'anexo-atendimento': ['consultorio-assistencial.prontuarios.criar'],
  'documento-conta-pagar': ['financeiro.contas-pagar.criar', 'financeiro.contas-pagar.editar'],
  'comprovante-conta-pagar': ['financeiro.contas-pagar.editar'],
  'nota-fiscal-compra': [
    'compras-estoque.entrada-compras.criar',
    'compras-estoque.entrada-compras.editar',
  ],
  'extrato-conciliacao': [],
  'nfe-xml': [],
  'whatsapp-anexo': [],
  'whatsapp-midia': [],
  'base-conhecimento': [],
  'exportacao-lote': [],
};

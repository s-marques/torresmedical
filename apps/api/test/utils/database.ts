import type { PrismaService } from '../../src/common/prisma/prisma.service';

const TENTATIVAS_DEADLOCK = 5;

/** Deadlock do Postgres (`40P01`), que um consumidor de fila ainda gravando pode causar. */
function ehDeadlock(erro: unknown): boolean {
  return erro instanceof Error && /40P01|deadlock detected/.test(erro.message);
}

/**
 * Limpa as tabelas entre testes e2e (o banco de teste é exclusivo dos testes). Repete em caso de
 * deadlock: um consumidor de fila do teste anterior pode ainda estar gravando e o `TRUNCATE`
 * (que trava todas as tabelas) é a vítima escolhida pelo Postgres.
 */
export async function truncateAll(prisma: PrismaService): Promise<void> {
  for (let tentativa = 1; ; tentativa++) {
    try {
      await prisma.$executeRawUnsafe(TRUNCATE_TUDO);
      return;
    } catch (erro) {
      if (!ehDeadlock(erro) || tentativa >= TENTATIVAS_DEADLOCK) throw erro;
      await new Promise((resolve) => setTimeout(resolve, 100 * tentativa));
    }
  }
}

const TRUNCATE_TUDO =
  'TRUNCATE TABLE audit_log, migracao_legado_ids, skus_coworking_precos, skus_coworking, mensagens_assistente, conversas_assistente, metas_comercial, regua_cobranca, cobrancas_envios, cancelamentos, motivos_cancelamento, backup_execucoes, exportacoes_lote, alertas, alertas_usuarios, encaminhamentos, coletas_residuo, notas_fiscais, configuracoes_fiscais, soroterapia_checklists, bens, imoveis, veiculos, insights_ai_growth, analises_ai_growth, prescricoes, receituario_blocos, prestadores, treinamentos, tipos_treinamento, licencas, tipos_licenca, nao_conformidades, preferencias_usuario, agente_instrucao_versoes, agente_instrucoes, agente_instrucoes_extras, agente_alertas_destinos, agente_regras, bypass_agentes, documentos_conhecimento, pesquisas_nps, pesquisas_profissional, configuracao_pesquisa_profissional, usuarios_profissionais, configuracao_confirmacao, configuracao_atendimento_humano, atividades_negocio, negocios, estagios_pipeline, pipelines, motivos_perda, decisoes_ia_whatsapp, propostas_agenda_ia, anuncios_origem_whatsapp, conversas_tags, mensagens_whatsapp, conversas_whatsapp, contatos_whatsapp, canais_whatsapp, integracoes_whatsapp, tags_atendimento, respostas_rapidas, outbox_events, processed_events, arquivos, prontuarios, prontuario_acessos, atendimento_anexos, atendimento_documentos, atendimento_versoes, atendimentos, modelos_prontuario_versoes, modelos_prontuario, anamneses, agendamentos, pacientes, origens_cliente, horarios_atendimento, bloqueios_agenda, servicos_profissionais, protocolo_mae_semanas, protocolos_mae, protocolo_itens, protocolos, salas_bloqueio_dias, salas_bloqueio, contratos_sala_horas, contratos_sala_dias, contratos_sala, salas, profissionais, especialidades, produtos, categorias, unidades_medida, fornecedores, comissoes, funcionarios, cargos, formas_pagamento, planos_contas, centros_custo, contas_bancarias, bandeiras, tipos_agendamento, redefinicoes_senha, sessoes, perfis_permissoes, perfis, usuarios, unidades, empresas RESTART IDENTITY CASCADE';

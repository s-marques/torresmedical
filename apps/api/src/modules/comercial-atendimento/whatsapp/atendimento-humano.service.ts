import { Transactional, TransactionHost } from '@nestjs-cls/transactional';
import { Injectable } from '@nestjs/common';
import {
  ATENDIMENTO_HUMANO_MINUTOS_PADRAO,
  ROTULO_MOTIVO_TRANSFERENCIA,
  type AtendimentoHumanoConfig,
  type AtendimentoHumanoConfigInput,
  type IntencaoIa,
  type MotivoTransferenciaIa,
  type ResponsavelLeads,
  type ResponsavelLeadsInput,
} from '@torres/shared';
import { AuditService } from '../../../common/audit/audit.service';
import type { PrismaAdapter } from '../../../common/prisma/prisma-transaction';
import { UsuariosService } from '../../configuracoes-gestao/usuarios/usuarios.service';
import { montarResumoTransferencia } from './ia/resumo-transferencia';

/** Conversas avisadas por rodada do agendador (as demais saem na rodada seguinte). */
export const ALERTAS_POR_RODADA = 200;

export interface TransferenciaParaRecepcao {
  conversaId: string;
  motivo: MotivoTransferenciaIa | null;
  intencao: IntencaoIa | null;
  profissionalDesejado: string | null;
  servico: string | null;
}

function toConfigDto(
  linha: { minutosSemResposta: number; updatedAt: Date } | null,
): AtendimentoHumanoConfig {
  return {
    minutosSemResposta: linha?.minutosSemResposta ?? ATENDIMENTO_HUMANO_MINUTOS_PADRAO,
    atualizadoEm: linha ? linha.updatedAt.toISOString() : null,
  };
}

/**
 * Transferência da IA para a recepção (issue #176): grava o motivo, o resumo e a hora em que a
 * conversa passou a aguardar um humano, mantém o limite configurável e avisa quando a conversa
 * fica sem resposta além dele.
 */
@Injectable()
export class AtendimentoHumanoService {
  constructor(
    private readonly txHost: TransactionHost<PrismaAdapter>,
    private readonly audit: AuditService,
    private readonly usuarios: UsuariosService,
  ) {}

  /** "Responsável padrão pelos leads" da IA e os usuários que podem ser escolhidos. */
  async responsavelLeads(): Promise<ResponsavelLeads> {
    const linha = await this.txHost.tx.configuracaoAtendimentoHumano.findUnique({
      where: { id: 1 },
    });
    const responsaveis = await this.usuarios.responsaveis();
    return { responsavelId: linha?.responsavelLeadsId ?? null, responsaveis };
  }

  @Transactional()
  async salvarResponsavelLeads({
    responsavelId,
  }: ResponsavelLeadsInput): Promise<ResponsavelLeads> {
    if (responsavelId) await this.usuarios.garantirAtivo(responsavelId, 'Responsável');
    const antes = await this.txHost.tx.configuracaoAtendimentoHumano.findUnique({
      where: { id: 1 },
    });
    await this.txHost.tx.configuracaoAtendimentoHumano.upsert({
      where: { id: 1 },
      create: {
        id: 1,
        minutosSemResposta: ATENDIMENTO_HUMANO_MINUTOS_PADRAO,
        responsavelLeadsId: responsavelId,
      },
      update: { responsavelLeadsId: responsavelId },
    });
    await this.audit.record({
      action: 'UPDATE',
      entity: 'ConfiguracaoAtendimentoHumano',
      entityId: '1',
      before: { responsavelLeadsId: antes?.responsavelLeadsId ?? null },
      after: { responsavelLeadsId: responsavelId },
    });
    return this.responsavelLeads();
  }

  /** Sem nada salvo, vale o padrão (15 minutos). */
  async configuracao(): Promise<AtendimentoHumanoConfig> {
    return toConfigDto(
      await this.txHost.tx.configuracaoAtendimentoHumano.findUnique({ where: { id: 1 } }),
    );
  }

  @Transactional()
  async salvarConfiguracao(input: AtendimentoHumanoConfigInput): Promise<AtendimentoHumanoConfig> {
    const antes = await this.txHost.tx.configuracaoAtendimentoHumano.findUnique({
      where: { id: 1 },
    });
    const depois = await this.txHost.tx.configuracaoAtendimentoHumano.upsert({
      where: { id: 1 },
      create: { id: 1, minutosSemResposta: input.minutosSemResposta },
      update: { minutosSemResposta: input.minutosSemResposta },
    });
    await this.audit.record({
      action: 'UPDATE',
      entity: 'ConfiguracaoAtendimentoHumano',
      entityId: '1',
      before: toConfigDto(antes),
      after: toConfigDto(depois),
    });
    return toConfigDto(depois);
  }

  /**
   * A IA passa a conversa para a recepção: status "Aguardando", motivo, resumo com o histórico
   * recente e um aviso do sistema na conversa. Zera o alerta de uma espera anterior.
   */
  async registrarTransferencia(dados: TransferenciaParaRecepcao): Promise<void> {
    const tx = this.txHost.tx;
    const recentes = await tx.mensagemWhatsapp.findMany({
      where: { conversaId: dados.conversaId, tipo: 'TEXTO' },
      orderBy: { enviadaEm: 'desc' },
      take: 8,
      select: { autor: true, conteudo: true },
    });
    const agora = new Date();
    await tx.conversaWhatsapp.update({
      where: { id: dados.conversaId },
      data: {
        status: 'AGUARDANDO',
        motivoTransferencia: dados.motivo,
        aguardandoHumanoDesde: agora,
        alertaSemRespostaEm: null,
        observacaoBot: montarResumoTransferencia({ ...dados, mensagens: recentes.reverse() }),
      },
    });
    const aviso = dados.motivo
      ? `Conversa transferida para a recepção: ${ROTULO_MOTIVO_TRANSFERENCIA[dados.motivo]}.`
      : 'Conversa transferida para a recepção.';
    await tx.mensagemWhatsapp.create({
      data: {
        conversaId: dados.conversaId,
        direcao: 'ENVIADA',
        autor: 'SISTEMA',
        status: 'ENVIADA',
        tipo: 'TEXTO',
        conteudo: aviso,
        enviadaEm: new Date(agora.getTime() + 1),
      },
    });
  }

  /**
   * Marca (uma vez por espera) as conversas que aguardam a recepção há mais do que o limite. A
   * lista e o contador da tela WhatsApp mostram o alerta. Devolve quantas foram marcadas.
   */
  @Transactional()
  async alertarSemResposta(agora: Date = new Date()): Promise<number> {
    const { minutosSemResposta } = await this.configuracao();
    const corte = new Date(agora.getTime() - minutosSemResposta * 60_000);
    const devidas = await this.txHost.tx.conversaWhatsapp.findMany({
      where: {
        status: 'AGUARDANDO',
        aguardandoHumanoDesde: { lte: corte },
        alertaSemRespostaEm: null,
      },
      orderBy: { aguardandoHumanoDesde: 'asc' },
      take: ALERTAS_POR_RODADA,
      select: { id: true },
    });
    if (devidas.length === 0) return 0;
    const ids = devidas.map((c) => c.id);
    await this.txHost.tx.conversaWhatsapp.updateMany({
      where: { id: { in: ids }, alertaSemRespostaEm: null },
      data: { alertaSemRespostaEm: agora },
    });
    for (const id of ids) {
      await this.audit.record({
        action: 'UPDATE',
        entity: 'ConversaWhatsapp',
        entityId: id,
        before: { semResposta: false },
        after: { semResposta: true },
      });
    }
    return ids.length;
  }
}

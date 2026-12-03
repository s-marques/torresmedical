import { TransactionHost } from '@nestjs-cls/transactional';
import { Injectable } from '@nestjs/common';
import { CONSENTIMENTO_IA_VERSAO } from '@torres/shared';
import { AuditService } from '../../../../common/audit/audit.service';
import { BusinessException } from '../../../../common/errors/api.exception';
import { ErrorCode } from '../../../../common/errors/error-codes';
import type { PrismaAdapter } from '../../../../common/prisma/prisma-transaction';
import { isUuid } from '../../../../common/auth/tokens';
import { ConsentimentosPacienteService } from '../../pacientes/consentimentos-paciente.service';

const ENTIDADE_CONTATO = 'ContatoWhatsapp';
const ENTIDADE_AVISO = 'AvisoAtendimentoAutomatizado';

/**
 * Controles de LGPD do atendimento automatizado por WhatsApp (issue #177): opt-out do contato
 * (vale para a IA, campanhas, confirmações e pesquisas, inclusive para quem não é paciente) e o
 * registro do aviso de atendimento automatizado, que serve de consentimento ao continuar a
 * conversa. Cada mudança grava `audit_log` (não passa por `@Audit`: vem da fila ou do motor).
 *
 * Quem é paciente também tem o consentimento de comunicação revogado no histórico da #148, que é
 * o que as confirmações e campanhas já consultam.
 */
@Injectable()
export class ContatoLgpdService {
  constructor(
    private readonly txHost: TransactionHost<PrismaAdapter>,
    private readonly consentimentos: ConsentimentosPacienteService,
    private readonly audit: AuditService,
  ) {}

  /** Marca o opt-out. Sem efeito (e sem auditoria) se o contato já estava em opt-out. */
  async registrarOptOut(contatoId: string, origem: 'WHATSAPP' | 'RECEPCAO'): Promise<Date | null> {
    const contato = await this.carregar(contatoId);
    if (contato.optOutEm) return contato.optOutEm;
    const agora = new Date();
    await this.txHost.tx.contatoWhatsapp.update({
      where: { id: contatoId },
      data: { optOutEm: agora },
    });
    if (contato.pacienteId) {
      for (const tipo of ['COMUNICACAO', 'CAMPANHAS'] as const) {
        await this.consentimentos.registrarSeMudou(contato.pacienteId, {
          tipo,
          aceito: false,
          canal: 'WHATSAPP',
          observacao: 'Opt-out pelo atendimento WhatsApp (#177)',
        });
      }
    }
    await this.audit.record({
      action: 'UPDATE',
      entity: ENTIDADE_CONTATO,
      entityId: contatoId,
      before: { optOut: false },
      after: { optOut: true, origem },
    });
    return agora;
  }

  /** Desfaz o opt-out. Quem é paciente volta a aceitar comunicação, mas não campanhas. */
  async registrarOptIn(contatoId: string, origem: 'WHATSAPP' | 'RECEPCAO'): Promise<void> {
    const contato = await this.carregar(contatoId);
    if (!contato.optOutEm) return;
    await this.txHost.tx.contatoWhatsapp.update({
      where: { id: contatoId },
      data: { optOutEm: null },
    });
    if (contato.pacienteId) {
      await this.consentimentos.registrarSeMudou(contato.pacienteId, {
        tipo: 'COMUNICACAO',
        aceito: true,
        canal: 'WHATSAPP',
        observacao: 'Voltou a receber mensagens pelo atendimento WhatsApp (#177)',
      });
    }
    await this.audit.record({
      action: 'UPDATE',
      entity: ENTIDADE_CONTATO,
      entityId: contatoId,
      before: { optOut: true },
      after: { optOut: false, origem },
    });
  }

  /** O contato ainda não recebeu o aviso de atendimento automatizado? */
  async precisaDeAviso(contatoId: string): Promise<boolean> {
    const contato = await this.carregar(contatoId);
    return contato.avisoIaEm === null;
  }

  /** Registra que o aviso foi enviado: continuar a conversa vale como consentimento. */
  async registrarAviso(contatoId: string): Promise<void> {
    await this.txHost.tx.contatoWhatsapp.update({
      where: { id: contatoId },
      data: { avisoIaEm: new Date(), avisoIaVersao: CONSENTIMENTO_IA_VERSAO },
    });
    await this.audit.record({
      action: 'CREATE',
      entity: ENTIDADE_AVISO,
      entityId: contatoId,
      before: null,
      after: { versao: CONSENTIMENTO_IA_VERSAO, canal: 'WHATSAPP' },
    });
  }

  private async carregar(contatoId: string) {
    const contato = isUuid(contatoId)
      ? await this.txHost.tx.contatoWhatsapp.findUnique({ where: { id: contatoId } })
      : null;
    if (!contato) {
      throw new BusinessException(ErrorCode.NOT_FOUND, 'Contato não encontrado', { status: 404 });
    }
    return contato;
  }
}

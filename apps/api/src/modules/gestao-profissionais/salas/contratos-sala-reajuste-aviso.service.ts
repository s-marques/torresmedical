import { Transactional, TransactionHost } from '@nestjs-cls/transactional';
import { Inject, Injectable } from '@nestjs/common';
import { CONTRATO_REAJUSTE_AVISO_DIAS, somarDiasIso } from '@torres/shared';
import { AuditService } from '../../../common/audit/audit.service';
import type { PrismaAdapter } from '../../../common/prisma/prisma-transaction';
import {
  NOTIFICADOR_REAJUSTE_CONTRATO,
  type NotificadorReajusteContrato,
} from './contratos-sala-reajuste-aviso';
import { hojeEmSaoPaulo } from './data-local';

const diaISO = (data: Date) => data.toISOString().slice(0, 10);
const paraData = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const DIA_EM_MS = 86_400_000;

/**
 * Aviso de 30 dias antes do reajuste (issue #168). Cada data de reajuste é avisada uma única
 * vez: `avisoReajusteDe` guarda a data já avisada e é zerada quando o reajuste é aplicado.
 */
@Injectable()
export class ContratosSalaReajusteAvisoService {
  constructor(
    private readonly txHost: TransactionHost<PrismaAdapter>,
    private readonly audit: AuditService,
    @Inject(NOTIFICADOR_REAJUSTE_CONTRATO)
    private readonly notificador: NotificadorReajusteContrato,
  ) {}

  /** Avisa os contratos ativos com reajuste em até 30 dias ainda não avisados. Devolve quantos. */
  @Transactional()
  async avisarDevidos(agora = new Date()): Promise<number> {
    const hoje = hojeEmSaoPaulo(agora);
    const limite = somarDiasIso(hoje, CONTRATO_REAJUSTE_AVISO_DIAS);
    const contratos = await this.txHost.tx.contratoSala.findMany({
      where: {
        deletedAt: null,
        status: 'ATIVO',
        // O aviso é ao profissional; contrato de cliente fica só no alerta interno.
        locatarioTipo: 'PROFISSIONAL',
        sala: { deletedAt: null },
        proximoReajusteEm: { gte: paraData(hoje), lte: paraData(limite) },
      },
      orderBy: [{ proximoReajusteEm: 'asc' }, { numero: 'asc' }],
    });

    let avisados = 0;
    for (const contrato of contratos) {
      if (!contrato.proximoReajusteEm) continue;
      const proximo = diaISO(contrato.proximoReajusteEm);
      if (contrato.avisoReajusteDe && diaISO(contrato.avisoReajusteDe) === proximo) continue;
      const enviado = await this.notificador.avisar({
        contratoId: contrato.id,
        locatarioTipo: contrato.locatarioTipo,
        profissionalId: contrato.profissionalId,
        pacienteId: contrato.pacienteId,
        proximoReajusteEm: proximo,
        diasRestantes: Math.round(
          (paraData(proximo).getTime() - paraData(hoje).getTime()) / DIA_EM_MS,
        ),
      });
      if (!enviado) continue;
      const depois = await this.txHost.tx.contratoSala.update({
        where: { id: contrato.id },
        data: { avisoReajusteDe: contrato.proximoReajusteEm },
      });
      await this.audit.record({
        action: 'UPDATE',
        entity: 'ContratoSala',
        entityId: contrato.id,
        before: contrato,
        after: depois,
      });
      avisados++;
    }
    return avisados;
  }
}

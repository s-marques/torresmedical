import { TransactionHost } from '@nestjs-cls/transactional';
import { Injectable, Logger } from '@nestjs/common';
import type { PrismaAdapter } from '../../../common/prisma/prisma-transaction';
import { MensagensSaidaWhatsappService } from '../../comercial-atendimento/whatsapp/mensagens-saida-whatsapp.service';
import { CanaisWhatsappService } from '../../configuracoes-gestao/canais-whatsapp/canais-whatsapp.service';
import type {
  AvisoReajusteContrato,
  NotificadorReajusteContrato,
} from './contratos-sala-reajuste-aviso';

const dataBr = (iso: string) => iso.split('-').reverse().join('/');

/** Texto do aviso ao profissional (R §20: "Contrato será reajustado em 30 dias"). */
export function textoAvisoReajuste(
  nome: string,
  sala: string,
  {
    diasRestantes,
    proximoReajusteEm,
  }: Pick<AvisoReajusteContrato, 'diasRestantes' | 'proximoReajusteEm'>,
): string {
  const prazo = diasRestantes === 0 ? 'hoje' : `em ${diasRestantes} dia(s)`;
  return `Olá, ${nome}! O seu contrato da sala ${sala} será reajustado ${prazo}, em ${dataBr(proximoReajusteEm)}.`;
}

/**
 * Aviso de reajuste pelo WhatsApp (issue #168): grava a mensagem "Pendente" na conversa do
 * profissional e publica o comando de envio, como as campanhas. Só vale para locatário
 * profissional. Sem telefone ou sem canal conectado não envia (devolve `false`) e o aviso é
 * tentado de novo na rodada seguinte, até a data do reajuste.
 */
@Injectable()
export class NotificadorReajusteContratoWhatsapp implements NotificadorReajusteContrato {
  private readonly logger = new Logger(NotificadorReajusteContratoWhatsapp.name);

  constructor(
    private readonly txHost: TransactionHost<PrismaAdapter>,
    private readonly canais: CanaisWhatsappService,
    private readonly whatsapp: MensagensSaidaWhatsappService,
  ) {}

  async avisar(aviso: AvisoReajusteContrato): Promise<boolean> {
    if (aviso.locatarioTipo !== 'PROFISSIONAL' || !aviso.profissionalId) return false;
    const [profissional, contrato] = await Promise.all([
      this.txHost.tx.profissional.findFirst({
        where: { id: aviso.profissionalId, deletedAt: null },
        select: { nome: true, telefone: true },
      }),
      this.txHost.tx.contratoSala.findUnique({
        where: { id: aviso.contratoId },
        select: { sala: { select: { nome: true } } },
      }),
    ]);
    if (!profissional?.telefone?.trim() || !contrato) {
      this.logger.warn({ contratoId: aviso.contratoId }, 'Aviso de reajuste sem telefone');
      return false;
    }
    const canalId = await this.canais.canalParaProfissional(aviso.profissionalId);
    if (!canalId) {
      this.logger.warn({ contratoId: aviso.contratoId }, 'Aviso de reajuste sem canal conectado');
      return false;
    }
    await this.whatsapp.registrar({
      canalId,
      nome: profissional.nome,
      telefone: profissional.telefone,
      conteudo: textoAvisoReajuste(profissional.nome, contrato.sala.nome, aviso),
    });
    return true;
  }
}

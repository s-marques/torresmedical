import { createHash } from 'node:crypto';
import { TransactionHost } from '@nestjs-cls/transactional';
import { Injectable, Logger } from '@nestjs/common';
import type { MensagemWhatsapp } from '../../../generated/prisma/client';
import { AuditService } from '../../../common/audit/audit.service';
import { ApiException } from '../../../common/errors/api.exception';
import type { PrismaAdapter } from '../../../common/prisma/prisma-transaction';
import { ConexaoCanalWhatsappService } from '../../configuracoes-gestao/conexao-whatsapp/conexao-canal-whatsapp.service';
import type { EnvioTexto } from '../../configuracoes-gestao/conexao-whatsapp/provedores/cliente-provedor';
import { gravarTelefoneWhatsapp, variantesTelefoneWhatsapp } from './telefone-whatsapp';

/** O provedor não respondeu: vale tentar de novo (retry da fila). */
const ERROS_TRANSITORIOS = new Set(['WHATSAPP_PROVEDOR_INDISPONIVEL']);
/** O provedor recusou o envio (ex.: número que não existe no WhatsApp nessa forma). */
const PROVEDOR_RECUSOU = 'WHATSAPP_PROVEDOR_RECUSOU';

export type ResultadoEnvio = 'ENVIADA' | 'FALHA' | 'IGNORADA';

/**
 * Entrega ao provedor do canal as mensagens gravadas como "Pendente" (atendente, IA, campanhas e
 * mensagens automáticas), pelo comando `comercial.whatsapp.enviar-mensagem` (issue #376).
 * - Sucesso: "Enviada", com o id do provedor (o ✓✓ chega depois pelo webhook).
 * - Canal desconectado, sem integração ou recusa do provedor: "Falha" na hora.
 * - Provedor sem resposta: a fila tenta de novo; esgotadas as tentativas, "Falha".
 * - Recusa com celular brasileiro: tenta o número com/sem o 9º dígito; se entregar, o contato
 *   passa a ter esse número (issue #384).
 * O id da mensagem no WhatsApp sai do id da mensagem no sistema: um reenvio usa o mesmo id.
 */
@Injectable()
export class EnvioWhatsappService {
  private readonly logger = new Logger(EnvioWhatsappService.name);

  constructor(
    private readonly txHost: TransactionHost<PrismaAdapter>,
    private readonly conexao: ConexaoCanalWhatsappService,
    private readonly audit: AuditService,
  ) {}

  async enviar(mensagemId: string): Promise<ResultadoEnvio> {
    const mensagem = await this.txHost.tx.mensagemWhatsapp.findUnique({
      where: { id: mensagemId },
      include: { conversa: { include: { contato: { select: { id: true, telefone: true } } } } },
    });
    if (!mensagem || mensagem.direcao !== 'ENVIADA' || mensagem.status !== 'PENDENTE') {
      return 'IGNORADA';
    }
    if (mensagem.conteudo.trim() === '') return this.falhar(mensagem, 'MENSAGEM_VAZIA');

    let idExterno: string;
    try {
      idExterno = await this.enviarAoContato(mensagem.conversa.canalId, mensagem.conversa.contato, {
        texto: mensagem.conteudo,
        idExterno: mensagem.idExterno ?? idExternoDaMensagem(mensagem.id),
      });
    } catch (erro) {
      const codigo = erro instanceof ApiException ? erro.code : null;
      if (!codigo || ERROS_TRANSITORIOS.has(codigo)) throw erro;
      return this.falhar(mensagem, codigo);
    }
    await this.atualizar(mensagem, 'ENVIADA', idExterno);
    return 'ENVIADA';
  }

  /**
   * Envia ao número do contato. Se o provedor recusar e o celular tiver a outra forma (com/sem o
   * 9º dígito), tenta essa forma e grava no contato a que entregou. Sem sucesso, vale o erro
   * do número do contato.
   */
  private async enviarAoContato(
    canalId: string,
    contato: { id: string; telefone: string },
    envio: Omit<EnvioTexto, 'telefone'>,
  ): Promise<string> {
    try {
      return await this.conexao.enviarTexto(canalId, { ...envio, telefone: contato.telefone });
    } catch (erro) {
      if (!recusado(erro)) throw erro;
      const variantes = variantesTelefoneWhatsapp(contato.telefone).filter(
        (telefone) => telefone !== contato.telefone,
      );
      for (const telefone of variantes) {
        try {
          const id = await this.conexao.enviarTexto(canalId, { ...envio, telefone });
          await gravarTelefoneWhatsapp(this.txHost.tx, this.audit, contato, telefone);
          return id;
        } catch (erroVariante) {
          if (!recusado(erroVariante)) throw erroVariante;
        }
      }
      throw erro;
    }
  }

  /** Tentativas esgotadas (DLQ): a mensagem que ainda estava pendente fica com falha. */
  async marcarFalha(mensagemId: string): Promise<void> {
    const mensagem = await this.txHost.tx.mensagemWhatsapp.findUnique({
      where: { id: mensagemId },
    });
    if (mensagem?.status === 'PENDENTE') await this.falhar(mensagem, 'TENTATIVAS_ESGOTADAS');
  }

  private async falhar(mensagem: MensagemWhatsapp, motivo: string): Promise<ResultadoEnvio> {
    await this.atualizar(mensagem, 'FALHA', mensagem.idExterno);
    // Só ids e o código: nada do telefone ou do texto.
    this.logger.warn(`Mensagem ${mensagem.id} não enviada ao WhatsApp (${motivo})`);
    return 'FALHA';
  }

  private async atualizar(
    mensagem: MensagemWhatsapp,
    status: 'ENVIADA' | 'FALHA',
    idExterno: string | null,
  ): Promise<void> {
    await this.txHost.tx.mensagemWhatsapp.update({
      where: { id: mensagem.id },
      data: { status, idExterno },
    });
    await this.audit.record({
      action: 'UPDATE',
      entity: 'MensagemWhatsapp',
      entityId: mensagem.id,
      before: { status: mensagem.status, idExterno: mensagem.idExterno },
      after: { status, idExterno },
    });
  }
}

function recusado(erro: unknown): boolean {
  return erro instanceof ApiException && erro.code === PROVEDOR_RECUSOU;
}

/**
 * Id no formato do whatsmeow (`3EB0` + 18 hexadecimais), derivado do id da mensagem: o mesmo em
 * todas as tentativas.
 */
export function idExternoDaMensagem(mensagemId: string): string {
  const hash = createHash('sha256').update(mensagemId).digest('hex');
  return `3EB0${hash.slice(0, 18).toUpperCase()}`;
}

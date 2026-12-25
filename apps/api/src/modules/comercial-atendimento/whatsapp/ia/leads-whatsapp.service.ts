import { TransactionHost } from '@nestjs-cls/transactional';
import { Injectable } from '@nestjs/common';
import { atividadeNegocioInputSchema, negocioInputSchema } from '@torres/shared';
import type { PrismaAdapter } from '../../../../common/prisma/prisma-transaction';
import { UsuariosService } from '../../../configuracoes-gestao/usuarios/usuarios.service';
import { somarDias } from '../../confirmacoes/envio-confirmacao.service';
import { hojeNaClinica } from '../../pacotes/pacotes.service';
import { CrmConfigService } from '../../pipeline/crm-config.service';
import { NegociosService } from '../../pipeline/negocios.service';

/** Hora da próxima ação do lead (data: o dia seguinte, no fuso da clínica). */
export const HORA_PROXIMA_ACAO_LEAD = '09:00';
export const TITULO_PROXIMA_ACAO_LEAD = 'Retornar o contato do lead do WhatsApp';

/**
 * Lead que chega pelo WhatsApp (profissional interessado em locar sala): vira negócio no primeiro
 * estágio do pipeline, sempre com uma próxima ação (requisito R §21). Um negócio por conversa.
 */
@Injectable()
export class LeadsWhatsappService {
  constructor(
    private readonly txHost: TransactionHost<PrismaAdapter>,
    private readonly negocios: NegociosService,
    private readonly crm: CrmConfigService,
    private readonly usuarios: UsuariosService,
  ) {}

  /** Devolve o id do negócio (o já existente da conversa, se houver). */
  async criarParaConversa(
    conversaId: string,
    nomeDoContato: string | null,
    interesse: string | null,
  ): Promise<string> {
    const tx = this.txHost.tx;
    const existente = await tx.negocio.findFirst({
      where: { conversaWhatsappId: conversaId, deletedAt: null },
      select: { id: true },
    });
    if (existente) return existente.id;

    const estagio = await this.crm.primeiroEstagio();
    const origem = await tx.origemCliente.findFirst({
      where: { nome: { equals: 'WhatsApp', mode: 'insensitive' }, ativa: true, deletedAt: null },
      select: { id: true },
    });
    const negocio = await this.negocios.create(
      negocioInputSchema.parse({
        titulo: `Lead WhatsApp: ${nomeDoContato ?? 'contato sem nome'}`,
        estagioId: estagio.id,
        origemClienteId: origem?.id,
        observacoes:
          'Criado pela IA de primeiro atendimento do WhatsApp.' +
          (interesse ? ` Interesse informado: ${interesse}.` : ''),
      }),
      atividadeNegocioInputSchema.parse({
        tipo: 'FOLLOW_UP',
        titulo: TITULO_PROXIMA_ACAO_LEAD,
        data: somarDias(hojeNaClinica(), 1),
        hora: HORA_PROXIMA_ACAO_LEAD,
        responsavelId: await this.responsavelPadrao(),
      }),
    );
    await tx.negocio.update({
      where: { id: negocio.id },
      data: { conversaWhatsappId: conversaId },
    });
    return negocio.id;
  }

  /**
   * "Responsável padrão pelos leads" (tela Agentes IA). Sem configuração, ou com o usuário
   * inativo, o lead é gravado sem responsável para não se perder.
   */
  private async responsavelPadrao(): Promise<string | null> {
    const config = await this.txHost.tx.configuracaoAtendimentoHumano.findUnique({
      where: { id: 1 },
    });
    const id = config?.responsavelLeadsId;
    if (!id) return null;
    const ativos = await this.usuarios.responsaveis();
    return ativos.some((u) => u.id === id) ? id : null;
  }
}

import { Body, Controller, Get, HttpCode, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  canaisParaIniciarConversaSchema,
  conversaWhatsappDetalheSchema,
  iniciarConversaEmOutroCanalSchema,
  type CanaisParaIniciarConversa,
  type IniciarConversaEmOutroCanalInput,
} from '@torres/shared';
import { Audit } from '../../../common/audit/audit.decorator';
import { RequirePermission } from '../../../common/auth/auth.decorators';
import { ApiErrorResponses, ApiZodBody, ApiZodResponse } from '../../../common/swagger/zod-openapi';
import { IdParam } from '../../../common/validation/id-param.decorator';
import { ZodValidationPipe } from '../../../common/validation/zod-validation.pipe';
import type { ConversaWhatsappDetalheDto } from './atendimento-whatsapp.service';
import { IniciarConversaWhatsappService } from './iniciar-conversa-whatsapp.service';

/** Botão "Iniciar conversa" das conversas finalizadas na tela WhatsApp (`/atendimento`). */
@ApiTags('Comercial / Atendimento: WhatsApp')
@Controller('comercial-atendimento/conversas-whatsapp')
export class IniciarConversaWhatsappController {
  constructor(private readonly iniciar: IniciarConversaWhatsappService) {}

  @Get(':id/canais-para-iniciar')
  @RequirePermission('comercial-atendimento.whatsapp.criar')
  @ApiOperation({
    summary:
      'Canais conectados para iniciar conversa com o contato, e a que já está aberta em cada',
  })
  @ApiZodResponse(200, canaisParaIniciarConversaSchema)
  @ApiErrorResponses(400, 401, 403, 404)
  canais(@IdParam() id: string): Promise<CanaisParaIniciarConversa> {
    return this.iniciar.canaisParaIniciar(id);
  }

  @Post(':id/reabrir')
  @HttpCode(200)
  @RequirePermission('comercial-atendimento.whatsapp.criar')
  @Audit({ entity: 'ConversaWhatsapp', action: 'UPDATE' })
  @ApiOperation({
    summary:
      'Reabrir: Finalizada → Em Atendimento, com o usuário como atendente. 409 se o canal não ' +
      'estiver conectado ou se o contato já tiver outra conversa aberta nele',
  })
  @ApiZodResponse(200, conversaWhatsappDetalheSchema)
  @ApiErrorResponses(400, 401, 403, 404, 409)
  reabrir(@IdParam() id: string): Promise<ConversaWhatsappDetalheDto> {
    return this.iniciar.reabrir(id);
  }

  @Post(':id/iniciar-em-outro-canal')
  @RequirePermission('comercial-atendimento.whatsapp.criar')
  @Audit({ entity: 'ConversaWhatsapp', action: 'CREATE' })
  @ApiOperation({
    summary:
      'Nova conversa, em atendimento, com o contato de uma finalizada em outro canal conectado',
  })
  @ApiZodBody(iniciarConversaEmOutroCanalSchema)
  @ApiZodResponse(201, conversaWhatsappDetalheSchema)
  @ApiErrorResponses(400, 401, 403, 404, 409)
  iniciarEmOutroCanal(
    @IdParam() id: string,
    @Body(new ZodValidationPipe(iniciarConversaEmOutroCanalSchema))
    body: IniciarConversaEmOutroCanalInput,
  ): Promise<ConversaWhatsappDetalheDto> {
    return this.iniciar.iniciarEmOutroCanal(id, body);
  }
}

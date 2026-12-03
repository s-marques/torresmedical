import { Body, Controller, Get, Put } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  atendimentoHumanoConfigInputSchema,
  atendimentoHumanoConfigSchema,
  type AtendimentoHumanoConfig,
  type AtendimentoHumanoConfigInput,
} from '@torres/shared';
import { RequirePermission } from '../../../common/auth/auth.decorators';
import { ApiErrorResponses, ApiZodBody, ApiZodResponse } from '../../../common/swagger/zod-openapi';
import { ZodValidationPipe } from '../../../common/validation/zod-validation.pipe';
import { AtendimentoHumanoService } from './atendimento-humano.service';

/** Limite do alerta de conversa sem resposta (tela Agentes IA). */
@ApiTags('Comercial / Atendimento: WhatsApp')
@Controller('comercial-atendimento/atendimento-humano')
export class AtendimentoHumanoController {
  constructor(private readonly humano: AtendimentoHumanoService) {}

  @Get('configuracao')
  @RequirePermission('configuracoes-gestao.agentes-ia.ver')
  @ApiOperation({ summary: 'Minutos até o alerta de conversa sem resposta (padrão 15)' })
  @ApiZodResponse(200, atendimentoHumanoConfigSchema)
  @ApiErrorResponses(401, 403)
  configuracao(): Promise<AtendimentoHumanoConfig> {
    return this.humano.configuracao();
  }

  @Put('configuracao')
  @RequirePermission('configuracoes-gestao.agentes-ia.editar')
  @ApiOperation({ summary: 'Define os minutos até o alerta de conversa sem resposta' })
  @ApiZodBody(atendimentoHumanoConfigInputSchema)
  @ApiZodResponse(200, atendimentoHumanoConfigSchema)
  @ApiErrorResponses(400, 401, 403)
  salvar(
    @Body(new ZodValidationPipe(atendimentoHumanoConfigInputSchema))
    body: AtendimentoHumanoConfigInput,
  ): Promise<AtendimentoHumanoConfig> {
    return this.humano.salvarConfiguracao(body);
  }
}

import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  iaMonitoramentoQuerySchema,
  iaMonitoramentoSchema,
  optOutContatoInputSchema,
  optOutContatoSchema,
  type IaMonitoramento,
  type IaMonitoramentoQuery,
  type OptOutContato,
  type OptOutContatoInput,
} from '@torres/shared';
import { RequirePermission } from '../../../common/auth/auth.decorators';
import { semPermissao, EscopoDadosService } from '../../../common/auth/escopo-dados.service';
import {
  ApiErrorResponses,
  ApiZodBody,
  ApiZodQuery,
  ApiZodResponse,
} from '../../../common/swagger/zod-openapi';
import { ZodValidationPipe } from '../../../common/validation/zod-validation.pipe';
import { IaMonitoramentoService } from './ia/ia-monitoramento.service';

/** Painel de monitoramento da IA e controles de LGPD do atendimento automatizado (#177). */
@ApiTags('Comercial / Atendimento: WhatsApp')
@Controller('comercial-atendimento/ia-monitoramento')
export class IaMonitoramentoController {
  constructor(
    private readonly monitoramento: IaMonitoramentoService,
    private readonly escopo: EscopoDadosService,
  ) {}

  @Get()
  @RequirePermission('configuracoes-gestao.agentes-ia.ver')
  @ApiOperation({ summary: 'Indicadores da IA por número, profissional e período' })
  @ApiZodQuery(iaMonitoramentoQuerySchema)
  @ApiZodResponse(200, iaMonitoramentoSchema)
  @ApiErrorResponses(400, 401, 403)
  indicadores(
    @Query(new ZodValidationPipe(iaMonitoramentoQuerySchema)) query: IaMonitoramentoQuery,
  ): Promise<IaMonitoramento> {
    return this.monitoramento.indicadores(query);
  }

  /** Só a administração mexe no opt-out de um contato: perfil restrito a profissionais não. */
  @Post('contatos/:id/opt-out')
  @RequirePermission('configuracoes-gestao.agentes-ia.editar')
  @ApiOperation({ summary: 'Registra ou desfaz o opt-out de um contato (pedido fora do WhatsApp)' })
  @ApiZodBody(optOutContatoInputSchema)
  @ApiZodResponse(200, optOutContatoSchema)
  @ApiErrorResponses(400, 401, 403, 404)
  optOut(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(optOutContatoInputSchema)) body: OptOutContatoInput,
  ): Promise<OptOutContato> {
    if (this.escopo.restrito()) throw semPermissao();
    return this.monitoramento.definirOptOut(id, body.ativo);
  }
}

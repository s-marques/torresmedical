import { Controller, Get, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  crmVisaoGeralQuerySchema,
  crmVisaoGeralSchema,
  type CrmVisaoGeral,
  type CrmVisaoGeralQuery,
} from '@torres/shared';
import { RequirePermission } from '../../../common/auth/auth.decorators';
import {
  ApiErrorResponses,
  ApiZodQuery,
  ApiZodResponse,
} from '../../../common/swagger/zod-openapi';
import { ZodValidationPipe } from '../../../common/validation/zod-validation.pipe';
import { CrmVisaoGeralService } from './crm-visao-geral.service';

/** Visão Geral do CRM (`/crm/visao-geral`): só leitura. */
@ApiTags('Comercial / Atendimento: Visão Geral do CRM')
@Controller('comercial-atendimento/crm-visao-geral')
export class CrmVisaoGeralController {
  constructor(private readonly visaoGeral: CrmVisaoGeralService) {}

  @Get()
  @RequirePermission('comercial-atendimento.crm-visao-geral.ver')
  @ApiOperation({ summary: 'Indicadores do CRM e atividade recente do período' })
  @ApiZodQuery(crmVisaoGeralQuerySchema)
  @ApiZodResponse(200, crmVisaoGeralSchema)
  @ApiErrorResponses(400, 401, 403)
  resumo(
    @Query(new ZodValidationPipe(crmVisaoGeralQuerySchema)) query: CrmVisaoGeralQuery,
  ): Promise<CrmVisaoGeral> {
    return this.visaoGeral.resumo(query);
  }
}

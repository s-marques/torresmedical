import { Body, Controller, Get, HttpCode, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  aplicarReajusteContratoSchema,
  contratoSalaReajusteSchema,
  contratoSalaReajustesResponseSchema,
  type AplicarReajusteContratoInput,
  type ContratoSalaReajuste,
  type ContratoSalaReajustesResponse,
} from '@torres/shared';
import { Audit } from '../../../common/audit/audit.decorator';
import { RequirePermission } from '../../../common/auth/auth.decorators';
import { ApiErrorResponses, ApiZodBody, ApiZodResponse } from '../../../common/swagger/zod-openapi';
import { IdParam } from '../../../common/validation/id-param.decorator';
import { ZodValidationPipe } from '../../../common/validation/zod-validation.pipe';
import { ContratosSalaReajusteService } from './contratos-sala-reajuste.service';

/**
 * Reajuste e histórico de valores dos contratos de sala (issue #168). O `POST` audita a criação
 * do registro do histórico (`ContratoSalaReajuste`); a alteração do valor do contrato é
 * auditada pelo service (`ContratoSala`, UPDATE, com before/after).
 */
@ApiTags('Gestão Profissionais: Reajuste dos contratos de salas')
@Controller('gestao-profissionais/contratos-sala/:id/reajustes')
export class ContratosSalaReajusteController {
  constructor(private readonly reajustes: ContratosSalaReajusteService) {}

  @Get()
  @RequirePermission('gestao-profissionais.salas.ver')
  @ApiOperation({ summary: 'Histórico de valores do contrato (cada reajuste aplicado)' })
  @ApiZodResponse(200, contratoSalaReajustesResponseSchema)
  @ApiErrorResponses(401, 403, 404)
  listar(@IdParam() id: string): Promise<ContratoSalaReajustesResponse> {
    return this.reajustes.listar(id);
  }

  @Post()
  @HttpCode(201)
  @RequirePermission('gestao-profissionais.salas.editar')
  @Audit({ entity: 'ContratoSalaReajuste' })
  @ApiOperation({ summary: 'Aplica o reajuste (percentual e vigência) e grava o histórico' })
  @ApiZodBody(aplicarReajusteContratoSchema)
  @ApiZodResponse(201, contratoSalaReajusteSchema)
  @ApiErrorResponses(400, 401, 403, 404, 409)
  aplicar(
    @IdParam() id: string,
    @Body(new ZodValidationPipe(aplicarReajusteContratoSchema)) body: AplicarReajusteContratoInput,
  ): Promise<ContratoSalaReajuste> {
    return this.reajustes.aplicar(id, body);
  }
}

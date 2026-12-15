import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put } from '@nestjs/common';
import { ApiOperation, ApiParam, ApiTags } from '@nestjs/swagger';
import {
  integracaoWhatsappSchema,
  integracoesWhatsappSchema,
  PROVEDORES_WHATSAPP,
  provedorWhatsappSchema,
  salvarIntegracaoWhatsappSchema,
  testeConexaoWhatsappSchema,
  type IntegracaoWhatsapp,
  type ProvedorWhatsapp,
  type SalvarIntegracaoWhatsappInput,
  type TesteConexaoWhatsapp,
} from '@torres/shared';
import { RequirePermission } from '../../../common/auth/auth.decorators';
import { ApiErrorResponses, ApiZodBody, ApiZodResponse } from '../../../common/swagger/zod-openapi';
import { ZodValidationPipe } from '../../../common/validation/zod-validation.pipe';
import { IntegracoesWhatsappService } from './integracoes-whatsapp.service';

const PERMISSAO = 'configuracoes-gestao.integracoes-whatsapp.gerir';

/** Provedor da rota (`DINASTI_API` ou `EVOLUTION_GO`); inválido → 400. */
const ProvedorParam = (): ParameterDecorator =>
  Param('provedor', new ZodValidationPipe(provedorWhatsappSchema));

const DOC_PROVEDOR = { name: 'provedor', enum: PROVEDORES_WHATSAPP };

/**
 * Minha Empresa › Integrações, card "WhatsApp" (issue #374): conexão com os gateways da VPS.
 * A auditoria das escritas é gravada pelo service (a rota usa o provedor, não um `:id`).
 */
@ApiTags('Configurações / Gestão: Minha Empresa (integrações WhatsApp)')
@Controller('configuracoes-gestao/integracoes-whatsapp')
export class IntegracoesWhatsappController {
  constructor(private readonly integracoes: IntegracoesWhatsappService) {}

  @Get()
  @RequirePermission(PERMISSAO)
  @ApiOperation({ summary: 'Os dois provedores, com URL e se o token está definido' })
  @ApiZodResponse(200, integracoesWhatsappSchema)
  @ApiErrorResponses(401, 403)
  listar(): Promise<IntegracaoWhatsapp[]> {
    return this.integracoes.listar();
  }

  @Put(':provedor')
  @RequirePermission(PERMISSAO)
  @ApiOperation({ summary: 'Salva URL e token (em branco mantém o atual)' })
  @ApiParam(DOC_PROVEDOR)
  @ApiZodBody(salvarIntegracaoWhatsappSchema)
  @ApiZodResponse(200, integracaoWhatsappSchema)
  @ApiErrorResponses(400, 401, 403)
  salvar(
    @ProvedorParam() provedor: ProvedorWhatsapp,
    @Body(new ZodValidationPipe(salvarIntegracaoWhatsappSchema))
    body: SalvarIntegracaoWhatsappInput,
  ): Promise<IntegracaoWhatsapp> {
    return this.integracoes.salvar(provedor, body);
  }

  @Delete(':provedor')
  @RequirePermission(PERMISSAO)
  @HttpCode(200)
  @ApiOperation({ summary: 'Remove a configuração do provedor' })
  @ApiParam(DOC_PROVEDOR)
  @ApiZodResponse(200, integracaoWhatsappSchema)
  @ApiErrorResponses(400, 401, 403, 404)
  remover(@ProvedorParam() provedor: ProvedorWhatsapp): Promise<IntegracaoWhatsapp> {
    return this.integracoes.remover(provedor);
  }

  @Post(':provedor/testar')
  @RequirePermission(PERMISSAO)
  @HttpCode(200)
  @ApiOperation({ summary: 'Testa a conexão com o servidor do provedor e o token' })
  @ApiParam(DOC_PROVEDOR)
  @ApiZodResponse(200, testeConexaoWhatsappSchema)
  @ApiErrorResponses(400, 401, 403, 404, 422)
  testar(@ProvedorParam() provedor: ProvedorWhatsapp): Promise<TesteConexaoWhatsapp> {
    return this.integracoes.testar(provedor);
  }
}

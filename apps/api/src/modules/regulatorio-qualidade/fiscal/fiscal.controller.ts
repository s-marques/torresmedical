import { Body, Controller, Get, Put, Query, StreamableFile } from '@nestjs/common';
import { ApiOperation, ApiProduces, ApiTags } from '@nestjs/swagger';
import {
  configuracaoFiscalSchema,
  exportNotasFiscaisQuerySchema,
  listNotasFiscaisQuerySchema,
  notaFiscalPageSchema,
  salvarConfiguracaoFiscalSchema,
  type ConfiguracaoFiscal,
  type ConfiguracaoFiscalInput,
  type ExportNotasFiscaisQuery,
  type ListNotasFiscaisQuery,
  type NotaFiscal,
} from '@torres/shared';
import { Audit } from '../../../common/audit/audit.decorator';
import { CurrentUser, RequirePermission } from '../../../common/auth/auth.decorators';
import type { UsuarioAutenticado } from '../../../common/auth/usuario-autenticado';
import { toStreamableFile } from '../../../common/export/export-response';
import type { Page } from '../../../common/pagination/paginate';
import {
  ApiErrorResponses,
  ApiZodBody,
  ApiZodQuery,
  ApiZodResponse,
} from '../../../common/swagger/zod-openapi';
import { ZodValidationPipe } from '../../../common/validation/zod-validation.pipe';
import { FiscalService } from './fiscal.service';

/** Tela Fiscal (`/fiscal`): abas Notas Fiscais e Configuração. */
@ApiTags('Regulatório / Qualidade: Fiscal')
@Controller('regulatorio-qualidade/fiscal')
export class FiscalController {
  constructor(private readonly fiscal: FiscalService) {}

  @Get('notas')
  @RequirePermission('regulatorio-qualidade.fiscal.ver')
  @ApiOperation({ summary: 'Notas fiscais: lista paginada, com busca, chips e ordenação' })
  @ApiZodQuery(listNotasFiscaisQuerySchema)
  @ApiZodResponse(200, notaFiscalPageSchema)
  @ApiErrorResponses(400, 401, 403)
  listNotas(
    @Query(new ZodValidationPipe(listNotasFiscaisQuerySchema)) query: ListNotasFiscaisQuery,
  ): Promise<Page<NotaFiscal>> {
    return this.fiscal.listNotas(query);
  }

  @Get('notas/export')
  @RequirePermission('regulatorio-qualidade.fiscal.exportar')
  @Audit({ entity: 'NotaFiscal', action: 'EXPORT' })
  @ApiOperation({ summary: 'Exporta as notas em Excel ou PDF, com a busca da listagem' })
  @ApiZodQuery(exportNotasFiscaisQuerySchema)
  @ApiProduces(
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/pdf',
    'text/csv',
  )
  @ApiErrorResponses(400, 401, 403, 422)
  async exportNotas(
    @Query(new ZodValidationPipe(exportNotasFiscaisQuerySchema)) query: ExportNotasFiscaisQuery,
  ): Promise<StreamableFile> {
    return toStreamableFile(await this.fiscal.exportNotas(query));
  }

  @Get('configuracao')
  @RequirePermission('regulatorio-qualidade.fiscal.ver')
  @ApiOperation({ summary: 'Configuração fiscal da empresa (aba Configuração)' })
  @ApiZodResponse(200, configuracaoFiscalSchema)
  @ApiErrorResponses(401, 403)
  obterConfiguracao(@CurrentUser() usuario: UsuarioAutenticado): Promise<ConfiguracaoFiscal> {
    return this.fiscal.obterConfiguracao(usuario.empresaId);
  }

  @Put('configuracao')
  @RequirePermission('regulatorio-qualidade.fiscal.editar')
  @ApiOperation({ summary: 'Salva a configuração fiscal (cria na primeira vez)' })
  @ApiZodBody(salvarConfiguracaoFiscalSchema)
  @ApiZodResponse(200, configuracaoFiscalSchema)
  @ApiErrorResponses(400, 401, 403)
  salvarConfiguracao(
    @Body(new ZodValidationPipe(salvarConfiguracaoFiscalSchema)) body: ConfiguracaoFiscalInput,
    @CurrentUser() usuario: UsuarioAutenticado,
  ): Promise<ConfiguracaoFiscal> {
    return this.fiscal.salvarConfiguracao(usuario.empresaId, body);
  }
}

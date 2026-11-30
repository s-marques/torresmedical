import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Patch,
  Post,
  Query,
  StreamableFile,
} from '@nestjs/common';
import { ApiOperation, ApiProduces, ApiTags } from '@nestjs/swagger';
import {
  createSkuCoworkingSchema,
  createSkuPrecoSchema,
  exportSkusCoworkingQuerySchema,
  listSkusCoworkingQuerySchema,
  precoVigenteQuerySchema,
  precoVigenteSchema,
  skuCoworkingDetalheSchema,
  skuCoworkingPageSchema,
  skuPrecoSchema,
  updateSkuCoworkingSchema,
  type CreateSkuCoworkingInput,
  type CreateSkuPrecoInput,
  type ExportSkusCoworkingQuery,
  type ListSkusCoworkingQuery,
  type PrecoVigente,
  type PrecoVigenteQuery,
  type SkuCoworking,
  type SkuCoworkingDetalhe,
  type SkuPreco,
  type UpdateSkuCoworkingInput,
} from '@torres/shared';
import { Audit } from '../../../common/audit/audit.decorator';
import { RequirePermission } from '../../../common/auth/auth.decorators';
import { toStreamableFile } from '../../../common/export/export-response';
import type { Page } from '../../../common/pagination/paginate';
import {
  ApiErrorResponses,
  ApiZodBody,
  ApiZodQuery,
  ApiZodResponse,
} from '../../../common/swagger/zod-openapi';
import { IdParam } from '../../../common/validation/id-param.decorator';
import { ZodValidationPipe } from '../../../common/validation/zod-validation.pipe';
import { SkusCoworkingService } from './skus-coworking.service';

const ENTITY = 'SkuCoworking';

/** Tela Catálogo do Coworking (`/skus-coworking`), issue #169. */
@ApiTags('Compras / Estoque: Catálogo do Coworking (SKU)')
@Controller('compras-estoque/skus-coworking')
export class SkusCoworkingController {
  constructor(private readonly skus: SkusCoworkingService) {}

  @Get()
  @RequirePermission('compras-estoque.skus-coworking.ver')
  @ApiOperation({ summary: 'Lista paginada, com busca, status, categoria e ordenação' })
  @ApiZodQuery(listSkusCoworkingQuerySchema)
  @ApiZodResponse(200, skuCoworkingPageSchema)
  @ApiErrorResponses(400, 401, 403)
  list(
    @Query(new ZodValidationPipe(listSkusCoworkingQuerySchema)) query: ListSkusCoworkingQuery,
  ): Promise<Page<SkuCoworking>> {
    return this.skus.list(query);
  }

  // Antes de ":id" para "export" não ser tratado como id.
  @Get('export')
  @RequirePermission('compras-estoque.skus-coworking.exportar')
  @Audit({ entity: ENTITY, action: 'EXPORT' })
  @ApiOperation({
    summary: 'Exporta em Excel, PDF ou CSV com os filtros e a ordenação da listagem',
  })
  @ApiZodQuery(exportSkusCoworkingQuerySchema)
  @ApiProduces(
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/pdf',
    'text/csv',
  )
  @ApiErrorResponses(400, 401, 403, 422)
  async export(
    @Query(new ZodValidationPipe(exportSkusCoworkingQuerySchema)) query: ExportSkusCoworkingQuery,
  ): Promise<StreamableFile> {
    return toStreamableFile(await this.skus.export(query));
  }

  @Get(':id')
  @RequirePermission('compras-estoque.skus-coworking.ver')
  @ApiOperation({ summary: 'Detalhe, com o histórico de preços' })
  @ApiZodResponse(200, skuCoworkingDetalheSchema)
  @ApiErrorResponses(400, 401, 403, 404)
  detalhe(@IdParam() id: string): Promise<SkuCoworkingDetalhe> {
    return this.skus.detalhe(id);
  }

  /** O contrato de sala preenche o valor padrão com este preço (qualquer tela que usa o SKU). */
  @Get(':id/preco-vigente')
  @RequirePermission('compras-estoque.skus-coworking.ver', 'gestao-profissionais.salas.ver')
  @ApiOperation({ summary: 'Preço que vale numa data (padrão: hoje)' })
  @ApiZodQuery(precoVigenteQuerySchema)
  @ApiZodResponse(200, precoVigenteSchema)
  @ApiErrorResponses(400, 401, 403, 404)
  precoVigente(
    @IdParam() id: string,
    @Query(new ZodValidationPipe(precoVigenteQuerySchema)) query: PrecoVigenteQuery,
  ): Promise<PrecoVigente> {
    return this.skus.precoVigente(id, query.data);
  }

  @Post()
  @RequirePermission('compras-estoque.skus-coworking.criar')
  @Audit({ entity: ENTITY })
  @ApiOperation({ summary: 'Cria o SKU com o primeiro preço' })
  @ApiZodBody(createSkuCoworkingSchema)
  @ApiZodResponse(201, skuCoworkingDetalheSchema)
  @ApiErrorResponses(400, 401, 403, 409)
  create(
    @Body(new ZodValidationPipe(createSkuCoworkingSchema)) body: CreateSkuCoworkingInput,
  ): Promise<SkuCoworkingDetalhe> {
    return this.skus.create(body);
  }

  @Patch(':id')
  @RequirePermission('compras-estoque.skus-coworking.editar')
  @Audit({ entity: ENTITY })
  @ApiOperation({ summary: 'Altera os dados do SKU (o preço muda em /precos)' })
  @ApiZodBody(updateSkuCoworkingSchema)
  @ApiZodResponse(200, skuCoworkingDetalheSchema)
  @ApiErrorResponses(400, 401, 403, 404, 409)
  update(
    @IdParam() id: string,
    @Body(new ZodValidationPipe(updateSkuCoworkingSchema)) body: UpdateSkuCoworkingInput,
  ): Promise<SkuCoworkingDetalhe> {
    return this.skus.update(id, body);
  }

  @Post(':id/precos')
  @RequirePermission('compras-estoque.skus-coworking.editar')
  @Audit({ entity: 'SkuCoworkingPreco' })
  @ApiOperation({ summary: 'Novo preço a partir de uma data de vigência' })
  @ApiZodBody(createSkuPrecoSchema)
  @ApiZodResponse(201, skuPrecoSchema)
  @ApiErrorResponses(400, 401, 403, 404, 409)
  adicionarPreco(
    @IdParam() id: string,
    @Body(new ZodValidationPipe(createSkuPrecoSchema)) body: CreateSkuPrecoInput,
  ): Promise<SkuPreco> {
    return this.skus.adicionarPreco(id, body);
  }

  @Delete(':id')
  @RequirePermission('compras-estoque.skus-coworking.excluir')
  @HttpCode(200)
  @Audit({ entity: ENTITY })
  @ApiOperation({ summary: 'Exclui (exclusão lógica). Só se nenhum contrato de sala usar o SKU' })
  @ApiZodResponse(200, skuCoworkingDetalheSchema)
  @ApiErrorResponses(400, 401, 403, 404, 409)
  remove(@IdParam() id: string): Promise<SkuCoworkingDetalhe> {
    return this.skus.remove(id);
  }
}

import { Controller, Get, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  anunciosWhatsappResponseSchema,
  listAnunciosWhatsappQuerySchema,
  type AnunciosWhatsappResponse,
  type ListAnunciosWhatsappQuery,
} from '@torres/shared';
import { RequirePermission } from '../../../common/auth/auth.decorators';
import {
  ApiErrorResponses,
  ApiZodQuery,
  ApiZodResponse,
} from '../../../common/swagger/zod-openapi';
import { ZodValidationPipe } from '../../../common/validation/zod-validation.pipe';
import { AnunciosWhatsappService } from './anuncios-whatsapp.service';

/** Conversas vindas de anúncio (Click-to-WhatsApp), agrupadas por anúncio. */
@ApiTags('Comercial / Atendimento: WhatsApp')
@Controller('comercial-atendimento/anuncios-whatsapp')
export class AnunciosWhatsappController {
  constructor(private readonly anuncios: AnunciosWhatsappService) {}

  @Get()
  @RequirePermission('comercial-atendimento.whatsapp.ver')
  @ApiOperation({
    summary: 'Cliques e conversas por anúncio no período (padrão: últimos 30 dias)',
  })
  @ApiZodQuery(listAnunciosWhatsappQuerySchema)
  @ApiZodResponse(200, anunciosWhatsappResponseSchema)
  @ApiErrorResponses(400, 401, 403)
  porAnuncio(
    @Query(new ZodValidationPipe(listAnunciosWhatsappQuerySchema))
    query: ListAnunciosWhatsappQuery,
  ): Promise<AnunciosWhatsappResponse> {
    return this.anuncios.porAnuncio(query);
  }
}

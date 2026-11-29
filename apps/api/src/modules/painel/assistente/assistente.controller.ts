import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import { ApiOperation, ApiParam, ApiTags } from '@nestjs/swagger';
import {
  conversaAssistenteDetalheSchema,
  listaConversasAssistenteSchema,
  perguntarAssistenteSchema,
  respostaAssistenteSchema,
  type ConversaAssistenteDetalhe,
  type ListaConversasAssistente,
  type PerguntarAssistenteInput,
  type RespostaAssistente,
} from '@torres/shared';
import { CurrentUser, RequirePermission } from '../../../common/auth/auth.decorators';
import type { UsuarioAutenticado } from '../../../common/auth/usuario-autenticado';
import { ApiErrorResponses, ApiZodBody, ApiZodResponse } from '../../../common/swagger/zod-openapi';
import { ZodValidationPipe } from '../../../common/validation/zod-validation.pipe';
import { AssistenteService } from './assistente.service';

/**
 * Tela Busca Inteligente (`/busca`, issue #59). As conversas são pessoais: cada usuário só acessa
 * as suas. A auditoria é gravada pelo service, só com ids (o texto da conversa pode ter dado
 * pessoal e não vai para o `audit_log`).
 */
@ApiTags('Painel: Assistente Inteligente')
@Controller('painel/assistente')
export class AssistenteController {
  constructor(private readonly assistente: AssistenteService) {}

  @Get('conversas')
  @RequirePermission('painel.busca-inteligente.ver')
  @ApiOperation({ summary: 'Conversas do usuário, da mais recente para a mais antiga' })
  @ApiZodResponse(200, listaConversasAssistenteSchema)
  @ApiErrorResponses(401, 403)
  listar(@CurrentUser() usuario: UsuarioAutenticado): Promise<ListaConversasAssistente> {
    return this.assistente.listar(usuario);
  }

  @Get('conversas/:id')
  @RequirePermission('painel.busca-inteligente.ver')
  @ApiOperation({ summary: 'Conversa com as mensagens' })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiZodResponse(200, conversaAssistenteDetalheSchema)
  @ApiErrorResponses(400, 401, 403, 404)
  detalhe(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() usuario: UsuarioAutenticado,
  ): Promise<ConversaAssistenteDetalhe> {
    return this.assistente.detalhe(usuario, id);
  }

  @Post('perguntas')
  @RequirePermission('painel.busca-inteligente.criar')
  @ApiOperation({
    summary: 'Pergunta ao assistente; sem conversaId abre uma conversa nova',
  })
  @ApiZodBody(perguntarAssistenteSchema)
  @ApiZodResponse(201, respostaAssistenteSchema)
  @ApiErrorResponses(400, 401, 403, 404, 429, 503)
  perguntar(
    @Body(new ZodValidationPipe(perguntarAssistenteSchema)) input: PerguntarAssistenteInput,
    @CurrentUser() usuario: UsuarioAutenticado,
  ): Promise<RespostaAssistente> {
    return this.assistente.perguntar(usuario, input);
  }

  @Delete('conversas/:id')
  @HttpCode(204)
  @RequirePermission('painel.busca-inteligente.excluir')
  @ApiOperation({ summary: 'Exclui (logicamente) uma conversa do usuário' })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiErrorResponses(400, 401, 403, 404)
  excluir(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() usuario: UsuarioAutenticado,
  ): Promise<void> {
    return this.assistente.excluir(usuario, id);
  }
}

import { Body, Controller, Get, HttpCode, Param, Post } from '@nestjs/common';
import { ApiOperation, ApiParam, ApiTags } from '@nestjs/swagger';
import { conexaoCanalWhatsappSchema, type ConexaoCanalWhatsapp } from '@torres/shared';
import { z } from 'zod';
import { Public, RequirePermission } from '../../../common/auth/auth.decorators';
import { ApiErrorResponses, ApiZodResponse } from '../../../common/swagger/zod-openapi';
import { IdParam } from '../../../common/validation/id-param.decorator';
import { ZodValidationPipe } from '../../../common/validation/zod-validation.pipe';
import { ConexaoCanalWhatsappService } from './conexao-canal-whatsapp.service';

const PERMISSAO = 'configuracoes-gestao.agentes-ia.editar';

/**
 * Conexão do canal com o provedor (issue #375), no card da tela Agentes IA. O QR Code dá acesso
 * ao número: só quem edita os canais vê. A auditoria das mudanças de status fica no service
 * (as rotas não devolvem o canal).
 */
@ApiTags('Configurações / Gestão: Agentes IA (conexão do canal WhatsApp)')
@Controller('configuracoes-gestao/canais-whatsapp')
export class ConexaoCanalWhatsappController {
  constructor(private readonly conexao: ConexaoCanalWhatsappService) {}

  @Post(':id/conectar')
  @HttpCode(200)
  @RequirePermission(PERMISSAO)
  @ApiOperation({ summary: 'Cria a instância no provedor (se preciso) e inicia o pareamento' })
  @ApiZodResponse(200, conexaoCanalWhatsappSchema)
  @ApiErrorResponses(400, 401, 403, 404, 422)
  conectar(@IdParam() id: string): Promise<ConexaoCanalWhatsapp> {
    return this.conexao.conectar(id);
  }

  @Get(':id/conexao')
  @RequirePermission(PERMISSAO)
  @ApiOperation({ summary: 'Status no provedor e o QR Code atual, enquanto não conecta' })
  @ApiZodResponse(200, conexaoCanalWhatsappSchema)
  @ApiErrorResponses(400, 401, 403, 404, 422)
  consultar(@IdParam() id: string): Promise<ConexaoCanalWhatsapp> {
    return this.conexao.consultar(id);
  }

  @Post(':id/desconectar')
  @HttpCode(200)
  @RequirePermission(PERMISSAO)
  @ApiOperation({ summary: 'Desvincula o número (para voltar, é preciso ler um QR Code novo)' })
  @ApiZodResponse(200, conexaoCanalWhatsappSchema)
  @ApiErrorResponses(400, 401, 403, 404, 422)
  desconectar(@IdParam() id: string): Promise<ConexaoCanalWhatsapp> {
    return this.conexao.desconectar(id);
  }
}

const segredoSchema = z.string().regex(/^[0-9a-f]{64}$/);

/**
 * Webhook dos provedores (DinastiAPI e Evolution Go), sem login: eles não assinam as chamadas,
 * então a URL de cada canal leva um segredo de 256 bits. Recebe o status da conexão (#375), as
 * mensagens e as confirmações de entrega/leitura (#376); estas vão para a fila.
 */
@ApiTags('Configurações / Gestão: Agentes IA (conexão do canal WhatsApp)')
@Controller('configuracoes-gestao/canais-whatsapp')
export class WebhookCanalWhatsappController {
  constructor(private readonly conexao: ConexaoCanalWhatsappService) {}

  @Public()
  @Post(':id/webhook/:segredo')
  @HttpCode(204)
  @ApiOperation({ summary: 'Eventos do provedor (conexão, mensagens e confirmações de leitura)' })
  @ApiParam({ name: 'segredo', description: 'Segredo do webhook do canal' })
  @ApiErrorResponses(400, 404, 422)
  async receber(
    @IdParam() id: string,
    @Param('segredo', new ZodValidationPipe(segredoSchema)) segredo: string,
    @Body() corpo: unknown,
  ): Promise<void> {
    await this.conexao.webhook(id, segredo, corpo);
  }
}

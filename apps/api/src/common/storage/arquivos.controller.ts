import {
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Post,
  Query,
  Req,
  StreamableFile,
  UploadedFile,
} from '@nestjs/common';
import { ApiBody, ApiConsumes, ApiOperation, ApiProduces, ApiTags } from '@nestjs/swagger';
import {
  ARQUIVO_CAMPO,
  ARQUIVO_USO_KEYS,
  arquivoSchema,
  uploadArquivoQuerySchema,
  type UploadArquivoQuery,
} from '@torres/shared';
import { Audit } from '../audit/audit.decorator';
import { SomenteAutenticado } from '../auth/auth.decorators';
import { semPermissao } from '../auth/escopo-dados.service';
import type { RequisicaoAutenticada } from '../auth/usuario-autenticado';
import { ApiErrorResponses, ApiZodQuery, ApiZodResponse } from '../swagger/zod-openapi';
import { IdParam } from '../validation/id-param.decorator';
import { ZodValidationPipe } from '../validation/zod-validation.pipe';
import { ArquivoAcessoRegistry, arquivoNaoEncontrado } from './arquivo-acesso.registry';
import { ArquivosService, type ArquivoDto, type ArquivoRecebido } from './arquivos.service';
import { PERMISSOES_UPLOAD } from './permissoes-upload';

const ENTITY = 'Arquivo';

/**
 * Arquivos dos formulários de várias telas. O envio exige a permissão do uso; o conteúdo,
 * o acesso ao registro dono (`ArquivoAcessoRegistry`).
 */
@ApiTags('Arquivos')
@SomenteAutenticado()
@Controller('arquivos')
export class ArquivosController {
  constructor(
    private readonly arquivos: ArquivosService,
    private readonly acesso: ArquivoAcessoRegistry,
  ) {}

  @Post()
  @Audit({ entity: ENTITY })
  @ApiOperation({
    summary: 'Envia um arquivo (multipart, campo "arquivo") para o uso informado',
    description: `Usos: ${ARQUIVO_USO_KEYS.join(', ')}. Cada uso tem formatos e tamanho máximo próprios.`,
  })
  @ApiConsumes('multipart/form-data')
  @ApiZodQuery(uploadArquivoQuerySchema)
  @ApiBody({
    schema: {
      type: 'object',
      required: [ARQUIVO_CAMPO],
      properties: { [ARQUIVO_CAMPO]: { type: 'string', format: 'binary' } },
    },
  })
  @ApiZodResponse(201, arquivoSchema)
  @ApiErrorResponses(400, 401, 403)
  upload(
    @Query(new ZodValidationPipe(uploadArquivoQuerySchema)) query: UploadArquivoQuery,
    @UploadedFile() arquivo: ArquivoRecebido | undefined,
    @Req() { usuario }: RequisicaoAutenticada,
  ): Promise<ArquivoDto> {
    if (!PERMISSOES_UPLOAD[query.uso].some((p) => usuario?.permissoes.has(p))) {
      throw semPermissao();
    }
    return this.arquivos.upload(query.uso, arquivo);
  }

  @Get(':id/conteudo')
  @Header('X-Content-Type-Options', 'nosniff')
  @Header('Cache-Control', 'private, no-store')
  @ApiOperation({ summary: 'Conteúdo, depois de conferir o acesso ao registro dono' })
  @ApiProduces('application/octet-stream')
  @ApiErrorResponses(400, 401, 403, 404)
  async conteudo(
    @IdParam() id: string,
    @Req() { usuario }: RequisicaoAutenticada,
  ): Promise<StreamableFile> {
    if (!usuario) throw semPermissao();
    await this.acesso.autorizar(await this.arquivos.registro(id), usuario);
    const { arquivo, stream } = await this.arquivos.ler(id);
    return new StreamableFile(stream, {
      type: arquivo.contentType,
      length: arquivo.tamanho,
      disposition: contentDisposition(arquivo.nomeOriginal),
    });
  }

  @Delete(':id')
  @HttpCode(200)
  @Audit({ entity: ENTITY })
  @ApiOperation({ summary: 'Descarta um envio próprio ainda não vinculado' })
  @ApiZodResponse(200, arquivoSchema)
  @ApiErrorResponses(400, 401, 404)
  async remove(
    @IdParam() id: string,
    @Req() { usuario }: RequisicaoAutenticada,
  ): Promise<ArquivoDto> {
    const registro = await this.arquivos.registro(id);
    // Arquivo de um registro só sai pela tela dono.
    if (registro.vinculadoEm || registro.criadoPor !== usuario?.id) throw arquivoNaoEncontrado();
    return this.arquivos.remove(id);
  }
}

/** Sempre `attachment`: o navegador não abre o arquivo como página. Nome em UTF-8. */
export function contentDisposition(nome: string): string {
  const ascii = nome
    .normalize('NFD')
    .replaceAll(/[^\x20-\x7E]/g, '')
    .replaceAll(/["\\]/g, '');
  return `attachment; filename="${ascii || 'arquivo'}"; filename*=UTF-8''${encodeURIComponent(nome)}`;
}

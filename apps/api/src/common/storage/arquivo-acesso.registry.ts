import { Injectable } from '@nestjs/common';
import type { ArquivoUso } from '@torres/shared';
import { semPermissao } from '../auth/escopo-dados.service';
import type { UsuarioAutenticado } from '../auth/usuario-autenticado';
import { BusinessException } from '../errors/api.exception';
import { ErrorCode } from '../errors/error-codes';
import { PERMISSOES_UPLOAD } from './permissoes-upload';

export const VALIDADE_TEMPORARIO_MS = 24 * 60 * 60 * 1000;

/**
 * O módulo dono confere se o usuário pode ver o arquivo (permissão, escopo e vínculo atual).
 * `false`, ou uma exceção de acesso, nega.
 */
export type VerificadorAcesso = (
  arquivoId: string,
  usuario: UsuarioAutenticado,
) => Promise<boolean>;

export function arquivoNaoEncontrado(): BusinessException {
  return new BusinessException(ErrorCode.NOT_FOUND, 'Arquivo não encontrado', { status: 404 });
}

/** Quem responde por cada uso. Uso sem verificador é sempre negado. */
@Injectable()
export class ArquivoAcessoRegistry {
  private readonly verificadores = new Map<ArquivoUso, VerificadorAcesso>();

  registrar(uso: ArquivoUso, verificador: VerificadorAcesso): void {
    this.verificadores.set(uso, verificador);
  }

  async autorizar(
    arquivo: {
      id: string;
      uso: string;
      criadoPor: string | null;
      createdAt: Date;
      vinculadoEm: Date | null;
    },
    usuario: UsuarioAutenticado,
  ): Promise<void> {
    const uso = arquivo.uso as ArquivoUso;
    if (!arquivo.vinculadoEm) {
      const proprio =
        arquivo.criadoPor === usuario.id &&
        arquivo.createdAt.getTime() > Date.now() - VALIDADE_TEMPORARIO_MS &&
        PERMISSOES_UPLOAD[uso]?.some((p) => usuario.permissoes.has(p));
      if (!proprio) throw arquivoNaoEncontrado();
      return;
    }
    const verificador = this.verificadores.get(uso);
    if (!verificador || !(await verificador(arquivo.id, usuario))) throw semPermissao();
  }
}

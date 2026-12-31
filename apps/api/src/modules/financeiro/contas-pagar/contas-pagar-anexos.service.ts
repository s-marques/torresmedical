import { TransactionHost } from '@nestjs-cls/transactional';
import { Injectable } from '@nestjs/common';
import type { ContaPagarAnexo } from '@torres/shared';
import type { ContaPagarAnexo as AnexoModel } from '../../../generated/prisma/client';
import { AuditService } from '../../../common/audit/audit.service';
import { RequestContextService } from '../../../common/context/request-context.service';
import { BusinessException } from '../../../common/errors/api.exception';
import type { PrismaAdapter } from '../../../common/prisma/prisma-transaction';
import { ArquivosService } from '../../../common/storage/arquivos.service';

export const USO_ARQUIVO_ANEXO = 'documento-conta-pagar';
export const ENTIDADE_ANEXO = 'ContaPagarAnexo';

/** Filtro e ordem dos anexos carregados junto com a conta. */
export const INCLUDE_ANEXOS = {
  where: { deletedAt: null },
  orderBy: { createdAt: 'asc' },
} as const;

/** Mesmos arquivos, em qualquer ordem. */
export function mesmosArquivos(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && new Set(a).size === new Set([...a, ...b]).size;
}

/**
 * Anexos da conta a pagar (issue #379): boleto, fatura, NF e comprovantes. O arquivo é enviado
 * antes em `/api/arquivos` (uso `documento-conta-pagar`) e aqui só se vincula à conta. Remover é
 * exclusão lógica; cada vínculo criado ou removido grava `audit_log` (entidade `ContaPagarAnexo`).
 */
@Injectable()
export class ContasPagarAnexosService {
  constructor(
    private readonly txHost: TransactionHost<PrismaAdapter>,
    private readonly arquivos: ArquivosService,
    private readonly audit: AuditService,
    private readonly contexto: RequestContextService,
  ) {}

  /** Passa para a conta os arquivos novos (temporários de quem está lançando). */
  async validar(novos: readonly string[]): Promise<void> {
    let invalidos = 0;
    for (const id of new Set(novos)) {
      if (!(await this.arquivos.vincular(id, USO_ARQUIVO_ANEXO))) invalidos++;
    }
    if (invalidos > 0) {
      throw new BusinessException('ARQUIVO_USO_INVALIDO', 'Anexo inválido', {
        status: 400,
        details: [
          { field: 'anexosArquivoIds', message: 'Há arquivo inexistente ou de outro tipo' },
        ],
      });
    }
  }

  async vincularComprovante(arquivoId: string): Promise<void> {
    if (!(await this.arquivos.vincular(arquivoId, 'comprovante-conta-pagar'))) {
      throw new BusinessException('ARQUIVO_USO_INVALIDO', 'Comprovante inválido', {
        status: 400,
        details: [{ field: 'comprovanteArquivoId', message: 'Envie o arquivo novamente' }],
      });
    }
  }

  /**
   * Deixa a conta com exatamente esta lista de arquivos: vincula os novos e remove (logicamente)
   * os que saíram. `atuais` são os anexos ativos já carregados.
   */
  async sincronizar(
    contaPagarId: string,
    atuais: readonly AnexoModel[],
    arquivoIds: readonly string[],
  ): Promise<void> {
    const desejados = new Set(arquivoIds);
    const jaVinculados = new Set(atuais.map((a) => a.arquivoId));
    const usuarioId = this.contexto.getUserId() ?? null;

    for (const anexo of atuais.filter((a) => !desejados.has(a.arquivoId))) {
      await this.txHost.tx.contaPagarAnexo.update({
        where: { id: anexo.id },
        data: { deletedAt: new Date() },
      });
      await this.audit.record({
        action: 'DELETE',
        entity: ENTIDADE_ANEXO,
        entityId: anexo.id,
        before: { contaPagarId, arquivoId: anexo.arquivoId },
      });
    }
    for (const arquivoId of arquivoIds.filter((id) => !jaVinculados.has(id))) {
      const criado = await this.txHost.tx.contaPagarAnexo.create({
        data: { contaPagarId, arquivoId, criadoPorId: usuarioId },
      });
      await this.audit.record({
        action: 'CREATE',
        entity: ENTIDADE_ANEXO,
        entityId: criado.id,
        after: { contaPagarId, arquivoId },
      });
    }
  }

  /** Anexos de várias contas, com nome e tamanho do arquivo (uma consulta só), por conta. */
  async porConta(
    contas: readonly { id: string; anexos: readonly AnexoModel[] }[],
  ): Promise<Map<string, ContaPagarAnexo[]>> {
    const todos = contas.flatMap((c) => c.anexos);
    const metadados = await this.arquivos.metadadosPorIds(todos.map((a) => a.arquivoId));
    return new Map(
      contas.map((conta) => [
        conta.id,
        conta.anexos.map((a) => ({
          id: a.id,
          arquivoId: a.arquivoId,
          nome: metadados.get(a.arquivoId)?.nomeOriginal ?? null,
          tamanho: metadados.get(a.arquivoId)?.tamanho ?? null,
          createdAt: a.createdAt.toISOString(),
        })),
      ]),
    );
  }
}

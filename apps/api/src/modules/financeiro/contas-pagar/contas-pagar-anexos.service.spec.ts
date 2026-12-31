import type { TransactionHost } from '@nestjs-cls/transactional';
import type { AuditService } from '../../../common/audit/audit.service';
import type { RequestContextService } from '../../../common/context/request-context.service';
import type { PrismaAdapter } from '../../../common/prisma/prisma-transaction';
import type { ArquivosService } from '../../../common/storage/arquivos.service';
import { ContasPagarAnexosService, mesmosArquivos } from './contas-pagar-anexos.service';

const CONTA_ID = '00000000-0000-4000-8000-0000000000c1';
const ARQ_1 = '00000000-0000-4000-8000-0000000000a1';
const ARQ_2 = '00000000-0000-4000-8000-0000000000a2';
const ARQ_3 = '00000000-0000-4000-8000-0000000000a3';

function anexo(id: string, arquivoId: string) {
  return {
    id,
    contaPagarId: CONTA_ID,
    arquivoId,
    criadoPorId: null,
    createdAt: new Date('2026-12-01T10:00:00.000Z'),
    deletedAt: null,
  };
}

function setup() {
  const contaPagarAnexo = {
    create: jest
      .fn()
      .mockImplementation(({ data }) => Promise.resolve(anexo('novo', data.arquivoId))),
    update: jest.fn().mockResolvedValue({}),
  };
  const txHost = { tx: { contaPagarAnexo } } as unknown as TransactionHost<PrismaAdapter>;
  const arquivos = {
    metadadosPorIds: jest.fn().mockResolvedValue(new Map()),
    vincular: jest.fn().mockResolvedValue(true),
  };
  const audit = { record: jest.fn().mockResolvedValue(undefined) };
  const contexto = { getUserId: jest.fn().mockReturnValue('00000000-0000-4000-8000-0000000000e1') };
  const service = new ContasPagarAnexosService(
    txHost,
    arquivos as unknown as ArquivosService,
    audit as unknown as AuditService,
    contexto as unknown as RequestContextService,
  );
  return { service, contaPagarAnexo, arquivos, audit };
}

describe('mesmosArquivos', () => {
  it('compara como conjunto, ignorando a ordem', () => {
    expect(mesmosArquivos([ARQ_1, ARQ_2], [ARQ_2, ARQ_1])).toBe(true);
    expect(mesmosArquivos([ARQ_1], [ARQ_1, ARQ_2])).toBe(false);
    expect(mesmosArquivos([ARQ_1, ARQ_2], [ARQ_1, ARQ_3])).toBe(false);
    expect(mesmosArquivos([], [])).toBe(true);
  });
});

describe('ContasPagarAnexosService', () => {
  it('validar vincula cada arquivo novo ao uso documento-conta-pagar', async () => {
    const { service, arquivos } = setup();
    await expect(service.validar([ARQ_1, ARQ_1, ARQ_2])).resolves.toBeUndefined();
    expect(arquivos.vincular.mock.calls).toEqual([
      [ARQ_1, 'documento-conta-pagar'],
      [ARQ_2, 'documento-conta-pagar'],
    ]);
  });

  it('validar e vincularComprovante recusam o arquivo que não pode ser vinculado', async () => {
    const { service, arquivos } = setup();
    arquivos.vincular.mockResolvedValue(false);
    const erro = { code: 'ARQUIVO_USO_INVALIDO' };
    await expect(service.validar([ARQ_1])).rejects.toMatchObject(erro);
    await expect(service.vincularComprovante(ARQ_2)).rejects.toMatchObject(erro);
  });

  it('validar sem arquivos não consulta o storage', async () => {
    const { service, arquivos } = setup();
    await service.validar([]);
    expect(arquivos.vincular).not.toHaveBeenCalled();
  });

  it('sincronizar vincula os novos, remove logicamente os que saíram e audita cada um', async () => {
    const { service, contaPagarAnexo, audit } = setup();
    await service.sincronizar(CONTA_ID, [anexo('a1', ARQ_1), anexo('a2', ARQ_2)], [ARQ_2, ARQ_3]);

    expect(contaPagarAnexo.update).toHaveBeenCalledTimes(1);
    expect(contaPagarAnexo.update.mock.calls[0][0]).toMatchObject({
      where: { id: 'a1' },
      data: { deletedAt: expect.any(Date) },
    });
    expect(contaPagarAnexo.create).toHaveBeenCalledTimes(1);
    expect(contaPagarAnexo.create.mock.calls[0][0].data).toMatchObject({
      contaPagarId: CONTA_ID,
      arquivoId: ARQ_3,
    });
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'DELETE',
        entity: 'ContaPagarAnexo',
        entityId: 'a1',
        before: { contaPagarId: CONTA_ID, arquivoId: ARQ_1 },
      }),
    );
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'CREATE',
        entity: 'ContaPagarAnexo',
        after: { contaPagarId: CONTA_ID, arquivoId: ARQ_3 },
      }),
    );
  });

  it('porConta devolve nome e tamanho do arquivo, agrupados por conta', async () => {
    const { service, arquivos } = setup();
    arquivos.metadadosPorIds.mockResolvedValue(
      new Map([[ARQ_1, { id: ARQ_1, nomeOriginal: 'boleto.pdf', tamanho: 1234 }]]),
    );
    const res = await service.porConta([
      { id: CONTA_ID, anexos: [anexo('a1', ARQ_1), anexo('a2', ARQ_2)] },
    ]);
    expect(res.get(CONTA_ID)).toEqual([
      expect.objectContaining({ id: 'a1', nome: 'boleto.pdf', tamanho: 1234 }),
      expect.objectContaining({ id: 'a2', nome: null, tamanho: null }),
    ]);
    expect(arquivos.metadadosPorIds).toHaveBeenCalledTimes(1);
  });
});

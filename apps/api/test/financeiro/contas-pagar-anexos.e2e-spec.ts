import type { INestApplication } from '@nestjs/common';
import { contaPagarSchema, CONTA_PAGAR_ANEXOS_MAX } from '@torres/shared';
import { PrismaService } from '../../src/common/prisma/prisma.service';
import { comUsuario, criarUsuarioTeste, type UsuarioTeste } from '../utils/auth';
import { createE2eApp } from '../utils/create-e2e-app';
import { truncateAll } from '../utils/database';
import { expectAudit } from '../utils/expect-audit';

const BASE = '/api/financeiro/contas-pagar';
const PERMISSOES_LANCADOR = [
  'financeiro.contas-pagar.ver',
  'financeiro.contas-pagar.criar',
  'financeiro.contas-pagar.editar',
] as const;
const NOVA_CONTA = { descricao: 'Aluguel', valor: 500, dataVencimento: '2099-12-10' };

/** Vários anexos por conta e conferência na aprovação (issue #379). */
describe('Contas a Pagar: anexos (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let lancador: UsuarioTeste;
  let aprovador: UsuarioTeste;
  let contador = 0;

  beforeAll(async () => {
    app = await createE2eApp();
    prisma = app.get(PrismaService);
  });

  beforeEach(async () => {
    await truncateAll(prisma);
    lancador = await criarUsuarioTeste(app, { permissoes: PERMISSOES_LANCADOR });
    aprovador = await criarUsuarioTeste(app, {
      permissoes: ['financeiro.contas-pagar.ver', 'financeiro.contas-pagar.aprovar'],
    });
  });

  afterAll(async () => {
    await app.close();
  });

  async function arquivo(uso = 'documento-conta-pagar', nome = 'boleto.pdf'): Promise<string> {
    contador += 1;
    const criado = await prisma.arquivo.create({
      data: {
        uso,
        nomeOriginal: nome,
        contentType: 'application/pdf',
        tamanho: 100,
        chave: `e2e/anexo-${contador}.pdf`,
        criadoPor: lancador.id,
      },
    });
    return criado.id;
  }

  async function lancar(anexosArquivoIds: string[] = []) {
    const res = await comUsuario(app, lancador)
      .post(BASE)
      .send({ ...NOVA_CONTA, anexosArquivoIds })
      .expect(201);
    return contaPagarSchema.parse(res.body);
  }

  const editar = (id: string, anexosArquivoIds: string[]) =>
    comUsuario(app, lancador)
      .patch(`${BASE}/${id}`)
      .send({ ...NOVA_CONTA, anexosArquivoIds });

  it('201: lança com vários anexos, lista no detalhe e audita CREATE de cada um', async () => {
    const [a, b] = [await arquivo(undefined, 'boleto.pdf'), await arquivo(undefined, 'nf.pdf')];
    const conta = await lancar([a, b]);
    expect(conta.anexos.map((x) => [x.arquivoId, x.nome])).toEqual([
      [a, 'boleto.pdf'],
      [b, 'nf.pdf'],
    ]);

    const detalhe = await comUsuario(app, aprovador).get(`${BASE}/${conta.id}`).expect(200);
    expect(contaPagarSchema.parse(detalhe.body).anexos).toHaveLength(2);

    for (const anexo of conta.anexos) {
      await expectAudit(prisma, {
        action: 'CREATE',
        entity: 'ContaPagarAnexo',
        entityId: anexo.id,
        before: null,
        after: { contaPagarId: conta.id, arquivoId: anexo.arquivoId },
        userId: lancador.id,
      });
    }
  });

  it('400: arquivo de outro uso, inexistente, repetido ou acima do limite', async () => {
    const outroUso = await arquivo('anexo-atendimento');
    const ok = await arquivo();
    const base = comUsuario(app, lancador).post(BASE);
    await base.send({ ...NOVA_CONTA, anexosArquivoIds: [outroUso] }).expect(400);
    await comUsuario(app, lancador)
      .post(BASE)
      .send({ ...NOVA_CONTA, anexosArquivoIds: ['00000000-0000-4000-8000-000000000000'] })
      .expect(400);
    await comUsuario(app, lancador)
      .post(BASE)
      .send({ ...NOVA_CONTA, anexosArquivoIds: [ok, ok] })
      .expect(400);
    const muitos = Array.from(
      { length: CONTA_PAGAR_ANEXOS_MAX + 1 },
      (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
    );
    await comUsuario(app, lancador)
      .post(BASE)
      .send({ ...NOVA_CONTA, anexosArquivoIds: muitos })
      .expect(400);
    expect(await prisma.contaPagar.count()).toBe(0);
  });

  it('PATCH: adiciona e remove anexos (exclusão lógica) e audita CREATE e DELETE', async () => {
    const [a, b, c] = [await arquivo(), await arquivo(), await arquivo()];
    const conta = await lancar([a, b]);
    const removido = conta.anexos.find((x) => x.arquivoId === a)!;

    const res = await editar(conta.id, [b, c]).expect(200);
    const depois = contaPagarSchema.parse(res.body);
    expect(depois.anexos.map((x) => x.arquivoId)).toEqual([b, c]);

    const linha = await prisma.contaPagarAnexo.findUniqueOrThrow({ where: { id: removido.id } });
    expect(linha.deletedAt).not.toBeNull();
    await expectAudit(prisma, {
      action: 'DELETE',
      entity: 'ContaPagarAnexo',
      entityId: removido.id,
      before: { contaPagarId: conta.id, arquivoId: a },
      after: null,
      userId: lancador.id,
    });
    const novo = depois.anexos.find((x) => x.arquivoId === c)!;
    await expectAudit(prisma, {
      action: 'CREATE',
      entity: 'ContaPagarAnexo',
      entityId: novo.id,
      after: { contaPagarId: conta.id, arquivoId: c },
    });
  });

  it('mudar os anexos de conta aprovada e não paga a devolve para aprovação', async () => {
    const a = await arquivo();
    const conta = await lancar([a]);
    await comUsuario(app, aprovador).post(`${BASE}/${conta.id}/aprovar`).expect(200);

    // Mesmos anexos: segue aprovada.
    await editar(conta.id, [a]).expect(200);
    expect((await prisma.contaPagar.findUniqueOrThrow({ where: { id: conta.id } })).aprovacao).toBe(
      'APROVADA',
    );

    const b = await arquivo();
    const res = await editar(conta.id, [a, b]).expect(200);
    expect(res.body.aprovacao).toBe('LANCADA');
  });

  it('422: conta paga ou cancelada não aceita mudança nos anexos', async () => {
    const a = await arquivo();
    for (const status of ['PAGO', 'CANCELADO'] as const) {
      const conta = await prisma.contaPagar.create({
        data: {
          descricao: status,
          valor: '10.00',
          dataVencimento: new Date('2099-12-10'),
          aprovacao: 'APROVADA',
          status,
        },
      });
      const res = await comUsuario(app, lancador)
        .patch(`${BASE}/${conta.id}`)
        .send({ ...NOVA_CONTA, status, anexosArquivoIds: [a] })
        .expect(422);
      expect(res.body.code).toBe('CONTA_PAGAR_ANEXOS_BLOQUEADOS');
      expect(await prisma.contaPagarAnexo.count({ where: { contaPagarId: conta.id } })).toBe(0);
    }
  });

  it('o aprovador (sem permissão de editar) não altera anexos: 403', async () => {
    const a = await arquivo();
    const conta = await lancar([a]);
    await comUsuario(app, aprovador)
      .patch(`${BASE}/${conta.id}`)
      .send({ ...NOVA_CONTA, anexosArquivoIds: [] })
      .expect(403);
    expect(await prisma.contaPagarAnexo.count({ where: { deletedAt: null } })).toBe(1);
  });

  it('a listagem traz os anexos de cada conta', async () => {
    const a = await arquivo();
    const conta = await lancar([a]);
    const lista = await comUsuario(app, aprovador)
      .get(BASE)
      .query({ aprovacao: 'LANCADA' })
      .expect(200);
    expect(lista.body.data[0].anexos).toHaveLength(1);
    expect(lista.body.data[0].id).toBe(conta.id);
  });
});

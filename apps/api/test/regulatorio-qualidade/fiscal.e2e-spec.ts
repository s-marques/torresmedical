import type { INestApplication } from '@nestjs/common';
import { configuracaoFiscalSchema, notaFiscalPageSchema } from '@torres/shared';
import { Workbook } from 'exceljs';
import request from 'supertest';
import type { Prisma } from '../../src/generated/prisma/client';
import { PrismaService } from '../../src/common/prisma/prisma.service';
import { comUsuario, criarUsuarioTeste, type UsuarioTeste } from '../utils/auth';
import { createE2eApp } from '../utils/create-e2e-app';
import { truncateAll } from '../utils/database';
import { expectAudit, expectNoAudit } from '../utils/expect-audit';

const BASE = '/api/regulatorio-qualidade/fiscal';
const NOTAS = `${BASE}/notas`;
const CONFIG = `${BASE}/configuracao`;
const PERMISSOES = [
  'regulatorio-qualidade.fiscal.ver',
  'regulatorio-qualidade.fiscal.criar',
  'regulatorio-qualidade.fiscal.editar',
  'regulatorio-qualidade.fiscal.excluir',
  'regulatorio-qualidade.fiscal.exportar',
] as const;

const CONFIG_BASE = {
  ambiente: 'HOMOLOGACAO',
  regimeTributario: 'SIMPLES_NACIONAL',
  serieNfe: 1,
  proximoNumeroNfe: 1,
  serieNfse: 1,
  proximoNumeroNfse: 1,
};

describe('Fiscal (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let usuario: UsuarioTeste;

  beforeAll(async () => {
    app = await createE2eApp();
    prisma = app.get(PrismaService);
  });

  beforeEach(async () => {
    await truncateAll(prisma);
    usuario = await criarUsuarioTeste(app, { permissoes: PERMISSOES });
  });

  afterAll(async () => {
    await app.close();
  });

  function http() {
    return comUsuario(app, usuario);
  }

  function criarNota(numero: number, extra: Partial<Prisma.NotaFiscalUncheckedCreateInput> = {}) {
    return prisma.notaFiscal.create({
      data: {
        tipo: 'NFSE',
        numero,
        serie: '1',
        clienteNome: `Cliente ${numero}`,
        valorTotal: '100',
        status: 'AUTORIZADA',
        dataEmissao: new Date(`2026-11-${String(numero).padStart(2, '0')}T12:00:00.000Z`),
        ...extra,
      },
    });
  }

  const numeros = (body: { data: { numero: number | null }[] }) => body.data.map((n) => n.numero);

  describe('GET /notas (aba Notas Fiscais)', () => {
    beforeEach(async () => {
      await criarNota(10, { clienteNome: 'Ana Teste', valorTotal: '50.5' });
      await criarNota(11, {
        tipo: 'NFE',
        serie: '2',
        clienteNome: 'Bruno Teste',
        valorTotal: '70',
        status: 'PENDENTE',
      });
      await criarNota(12, { tipo: 'NFCE', clienteNome: 'Carla Teste', status: 'CANCELADA' });
      await criarNota(13, { deletedAt: new Date() });
    });

    it('padrão: emissão decrescente, sem excluídas, com decimais convertidos', async () => {
      const res = await http().get(NOTAS).expect(200);

      const page = notaFiscalPageSchema.parse(res.body);
      expect(numeros(page)).toEqual([12, 11, 10]);
      expect(page.meta).toEqual({ page: 1, pageSize: 10, total: 3, totalPages: 1 });
      expect(page.data[2]).toMatchObject({ tipo: 'NFSE', valorTotal: 50.5, status: 'AUTORIZADA' });
    });

    it('filtra pelos chips de tipo e de status, juntos ou separados', async () => {
      for (const [query, esperado] of [
        [{ tipo: 'NFE' }, [11]],
        [{ tipo: 'NFSE' }, [10]],
        [{ status: 'CANCELADA' }, [12]],
        [{ status: 'PENDENTE', tipo: 'NFE' }, [11]],
        [{ status: 'PENDENTE', tipo: 'NFSE' }, []],
      ] as const) {
        const res = await http().get(NOTAS).query(query).expect(200);
        expect(numeros(res.body)).toEqual(esperado);
      }
    });

    it('a busca procura no cliente, na série e no número', async () => {
      for (const [search, esperado] of [
        ['bruno', [11]],
        ['2', [11]],
        ['10', [10]],
        ['nada', []],
      ] as const) {
        const res = await http().get(NOTAS).query({ search }).expect(200);
        expect(numeros(res.body)).toEqual(esperado);
      }
    });

    it('ordena por cada coluna do inventário e pagina', async () => {
      const casos = [
        ['numero:asc', [10, 11, 12]],
        ['clienteNome:desc', [12, 11, 10]],
        ['valorTotal:desc', [12, 11, 10]],
        ['status:asc', [10, 11, 12]],
        ['tipo:asc', [10, 11, 12]],
      ] as const;
      for (const [sort, esperado] of casos) {
        const res = await http().get(NOTAS).query({ sort }).expect(200);
        expect(numeros(res.body)).toEqual(esperado);
      }
      const pagina = await http().get(NOTAS).query({ pageSize: 2, page: 2, sort: 'numero:asc' });
      expect(numeros(pagina.body)).toEqual([12]);
      expect(pagina.body.meta).toMatchObject({ total: 3, totalPages: 2 });
    });

    it('400 para tipo, status e ordenação fora da lista', async () => {
      for (const query of [{ tipo: 'NF' }, { status: 'X' }, { sort: 'cnpj:asc' }]) {
        await http().get(NOTAS).query(query).expect(400);
      }
    });
  });

  describe('GET /notas/export', () => {
    function binary(req: request.Test) {
      return req.buffer(true).parse((res, callback) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => callback(null, Buffer.concat(chunks)));
      });
    }

    it('xlsx com os filtros e as colunas visíveis; audita EXPORT', async () => {
      await criarNota(10, { clienteNome: 'Ana Teste', valorTotal: '50.5' });
      await criarNota(11, { tipo: 'NFE', status: 'PENDENTE' });

      const res = await binary(
        http().get(`${NOTAS}/export`).query({
          format: 'xlsx',
          tipo: 'NFSE',
          sort: 'numero:asc',
          columns: 'tipo,numero,clienteNome,valorTotal,status',
        }),
      ).expect(200);

      const workbook = new Workbook();
      await workbook.xlsx.load(res.body as unknown as ArrayBuffer);
      const rows: unknown[][] = [];
      workbook.worksheets[0]?.eachRow((row) => rows.push((row.values as unknown[]).slice(1)));
      expect(rows[0]).toEqual(['Tipo', 'Número', 'Cliente', 'Valor', 'Status']);
      expect(rows.slice(1)).toEqual([['NFSe', 10, 'Ana Teste', 50.5, 'Autorizada']]);
      await expectAudit(prisma, {
        action: 'EXPORT',
        entity: 'NotaFiscal',
        entityId: '*',
        userId: usuario.id,
      });
    });

    it('400 para colunas inválidas, sem auditar', async () => {
      const res = await http()
        .get(`${NOTAS}/export`)
        .query({ format: 'xlsx', columns: 'deletedAt' })
        .expect(400);

      expect(res.body.details[0].field).toBe('columns');
      await expectNoAudit(prisma, { entity: 'NotaFiscal', action: 'EXPORT' });
    });
  });

  describe('GET /configuracao (aba Configuração)', () => {
    it('sem configuração salva devolve os padrões dos prints e não grava nada', async () => {
      const res = await http().get(CONFIG).expect(200);

      expect(configuracaoFiscalSchema.parse(res.body)).toMatchObject({
        ...CONFIG_BASE,
        inscricaoEstadual: null,
        cscTokenDefinido: false,
        updatedAt: null,
      });
      expect(await prisma.configuracaoFiscal.count()).toBe(0);
    });

    it('devolve a configuração da empresa do usuário, sem o CSC Token', async () => {
      await prisma.configuracaoFiscal.create({
        data: {
          empresaId: usuario.empresaId,
          ambiente: 'PRODUCAO',
          cnaePrincipal: '8630503',
          cscId: '000001',
          cscToken: 'segredo-de-teste',
        },
      });

      const res = await http().get(CONFIG).expect(200);

      expect(res.body).toMatchObject({
        ambiente: 'PRODUCAO',
        cnaePrincipal: '8630503',
        cscId: '000001',
        cscTokenDefinido: true,
      });
      expect(JSON.stringify(res.body)).not.toContain('segredo-de-teste');
    });

    it('não mostra a configuração de outra empresa', async () => {
      const outro = await criarUsuarioTeste(app, { permissoes: PERMISSOES });
      await prisma.configuracaoFiscal.create({
        data: { empresaId: outro.empresaId, ambiente: 'PRODUCAO' },
      });

      const res = await http().get(CONFIG).expect(200);

      expect(res.body.ambiente).toBe('HOMOLOGACAO');
    });
  });

  describe('PUT /configuracao', () => {
    it('200: cria na primeira vez e audita CREATE sem o CSC Token', async () => {
      const res = await http()
        .put(CONFIG)
        .send({
          ...CONFIG_BASE,
          inscricaoEstadual: '123456',
          codigoMunicipioIbge: '3550308',
          cnaePrincipal: '8630-5/03',
          cscId: '000001',
          cscToken: 'segredo-de-teste',
        })
        .expect(200);

      expect(configuracaoFiscalSchema.parse(res.body)).toMatchObject({
        inscricaoEstadual: '123456',
        cnaePrincipal: '8630503',
        cscTokenDefinido: true,
      });
      expect(JSON.stringify(res.body)).not.toContain('segredo-de-teste');
      const salva = await prisma.configuracaoFiscal.findUniqueOrThrow({
        where: { empresaId: usuario.empresaId },
      });
      expect(salva.cscToken).toBe('segredo-de-teste');
      await expectAudit(prisma, {
        action: 'CREATE',
        entity: 'ConfiguracaoFiscal',
        entityId: salva.id,
        before: null,
        after: { ambiente: 'HOMOLOGACAO', cscId: '000001' },
        userId: usuario.id,
      });
      const registro = await prisma.auditLog.findFirstOrThrow({
        where: { entity: 'ConfiguracaoFiscal' },
      });
      expect(JSON.stringify(registro.after)).not.toContain('segredo-de-teste');
    });

    it('200: altera e audita UPDATE com before/after; sem CSC Token mantém o atual', async () => {
      const antes = await prisma.configuracaoFiscal.create({
        data: { empresaId: usuario.empresaId, cscToken: 'segredo-de-teste', serieNfe: 1 },
      });

      const res = await http()
        .put(CONFIG)
        .send({ ...CONFIG_BASE, ambiente: 'PRODUCAO', serieNfe: 3, proximoNumeroNfe: 40 })
        .expect(200);

      expect(res.body).toMatchObject({
        ambiente: 'PRODUCAO',
        serieNfe: 3,
        proximoNumeroNfe: 40,
        cscTokenDefinido: true,
      });
      expect(
        (await prisma.configuracaoFiscal.findUniqueOrThrow({ where: { id: antes.id } })).cscToken,
      ).toBe('segredo-de-teste');
      await expectAudit(prisma, {
        action: 'UPDATE',
        entity: 'ConfiguracaoFiscal',
        entityId: antes.id,
        before: { ambiente: 'HOMOLOGACAO', serieNfe: 1 },
        after: { ambiente: 'PRODUCAO', serieNfe: 3 },
        userId: usuario.id,
      });
      expect(await prisma.configuracaoFiscal.count()).toBe(1);
    });

    it('um novo CSC Token substitui o anterior', async () => {
      await prisma.configuracaoFiscal.create({
        data: { empresaId: usuario.empresaId, cscToken: 'antigo' },
      });

      await http()
        .put(CONFIG)
        .send({ ...CONFIG_BASE, cscToken: 'novo' })
        .expect(200);

      expect(
        (
          await prisma.configuracaoFiscal.findUniqueOrThrow({
            where: { empresaId: usuario.empresaId },
          })
        ).cscToken,
      ).toBe('novo');
    });

    it('400 com campos inválidos ou ausentes, sem auditar', async () => {
      const res = await http()
        .put(CONFIG)
        .send({
          ambiente: 'TESTE',
          regimeTributario: '',
          serieNfe: 0,
          proximoNumeroNfe: 1.5,
          serieNfse: 1,
          proximoNumeroNfse: 1,
          codigoMunicipioIbge: '123',
          cnaePrincipal: '1',
          extra: true,
        })
        .expect(400);

      expect(res.body.details.map((d: { field: string }) => d.field).sort()).toEqual([
        'ambiente',
        'cnaePrincipal',
        'codigoMunicipioIbge',
        'extra',
        'proximoNumeroNfe',
        'regimeTributario',
        'serieNfe',
      ]);
      await http().put(CONFIG).send({}).expect(400);
      await expectNoAudit(prisma, { entity: 'ConfiguracaoFiscal' });
    });
  });

  describe('acesso', () => {
    const ROTAS = [
      { metodo: 'get', caminho: NOTAS, permissao: 'ver' },
      { metodo: 'get', caminho: `${NOTAS}/export?format=xlsx`, permissao: 'exportar' },
      { metodo: 'get', caminho: CONFIG, permissao: 'ver' },
      { metodo: 'put', caminho: CONFIG, permissao: 'editar' },
    ] as const;

    it.each(ROTAS)('$metodo $caminho sem token responde 401', async ({ metodo, caminho }) => {
      await request(app.getHttpServer())[metodo](caminho).send({}).expect(401);
    });

    it.each(ROTAS)(
      '$metodo $caminho sem a permissão $permissao responde 403, sem auditar',
      async ({ metodo, caminho, permissao }) => {
        const outras = PERMISSOES.filter((p) => !p.endsWith(`.${permissao}`));
        const semPermissao = await criarUsuarioTeste(app, { permissoes: outras });

        const res = await comUsuario(app, semPermissao)[metodo](caminho).send({}).expect(403);

        expect(res.body).toMatchObject({ code: 'FORBIDDEN', message: 'Sem permissão' });
        await expectNoAudit(prisma, { entity: 'ConfiguracaoFiscal' });
        await expectNoAudit(prisma, { entity: 'NotaFiscal' });
      },
    );
  });
});

import type { INestApplication } from '@nestjs/common';
import {
  skuCoworkingDetalheSchema,
  skuCoworkingPageSchema,
  skuPrecoSchema,
  precoVigenteSchema,
} from '@torres/shared';
import { Workbook } from 'exceljs';
import request from 'supertest';
import { PrismaService } from '../../src/common/prisma/prisma.service';
import { comUsuario, criarUsuarioTeste, type UsuarioTeste } from '../utils/auth';
import { createE2eApp } from '../utils/create-e2e-app';
import { truncateAll } from '../utils/database';
import { expectAudit, expectNoAudit } from '../utils/expect-audit';

const BASE = '/api/compras-estoque/skus-coworking';
const ENTITY = 'SkuCoworking';
const ENTITY_PRECO = 'SkuCoworkingPreco';
const PERMISSOES = [
  'compras-estoque.skus-coworking.ver',
  'compras-estoque.skus-coworking.criar',
  'compras-estoque.skus-coworking.editar',
  'compras-estoque.skus-coworking.excluir',
  'compras-estoque.skus-coworking.exportar',
] as const;
const INEXISTENTE = '00000000-0000-4000-8000-000000000000';

const dia = (deslocamento: number): string => {
  const data = new Date();
  data.setUTCDate(data.getUTCDate() + deslocamento);
  return data.toISOString().slice(0, 10);
};

const NOVO = {
  codigo: 'loc-mes-01',
  nome: 'Sala mensal',
  categoria: 'LOCACAO_MENSAL',
  unidade: 'MES',
  valor: 1200,
  vigenciaInicio: '2026-01-01',
};

describe('Catálogo do Coworking (SKU) (e2e)', () => {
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

  const http = () => comUsuario(app, usuario);

  async function criarNoBanco(
    codigo: string,
    extra: {
      nome?: string;
      categoria?: 'LOCACAO_MENSAL' | 'LOCACAO_HORA' | 'MIDIA_INDOOR';
      unidade?: 'MES' | 'HORA' | 'INSERCAO';
      ativo?: boolean;
      deletedAt?: Date;
      precos?: Array<{ valor: number; vigenciaInicio: string }>;
    } = {},
  ) {
    const { precos = [{ valor: 100, vigenciaInicio: '2026-01-01' }], ...resto } = extra;
    return prisma.skuCoworking.create({
      data: {
        codigo,
        nome: resto.nome ?? `SKU ${codigo}`,
        categoria: resto.categoria ?? 'LOCACAO_MENSAL',
        unidade: resto.unidade ?? 'MES',
        ativo: resto.ativo ?? true,
        deletedAt: resto.deletedAt,
        precos: {
          create: precos.map((p) => ({
            valor: p.valor,
            vigenciaInicio: new Date(`${p.vigenciaInicio}T00:00:00Z`),
          })),
        },
      },
    });
  }

  async function contratoCom(skuId: string) {
    const sala = await prisma.sala.create({ data: { nome: 'Sala 1' } });
    const profissional = await prisma.profissional.create({ data: { nome: 'Fulano Teste' } });
    return prisma.contratoSala.create({
      data: {
        salaId: sala.id,
        skuId,
        modalidade: 'MENSAL',
        locatarioTipo: 'PROFISSIONAL',
        profissionalId: profissional.id,
        valorUnitario: 1000,
        dataInicio: new Date('2026-01-01T00:00:00Z'),
      },
    });
  }

  describe('GET (listagem)', () => {
    beforeEach(async () => {
      await criarNoBanco('B-HORA', {
        categoria: 'LOCACAO_HORA',
        unidade: 'HORA',
        precos: [
          { valor: 40, vigenciaInicio: '2026-01-01' },
          { valor: 55, vigenciaInicio: dia(-1) },
          { valor: 99, vigenciaInicio: dia(30) },
        ],
      });
      await criarNoBanco('A-MES', { nome: 'Sala mensal', ativo: false });
      await criarNoBanco('C-MIDIA', { categoria: 'MIDIA_INDOOR', unidade: 'INSERCAO' });
      await criarNoBanco('Z-EXCLUIDO', { deletedAt: new Date() });
    });

    it('padrão: código crescente, sem excluídos, com o preço que vale hoje', async () => {
      const res = await http().get(BASE).expect(200);

      const page = skuCoworkingPageSchema.parse(res.body);
      expect(page.data.map((s) => [s.codigo, s.precoVigente])).toEqual([
        ['A-MES', 100],
        ['B-HORA', 55],
        ['C-MIDIA', 100],
      ]);
      expect(page.meta).toEqual({ page: 1, pageSize: 10, total: 3, totalPages: 1 });
    });

    it('filtra por status e categoria, busca por código ou nome e ordena', async () => {
      const ativos = await http().get(BASE).query({ status: 'ativo' }).expect(200);
      expect(ativos.body.data.map((s: { codigo: string }) => s.codigo)).toEqual([
        'B-HORA',
        'C-MIDIA',
      ]);
      const inativos = await http().get(BASE).query({ status: 'inativo' }).expect(200);
      expect(inativos.body.data.map((s: { codigo: string }) => s.codigo)).toEqual(['A-MES']);

      const hora = await http().get(BASE).query({ categoria: 'LOCACAO_HORA' }).expect(200);
      expect(hora.body.data.map((s: { codigo: string }) => s.codigo)).toEqual(['B-HORA']);

      const busca = await http().get(BASE).query({ search: 'mensal' }).expect(200);
      expect(busca.body.data.map((s: { codigo: string }) => s.codigo)).toEqual(['A-MES']);

      const desc = await http().get(BASE).query({ sort: 'codigo:desc' }).expect(200);
      expect(desc.body.data.map((s: { codigo: string }) => s.codigo)).toEqual([
        'C-MIDIA',
        'B-HORA',
        'A-MES',
      ]);
    });

    it('400 para sort fora da whitelist e categoria inválida', async () => {
      await http().get(BASE).query({ sort: 'valor:asc' }).expect(400);
      await http().get(BASE).query({ categoria: 'OUTRA' }).expect(400);
    });
  });

  describe('GET /:id', () => {
    it('200 com o histórico de preços e a vigência de cada um; 404 e 400', async () => {
      const sku = await criarNoBanco('B-HORA', {
        precos: [
          { valor: 40, vigenciaInicio: '2026-01-01' },
          { valor: 55, vigenciaInicio: '2026-06-01' },
          { valor: 99, vigenciaInicio: dia(30) },
        ],
      });

      const res = await http().get(`${BASE}/${sku.id}`).expect(200);

      const detalhe = skuCoworkingDetalheSchema.parse(res.body);
      expect(detalhe.precoVigente).toBe(55);
      expect(
        detalhe.precos.map((p) => [p.valor, p.vigenciaInicio, p.vigenciaFim, p.vigente]),
      ).toEqual([
        [99, dia(30), null, false],
        [55, '2026-06-01', dia(29), true],
        [40, '2026-01-01', '2026-05-31', false],
      ]);
      await http().get(`${BASE}/${INEXISTENTE}`).expect(404);
      await http().get(`${BASE}/abc`).expect(400);
    });

    it('404 para SKU excluído', async () => {
      const sku = await criarNoBanco('X', { deletedAt: new Date() });
      await http().get(`${BASE}/${sku.id}`).expect(404);
    });
  });

  describe('POST (novo SKU)', () => {
    it('201: grava o SKU com o primeiro preço, código em maiúsculas; audita CREATE', async () => {
      const res = await http().post(BASE).send(NOVO).expect(201);

      const detalhe = skuCoworkingDetalheSchema.parse(res.body);
      expect(detalhe).toMatchObject({
        codigo: 'LOC-MES-01',
        nome: 'Sala mensal',
        categoria: 'LOCACAO_MENSAL',
        unidade: 'MES',
        ativo: true,
        precoVigente: 1200,
      });
      expect(detalhe.precos).toHaveLength(1);
      await expectAudit(prisma, {
        action: 'CREATE',
        entity: ENTITY,
        entityId: detalhe.id,
        before: null,
        after: { codigo: 'LOC-MES-01', unidade: 'MES', precoVigente: 1200 },
        userId: usuario.id,
      });
    });

    it('409 SKU_CODIGO_DUPLICADO com o código repetido (inclusive de SKU excluído), sem auditar', async () => {
      await criarNoBanco('LOC-MES-01', { deletedAt: new Date() });

      const res = await http().post(BASE).send(NOVO).expect(409);

      expect(res.body.code).toBe('SKU_CODIGO_DUPLICADO');
      await expectNoAudit(prisma, { entity: ENTITY });
    });

    it('400 com campos obrigatórios vazios, enum inválido, valor negativo e campo extra', async () => {
      const vazio = await http().post(BASE).send({}).expect(400);
      const campos = vazio.body.details.map((d: { field: string }) => d.field);
      expect(campos).toEqual(
        expect.arrayContaining([
          'codigo',
          'nome',
          'categoria',
          'unidade',
          'valor',
          'vigenciaInicio',
        ]),
      );
      expect(vazio.body.details).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ field: 'codigo', message: 'Código é obrigatório.' }),
          expect.objectContaining({ field: 'nome', message: 'Nome é obrigatório.' }),
        ]),
      );

      const invalido = await http()
        .post(BASE)
        .send({ ...NOVO, categoria: 'X', unidade: 'Y', valor: -1, ativo: true })
        .expect(400);
      expect(invalido.body.details.map((d: { field: string }) => d.field).sort()).toEqual([
        'ativo',
        'categoria',
        'unidade',
        'valor',
      ]);
      await expectNoAudit(prisma, { entity: ENTITY });
    });
  });

  describe('PATCH /:id', () => {
    it('200: altera os dados e inativa; audita UPDATE com before/after', async () => {
      const sku = await criarNoBanco('LOC-1', { nome: 'Antigo' });

      const res = await http()
        .patch(`${BASE}/${sku.id}`)
        .send({
          codigo: 'loc-2',
          nome: 'Novo nome',
          categoria: 'EVENTOS',
          unidade: 'MES',
          descricao: 'Evento no hall',
          ativo: false,
        })
        .expect(200);

      expect(res.body).toMatchObject({
        codigo: 'LOC-2',
        nome: 'Novo nome',
        categoria: 'EVENTOS',
        ativo: false,
        descricao: 'Evento no hall',
      });
      await expectAudit(prisma, {
        action: 'UPDATE',
        entity: ENTITY,
        entityId: sku.id,
        before: { codigo: 'LOC-1', nome: 'Antigo', ativo: true },
        after: { codigo: 'LOC-2', nome: 'Novo nome', ativo: false },
        userId: usuario.id,
      });
    });

    it('409 para código de outro SKU e para trocar a unidade com contrato usando o SKU', async () => {
      await criarNoBanco('LOC-1');
      const sku = await criarNoBanco('LOC-2');
      await contratoCom(sku.id);

      const duplicado = await http()
        .patch(`${BASE}/${sku.id}`)
        .send({ codigo: 'LOC-1', nome: 'x', categoria: 'LOCACAO_MENSAL', unidade: 'MES' })
        .expect(409);
      expect(duplicado.body.code).toBe('SKU_CODIGO_DUPLICADO');

      const unidade = await http()
        .patch(`${BASE}/${sku.id}`)
        .send({ codigo: 'LOC-2', nome: 'x', categoria: 'LOCACAO_HORA', unidade: 'HORA' })
        .expect(409);
      expect(unidade.body.code).toBe('SKU_UNIDADE_EM_USO');
      await expectNoAudit(prisma, { entity: ENTITY, action: 'UPDATE' });
    });

    it('mantém o próprio código e 404 para inexistente', async () => {
      const sku = await criarNoBanco('LOC-1');
      await http()
        .patch(`${BASE}/${sku.id}`)
        .send({ codigo: 'LOC-1', nome: 'Mesmo', categoria: 'LOCACAO_MENSAL', unidade: 'MES' })
        .expect(200);
      await http()
        .patch(`${BASE}/${INEXISTENTE}`)
        .send({ codigo: 'X', nome: 'x', categoria: 'LOCACAO_MENSAL', unidade: 'MES' })
        .expect(404);
    });
  });

  describe('POST /:id/precos (novo preço com vigência)', () => {
    it('201: acrescenta ao histórico sem apagar o anterior; audita CREATE', async () => {
      const sku = await criarNoBanco('LOC-1');

      const res = await http()
        .post(`${BASE}/${sku.id}/precos`)
        .send({ valor: 150, vigenciaInicio: '2026-06-01' })
        .expect(201);

      const preco = skuPrecoSchema.parse(res.body);
      expect(preco).toMatchObject({ valor: 150, vigenciaInicio: '2026-06-01', vigenciaFim: null });
      expect(await prisma.skuCoworkingPreco.count({ where: { skuId: sku.id } })).toBe(2);
      await expectAudit(prisma, {
        action: 'CREATE',
        entity: ENTITY_PRECO,
        entityId: preco.id,
        before: null,
        after: { valor: 150, vigenciaInicio: '2026-06-01' },
        userId: usuario.id,
      });
    });

    it('409 SKU_PRECO_DUPLICADO na mesma data; 400 sem valor; 404 sem SKU', async () => {
      const sku = await criarNoBanco('LOC-1');

      const repetido = await http()
        .post(`${BASE}/${sku.id}/precos`)
        .send({ valor: 150, vigenciaInicio: '2026-01-01' })
        .expect(409);
      expect(repetido.body.code).toBe('SKU_PRECO_DUPLICADO');

      const vazio = await http().post(`${BASE}/${sku.id}/precos`).send({}).expect(400);
      expect(vazio.body.details.map((d: { field: string }) => d.field).sort()).toEqual([
        'valor',
        'vigenciaInicio',
      ]);
      await http()
        .post(`${BASE}/${INEXISTENTE}/precos`)
        .send({ valor: 1, vigenciaInicio: '2026-01-01' })
        .expect(404);
      await expectNoAudit(prisma, { entity: ENTITY_PRECO });
    });
  });

  describe('GET /:id/preco-vigente', () => {
    it('devolve o preço da data pedida (padrão: hoje) e nulo antes do primeiro preço', async () => {
      const sku = await criarNoBanco('LOC-1', {
        precos: [
          { valor: 100, vigenciaInicio: '2026-01-01' },
          { valor: 130, vigenciaInicio: '2026-07-01' },
        ],
      });

      const hoje = await http().get(`${BASE}/${sku.id}/preco-vigente`).expect(200);
      expect(precoVigenteSchema.parse(hoje.body)).toMatchObject({ skuId: sku.id, unidade: 'MES' });
      expect(hoje.body.valor).toBe(130);

      const antes = await http()
        .get(`${BASE}/${sku.id}/preco-vigente`)
        .query({ data: '2026-06-30' })
        .expect(200);
      expect(antes.body).toMatchObject({ valor: 100, vigenciaInicio: '2026-01-01' });

      const naoComecou = await http()
        .get(`${BASE}/${sku.id}/preco-vigente`)
        .query({ data: '2025-12-31' })
        .expect(200);
      expect(naoComecou.body).toMatchObject({ valor: null, vigenciaInicio: null });
      await http().get(`${BASE}/${sku.id}/preco-vigente`).query({ data: 'ontem' }).expect(400);
    });

    it('quem só tem a tela Salas também consulta o preço, para o contrato', async () => {
      const sku = await criarNoBanco('LOC-1');
      const salas = await criarUsuarioTeste(app, {
        permissoes: ['gestao-profissionais.salas.ver'],
      });

      await comUsuario(app, salas).get(`${BASE}/${sku.id}/preco-vigente`).expect(200);
      await comUsuario(app, salas).get(BASE).expect(403);
    });
  });

  describe('DELETE /:id', () => {
    it('exclusão lógica: 200, audita DELETE e some da listagem', async () => {
      const sku = await criarNoBanco('LOC-1');

      await http().delete(`${BASE}/${sku.id}`).expect(200);

      await expectAudit(prisma, {
        action: 'DELETE',
        entity: ENTITY,
        entityId: sku.id,
        before: { codigo: 'LOC-1', deletedAt: null },
        after: null,
        userId: usuario.id,
      });
      expect(
        (await prisma.skuCoworking.findUniqueOrThrow({ where: { id: sku.id } })).deletedAt,
      ).not.toBeNull();
      await http().get(`${BASE}/${sku.id}`).expect(404);
    });

    it('409 SKU_EM_USO com contrato de sala usando o SKU, sem auditar; 404 inexistente', async () => {
      const sku = await criarNoBanco('LOC-1');
      await contratoCom(sku.id);

      const res = await http().delete(`${BASE}/${sku.id}`).expect(409);

      expect(res.body.code).toBe('SKU_EM_USO');
      await expectNoAudit(prisma, { entity: ENTITY });
      await http().delete(`${BASE}/${INEXISTENTE}`).expect(404);
    });
  });

  describe('GET /export', () => {
    function binary(req: request.Test) {
      return req.buffer(true).parse((res, callback) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => callback(null, Buffer.concat(chunks)));
      });
    }

    it('xlsx com os filtros e colunas visíveis; audita EXPORT', async () => {
      await criarNoBanco('A-MES', { nome: 'Sala mensal' });
      await criarNoBanco('B-HORA', { categoria: 'LOCACAO_HORA', unidade: 'HORA' });

      const res = await binary(
        http().get(`${BASE}/export`).query({
          format: 'xlsx',
          categoria: 'LOCACAO_MENSAL',
          columns: 'codigo,categoria,unidade',
        }),
      ).expect(200);

      const workbook = new Workbook();
      await workbook.xlsx.load(res.body as unknown as ArrayBuffer);
      const rows: unknown[][] = [];
      workbook.worksheets[0]?.eachRow((row) => rows.push((row.values as unknown[]).slice(1)));
      expect(rows).toEqual([
        ['Código', 'Categoria', 'Unidade'],
        ['A-MES', 'Locação mensal', 'Mês'],
      ]);
      await expectAudit(prisma, {
        action: 'EXPORT',
        entity: ENTITY,
        entityId: '*',
        userId: usuario.id,
      });
    });
  });

  describe('lookup do contrato de sala', () => {
    it('lista só SKUs ativos e filtra pela unidade da modalidade', async () => {
      await criarNoBanco('MES-1');
      await criarNoBanco('HORA-1', { categoria: 'LOCACAO_HORA', unidade: 'HORA' });
      await criarNoBanco('MES-INATIVO', { ativo: false });
      const salas = await criarUsuarioTeste(app, {
        permissoes: ['gestao-profissionais.salas.ver'],
      });

      const todos = await comUsuario(app, salas).get('/api/lookups/skus-coworking').expect(200);
      expect(todos.body.data.map((s: { label: string }) => s.label).sort()).toEqual([
        'HORA-1 · SKU HORA-1',
        'MES-1 · SKU MES-1',
      ]);

      const porHora = await comUsuario(app, salas)
        .get('/api/lookups/skus-coworking')
        .query({ modalidade: 'HORA' })
        .expect(200);
      expect(porHora.body.data).toEqual([
        expect.objectContaining({
          label: 'HORA-1 · SKU HORA-1',
          descricao: 'Locação por hora · Hora',
        }),
      ]);
      await comUsuario(app, salas)
        .get('/api/lookups/skus-coworking')
        .query({ modalidade: 'X' })
        .expect(400);
    });
  });

  describe('acesso', () => {
    const ROTAS = [
      { metodo: 'get', caminho: BASE, permissao: 'ver' },
      { metodo: 'get', caminho: `${BASE}/export?format=xlsx`, permissao: 'exportar' },
      { metodo: 'get', caminho: `${BASE}/${INEXISTENTE}`, permissao: 'ver' },
      { metodo: 'post', caminho: BASE, permissao: 'criar' },
      { metodo: 'patch', caminho: `${BASE}/${INEXISTENTE}`, permissao: 'editar' },
      { metodo: 'post', caminho: `${BASE}/${INEXISTENTE}/precos`, permissao: 'editar' },
      { metodo: 'delete', caminho: `${BASE}/${INEXISTENTE}`, permissao: 'excluir' },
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
        await expectNoAudit(prisma, { entity: ENTITY });
        await expectNoAudit(prisma, { entity: ENTITY_PRECO });
      },
    );
  });
});

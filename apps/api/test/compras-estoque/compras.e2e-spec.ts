import type { INestApplication } from '@nestjs/common';
import { compraPageSchema, compraSchema, compraXmlPreviaSchema } from '@torres/shared';
import { Workbook } from 'exceljs';
import request from 'supertest';
import { PrismaService } from '../../src/common/prisma/prisma.service';
import { comUsuario, criarUsuarioTeste, type UsuarioTeste } from '../utils/auth';
import { createE2eApp } from '../utils/create-e2e-app';
import { truncateAll } from '../utils/database';
import { expectAudit, expectNoAudit } from '../utils/expect-audit';

const BASE = '/api/compras-estoque/compras';
const ENTITY = 'Compra';
const PERMISSOES = [
  'compras-estoque.entrada-compras.ver',
  'compras-estoque.entrada-compras.criar',
  'compras-estoque.entrada-compras.editar',
  'compras-estoque.entrada-compras.excluir',
  'compras-estoque.entrada-compras.exportar',
] as const;
const INEXISTENTE = '00000000-0000-4000-8000-000000000000';

const CHAVE = '35261112345678000190550010000552521000552528';
const CHAVE_2 = '35261112345678000190550010000552531000552539';

const XML = `<?xml version="1.0"?><nfeProc xmlns="http://www.portalfiscal.inf.br/nfe"><NFe><infNFe Id="NFe35261112345678000190550010000552521000552528" versao="4.00">
<ide><serie>1</serie><nNF>55252</nNF><dhEmi>2026-11-04T10:00:00-04:00</dhEmi></ide>
<emit><CNPJ>12345678000190</CNPJ><xNome>Fornecedor Teste</xNome></emit>
<det nItem="1"><prod><cProd>SKU-1</cProd><cEAN>SEM GTIN</cEAN><xProd>Cadeira</xProd><qCom>1.0000</qCom><vUnCom>892.51</vUnCom></prod></det>
<det nItem="2"><prod><cProd>SKU-X</cProd><cEAN>SEM GTIN</cEAN><xProd>Sem cadastro</xProd><qCom>2.0000</qCom><vUnCom>10.00</vUnCom></prod></det>
<total><ICMSTot><vFrete>0.00</vFrete><vDesc>0.00</vDesc></ICMSTot></total></infNFe></NFe></nfeProc>`;

describe('Entrada de Compras (e2e)', () => {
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

  const criarFornecedor = (nome = 'Distribuidora Alfa', documento?: string) =>
    prisma.fornecedor.create({ data: { nome, documento } });

  const criarProduto = (nome = 'Cadeira', extra: { sku?: string; controla?: boolean } = {}) =>
    prisma.produto.create({
      data: {
        nome,
        tipo: 'PRODUTO',
        sku: extra.sku,
        controlaEstoque: extra.controla ?? true,
      },
    });

  const estoque = async (id: string) =>
    Number((await prisma.produto.findUniqueOrThrow({ where: { id } })).estoqueAtual);

  async function corpo(extra: Record<string, unknown> = {}) {
    const fornecedor = await criarFornecedor();
    const produto = await criarProduto();
    return {
      fornecedor,
      produto,
      body: {
        fornecedorId: fornecedor.id,
        numeroNf: '55252',
        serieNf: '1',
        dataEmissao: '2026-11-04',
        dataEntrada: '2026-11-05',
        frete: 10,
        desconto: 5,
        itens: [
          { produtoId: produto.id, descricao: 'Cadeira Goah', quantidade: 2, valorUnitario: 100 },
        ],
        ...extra,
      },
    };
  }

  const criarForma = (finalidade: 'PAGAR' | 'RECEBER' = 'PAGAR', nome = 'PIX') =>
    prisma.formaPagamento.create({ data: { nome, finalidade, tipo: 'PIX' } });

  async function registrar() {
    const { body, produto, fornecedor } = await corpo();
    const res = await http().post(BASE).send(body).expect(201);
    return { compra: res.body as { id: string }, produto, fornecedor, body };
  }

  describe('POST (Nova Compra)', () => {
    it('201: grava a compra Recebida, calcula o total, dá entrada no estoque e audita CREATE', async () => {
      const { body, produto } = await corpo();
      const res = await http().post(BASE).send(body).expect(201);
      expect(compraSchema.parse(res.body)).toMatchObject({
        status: 'RECEBIDA',
        valorTotal: '205',
        fornecedorNome: 'Distribuidora Alfa',
        itens: [{ descricao: 'Cadeira Goah', quantidade: '2', valorTotal: '200' }],
      });
      expect(await estoque(produto.id)).toBe(2);
      await expectAudit(prisma, {
        action: 'CREATE',
        entity: ENTITY,
        entityId: res.body.id,
        before: null,
        after: { numeroNf: '55252', status: 'RECEBIDA' },
        userId: usuario.id,
      });
    });

    it('não mexe no estoque de produto que não controla estoque', async () => {
      const fornecedor = await criarFornecedor();
      const produto = await criarProduto('Serviço', { controla: false });
      await http()
        .post(BASE)
        .send({
          fornecedorId: fornecedor.id,
          dataEntrada: '2026-11-05',
          itens: [{ produtoId: produto.id, descricao: 'X', quantidade: 3, valorUnitario: 1 }],
        })
        .expect(201);
      expect(await estoque(produto.id)).toBe(0);
    });

    it('400: fornecedor e produto são obrigatórios, sem auditar', async () => {
      const res = await http().post(BASE).send({ dataEntrada: '2026-11-05' }).expect(400);
      expect(res.body.details).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ field: 'fornecedorId', message: 'Fornecedor é obrigatório.' }),
          expect.objectContaining({ field: 'itens', message: 'Adicione pelo menos um produto.' }),
        ]),
      );
      await expectNoAudit(prisma, { entity: ENTITY });
    });

    it('400 com item sem produto', async () => {
      const { body } = await corpo({
        itens: [{ descricao: 'Cadeira', quantidade: 1, valorUnitario: 10 }],
      });
      const res = await http().post(BASE).send(body).expect(400);
      expect(res.body.details).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            field: 'itens.0.produtoId',
            message: 'Produto é obrigatório.',
          }),
        ]),
      );
    });

    it('404 com fornecedor ou produto inexistente', async () => {
      const { body } = await corpo();
      await http()
        .post(BASE)
        .send({ ...body, fornecedorId: INEXISTENTE })
        .expect(404);
      await http()
        .post(BASE)
        .send({ ...body, itens: [{ ...body.itens[0], produtoId: INEXISTENTE }] })
        .expect(404);
    });

    it('201: grava forma de pagamento e chave da NF, devolve o nome da forma e audita', async () => {
      const forma = await criarForma('PAGAR', 'PIX');
      const { body } = await corpo({
        formaPagamentoId: forma.id,
        chaveNf: '3526 1112.3456-7800 0190 5500 1000 0552 5210 0055 2528',
      });
      const res = await http().post(BASE).send(body).expect(201);
      expect(compraSchema.parse(res.body)).toMatchObject({
        chaveNf: CHAVE,
        formaPagamentoId: forma.id,
        formaPagamentoNome: 'PIX',
      });
      await expectAudit(prisma, {
        action: 'CREATE',
        entity: ENTITY,
        entityId: res.body.id,
        before: null,
        after: { chaveNf: CHAVE, formaPagamentoId: forma.id },
        userId: usuario.id,
      });
    });

    it('400: chave da NF precisa ter 44 dígitos, sem auditar', async () => {
      const { body } = await corpo({ chaveNf: '123' });
      const res = await http().post(BASE).send(body).expect(400);
      expect(res.body.details).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            field: 'chaveNf',
            message: 'A chave da NF deve ter 44 dígitos.',
          }),
        ]),
      );
      await expectNoAudit(prisma, { entity: ENTITY });
    });

    it('404 com forma de pagamento inexistente; 422 com forma que não é de pagar', async () => {
      const { body } = await corpo();
      await http()
        .post(BASE)
        .send({ ...body, formaPagamentoId: INEXISTENTE })
        .expect(404);
      const receber = await criarForma('RECEBER', 'Cartão');
      const res = await http()
        .post(BASE)
        .send({ ...body, formaPagamentoId: receber.id })
        .expect(422);
      expect(res.body.details).toEqual([expect.objectContaining({ field: 'formaPagamentoId' })]);
      expect(await prisma.compra.count()).toBe(0);
      await expectNoAudit(prisma, { entity: ENTITY });
    });

    it('409 DUPLICATE: a mesma chave não entra duas vezes; cancelada ou excluída libera', async () => {
      const { body } = await corpo({ chaveNf: CHAVE });
      const primeira = await http().post(BASE).send(body).expect(201);
      const res = await http().post(BASE).send(body).expect(409);
      expect(res.body).toMatchObject({ code: 'DUPLICATE' });
      expect(res.body.details).toEqual([expect.objectContaining({ field: 'chaveNf' })]);
      expect(await prisma.compra.count()).toBe(1);

      await http()
        .post(BASE + '/' + primeira.body.id + '/cancelar')
        .expect(200);
      const segunda = await http().post(BASE).send(body).expect(201);
      await http().post(BASE).send(body).expect(409);

      await http()
        .delete(BASE + '/' + segunda.body.id)
        .expect(200);
      await http().post(BASE).send(body).expect(201);
    });

    it('403 sem a permissão de criar', async () => {
      const sem = await criarUsuarioTeste(app, {
        permissoes: ['compras-estoque.entrada-compras.ver'],
      });
      await comUsuario(app, sem).post(BASE).send({}).expect(403);
    });
  });

  describe('GET (listagem) e GET /:id', () => {
    it('lista sem excluídas; filtra por status e busca por NF ou fornecedor', async () => {
      const { compra } = await registrar();
      await http().post(`${BASE}/${compra.id}/cancelar`).expect(200);
      await registrar();

      const todas = await http().get(BASE).expect(200);
      expect(compraPageSchema.parse(todas.body).meta.total).toBe(2);

      const recebidas = await http().get(BASE).query({ status: 'RECEBIDA' }).expect(200);
      expect(recebidas.body.data).toHaveLength(1);
      const canceladas = await http().get(BASE).query({ status: 'CANCELADA' }).expect(200);
      expect(canceladas.body.data).toHaveLength(1);

      expect(
        (await http().get(BASE).query({ search: '55252' }).expect(200)).body.data,
      ).toHaveLength(2);
      expect((await http().get(BASE).query({ search: 'alfa' }).expect(200)).body.data).toHaveLength(
        2,
      );
      expect((await http().get(BASE).query({ search: 'zzz' }).expect(200)).body.data).toHaveLength(
        0,
      );
      await http().get(BASE).query({ sort: 'fornecedor:asc' }).expect(200);
      await http().get(BASE).query({ status: 'x' }).expect(400);
    });

    it('detalhe 200; 404 para inexistente', async () => {
      const { compra } = await registrar();
      const ok = await http().get(`${BASE}/${compra.id}`).expect(200);
      expect(compraSchema.parse(ok.body).itens).toHaveLength(1);
      await http().get(`${BASE}/${INEXISTENTE}`).expect(404);
    });

    it('403 sem a permissão de ver', async () => {
      const sem = await criarUsuarioTeste(app, { permissoes: [] });
      await comUsuario(app, sem).get(BASE).expect(403);
    });
  });

  describe('PATCH /:id', () => {
    it('refaz a entrada no estoque e audita UPDATE com before/after', async () => {
      const { compra, produto, body } = await registrar();
      expect(await estoque(produto.id)).toBe(2);
      const res = await http()
        .patch(`${BASE}/${compra.id}`)
        .send({
          ...body,
          numeroNf: '999',
          itens: [
            { produtoId: produto.id, descricao: 'Cadeira', quantidade: 5, valorUnitario: 10 },
          ],
        })
        .expect(200);
      expect(res.body).toMatchObject({ numeroNf: '999', valorTotal: '55' });
      expect(await estoque(produto.id)).toBe(5);
      await expectAudit(prisma, {
        action: 'UPDATE',
        entity: ENTITY,
        entityId: compra.id,
        before: { numeroNf: '55252' },
        after: { numeroNf: '999' },
        userId: usuario.id,
      });
    });

    it('422 em compra cancelada; 404 para inexistente', async () => {
      const { compra, body } = await registrar();
      await http().post(`${BASE}/${compra.id}/cancelar`).expect(200);
      await http().patch(`${BASE}/${compra.id}`).send(body).expect(422);
      await http().patch(`${BASE}/${INEXISTENTE}`).send(body).expect(404);
    });
  });

  describe('PATCH /:id (forma de pagamento e chave)', () => {
    it('altera forma e chave, audita before/after e 409 com a chave de outra compra', async () => {
      const forma = await criarForma();
      const { compra, body } = await registrar();
      const res = await http()
        .patch(BASE + '/' + compra.id)
        .send({ ...body, formaPagamentoId: forma.id, chaveNf: CHAVE })
        .expect(200);
      expect(res.body).toMatchObject({ chaveNf: CHAVE, formaPagamentoId: forma.id });
      await expectAudit(prisma, {
        action: 'UPDATE',
        entity: ENTITY,
        entityId: compra.id,
        before: { chaveNf: null, formaPagamentoId: null },
        after: { chaveNf: CHAVE, formaPagamentoId: forma.id },
        userId: usuario.id,
      });

      // Salvar de novo a própria compra com a mesma chave não conflita.
      await http()
        .patch(BASE + '/' + compra.id)
        .send({ ...body, chaveNf: CHAVE })
        .expect(200);

      const outra = await http()
        .post(BASE)
        .send({ ...body, chaveNf: CHAVE_2 })
        .expect(201);
      await http()
        .patch(BASE + '/' + outra.body.id)
        .send({ ...body, chaveNf: CHAVE })
        .expect(409);
    });
  });

  describe('POST /:id/cancelar', () => {
    it('devolve a entrada do estoque e audita UPDATE; 422 ao cancelar de novo', async () => {
      const { compra, produto } = await registrar();
      const res = await http().post(`${BASE}/${compra.id}/cancelar`).expect(200);
      expect(res.body.status).toBe('CANCELADA');
      expect(await estoque(produto.id)).toBe(0);
      await expectAudit(prisma, {
        action: 'UPDATE',
        entity: ENTITY,
        entityId: compra.id,
        before: { status: 'RECEBIDA' },
        after: { status: 'CANCELADA' },
        userId: usuario.id,
      });
      await http().post(`${BASE}/${compra.id}/cancelar`).expect(422);
    });
  });

  describe('DELETE /:id', () => {
    it('exclusão lógica, devolve o estoque e audita DELETE', async () => {
      const { compra, produto } = await registrar();
      await http().delete(`${BASE}/${compra.id}`).expect(200);
      const banco = await prisma.compra.findUniqueOrThrow({ where: { id: compra.id } });
      expect(banco.deletedAt).not.toBeNull();
      expect(await estoque(produto.id)).toBe(0);
      await http().get(`${BASE}/${compra.id}`).expect(404);
      await expectAudit(prisma, {
        action: 'DELETE',
        entity: ENTITY,
        entityId: compra.id,
        before: { numeroNf: '55252' },
        after: null,
        userId: usuario.id,
      });
    });

    it('404 para inexistente', async () => {
      await http().delete(`${BASE}/${INEXISTENTE}`).expect(404);
    });
  });

  describe('POST /importar-xml', () => {
    it('devolve a prévia, casando fornecedor por CNPJ e produto por SKU; não grava', async () => {
      const fornecedor = await criarFornecedor('Fornecedor Teste', '12345678000190');
      const produto = await criarProduto('Cadeira', { sku: 'SKU-1' });
      const res = await http().post(`${BASE}/importar-xml`).send({ xml: XML }).expect(200);
      const previa = compraXmlPreviaSchema.parse(res.body);
      expect(previa).toMatchObject({
        numeroNf: '55252',
        serieNf: '1',
        dataEmissao: '2026-11-04',
        fornecedorId: fornecedor.id,
        chaveNf: CHAVE,
      });
      expect(previa.itens.map((i) => i.produtoId)).toEqual([produto.id, null]);
      expect(await prisma.compra.count()).toBe(0);
    });

    it('422 para arquivo que não é NF-e; 400 sem xml', async () => {
      await http().post(`${BASE}/importar-xml`).send({ xml: '<a/>' }).expect(422);
      await http().post(`${BASE}/importar-xml`).send({}).expect(400);
    });
  });

  describe('GET /export (Excel/PDF)', () => {
    it('xlsx com as compras e audita EXPORT', async () => {
      await registrar();
      const res = await http()
        .get(`${BASE}/export`)
        .query({ format: 'xlsx' })
        .buffer(true)
        .parse(binario)
        .expect(200);
      const wb = new Workbook();
      await wb.xlsx.load(res.body);
      expect(JSON.stringify(wb.worksheets[0]?.getSheetValues() ?? [])).toContain('55252');
      const auditoria = await prisma.auditLog.findMany({
        where: { entity: ENTITY, action: 'EXPORT' },
      });
      expect(auditoria).toHaveLength(1);
    });

    it('400 sem formato', async () => {
      await http().get(`${BASE}/export`).expect(400);
    });
  });
});

function binario(res: request.Response, cb: (err: Error | null, body: Buffer) => void) {
  const chunks: Buffer[] = [];
  res.on('data', (c: Buffer) => chunks.push(c));
  res.on('end', () => cb(null, Buffer.concat(chunks)));
}

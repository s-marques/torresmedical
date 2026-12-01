import type { INestApplication } from '@nestjs/common';
import { catalogoRelatoriosSchema, paginaRelatorioSchema, type Permissao } from '@torres/shared';
import { Workbook } from 'exceljs';
import request from 'supertest';
import { PrismaService } from '../../src/common/prisma/prisma.service';
import { ENTIDADE_RELATORIO } from '../../src/common/relatorios/relatorios.controller';
import { comUsuario, criarUsuarioTeste, type UsuarioTeste } from '../utils/auth';
import { createE2eApp } from '../utils/create-e2e-app';
import { diaDaClinica } from '../utils/datas';
import { truncateAll } from '../utils/database';
import { expectAudit } from '../utils/expect-audit';

const BASE = '/api/regulatorio-qualidade/relatorios';
const TELA_VER = 'regulatorio-qualidade.relatorios.ver';
const TELA_EXPORTAR = 'regulatorio-qualidade.relatorios.exportar';
const TODAS: readonly Permissao[] = [
  TELA_VER,
  TELA_EXPORTAR,
  'regulatorio-qualidade.alvaras-licencas.ver',
  'regulatorio-qualidade.treinamentos.ver',
  'regulatorio-qualidade.coleta-residuos.ver',
  'compras-estoque.lotes-validade.ver',
];

/** Dia no fuso da clínica, como o serviço (em UTC erraria 1 dia entre 21h e 0h em São Paulo). */
const diaIso = (deslocamentoDias: number) => diaDaClinica(deslocamentoDias);
const dia = (data: string) => new Date(`${data}T00:00:00.000Z`);
/** Janela larga: de um ano atrás até um ano à frente. */
const PERIODO = { de: diaIso(-365), ate: diaIso(365) };

describe('Relatórios Regulatórios (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let usuario: UsuarioTeste;
  let unidadeId: string;
  let outraUnidadeId: string;
  let tipoLicencaId: string;
  let tipoTreinamentoId: string;
  let funcionarioId: string;

  beforeAll(async () => {
    app = await createE2eApp();
    prisma = app.get(PrismaService);
  });

  beforeEach(async () => {
    await truncateAll(prisma);
    usuario = await criarUsuarioTeste(app, { permissoes: TODAS });
    const empresa = await prisma.empresa.create({
      data: { nome: 'Empresa Teste', documento: '11222333000181' },
    });
    unidadeId = (await prisma.unidade.create({ data: { empresaId: empresa.id, nome: 'Matriz' } }))
      .id;
    outraUnidadeId = (
      await prisma.unidade.create({ data: { empresaId: empresa.id, nome: 'Filial' } })
    ).id;
    tipoLicencaId = (await prisma.tipoLicenca.create({ data: { nome: 'Alvará Sanitário' } })).id;
    tipoTreinamentoId = (await prisma.tipoTreinamento.create({ data: { nome: 'NR-32' } })).id;
    funcionarioId = (await prisma.funcionario.create({ data: { nome: 'Funcionária Teste' } })).id;
  });

  afterAll(async () => {
    await app.close();
  });

  const http = (quem: UsuarioTeste = usuario) => comUsuario(app, quem);

  const licenca = (vencimento: string | null, extra: Record<string, unknown> = {}) =>
    prisma.licenca.create({
      data: {
        unidadeId,
        tipoLicencaId,
        dataVencimento: vencimento ? dia(vencimento) : null,
        ...extra,
      },
    });

  const treinamento = (vencimento: string | null, extra: Record<string, unknown> = {}) =>
    prisma.treinamento.create({
      data: {
        funcionarioId,
        tipoTreinamentoId,
        dataVencimento: vencimento ? dia(vencimento) : null,
        ...extra,
      },
    });

  describe('GET /relatorios (catálogo)', () => {
    it('lista REG-01 a REG-04 com colunas e filtros', async () => {
      const res = await http().get(BASE).expect(200);

      const { data } = catalogoRelatoriosSchema.parse(res.body);
      expect(data.map((r) => [r.id, r.nome])).toEqual([
        ['REG-01', 'Documentos a Vencer'],
        ['REG-02', 'Treinamentos Pendentes'],
        ['REG-03', 'Rastreabilidade de Lote'],
        ['REG-04', 'Coletas de Resíduo'],
      ]);
      expect(data[0]?.filtros.map((f) => f.parametro)).toEqual(['unidadeId']);
      expect(data[2]?.filtros.map((f) => f.parametro)).toEqual(['produtoId', 'situacao']);
    });

    it('403 sem a permissão da tela', async () => {
      const semTela = await criarUsuarioTeste(app, { permissoes: [] });
      const res = await http(semTela).get(BASE);
      expect(res.status).toBe(403);
    });

    it('só mostra e só executa os relatórios cuja tela dona o usuário pode ver', async () => {
      const soTreinamentos = await criarUsuarioTeste(app, {
        permissoes: [TELA_VER, 'regulatorio-qualidade.treinamentos.ver'],
      });

      const res = await http(soTreinamentos).get(BASE).expect(200);
      expect(catalogoRelatoriosSchema.parse(res.body).data.map((r) => r.id)).toEqual(['REG-02']);
      await http(soTreinamentos).get(`${BASE}/REG-01`).query(PERIODO).expect(403);
    });
  });

  describe('REG-01: documentos a vencer', () => {
    it('lista as licenças com vencimento no período, sem as "não se aplica" e as excluídas', async () => {
      await licenca(diaIso(-3), { numeroDocumento: 'A-1' });
      await licenca(diaIso(20), { numeroDocumento: 'A-2', unidadeId: outraUnidadeId });
      await licenca(diaIso(5), { naoSeAplica: true });
      await licenca(diaIso(6), { deletedAt: new Date() });
      await licenca(null);

      const res = await http().get(`${BASE}/REG-01`).query(PERIODO).expect(200);

      expect(paginaRelatorioSchema.parse(res.body).data).toMatchObject([
        { documento: 'Alvará Sanitário', unidade: 'Matriz', numero: 'A-1', situacao: 'Vencido' },
        { unidade: 'Filial', numero: 'A-2', situacao: 'A vencer', diasParaVencer: 20 },
      ]);
      expect(res.body.meta).toMatchObject({ total: 2 });
    });

    it('filtra por unidade e pelo período', async () => {
      await licenca(diaIso(10), { numeroDocumento: 'A-1' });
      await licenca(diaIso(11), { numeroDocumento: 'A-2', unidadeId: outraUnidadeId });

      const porUnidade = await http()
        .get(`${BASE}/REG-01`)
        .query({ ...PERIODO, unidadeId: outraUnidadeId })
        .expect(200);
      expect(porUnidade.body.data.map((l: { numero: string }) => l.numero)).toEqual(['A-2']);

      const foraDoPeriodo = await http()
        .get(`${BASE}/REG-01`)
        .query({ de: diaIso(100), ate: diaIso(110) })
        .expect(200);
      expect(foraDoPeriodo.body.data).toEqual([]);
    });

    it('400 com unidade inválida ou período invertido', async () => {
      const unidadeInvalida = await http()
        .get(`${BASE}/REG-01`)
        .query({ ...PERIODO, unidadeId: 'x' });
      const periodoInvertido = await http()
        .get(`${BASE}/REG-01`)
        .query({ de: diaIso(10), ate: diaIso(1) });

      expect(unidadeInvalida.status).toBe(400);
      expect(periodoInvertido.status).toBe(400);
    });
  });

  describe('REG-02: treinamentos pendentes', () => {
    it('lista os vencidos e a vencer do período, por funcionário', async () => {
      const outro = (await prisma.funcionario.create({ data: { nome: 'Outro Funcionário' } })).id;
      await treinamento(diaIso(-10));
      await treinamento(diaIso(15), { funcionarioId: outro });
      await treinamento(null);
      await treinamento(diaIso(3), { deletedAt: new Date() });

      const todos = await http().get(`${BASE}/REG-02`).query(PERIODO).expect(200);
      expect(paginaRelatorioSchema.parse(todos.body).data).toMatchObject([
        { funcionario: 'Funcionária Teste', treinamento: 'NR-32', situacao: 'Vencido' },
        { funcionario: 'Outro Funcionário', situacao: 'A vencer' },
      ]);

      const filtrado = await http()
        .get(`${BASE}/REG-02`)
        .query({ ...PERIODO, funcionarioId: outro })
        .expect(200);
      expect(filtrado.body.data).toHaveLength(1);
    });

    it('ordena pelo vencimento em ordem decrescente', async () => {
      await treinamento(diaIso(-10));
      await treinamento(diaIso(15));

      const res = await http()
        .get(`${BASE}/REG-02`)
        .query({ ...PERIODO, sort: 'vencimento:desc' })
        .expect(200);

      expect(res.body.data.map((l: { situacao: string }) => l.situacao)).toEqual([
        'A vencer',
        'Vencido',
      ]);
    });
  });

  describe('REG-03: rastreabilidade de lote', () => {
    it('lista os lotes cadastrados no período, com a situação, e filtra por produto e situação', async () => {
      const produto = await prisma.produto.create({ data: { nome: 'Luva', tipo: 'PRODUTO' } });
      const outro = await prisma.produto.create({ data: { nome: 'Gaze', tipo: 'PRODUTO' } });
      const lote = (produtoId: string, numero: string, vencimento: string) =>
        prisma.lote.create({
          data: { produtoId, numero, dataVencimento: dia(vencimento), quantidade: 10 },
        });
      await lote(produto.id, 'L-VENCIDO', diaIso(-5));
      await lote(produto.id, 'L-VALIDO', diaIso(300));
      await lote(outro.id, 'L-GAZE', diaIso(300));
      await prisma.lote.create({
        data: {
          produtoId: produto.id,
          numero: 'L-EXCLUIDO',
          dataVencimento: dia(diaIso(30)),
          quantidade: 1,
          deletedAt: new Date(),
        },
      });

      const todos = await http().get(`${BASE}/REG-03`).query(PERIODO).expect(200);
      expect(todos.body.data.map((l: { lote: string }) => l.lote).sort()).toEqual([
        'L-GAZE',
        'L-VALIDO',
        'L-VENCIDO',
      ]);

      const doProduto = await http()
        .get(`${BASE}/REG-03`)
        .query({ ...PERIODO, produtoId: produto.id, situacao: 'VENCIDO' })
        .expect(200);
      expect(doProduto.body.data).toMatchObject([
        { produto: 'Luva', lote: 'L-VENCIDO', situacao: 'Vencido' },
      ]);

      await http()
        .get(`${BASE}/REG-03`)
        .query({ ...PERIODO, situacao: 'INVENTADA' })
        .expect(400);
    });
  });

  describe('REG-04: coletas de resíduo', () => {
    const coleta = (data: string, extra: Record<string, unknown> = {}) =>
      prisma.coletaResiduo.create({
        data: { dataColeta: dia(data), tipoResiduo: 'INFECTANTE', ...extra },
      });

    it('lista as coletas do período, filtra por tipo e soma o peso', async () => {
      await coleta(diaIso(-2), { pesoKg: 10.5, manifestoMtr: 'MTR-1' });
      await coleta(diaIso(-1), { pesoKg: 4, tipoResiduo: 'QUIMICO' });
      await coleta(diaIso(-3), { deletedAt: new Date(), pesoKg: 99 });

      const todas = await http().get(`${BASE}/REG-04`).query(PERIODO).expect(200);
      const pagina = paginaRelatorioSchema.parse(todas.body);
      expect(pagina.data).toHaveLength(2);
      expect(pagina.data[0]).toMatchObject({ tipoResiduo: 'Químico', pesoKg: 4 });
      expect(pagina.meta.total).toBe(2);

      const infectantes = await http()
        .get(`${BASE}/REG-04`)
        .query({ ...PERIODO, tipoResiduo: 'INFECTANTE' })
        .expect(200);
      expect(infectantes.body.data).toMatchObject([{ manifestoMtr: 'MTR-1' }]);

      await http()
        .get(`${BASE}/REG-04`)
        .query({ ...PERIODO, tipoResiduo: 'X' })
        .expect(400);
    });
  });

  describe('Geral', () => {
    it('404 para relatório inexistente', async () => {
      const res = await http().get(`${BASE}/REG-99`).query(PERIODO);
      expect(res.status).toBe(404);
    });

    it('exporta Excel e grava a ação EXPORT no audit_log', async () => {
      await licenca(diaIso(10), { numeroDocumento: 'A-1' });

      const res = await http()
        .get(`${BASE}/REG-01/export`)
        .query({ ...PERIODO, format: 'xlsx' })
        .buffer(true)
        .parse(binario)
        .expect(200);

      const livro = new Workbook();
      await livro.xlsx.load(res.body as unknown as ArrayBuffer);
      const linhas: unknown[][] = [];
      livro.worksheets[0]?.eachRow((row) => linhas.push((row.values as unknown[]).slice(1)));
      expect(linhas[0]).toEqual([
        'Documento',
        'Unidade',
        'Número',
        'Órgão emissor',
        'Vencimento',
        'Dias para vencer',
        'Situação',
      ]);
      expect(linhas).toHaveLength(2);
      await expectAudit(prisma, {
        action: 'EXPORT',
        entity: ENTIDADE_RELATORIO,
        entityId: 'REG-01',
        userId: usuario.id,
      });
    });

    it('403 ao exportar sem a permissão exportar da tela', async () => {
      const soVer = await criarUsuarioTeste(app, {
        permissoes: [TELA_VER, 'regulatorio-qualidade.alvaras-licencas.ver'],
      });
      const res = await http(soVer)
        .get(`${BASE}/REG-01/export`)
        .query({ ...PERIODO, format: 'xlsx' });
      expect(res.status).toBe(403);
    });
  });
});

function binario(res: request.Response, callback: (erro: Error | null, corpo: Buffer) => void) {
  const partes: Buffer[] = [];
  res.on('data', (parte: Buffer) => partes.push(parte));
  res.on('end', () => callback(null, Buffer.concat(partes)));
}

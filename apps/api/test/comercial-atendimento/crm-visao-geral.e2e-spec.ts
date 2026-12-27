import type { INestApplication } from '@nestjs/common';
import { crmVisaoGeralSchema } from '@torres/shared';
import { PrismaService } from '../../src/common/prisma/prisma.service';
import { comUsuario, criarUsuarioTeste, type UsuarioTeste } from '../utils/auth';
import { createE2eApp } from '../utils/create-e2e-app';
import { truncateAll } from '../utils/database';

const BASE = '/api/comercial-atendimento/crm-visao-geral';
const DIA_MS = 86_400_000;

describe('Visão Geral do CRM (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let usuario: UsuarioTeste;

  beforeAll(async () => {
    app = await createE2eApp();
    prisma = app.get(PrismaService);
  });

  beforeEach(async () => {
    await truncateAll(prisma);
    usuario = await criarUsuarioTeste(app, {
      permissoes: ['comercial-atendimento.crm-visao-geral.ver'],
    });
  });

  afterAll(async () => {
    await app.close();
  });

  const http = () => comUsuario(app, usuario);
  const haDias = (dias: number) => new Date(Date.now() - dias * DIA_MS);
  const resumo = async (query = '') =>
    crmVisaoGeralSchema.parse((await http().get(`${BASE}${query}`).expect(200)).body);

  async function cenario() {
    const pipelineId = (await prisma.pipeline.create({ data: { nome: 'Pipeline', ordem: 1 } })).id;
    const estagioId = (
      await prisma.estagioPipeline.create({
        data: { pipelineId, nome: 'Contato', cor: '#3b82f6', ordem: 1 },
      })
    ).id;
    const negocio = (titulo: string, data: Record<string, unknown> = {}) =>
      prisma.negocio.create({ data: { titulo, pipelineId, estagioId, ...data } });
    const aberto = await negocio('Aberto', { valor: 1000.5, marcoPropostaEm: haDias(2) });
    await negocio('Antigo', { valor: 500, createdAt: haDias(60) });
    await negocio('Ganho', { status: 'GANHO', valor: 9000, fechadoEm: haDias(1) });
    await negocio('Perdido antigo', {
      status: 'PERDIDO',
      createdAt: haDias(60),
      fechadoEm: haDias(45),
    });
    await negocio('Excluído', { valor: 777, deletedAt: new Date() });
    await prisma.atividadeNegocio.create({
      data: {
        negocioId: aberto.id,
        tipo: 'LIGACAO',
        titulo: 'Ligação feita',
        dataHora: haDias(3),
        status: 'CONCLUIDA',
        concluidaEm: haDias(3),
      },
    });
  }

  it('200: indicadores e atividade recente dos últimos 30 dias, sem os excluídos', async () => {
    await cenario();

    const dados = await resumo();

    expect(dados).toMatchObject({
      leads: 2,
      emNegociacao: 2,
      valorNoFunil: '1500.50',
      fechados: 1,
    });
    expect(dados.atividadeRecente.map((e) => [e.tipo, e.titulo])).toEqual([
      ['GANHO', 'Ganho'],
      ['PROPOSTA', 'Aberto'],
      ['ATIVIDADE', 'Ligação feita'],
    ]);
  });

  it('200: o período de 90 dias alcança o que é mais antigo', async () => {
    await cenario();

    const dados = await resumo('?dias=90');

    expect(dados.leads).toBe(4);
    expect(dados.atividadeRecente.map((e) => e.tipo)).toContain('PERDIDO');
  });

  it('200: sem negócios, tudo zerado', async () => {
    expect(await resumo()).toEqual({
      leads: 0,
      emNegociacao: 0,
      valorNoFunil: '0.00',
      fechados: 0,
      atividadeRecente: [],
    });
  });

  it('400: período fora das opções', async () => {
    await http().get(`${BASE}?dias=15`).expect(400);
  });

  it('403: sem a permissão da tela', async () => {
    usuario = await criarUsuarioTeste(app, {
      permissoes: ['comercial-atendimento.pipeline.ver'],
    });

    await http().get(BASE).expect(403);
  });
});

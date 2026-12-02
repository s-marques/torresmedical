import type { INestApplication } from '@nestjs/common';
import {
  atendimentoEvolucaoListaSchema,
  atendimentoReceitaListaSchema,
  atendimentoSchema,
  atendimentoVersaoSchema,
  historicoClinicoPageSchema,
  type Permissao,
} from '@torres/shared';
import { PrismaService } from '../../src/common/prisma/prisma.service';
import { comUsuario, criarUsuarioTeste, SENHA_TESTE, type UsuarioTeste } from '../utils/auth';
import { createE2eApp } from '../utils/create-e2e-app';
import { truncateAll } from '../utils/database';

const BASE = '/api/consultorio-assistencial/prontuarios';
const PERMISSOES: readonly Permissao[] = [
  'consultorio-assistencial.prontuarios.ver',
  'consultorio-assistencial.prontuarios.criar',
  'consultorio-assistencial.prontuarios.editar',
  'consultorio-assistencial.prontuarios.assinar',
];
const INEXISTENTE = '00000000-0000-4000-8000-000000000000';

const DATA_ATENDIMENTO = new Date('2026-07-08T11:00:00.000Z');
const DATA_EVOLUCAO = new Date('2026-06-24T12:11:21.946Z');
const DATA_RECEITA = new Date('2026-06-24T12:15:45.055Z');

/**
 * Issue #290: atendimento sintético da migração do legado (agendamento, evolução e receita com
 * data original, sem assinatura) aparece no histórico e não quebra a assinatura/adendo (#151).
 * Os registros são criados direto no banco, como o script da #178 vai gravá-los.
 */
describe('Prontuários: atendimento migrado do legado (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let medicoA: UsuarioTeste;
  let medicoB: UsuarioTeste;
  let admin: UsuarioTeste;
  let semPermissao: UsuarioTeste;
  let profA: { id: string };
  let profB: { id: string };
  let paciente: { id: string };
  let atendimentoId: string;

  beforeAll(async () => {
    app = await createE2eApp();
    prisma = app.get(PrismaService);
  });

  beforeEach(async () => {
    await truncateAll(prisma);
    profA = await prisma.profissional.create({ data: { nome: 'Dr. Fictício A' } });
    profB = await prisma.profissional.create({ data: { nome: 'Dra. Fictícia B' } });
    paciente = await prisma.paciente.create({ data: { nome: 'Paciente Fictício' } });
    medicoA = await criarUsuarioTeste(app, {
      permissoes: PERMISSOES,
      escopoDados: 'PROFISSIONAIS_VINCULADOS',
      profissionalIds: [profA.id],
    });
    medicoB = await criarUsuarioTeste(app, {
      permissoes: PERMISSOES,
      escopoDados: 'PROFISSIONAIS_VINCULADOS',
      profissionalIds: [profB.id],
    });
    admin = await criarUsuarioTeste(app, { permissoes: PERMISSOES });
    semPermissao = await criarUsuarioTeste(app, { permissoes: [] });

    const agendamento = await prisma.agendamento.create({
      data: {
        pacienteId: paciente.id,
        profissionalId: profA.id,
        inicio: DATA_ATENDIMENTO,
        status: 'CANCELADO',
      },
    });
    const atendimento = await prisma.atendimento.create({
      data: {
        pacienteId: paciente.id,
        profissionalId: profA.id,
        agendamentoId: agendamento.id,
        status: 'FINALIZADO',
        createdAt: DATA_ATENDIMENTO,
        finalizadoEm: DATA_ATENDIMENTO,
      },
    });
    atendimentoId = atendimento.id;
    await prisma.atendimentoEvolucao.create({
      data: {
        atendimentoId,
        tipo: 'EVOLUCAO',
        texto: `Evolução migrada ${'x'.repeat(600)}`,
        createdAt: DATA_EVOLUCAO,
      },
    });
    await prisma.atendimentoReceita.create({
      data: {
        atendimentoId,
        tipo: 'PRESCRICAO',
        texto: 'Receita migrada',
        createdAt: DATA_RECEITA,
      },
    });
  });

  afterAll(async () => {
    await app.close();
  });

  const url = (resto = '', id = atendimentoId) =>
    `${BASE}/${paciente.id}/atendimentos/${id}${resto}`;

  describe('GET /:pacienteId/historico-clinico', () => {
    it('mostra o atendimento, a evolução e a receita com profissional e data originais', async () => {
      const res = await comUsuario(app, medicoA)
        .get(`${BASE}/${paciente.id}/historico-clinico`)
        .expect(200);
      const { data } = historicoClinicoPageSchema.parse(res.body);

      expect(data.map((i) => [i.tipo, i.data, i.profissionalNome])).toEqual([
        ['ATENDIMENTO', DATA_ATENDIMENTO.toISOString(), 'Dr. Fictício A'],
        ['RECEITA_ATENDIMENTO', DATA_RECEITA.toISOString(), 'Dr. Fictício A'],
        ['EVOLUCAO', DATA_EVOLUCAO.toISOString(), 'Dr. Fictício A'],
      ]);
      const evolucao = data.find((i) => i.tipo === 'EVOLUCAO');
      expect(evolucao?.rotulo).toBe('Evolução/Anotação');
      // Texto longo: a linha mostra só o começo.
      expect(evolucao?.resumo).toMatch(/^Evolução migrada x+…$/);
      expect(data.find((i) => i.tipo === 'RECEITA_ATENDIMENTO')?.resumo).toBe('Receita migrada');
    });

    it('perfil restrito de outro profissional não vê evolução nem receita (403 no paciente)', async () => {
      await comUsuario(app, medicoB).get(`${BASE}/${paciente.id}/historico-clinico`).expect(403);
    });

    it('ignora evolução e receita excluídas', async () => {
      await prisma.atendimentoEvolucao.updateMany({ data: { deletedAt: new Date() } });
      await prisma.atendimentoReceita.updateMany({ data: { deletedAt: new Date() } });
      const res = await comUsuario(app, admin)
        .get(`${BASE}/${paciente.id}/historico-clinico`)
        .expect(200);
      expect(historicoClinicoPageSchema.parse(res.body).data.map((i) => i.tipo)).toEqual([
        'ATENDIMENTO',
      ]);
    });
  });

  describe('evoluções e receitas do atendimento', () => {
    it('lista as evoluções com o profissional e a data original', async () => {
      const res = await comUsuario(app, medicoA).get(url('/evolucoes')).expect(200);
      const { data } = atendimentoEvolucaoListaSchema.parse(res.body);
      expect(data).toHaveLength(1);
      expect(data[0]).toMatchObject({
        atendimentoId,
        tipo: 'EVOLUCAO',
        profissionalNome: 'Dr. Fictício A',
        createdAt: DATA_EVOLUCAO.toISOString(),
      });
    });

    it('lista as receitas com a data original', async () => {
      const res = await comUsuario(app, admin).get(url('/receitas')).expect(200);
      const { data } = atendimentoReceitaListaSchema.parse(res.body);
      expect(data[0]).toMatchObject({
        texto: 'Receita migrada',
        controlada: false,
        validadeDias: 30,
        createdAt: DATA_RECEITA.toISOString(),
      });
    });

    it.each(['/evolucoes', '/receitas'])(
      '%s: 404, 403 sem permissão e fora do escopo',
      async (rota) => {
        await comUsuario(app, medicoA).get(url(rota, INEXISTENTE)).expect(404);
        await comUsuario(app, semPermissao).get(url(rota)).expect(403);
        await comUsuario(app, medicoB).get(url(rota)).expect(403);
      },
    );

    it('registra o acesso de leitura no log do prontuário', async () => {
      await comUsuario(app, medicoA).get(url('/evolucoes')).expect(200);
      const acessos = await prisma.prontuarioAcesso.findMany({
        where: { pacienteId: paciente.id },
      });
      expect(acessos.map((a) => a.recurso)).toContain('ATENDIMENTOS');
    });
  });

  describe('assinatura e adendo (#151)', () => {
    it('nasce não assinado, aceita edição, assinatura e adendo', async () => {
      const antes = await prisma.atendimento.findUniqueOrThrow({ where: { id: atendimentoId } });
      expect(antes).toMatchObject({ status: 'FINALIZADO', assinadoEm: null });

      await comUsuario(app, medicoA).patch(url()).send({ queixa: 'Queixa registrada' }).expect(200);

      const assinado = await comUsuario(app, medicoA)
        .post(url('/assinatura'))
        .send({ senha: SENHA_TESTE })
        .expect(200);
      expect(atendimentoSchema.parse(assinado.body).assinadoEm).not.toBeNull();

      await comUsuario(app, medicoA).patch(url()).send({ queixa: 'x' }).expect(409);
      const adendo = await comUsuario(app, medicoA)
        .post(url('/adendos'))
        .send({ texto: 'Adendo ao atendimento migrado' })
        .expect(201);
      expect(atendimentoVersaoSchema.parse(adendo.body).tipo).toBe('ADENDO');

      // Evoluções e receitas continuam visíveis e com a data original depois da assinatura.
      const evolucoes = await comUsuario(app, medicoA).get(url('/evolucoes')).expect(200);
      expect(atendimentoEvolucaoListaSchema.parse(evolucoes.body).data[0]?.createdAt).toBe(
        DATA_EVOLUCAO.toISOString(),
      );
      const depois = await prisma.atendimento.findUniqueOrThrow({ where: { id: atendimentoId } });
      expect(depois.createdAt).toEqual(DATA_ATENDIMENTO);
    });
  });
});

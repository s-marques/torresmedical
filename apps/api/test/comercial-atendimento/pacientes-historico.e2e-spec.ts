import type { INestApplication } from '@nestjs/common';
import { pacienteHistoricoSchema } from '@torres/shared';
import { PrismaService } from '../../src/common/prisma/prisma.service';
import type { Prisma } from '../../src/generated/prisma/client';
import { comUsuario, criarUsuarioTeste, type UsuarioTeste } from '../utils/auth';
import { createE2eApp } from '../utils/create-e2e-app';
import { truncateAll } from '../utils/database';

/** Issue #386: Histórico do paciente com os agendamentos e atendimentos. */
const BASE = '/api/comercial-atendimento/pacientes';
const PERMISSOES = ['comercial-atendimento.pacientes.ver'] as const;
const INEXISTENTE = '00000000-0000-4000-8000-000000000000';

describe('Pacientes: Histórico (e2e)', () => {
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
  const criarPaciente = (nome = 'Paciente Teste') => prisma.paciente.create({ data: { nome } });
  const criarProfissional = (nome: string) =>
    prisma.profissional.create({ data: { nome, corCalendario: 'verde' } });
  const agendar = (
    pacienteId: string,
    profissionalId: string,
    inicio: string,
    extra: Partial<Prisma.AgendamentoUncheckedCreateInput> = {},
  ) =>
    prisma.agendamento.create({
      data: { pacienteId, profissionalId, inicio: new Date(inicio), ...extra },
    });
  const atender = (
    pacienteId: string,
    profissionalId: string,
    extra: Partial<Prisma.AtendimentoUncheckedCreateInput> = {},
  ) => prisma.atendimento.create({ data: { pacienteId, profissionalId, ...extra } });

  async function historico(pacienteId: string, cliente = http()) {
    const res = await cliente.get(`${BASE}/${pacienteId}/historico`).expect(200);
    return pacienteHistoricoSchema.parse(res.body).data;
  }

  it('lista agendamentos e atendimentos do paciente, do mais recente ao mais antigo', async () => {
    const prof = await criarProfissional('Dra. Fictícia');
    const paciente = await criarPaciente();
    const outro = await criarPaciente('Outro Teste');
    const tipo = await prisma.tipoAgendamento.create({
      data: { nome: 'Procedimento', duracaoMinutos: 30 },
    });
    const atendido = await agendar(paciente.id, prof.id, '2026-06-22T14:00:00Z', {
      status: 'ATENDIDO',
      tipoAgendamentoId: tipo.id,
    });
    const cancelado = await agendar(paciente.id, prof.id, '2026-10-06T16:31:00Z', {
      status: 'CANCELADO',
    });
    const faltou = await agendar(paciente.id, prof.id, '2026-08-05T20:11:00Z', {
      status: 'FALTOU',
    });
    await agendar(paciente.id, prof.id, '2026-09-01T12:00:00Z', { deletedAt: new Date() });
    await agendar(outro.id, prof.id, '2026-07-01T12:00:00Z');
    const doAgendamento = await atender(paciente.id, prof.id, {
      agendamentoId: atendido.id,
      tipo: 'PROCEDIMENTO',
      status: 'FINALIZADO',
    });
    const avulso = await atender(paciente.id, prof.id, {
      tipo: 'CONSULTA',
      horario: new Date('2026-07-10T13:00:00Z'),
    });

    const itens = await historico(paciente.id);

    expect(itens.map((i) => i.id)).toEqual([cancelado.id, faltou.id, avulso.id, atendido.id]);
    expect(itens[0]?.agendamento?.status).toBe('CANCELADO');
    expect(itens[1]?.agendamento?.status).toBe('FALTOU');
    expect(itens[2]).toMatchObject({
      origem: 'ATENDIMENTO',
      data: '2026-07-10T13:00:00.000Z',
      profissional: 'Dra. Fictícia',
      agendamento: null,
      atendimento: { id: avulso.id, tipo: 'CONSULTA', status: 'EM_ANDAMENTO' },
    });
    expect(itens[3]).toEqual({
      id: atendido.id,
      origem: 'AGENDAMENTO',
      data: '2026-06-22T14:00:00.000Z',
      profissional: 'Dra. Fictícia',
      agendamento: {
        numero: atendido.numero,
        status: 'ATENDIDO',
        tipoAgendamento: 'Procedimento',
        procedimento: null,
        sala: null,
      },
      atendimento: { id: doAgendamento.id, tipo: 'PROCEDIMENTO', status: 'FINALIZADO' },
    });
  });

  it('paciente sem agendamentos nem atendimentos: lista vazia', async () => {
    const paciente = await criarPaciente();
    await expect(historico(paciente.id)).resolves.toEqual([]);
  });

  it('usuário restrito vê só os itens dos seus profissionais; paciente fora do escopo dá 403', async () => {
    const meu = await criarProfissional('Dra. Minha');
    const alheio = await criarProfissional('Dr. Alheio');
    const paciente = await criarPaciente();
    const semVinculo = await criarPaciente('Sem Vinculo Teste');
    const visivel = await agendar(paciente.id, meu.id, '2026-06-22T14:00:00Z');
    await agendar(paciente.id, alheio.id, '2026-06-23T14:00:00Z');
    await atender(paciente.id, meu.id, { agendamentoId: visivel.id });
    await atender(paciente.id, alheio.id);
    await atender(semVinculo.id, alheio.id);
    const restrito = comUsuario(
      app,
      await criarUsuarioTeste(app, {
        permissoes: PERMISSOES,
        escopoDados: 'PROFISSIONAIS_VINCULADOS',
        profissionalIds: [meu.id],
      }),
    );

    const itens = await historico(paciente.id, restrito);
    expect(itens.map((i) => i.id)).toEqual([visivel.id]);
    expect(itens[0]?.profissional).toBe('Dra. Minha');

    const barrado = await restrito.get(`${BASE}/${semVinculo.id}/historico`).expect(403);
    expect(barrado.body).toMatchObject({ code: 'FORBIDDEN', message: 'Sem permissão' });
  });

  it('sem a permissão de ver pacientes: 403', async () => {
    const paciente = await criarPaciente();
    const semPermissao = comUsuario(app, await criarUsuarioTeste(app, { permissoes: [] }));
    await semPermissao.get(`${BASE}/${paciente.id}/historico`).expect(403);
  });

  it('paciente inexistente ou excluído: 404; id inválido: 400', async () => {
    const excluido = await prisma.paciente.create({
      data: { nome: 'Excluido Teste', deletedAt: new Date() },
    });
    await http().get(`${BASE}/${INEXISTENTE}/historico`).expect(404);
    await http().get(`${BASE}/${excluido.id}/historico`).expect(404);
    await http().get(`${BASE}/nao-e-uuid/historico`).expect(400);
  });
});

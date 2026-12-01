import type { INestApplication } from '@nestjs/common';
import { lookupItemSchema, lookupPageSchema } from '@torres/shared';
import { PrismaService } from '../../src/common/prisma/prisma.service';
import { comUsuario, criarUsuarioTeste } from '../utils/auth';
import { createE2eApp } from '../utils/create-e2e-app';
import { truncateAll } from '../utils/database';

/** Lookups que o modal Novo Agendamento usa (#287): convênio, pacote e flags do tipo. */
describe('Lookups da Agenda (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  beforeAll(async () => {
    app = await createE2eApp();
    prisma = app.get(PrismaService);
  });

  beforeEach(async () => {
    await truncateAll(prisma);
  });

  afterAll(async () => {
    await app.close();
  });

  const comoAgenda = async (extra = {}) =>
    comUsuario(
      app,
      await criarUsuarioTeste(app, { permissoes: ['comercial-atendimento.agenda.ver'], ...extra }),
    );

  it('formas-pagamento com convenios=true lista só Convênio e Permuta', async () => {
    await prisma.formaPagamento.createMany({
      data: [
        { nome: 'Convênio Fictício', finalidade: 'RECEBER', tipo: 'CONVENIO' },
        { nome: 'Permuta Fictícia', finalidade: 'RECEBER', tipo: 'PERMUTA' },
        { nome: 'PIX', finalidade: 'RECEBER', tipo: 'PIX' },
      ],
    });
    const http = await comoAgenda();

    const todas = await http.get('/api/lookups/formas-pagamento').expect(200);
    expect(lookupPageSchema.parse(todas.body).data).toHaveLength(3);
    const convenios = await http
      .get('/api/lookups/formas-pagamento')
      .query({ convenios: 'true' })
      .expect(200);
    expect(
      lookupPageSchema
        .parse(convenios.body)
        .data.map((i) => i.label)
        .sort((a, b) => a.localeCompare(b)),
    ).toEqual(['Convênio Fictício', 'Permuta Fictícia']);
    await http.get('/api/lookups/formas-pagamento').query({ convenios: 'false' }).expect(400);
  });

  it('pacotes lista só os ativos do paciente informado', async () => {
    const ana = await prisma.paciente.create({ data: { nome: 'Ana Fictícia' } });
    const bia = await prisma.paciente.create({ data: { nome: 'Bia Fictícia' } });
    const base = { valorTotal: 100, sessoesTotal: 5, sessoesUsadas: 2 };
    await prisma.pacote.createMany({
      data: [
        { pacienteId: ana.id, nome: 'Pacote Ana', ...base },
        { pacienteId: ana.id, nome: 'Pacote Ana Cancelado', status: 'CANCELADO', ...base },
        { pacienteId: ana.id, nome: 'Pacote Ana Excluído', deletedAt: new Date(), ...base },
        { pacienteId: bia.id, nome: 'Pacote Bia', ...base },
      ],
    });
    const http = await comoAgenda();

    const res = await http.get('/api/lookups/pacotes').query({ pacienteId: ana.id }).expect(200);

    expect(lookupPageSchema.parse(res.body).data).toEqual([
      expect.objectContaining({ label: 'Pacote Ana', descricao: '3 sessão(ões) de saldo' }),
    ]);
    await http.get('/api/lookups/pacotes').query({ pacienteId: 'abc' }).expect(400);
  });

  it('pacotes: usuário restrito só vê pacotes de pacientes vinculados (403 fora do escopo)', async () => {
    const prof = await prisma.profissional.create({ data: { nome: 'Dr. Fictício' } });
    const outroProf = await prisma.profissional.create({ data: { nome: 'Dra. Fictícia' } });
    const meu = await prisma.paciente.create({ data: { nome: 'Paciente Meu' } });
    const alheio = await prisma.paciente.create({ data: { nome: 'Paciente Alheio' } });
    await prisma.atendimento.createMany({
      data: [
        { pacienteId: meu.id, profissionalId: prof.id, queixa: 'Queixa A' },
        { pacienteId: alheio.id, profissionalId: outroProf.id, queixa: 'Queixa B' },
      ],
    });
    const base = { valorTotal: 100, sessoesTotal: 5 };
    await prisma.pacote.createMany({
      data: [
        { pacienteId: meu.id, nome: 'Pacote Meu', ...base },
        { pacienteId: alheio.id, nome: 'Pacote Alheio', ...base },
      ],
    });
    const http = await comoAgenda({
      escopoDados: 'PROFISSIONAIS_VINCULADOS',
      profissionalIds: [prof.id],
    });

    const lista = await http.get('/api/lookups/pacotes').expect(200);
    expect(lookupPageSchema.parse(lista.body).data.map((i) => i.label)).toEqual(['Pacote Meu']);
    await http.get('/api/lookups/pacotes').query({ pacienteId: alheio.id }).expect(403);
  });

  it('tipos-agendamento devolve se o tipo permite procedimento e pacote', async () => {
    const tipo = await prisma.tipoAgendamento.create({
      data: { nome: 'Procedimento', duracaoMinutos: 60, permiteProcedimento: true },
    });
    const http = await comoAgenda();

    const res = await http.get(`/api/lookups/tipos-agendamento/${tipo.id}`).expect(200);

    expect(lookupItemSchema.parse(res.body).meta).toEqual({
      permiteProcedimento: true,
      permitePacote: false,
    });
  });
});

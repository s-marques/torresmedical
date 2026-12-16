import type { TransactionHost } from '@nestjs-cls/transactional';
import { pacienteHistoricoSchema } from '@torres/shared';
import { escopoFalso } from '../../../../test/utils/escopo-falso';
import type { PrismaAdapter } from '../../../common/prisma/prisma-transaction';
import type {
  AtendimentoDoPaciente,
  PacientesVinculadosService,
} from '../../consultorio-assistencial/pacientes-vinculados/pacientes-vinculados.service';
import type { ProfissionaisService } from '../../gestao-profissionais/profissionais/profissionais.service';
import { HistoricoPacienteService } from './historico-paciente.service';

const PACIENTE = '2b9c1f7e-1a2b-4c3d-8e9f-0a1b2c3d4e5f';
const PROF_A = '1b9c1f7e-1a2b-4c3d-8e9f-0a1b2c3d4e5f';
const PROF_B = '3b9c1f7e-1a2b-4c3d-8e9f-0a1b2c3d4e5f';
const AG_1 = 'a1000000-0000-4000-8000-000000000001';
const AG_2 = 'a1000000-0000-4000-8000-000000000002';
const AT_1 = 'b1000000-0000-4000-8000-000000000001';
const AT_2 = 'b1000000-0000-4000-8000-000000000002';

function agendamento(id: string, inicio: string, extra: Record<string, unknown> = {}) {
  return {
    id,
    numero: 10,
    profissionalId: PROF_A,
    inicio: new Date(inicio),
    status: 'ATENDIDO',
    tipoAgendamento: { nome: 'Procedimento' },
    produto: null,
    sala: { nome: 'Sala 1' },
    ...extra,
  };
}

function atendimento(
  id: string,
  extra: Partial<AtendimentoDoPaciente> = {},
): AtendimentoDoPaciente {
  return {
    id,
    profissionalId: PROF_B,
    agendamentoId: null,
    tipo: 'CONSULTA',
    status: 'FINALIZADO',
    horario: null,
    iniciadoEm: null,
    createdAt: new Date('2026-01-01T12:00:00Z'),
    ...extra,
  };
}

interface Opcoes {
  escopo?: string[];
  agendamentos?: ReturnType<typeof agendamento>[];
  atendimentos?: AtendimentoDoPaciente[];
  paciente?: { id: string } | null;
  vinculado?: boolean;
}

function setup({
  escopo,
  agendamentos = [],
  atendimentos = [],
  paciente = { id: PACIENTE },
  vinculado = true,
}: Opcoes = {}) {
  const tx = {
    paciente: { findFirst: jest.fn().mockResolvedValue(paciente) },
    agendamento: { findMany: jest.fn().mockResolvedValue(agendamentos) },
  };
  const txHost = { tx } as unknown as TransactionHost<PrismaAdapter>;
  const vinculados = {
    garantir: jest
      .fn()
      .mockImplementation(() =>
        vinculado ? Promise.resolve() : Promise.reject(Object.assign(new Error(), { status: 403 })),
      ),
    doPaciente: jest.fn().mockResolvedValue(atendimentos),
  };
  const profissionais = {
    nomesPorIds: jest.fn().mockResolvedValue(
      new Map([
        [PROF_A, 'Dra. Fictícia'],
        [PROF_B, 'Dr. Teste'],
      ]),
    ),
  };
  const service = new HistoricoPacienteService(
    txHost,
    escopoFalso(escopo),
    vinculados as unknown as PacientesVinculadosService,
    profissionais as unknown as ProfissionaisService,
  );
  return { service, tx, vinculados, profissionais };
}

describe('HistoricoPacienteService', () => {
  it('junta agendamentos e atendimentos, do mais recente ao mais antigo', async () => {
    const { service } = setup({
      agendamentos: [
        agendamento(AG_1, '2026-06-22T14:00:00Z'),
        agendamento(AG_2, '2026-10-06T16:31:00Z', {
          status: 'CANCELADO',
          produto: { nome: 'Soroterapia' },
          tipoAgendamento: null,
          sala: null,
        }),
      ],
      atendimentos: [atendimento(AT_1, { horario: new Date('2026-08-01T10:00:00Z') })],
    });

    const historico = pacienteHistoricoSchema.parse(await service.listar(PACIENTE));

    expect(historico.data.map((i) => i.id)).toEqual([AG_2, AT_1, AG_1]);
    expect(historico.data[0]).toEqual({
      id: AG_2,
      origem: 'AGENDAMENTO',
      data: '2026-10-06T16:31:00.000Z',
      profissional: 'Dra. Fictícia',
      agendamento: {
        numero: 10,
        status: 'CANCELADO',
        tipoAgendamento: null,
        procedimento: 'Soroterapia',
        sala: null,
      },
      atendimento: null,
    });
    expect(historico.data[1]).toEqual({
      id: AT_1,
      origem: 'ATENDIMENTO',
      data: '2026-08-01T10:00:00.000Z',
      profissional: 'Dr. Teste',
      agendamento: null,
      atendimento: { id: AT_1, tipo: 'CONSULTA', status: 'FINALIZADO' },
    });
  });

  it('o atendimento do agendamento entra no item do agendamento, sem repetir', async () => {
    const { service } = setup({
      agendamentos: [agendamento(AG_1, '2026-06-22T14:00:00Z')],
      atendimentos: [atendimento(AT_1, { agendamentoId: AG_1, tipo: 'PROCEDIMENTO' })],
    });

    const { data } = await service.listar(PACIENTE);

    expect(data).toHaveLength(1);
    expect(data[0]).toMatchObject({
      id: AG_1,
      origem: 'AGENDAMENTO',
      atendimento: { id: AT_1, tipo: 'PROCEDIMENTO', status: 'FINALIZADO' },
    });
  });

  it('atendimento cujo agendamento não aparece vira item próprio, datado pelo início ou criação', async () => {
    const { service } = setup({
      atendimentos: [
        atendimento(AT_1, { agendamentoId: AG_1, iniciadoEm: new Date('2026-05-01T09:00:00Z') }),
        atendimento(AT_2, { createdAt: new Date('2026-04-01T09:00:00Z') }),
      ],
    });

    const { data } = await service.listar(PACIENTE);

    expect(data.map((i) => [i.id, i.data])).toEqual([
      [AT_1, '2026-05-01T09:00:00.000Z'],
      [AT_2, '2026-04-01T09:00:00.000Z'],
    ]);
  });

  it('profissional excluído fica sem nome', async () => {
    const { service } = setup({
      agendamentos: [agendamento(AG_1, '2026-06-22T14:00:00Z', { profissionalId: PACIENTE })],
    });
    const { data } = await service.listar(PACIENTE);
    expect(data[0]?.profissional).toBeNull();
  });

  it('sem restrição: busca tudo do paciente', async () => {
    const { service, tx, vinculados } = setup();
    await expect(service.listar(PACIENTE)).resolves.toEqual({ data: [] });
    expect(tx.agendamento.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { pacienteId: PACIENTE, deletedAt: null } }),
    );
    expect(vinculados.doPaciente).toHaveBeenCalledWith(PACIENTE, null);
  });

  it('restrito: só os itens dos profissionais vinculados', async () => {
    const { service, tx, vinculados } = setup({ escopo: [PROF_A] });
    await service.listar(PACIENTE);
    expect(vinculados.garantir).toHaveBeenCalledWith(PACIENTE);
    expect(tx.agendamento.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { pacienteId: PACIENTE, deletedAt: null, profissionalId: { in: [PROF_A] } },
      }),
    );
    expect(vinculados.doPaciente).toHaveBeenCalledWith(PACIENTE, [PROF_A]);
  });

  it('restrito sem vínculo: não consulta a agenda', async () => {
    const { service, tx } = setup({ escopo: [] });
    await service.listar(PACIENTE);
    expect(tx.agendamento.findMany).not.toHaveBeenCalled();
  });

  it('paciente fora do escopo: 403', async () => {
    const { service, tx } = setup({ escopo: [PROF_A], vinculado: false });
    await expect(service.listar(PACIENTE)).rejects.toMatchObject({ status: 403 });
    expect(tx.agendamento.findMany).not.toHaveBeenCalled();
  });

  it('paciente inexistente ou id inválido: 404', async () => {
    const { service, vinculados } = setup({ paciente: null });
    await expect(service.listar(PACIENTE)).rejects.toMatchObject({ status: 404 });
    await expect(service.listar('nao-e-uuid')).rejects.toMatchObject({ status: 404 });
    expect(vinculados.garantir).not.toHaveBeenCalled();
  });
});

import type { TransactionHost } from '@nestjs-cls/transactional';
import type { PrismaAdapter } from '../../../common/prisma/prisma-transaction';
import type { ConsultaRelatorio } from '../../../common/relatorios/relatorio.types';
import { escopoFalso } from '../../../../test/utils/escopo-falso';
import type {
  AgendamentoRelatorio,
  DadosRelatorioAssistencialService,
  PacienteRelatorio,
  PacoteSaldoRelatorio,
} from '../../comercial-atendimento/relatorios/dados-relatorio-assistencial.service';
import type { ProfissionaisService } from '../../gestao-profissionais/profissionais/profissionais.service';
import type { PacientesVinculadosService } from '../pacientes-vinculados/pacientes-vinculados.service';
import { media, minutosEntre, RelatoriosAssistencial } from './relatorios-assistencial';

const consulta = (filtros: ConsultaRelatorio['filtros'] = {}): ConsultaRelatorio => ({
  periodo: { de: '2026-01-01', ate: '2026-12-31' },
  intervalo: { gte: new Date('2026-01-01T03:00:00Z'), lt: new Date('2027-01-01T03:00:00Z') },
  filtros,
});

const MIN = 60_000;
const base = new Date('2026-06-10T13:00:00Z');
const em = (minutos: number) => new Date(base.getTime() + minutos * MIN);

function agendamento(extra: Partial<AgendamentoRelatorio>): AgendamentoRelatorio {
  return {
    id: 'a',
    inicio: base,
    status: 'AGENDADO',
    profissionalId: 'p1',
    pacienteId: 'pac1',
    chegadaEm: null,
    entradaEm: null,
    finalizadoEm: null,
    ...extra,
  };
}

function paciente(extra: Partial<PacienteRelatorio>): PacienteRelatorio {
  return {
    id: 'pac1',
    nome: 'Paciente Um',
    telefone: null,
    cadastradoEm: base,
    origemClienteId: null,
    canalOrigem: null,
    ...extra,
  };
}

interface Mocks {
  checklists?: unknown[];
  atendimentos?: unknown[];
  agendamentos?: AgendamentoRelatorio[];
  pacotes?: PacoteSaldoRelatorio[];
  pacientes?: PacienteRelatorio[];
  ultimos?: { pacienteId: string; ultimoEm: Date }[];
  idsNoEscopo?: string[] | null;
  profissionaisRestritos?: readonly string[];
}

function criar(m: Mocks = {}) {
  const soroFindMany = jest.fn().mockResolvedValue(m.checklists ?? []);
  const atendFindMany = jest.fn().mockResolvedValue(m.atendimentos ?? []);
  const txHost = {
    tx: {
      soroterapiaChecklist: { findMany: soroFindMany },
      atendimento: { findMany: atendFindMany },
    },
  } as unknown as TransactionHost<PrismaAdapter>;
  const agendamentos = jest.fn().mockResolvedValue(m.agendamentos ?? []);
  const pacotes = jest.fn().mockResolvedValue(m.pacotes ?? []);
  const pacientesNovos = jest.fn().mockResolvedValue(m.pacientes ?? []);
  const dados = {
    agendamentos,
    pacotes,
    pacientesNovos,
    pacientes: jest
      .fn()
      .mockImplementation(
        async (ids: string[]) =>
          new Map((m.pacientes ?? []).filter((p) => ids.includes(p.id)).map((p) => [p.id, p])),
      ),
    nomesOrigens: jest.fn().mockResolvedValue(new Map([['o1', 'Instagram']])),
  } as unknown as DadosRelatorioAssistencialService;
  const vinculados = {
    idsNoEscopo: jest.fn().mockResolvedValue(m.idsNoEscopo ?? null),
    ultimosAtendimentos: jest.fn().mockResolvedValue(m.ultimos ?? []),
  } as unknown as PacientesVinculadosService;
  const profissionais = {
    nomesPorIds: jest
      .fn()
      .mockImplementation(
        async (ids: string[]) =>
          new Map(ids.map((id) => [id, id === 'p1' ? 'Dra. Um' : 'Dr. Dois'])),
      ),
  } as unknown as ProfissionaisService;
  const service = new RelatoriosAssistencial(
    txHost,
    escopoFalso(m.profissionaisRestritos),
    vinculados,
    dados,
    profissionais,
  );
  return {
    service,
    soroFindMany,
    atendFindMany,
    agendamentos,
    pacotes,
    pacientesNovos,
    vinculados,
  };
}

describe('média e minutos', () => {
  it('média com 1 casa e nula sem valores', () => {
    expect(media([10, 20, 25])).toBe(18.3);
    expect(media([])).toBeNull();
  });

  it('minutos entre instantes, sem valor negativo', () => {
    expect(minutosEntre(em(0), em(45))).toBe(45);
    expect(minutosEntre(em(45), em(0))).toBe(0);
  });
});

describe('RelatoriosAssistencial', () => {
  it('declara ASS-01, 02 e 04 a 08 (ASS-03 não existe) com ordenação padrão válida', () => {
    const { service } = criar();
    expect(service.relatorios.map((r) => r.id)).toEqual([
      'ASS-01',
      'ASS-02',
      'ASS-04',
      'ASS-05',
      'ASS-06',
      'ASS-07',
      'ASS-08',
    ]);
    for (const r of service.relatorios) {
      const ordenaveis = r.colunas.filter((c) => c.ordenavel).map((c) => c.key);
      if (ordenaveis.length > 0) {
        const campo = r.ordenacaoPadrao?.split(':')[0] ?? '';
        expect(ordenaveis).toContain(campo);
      }
    }
  });

  describe('ASS-01: saldo de pacotes', () => {
    const pacote = (extra: Partial<PacoteSaldoRelatorio>): PacoteSaldoRelatorio => ({
      pacienteId: 'pac1',
      paciente: 'Paciente Um',
      pacote: 'Pacote A',
      sessoes: 10,
      usadas: 4,
      saldo: 6,
      vencimento: null,
      profissionalId: 'p1',
      profissional: 'Dra. Um',
      situacao: 'ATIVO',
      ...extra,
    });

    it('lista os pacotes com o saldo e filtra pela situação', async () => {
      const { service, pacotes } = criar({
        pacotes: [pacote({}), pacote({ pacote: 'Pacote B', situacao: 'FINALIZADO', saldo: 0 })],
        idsNoEscopo: ['pac1'],
      });

      expect(await service.linhasSaldoPacotes(consulta())).toHaveLength(2);
      const finalizados = await service.linhasSaldoPacotes(consulta({ situacao: 'FINALIZADO' }));

      expect(finalizados.map((l) => l.pacote)).toEqual(['Pacote B']);
      expect(pacotes).toHaveBeenLastCalledWith(expect.anything(), {
        profissionalId: undefined,
        pacienteIds: ['pac1'],
      });
    });

    it('perfil restrito: profissional de fora do escopo dá 403', async () => {
      const { service } = criar({ profissionaisRestritos: ['p1'] });
      await expect(service.linhasSaldoPacotes(consulta({ profissionalId: 'p9' }))).rejects.toThrow(
        'Sem permissão',
      );
    });
  });

  describe('ASS-02: aplicações por protocolo', () => {
    it('conta por status e calcula a duração média só das finalizadas', async () => {
      const { service, soroFindMany } = criar({
        checklists: [
          {
            protocoloNome: 'Imunidade',
            status: 'FINALIZADO',
            iniciadoEm: em(0),
            finalizadoEm: em(60),
          },
          {
            protocoloNome: 'Imunidade',
            status: 'FINALIZADO',
            iniciadoEm: em(0),
            finalizadoEm: em(90),
          },
          {
            protocoloNome: 'Imunidade',
            status: 'SUSPENSO',
            iniciadoEm: em(0),
            finalizadoEm: em(10),
          },
          {
            protocoloNome: 'Imunidade',
            status: 'EM_ANDAMENTO',
            iniciadoEm: em(0),
            finalizadoEm: null,
          },
          { protocoloNome: ' ', status: 'EM_ANDAMENTO', iniciadoEm: em(0), finalizadoEm: null },
        ],
      });

      const linhas = await service.linhasAplicacoes(consulta());

      expect(linhas).toEqual([
        {
          protocolo: 'Imunidade',
          aplicacoes: 4,
          finalizadas: 2,
          suspensas: 1,
          emAndamento: 1,
          duracaoMedia: 75,
        },
        {
          protocolo: 'Sem protocolo',
          aplicacoes: 1,
          finalizadas: 0,
          suspensas: 0,
          emAndamento: 1,
          duracaoMedia: null,
        },
      ]);
      expect(soroFindMany.mock.calls[0]?.[0].where.profissionalId).toBeUndefined();
    });

    it('perfil restrito consulta só os profissionais vinculados', async () => {
      const { service, soroFindMany } = criar({ profissionaisRestritos: ['p1'] });
      await service.linhasAplicacoes(consulta());
      expect(soroFindMany.mock.calls[0]?.[0].where.profissionalId).toEqual({ in: ['p1'] });
    });
  });

  describe('ASS-04: tempo médio de consulta', () => {
    it('agrupa por profissional com média, menor e maior', async () => {
      const { service } = criar({
        atendimentos: [
          { profissionalId: 'p1', iniciadoEm: em(0), finalizadoEm: em(30) },
          { profissionalId: 'p1', iniciadoEm: em(0), finalizadoEm: em(50) },
          { profissionalId: 'p2', iniciadoEm: em(0), finalizadoEm: em(20) },
        ],
      });

      const linhas = await service.linhasTempoConsulta(consulta());

      expect(linhas).toEqual([
        {
          profissional: 'Dra. Um',
          atendimentos: 2,
          tempoMedio: 40,
          tempoMinimo: 30,
          tempoMaximo: 50,
        },
        {
          profissional: 'Dr. Dois',
          atendimentos: 1,
          tempoMedio: 20,
          tempoMinimo: 20,
          tempoMaximo: 20,
        },
      ]);
    });

    it('sem atendimentos, não chama a busca de nomes e devolve vazio', async () => {
      const { service } = criar();
      expect(await service.linhasTempoConsulta(consulta())).toEqual([]);
    });
  });

  describe('ASS-05: no-show', () => {
    const agendamentos = [
      agendamento({ id: '1', status: 'ATENDIDO' }),
      agendamento({ id: '2', status: 'CHECK_IN' }),
      agendamento({ id: '3', status: 'FALTOU' }),
      agendamento({ id: '4', status: 'FALTOU', profissionalId: 'p2', pacienteId: 'pac2' }),
      agendamento({ id: '5', status: 'CANCELADO' }),
      agendamento({ id: '6', status: 'REAGENDAR' }),
      agendamento({ id: '7', status: 'AGENDADO', inicio: em(24 * 60) }),
    ];

    it('geral: agendou, compareceu, faltou, cancelou e reagendou, com a taxa de falta', async () => {
      const { service } = criar({ agendamentos });

      expect(await service.linhasNoShow(consulta())).toEqual([
        {
          grupo: 'Geral',
          agendados: 7,
          compareceram: 2,
          faltaram: 2,
          cancelaram: 1,
          reagendar: 1,
          // 2 faltas ÷ (7 agendados − 1 cancelado)
          taxaFalta: 33.3,
        },
      ]);
    });

    it('por profissional, por dia, por origem e por paciente', async () => {
      const pacientes = [
        paciente({ id: 'pac1', nome: 'Paciente Um', origemClienteId: 'o1' }),
        paciente({ id: 'pac2', nome: 'Paciente Dois' }),
      ];
      const { service } = criar({ agendamentos, pacientes });

      const porProfissional = await service.linhasNoShow(consulta({ agrupar: 'profissional' }));
      expect(porProfissional.map((l) => [l.grupo, l.agendados, l.faltaram])).toEqual([
        ['Dra. Um', 6, 1],
        ['Dr. Dois', 1, 1],
      ]);

      const porDia = await service.linhasNoShow(consulta({ agrupar: 'dia' }));
      expect(porDia.map((l) => [l.grupo, l.agendados])).toEqual([
        ['2026-06-10', 6],
        ['2026-06-11', 1],
      ]);

      const porOrigem = await service.linhasNoShow(consulta({ agrupar: 'origem' }));
      expect(porOrigem.map((l) => [l.grupo, l.agendados])).toEqual([
        ['Instagram', 6],
        ['Sem origem', 1],
      ]);

      const porPaciente = await service.linhasNoShow(consulta({ agrupar: 'paciente' }));
      expect(porPaciente.map((l) => [l.grupo, l.faltaram])).toEqual([
        ['Paciente Um', 1],
        ['Paciente Dois', 1],
      ]);
    });

    it('sem agendamentos, nada a mostrar; taxa 0 quando só há cancelados', async () => {
      expect(await criar().service.linhasNoShow(consulta())).toEqual([]);
      const { service } = criar({ agendamentos: [agendamento({ status: 'CANCELADO' })] });
      expect((await service.linhasNoShow(consulta()))[0]?.taxaFalta).toBe(0);
    });
  });

  describe('ASS-06: tempos de espera e atendimento', () => {
    it('espera, atraso e duração por profissional, só de quem entrou no consultório', async () => {
      const { service } = criar({
        agendamentos: [
          // chegou 10 min antes, entrou 20 min depois do horário, durou 30
          agendamento({
            chegadaEm: em(-10),
            entradaEm: em(20),
            finalizadoEm: em(50),
            status: 'ATENDIDO',
          }),
          // chegou no horário, entrou 10 min depois, ainda em atendimento
          agendamento({ chegadaEm: em(0), entradaEm: em(10), status: 'EM_ATENDIMENTO' }),
          // entrou antes do horário: atraso 0
          agendamento({
            chegadaEm: em(-30),
            entradaEm: em(-5),
            finalizadoEm: em(25),
            status: 'ATENDIDO',
          }),
          // não entrou: fora
          agendamento({ chegadaEm: em(0), status: 'AGUARDANDO' }),
        ],
      });

      const [linha] = await service.linhasTemposAtendimento(consulta());

      expect(linha).toEqual({
        profissional: 'Dra. Um',
        atendimentos: 3,
        esperaMedia: 21.7, // (30 + 10 + 25) ÷ 3
        esperaMaxima: 30,
        atrasoMedio: 10, // (20 + 10 + 0) ÷ 3
        duracaoMedia: 30, // (30 + 30) ÷ 2
      });
    });
  });

  describe('ASS-07: pacientes sem retorno', () => {
    const agora = new Date('2026-09-01T12:00:00Z');

    it('lista quem tem o último atendimento há mais de 90 dias (padrão)', async () => {
      const ultimoEm = new Date('2026-05-01T12:00:00Z');
      const { service, vinculados } = criar({
        ultimos: [{ pacienteId: 'pac1', ultimoEm }],
        pacientes: [paciente({ telefone: '11900000000' })],
      });

      const linhas = await service.linhasSemRetorno(consulta(), agora);

      expect(linhas).toEqual([
        {
          paciente: 'Paciente Um',
          telefone: '11900000000',
          ultimoAtendimento: ultimoEm,
          diasSemRetorno: 123,
        },
      ]);
      expect(vinculados.ultimosAtendimentos).toHaveBeenCalledWith({
        gte: consulta().intervalo.gte,
        lt: new Date(agora.getTime() - 90 * 86_400_000),
      });
    });

    it('janela vazia (limite anterior ao início do período) não consulta', async () => {
      const { service, vinculados } = criar();
      const recente = consulta({ dias: '180' });
      const linhas = await service.linhasSemRetorno(
        {
          ...recente,
          intervalo: {
            gte: new Date('2026-08-01T00:00:00Z'),
            lt: new Date('2026-09-02T00:00:00Z'),
          },
        },
        agora,
      );
      expect(linhas).toEqual([]);
      expect(vinculados.ultimosAtendimentos).not.toHaveBeenCalled();
    });

    it('ignora paciente excluído (sem cadastro)', async () => {
      const { service } = criar({
        ultimos: [{ pacienteId: 'sumiu', ultimoEm: new Date('2026-01-10T12:00:00Z') }],
      });
      expect(await service.linhasSemRetorno(consulta(), agora)).toEqual([]);
    });
  });

  describe('ASS-08: pacientes novos', () => {
    it('traz origem e canal, com os padrões "Sem origem" e "Sem canal"', async () => {
      const { service, pacientesNovos } = criar({
        pacientes: [
          paciente({ origemClienteId: 'o1', canalOrigem: 'WHATSAPP' }),
          paciente({ id: 'pac2', nome: 'Paciente Dois' }),
        ],
        idsNoEscopo: ['pac1', 'pac2'],
      });

      const linhas = await service.linhasPacientesNovos(consulta());

      expect(linhas.map((l) => [l.paciente, l.origem, l.canal])).toEqual([
        ['Paciente Um', 'Instagram', 'WhatsApp'],
        ['Paciente Dois', 'Sem origem', 'Sem canal'],
      ]);
      expect(pacientesNovos).toHaveBeenCalledWith(expect.anything(), ['pac1', 'pac2']);
    });
  });
});

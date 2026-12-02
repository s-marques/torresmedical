import {
  montarAtendimentosLegado,
  textoDaReceitaLegado,
  type AgendamentoLegado,
  type EvolucaoLegado,
  type ReceitaLegado,
} from './atendimento-legado';

const agendamento = (
  idLegado: string,
  extra: Partial<AgendamentoLegado> = {},
): AgendamentoLegado => ({
  idLegado,
  pacienteId: 'paciente-a',
  profissionalId: 'prof-a',
  dataHora: '2026-07-08 08:00:00',
  ...extra,
});

const evolucao = (idLegado: string, extra: Partial<EvolucaoLegado> = {}): EvolucaoLegado => ({
  idLegado,
  agendamentoIdLegado: '105',
  tipo: 'evolucao',
  descricao: '  Texto da evolução  ',
  createdAt: '2026-06-24 09:11:21.946261',
  ...extra,
});

const receita = (idLegado: string, extra: Partial<ReceitaLegado> = {}): ReceitaLegado => ({
  idLegado,
  pacienteId: 'paciente-a',
  profissionalId: 'prof-a',
  tipo: 'branca',
  medicamentos: [{ descricao: 'Item 1' }, { descricao: 'Item 2' }],
  observacoes: null,
  validadeDias: 30,
  createdAt: '2026-06-24 09:15:45.054647',
  ...extra,
});

describe('montarAtendimentosLegado', () => {
  it('cria 1 atendimento FINALIZADO e não assinado por agendamento, com a data do agendamento', () => {
    const { atendimentos, recusados } = montarAtendimentosLegado({
      agendamentos: [agendamento('105')],
      evolucoes: [evolucao('3'), evolucao('4', { createdAt: '2026-06-24 09:30:00' })],
      receitas: [],
    });

    expect(recusados).toEqual([]);
    expect(atendimentos).toHaveLength(1);
    expect(atendimentos[0]).toMatchObject({
      agendamentoIdLegado: '105',
      pacienteId: 'paciente-a',
      profissionalId: 'prof-a',
      status: 'FINALIZADO',
      assinadoEm: null,
    });
    // 08:00 em São Paulo (-03:00) = 11:00 UTC; o created_at da evolução fica como no legado.
    expect(atendimentos[0]?.createdAt.toISOString()).toBe('2026-07-08T11:00:00.000Z');
    expect(atendimentos[0]?.finalizadoEm).toEqual(atendimentos[0]?.createdAt);
    expect(atendimentos[0]?.evolucoes.map((e) => e.createdAt.toISOString())).toEqual([
      '2026-06-24T12:11:21.946Z',
      '2026-06-24T12:30:00.000Z',
    ]);
    expect(atendimentos[0]?.evolucoes[0]?.texto).toBe('Texto da evolução');
  });

  it('migra a evolução de agendamento cancelado e mapeia o tipo prescricao', () => {
    const { atendimentos } = montarAtendimentosLegado({
      agendamentos: [agendamento('1221', { profissionalId: 'prof-b' })],
      evolucoes: [evolucao('41', { agendamentoIdLegado: '1221', tipo: 'prescricao' })],
      receitas: [],
    });
    expect(atendimentos[0]?.evolucoes[0]?.tipo).toBe('PRESCRICAO');
  });

  it('junta os itens da receita em texto, branca vira não controlada e a data original é mantida', () => {
    const { atendimentos, recusados } = montarAtendimentosLegado({
      agendamentos: [agendamento('105')],
      evolucoes: [evolucao('3')],
      receitas: [receita('1')],
    });

    expect(recusados).toEqual([]);
    expect(atendimentos[0]?.receitas).toEqual([
      {
        idLegado: '1',
        tipo: 'PRESCRICAO',
        controlada: false,
        validadeDias: 30,
        texto: 'Item 1\n\nItem 2',
        observacoes: null,
        createdAt: new Date('2026-06-24T12:15:45.055Z'),
      },
    ]);
  });

  it('liga a receita ao atendimento do mesmo paciente e profissional com a evolução mais próxima', () => {
    const { atendimentos } = montarAtendimentosLegado({
      agendamentos: [
        agendamento('10'),
        agendamento('11', { dataHora: '2026-09-01 10:00:00' }),
        agendamento('12', { pacienteId: 'paciente-b' }),
      ],
      evolucoes: [
        evolucao('1', { agendamentoIdLegado: '10', createdAt: '2026-06-01 10:00:00' }),
        evolucao('2', { agendamentoIdLegado: '11', createdAt: '2026-09-01 10:00:00' }),
        evolucao('3', { agendamentoIdLegado: '12', createdAt: '2026-09-02 10:00:00' }),
      ],
      receitas: [receita('9', { createdAt: '2026-09-02 10:05:00' })],
    });

    const porAgendamento = Object.fromEntries(
      atendimentos.map((a) => [a.agendamentoIdLegado, a.receitas.length]),
    );
    expect(porAgendamento).toEqual({ '10': 0, '11': 1, '12': 0 });
  });

  it('no empate de distância fica com o menor id de agendamento', () => {
    const { atendimentos } = montarAtendimentosLegado({
      agendamentos: [agendamento('20'), agendamento('10')],
      evolucoes: [
        evolucao('1', { agendamentoIdLegado: '20', createdAt: '2026-06-01 10:00:00' }),
        evolucao('2', { agendamentoIdLegado: '10', createdAt: '2026-06-01 10:00:00' }),
      ],
      receitas: [receita('9', { createdAt: '2026-06-01 10:30:00' })],
    });
    expect(atendimentos.find((a) => a.receitas.length)?.agendamentoIdLegado).toBe('10');
  });

  it('recusa com motivo o que não dá para migrar, sem inventar dado', () => {
    const { atendimentos, recusados } = montarAtendimentosLegado({
      agendamentos: [agendamento('105')],
      evolucoes: [
        evolucao('1', { agendamentoIdLegado: null }),
        evolucao('2', { agendamentoIdLegado: '999' }),
        evolucao('3', { descricao: '   ' }),
        evolucao('4', { tipo: 'outro' }),
      ],
      receitas: [
        receita('1', { medicamentos: [] }),
        receita('2', { tipo: 'amarela' }),
        receita('3', { pacienteId: 'paciente-x' }),
      ],
    });

    expect(atendimentos).toEqual([]);
    expect(recusados).toEqual([
      { origem: 'evolucoes_atendimento', idLegado: '1', motivo: 'EVOLUCAO_SEM_AGENDAMENTO' },
      { origem: 'evolucoes_atendimento', idLegado: '2', motivo: 'AGENDAMENTO_NAO_ENCONTRADO' },
      { origem: 'evolucoes_atendimento', idLegado: '3', motivo: 'EVOLUCAO_SEM_TEXTO' },
      { origem: 'evolucoes_atendimento', idLegado: '4', motivo: 'EVOLUCAO_TIPO_DESCONHECIDO' },
      { origem: 'receitas', idLegado: '1', motivo: 'RECEITA_SEM_TEXTO' },
      { origem: 'receitas', idLegado: '2', motivo: 'RECEITA_TIPO_DESCONHECIDO' },
      { origem: 'receitas', idLegado: '3', motivo: 'RECEITA_SEM_ATENDIMENTO' },
    ]);
  });

  it('usa 30 dias e observação nula quando a receita não informa', () => {
    const { atendimentos } = montarAtendimentosLegado({
      agendamentos: [agendamento('105')],
      evolucoes: [evolucao('3')],
      receitas: [receita('1', { validadeDias: null, observacoes: '  Obs  ', tipo: null })],
    });
    expect(atendimentos[0]?.receitas[0]).toMatchObject({ validadeDias: 30, observacoes: 'Obs' });
  });
});

describe('textoDaReceitaLegado', () => {
  it('ignora itens vazios e formatos inesperados', () => {
    expect(textoDaReceitaLegado([{ descricao: ' A ' }, { descricao: '' }, null, { x: 1 }])).toBe(
      'A',
    );
    expect(textoDaReceitaLegado('texto')).toBeNull();
    expect(textoDaReceitaLegado([])).toBeNull();
  });
});

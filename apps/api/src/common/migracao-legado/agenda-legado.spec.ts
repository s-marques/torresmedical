import {
  MOTIVOS_RECUSA_AGENDA,
  classificarConfirmacaoLegado,
  codigoFalhaEnvioLegado,
  horaLegado,
  montarAgendamentoLegado,
  montarBloqueioLegado,
  montarCancelamentoLegado,
  montarHorarioLegado,
  montarPacoteItemLegado,
  montarPacoteLegado,
  montarTipoAgendamentoLegado,
  nomeTipoAgendamentoLegado,
  type AgendamentoLegadoLinha,
  type BloqueioLegadoLinha,
  type ConfirmacaoLegadoLinha,
  type HorarioLegadoLinha,
} from './agenda-legado';

/** Dados fictícios (CLAUDE.md, seção 6): nada vem do banco do legado. */
const AGENDAMENTO: AgendamentoLegadoLinha = {
  id: 1,
  cliente_id: 10,
  profissional_id: 20,
  data_hora: '2026-07-10 09:00:00',
  duracao: 60,
  status: 'realizado',
  tipo: 'consulta',
  observacoes: '  ',
  valor: '250.00',
  confirmado: 'confirmado',
  data_confirmacao: '2026-07-09 18:30:00',
  cancelado_em: null,
  motivo_cancelamento: null,
  recorrencia_id: null,
  pacote_id: null,
  produto_id: null,
  convenio_id: 13,
  created_at: '2026-07-01 08:00:00',
  updated_at: '2026-07-10 10:00:00',
};

const HORARIO: HorarioLegadoLinha = {
  id: 1,
  profissional_id: 20,
  dia_semana: 1,
  hora_inicio: '08:00:00',
  hora_fim: '18:00:00',
  intervalo_inicio: '12:00:00',
  intervalo_fim: null,
  ativo: true,
  created_at: null,
};

const BLOQUEIO: BloqueioLegadoLinha = {
  id: 1,
  profissional_id: 20,
  data_inicio: '2026-07-20 00:00:00',
  data_fim: '2026-07-24 23:59:00',
  motivo: 'Férias',
  recorrente: false,
  created_at: null,
};

function confirmacao(parcial: Partial<ConfirmacaoLegadoLinha>): ConfirmacaoLegadoLinha {
  return {
    id: 1,
    agendamento_id: 1,
    canal: 'whatsapp',
    status: 'enviado',
    mensagem: 'msg_confirmacao_1_enviada',
    respondido_em: null,
    created_at: '2026-07-09 09:00:00',
    ...parcial,
  };
}

describe('agenda-legado (#178)', () => {
  it('nome do tipo: espaços, vazio e "Reunião Online" → "Reunião" (#287)', () => {
    expect(nomeTipoAgendamentoLegado(' consulta ')).toBe('consulta');
    expect(nomeTipoAgendamentoLegado('Reunião Online')).toBe('Reunião');
    expect(nomeTipoAgendamentoLegado('REUNIAO ONLINE')).toBe('Reunião');
    expect(nomeTipoAgendamentoLegado(null)).toBeNull();
  });

  it('tipo de agendamento: flags, duração padrão e sem nome', () => {
    const base = {
      id: 1,
      nome: 'Marketing',
      permite_procedimento: true,
      cor: '#ce7892',
      duracao_padrao: null,
      ativo: null,
      permite_pacote: null,
      is_soroterapia: true,
      created_at: null,
    };
    expect(montarTipoAgendamentoLegado(base)?.dados).toEqual({
      nome: 'Marketing',
      cor: '#ce7892',
      duracaoMinutos: 30,
      permiteProcedimento: true,
      permitePacote: false,
      soroterapia: true,
      ativo: true,
    });
    expect(montarTipoAgendamentoLegado({ ...base, nome: '' })).toBeNull();
  });

  it('horário semanal em HH:MM; dia ou intervalo inválido não migra', () => {
    expect(horaLegado('07:30:00')).toBe('07:30');
    expect(horaLegado(null)).toBeNull();
    expect(montarHorarioLegado(HORARIO)).toEqual({
      tipo: 'SEMANAL',
      diaSemana: 1,
      data: null,
      inicio: '08:00',
      fim: '18:00',
      almocoInicio: '12:00',
      almocoFim: null,
    });
    expect(montarHorarioLegado({ ...HORARIO, dia_semana: 7 })).toBeNull();
    expect(montarHorarioLegado({ ...HORARIO, hora_fim: '08:00:00' })).toBeNull();
  });

  it('bloqueio 00:00–23:59 vira período de dias inteiros com o motivo do novo', () => {
    expect(montarBloqueioLegado(BLOQUEIO)).toEqual({
      dados: {
        dataInicio: new Date('2026-07-20T00:00:00.000Z'),
        dataFim: new Date('2026-07-24T00:00:00.000Z'),
        tipo: 'DIA_INTEIRO',
        horaInicio: null,
        horaFim: null,
        motivo: 'FERIAS',
      },
      avisos: [],
    });
  });

  it('bloqueio com hora no mesmo dia vira horário específico; motivo livre vira Outro', () => {
    const bloqueio = montarBloqueioLegado({
      ...BLOQUEIO,
      data_inicio: '2026-06-27 09:00:00',
      data_fim: '2026-06-27 18:00:00',
      motivo: 'Curso de inglês',
      recorrente: true,
    });
    expect(bloqueio.dados).toMatchObject({
      tipo: 'HORARIO',
      horaInicio: '09:00',
      horaFim: '18:00',
      motivo: 'OUTRO',
      dataFim: new Date('2026-06-27T00:00:00.000Z'),
    });
    expect(bloqueio.avisos).toEqual([
      'MOTIVO_DESCONHECIDO_VIROU_OUTRO',
      'BLOQUEIO_RECORRENTE_MIGRADO_SEM_REPETICAO',
    ]);
    expect(montarBloqueioLegado({ ...BLOQUEIO, motivo: 'congresso / curso' }).dados.motivo).toBe(
      'CONGRESSO_CURSO',
    );
    expect(montarBloqueioLegado({ ...BLOQUEIO, motivo: null }).avisos).toEqual([]);
  });

  it('pacote: sessões, datas e status (só o cancelado é gravado)', () => {
    const linha = {
      id: 1,
      cliente_id: 10,
      profissional_id: null,
      nome: '10 sessões',
      descricao: null,
      quantidade_total: 10,
      quantidade_usada: 1,
      valor_total: '900.00',
      data_inicio: '2026-07-01',
      data_vencimento: null,
      status: 'ativo',
      observacoes: null,
      created_at: null,
      updated_at: null,
    };
    expect(montarPacoteLegado(linha)).toEqual({
      nome: '10 sessões',
      descricao: null,
      valorTotal: 900,
      dataInicio: new Date('2026-07-01T00:00:00.000Z'),
      dataVencimento: null,
      observacoes: null,
      sessoesTotal: 10,
      sessoesUsadas: 1,
      status: 'ATIVO',
    });
    expect(montarPacoteLegado({ ...linha, status: 'Cancelado' })?.status).toBe('CANCELADO');
    expect(montarPacoteLegado({ ...linha, nome: null })).toBeNull();
    expect(
      montarPacoteItemLegado(
        {
          id: 1,
          pacote_id: 1,
          produto_id: 5,
          nome: null,
          quantidade_total: 10,
          valor_unitario: null,
        },
        0,
      ),
    ).toEqual({ descricao: 'Item', quantidade: 10, valorUnitario: 0, posicao: 0 });
  });

  it('agendamento: realizado → ATENDIDO, confirmação separada e hora de São Paulo', () => {
    const montado = montarAgendamentoLegado(AGENDAMENTO);
    expect(montado).toEqual({
      nomeTipo: 'consulta',
      cancelado: false,
      dados: {
        inicio: new Date('2026-07-10T12:00:00.000Z'),
        duracaoMinutos: 60,
        valor: 250,
        observacoes: null,
        status: 'ATENDIDO',
        confirmacao: 'CONFIRMADO',
        confirmadoEm: new Date('2026-07-09T21:30:00.000Z'),
        convenio: true,
        origem: 'RECEPCAO',
        createdAt: new Date('2026-07-01T11:00:00.000Z'),
        updatedAt: new Date('2026-07-10T13:00:00.000Z'),
      },
    });
  });

  it('agendamento: confirmação desconhecida vira pendente; data antiga e status sem de-para são recusados', () => {
    const pendente = montarAgendamentoLegado({
      ...AGENDAMENTO,
      confirmado: null,
      status: 'cancelado',
      duracao: null,
      convenio_id: null,
    });
    expect(pendente).toMatchObject({
      cancelado: true,
      dados: { confirmacao: 'PENDENTE', duracaoMinutos: 30, convenio: false, status: 'CANCELADO' },
    });
    expect(
      montarAgendamentoLegado({ ...AGENDAMENTO, data_hora: '1968-12-28 15:00:00' }),
    ).toMatchObject({ dados: { inicio: new Date('1968-12-28T18:00:00.000Z') } });
    expect(montarAgendamentoLegado({ ...AGENDAMENTO, status: 'perdido' })).toEqual({
      recusa: MOTIVOS_RECUSA_AGENDA.statusDesconhecido,
    });
  });

  it('cancelamento: cancelado_em ou, na falta, a última alteração', () => {
    expect(
      montarCancelamentoLegado({
        ...AGENDAMENTO,
        cancelado_em: '2026-07-05 14:00:00',
        motivo_cancelamento: ' Paciente viajou ',
      }),
    ).toEqual({
      canceladoEm: new Date('2026-07-05T17:00:00.000Z'),
      observacao: 'Paciente viajou',
    });
    expect(montarCancelamentoLegado(AGENDAMENTO).canceladoEm).toEqual(
      new Date('2026-07-10T13:00:00.000Z'),
    );
    expect(
      montarCancelamentoLegado({ ...AGENDAMENTO, updated_at: null, created_at: null }).canceladoEm,
    ).toEqual(new Date('2026-07-10T12:00:00.000Z'));
  });

  it('falha de envio vira código, sem o texto do provedor (que traz o telefone)', () => {
    expect(
      codigoFalhaEnvioLegado(
        "msg_confirmacao_1_enviada: {'error': 'no LID found for 5500000000000@s.whatsapp.net'}",
      ),
    ).toBe('SEM_WHATSAPP');
    expect(codigoFalhaEnvioLegado("x: {'error': 'ReadTimeout: '}")).toBe('TEMPO_ESGOTADO');
    expect(codigoFalhaEnvioLegado("x: {'error': 'ConnectError: [SSL]'}")).toBe('FALHA_DE_CONEXAO');
    expect(codigoFalhaEnvioLegado("x: {'error': 'JSONDecodeError'}")).toBe(
      'RESPOSTA_INVALIDA_DO_PROVEDOR',
    );
    expect(codigoFalhaEnvioLegado("x: {'error': 'server returned error 500'}")).toBe(
      'ERRO_DO_PROVEDOR',
    );
    expect(codigoFalhaEnvioLegado(null)).toBe('FALHA_NO_LEGADO');
  });

  it('confirmação: envio pela etapa do prefixo, falha com código e resposta com canal', () => {
    expect(classificarConfirmacaoLegado(confirmacao({}))).toEqual({
      destino: 'envio',
      etapa: 'MSG1',
      status: 'ENVIADO',
      erro: null,
      manual: false,
      createdAt: new Date('2026-07-09T12:00:00.000Z'),
    });
    expect(
      classificarConfirmacaoLegado(
        confirmacao({
          status: 'falha_canal',
          mensagem: "lembrete_nao_confirmou_enviado: {'error': 'ReadTimeout: '}",
        }),
      ),
    ).toMatchObject({ etapa: 'LEMBRETE_NAO_CONFIRMOU', status: 'FALHA', erro: 'TEMPO_ESGOTADO' });
    expect(
      classificarConfirmacaoLegado(
        confirmacao({
          status: 'confirmado',
          canal: 'manual',
          mensagem: 'Confirmado pela agenda',
          respondido_em: '2026-07-09 10:00:00',
        }),
      ),
    ).toEqual({
      destino: 'resposta',
      tipo: 'CONFIRMOU',
      canal: 'MANUAL',
      respondidoEm: new Date('2026-07-09T13:00:00.000Z'),
      createdAt: new Date('2026-07-09T12:00:00.000Z'),
    });
    expect(
      classificarConfirmacaoLegado(confirmacao({ status: 'reagendar', mensagem: 'Paciente' })),
    ).toMatchObject({ tipo: 'REAGENDAR', canal: 'WHATSAPP', respondidoEm: expect.any(Date) });
  });

  it('confirmação: status ou etapa sem de-para não é classificada', () => {
    expect(classificarConfirmacaoLegado(confirmacao({ mensagem: 'outra_coisa' }))).toBeNull();
    expect(classificarConfirmacaoLegado(confirmacao({ status: 'pendente' }))).toBeNull();
  });
});

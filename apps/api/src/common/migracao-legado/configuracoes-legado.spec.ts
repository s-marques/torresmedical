import {
  datasHorarioLegado,
  montarBypassAgenteLegado,
  montarDocumentoConhecimentoLegado,
  montarHorarioFuncionamentoLegado,
  montarInstrucaoExtraLegado,
  type BypassAgenteLegadoLinha,
  type DocumentoConhecimentoLegadoLinha,
  type HorarioFuncionamentoLegadoLinha,
} from './configuracoes-legado';

function horario(
  parcial: Partial<HorarioFuncionamentoLegadoLinha>,
): HorarioFuncionamentoLegadoLinha {
  return {
    id: 1,
    dia_semana: 1,
    hora_inicio_1: '08:00:00',
    hora_fim_1: '12:00:00',
    hora_inicio_2: null,
    hora_fim_2: null,
    ativo: true,
    created_at: null,
    updated_at: null,
    ...parcial,
  };
}

describe('montarHorarioFuncionamentoLegado', () => {
  it('um turno: abre e fecha nele, sem pausa', () => {
    expect(montarHorarioFuncionamentoLegado(horario({ dia_semana: 6 }))).toEqual({
      diaSemana: 6,
      dados: { diaSemana: 6, fechado: false, abre: '08:00', fecha: '12:00' },
      intervalos: [],
      avisos: [],
    });
  });

  it('dois turnos: o vão entre eles vira a pausa', () => {
    const resultado = montarHorarioFuncionamentoLegado(
      horario({ hora_inicio_2: '13:00:00', hora_fim_2: '18:00:00' }),
    );
    expect(resultado?.dados).toEqual({
      diaSemana: 1,
      fechado: false,
      abre: '08:00',
      fecha: '18:00',
    });
    expect(resultado?.intervalos).toEqual([{ inicio: '12:00', fim: '13:00', ordem: 0 }]);
  });

  it('turnos encostados: um expediente só, sem pausa', () => {
    const resultado = montarHorarioFuncionamentoLegado(
      horario({ hora_inicio_2: '12:00:00', hora_fim_2: '13:00:00' }),
    );
    expect(resultado?.dados.fecha).toBe('13:00');
    expect(resultado?.intervalos).toEqual([]);
    expect(resultado?.avisos).toEqual([]);
  });

  it('turnos sobrepostos: fecha no fim do segundo, com aviso', () => {
    const resultado = montarHorarioFuncionamentoLegado(
      horario({ hora_inicio_2: '11:00:00', hora_fim_2: '15:00:00' }),
    );
    expect(resultado?.dados.fecha).toBe('15:00');
    expect(resultado?.avisos).toEqual(['TURNOS_SOBREPOSTOS']);
  });

  it('segundo turno invertido ou incompleto é ignorado, com aviso', () => {
    expect(
      montarHorarioFuncionamentoLegado(
        horario({ hora_inicio_2: '18:00:00', hora_fim_2: '13:00:00' }),
      )?.avisos,
    ).toEqual(['SEGUNDO_TURNO_IGNORADO']);
    const incompleto = montarHorarioFuncionamentoLegado(horario({ hora_inicio_2: '13:00:00' }));
    expect(incompleto?.dados.fecha).toBe('12:00');
    expect(incompleto?.avisos).toEqual(['SEGUNDO_TURNO_INCOMPLETO']);
  });

  it('inativo vira dia fechado', () => {
    expect(montarHorarioFuncionamentoLegado(horario({ dia_semana: 0, ativo: false }))).toEqual({
      diaSemana: 0,
      dados: { diaSemana: 0, fechado: true, abre: null, fecha: null },
      intervalos: [],
      avisos: [],
    });
  });

  it('dia fora de 0–6 ou primeiro turno inválido: null', () => {
    expect(montarHorarioFuncionamentoLegado(horario({ dia_semana: 7 }))).toBeNull();
    expect(montarHorarioFuncionamentoLegado(horario({ hora_fim_1: '07:00:00' }))).toBeNull();
    expect(montarHorarioFuncionamentoLegado(horario({ hora_inicio_1: null }))).toBeNull();
  });

  it('datas originais em hora de São Paulo', () => {
    expect(
      datasHorarioLegado(horario({ created_at: '2026-06-01 09:00:00', updated_at: null })),
    ).toEqual({ createdAt: new Date('2026-06-01T12:00:00.000Z') });
  });
});

function documento(
  parcial: Partial<DocumentoConhecimentoLegadoLinha>,
): DocumentoConhecimentoLegadoLinha {
  return {
    id: 1,
    profissional_id: null,
    categoria: 'geral',
    titulo: 'Documento fictício',
    conteudo: 'Linha 1\n\nLinha 2',
    ativo: true,
    created_at: new Date('2026-06-01T12:00:00Z'),
    updated_at: new Date('2026-06-02T12:00:00Z'),
    ...parcial,
  };
}

describe('montarDocumentoConhecimentoLegado', () => {
  it('ativo entra indexado na última gravação, com as quebras de linha do conteúdo', () => {
    expect(montarDocumentoConhecimentoLegado(documento({}))).toEqual({
      ok: true,
      dados: {
        titulo: 'Documento fictício',
        categoria: 'Geral',
        conteudo: 'Linha 1\n\nLinha 2',
        indexadoEm: new Date('2026-06-02T12:00:00Z'),
        deletedAt: null,
        createdAt: new Date('2026-06-01T12:00:00Z'),
        updatedAt: new Date('2026-06-02T12:00:00Z'),
      },
      avisos: [],
    });
  });

  it.each([
    ['orientacao', 'Orientação'],
    ['Pós Procedimento', 'Pós-procedimento'],
    ['preparo_exame', 'Preparo de Exame'],
    ['faq', 'Pergunta Frequente'],
    ['convenio', 'Convênio'],
  ])('categoria %s vira %s', (codigo, rotulo) => {
    const resultado = montarDocumentoConhecimentoLegado(documento({ categoria: codigo }));
    expect(resultado.ok && resultado.dados.categoria).toBe(rotulo);
  });

  it('categoria desconhecida vira Geral, com aviso; vazia vira Geral sem aviso', () => {
    const desconhecida = montarDocumentoConhecimentoLegado(documento({ categoria: 'outra' }));
    expect(desconhecida.ok && desconhecida.dados.categoria).toBe('Geral');
    expect(desconhecida.ok && desconhecida.avisos).toEqual(['CATEGORIA_DESCONHECIDA']);
    const vazia = montarDocumentoConhecimentoLegado(documento({ categoria: null }));
    expect(vazia.ok && vazia.avisos).toEqual([]);
  });

  it('inativo entra excluído e sem indexação; aceita data em texto', () => {
    const resultado = montarDocumentoConhecimentoLegado(
      documento({ ativo: false, updated_at: null, created_at: '2026-06-01T12:00:00Z' }),
    );
    expect(resultado.ok && resultado.dados).toMatchObject({
      indexadoEm: null,
      deletedAt: new Date('2026-06-01T12:00:00Z'),
    });
  });

  it('sem título ou conteúdo: recusa', () => {
    expect(montarDocumentoConhecimentoLegado(documento({ titulo: ' ' }))).toEqual({
      ok: false,
      codigo: 'SEM_TITULO',
    });
    expect(montarDocumentoConhecimentoLegado(documento({ conteudo: null }))).toEqual({
      ok: false,
      codigo: 'SEM_CONTEUDO',
    });
  });
});

describe('montarInstrucaoExtraLegado', () => {
  const linha = {
    id: 2,
    titulo: '  Instrução  fictícia ',
    conteudo: 'Faça isto.\nDepois aquilo.',
    ativo: null,
    created_at: '2026-06-01 09:00:00',
    updated_at: null,
  };

  it('título aparado, descrição com quebras e datas originais', () => {
    expect(montarInstrucaoExtraLegado(linha)).toEqual({
      ok: true,
      titulo: 'Instrução fictícia',
      dados: {
        titulo: 'Instrução fictícia',
        descricao: 'Faça isto.\nDepois aquilo.',
        ativo: true,
        createdAt: new Date('2026-06-01T12:00:00.000Z'),
      },
    });
  });

  it('sem título ou conteúdo: recusa', () => {
    expect(montarInstrucaoExtraLegado({ ...linha, titulo: null })).toEqual({
      ok: false,
      codigo: 'SEM_TITULO',
    });
    expect(montarInstrucaoExtraLegado({ ...linha, conteudo: ' ' })).toEqual({
      ok: false,
      codigo: 'SEM_CONTEUDO',
    });
  });
});

describe('montarBypassAgenteLegado', () => {
  const linha: BypassAgenteLegadoLinha = {
    id: 1,
    telefone: '(65) 90000-0001',
    nome: 'Contato fictício',
    cargo: '',
    ativo: false,
    created_at: new Date('2026-06-01T12:00:00Z'),
    updated_at: null,
  };

  it('telefone com DDI, cargo vazio vira nulo e mantém o ativo', () => {
    expect(montarBypassAgenteLegado(linha)).toEqual({
      ok: true,
      telefone: '5565900000001',
      dados: {
        telefone: '5565900000001',
        nome: 'Contato fictício',
        cargo: null,
        ativo: false,
        createdAt: new Date('2026-06-01T12:00:00Z'),
      },
    });
  });

  it('telefone curto demais ou vazio: recusa', () => {
    expect(montarBypassAgenteLegado({ ...linha, telefone: '1234' })).toEqual({
      ok: false,
      codigo: 'TELEFONE_INVALIDO',
    });
    expect(montarBypassAgenteLegado({ ...linha, telefone: null })).toEqual({
      ok: false,
      codigo: 'TELEFONE_INVALIDO',
    });
  });
});

import {
  montarContratoSalaLegado,
  montarDiaContratoLegado,
  montarProtocoloLegado,
  type ContratoSalaLegadoCompleto,
  type ProtocoloLegadoLinha,
} from './gestao-profissionais-legado';

/** Dados fictícios (CLAUDE.md, seção 6): nada vem do banco do legado. */
const PROTOCOLO: ProtocoloLegadoLinha = {
  id: 1,
  nome: ' Protocolo Fictício ',
  conteudo: '  Aplicar semanalmente  ',
  tipo: 'procedimento',
  profissional_id: 20,
  ativo: false,
  categoria: 'Estética',
  sessoes: 4,
  valor_sessao: '150.50',
  valor_total: '0.00',
  total_semanas: 4,
  created_at: '2026-06-01 10:00:00',
};

const CONTRATO: ContratoSalaLegadoCompleto = {
  id: 1,
  sala_id: 3,
  profissional_id: null,
  cliente_id: 10,
  tipo_contrato: 'turno',
  valor: '290.00',
  dia_vencimento: null,
  data_inicio: '2026-05-11',
  data_fim: null,
  status: 'encerrado',
  observacoes: ' ',
  arquivo_contrato: 'arquivos/contrato.pdf',
  tipo_receita: 'permuta',
  especialidade: null,
  indice_reajuste: 'igpm',
  permite_indicacao: null,
  participa_eventos: true,
  data_encerramento: '2026-10-31',
  observacao_encerramento: ' Fim fictício ',
  quantidade_horas: null,
  quantidade_turnos: '3.00',
  created_at: new Date('2026-05-11T13:00:00.000Z'),
  updated_at: null,
};

describe('gestao-profissionais-legado (#178)', () => {
  it('protocolo: total calculado quando 0, conteúdo nas observações e ativo do legado (#289)', () => {
    expect(montarProtocoloLegado(PROTOCOLO)).toEqual({
      nome: 'Protocolo Fictício',
      avisos: [],
      dados: {
        nome: 'Protocolo Fictício',
        tipo: 'PROCEDIMENTO',
        categoria: 'Estética',
        totalSemanas: 4,
        sessoes: 4,
        valorSessao: 150.5,
        valorTotal: 602,
        ativo: false,
        observacoes: 'Aplicar semanalmente',
        createdAt: new Date('2026-06-01T13:00:00.000Z'),
      },
    });
  });

  it('protocolo: total informado é mantido; padrões e corte do conteúdo longo', () => {
    const protocolo = montarProtocoloLegado({
      ...PROTOCOLO,
      tipo: 'produto',
      categoria: null,
      sessoes: null,
      total_semanas: null,
      valor_total: '1049.92',
      conteudo: 'x'.repeat(2001),
    });
    expect(protocolo?.dados).toMatchObject({
      tipo: 'PRODUTO',
      categoria: 'Geral',
      sessoes: 1,
      totalSemanas: 1,
      valorTotal: 1049.92,
    });
    expect((protocolo?.dados.observacoes as string).length).toBe(2000);
    expect(protocolo?.avisos).toEqual(['CONTEUDO_CORTADO_EM_2000_CARACTERES']);
    expect(montarProtocoloLegado({ ...PROTOCOLO, nome: ' ' })).toBeNull();
  });

  it('contrato: regras da #312, locatário cliente, permuta e aviso do PDF', () => {
    expect(montarContratoSalaLegado(CONTRATO)).toEqual({
      locatarioTipo: 'CLIENTE',
      locatarioLegadoId: 10,
      avisos: ['PDF_DO_CONTRATO_NAO_MIGRADO'],
      dados: {
        modalidade: 'TURNO',
        locatarioTipo: 'CLIENTE',
        especialidade: null,
        valorUnitario: 290,
        quantidadeMensal: 3,
        permuta: true,
        tipoReceita: 'FIXO',
        diaVencimento: 10,
        indiceReajuste: 'IGPM',
        dataInicio: new Date('2026-05-11T00:00:00.000Z'),
        dataFim: null,
        permiteIndicacao: true,
        participaEventos: true,
        observacoes: null,
        status: 'ENCERRADO',
        encerradoEm: new Date('2026-10-31T00:00:00.000Z'),
        motivoEncerramento: 'Fim fictício',
        createdAt: new Date('2026-05-11T13:00:00.000Z'),
      },
    });
  });

  it('contrato com profissional e sem PDF; dia do contrato em HH:MM', () => {
    const contrato = montarContratoSalaLegado({
      ...CONTRATO,
      profissional_id: 20,
      arquivo_contrato: null,
      data_fim: '2027-05-10',
      updated_at: '2026-06-01T12:00:00.000Z',
    });
    expect(contrato).toMatchObject({
      locatarioTipo: 'PROFISSIONAL',
      locatarioLegadoId: 20,
      avisos: [],
      dados: {
        dataFim: new Date('2027-05-10T00:00:00.000Z'),
        updatedAt: new Date('2026-06-01T12:00:00.000Z'),
      },
    });
    expect(
      montarDiaContratoLegado({ dia_semana: 1, hora_inicio: '08:00:00', hora_fim: '12:00:00' }),
    ).toEqual({ diaSemana: 1, inicio: '08:00', fim: '12:00' });
  });
});

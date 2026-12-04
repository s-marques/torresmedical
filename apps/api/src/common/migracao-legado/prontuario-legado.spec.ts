import { montarProntuarioLegado, type ProntuarioLegadoLinha } from './prontuario-legado';

/** Dados fictícios (CLAUDE.md, seção 6): nada vem do banco do legado. */
const VAZIO: ProntuarioLegadoLinha = {
  id: 1,
  cliente_id: 10,
  tipo_sanguineo: null,
  alergias: '  ',
  medicamentos_uso: null,
  doencas_cronicas: null,
  cirurgias_anteriores: null,
  antecedentes_familiares: null,
  observacoes: '',
  alertas_clinicos: null,
  created_at: '2026-06-01 10:00:00',
  updated_at: null,
};

describe('montarProntuarioLegado (#178)', () => {
  it('sem conteúdo clínico migra vazio, marcado como vazio', () => {
    expect(montarProntuarioLegado(VAZIO)).toEqual({
      vazio: true,
      dados: {
        alergias: null,
        medicamentosEmUso: null,
        doencasCronicas: null,
        cirurgiasAnteriores: null,
        historicoFamiliar: null,
        observacoes: null,
        createdAt: new Date('2026-06-01T13:00:00.000Z'),
      },
    });
  });

  it('leva os campos com destino e põe tipo sanguíneo e alertas nas observações', () => {
    expect(
      montarProntuarioLegado({
        ...VAZIO,
        alergias: ' Dipirona ',
        antecedentes_familiares: 'Linha 1\nLinha 2',
        observacoes: 'Obs fictícia',
        tipo_sanguineo: ' O+ ',
        alertas_clinicos: 'Alerta fictício',
      }),
    ).toEqual({
      vazio: false,
      dados: {
        alergias: 'Dipirona',
        medicamentosEmUso: null,
        doencasCronicas: null,
        cirurgiasAnteriores: null,
        historicoFamiliar: 'Linha 1\nLinha 2',
        observacoes: 'Obs fictícia\n\nTipo sanguíneo: O+\n\nAlertas clínicos: Alerta fictício',
        createdAt: new Date('2026-06-01T13:00:00.000Z'),
      },
    });
  });

  it('só o tipo sanguíneo já basta para migrar', () => {
    expect(montarProntuarioLegado({ ...VAZIO, tipo_sanguineo: 'A-' })).toMatchObject({
      vazio: false,
      dados: { observacoes: 'Tipo sanguíneo: A-' },
    });
  });
});

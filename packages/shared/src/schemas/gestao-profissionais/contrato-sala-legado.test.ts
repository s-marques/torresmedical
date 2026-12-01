import { describe, expect, it } from 'vitest';
import { createContratoSalaSchema } from './contrato-sala';
import {
  type ContratoSalaLegadoLinha,
  mapearContratoSalaLegado,
  mapearDiaSemanaLegado,
  mapearHoraLegado,
} from './contrato-sala-legado';

const LINHA: ContratoSalaLegadoLinha = {
  tipo_contrato: 'mensal',
  status: 'ativo',
  tipo_receita: 'fixo',
  indice_reajuste: null,
  profissional_id: 12,
  cliente_id: null,
  quantidade_horas: null,
  quantidade_turnos: null,
  data_encerramento: null,
  observacao_encerramento: null,
  arquivo_contrato: null,
};

describe('mapearContratoSalaLegado', () => {
  it('mensal de profissional: sem quantidade, sem índice, sem PDF', () => {
    expect(mapearContratoSalaLegado(LINHA)).toEqual({
      modalidade: 'MENSAL',
      status: 'ATIVO',
      permuta: false,
      tipoReceita: 'FIXO',
      indiceReajuste: 'NENHUM',
      locatarioTipo: 'PROFISSIONAL',
      locatarioLegadoId: 12,
      quantidadeMensal: null,
      encerradoEm: null,
      motivoEncerramento: null,
      pdfLegado: null,
    });
  });

  it("tipo_receita 'permuta' vira permuta=true com tipoReceita FIXO", () => {
    expect(mapearContratoSalaLegado({ ...LINHA, tipo_receita: 'permuta' })).toMatchObject({
      permuta: true,
      tipoReceita: 'FIXO',
    });
    expect(mapearContratoSalaLegado({ ...LINHA, tipo_receita: 'variavel' })).toMatchObject({
      permuta: false,
      tipoReceita: 'VARIAVEL',
    });
  });

  it('quantidade_turnos e quantidade_horas viram quantidadeMensal conforme a modalidade', () => {
    expect(
      mapearContratoSalaLegado({ ...LINHA, tipo_contrato: 'turno', quantidade_turnos: '2.00' }),
    ).toMatchObject({ modalidade: 'TURNO', quantidadeMensal: 2 });
    expect(
      mapearContratoSalaLegado({ ...LINHA, tipo_contrato: 'hora', quantidade_horas: '48.00' }),
    ).toMatchObject({ modalidade: 'HORA', quantidadeMensal: 48 });
  });

  it('sem profissional, o locatário é o cliente (vira paciente)', () => {
    expect(
      mapearContratoSalaLegado({ ...LINHA, profissional_id: null, cliente_id: 173 }),
    ).toMatchObject({ locatarioTipo: 'CLIENTE', locatarioLegadoId: 173 });
    expect(() =>
      mapearContratoSalaLegado({ ...LINHA, profissional_id: null, cliente_id: null }),
    ).toThrow('sem profissional e sem cliente');
  });

  it('preserva status, índice, encerramento e PDF', () => {
    expect(
      mapearContratoSalaLegado({
        ...LINHA,
        status: 'cancelado',
        indice_reajuste: 'igpm',
        data_encerramento: '2026-08-10',
        observacao_encerramento: ' Financeiro - inadimplente ',
        arquivo_contrato: '/uploads/8/contratos/contrato_6_aa308f38.pdf',
      }),
    ).toMatchObject({
      status: 'CANCELADO',
      indiceReajuste: 'IGPM',
      encerradoEm: '2026-08-10',
      motivoEncerramento: 'Financeiro - inadimplente',
      pdfLegado: '/uploads/8/contratos/contrato_6_aa308f38.pdf',
    });
  });

  it('valor desconhecido interrompe, em vez de migrar errado', () => {
    expect(() => mapearContratoSalaLegado({ ...LINHA, tipo_contrato: 'anual' })).toThrow(
      'tipo_contrato',
    );
    expect(() => mapearContratoSalaLegado({ ...LINHA, tipo_receita: 'x' })).toThrow('tipo_receita');
  });

  it('o resultado é aceito pelo schema de criação (permuta com FIXO)', () => {
    const m = mapearContratoSalaLegado({ ...LINHA, tipo_receita: 'permuta' });
    const r = createContratoSalaSchema.safeParse({
      salaId: '11111111-1111-4111-8111-111111111111',
      skuId: '22222222-2222-4222-8222-222222222222',
      locatarioId: '33333333-3333-4333-8333-333333333333',
      valorUnitario: 6750,
      dataInicio: '2026-06-01',
      modalidade: m.modalidade,
      locatarioTipo: m.locatarioTipo,
      permuta: m.permuta,
      tipoReceita: m.tipoReceita,
      indiceReajuste: m.indiceReajuste,
    });
    expect(r.success).toBe(true);
  });
});

describe('mapearDiaSemanaLegado e mapearHoraLegado', () => {
  it('dias de 1 (segunda) a 6 (sábado) seguem iguais; fora de 0 a 6 é erro', () => {
    expect([1, 2, 3, 4, 5, 6].map(mapearDiaSemanaLegado)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(() => mapearDiaSemanaLegado(7)).toThrow('Dia da semana inválido');
  });

  it('horário time do legado vira HH:MM', () => {
    expect(mapearHoraLegado('08:00:00')).toBe('08:00');
    expect(mapearHoraLegado('14:30')).toBe('14:30');
    expect(() => mapearHoraLegado('8h')).toThrow('Horário inválido');
  });
});

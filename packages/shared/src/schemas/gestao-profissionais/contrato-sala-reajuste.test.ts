import { describe, expect, it } from 'vitest';
import {
  aplicarReajusteContratoSchema,
  calcularProximoReajuste,
  calcularValorReajustado,
  somarDiasIso,
  somarMeses,
  valorVigenteNaCompetencia,
} from './contrato-sala-reajuste';

describe('somarMeses', () => {
  it('soma meses e ajusta o dia ao fim do mês quando ele não existe', () => {
    expect(somarMeses('2026-01-10', 12)).toBe('2027-01-10');
    expect(somarMeses('2026-01-31', 1)).toBe('2026-02-28');
    expect(somarMeses('2024-01-31', 1)).toBe('2024-02-29');
    expect(somarMeses('2026-11-15', 3)).toBe('2027-02-15');
  });

  it('rejeita data inválida', () => {
    expect(() => somarMeses('15/11/2026', 1)).toThrow();
  });
});

describe('somarDiasIso', () => {
  it('soma dias atravessando o mês e o ano', () => {
    expect(somarDiasIso('2026-12-15', 30)).toBe('2027-01-14');
  });
});

describe('calcularProximoReajuste', () => {
  it('é a data-base mais a periodicidade', () => {
    expect(calcularProximoReajuste('2026-03-01', 12, 'IPCA')).toBe('2027-03-01');
  });

  it('não há reajuste previsto sem índice ou sem periodicidade', () => {
    expect(calcularProximoReajuste('2026-03-01', 12, 'NENHUM')).toBeNull();
    expect(calcularProximoReajuste('2026-03-01', null, 'IGPM')).toBeNull();
  });
});

describe('calcularValorReajustado', () => {
  it('aplica o percentual com 2 casas', () => {
    expect(calcularValorReajustado(1000, 5)).toBe(1050);
    expect(calcularValorReajustado(1100, -2.5)).toBe(1072.5);
    expect(calcularValorReajustado(333.33, 4.5)).toBe(348.33);
  });
});

describe('valorVigenteNaCompetencia', () => {
  const reajustes = [
    { vigenciaEm: '2026-06-01', valorAnterior: 1000 },
    { vigenciaEm: '2026-12-01', valorAnterior: 1100 },
  ];

  it('usa o valor atual a partir do mês da última vigência', () => {
    expect(valorVigenteNaCompetencia(1210, reajustes, '2026-12')).toBe(1210);
    expect(valorVigenteNaCompetencia(1210, reajustes, '2027-01')).toBe(1210);
  });

  it('volta ao valor de cada época nas competências anteriores', () => {
    expect(valorVigenteNaCompetencia(1210, reajustes, '2026-11')).toBe(1100);
    expect(valorVigenteNaCompetencia(1210, reajustes, '2026-06')).toBe(1100);
    expect(valorVigenteNaCompetencia(1210, reajustes, '2026-05')).toBe(1000);
  });

  it('vigência no meio do mês vale a partir do mês seguinte', () => {
    const meio = [{ vigenciaEm: '2026-11-15', valorAnterior: 1000 }];
    expect(valorVigenteNaCompetencia(1100, meio, '2026-11')).toBe(1000);
    expect(valorVigenteNaCompetencia(1100, meio, '2026-12')).toBe(1100);
  });

  it('sem reajustes, é o valor atual', () => {
    expect(valorVigenteNaCompetencia(900, [], '2026-11')).toBe(900);
  });
});

describe('aplicarReajusteContratoSchema', () => {
  const valido = { percentual: 4.5, indice: 'IPCA', vigenciaEm: '2026-12-01' };

  it('aceita o corpo válido e normaliza a observação', () => {
    expect(aplicarReajusteContratoSchema.parse({ ...valido, observacao: '  ' })).toEqual({
      ...valido,
      observacao: null,
    });
  });

  it.each<[Record<string, unknown>, string]>([
    [{ percentual: 0 }, 'zero'],
    [{ percentual: -100 }, 'menos de -99,99'],
    [{ percentual: 1000.01 }, 'acima do máximo'],
    [{ percentual: 1.00001 }, 'mais de 4 casas'],
    [{ percentual: undefined }, 'ausente'],
    [{ vigenciaEm: '' }, 'vigência vazia'],
    [{ vigenciaEm: '2026-13-01' }, 'vigência inválida'],
    [{ indice: 'OUTRO' }, 'índice inválido'],
  ])('rejeita %j (%s)', (parcial, _motivo) => {
    expect(aplicarReajusteContratoSchema.safeParse({ ...valido, ...parcial }).success).toBe(false);
  });

  it('mostra a mensagem de campo obrigatório no percentual ausente', () => {
    const resultado = aplicarReajusteContratoSchema.safeParse({ ...valido, percentual: undefined });
    expect(resultado.error?.issues[0]?.message).toBe('Percentual é obrigatório.');
  });
});

import {
  converterDataLegado,
  converterTimestampLegado,
  DataLegadoInvalidaError,
} from './datas-legado';

const iso = (valor: string | Date) => converterTimestampLegado(valor).toISOString();

describe('converterTimestampLegado', () => {
  it('converte hora local de São Paulo para UTC fora do horário de verão (-03:00)', () => {
    expect(iso('2026-11-30 09:00:00')).toBe('2026-11-30T12:00:00.000Z');
    expect(iso('2018-06-15 12:00:00')).toBe('2018-06-15T15:00:00.000Z');
  });

  it('respeita o horário de verão histórico (-02:00) anterior a 2019', () => {
    expect(iso('2018-01-10 10:00:00')).toBe('2018-01-10T12:00:00.000Z');
    expect(iso('2018-12-25 18:30:00')).toBe('2018-12-25T20:30:00.000Z');
  });

  it('aceita o separador T, segundos e frações opcionais', () => {
    expect(iso('2026-05-26T17:28')).toBe('2026-05-26T20:28:00.000Z');
    expect(iso('2026-05-26 17:28:24.451905')).toBe('2026-05-26T20:28:24.452Z');
  });

  it('hora repetida na volta do verão vale a segunda ocorrência (igual ao Postgres)', () => {
    expect(iso('2019-02-16 23:30:00')).toBe('2019-02-17T02:30:00.000Z');
    expect(iso('2017-02-18 23:30:00')).toBe('2017-02-19T02:30:00.000Z');
  });

  it('hora inexistente no início do verão usa o deslocamento anterior (igual ao Postgres)', () => {
    expect(iso('2018-11-04 00:30:00')).toBe('2018-11-04T03:30:00.000Z');
    expect(iso('2018-11-04 00:00:00')).toBe('2018-11-04T03:00:00.000Z');
    expect(iso('2018-11-04 01:00:00')).toBe('2018-11-04T03:00:00.000Z');
  });

  it('as bordas da virada não mudam de dia indevidamente', () => {
    expect(iso('2018-11-03 23:59:59')).toBe('2018-11-04T02:59:59.000Z');
    expect(iso('2019-02-17 00:30:00')).toBe('2019-02-17T03:30:00.000Z');
  });

  it('lê um Date como relógio de parede em UTC', () => {
    expect(iso(new Date('2026-11-30T09:00:00.000Z'))).toBe('2026-11-30T12:00:00.000Z');
  });

  it.each(['', 'abc', '2026-13-01 10:00:00', '2026-02-30 10:00:00', '2026-01-01 25:00:00'])(
    'rejeita %p',
    (valor) => {
      expect(() => converterTimestampLegado(valor)).toThrow(DataLegadoInvalidaError);
    },
  );

  it('rejeita Date inválido', () => {
    expect(() => converterTimestampLegado(new Date('x'))).toThrow(DataLegadoInvalidaError);
  });
});

describe('converterDataLegado', () => {
  it('mantém o dia, em meia-noite UTC', () => {
    expect(converterDataLegado('2026-11-30').toISOString()).toBe('2026-11-30T00:00:00.000Z');
    expect(converterDataLegado(new Date('2026-11-30T00:00:00.000Z')).toISOString()).toBe(
      '2026-11-30T00:00:00.000Z',
    );
  });

  it('ignora a hora se vier junto', () => {
    expect(converterDataLegado('2026-11-30 23:00:00').toISOString()).toBe(
      '2026-11-30T00:00:00.000Z',
    );
  });

  it('rejeita data inválida', () => {
    expect(() => converterDataLegado('2026-02-31')).toThrow(DataLegadoInvalidaError);
  });
});

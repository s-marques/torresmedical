import { CRON_CLINICA, CronClinica, proximoDisparo } from './cron-clinica';

/** 10/12/2026, 00:00Z: 21h do dia 9 em São Paulo (UTC-3) e 20h em Cuiabá (UTC-4). */
const MEIA_NOITE_UTC = new Date('2026-12-10T00:00:00.000Z');

describe('proximoDisparo', () => {
  it.each([
    ['0 6 * * *', 'America/Sao_Paulo', '2026-12-10T09:00:00.000Z'],
    ['0 6 * * *', 'America/Cuiaba', '2026-12-10T10:00:00.000Z'],
    ['0 9 * * *', 'America/Sao_Paulo', '2026-12-10T12:00:00.000Z'],
    ['0 9 * * *', 'America/Cuiaba', '2026-12-10T13:00:00.000Z'],
    ['0 2 * * *', 'America/Rio_Branco', '2026-12-10T07:00:00.000Z'],
    ['0 2 * * *', 'America/Noronha', '2026-12-10T04:00:00.000Z'],
  ])('%s em %s dispara em %s', (expressao, fuso, esperado) => {
    expect(proximoDisparo(expressao, fuso, MEIA_NOITE_UTC).toISOString()).toBe(esperado);
  });

  it('a régua (8h às 18h) começa às 8h do relógio de cada fuso', () => {
    // 10:30Z = 7:30 em São Paulo e 6:30 em Cuiabá.
    const antesDasOito = new Date('2026-12-10T10:30:00.000Z');
    expect(proximoDisparo('0 8-18 * * *', 'America/Sao_Paulo', antesDasOito).toISOString()).toBe(
      '2026-12-10T11:00:00.000Z',
    );
    expect(proximoDisparo('0 8-18 * * *', 'America/Cuiaba', antesDasOito).toISOString()).toBe(
      '2026-12-10T12:00:00.000Z',
    );
  });

  it('depois das 18h a régua só volta no dia seguinte, às 8h', () => {
    // 22:30Z = 19:30 em São Paulo e 18:30 em Cuiabá.
    const noite = new Date('2026-12-10T22:30:00.000Z');
    expect(proximoDisparo('0 8-18 * * *', 'America/Sao_Paulo', noite).toISOString()).toBe(
      '2026-12-11T11:00:00.000Z',
    );
    expect(proximoDisparo('0 8-18 * * *', 'America/Cuiaba', noite).toISOString()).toBe(
      '2026-12-11T12:00:00.000Z',
    );
  });

  it('o dia da semana é o do relógio da clínica (restauração de domingo, 4h)', () => {
    // Sábado 12/12/2026, 23:00Z: ainda sábado nos dois fusos.
    const sabado = new Date('2026-12-12T23:00:00.000Z');
    expect(proximoDisparo('0 4 * * 0', 'America/Sao_Paulo', sabado).toISOString()).toBe(
      '2026-12-13T07:00:00.000Z',
    );
    expect(proximoDisparo('0 4 * * 0', 'America/Cuiaba', sabado).toISOString()).toBe(
      '2026-12-13T08:00:00.000Z',
    );
  });
});

describe('@CronClinica', () => {
  it('guarda a expressão e o nome no método', () => {
    class Exemplo {
      @CronClinica('0 6 * * *', 'exemplo')
      rodar(): void {}
    }
    expect(Reflect.getMetadata(CRON_CLINICA, Exemplo.prototype.rodar)).toEqual({
      expressao: '0 6 * * *',
      nome: 'exemplo',
    });
  });
});

import { toLocalWallClock } from '../export/export-values';
import { inicioDoDia } from '../relatorios/periodo';
import {
  dataHoraLocal,
  instanteDeInicio,
} from '../../modules/comercial-atendimento/agenda/agenda-tempo';
import { definirFusoClinica, formatadorNoFuso, fusoClinica } from './fuso-clinica';

/** 11:00 em Brasília (UTC-3) = 14:00Z = 10:00 em Cuiabá (UTC-4). */
const INSTANTE = new Date('2026-12-10T14:00:00.000Z');

afterEach(() => definirFusoClinica('America/Sao_Paulo'));

describe('fuso da clínica', () => {
  it('o padrão é America/Sao_Paulo', () => {
    expect(fusoClinica()).toBe('America/Sao_Paulo');
  });

  it('ignora fuso fora da lista aceita', () => {
    definirFusoClinica('Mars/Base');
    expect(fusoClinica()).toBe('America/Sao_Paulo');
    definirFusoClinica('America/Cuiaba');
    expect(fusoClinica()).toBe('America/Cuiaba');
    definirFusoClinica('UTC');
    expect(fusoClinica()).toBe('America/Cuiaba');
  });

  it('o horário digitado vira o instante certo em cada fuso', () => {
    expect(instanteDeInicio('2026-12-10', '11:00').toISOString()).toBe('2026-12-10T14:00:00.000Z');
    definirFusoClinica('America/Cuiaba');
    expect(instanteDeInicio('2026-12-10', '11:00').toISOString()).toBe('2026-12-10T15:00:00.000Z');
  });

  it('o instante gravado volta como o mesmo horário digitado (ida e volta)', () => {
    for (const fuso of ['America/Sao_Paulo', 'America/Cuiaba', 'America/Rio_Branco'] as const) {
      definirFusoClinica(fuso);
      const gravado = instanteDeInicio('2026-12-10', '11:00');
      expect(dataHoraLocal(gravado)).toEqual({ data: '2026-12-10', hora: '11:00' });
    }
  });

  it('lê o mesmo instante no relógio de cada fuso', () => {
    expect(dataHoraLocal(INSTANTE)).toEqual({ data: '2026-12-10', hora: '11:00' });
    definirFusoClinica('America/Cuiaba');
    expect(dataHoraLocal(INSTANTE)).toEqual({ data: '2026-12-10', hora: '10:00' });
    definirFusoClinica('America/Rio_Branco');
    expect(dataHoraLocal(INSTANTE)).toEqual({ data: '2026-12-10', hora: '09:00' });
  });

  it('o início do dia e o relógio de parede das exportações seguem o fuso', () => {
    expect(inicioDoDia('2026-12-10').toISOString()).toBe('2026-12-10T03:00:00.000Z');
    expect(toLocalWallClock(INSTANTE).toISOString()).toBe('2026-12-10T11:00:00.000Z');
    definirFusoClinica('America/Cuiaba');
    expect(inicioDoDia('2026-12-10').toISOString()).toBe('2026-12-10T04:00:00.000Z');
    expect(toLocalWallClock(INSTANTE).toISOString()).toBe('2026-12-10T10:00:00.000Z');
  });

  it('o dia muda no fuso certo perto da meia-noite', () => {
    const duasDaManhaUtc = new Date('2026-12-10T02:30:00.000Z'); // 23:30 do dia 9 em Brasília
    expect(dataHoraLocal(duasDaManhaUtc)).toEqual({ data: '2026-12-09', hora: '23:30' });
    definirFusoClinica('America/Cuiaba'); // 22:30 do dia 9
    expect(dataHoraLocal(duasDaManhaUtc)).toEqual({ data: '2026-12-09', hora: '22:30' });
  });

  describe('formatadorNoFuso', () => {
    const dia = formatadorNoFuso((timeZone) => new Intl.DateTimeFormat('sv-SE', { timeZone }));

    it('reaproveita o formatador do mesmo fuso e troca ao mudar o fuso', () => {
      expect(dia()).toBe(dia());
      const sp = dia();
      definirFusoClinica('America/Cuiaba');
      expect(dia()).not.toBe(sp);
      expect(dia().resolvedOptions().timeZone).toBe('America/Cuiaba');
    });

    it('formata o dia no fuso da clínica', () => {
      const tardeDaNoite = new Date('2026-12-10T02:30:00.000Z');
      expect(dia().format(tardeDaNoite)).toBe('2026-12-09');
    });
  });
});

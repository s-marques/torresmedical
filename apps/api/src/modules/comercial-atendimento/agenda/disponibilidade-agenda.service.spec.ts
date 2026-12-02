import type { HorarioAtendimento } from '@torres/shared';
import { escolherSalaContratada } from '../../gestao-profissionais/salas/salas.service';
import { iniciosDoDia, noPeriodo } from './disponibilidade-agenda.service';

const QUINTA = '2026-12-10'; // diaSemana 4

function horario(parcial: Partial<HorarioAtendimento>): HorarioAtendimento {
  return {
    id: 'h1',
    tipo: 'SEMANAL',
    diaSemana: 4,
    data: null,
    inicio: '08:00',
    fim: '12:00',
    almocoInicio: null,
    almocoFim: null,
    ...parcial,
  } as HorarioAtendimento;
}

const horas = (minutos: number[]) =>
  minutos.map(
    (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`,
  );

describe('iniciosDoDia', () => {
  it('vai de duração em duração e só cabe o que termina até o fim do horário', () => {
    expect(horas(iniciosDoDia([horario({ fim: '11:30' })], QUINTA, 60))).toEqual([
      '08:00',
      '09:00',
      '10:00',
    ]);
  });

  it('recomeça na volta do almoço (o almoço em si é descartado depois, pela regra da Agenda)', () => {
    const comAlmoco = horario({ fim: '15:00', almocoInicio: '12:00', almocoFim: '12:30' });
    expect(horas(iniciosDoDia([comAlmoco], QUINTA, 60))).toEqual([
      '08:00',
      '09:00',
      '10:00',
      '11:00',
      '12:00',
      '12:30',
      '13:00',
      '13:30',
      '14:00',
    ]);
  });

  it('a exceção "Por data" do dia substitui o horário semanal; outro dia da semana não conta', () => {
    const semanal = horario({});
    const porData = horario({
      tipo: 'POR_DATA',
      diaSemana: null,
      data: QUINTA,
      inicio: '14:00',
      fim: '16:00',
    });
    expect(horas(iniciosDoDia([semanal, porData], QUINTA, 60))).toEqual(['14:00', '15:00']);
    expect(iniciosDoDia([horario({ diaSemana: 1 })], QUINTA, 60)).toEqual([]);
  });

  it('junta e ordena dois horários no mesmo dia, sem repetir', () => {
    const manha = horario({ inicio: '08:00', fim: '10:00' });
    const tarde = horario({ id: 'h2', inicio: '09:00', fim: '11:00' });
    expect(horas(iniciosDoDia([tarde, manha], QUINTA, 60))).toEqual(['08:00', '09:00', '10:00']);
  });
});

describe('noPeriodo', () => {
  it.each([
    [11 * 60 + 59, 'MANHA', true],
    [12 * 60, 'MANHA', false],
    [12 * 60, 'TARDE', true],
    [17 * 60 + 59, 'TARDE', true],
    [18 * 60, 'TARDE', false],
    [18 * 60, 'NOITE', true],
    [9 * 60, null, true],
  ] as const)('%i minutos em %s: %s', (minuto, periodo, esperado) => {
    expect(noPeriodo(minuto, periodo)).toBe(esperado);
  });
});

describe('escolherSalaContratada', () => {
  const janelas = [
    { id: 's1', nome: 'Sala 1', inicio: '08:00', fim: '12:00' },
    { id: 's2', nome: 'Sala 2', inicio: '13:00', fim: '18:00' },
  ];

  it('escolhe o contrato que cobre o início e, com o fim, o intervalo inteiro', () => {
    expect(escolherSalaContratada(janelas, '09:00', '10:00')).toEqual({ id: 's1', nome: 'Sala 1' });
    expect(escolherSalaContratada(janelas, '13:00')).toEqual({ id: 's2', nome: 'Sala 2' });
    expect(escolherSalaContratada(janelas, '11:30', '12:30')).toBeNull();
    expect(escolherSalaContratada(janelas, '12:00')).toBeNull();
  });
});

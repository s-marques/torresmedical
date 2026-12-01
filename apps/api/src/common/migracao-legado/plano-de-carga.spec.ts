import { MigracaoLegadoError } from './migracao-legado.error';
import { planoDeCarga } from './plano-de-carga';

const nomes = (lista: { nome: string }[]) => lista.map((e) => e.nome);

describe('planoDeCarga', () => {
  it('coloca cada entidade depois das que ela referencia', () => {
    const ordem = planoDeCarga([
      { nome: 'agendamentos', modelo: 'agendamento', dependeDe: ['pacientes', 'profissionais'] },
      { nome: 'pacientes', modelo: 'paciente', dependeDe: ['origens'] },
      { nome: 'profissionais', modelo: 'profissional' },
      { nome: 'origens', modelo: 'origemCliente' },
    ]);
    expect(nomes(ordem)).toEqual(['origens', 'pacientes', 'profissionais', 'agendamentos']);
  });

  it('mantém a ordem recebida entre entidades independentes', () => {
    const ordem = planoDeCarga([
      { nome: 'b', modelo: 'b' },
      { nome: 'a', modelo: 'a' },
    ]);
    expect(nomes(ordem)).toEqual(['b', 'a']);
  });

  it('rejeita dependência circular', () => {
    expect(() =>
      planoDeCarga([
        { nome: 'a', modelo: 'a', dependeDe: ['b'] },
        { nome: 'b', modelo: 'b', dependeDe: ['a'] },
      ]),
    ).toThrow(expect.objectContaining({ codigo: 'DEPENDENCIA_CIRCULAR' }));
  });

  it('rejeita dependência fora da lista', () => {
    expect(() => planoDeCarga([{ nome: 'a', modelo: 'a', dependeDe: ['x'] }])).toThrow(
      expect.objectContaining({ codigo: 'DEPENDENCIA_DESCONHECIDA' }),
    );
  });

  it('rejeita entidade repetida', () => {
    expect(() =>
      planoDeCarga([
        { nome: 'a', modelo: 'a' },
        { nome: 'a', modelo: 'a' },
      ]),
    ).toThrow(MigracaoLegadoError);
  });
});

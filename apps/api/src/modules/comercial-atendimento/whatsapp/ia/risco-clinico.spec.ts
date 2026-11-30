import { detectarRiscoClinico, normalizarTexto } from './risco-clinico';

describe('detectarRiscoClinico', () => {
  it.each([
    'Estou com dor forte no peito',
    'meu pai está com falta de ar',
    'ela DESMAIOU agora',
    'não consigo respirar direito',
    'quero morrer',
    'Foi um acidente grave',
    'é uma emergência!',
    'está sangrando muito',
    'acho que é um AVC',
    'Passando mal desde cedo',
    'teve uma reação alérgica',
  ])('detecta sinal de risco: %s', (texto) => {
    expect(detectarRiscoClinico(texto)).toBe(true);
  });

  it.each([
    'Qual o valor da consulta de cardiologia?',
    'Vocês atendem aos sábados?',
    'Quero remarcar para a semana que vem',
    'Onde fica a clínica?',
    'Sou fisioterapeuta e quero alugar uma sala',
    '',
  ])('não dispara em mensagem comum: %s', (texto) => {
    expect(detectarRiscoClinico(texto)).toBe(false);
  });

  it('ignora acento e caixa', () => {
    expect(normalizarTexto('EMERGÊNCIA Não')).toBe('emergencia nao');
    expect(detectarRiscoClinico('EMERGÊNCIA')).toBe(true);
  });
});

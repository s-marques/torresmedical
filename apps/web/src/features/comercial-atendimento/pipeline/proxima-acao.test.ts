import type { Negocio } from '@torres/shared';
import { describe, expect, it } from 'vitest';
import { exigeProximaAcao } from './proxima-acao';

const REGRAS = { origemIndicacaoId: 'ind', origemProspeccaoId: 'pro' };
const negocio = (parcial: Record<string, unknown>) =>
  ({ status: 'GANHO', proximaAtividade: null, dataVisita: null, ...parcial }) as unknown as Negocio;
const visita = { origemClienteId: 'pro', dataVisita: '2027-01-10', responsavelId: 'u' };

describe('exigeProximaAcao', () => {
  it.each([
    ['novo aberto', {}, undefined, true],
    ['novo ganho', { status: 'GANHO' }, undefined, false],
    ['edição de aberto', {}, negocio({ status: 'ABERTO' }), false],
    ['reabertura', {}, negocio({}), true],
    [
      'reabertura com pendente e responsável',
      {},
      negocio({ proximaAtividade: { responsavelId: 'u' } }),
      false,
    ],
    [
      'reabertura com pendente sem responsável',
      {},
      negocio({ proximaAtividade: { responsavelId: null } }),
      true,
    ],
    ['visita da prospecção com responsável', visita, undefined, false],
    ['visita sem responsável', { ...visita, responsavelId: '' }, undefined, true],
    ['visita que já estava gravada', visita, negocio({ dataVisita: '2027-01-10' }), true],
  ])('%s', (_caso, dados, atual, esperado) => {
    expect(exigeProximaAcao(dados, atual, REGRAS)).toBe(esperado);
  });
});

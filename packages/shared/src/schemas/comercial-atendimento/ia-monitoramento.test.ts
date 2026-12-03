import { describe, expect, it } from 'vitest';
import { detectarComandoOptOut, iaMonitoramentoQuerySchema } from './ia-monitoramento';

describe('detectarComandoOptOut', () => {
  it.each([
    'PARAR',
    ' parar. ',
    'Não quero receber',
    'NÃO QUERO MAIS RECEBER MENSAGENS!',
    'sair',
    'stop',
  ])('reconhece o pedido de parar: %s', (texto) =>
    expect(detectarComandoOptOut(texto)).toBe('OPT_OUT'),
  );

  it.each(['VOLTAR', 'quero receber', 'Retomar!'])('reconhece o pedido de voltar: %s', (texto) =>
    expect(detectarComandoOptOut(texto)).toBe('OPT_IN'),
  );

  it.each([
    'quero parar de pagar a mensalidade',
    'não quero receber o resultado por aqui',
    'posso sair mais cedo?',
    'bom dia',
    '',
  ])('ignora frases que só contêm a palavra: %s', (texto) =>
    expect(detectarComandoOptOut(texto)).toBeNull(),
  );
});

describe('iaMonitoramentoQuerySchema', () => {
  it('aceita sem filtros', () => {
    expect(iaMonitoramentoQuerySchema.safeParse({}).success).toBe(true);
  });

  it('recusa período invertido', () => {
    const r = iaMonitoramentoQuerySchema.safeParse({ de: '2026-12-10', ate: '2026-12-01' });
    expect(r.success).toBe(false);
  });
});

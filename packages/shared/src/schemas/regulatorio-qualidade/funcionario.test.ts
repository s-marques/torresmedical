import { describe, expect, it } from 'vitest';
import { createFuncionarioSchema } from './funcionario';

describe('createFuncionarioSchema: data de demissão', () => {
  it('é opcional: sem ela vira null', () => {
    expect(createFuncionarioSchema.parse({ nome: 'Ana' }).dataDemissao).toBeNull();
    expect(
      createFuncionarioSchema.parse({ nome: 'Ana', dataDemissao: '' }).dataDemissao,
    ).toBeNull();
  });

  it('aceita demissão igual ou posterior à admissão', () => {
    for (const dataDemissao of ['2026-05-26', '2026-08-01']) {
      const r = createFuncionarioSchema.safeParse({
        nome: 'Ana',
        dataAdmissao: '2026-05-26',
        dataDemissao,
      });
      expect(r.success).toBe(true);
    }
  });

  it('recusa demissão anterior à admissão, no campo dataDemissao', () => {
    const r = createFuncionarioSchema.safeParse({
      nome: 'Ana',
      dataAdmissao: '2026-05-26',
      dataDemissao: '2026-05-01',
    });
    expect(r.error?.issues).toEqual([
      expect.objectContaining({
        path: ['dataDemissao'],
        message: 'A data de demissão não pode ser anterior à data de admissão',
      }),
    ]);
  });

  it('recusa data inválida', () => {
    const r = createFuncionarioSchema.safeParse({ nome: 'Ana', dataDemissao: 'ontem' });
    expect(r.error?.issues[0]?.message).toBe('Data de Demissão inválida');
  });

  it('sem admissão, qualquer demissão válida passa', () => {
    expect(
      createFuncionarioSchema.safeParse({ nome: 'Ana', dataDemissao: '2026-05-01' }).success,
    ).toBe(true);
  });
});

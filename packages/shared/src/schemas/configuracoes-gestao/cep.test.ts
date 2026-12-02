import { describe, expect, it } from 'vitest';
import '../../zod-pt-br';
import { cepParamSchema } from './cep';

describe('cepParamSchema', () => {
  it('aceita o CEP com ou sem máscara e guarda só os dígitos', () => {
    expect(cepParamSchema.parse({ cep: '78000-000' })).toEqual({ cep: '78000000' });
    expect(cepParamSchema.parse({ cep: '78000000' })).toEqual({ cep: '78000000' });
  });

  it('rejeita CEP sem 8 dígitos', () => {
    const resultado = cepParamSchema.safeParse({ cep: '123' });
    expect(resultado.error?.issues[0]?.message).toBe('CEP inválido');
  });
});

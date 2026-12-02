import { describe, expect, it } from 'vitest';
import {
  ATENDIMENTO_HUMANO_MINUTOS_MAX,
  ATENDIMENTO_HUMANO_MINUTOS_MIN,
  ATENDIMENTO_HUMANO_MINUTOS_PADRAO,
  atendimentoHumanoConfigInputSchema,
  ROTULO_INTENCAO_IA,
  ROTULO_MOTIVO_TRANSFERENCIA,
} from './atendimento-humano';
import { INTENCOES_IA, MOTIVOS_TRANSFERENCIA_IA } from './ia-atendimento';

describe('atendimentoHumanoConfigInputSchema', () => {
  it('aceita o padrão e os limites', () => {
    for (const minutosSemResposta of [
      ATENDIMENTO_HUMANO_MINUTOS_PADRAO,
      ATENDIMENTO_HUMANO_MINUTOS_MIN,
      ATENDIMENTO_HUMANO_MINUTOS_MAX,
    ]) {
      expect(atendimentoHumanoConfigInputSchema.parse({ minutosSemResposta })).toEqual({
        minutosSemResposta,
      });
    }
  });

  it.each([0, ATENDIMENTO_HUMANO_MINUTOS_MAX + 1, -5])(
    'recusa %s com a faixa permitida na mensagem',
    (minutosSemResposta) => {
      const resultado = atendimentoHumanoConfigInputSchema.safeParse({ minutosSemResposta });

      expect(resultado.error?.issues[0]?.message).toBe(
        `Informe um valor entre ${ATENDIMENTO_HUMANO_MINUTOS_MIN} e ${ATENDIMENTO_HUMANO_MINUTOS_MAX}`,
      );
    },
  );

  it.each([1.5, '10', null, undefined])('recusa %s: precisa ser um número inteiro', (valor) => {
    const resultado = atendimentoHumanoConfigInputSchema.safeParse({ minutosSemResposta: valor });

    expect(resultado.error?.issues[0]?.message).toBe('Informe um número inteiro');
  });

  it('recusa campos desconhecidos', () => {
    expect(
      atendimentoHumanoConfigInputSchema.safeParse({ minutosSemResposta: 5, outro: true }).success,
    ).toBe(false);
  });
});

describe('rótulos da transferência', () => {
  it('há um texto para cada motivo e cada intenção da IA', () => {
    expect(Object.keys(ROTULO_MOTIVO_TRANSFERENCIA).sort()).toEqual(
      [...MOTIVOS_TRANSFERENCIA_IA].sort(),
    );
    expect(Object.keys(ROTULO_INTENCAO_IA).sort()).toEqual([...INTENCOES_IA].sort());
  });
});

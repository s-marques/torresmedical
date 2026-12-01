import {
  PLANO_CONTA_NATUREZAS,
  PLANO_CONTA_ROTULO_NATUREZA,
  PLANO_CONTA_ROTULO_TIPO,
  PLANO_CONTA_TIPOS,
} from '@torres/shared';

/** Combo Tipo do modal e filtro da listagem: valor da API (minúsculo) com o rótulo do grid. */
export const OPCOES_TIPO = PLANO_CONTA_TIPOS.map((valor) => ({
  valor,
  rotulo: PLANO_CONTA_ROTULO_TIPO[valor.toUpperCase() as keyof typeof PLANO_CONTA_ROTULO_TIPO],
}));

/** Valor próprio para "Não informada": o combo não aceita valor vazio. */
export const SEM_NATUREZA = 'nenhuma';

/** Combo Natureza do modal (opcional). */
export const OPCOES_NATUREZA = [
  { valor: SEM_NATUREZA, rotulo: 'Não informada' },
  ...PLANO_CONTA_NATUREZAS.map((valor) => ({
    valor,
    rotulo:
      PLANO_CONTA_ROTULO_NATUREZA[valor.toUpperCase() as keyof typeof PLANO_CONTA_ROTULO_NATUREZA],
  })),
];

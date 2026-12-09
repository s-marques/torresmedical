import { FUSO_HORARIO_PADRAO, fusoHorarioValido } from '@torres/shared';

/**
 * Fuso horário da clínica (issue #364). O sistema tem uma única empresa, então o fuso é um valor
 * só para o processo: `FusoClinicaService` o carrega da empresa ao subir e o atualiza quando a
 * empresa o altera. Tudo que fala em "dia" ou "hora" (agenda, relatórios, exportações) lê daqui,
 * em vez de fixar `America/Sao_Paulo`.
 */
let atual: string = FUSO_HORARIO_PADRAO;

export function fusoClinica(): string {
  return atual;
}

/** Troca o fuso do processo. Valor fora da lista aceita é ignorado (fica o atual). */
export function definirFusoClinica(fuso: string): void {
  if (fusoHorarioValido(fuso)) atual = fuso;
}

/**
 * Formatador `Intl` no fuso da clínica, criado uma vez por fuso. Use no lugar de um
 * `new Intl.DateTimeFormat(..., { timeZone })` no topo do arquivo, que fixaria o fuso na importação.
 */
export function formatadorNoFuso(
  criar: (timeZone: string) => Intl.DateTimeFormat,
): () => Intl.DateTimeFormat {
  const porFuso = new Map<string, Intl.DateTimeFormat>();
  return () => {
    const fuso = atual;
    let formatador = porFuso.get(fuso);
    if (!formatador) {
      formatador = criar(fuso);
      porFuso.set(fuso, formatador);
    }
    return formatador;
  };
}

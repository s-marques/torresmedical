import { z } from 'zod';
import { erroObrigatorio } from '../common/obrigatorio';
import { contratoIndiceReajusteSchema } from './contrato-sala';

/**
 * Reajuste de contrato de sala (issue #168, R §20): periodicidade, próxima data, percentual e
 * histórico de valores. O percentual é informado pelo usuário (o índice é só a referência).
 */

/** Quantos dias antes da data o profissional é avisado ("Contrato será reajustado em 30 dias"). */
export const CONTRATO_REAJUSTE_AVISO_DIAS = 30;
export const CONTRATO_REAJUSTE_PERCENTUAL_MIN = -99.99;
export const CONTRATO_REAJUSTE_PERCENTUAL_MAX = 1000;
export const CONTRATO_REAJUSTE_OBSERVACAO_MAX = 500;

const DATA = /^\d{4}-\d{2}-\d{2}$/;

/** Soma meses a uma data `AAAA-MM-DD`, ajustando o dia ao último do mês quando ele não existe. */
export function somarMeses(dataIso: string, meses: number): string {
  if (!DATA.test(dataIso)) throw new Error('Data inválida');
  const [ano = 0, mes = 1, dia = 1] = dataIso.split('-').map(Number);
  const alvo = new Date(Date.UTC(ano, mes - 1 + meses, 1));
  const ultimoDia = new Date(Date.UTC(alvo.getUTCFullYear(), alvo.getUTCMonth() + 1, 0));
  alvo.setUTCDate(Math.min(dia, ultimoDia.getUTCDate()));
  return alvo.toISOString().slice(0, 10);
}

/** Soma dias a uma data `AAAA-MM-DD`. */
export function somarDiasIso(dataIso: string, dias: number): string {
  const data = new Date(`${dataIso}T00:00:00.000Z`);
  data.setUTCDate(data.getUTCDate() + dias);
  return data.toISOString().slice(0, 10);
}

/**
 * Próxima data de reajuste: a data-base mais a periodicidade. Sem índice (`NENHUM`) ou sem
 * periodicidade não há reajuste previsto.
 */
export function calcularProximoReajuste(
  dataBase: string,
  periodicidadeMeses: number | null,
  indice: z.infer<typeof contratoIndiceReajusteSchema>,
): string | null {
  if (indice === 'NENHUM' || periodicidadeMeses === null) return null;
  return somarMeses(dataBase, periodicidadeMeses);
}

/** Novo valor com o percentual aplicado, em reais (2 casas). */
export function calcularValorReajustado(valor: number, percentual: number): number {
  return Math.round(valor * (1 + percentual / 100) * 100) / 100;
}

/** Primeiro dia da competência `AAAA-MM`. */
const primeiroDia = (competencia: string) => `${competencia}-01`;

/**
 * Valor unitário a cobrar na competência `AAAA-MM`. Um reajuste vale para as competências cujo
 * primeiro dia é igual ou posterior à vigência: vigência no dia 1º vale no próprio mês; no meio
 * do mês, vale a partir do mês seguinte. `reajustes` traz o valor antes de cada reajuste.
 */
export function valorVigenteNaCompetencia(
  valorAtual: number,
  reajustes: ReadonlyArray<{ vigenciaEm: string; valorAnterior: number }>,
  competencia: string,
): number {
  const inicio = primeiroDia(competencia);
  const posteriores = reajustes
    .filter((r) => r.vigenciaEm > inicio)
    .toSorted((a, b) => a.vigenciaEm.localeCompare(b.vigenciaEm));
  // O mais antigo entre os que ainda não valem guarda o valor que estava em vigor.
  return posteriores[0]?.valorAnterior ?? valorAtual;
}

const dataObrigatoria = (rotulo: string, genero: 'm' | 'f') =>
  z
    .string({ error: erroObrigatorio(rotulo, genero) })
    .min(1, { error: erroObrigatorio(rotulo, genero) })
    .pipe(z.iso.date({ error: `${rotulo} inválida` }));

/**
 * Corpo de `POST /api/gestao-profissionais/contratos-sala/:id/reajustes` (modal "Aplicar
 * reajuste"): percentual, índice de referência e início da vigência.
 */
export const aplicarReajusteContratoSchema = z.strictObject({
  percentual: z
    .number({ error: erroObrigatorio('Percentual') })
    .min(CONTRATO_REAJUSTE_PERCENTUAL_MIN, { error: 'O percentual deve ser maior que -100%' })
    .max(CONTRATO_REAJUSTE_PERCENTUAL_MAX, {
      error: `O percentual deve ser de, no máximo, ${CONTRATO_REAJUSTE_PERCENTUAL_MAX}%`,
    })
    .refine((valor) => valor !== 0, { error: 'O percentual não pode ser zero' })
    .refine((valor) => Math.abs(valor * 10_000 - Math.round(valor * 10_000)) < 1e-6, {
      error: 'O percentual aceita até 4 casas decimais',
    }),
  indice: contratoIndiceReajusteSchema,
  vigenciaEm: dataObrigatoria('Vigência', 'f'),
  observacao: z
    .string({ error: 'Observação inválida' })
    .trim()
    .max(CONTRATO_REAJUSTE_OBSERVACAO_MAX, {
      error: `A observação deve ter no máximo ${CONTRATO_REAJUSTE_OBSERVACAO_MAX} caracteres`,
    })
    .nullish()
    .transform((valor) => valor || null),
});
export type AplicarReajusteContratoFormulario = z.input<typeof aplicarReajusteContratoSchema>;
export type AplicarReajusteContratoInput = z.output<typeof aplicarReajusteContratoSchema>;

/** Uma linha do histórico de valores do contrato. */
export const contratoSalaReajusteSchema = z.object({
  id: z.uuid(),
  contratoId: z.uuid(),
  /** Início da vigência do novo valor (`AAAA-MM-DD`). */
  vigenciaEm: z.iso.date(),
  percentual: z.number(),
  indice: contratoIndiceReajusteSchema,
  valorAnterior: z.number(),
  valorNovo: z.number(),
  observacao: z.string().nullable(),
  /** Quem aplicou o reajuste (`null` se o usuário foi removido). */
  usuarioId: z.uuid().nullable(),
  usuarioNome: z.string().nullable(),
  createdAt: z.iso.datetime(),
});
export type ContratoSalaReajuste = z.infer<typeof contratoSalaReajusteSchema>;

export const contratoSalaReajustesResponseSchema = z.object({
  data: z.array(contratoSalaReajusteSchema),
});
export type ContratoSalaReajustesResponse = z.infer<typeof contratoSalaReajustesResponseSchema>;

/**
 * Reajuste a vencer em até 30 dias, para a central de notificações (#160) e para o aviso ao
 * profissional.
 */
export const contratoReajusteAlertaSchema = z.object({
  contratoId: z.uuid(),
  contratoNumero: z.number().int(),
  salaNome: z.string(),
  locatarioNome: z.string(),
  proximoReajusteEm: z.iso.date(),
  diasRestantes: z.number().int(),
  indice: contratoIndiceReajusteSchema,
});
export type ContratoReajusteAlerta = z.infer<typeof contratoReajusteAlertaSchema>;

import { z } from 'zod';
import { traduzirValidacao } from '../../i18n/validacao';

/** Fuso padrão da clínica enquanto a empresa não escolher outro (issue #364). */
export const FUSO_HORARIO_PADRAO = 'America/Sao_Paulo';

/**
 * Fusos do Brasil que a empresa pode escolher. O Brasil não tem horário de verão desde 2019,
 * então cada fuso tem deslocamento fixo: Noronha UTC-2, Brasília UTC-3, Mato Grosso (e Mato
 * Grosso do Sul, Amazonas, Rondônia, Roraima) UTC-4 e Acre UTC-5.
 */
export const FUSOS_HORARIOS = [
  'America/Noronha',
  'America/Sao_Paulo',
  'America/Cuiaba',
  'America/Campo_Grande',
  'America/Manaus',
  'America/Porto_Velho',
  'America/Boa_Vista',
  'America/Rio_Branco',
] as const;

export type FusoHorario = (typeof FUSOS_HORARIOS)[number];

export const fusoHorarioSchema = z.enum(FUSOS_HORARIOS, {
  error: () => traduzirValidacao('validacao.empresa.fusoInvalido'),
});

/** Chave do rótulo na tradução: `America/Sao_Paulo` → `America_Sao_Paulo`. */
export function chaveFusoHorario(fuso: string): string {
  return fuso.replaceAll('/', '_');
}

/** `true` para um fuso aceito (a lista acima). */
export function fusoHorarioValido(fuso: unknown): fuso is FusoHorario {
  return typeof fuso === 'string' && (FUSOS_HORARIOS as readonly string[]).includes(fuso);
}

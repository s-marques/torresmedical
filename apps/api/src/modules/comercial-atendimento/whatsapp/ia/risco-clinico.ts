/**
 * Detector de risco clínico e urgência (issue #174). Roda antes da IA, só com a mensagem do
 * paciente, e não depende de provedor: na dúvida, vale o protocolo e a transferência imediata.
 * A lista é conservadora de propósito (falso positivo manda para a recepção; falso negativo não).
 */
const SINAIS_DE_RISCO: readonly RegExp[] = [
  /dor (forte |intensa |muito forte )?(no|do|de) peito/,
  /aperto (no|do) peito/,
  /falta de ar/,
  /(nao|sem) (consigo|estou conseguindo|consegue) respirar/,
  /dificuldade (para|de|em) respirar/,
  /desmai/,
  /(perdeu|perdi|perdendo) (os )?sentidos/,
  /inconsciente/,
  /sangramento (intenso|forte|muito)/,
  /(sangrando|muito sangue|hemorragia)/,
  /convuls/,
  /\bavc\b|derrame/,
  /infarto/,
  /suicid|quero morrer|tirar (a )?minha vida|me matar|acabar com a minha vida/,
  /overdose|envenen/,
  /passando (muito )?mal/,
  /\b(emergencia|urgencia)\b/,
  /reacao alergica|garganta (fechando|inchada)|lingua inchada/,
  /acidente grave/,
];

/** Minúsculas e sem acento, para a lista não depender de como a pessoa digita. */
export function normalizarTexto(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();
}

export function detectarRiscoClinico(texto: string): boolean {
  const normalizado = normalizarTexto(texto);
  return SINAIS_DE_RISCO.some((sinal) => sinal.test(normalizado));
}

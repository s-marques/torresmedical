import { textoLegado } from './cadastros-legado';
import { datasOriginais } from './catalogos-legado';

/**
 * `prontuarios` do legado (resumo clínico do paciente) → `Prontuario` do sistema novo, cujo id é o
 * do paciente (#178). `numero` não migra: no legado é o próprio id do cliente.
 */

type Texto = string | null | undefined;

export interface ProntuarioLegadoLinha {
  id: number;
  cliente_id: number;
  tipo_sanguineo: Texto;
  alergias: Texto;
  medicamentos_uso: Texto;
  doencas_cronicas: Texto;
  cirurgias_anteriores: Texto;
  antecedentes_familiares: Texto;
  observacoes: Texto;
  alertas_clinicos: Texto;
  created_at: Texto;
  updated_at: Texto;
}

/** Texto livre preservando as quebras de linha (só tira espaços das pontas). */
function textoClinico(valor: Texto): string | null {
  return valor?.trim() || null;
}

/**
 * Campos com destino próprio vão direto; tipo sanguíneo e alertas clínicos, que o novo não tem,
 * entram nas observações com um rótulo. `null` quando não há nenhum conteúdo clínico.
 */
export function montarProntuarioLegado(
  linha: ProntuarioLegadoLinha,
): Record<string, unknown> | null {
  const tipoSanguineo = textoLegado(linha.tipo_sanguineo);
  const alertas = textoClinico(linha.alertas_clinicos);
  const observacoes = [
    textoClinico(linha.observacoes),
    tipoSanguineo && `Tipo sanguíneo: ${tipoSanguineo}`,
    alertas && `Alertas clínicos: ${alertas}`,
  ].filter(Boolean);
  const campos = {
    alergias: textoClinico(linha.alergias),
    medicamentosEmUso: textoClinico(linha.medicamentos_uso),
    doencasCronicas: textoClinico(linha.doencas_cronicas),
    cirurgiasAnteriores: textoClinico(linha.cirurgias_anteriores),
    historicoFamiliar: textoClinico(linha.antecedentes_familiares),
    observacoes: observacoes.length > 0 ? observacoes.join('\n\n') : null,
  };
  if (Object.values(campos).every((valor) => valor === null)) return null;
  return { ...campos, ...datasOriginais(linha.created_at, linha.updated_at) };
}

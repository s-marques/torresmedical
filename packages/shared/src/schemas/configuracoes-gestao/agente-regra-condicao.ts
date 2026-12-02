import { z } from 'zod';
import { traduzirValidacao } from '../../i18n/validacao';

/**
 * Condição de uma regra do agente (issue #297). Mantém o formato do legado (`regras_agente.condicao`):
 * `{ operador: 'AND' | 'OR', regras: [{ campo, op, valor }] }`. O catálogo de campos e operadores
 * é o que as 13 regras do legado usam; qualquer outro valor é rejeitado.
 */

export const AGENTE_CONDICAO_OPERADORES = ['AND', 'OR'] as const;
export const agenteCondicaoOperadorSchema = z.enum(AGENTE_CONDICAO_OPERADORES, {
  error: () => traduzirValidacao('validacao.agenteRegra.operadorInvalido'),
});
export type AgenteCondicaoOperador = z.infer<typeof agenteCondicaoOperadorSchema>;

export type AgenteCondicaoTipoCampo = 'texto' | 'numero';

/** Campos que a regra pode testar, com o tipo do valor que cada um recebe. */
export const AGENTE_CONDICAO_CAMPOS = {
  resposta_contem: 'texto',
  tool_name: 'texto',
  nome_paciente: 'texto',
  resposta_tamanho: 'numero',
  dia_semana: 'numero',
  hora_agendamento: 'numero',
} as const satisfies Record<string, AgenteCondicaoTipoCampo>;
export type AgenteCondicaoCampo = keyof typeof AGENTE_CONDICAO_CAMPOS;
export const AGENTE_CONDICAO_CAMPO_LISTA = Object.keys(AGENTE_CONDICAO_CAMPOS) as [
  AgenteCondicaoCampo,
  ...AgenteCondicaoCampo[],
];

export const AGENTE_CONDICAO_CAMPO_ROTULO: Record<AgenteCondicaoCampo, string> = {
  resposta_contem: 'Texto da resposta',
  tool_name: 'Ferramenta usada',
  nome_paciente: 'Nome do paciente',
  resposta_tamanho: 'Tamanho da resposta',
  dia_semana: 'Dia da semana (0 = segunda)',
  hora_agendamento: 'Hora do agendamento',
};

/** Operadores por tipo de campo. `is_null` não recebe valor. */
export const AGENTE_CONDICAO_OPERADORES_TEXTO = [
  'regex',
  'contains',
  'not_contains',
  '!=',
  'is_null',
] as const;
export const AGENTE_CONDICAO_OPERADORES_NUMERO = ['<', '>', '>='] as const;
export const AGENTE_CONDICAO_OPS = [
  ...AGENTE_CONDICAO_OPERADORES_TEXTO,
  ...AGENTE_CONDICAO_OPERADORES_NUMERO,
] as const;
export type AgenteCondicaoOp = (typeof AGENTE_CONDICAO_OPS)[number];

export const AGENTE_CONDICAO_OP_ROTULO: Record<AgenteCondicaoOp, string> = {
  regex: 'casa com a expressão',
  contains: 'contém',
  not_contains: 'não contém',
  '!=': 'é diferente de',
  is_null: 'não informado',
  '<': 'menor que',
  '>': 'maior que',
  '>=': 'maior ou igual a',
};

export function operadoresDoCampo(campo: AgenteCondicaoCampo): readonly AgenteCondicaoOp[] {
  return AGENTE_CONDICAO_CAMPOS[campo] === 'texto'
    ? AGENTE_CONDICAO_OPERADORES_TEXTO
    : AGENTE_CONDICAO_OPERADORES_NUMERO;
}

export const AGENTE_CONDICAO_REGRAS_MAX = 20;
export const AGENTE_CONDICAO_VALOR_MAX = 500;

function regexValida(valor: string): boolean {
  try {
    new RegExp(valor);
    return true;
  } catch {
    return false;
  }
}

export const agenteCondicaoRegraSchema = z
  .strictObject({
    campo: z.enum(AGENTE_CONDICAO_CAMPO_LISTA, {
      error: () => traduzirValidacao('validacao.agenteRegra.campoInvalido'),
    }),
    op: z.enum(AGENTE_CONDICAO_OPS, {
      error: () => traduzirValidacao('validacao.agenteRegra.operadorRegraInvalido'),
    }),
    valor: z.union([z.string(), z.number(), z.null()], {
      error: () => traduzirValidacao('validacao.agenteRegra.valorInvalido'),
    }),
  })
  .superRefine((regra, ctx) => {
    const invalido = (chave: string, path: 'op' | 'valor') =>
      ctx.addIssue({ code: 'custom', path: [path], message: traduzirValidacao(chave) });
    if (!operadoresDoCampo(regra.campo).includes(regra.op)) {
      invalido('validacao.agenteRegra.operadorIncompativel', 'op');
      return;
    }
    if (regra.op === 'is_null') {
      if (regra.valor !== null) invalido('validacao.agenteRegra.valorNaoPermitido', 'valor');
      return;
    }
    if (AGENTE_CONDICAO_CAMPOS[regra.campo] === 'numero') {
      if (typeof regra.valor !== 'number' || !Number.isFinite(regra.valor)) {
        invalido('validacao.agenteRegra.valorNumerico', 'valor');
      }
      return;
    }
    if (typeof regra.valor !== 'string' || regra.valor.length === 0) {
      invalido('validacao.agenteRegra.valorObrigatorio', 'valor');
    } else if (regra.valor.length > AGENTE_CONDICAO_VALOR_MAX) {
      ctx.addIssue({
        code: 'custom',
        path: ['valor'],
        message: traduzirValidacao('validacao.textoMax', { count: AGENTE_CONDICAO_VALOR_MAX }),
      });
    } else if (regra.op === 'regex' && !regexValida(regra.valor)) {
      invalido('validacao.agenteRegra.regexInvalida', 'valor');
    }
  });
export type AgenteCondicaoRegra = z.infer<typeof agenteCondicaoRegraSchema>;

export const agenteCondicaoSchema = z.strictObject({
  operador: agenteCondicaoOperadorSchema,
  regras: z
    .array(agenteCondicaoRegraSchema, {
      error: () => traduzirValidacao('validacao.agenteRegra.condicaoSemRegras'),
    })
    .min(1, { error: () => traduzirValidacao('validacao.agenteRegra.condicaoSemRegras') })
    .max(AGENTE_CONDICAO_REGRAS_MAX, {
      error: () => traduzirValidacao('validacao.itensMax', { count: AGENTE_CONDICAO_REGRAS_MAX }),
    }),
});
export type AgenteCondicao = z.infer<typeof agenteCondicaoSchema>;

/** Dados que o motor informa ao avaliar uma regra. Campo ausente conta como "não informado". */
export interface AgenteRegraContexto {
  respostaContem?: string | null;
  toolName?: string | null;
  nomePaciente?: string | null;
  respostaTamanho?: number | null;
  diaSemana?: number | null;
  horaAgendamento?: number | null;
}

const CAMPO_NO_CONTEXTO: Record<AgenteCondicaoCampo, keyof AgenteRegraContexto> = {
  resposta_contem: 'respostaContem',
  tool_name: 'toolName',
  nome_paciente: 'nomePaciente',
  resposta_tamanho: 'respostaTamanho',
  dia_semana: 'diaSemana',
  hora_agendamento: 'horaAgendamento',
};

function avaliarRegra(regra: AgenteCondicaoRegra, contexto: AgenteRegraContexto): boolean {
  const atual = contexto[CAMPO_NO_CONTEXTO[regra.campo]] ?? null;
  const alvo = regra.valor;
  switch (regra.op) {
    case 'is_null':
      return atual === null || atual === '';
    case 'contains':
      return typeof atual === 'string' && typeof alvo === 'string' && atual.includes(alvo);
    case 'not_contains':
      // Sem texto de resposta, não há o que conter: a regra não dispara.
      return typeof atual === 'string' && typeof alvo === 'string' && !atual.includes(alvo);
    case 'regex':
      return typeof atual === 'string' && typeof alvo === 'string' && new RegExp(alvo).test(atual);
    case '!=':
      return alvo !== atual;
    case '<':
      return typeof atual === 'number' && typeof alvo === 'number' && atual < alvo;
    case '>':
      return typeof atual === 'number' && typeof alvo === 'number' && atual > alvo;
    case '>=':
      return typeof atual === 'number' && typeof alvo === 'number' && atual >= alvo;
  }
}

/** Avalia a condição com AND/OR. Condição sem regras nunca dispara. */
export function avaliarCondicaoAgente(
  condicao: AgenteCondicao,
  contexto: AgenteRegraContexto,
): boolean {
  if (condicao.regras.length === 0) return false;
  const resultados = condicao.regras.map((regra) => avaliarRegra(regra, contexto));
  return condicao.operador === 'AND' ? resultados.every(Boolean) : resultados.some(Boolean);
}

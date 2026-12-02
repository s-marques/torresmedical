import {
  agenteCondicaoSchema,
  avaliarCondicaoAgente,
  type AgenteRegraAcao,
  type AgenteRegraContexto,
  type AgenteRegraModo,
} from '@torres/shared';

/** Campos da regra que o motor precisa (`condicao` vem do jsonb, ainda sem tipo). */
export interface RegraParaAvaliar {
  id: string;
  nome: string;
  ativo: boolean;
  modo: AgenteRegraModo;
  acao: AgenteRegraAcao;
  ordem: number;
  condicao: unknown;
  mensagemCliente: string | null;
  mensagemLog: string | null;
}

export interface ResultadoRegra {
  regraId: string;
  nome: string;
  /** A condição foi atendida. */
  disparou: boolean;
  /** Só `true` com a regra em modo ATIVO: em observação a regra apenas registra. */
  aplicar: boolean;
  acao: AgenteRegraAcao;
  /** Texto que substitui a resposta ao cliente (só quando `aplicar` e a ação não é ALERTAR). */
  mensagemCliente: string | null;
  mensagemLog: string | null;
}

/**
 * Avalia uma regra do agente com o contexto da resposta ou da ferramenta (issue #297).
 * Regra inativa, ou com condição fora do formato, não dispara. Em modo OBSERVACAO ela dispara
 * (para o log) mas `aplicar` é falso: a resposta ao cliente não muda.
 */
export function avaliarRegraAgente(
  regra: RegraParaAvaliar,
  contexto: AgenteRegraContexto,
): ResultadoRegra {
  const condicao = agenteCondicaoSchema.safeParse(regra.condicao);
  const disparou =
    regra.ativo && condicao.success && avaliarCondicaoAgente(condicao.data, contexto);
  const aplicar = disparou && regra.modo === 'ATIVO';
  return {
    regraId: regra.id,
    nome: regra.nome,
    disparou,
    aplicar,
    acao: regra.acao,
    mensagemCliente: aplicar && regra.acao !== 'ALERTAR' ? regra.mensagemCliente : null,
    mensagemLog: disparou ? regra.mensagemLog : null,
  };
}

/** Avalia as regras na ordem (`ordem` crescente) e devolve só as que dispararam. */
export function avaliarRegrasAgente(
  regras: readonly RegraParaAvaliar[],
  contexto: AgenteRegraContexto,
): ResultadoRegra[] {
  return [...regras]
    .sort((a, b) => a.ordem - b.ordem)
    .map((regra) => avaliarRegraAgente(regra, contexto))
    .filter((resultado) => resultado.disparou);
}

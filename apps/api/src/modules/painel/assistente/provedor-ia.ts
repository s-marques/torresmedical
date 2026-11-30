/** Provedor de IA do Assistente Inteligente (issue #59): isola o SDK do resto do módulo. */
export const PROVEDOR_IA = Symbol('PROVEDOR_IA');

export type PapelProvedorIa = 'user' | 'assistant';

export interface MensagemProvedorIa {
  papel: PapelProvedorIa;
  conteudo: string;
}

/**
 * Consulta fixa que o modelo pode pedir. O modelo nunca acessa o banco: só chama estas
 * ferramentas, que usam os services dos módulos e já aplicam permissão e escopo do usuário.
 * O resultado volta ao modelo como JSON, então não leva mais dado do que a resposta precisa.
 */
export interface FerramentaIa {
  nome: string;
  descricao: string;
  /** JSON Schema dos argumentos (objeto). */
  parametros: Record<string, unknown>;
  executar(argumentos: Record<string, unknown>): Promise<unknown>;
}

/** Ajustes opcionais da chamada. Sem eles valem os padrões do provedor (Assistente Inteligente). */
export interface OpcoesChamadaIa {
  modelo?: string;
  temperatura?: number;
  maxTokens?: number;
  /** Pede ao modelo uma resposta que seja um objeto JSON (usado pela IA do WhatsApp, #174). */
  respostaJson?: boolean;
}

export interface EntradaProvedorIa {
  instrucoes: string;
  historico: readonly MensagemProvedorIa[];
  ferramentas: readonly FerramentaIa[];
  opcoes?: OpcoesChamadaIa;
}

export interface ProvedorIa {
  /** Gera a resposta em texto, executando as ferramentas que o modelo pedir. */
  responder(entrada: EntradaProvedorIa): Promise<string>;
}

/** O provedor não está configurado ou não respondeu. O motivo vai só para o log, sem conteúdo. */
export class ProvedorIaIndisponivelError extends Error {}

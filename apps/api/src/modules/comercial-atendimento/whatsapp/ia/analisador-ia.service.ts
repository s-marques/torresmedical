import { Inject, Injectable, Logger } from '@nestjs/common';
import { respostaIaSchema, type RespostaIa } from '@torres/shared';
import {
  PROVEDOR_IA,
  ProvedorIaIndisponivelError,
  type MensagemProvedorIa,
  type ProvedorIa,
} from '../../../painel/assistente/provedor-ia';
import type { InstrucaoAtivaDoAgente } from '../../../configuracoes-gestao/instrucoes-agente/agente-instrucoes.service';
import { montarInstrucoesIa, type ContextoDoPrompt } from './prompt-ia';

export type ResultadoAnaliseIa =
  | { tipo: 'ok'; resposta: RespostaIa }
  /** Provedor sem chave, fora do ar ou com erro: a conversa vai para a recepção. */
  | { tipo: 'indisponivel' }
  /** O modelo respondeu algo que não é o JSON combinado. */
  | { tipo: 'invalida' };

export interface EntradaAnaliseIa extends ContextoDoPrompt {
  instrucao: InstrucaoAtivaDoAgente;
  historico: readonly MensagemProvedorIa[];
}

/** Extrai o objeto JSON, mesmo que o modelo o embrulhe em ```json. */
export function extrairJson(texto: string): unknown {
  const limpo = texto
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '');
  try {
    return JSON.parse(limpo);
  } catch {
    return null;
  }
}

/**
 * Pede ao modelo a intenção e a resposta de uma mensagem. Fica isolado do banco: recebe o
 * contexto pronto e devolve um resultado tipado. O conteúdo da conversa nunca vai para o log.
 */
@Injectable()
export class AnalisadorIaService {
  private readonly logger = new Logger(AnalisadorIaService.name);

  constructor(@Inject(PROVEDOR_IA) private readonly provedor: ProvedorIa) {}

  async analisar(entrada: EntradaAnaliseIa): Promise<ResultadoAnaliseIa> {
    let texto: string;
    try {
      texto = await this.provedor.responder({
        instrucoes: montarInstrucoesIa(entrada),
        historico: entrada.historico,
        ferramentas: [],
        opcoes: {
          modelo: entrada.instrucao.modelo,
          temperatura: entrada.instrucao.temperatura,
          maxTokens: entrada.instrucao.maxTokens,
          respostaJson: true,
        },
      });
    } catch (erro) {
      // Só o tipo do erro: a mensagem do provedor pode trazer trechos do pedido.
      const motivo = erro instanceof ProvedorIaIndisponivelError ? erro.message : 'erro inesperado';
      this.logger.warn(`IA do WhatsApp indisponível (${motivo})`);
      return { tipo: 'indisponivel' };
    }
    const resultado = respostaIaSchema.safeParse(extrairJson(texto));
    if (!resultado.success) {
      this.logger.warn('IA do WhatsApp devolveu uma resposta fora do formato combinado');
      return { tipo: 'invalida' };
    }
    return { tipo: 'ok', resposta: resultado.data };
  }
}

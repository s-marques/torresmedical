import OpenAI from 'openai';
import type {
  ChatCompletionMessageParam,
  ChatCompletionTool,
} from 'openai/resources/chat/completions';
import {
  ProvedorIaIndisponivelError,
  type EntradaProvedorIa,
  type FerramentaIa,
  type OpcoesChamadaIa,
  type ProvedorIa,
} from './provedor-ia';

export interface ConfigOpenAi {
  apiKey: string | undefined;
  modelo: string;
  timeoutMs: number;
  /** Teto de idas e voltas com ferramentas por pergunta. */
  maxPassos: number;
}

export function carregarConfigOpenAi(env: NodeJS.ProcessEnv): ConfigOpenAi {
  return {
    apiKey: env.OPENAI_API_KEY?.trim() || undefined,
    modelo: env.OPENAI_MODEL?.trim() || 'gpt-4o-mini',
    timeoutMs: Number(env.OPENAI_TIMEOUT_MS) || 30_000,
    maxPassos: Number(env.OPENAI_MAX_PASSOS) || 4,
  };
}

function comoTool(ferramenta: FerramentaIa): ChatCompletionTool {
  return {
    type: 'function',
    function: {
      name: ferramenta.nome,
      description: ferramenta.descricao,
      parameters: ferramenta.parametros,
    },
  };
}

function lerArgumentos(json: string): Record<string, unknown> {
  try {
    const valor: unknown = JSON.parse(json || '{}');
    return valor && typeof valor === 'object' && !Array.isArray(valor)
      ? (valor as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

/**
 * Provedor OpenAI (Chat Completions com function calling). Sem `OPENAI_API_KEY` o provedor fica
 * indisponível e o assistente responde 503, sem tocar na rede.
 */
export class ProvedorOpenAi implements ProvedorIa {
  private readonly cliente: OpenAI | null;

  constructor(private readonly config: ConfigOpenAi) {
    this.cliente = config.apiKey
      ? new OpenAI({ apiKey: config.apiKey, timeout: config.timeoutMs, maxRetries: 1 })
      : null;
  }

  async responder({
    instrucoes,
    historico,
    ferramentas,
    opcoes,
  }: EntradaProvedorIa): Promise<string> {
    if (!this.cliente) throw new ProvedorIaIndisponivelError('OPENAI_API_KEY não configurada');
    const mensagens: ChatCompletionMessageParam[] = [
      { role: 'system', content: instrucoes },
      ...historico.map((m): ChatCompletionMessageParam => ({
        role: m.papel,
        content: m.conteudo,
      })),
    ];
    const tools = ferramentas.map(comoTool);

    for (let passo = 0; passo < this.config.maxPassos; passo++) {
      // No último passo as ferramentas saem, para o modelo fechar a resposta com o que já tem.
      const ultimo = passo === this.config.maxPassos - 1;
      const completion = await this.chamar(mensagens, ultimo ? [] : tools, opcoes);
      const mensagem = completion.choices[0]?.message;
      if (!mensagem) throw new ProvedorIaIndisponivelError('resposta vazia do provedor');

      const chamadas = mensagem.tool_calls ?? [];
      if (chamadas.length === 0) {
        const texto = mensagem.content?.trim();
        if (!texto) throw new ProvedorIaIndisponivelError('resposta sem texto');
        return texto;
      }
      mensagens.push(mensagem);
      for (const chamada of chamadas) {
        if (chamada.type !== 'function') continue;
        mensagens.push({
          role: 'tool',
          tool_call_id: chamada.id,
          content: JSON.stringify(
            await this.executar(ferramentas, chamada.function.name, chamada.function.arguments),
          ),
        });
      }
    }
    throw new ProvedorIaIndisponivelError('limite de passos excedido');
  }

  private async chamar(
    mensagens: ChatCompletionMessageParam[],
    tools: ChatCompletionTool[],
    opcoes?: OpcoesChamadaIa,
  ) {
    try {
      return await this.cliente!.chat.completions.create({
        model: opcoes?.modelo ?? this.config.modelo,
        messages: mensagens,
        temperature: opcoes?.temperatura ?? 0.2,
        ...(opcoes?.maxTokens ? { max_completion_tokens: opcoes.maxTokens } : {}),
        ...(opcoes?.respostaJson ? { response_format: { type: 'json_object' as const } } : {}),
        ...(tools.length > 0 ? { tools } : {}),
      });
    } catch (erro) {
      // Só o tipo do erro: a mensagem do SDK pode trazer trechos do pedido.
      throw new ProvedorIaIndisponivelError(
        `falha na chamada ao provedor (${erro instanceof Error ? erro.name : 'erro'})`,
      );
    }
  }

  private async executar(
    ferramentas: readonly FerramentaIa[],
    nome: string,
    argumentos: string,
  ): Promise<unknown> {
    const ferramenta = ferramentas.find((f) => f.nome === nome);
    if (!ferramenta) return { erro: 'ferramenta desconhecida' };
    try {
      return await ferramenta.executar(lerArgumentos(argumentos));
    } catch {
      return { erro: 'não foi possível consultar este dado agora' };
    }
  }
}

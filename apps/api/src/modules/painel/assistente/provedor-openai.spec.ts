import { ProvedorIaIndisponivelError, type FerramentaIa } from './provedor-ia';
import { carregarConfigOpenAi, ProvedorOpenAi, type ConfigOpenAi } from './provedor-openai';

const create = jest.fn();
jest.mock('openai', () => ({
  __esModule: true,
  default: jest.fn().mockImplementation(() => ({ chat: { completions: { create } } })),
}));

const CONFIG: ConfigOpenAi = {
  apiKey: 'chave-de-teste',
  modelo: 'modelo-teste',
  timeoutMs: 1000,
  maxPassos: 3,
};
const ENTRADA = { instrucoes: 'regras', historico: [{ papel: 'user' as const, conteudo: 'Oi' }] };

const texto = (content: string) => ({ choices: [{ message: { role: 'assistant', content } }] });
const chamada = (name: string, args: string) => ({
  choices: [
    {
      message: {
        role: 'assistant',
        content: null,
        tool_calls: [{ id: 'c1', type: 'function', function: { name, arguments: args } }],
      },
    },
  ],
});

function ferramenta(executar: FerramentaIa['executar']): FerramentaIa {
  return { nome: 'total', descricao: 'Total', parametros: { type: 'object' }, executar };
}

describe('ProvedorOpenAi', () => {
  beforeEach(() => create.mockReset());

  it('sem chave fica indisponível, sem chamar a rede', async () => {
    const provedor = new ProvedorOpenAi({ ...CONFIG, apiKey: undefined });
    await expect(provedor.responder({ ...ENTRADA, ferramentas: [] })).rejects.toBeInstanceOf(
      ProvedorIaIndisponivelError,
    );
    expect(create).not.toHaveBeenCalled();
  });

  it('devolve o texto do modelo, com as instruções e o histórico', async () => {
    create.mockResolvedValueOnce(texto('  Olá!  '));

    const resposta = await new ProvedorOpenAi(CONFIG).responder({ ...ENTRADA, ferramentas: [] });

    expect(resposta).toBe('Olá!');
    const pedido = create.mock.calls[0]![0];
    expect(pedido.model).toBe('modelo-teste');
    expect(pedido.messages).toEqual([
      { role: 'system', content: 'regras' },
      { role: 'user', content: 'Oi' },
    ]);
    expect(pedido.tools).toBeUndefined();
  });

  it('executa a ferramenta pedida e devolve o resultado ao modelo', async () => {
    create
      .mockResolvedValueOnce(chamada('total', '{"mes":"2026-11"}'))
      .mockResolvedValueOnce(texto('São 7.'));
    const executar = jest.fn().mockResolvedValue({ total: 7 });

    const resposta = await new ProvedorOpenAi(CONFIG).responder({
      ...ENTRADA,
      ferramentas: [ferramenta(executar)],
    });

    expect(resposta).toBe('São 7.');
    expect(executar).toHaveBeenCalledWith({ mes: '2026-11' });
    const segundo = create.mock.calls[1]![0].messages;
    expect(segundo.at(-1)).toEqual({ role: 'tool', tool_call_id: 'c1', content: '{"total":7}' });
  });

  it('argumentos inválidos viram objeto vazio e ferramenta desconhecida vira erro para o modelo', async () => {
    create
      .mockResolvedValueOnce(chamada('total', 'não é json'))
      .mockResolvedValueOnce(chamada('inexistente', '[]'))
      .mockResolvedValueOnce(texto('Pronto.'));
    const executar = jest.fn().mockResolvedValue({});

    await new ProvedorOpenAi(CONFIG).responder({ ...ENTRADA, ferramentas: [ferramenta(executar)] });

    expect(executar).toHaveBeenCalledWith({});
    const ultima = create.mock.calls[2]![0].messages.at(-1);
    expect(ultima.content).toBe('{"erro":"ferramenta desconhecida"}');
  });

  it('falha da ferramenta não derruba a resposta nem vaza a mensagem do erro', async () => {
    create.mockResolvedValueOnce(chamada('total', '{}')).mockResolvedValueOnce(texto('Sem dados.'));
    const executar = jest.fn().mockRejectedValue(new Error('dado pessoal no erro'));

    const resposta = await new ProvedorOpenAi(CONFIG).responder({
      ...ENTRADA,
      ferramentas: [ferramenta(executar)],
    });

    expect(resposta).toBe('Sem dados.');
    const enviado = JSON.stringify(create.mock.calls[1]![0].messages);
    expect(enviado).not.toContain('dado pessoal no erro');
  });

  it('no último passo tira as ferramentas e, se ainda pedir uma, desiste', async () => {
    create.mockResolvedValue(chamada('total', '{}'));
    const executar = jest.fn().mockResolvedValue({});

    await expect(
      new ProvedorOpenAi(CONFIG).responder({ ...ENTRADA, ferramentas: [ferramenta(executar)] }),
    ).rejects.toThrow('limite de passos excedido');

    expect(create.mock.calls[0]![0].tools).toHaveLength(1);
    expect(create.mock.calls[2]![0].tools).toBeUndefined();
  });

  it('erro do SDK vira indisponível só com o nome do erro', async () => {
    create.mockRejectedValue(new TypeError('trecho do pedido com dado pessoal'));

    const erro = await new ProvedorOpenAi(CONFIG)
      .responder({ ...ENTRADA, ferramentas: [] })
      .catch((e: unknown) => e);

    expect(erro).toBeInstanceOf(ProvedorIaIndisponivelError);
    expect((erro as Error).message).toBe('falha na chamada ao provedor (TypeError)');
  });

  it.each([
    ['sem escolhas', { choices: [] }],
    ['sem texto', texto('   ')],
  ])('resposta %s do provedor é indisponível', async (_nome, resposta) => {
    create.mockResolvedValue(resposta);
    await expect(
      new ProvedorOpenAi(CONFIG).responder({ ...ENTRADA, ferramentas: [] }),
    ).rejects.toBeInstanceOf(ProvedorIaIndisponivelError);
  });
});

describe('carregarConfigOpenAi', () => {
  it('usa os padrões quando o ambiente está vazio', () => {
    expect(carregarConfigOpenAi({})).toEqual({
      apiKey: undefined,
      modelo: 'gpt-4o-mini',
      timeoutMs: 30_000,
      maxPassos: 4,
    });
  });

  it('lê as variáveis do ambiente', () => {
    expect(
      carregarConfigOpenAi({
        OPENAI_API_KEY: ' k ',
        OPENAI_MODEL: 'outro',
        OPENAI_TIMEOUT_MS: '5000',
        OPENAI_MAX_PASSOS: '2',
      }),
    ).toEqual({ apiKey: 'k', modelo: 'outro', timeoutMs: 5000, maxPassos: 2 });
  });
});

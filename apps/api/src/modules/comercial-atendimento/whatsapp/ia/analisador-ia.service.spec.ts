import {
  ProvedorIaIndisponivelError,
  type ProvedorIa,
} from '../../../painel/assistente/provedor-ia';
import { AnalisadorIaService, extrairJson } from './analisador-ia.service';

const ENTRADA = {
  instrucao: {
    id: 'i1',
    modelo: 'modelo-x',
    temperatura: 0.3,
    maxTokens: 400,
    systemPrompt: 'Script',
  },
  extras: [],
  documentos: [],
  historico: [{ papel: 'user' as const, conteudo: 'Qual o endereço?' }],
  primeiraResposta: true,
  pacienteCadastrado: false,
};

function setup(saida: string | Error) {
  const responder = jest
    .fn()
    .mockImplementation(() =>
      saida instanceof Error ? Promise.reject(saida) : Promise.resolve(saida),
    );
  const servico = new AnalisadorIaService({ responder } as unknown as ProvedorIa);
  return { servico, responder };
}

describe('AnalisadorIaService', () => {
  it('pede JSON, sem ferramentas, com os ajustes da instrução publicada', async () => {
    const { servico, responder } = setup(
      JSON.stringify({
        intencao: 'LOCALIZACAO',
        resposta: 'Rua Fictícia, 100.',
        sabeResponder: true,
      }),
    );
    const resultado = await servico.analisar(ENTRADA);
    expect(resultado).toMatchObject({ tipo: 'ok', resposta: { intencao: 'LOCALIZACAO' } });
    expect(responder).toHaveBeenCalledWith(
      expect.objectContaining({
        ferramentas: [],
        historico: ENTRADA.historico,
        opcoes: { modelo: 'modelo-x', temperatura: 0.3, maxTokens: 400, respostaJson: true },
      }),
    );
  });

  it('aceita o JSON embrulhado em bloco de código', async () => {
    const { servico } = setup(
      '```json\n{"intencao":"OUTRO","resposta":"","sabeResponder":false}\n```',
    );
    expect(await servico.analisar(ENTRADA)).toMatchObject({ tipo: 'ok' });
  });

  it('provedor fora do ar vira "indisponivel"', async () => {
    const { servico } = setup(new ProvedorIaIndisponivelError('sem chave'));
    expect(await servico.analisar(ENTRADA)).toEqual({ tipo: 'indisponivel' });
  });

  it('erro inesperado também vira "indisponivel"', async () => {
    const { servico } = setup(new Error('boom'));
    expect(await servico.analisar(ENTRADA)).toEqual({ tipo: 'indisponivel' });
  });

  it.each(['não é json', '{"intencao":"DIAGNOSTICAR","resposta":"x","sabeResponder":true}', '[]'])(
    'resposta fora do formato vira "invalida": %s',
    async (texto) => {
      const { servico } = setup(texto);
      expect(await servico.analisar(ENTRADA)).toEqual({ tipo: 'invalida' });
    },
  );
});

describe('extrairJson', () => {
  it('devolve null para texto que não é JSON', () => {
    expect(extrairJson('olá')).toBeNull();
  });
});

import {
  avaliarRegraAgente,
  avaliarRegrasAgente,
  type RegraParaAvaliar,
} from './agente-regra-motor';

const CONDICAO_TAMANHO = {
  operador: 'AND',
  regras: [{ campo: 'resposta_tamanho', op: '>', valor: 600 }],
};

function regra(extra: Partial<RegraParaAvaliar> = {}): RegraParaAvaliar {
  return {
    id: 'r1',
    nome: 'resposta_breve_limite_tamanho',
    ativo: true,
    modo: 'ATIVO',
    acao: 'BLOQUEAR',
    ordem: 0,
    condicao: CONDICAO_TAMANHO,
    mensagemCliente: 'Vou responder de forma mais breve.',
    mensagemLog: 'Mensagem bloqueada por exceder o tamanho.',
    ...extra,
  };
}

describe('avaliarRegraAgente', () => {
  it('modo ATIVO: dispara e aplica a ação com a mensagem ao cliente', () => {
    const r = avaliarRegraAgente(regra(), { respostaTamanho: 700 });
    expect(r).toMatchObject({
      disparou: true,
      aplicar: true,
      mensagemCliente: 'Vou responder de forma mais breve.',
      mensagemLog: 'Mensagem bloqueada por exceder o tamanho.',
    });
  });

  it('modo OBSERVACAO: dispara só para o log e não aplica nem troca a resposta', () => {
    const r = avaliarRegraAgente(regra({ modo: 'OBSERVACAO' }), { respostaTamanho: 700 });
    expect(r).toMatchObject({
      disparou: true,
      aplicar: false,
      mensagemCliente: null,
      mensagemLog: 'Mensagem bloqueada por exceder o tamanho.',
    });
  });

  it('ALERTAR ativo aplica, mas não substitui a resposta ao cliente', () => {
    const r = avaliarRegraAgente(regra({ acao: 'ALERTAR' }), { respostaTamanho: 700 });
    expect(r).toMatchObject({ disparou: true, aplicar: true, mensagemCliente: null });
  });

  it('não dispara quando a condição não é atendida', () => {
    const r = avaliarRegraAgente(regra(), { respostaTamanho: 100 });
    expect(r).toMatchObject({ disparou: false, aplicar: false, mensagemLog: null });
  });

  it('regra inativa ou com condição fora do formato nunca dispara', () => {
    expect(avaliarRegraAgente(regra({ ativo: false }), { respostaTamanho: 700 }).disparou).toBe(
      false,
    );
    expect(
      avaliarRegraAgente(regra({ condicao: { operador: 'AND', regras: [] } }), {
        respostaTamanho: 700,
      }).disparou,
    ).toBe(false);
    expect(avaliarRegraAgente(regra({ condicao: 'lixo' }), {}).disparou).toBe(false);
  });

  it('avaliarRegrasAgente: respeita a ordem e devolve só as disparadas', () => {
    const resultados = avaliarRegrasAgente(
      [
        regra({ id: 'b', ordem: 2 }),
        regra({ id: 'a', ordem: 1, modo: 'OBSERVACAO' }),
        regra({ id: 'c', ordem: 0, condicao: { operador: 'OR', regras: [] } }),
      ],
      { respostaTamanho: 700 },
    );
    expect(resultados.map((r) => r.regraId)).toEqual(['a', 'b']);
  });
});

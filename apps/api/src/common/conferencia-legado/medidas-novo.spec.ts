import type { Medida } from './medidas';
import { medidasNovo, todasAsLinhas, type ApiSistemaNovo } from './medidas-novo';

type Query = Readonly<Record<string, string | number>>;

const pagina = (data: unknown[], page = 1, totalPages = 1, total = data.length) => ({
  data,
  meta: { page, pageSize: 100, total, totalPages },
});

function apiFalsa(respostas: Record<string, (query: Query) => unknown>) {
  const chamadas: { caminho: string; query: Query }[] = [];
  const api: ApiSistemaNovo = {
    get: <T>(caminho: string, query: Query) => {
      chamadas.push({ caminho, query });
      const resposta = respostas[caminho];
      if (!resposta) return Promise.reject(new Error(`inesperado: ${caminho}`));
      return Promise.resolve(resposta(query) as T);
    },
  };
  return { api, chamadas };
}

const valor = (medidas: Medida[], metrica: string) =>
  medidas.find((m) => m.metrica === metrica)?.valor;

describe('todasAsLinhas', () => {
  it('percorre todas as páginas com o pageSize máximo', async () => {
    const { api, chamadas } = apiFalsa({
      '/x': (q) => pagina([q.page], Number(q.page), 3),
    });
    await expect(todasAsLinhas(api, '/x', { de: '2026-06-01' })).resolves.toEqual([1, 2, 3]);
    expect(chamadas.map((c) => c.query)).toEqual([
      { de: '2026-06-01', page: 1, pageSize: 100 },
      { de: '2026-06-01', page: 2, pageSize: 100 },
      { de: '2026-06-01', page: 3, pageSize: 100 },
    ]);
  });

  it('para na primeira página quando não há resultado', async () => {
    const { api } = apiFalsa({ '/x': () => pagina([], 1, 0) });
    await expect(todasAsLinhas(api, '/x', {})).resolves.toEqual([]);
  });
});

describe('medidasNovo', () => {
  it('lê os relatórios e telas do sistema novo e monta as medidas', async () => {
    const { api, chamadas } = apiFalsa({
      '/financeiro/relatorios/FIN-22': () =>
        pagina([
          { mes: '2026-06', faturamento: 1000.1, recebido: 500 },
          { mes: '2026-07', faturamento: 500.4, recebido: 400 },
        ]),
      '/financeiro/relatorios/FIN-23': () =>
        pagina([
          { secao: 'Receitas', codigo: '1.01', conta: 'Consultas', valor: 1500.5 },
          { secao: 'Despesas', codigo: '2.01', conta: 'Aluguel', valor: 400.25 },
          { secao: 'Resultado', codigo: '', conta: 'Receitas menos despesas', valor: 1100.25 },
        ]),
      '/financeiro/relatorios/FIN-24': () =>
        pagina([
          { codigo: '1.01', conta: 'Consultas', tipo: 'Receita', lancamentos: 3, valor: 1500.5 },
          {
            codigo: '',
            conta: 'Sem conta contábil',
            tipo: 'Despesa',
            lancamentos: 1,
            valor: 400.25,
          },
        ]),
      '/configuracoes-gestao/relatorios/GES-03': () =>
        pagina([{ sala: 'Sala 1', diasNoPeriodo: 30, diasOcupados: 30, taxaOcupacao: 100 }]),
      '/configuracoes-gestao/relatorios/GES-05': () => pagina([{}], 1, 4, 4),
      '/compras-estoque/relatorios/EST-05': () =>
        pagina([
          { produto: 'Luva', saldo: 10, valorEmEstoque: 300 },
          { produto: 'Gaze', saldo: 2.5, valorEmEstoque: 30 },
        ]),
      '/comercial-atendimento/pesquisa-nps/resumo': () => ({
        enviadas: 10,
        respondidas: 9,
        score: 56,
      }),
      '/gestao-profissionais/contratos-sala': () =>
        pagina([
          { dataInicio: '2026-01-01', dataFim: null, valorTotalMensal: 1000.1 },
          { dataInicio: '2026-01-01', dataFim: '2026-05-31', valorTotalMensal: 999 },
          { dataInicio: '2026-06-15', dataFim: '2026-12-31', valorTotalMensal: 200.2 },
        ]),
    });

    const medidas = await medidasNovo(api, { de: '2026-06-01', ate: '2026-06-30' });

    expect(valor(medidas, 'faturamento')).toBe(1500.5);
    expect(valor(medidas, 'recebido')).toBe(900);
    expect(valor(medidas, 'receitas')).toBe(1500.5);
    expect(valor(medidas, 'despesas')).toBe(400.25);
    expect(valor(medidas, 'resultado')).toBe(1100.25);
    expect(valor(medidas, 'receita 1.01: valor')).toBe(1500.5);
    expect(valor(medidas, 'despesa (sem conta): lançamentos')).toBe(1);
    expect(valor(medidas, 'sala sala 1: dias ocupados')).toBe(30);
    expect(valor(medidas, 'cancelamentos')).toBe(4);
    expect(valor(medidas, 'produtos')).toBe(2);
    expect(valor(medidas, 'saldo')).toBe(12.5);
    expect(valor(medidas, 'valor em estoque')).toBe(330);
    expect(valor(medidas, 'score')).toBe(56);
    expect(valor(medidas, 'respondidas')).toBe(9);
    expect(valor(medidas, 'contratos vigentes')).toBe(2);
    expect(valor(medidas, 'valor mensal')).toBe(1200.3);

    const query = (caminho: string) => chamadas.find((c) => c.caminho === caminho)?.query;
    expect(query('/financeiro/relatorios/FIN-22')).toMatchObject({
      de: '2026-06-01',
      ate: '2026-06-30',
    });
    expect(query('/configuracoes-gestao/relatorios/GES-05')).toEqual({
      de: '2026-06-01',
      ate: '2026-06-30',
      page: 1,
      pageSize: 1,
    });
    expect(query('/comercial-atendimento/pesquisa-nps/resumo')).toEqual({
      de: '2026-06-01',
      ate: '2026-06-30',
    });
    expect(query('/gestao-profissionais/contratos-sala')).toMatchObject({ status: 'ATIVO' });
  });
});

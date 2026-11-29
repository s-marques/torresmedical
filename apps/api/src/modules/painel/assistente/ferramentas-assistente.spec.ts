import { escopoFalso } from '../../../../test/utils/escopo-falso';
import type { Permissao } from '@torres/shared';
import { FerramentasAssistente } from './ferramentas-assistente';

function criar(permissoes: Permissao[], escopo = escopoFalso()) {
  const recepcao = {
    resumoDoDia: jest.fn().mockResolvedValue({
      porStatus: { CONFIRMADO: 3, AGENDADO: 2, CANCELADO: 4, REAGENDAR: 1 },
      profissionaisComAtendimento: 2,
    }),
  };
  const indicadores = {
    obter: jest.fn().mockResolvedValue({
      mes: '2026-11',
      mesAnterior: '2026-10',
      indicadores: [
        { id: 'receita-avulsa', valor: 1, anterior: 1 },
        { id: 'faturamento-total', valor: 15000.5, anterior: 12000 },
      ],
    }),
  };
  const service = new FerramentasAssistente(
    recepcao as never,
    indicadores as never,
    escopo as never,
  );
  return { ferramentas: service.para({ permissoes: new Set(permissoes) }), recepcao, indicadores };
}

const achar = (lista: ReturnType<typeof criar>['ferramentas'], nome: string) =>
  lista.find((f) => f.nome === nome)!;

describe('FerramentasAssistente', () => {
  it('agendamentos de hoje: cancelados e a reagendar não contam como agendados', async () => {
    const { ferramentas } = criar([]);

    const resultado = await achar(ferramentas, 'agendamentos_hoje').executar({});

    expect(resultado).toMatchObject({
      agendados: 5,
      porStatus: { CONFIRMADO: 3, AGENDADO: 2, CANCELADO: 4, REAGENDAR: 1 },
      profissionaisComAtendimento: 2,
    });
  });

  it('oferece o faturamento só com a permissão e fora do escopo restrito', () => {
    expect(criar([]).ferramentas.map((f) => f.nome)).toEqual(['agendamentos_hoje']);
    expect(criar(['financeiro.indicadores.ver']).ferramentas.map((f) => f.nome)).toEqual([
      'agendamentos_hoje',
      'faturamento_mes',
    ]);
    expect(
      criar(['financeiro.indicadores.ver'], escopoFalso(['p1'])).ferramentas.map((f) => f.nome),
    ).toEqual(['agendamentos_hoje']);
  });

  it('faturamento do mês: devolve só o total e o do mês anterior', async () => {
    const { ferramentas, indicadores } = criar(['financeiro.indicadores.ver']);

    const resultado = await achar(ferramentas, 'faturamento_mes').executar({ mes: '2026-11' });

    expect(indicadores.obter).toHaveBeenCalledWith({ mes: '2026-11' });
    expect(resultado).toEqual({
      mes: '2026-11',
      faturamentoTotal: 15000.5,
      mesAnterior: '2026-10',
      faturamentoMesAnterior: 12000,
      moeda: 'BRL',
    });
  });

  it('mês inválido ou ausente cai no mês atual', async () => {
    const { ferramentas, indicadores } = criar(['financeiro.indicadores.ver']);

    await achar(ferramentas, 'faturamento_mes').executar({ mes: '13-2026' });
    await achar(ferramentas, 'faturamento_mes').executar({});

    expect(indicadores.obter).toHaveBeenNthCalledWith(1, { mes: undefined });
    expect(indicadores.obter).toHaveBeenNthCalledWith(2, { mes: undefined });
  });
});

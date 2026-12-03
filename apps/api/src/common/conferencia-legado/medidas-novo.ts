import { PAGE_SIZE_MAX } from '@torres/shared';
import {
  medida,
  metricaConta,
  metricaSala,
  RELATORIO,
  somar,
  vigenteNoPeriodo,
  type Medida,
  type PeriodoConferencia,
} from './medidas';

/**
 * Medidas do sistema novo lidas pela própria API (os mesmos endpoints das telas): a conferência
 * testa o relatório que o usuário vê, com as regras e permissões dele. Só faz `GET`.
 */
export interface ApiSistemaNovo {
  /** `caminho` sem o prefixo `/api` (ex.: `/financeiro/relatorios/FIN-22`). */
  get<T>(caminho: string, query: Readonly<Record<string, string | number>>): Promise<T>;
}

interface Pagina<T> {
  data: T[];
  meta: { page: number; totalPages: number; total: number };
}

/** Todas as páginas de uma listagem ou relatório (`pageSize` no máximo permitido). */
export async function todasAsLinhas<T>(
  api: ApiSistemaNovo,
  caminho: string,
  query: Readonly<Record<string, string | number>>,
): Promise<T[]> {
  const linhas: T[] = [];
  for (let page = 1; ; page++) {
    const pagina = await api.get<Pagina<T>>(caminho, { ...query, page, pageSize: PAGE_SIZE_MAX });
    linhas.push(...pagina.data);
    if (page >= pagina.meta.totalPages) return linhas;
  }
}

interface LinhaReceitaTotal {
  faturamento: number;
  recebido: number;
}
interface LinhaDre {
  secao: 'Receitas' | 'Despesas' | 'Resultado';
  valor: number;
}
interface LinhaContaContabil {
  codigo: string;
  tipo: 'Receita' | 'Despesa';
  lancamentos: number;
  valor: number;
}
interface LinhaOcupacao {
  sala: string;
  diasOcupados: number;
}
interface LinhaPosicao {
  saldo: number;
  valorEmEstoque: number;
}
interface ResumoNps {
  enviadas: number;
  respondidas: number;
  score: number;
}
interface Contrato {
  dataInicio: string;
  dataFim: string | null;
  valorTotalMensal: number;
}

export async function medidasNovo(
  api: ApiSistemaNovo,
  periodo: PeriodoConferencia,
): Promise<Medida[]> {
  const { de, ate } = periodo;
  const relatorio = <T>(modulo: string, id: string) =>
    todasAsLinhas<T>(api, `/${modulo}/relatorios/${id}`, { de, ate });

  const receita = await relatorio<LinhaReceitaTotal>('financeiro', RELATORIO.receitaTotal);
  const dre = await relatorio<LinhaDre>('financeiro', RELATORIO.dre);
  const contas = await relatorio<LinhaContaContabil>('financeiro', RELATORIO.contaContabil);
  const ocupacao = await relatorio<LinhaOcupacao>('configuracoes-gestao', RELATORIO.ocupacao);
  const cancelamentos = await api.get<Pagina<unknown>>(
    `/configuracoes-gestao/relatorios/${RELATORIO.cancelamentos}`,
    { de, ate, page: 1, pageSize: 1 },
  );
  const estoque = await relatorio<LinhaPosicao>('compras-estoque', RELATORIO.posicaoEstoque);
  const nps = await api.get<ResumoNps>('/comercial-atendimento/pesquisa-nps/resumo', { de, ate });
  const contratos = (
    await todasAsLinhas<Contrato>(api, '/gestao-profissionais/contratos-sala', { status: 'ATIVO' })
  ).filter((c) => vigenteNoPeriodo(c, periodo));

  const secao = (nome: LinhaDre['secao']) =>
    somar(dre.filter((l) => l.secao === nome).map((l) => l.valor));

  return [
    medida('C1', RELATORIO.receitaTotal, 'faturamento', somar(receita.map((l) => l.faturamento))),
    medida('C1', RELATORIO.receitaTotal, 'recebido', somar(receita.map((l) => l.recebido))),
    medida('C6', RELATORIO.dre, 'receitas', secao('Receitas')),
    medida('C6', RELATORIO.dre, 'despesas', secao('Despesas')),
    medida('C6', RELATORIO.dre, 'resultado', secao('Resultado')),
    ...contas.flatMap((c) => {
      const tipo = c.tipo === 'Receita' ? 'receita' : 'despesa';
      return [
        medida(
          'C9',
          RELATORIO.contaContabil,
          metricaConta(tipo, c.codigo, 'lançamentos'),
          c.lancamentos,
        ),
        medida('C9', RELATORIO.contaContabil, metricaConta(tipo, c.codigo, 'valor'), c.valor),
      ];
    }),
    medida('C3', RELATORIO.nps, 'enviadas', nps.enviadas),
    medida('C3', RELATORIO.nps, 'respondidas', nps.respondidas),
    medida('C3', RELATORIO.nps, 'score', nps.score),
    medida('C4', RELATORIO.cancelamentos, 'cancelamentos', cancelamentos.meta.total),
    medida('C5', RELATORIO.contratos, 'contratos vigentes', contratos.length),
    medida(
      'C5',
      RELATORIO.contratos,
      'valor mensal',
      somar(contratos.map((c) => c.valorTotalMensal)),
    ),
    ...ocupacao.map((l) => medida('C2', RELATORIO.ocupacao, metricaSala(l.sala), l.diasOcupados)),
    medida('C7', RELATORIO.posicaoEstoque, 'produtos', estoque.length),
    medida('C7', RELATORIO.posicaoEstoque, 'saldo', somar(estoque.map((l) => l.saldo))),
    medida(
      'C7',
      RELATORIO.posicaoEstoque,
      'valor em estoque',
      somar(estoque.map((l) => l.valorEmEstoque)),
    ),
  ];
}

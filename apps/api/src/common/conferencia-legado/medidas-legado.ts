import { calcularScoreNps } from '@torres/shared';
import type { FonteLegado } from '../migracao-legado/fonte-legado';
import {
  diasOcupadosPorSala,
  medida,
  metricaConta,
  metricaSala,
  RELATORIO,
  somar,
  type Medida,
  type PeriodoConferencia,
} from './medidas';

/**
 * Medidas calculadas no banco do legado (somente leitura, `FonteLegadoPg`). Parâmetros de todas
 * as consultas: `$1` tenant, `$2` "De" e `$3` "Até" (`AAAA-MM-DD`). Os `timestamp` do legado são
 * hora local de São Paulo (#299), então o dia do calendário compara direto com a coluna.
 */

/** Cancelados não entram no faturamento, como no sistema novo (o legado não tem "renegociado"). */
const RECEBER_VALIDO = `lower(trim(status)) <> 'cancelado'`;
const NO_PERIODO = (coluna: string) => `${coluna} between $2::date and $3::date`;
const NO_PERIODO_TS = (coluna: string) =>
  `${coluna} >= $2::date and ${coluna} < ($3::date + interval '1 day')`;

export const SQL_LEGADO = {
  faturamento: `select coalesce(sum(valor), 0)::text as total from receber
    where tenant_id = $1 and ${RECEBER_VALIDO} and ${NO_PERIODO('data_vencimento')}`,
  recebido: `select coalesce(sum(valor_recebido), 0)::text as total from receber
    where tenant_id = $1 and ${NO_PERIODO('data_recebimento')}`,
  despesas: `select coalesce(sum(valor), 0)::text as total from pagar
    where tenant_id = $1 and lower(trim(status)) <> 'cancelado' and ${NO_PERIODO('data_vencimento')}`,
  // O legado não tem competência: vale o vencimento, como no novo quando a competência é nula.
  porConta: `select 'receita' as tipo, coalesce(pc.codigo, '') as codigo,
      count(*)::text as lancamentos, coalesce(sum(r.valor), 0)::text as valor
    from receber r left join plano_contas pc on pc.id = r.plano_conta_id
    where r.tenant_id = $1 and lower(trim(r.status)) <> 'cancelado'
      and r.data_vencimento between $2::date and $3::date
    group by 2
    union all
    select 'despesa', coalesce(pc.codigo, ''), count(*)::text, coalesce(sum(p.valor), 0)::text
    from pagar p left join plano_contas pc on pc.id = p.plano_conta_id
    where p.tenant_id = $1 and lower(trim(p.status)) <> 'cancelado'
      and p.data_vencimento between $2::date and $3::date
    group by 2`,
  nps: `select count(*)::text as enviadas,
      count(*) filter (where lower(trim(status)) = 'finalizado' and nota >= 9)::text as promotores,
      count(*) filter (where lower(trim(status)) = 'finalizado' and nota between 7 and 8)::text as neutros,
      count(*) filter (where lower(trim(status)) = 'finalizado' and nota <= 6)::text as detratores
    from pesquisa_satisfacao where tenant_id = $1 and ${NO_PERIODO_TS('enviado_em')}`,
  // Mesma data que a carga da #178 grava em `canceladoEm` (montarCancelamentoLegado).
  cancelamentos: `select count(*)::text as total from agendamentos
    where tenant_id = $1 and lower(trim(status)) = 'cancelado'
      and ${NO_PERIODO_TS('coalesce(cancelado_em, updated_at, created_at, data_hora)')}`,
  // Valor mensal: Mensal = valor; Turno e Hora = valor × quantidade (como `valorTotalMensal`).
  contratos: `select s.nome as sala, c.data_inicio as "dataInicio", c.data_fim as "dataFim",
      (c.valor * case lower(trim(c.tipo_contrato))
        when 'turno' then coalesce(c.quantidade_turnos, 0)
        when 'hora' then coalesce(c.quantidade_horas, 0)
        else 1 end)::text as "valorMensal"
    from contratos_sala c join salas s on s.id = c.sala_id
    where c.tenant_id = $1 and lower(trim(c.status)) = 'ativo'
      and c.data_inicio <= $3::date and (c.data_fim is null or c.data_fim >= $2::date)`,
  // Foto de hoje, como o EST-05: produtos ativos que controlam estoque, sem serviços.
  estoque: `select count(*)::text as produtos, coalesce(sum(estoque_atual), 0)::text as saldo,
      coalesce(sum(round(estoque_atual * coalesce(preco_custo, 0), 2)), 0)::text as valor
    from produtos
    where tenant_id = $1 and ativo and controla_estoque and lower(trim(tipo)) <> 'servico'`,
} as const;

type Texto = string | null;

async function uma<T>(
  fonte: FonteLegado,
  sql: string,
  parametros: readonly unknown[],
): Promise<Partial<T>> {
  const [linha] = await fonte.consultar<T>(sql, parametros);
  return linha ?? {};
}

const num = (valor: Texto | undefined): number => Number(valor ?? 0);

export async function medidasLegado(
  fonte: FonteLegado,
  tenantId: number,
  periodo: PeriodoConferencia,
): Promise<Medida[]> {
  const p = [tenantId, periodo.de, periodo.ate] as const;
  const total = async (sql: string) => num((await uma<{ total: Texto }>(fonte, sql, p)).total);

  const faturamento = await total(SQL_LEGADO.faturamento);
  const recebido = await total(SQL_LEGADO.recebido);
  const despesas = await total(SQL_LEGADO.despesas);
  const contas = await fonte.consultar<{
    tipo: 'receita' | 'despesa';
    codigo: string;
    lancamentos: string;
    valor: string;
  }>(SQL_LEGADO.porConta, p);
  const nps = await uma<Record<'enviadas' | 'promotores' | 'neutros' | 'detratores', Texto>>(
    fonte,
    SQL_LEGADO.nps,
    p,
  );
  const cancelamentos = await total(SQL_LEGADO.cancelamentos);
  const contratos = await fonte.consultar<{
    sala: string;
    dataInicio: string;
    dataFim: string | null;
    valorMensal: string;
  }>(SQL_LEGADO.contratos, p);
  const estoque = await uma<Record<'produtos' | 'saldo' | 'valor', Texto>>(
    fonte,
    SQL_LEGADO.estoque,
    [tenantId],
  );

  const contagemNps = {
    promotores: num(nps.promotores),
    neutros: num(nps.neutros),
    detratores: num(nps.detratores),
  };
  const respondidas = contagemNps.promotores + contagemNps.neutros + contagemNps.detratores;

  return [
    medida('C1', RELATORIO.receitaTotal, 'faturamento', faturamento),
    medida('C1', RELATORIO.receitaTotal, 'recebido', recebido),
    medida('C6', RELATORIO.dre, 'receitas', faturamento),
    medida('C6', RELATORIO.dre, 'despesas', despesas),
    medida('C6', RELATORIO.dre, 'resultado', somar([faturamento, -despesas])),
    ...contas.flatMap((c) => [
      medida(
        'C9',
        RELATORIO.contaContabil,
        metricaConta(c.tipo, c.codigo, 'lançamentos'),
        num(c.lancamentos),
      ),
      medida('C9', RELATORIO.contaContabil, metricaConta(c.tipo, c.codigo, 'valor'), num(c.valor)),
    ]),
    medida('C3', RELATORIO.nps, 'enviadas', num(nps.enviadas)),
    medida('C3', RELATORIO.nps, 'respondidas', respondidas),
    medida('C3', RELATORIO.nps, 'score', calcularScoreNps(contagemNps)),
    medida('C4', RELATORIO.cancelamentos, 'cancelamentos', cancelamentos),
    medida('C5', RELATORIO.contratos, 'contratos vigentes', contratos.length),
    medida(
      'C5',
      RELATORIO.contratos,
      'valor mensal',
      somar(contratos.map((c) => num(c.valorMensal))),
    ),
    ...[...diasOcupadosPorSala(contratos, periodo)].map(([sala, dias]) =>
      medida('C2', RELATORIO.ocupacao, metricaSala(sala), dias),
    ),
    medida('C7', RELATORIO.posicaoEstoque, 'produtos', num(estoque.produtos)),
    medida('C7', RELATORIO.posicaoEstoque, 'saldo', num(estoque.saldo)),
    medida('C7', RELATORIO.posicaoEstoque, 'valor em estoque', num(estoque.valor)),
  ];
}

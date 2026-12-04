/**
 * Conferência dos relatórios críticos com o legado (issue #179, checklist de desligamento do
 * DrIntelli): compara receita, DRE, conta contábil, NPS, cancelamentos, contratos, ocupação e
 * estoque (falhas C1 a C9) entre o banco do legado e a API do sistema novo, no mesmo período.
 *
 * Uso (em `apps/api`):
 *   LEGADO_DATABASE_URL=... CONFERENCIA_API_URL=https://... CONFERENCIA_EMAIL=... \
 *   CONFERENCIA_SENHA=... pnpm conferencia:legado --de 2026-06-01 --ate 2026-06-30
 *
 * Opções: `--de`/`--ate` (obrigatórias), `--saida <pasta>` (padrão `migracao-relatorios`, fora do
 * Git), `--tenant <id>` (padrão `LEGADO_TENANT_ID` ou 8). Sai com código 2 se houver divergência.
 * Passo a passo em `docs/migracao/checklist-desligamento-drintelli.md`.
 */
import { TENANT_LEGADO_PADRAO } from '../migracao-legado/migracao-legado.cli';
import { FonteLegadoPg, type FonteLegado } from '../migracao-legado/fonte-legado';
import { ApiHttp, ConferenciaError } from './api-http';
import {
  comparar,
  gravarConferencia,
  resumoConferencia,
  type ResultadoConferencia,
} from './comparacao';
import { periodoValido, type PeriodoConferencia } from './medidas';
import { medidasLegado } from './medidas-legado';
import { medidasNovo, type ApiSistemaNovo } from './medidas-novo';

export interface ArgumentosConferencia {
  periodo: PeriodoConferencia;
  tenantId: number;
  saida: string;
}

export function lerArgumentos(
  argv: readonly string[],
  env: NodeJS.ProcessEnv = process.env,
): ArgumentosConferencia {
  const valor = (nome: string): string | undefined => {
    const indice = argv.indexOf(nome);
    return indice >= 0 ? argv[indice + 1] : undefined;
  };
  const periodo = { de: valor('--de') ?? '', ate: valor('--ate') ?? '' };
  if (!periodoValido(periodo)) {
    throw new ConferenciaError('Informe --de e --ate (AAAA-MM-DD), com "De" até "Até"');
  }
  const tenantTexto = valor('--tenant') ?? env.LEGADO_TENANT_ID;
  const tenantId = tenantTexto ? Number(tenantTexto) : TENANT_LEGADO_PADRAO;
  if (!Number.isSafeInteger(tenantId) || tenantId <= 0) {
    throw new ConferenciaError('Tenant do legado inválido');
  }
  return { periodo, tenantId, saida: valor('--saida') ?? 'migracao-relatorios' };
}

/** Lê os dois lados e compara. */
export async function conferir(
  argumentos: ArgumentosConferencia,
  fonte: FonteLegado,
  api: ApiSistemaNovo,
): Promise<ResultadoConferencia> {
  const legado = await medidasLegado(fonte, argumentos.tenantId, argumentos.periodo);
  const novo = await medidasNovo(api, argumentos.periodo);
  return comparar(legado, novo, argumentos.periodo);
}

export function exigirEnv(nome: string, env: NodeJS.ProcessEnv = process.env): string {
  const valor = env[nome];
  if (!valor) throw new ConferenciaError(`Defina ${nome}`);
  return valor;
}

async function main(): Promise<void> {
  const argumentos = lerArgumentos(process.argv.slice(2));
  const api = new ApiHttp(exigirEnv('CONFERENCIA_API_URL'));
  await api.entrar(exigirEnv('CONFERENCIA_EMAIL'), exigirEnv('CONFERENCIA_SENHA'));
  const fonte = new FonteLegadoPg(exigirEnv('LEGADO_DATABASE_URL'));
  try {
    const resultado = await conferir(argumentos, fonte, api);
    const arquivos = await gravarConferencia(resultado, argumentos.saida);
    console.log(resumoConferencia(resultado));
    console.log(`Relatório: ${arquivos.csv}`);
    if (resultado.divergencias > 0) process.exitCode = 2;
  } finally {
    await fonte.encerrar();
  }
}

if (require.main === module) {
  main().catch((erro: unknown) => {
    // Erros da ferramenta têm mensagem própria; os demais só pelo nome (sem dados do banco).
    console.error(
      erro instanceof ConferenciaError
        ? erro.message
        : `Falha na conferência (${erro instanceof Error ? erro.name : 'erro desconhecido'})`,
    );
    if (process.env.CONFERENCIA_DEBUG === '1') console.error(erro);
    process.exitCode = 1;
  });
}

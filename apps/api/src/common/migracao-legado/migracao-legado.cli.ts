/**
 * Migração do legado (DrIntelli), issue #178. Lê o banco do legado (somente leitura) e grava no
 * banco do sistema novo, numa transação por domínio, com relatório de conciliação.
 *
 * Uso (em `apps/api`):
 *   DATABASE_URL=... LEGADO_DATABASE_URL=... pnpm migracao:legado --dominio cadastros --dry-run
 *
 * Opções: `--dominio <nome>` (obrigatório), `--dry-run` (executa e desfaz), `--saida <pasta>`
 * (padrão `migracao-relatorios`, fora do Git), `--tenant <id>` (padrão `LEGADO_TENANT_ID` ou 8).
 * Passo a passo em `docs/migracao/README.md`.
 */
import { PrismaService } from '../prisma/prisma.service';
import { DOMINIOS_MIGRACAO, executarDominio, type PedidoMigracao } from './dominios-migracao';
import { FonteLegadoPg } from './fonte-legado';
import { MigracaoLegadoError } from './migracao-legado.error';
import { MigracaoLegadoService } from './migracao-legado.service';
import { divergencias, gravarRelatorio, resumoRelatorio } from './relatorio-migracao';

export const TENANT_LEGADO_PADRAO = 8;

export interface ArgumentosCli extends PedidoMigracao {
  saida: string;
}

export function lerArgumentos(
  argv: readonly string[],
  env: NodeJS.ProcessEnv = process.env,
): ArgumentosCli {
  const valor = (nome: string): string | undefined => {
    const indice = argv.indexOf(nome);
    return indice >= 0 ? argv[indice + 1] : undefined;
  };
  const dominio = valor('--dominio');
  if (!dominio) {
    throw new MigracaoLegadoError(
      'CONFIGURACAO_AUSENTE',
      `Informe --dominio (${Object.keys(DOMINIOS_MIGRACAO).join(', ')})`,
    );
  }
  const tenantTexto = valor('--tenant') ?? env.LEGADO_TENANT_ID;
  const tenantId = tenantTexto ? Number(tenantTexto) : TENANT_LEGADO_PADRAO;
  if (!Number.isSafeInteger(tenantId) || tenantId <= 0) {
    throw new MigracaoLegadoError('CONFIGURACAO_AUSENTE', 'Tenant do legado inválido');
  }
  return {
    dominio,
    tenantId,
    dryRun: argv.includes('--dry-run'),
    saida: valor('--saida') ?? 'migracao-relatorios',
  };
}

function exigirEnv(nome: string): string {
  const valor = process.env[nome];
  if (!valor) throw new MigracaoLegadoError('CONFIGURACAO_AUSENTE', `Defina ${nome}`);
  return valor;
}

async function main(): Promise<void> {
  const argumentos = lerArgumentos(process.argv.slice(2));
  exigirEnv('DATABASE_URL');
  const fonte = new FonteLegadoPg(exigirEnv('LEGADO_DATABASE_URL'));
  const prisma = new PrismaService();
  try {
    await prisma.$connect();
    const relatorio = await executarDominio(argumentos, new MigracaoLegadoService(prisma), fonte);
    const carimbo = new Date().toISOString().replaceAll(/[:.]/g, '-');
    const nomeBase = `${carimbo}-${argumentos.dominio}${argumentos.dryRun ? '-dry-run' : ''}`;
    const arquivos = await gravarRelatorio(relatorio, argumentos.saida, nomeBase);
    console.log(resumoRelatorio(relatorio));
    console.log(`Relatório: ${arquivos.json}`);
    if (divergencias(relatorio).length > 0) {
      console.error('Há divergência não explicada na reconciliação: confira o relatório.');
      process.exitCode = 2;
    }
  } finally {
    await fonte.encerrar();
    await prisma.$disconnect();
  }
}

if (require.main === module) {
  main().catch((erro: unknown) => {
    // Erros da ferramenta têm mensagem própria; os demais só pelo nome (sem dados do banco).
    const mensagem =
      erro instanceof MigracaoLegadoError
        ? `${erro.codigo}: ${erro.message}`
        : `Falha na migração (${erro instanceof Error ? erro.name : 'erro desconhecido'})`;
    console.error(mensagem);
    if (process.env.MIGRACAO_DEBUG === '1') console.error(erro);
    process.exitCode = 1;
  });
}

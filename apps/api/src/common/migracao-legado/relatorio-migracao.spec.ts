import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { lerArgumentos, TENANT_LEGADO_PADRAO } from './migracao-legado.cli';
import { dominioMigracao, executarDominio, DOMINIOS_MIGRACAO } from './dominios-migracao';
import type { FonteLegado } from './fonte-legado';
import type { MigracaoLegadoService, RelatorioMigracao } from './migracao-legado.service';
import { csv, divergencias, gravarRelatorio, resumoRelatorio } from './relatorio-migracao';

const RELATORIO: RelatorioMigracao = {
  dryRun: true,
  ordem: ['clientes'],
  contagens: {
    clientes: { criados: 2, atualizados: 1, inalterados: 0, vinculados: 0, recusados: 1 },
  },
  reconciliacao: [
    { entidade: 'clientes', legado: 4, novo: 3, recusados: 1, diferenca: 1, naoExplicado: 0 },
  ],
  recusas: [{ entidade: 'clientes', legadoId: '9', motivo: 'SEM_NOME' }],
  avisos: [{ entidade: 'clientes', legadoId: '2', mensagem: '=CAMPO;com "aspas"' }],
};

describe('relatório de conciliação', () => {
  let pasta: string;

  beforeEach(async () => {
    pasta = await mkdtemp(join(tmpdir(), 'migracao-'));
  });

  afterEach(async () => {
    await rm(pasta, { recursive: true, force: true });
  });

  it('grava o JSON e os CSV de recusas e avisos (com BOM e células seguras)', async () => {
    const arquivos = await gravarRelatorio(RELATORIO, join(pasta, 'sub'), 'base');

    expect(JSON.parse(await readFile(arquivos.json, 'utf8'))).toEqual(RELATORIO);
    expect(await readFile(arquivos.recusas, 'utf8')).toBe(
      '﻿entidade;id_legado;motivo\r\nclientes;9;SEM_NOME\r\n',
    );
    // Fórmula neutralizada e aspas escapadas (CSV aberto na planilha).
    expect(await readFile(arquivos.avisos, 'utf8')).toBe(
      '﻿entidade;id_legado;aviso\r\nclientes;2;"\'=CAMPO;com ""aspas"""\r\n',
    );
  });

  it('resumo por entidade e divergências não explicadas', () => {
    const resumo = resumoRelatorio(RELATORIO);
    expect(resumo).toContain('DRY-RUN');
    expect(resumo).toContain('recusados    1');
    expect(resumo).toContain('Avisos: 1');
    expect(resumoRelatorio({ ...RELATORIO, dryRun: false })).not.toContain('DRY-RUN');
    expect(divergencias(RELATORIO)).toEqual([]);
    const linha = { ...RELATORIO.reconciliacao[0]!, naoExplicado: 1 };
    expect(divergencias({ ...RELATORIO, reconciliacao: [linha] })).toEqual([linha]);
  });

  it('csv com número', () => {
    expect(csv(['a'], [[1]])).toBe('﻿a\r\n1\r\n');
  });
});

describe('linha de comando', () => {
  it('lê domínio, dry-run, saída e tenant', () => {
    expect(
      lerArgumentos(['--dominio', 'cadastros', '--dry-run', '--saida', 'x', '--tenant', '3'], {}),
    ).toEqual({ dominio: 'cadastros', dryRun: true, saida: 'x', tenantId: 3 });
    expect(lerArgumentos(['--dominio', 'cadastros'], {})).toEqual({
      dominio: 'cadastros',
      dryRun: false,
      saida: 'migracao-relatorios',
      tenantId: TENANT_LEGADO_PADRAO,
    });
    expect(lerArgumentos(['--dominio', 'cadastros'], { LEGADO_TENANT_ID: '5' }).tenantId).toBe(5);
  });

  it('exige domínio e tenant válido', () => {
    expect(() => lerArgumentos([], {})).toThrow('Informe --dominio');
    expect(() => lerArgumentos(['--dominio', 'cadastros', '--tenant', 'x'], {})).toThrow(
      'Tenant do legado inválido',
    );
  });
});

describe('domínios da migração', () => {
  it('recusa domínio desconhecido e devolve o de cadastros', () => {
    expect(() => dominioMigracao('nada')).toThrow('Domínio desconhecido: nada');
    expect(dominioMigracao('cadastros')).toBe(DOMINIOS_MIGRACAO.cadastros);
  });

  it('registra catalogos e agenda, cada um com as próprias contagens no legado', async () => {
    expect(Object.keys(DOMINIOS_MIGRACAO)).toEqual([
      'cadastros',
      'catalogos',
      'agenda',
      'prontuario',
      'gestao-profissionais',
      'financeiro',
      'compras-estoque',
      'whatsapp',
      'crm',
      'configuracoes',
    ]);
    const fonte: FonteLegado = {
      consultar: jest.fn().mockResolvedValue([{ total: '2' }]) as FonteLegado['consultar'],
      encerrar: jest.fn(),
    };
    const catalogos = await dominioMigracao('catalogos').contagens(fonte, { tenantId: 8 });
    expect(Object.keys(catalogos)).toEqual([
      'formas_pgto',
      'categorias',
      'fornecedores',
      'produtos',
    ]);
    const agenda = await dominioMigracao('agenda').contagens(fonte, { tenantId: 8 });
    expect(Object.keys(agenda).sort()).toEqual(
      dominioMigracao('agenda')
        .entidades.map((e) => e.nome)
        .sort(),
    );
    expect(fonte.consultar).toHaveBeenCalledWith(
      expect.stringContaining('count(distinct recorrencia_id)'),
      [8],
    );
  });

  it('conta no legado e executa com as entidades do domínio', async () => {
    const fonte: FonteLegado = {
      consultar: jest.fn().mockResolvedValue([{ total: '4' }]) as FonteLegado['consultar'],
      encerrar: jest.fn(),
    };
    const executar = jest.fn().mockResolvedValue(RELATORIO);
    const service = { executar } as unknown as MigracaoLegadoService;

    await expect(
      executarDominio({ dominio: 'cadastros', dryRun: true, tenantId: 8 }, service, fonte),
    ).resolves.toBe(RELATORIO);

    const [opcoes] = executar.mock.calls[0] as [{ contagensLegado: Record<string, number> }];
    expect(opcoes).toMatchObject({
      dryRun: true,
      entidades: DOMINIOS_MIGRACAO.cadastros.entidades,
    });
    expect(opcoes.contagensLegado.clientes).toBe(4);
    expect(fonte.consultar).toHaveBeenCalledWith(
      'select count(*)::text as total from clientes where tenant_id = $1',
      [8],
    );
  });
});

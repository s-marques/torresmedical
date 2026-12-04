import { Test } from '@nestjs/testing';
import { ENTIDADES_GESTAO_PROFISSIONAIS } from '../../src/common/migracao-legado/carga-gestao-profissionais';
import { executarDominio } from '../../src/common/migracao-legado/dominios-migracao';
import type { FonteLegado } from '../../src/common/migracao-legado/fonte-legado';
import { MigracaoLegadoModule } from '../../src/common/migracao-legado/migracao-legado.module';
import {
  MigracaoLegadoService,
  type RelatorioMigracao,
} from '../../src/common/migracao-legado/migracao-legado.service';
import { PrismaModule } from '../../src/common/prisma/prisma.module';
import { PrismaService } from '../../src/common/prisma/prisma.service';
import { truncateAll } from '../utils/database';
import { expectAudit } from '../utils/expect-audit';

type Linha = Record<string, unknown>;

function protocolo(id: number, nome: string | null, parcial: Linha = {}): Linha {
  return {
    id,
    nome,
    conteudo: null,
    tipo: 'procedimento',
    profissional_id: null,
    ativo: true,
    categoria: null,
    sessoes: 2,
    valor_sessao: '100.00',
    valor_total: '0.00',
    total_semanas: 2,
    created_at: '2026-06-01 10:00:00',
    ...parcial,
  };
}

function contrato(id: number, parcial: Linha = {}): Linha {
  return {
    id,
    sala_id: 1,
    profissional_id: 200,
    cliente_id: null,
    tipo_contrato: 'mensal',
    valor: '1500.00',
    dia_vencimento: 5,
    data_inicio: '2026-05-01',
    data_fim: null,
    status: 'ativo',
    observacoes: null,
    arquivo_contrato: null,
    tipo_receita: 'fixo',
    especialidade: null,
    indice_reajuste: null,
    permite_indicacao: true,
    participa_eventos: false,
    data_encerramento: null,
    observacao_encerramento: null,
    quantidade_horas: null,
    quantidade_turnos: null,
    created_at: new Date('2026-05-01T13:00:00.000Z'),
    updated_at: null,
    ...parcial,
  };
}

/** Legado fictício: cada consulta é respondida pela tabela do primeiro `from`. */
const LEGADO: Record<string, Linha[]> = {
  prescricoes_modelos: [
    protocolo(1, 'Protocolo Fictício', { profissional_id: 200, conteudo: 'Orientação fictícia' }),
    // Nome repetido no legado: vira o mesmo protocolo.
    protocolo(2, 'protocolo fictício', { ativo: false }),
    protocolo(3, ' '),
    // Já existe no sistema novo com o mesmo nome: só vincula.
    protocolo(4, 'Já Cadastrado'),
    protocolo(5, 'Sem Profissional', { profissional_id: 999 }),
  ],
  protocolo_itens: [
    { id: 1, protocolo_id: 1, produto_id: 300, quantidade: 2, valor_unitario: '50.00', ordem: 1 },
    // Mesmo produto no mesmo protocolo (via o protocolo repetido).
    { id: 2, protocolo_id: 2, produto_id: 300, quantidade: 1, valor_unitario: '0', ordem: 1 },
    { id: 3, protocolo_id: 3, produto_id: 300, quantidade: 1, valor_unitario: '0', ordem: 1 },
    { id: 4, protocolo_id: 1, produto_id: 999, quantidade: 1, valor_unitario: '0', ordem: 2 },
  ],
  contratos_sala: [
    contrato(1, { arquivo_contrato: 'arquivos/contrato.pdf' }),
    contrato(2, {
      profissional_id: null,
      cliente_id: 100,
      tipo_contrato: 'turno',
      quantidade_turnos: '4.00',
    }),
    contrato(3, { sala_id: 999 }),
    contrato(4, { profissional_id: 999 }),
  ],
  contratos_sala_dias: [
    { id: 1, contrato_id: 1, dia_semana: 1, hora_inicio: '08:00:00', hora_fim: '12:00:00' },
    { id: 2, contrato_id: 1, dia_semana: 3, hora_inicio: '13:00:00', hora_fim: '18:00:00' },
    { id: 3, contrato_id: 3, dia_semana: 2, hora_inicio: '08:00:00', hora_fim: '12:00:00' },
  ],
};

class FonteFalsa implements FonteLegado {
  consultar<T>(sql: string): Promise<T[]> {
    const tabela = /from\s+(\w+)/i.exec(sql)?.[1] ?? '';
    const linhas = LEGADO[tabela] ?? [];
    if (/count\(/i.test(sql)) return Promise.resolve([{ total: String(linhas.length) }] as T[]);
    return Promise.resolve(linhas as T[]);
  }

  encerrar(): Promise<void> {
    return Promise.resolve();
  }
}

describe('Carga de protocolos e contratos de sala do legado (#178, e2e)', () => {
  let prisma: PrismaService;
  let service: MigracaoLegadoService;
  const fonte = new FonteFalsa();
  let sala: string;
  let paciente: string;
  let profissional: string;
  let produto: string;
  let jaCadastrado: string;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [PrismaModule, MigracaoLegadoModule],
    }).compile();
    await moduleRef.init();
    prisma = moduleRef.get(PrismaService);
    service = moduleRef.get(MigracaoLegadoService);
  });

  beforeEach(async () => {
    await truncateAll(prisma);
    // Domínios `cadastros` e `catalogos` já rodaram: de-para de sala, pessoas e produto.
    sala = (await prisma.sala.create({ data: { nome: 'Sala Fictícia' } })).id;
    paciente = (await prisma.paciente.create({ data: { nome: 'Paciente Fictício' } })).id;
    profissional = (await prisma.profissional.create({ data: { nome: 'Profissional Fictício' } }))
      .id;
    produto = (await prisma.produto.create({ data: { nome: 'Produto Fictício', tipo: 'PRODUTO' } }))
      .id;
    jaCadastrado = (await prisma.protocolo.create({ data: { nome: 'já cadastrado' } })).id;
    await prisma.migracaoLegadoId.createMany({
      data: [
        { entidade: 'salas', legadoId: 1n, novoModelo: 'sala', novoId: sala },
        { entidade: 'clientes', legadoId: 100n, novoModelo: 'paciente', novoId: paciente },
        {
          entidade: 'profissionais',
          legadoId: 200n,
          novoModelo: 'profissional',
          novoId: profissional,
        },
        { entidade: 'produtos', legadoId: 300n, novoModelo: 'produto', novoId: produto },
      ],
    });
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  const migrar = (dryRun = false): Promise<RelatorioMigracao> =>
    executarDominio({ dominio: 'gestao-profissionais', dryRun, tenantId: 8 }, service, fonte);

  const novoId = async (entidade: string, legadoId: number): Promise<string> =>
    (
      await prisma.migracaoLegadoId.findUniqueOrThrow({
        where: { entidade_legadoId: { entidade, legadoId: BigInt(legadoId) } },
      })
    ).novoId;

  it('sem os produtos do catálogo migrados, para e não grava nada', async () => {
    await prisma.migracaoLegadoId.deleteMany({ where: { entidade: 'produtos' } });
    await expect(migrar()).rejects.toMatchObject({ codigo: 'DOMINIO_PRE_REQUISITO' });
    expect(await prisma.contratoSala.count()).toBe(0);
  });

  it('concilia sem divergência não explicada e explica as recusas', async () => {
    const relatorio = await migrar();

    expect(relatorio.ordem).toEqual(ENTIDADES_GESTAO_PROFISSIONAIS.map((e) => e.nome));
    expect(relatorio.reconciliacao.filter((r) => r.naoExplicado !== 0)).toEqual([]);
    expect(relatorio.recusas.map((r) => `${r.entidade}#${r.legadoId}:${r.motivo}`).sort()).toEqual(
      [
        'prescricoes_modelos#3:SEM_NOME',
        'protocolo_itens#2:PRODUTO_REPETIDO_NO_PROTOCOLO',
        'protocolo_itens#3:PROTOCOLO_NAO_MIGRADO',
        'protocolo_itens#4:PRODUTO_NAO_MIGRADO',
        'contratos_sala#3:SALA_NAO_MIGRADA',
        'contratos_sala#4:LOCATARIO_NAO_MIGRADO',
        'contratos_sala_dias#3:CONTRATO_NAO_MIGRADO',
      ].sort(),
    );
    expect(relatorio.avisos.map((a) => `${a.entidade}#${a.legadoId}:${a.mensagem}`).sort()).toEqual(
      [
        'contratos_sala#1:PDF_DO_CONTRATO_NAO_MIGRADO',
        'prescricoes_modelos#5:PROFISSIONAL_NAO_MIGRADO',
      ],
    );
  });

  it('protocolo: nome repetido vira um só, o existente é vinculado e o total é calculado (#289)', async () => {
    const relatorio = await migrar();

    const id = await novoId('prescricoes_modelos', 1);
    expect(await novoId('prescricoes_modelos', 2)).toBe(id);
    expect(await novoId('prescricoes_modelos', 4)).toBe(jaCadastrado);
    expect(relatorio.contagens.prescricoes_modelos).toMatchObject({ criados: 2, vinculados: 2 });
    const gravado = await prisma.protocolo.findUniqueOrThrow({
      where: { id },
      include: { itens: true },
    });
    expect(gravado).toMatchObject({
      nome: 'Protocolo Fictício',
      profissionalId: profissional,
      ativo: true,
      observacoes: 'Orientação fictícia',
      createdAt: new Date('2026-06-01T13:00:00.000Z'),
    });
    expect(Number(gravado.valorTotal)).toBe(200);
    expect(gravado.itens).toEqual([
      expect.objectContaining({ produtoId: produto, quantidade: 2, posicao: 1 }),
    ]);
    expect(
      (
        await prisma.protocolo.findUniqueOrThrow({
          where: { id: await novoId('prescricoes_modelos', 5) },
        })
      ).profissionalId,
    ).toBeNull();
    await expectAudit(prisma, {
      action: 'CREATE',
      entity: 'Protocolo',
      entityId: id,
      userId: 'system',
    });
  });

  it('contratos: locatário profissional ou paciente, modalidade e dias da semana (#312)', async () => {
    await migrar();

    const primeiro = await prisma.contratoSala.findUniqueOrThrow({
      where: { id: await novoId('contratos_sala', 1) },
      include: { dias: { orderBy: { diaSemana: 'asc' } } },
    });
    expect(primeiro).toMatchObject({
      salaId: sala,
      locatarioTipo: 'PROFISSIONAL',
      profissionalId: profissional,
      pacienteId: null,
      modalidade: 'MENSAL',
      diaVencimento: 5,
      dataInicio: new Date('2026-05-01T00:00:00.000Z'),
      createdAt: new Date('2026-05-01T13:00:00.000Z'),
    });
    expect(Number(primeiro.valorUnitario)).toBe(1500);
    expect(primeiro.dias.map((d) => [d.diaSemana, d.inicio, d.fim])).toEqual([
      [1, '08:00', '12:00'],
      [3, '13:00', '18:00'],
    ]);
    expect(
      await prisma.contratoSala.findUniqueOrThrow({
        where: { id: await novoId('contratos_sala', 2) },
      }),
    ).toMatchObject({ locatarioTipo: 'CLIENTE', pacienteId: paciente, modalidade: 'TURNO' });
    await expectAudit(prisma, {
      action: 'CREATE',
      entity: 'ContratoSala',
      entityId: primeiro.id,
      userId: 'system',
    });
  });

  it('reexecutar não duplica nem audita de novo', async () => {
    await migrar();
    const auditoria = await prisma.auditLog.count();

    const relatorio = await migrar();

    expect(await prisma.auditLog.count()).toBe(auditoria);
    expect(await prisma.protocolo.count()).toBe(3);
    expect(await prisma.contratoSala.count()).toBe(2);
    expect(relatorio.contagens.prescricoes_modelos).toMatchObject({ criados: 0, atualizados: 0 });
    expect(relatorio.contagens.contratos_sala_dias).toMatchObject({ criados: 0, inalterados: 2 });
  });

  it('dry-run devolve o relatório e não grava nada', async () => {
    const relatorio = await migrar(true);

    expect(relatorio.dryRun).toBe(true);
    expect(relatorio.contagens.contratos_sala?.criados).toBe(2);
    expect(await prisma.contratoSala.count()).toBe(0);
    expect(await prisma.protocolo.count()).toBe(1);
  });
});

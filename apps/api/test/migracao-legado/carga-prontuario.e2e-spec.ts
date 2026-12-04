import { Test } from '@nestjs/testing';
import { ENTIDADES_PRONTUARIO } from '../../src/common/migracao-legado/carga-prontuario';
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

function prontuario(id: number, clienteId: number, parcial: Linha = {}): Linha {
  return {
    id,
    cliente_id: clienteId,
    tipo_sanguineo: null,
    alergias: null,
    medicamentos_uso: null,
    doencas_cronicas: null,
    cirurgias_anteriores: null,
    antecedentes_familiares: null,
    observacoes: null,
    alertas_clinicos: null,
    created_at: '2026-06-01 10:00:00',
    updated_at: null,
    ...parcial,
  };
}

function evolucao(id: number, agendamento: number | null, parcial: Linha = {}): Linha {
  return {
    id,
    id_agendamento: agendamento,
    tipo: 'evolucao',
    descricao: `Evolução fictícia ${id}`,
    created_at: '2026-07-10 10:00:00',
    ...parcial,
  };
}

/** Legado fictício: cada consulta é respondida pela tabela do primeiro `from`. */
const LEGADO: Record<string, Linha[]> = {
  prontuarios: [
    // Todos os campos clínicos vazios (como no legado): migra vazio, com aviso (dev, 04/12/2026).
    prontuario(1, 100),
    prontuario(2, 101, { alergias: 'Alergia fictícia', tipo_sanguineo: 'O+' }),
    prontuario(3, 999, { alergias: 'x' }),
  ],
  evolucoes_atendimento: [
    evolucao(1, 1),
    evolucao(2, 1, { tipo: 'prescricao', created_at: '2026-07-10 10:05:00' }),
    // Agendamento cancelado: migra (#290).
    evolucao(3, 2),
    // Agendamento que não migrou.
    evolucao(4, 3),
    evolucao(5, null),
    // Única evolução do agendamento 4, sem texto: o atendimento não é criado.
    evolucao(6, 4, { descricao: '  ' }),
  ],
  receitas: [
    {
      id: 1,
      cliente_id: 100,
      profissional_id: 200,
      tipo: 'branca',
      medicamentos: [{ descricao: 'Medicamento fictício 1' }, { descricao: 'Medicamento 2' }],
      observacoes: null,
      validade_dias: null,
      created_at: '2026-07-10 10:30:00',
    },
    {
      id: 2,
      cliente_id: 100,
      profissional_id: 200,
      tipo: 'controlada',
      medicamentos: [{ descricao: 'x' }],
      observacoes: null,
      validade_dias: 30,
      created_at: '2026-07-10 10:30:00',
    },
  ],
  agendamentos: [
    { id: 1, cliente_id: 100, profissional_id: 200, data_hora: '2026-07-10 09:00:00' },
    { id: 2, cliente_id: 100, profissional_id: 200, data_hora: '2026-07-11 09:00:00' },
    { id: 3, cliente_id: 100, profissional_id: 200, data_hora: '2026-07-12 09:00:00' },
    { id: 4, cliente_id: 100, profissional_id: 200, data_hora: '2026-07-13 09:00:00' },
  ],
};

class FonteFalsa implements FonteLegado {
  consultar<T>(sql: string): Promise<T[]> {
    const tabela = /from\s+(\w+)/i.exec(sql)?.[1] ?? '';
    const linhas = LEGADO[tabela] ?? [];
    if (/count\(distinct id_agendamento\)/i.test(sql)) {
      const ids = new Set(linhas.map((l) => l.id_agendamento).filter((id) => id != null));
      return Promise.resolve([{ total: String(ids.size) }] as T[]);
    }
    if (/count\(/i.test(sql)) return Promise.resolve([{ total: String(linhas.length) }] as T[]);
    return Promise.resolve(linhas as T[]);
  }

  encerrar(): Promise<void> {
    return Promise.resolve();
  }
}

describe('Carga do prontuário do legado (#178, e2e)', () => {
  let prisma: PrismaService;
  let service: MigracaoLegadoService;
  const fonte = new FonteFalsa();
  let paciente: string;
  let outroPaciente: string;
  let profissional: string;
  const agendamentos = new Map<number, string>();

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
    agendamentos.clear();
    // Domínios `cadastros` e `agenda` já rodaram: de-para de pacientes, profissional e agendamentos.
    paciente = (await prisma.paciente.create({ data: { nome: 'Paciente Fictício' } })).id;
    outroPaciente = (await prisma.paciente.create({ data: { nome: 'Outro Fictício' } })).id;
    profissional = (await prisma.profissional.create({ data: { nome: 'Profissional Fictício' } }))
      .id;
    const dePara = [
      { entidade: 'clientes', legadoId: 100n, novoModelo: 'paciente', novoId: paciente },
      { entidade: 'clientes', legadoId: 101n, novoModelo: 'paciente', novoId: outroPaciente },
      {
        entidade: 'profissionais',
        legadoId: 200n,
        novoModelo: 'profissional',
        novoId: profissional,
      },
    ];
    for (const legadoId of [1, 2, 4]) {
      const { id } = await prisma.agendamento.create({
        data: {
          pacienteId: paciente,
          profissionalId: profissional,
          inicio: new Date(`2026-07-1${legadoId - 1}T12:00:00.000Z`),
          status: legadoId === 2 ? 'CANCELADO' : 'ATENDIDO',
        },
      });
      agendamentos.set(legadoId, id);
      dePara.push({
        entidade: 'agendamentos',
        legadoId: BigInt(legadoId),
        novoModelo: 'agendamento',
        novoId: id,
      });
    }
    await prisma.migracaoLegadoId.createMany({ data: dePara });
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  const migrar = (dryRun = false): Promise<RelatorioMigracao> =>
    executarDominio({ dominio: 'prontuario', dryRun, tenantId: 8 }, service, fonte);

  const novoId = async (entidade: string, legadoId: number): Promise<string> =>
    (
      await prisma.migracaoLegadoId.findUniqueOrThrow({
        where: { entidade_legadoId: { entidade, legadoId: BigInt(legadoId) } },
      })
    ).novoId;

  it('sem a agenda migrada, para e não grava nada', async () => {
    await prisma.migracaoLegadoId.deleteMany({ where: { entidade: 'agendamentos' } });
    await expect(migrar()).rejects.toMatchObject({ codigo: 'DOMINIO_PRE_REQUISITO' });
    expect(await prisma.atendimento.count()).toBe(0);
  });

  it('concilia sem divergência não explicada e explica as recusas', async () => {
    const relatorio = await migrar();

    expect(relatorio.ordem).toEqual(ENTIDADES_PRONTUARIO.map((e) => e.nome));
    expect(relatorio.reconciliacao.filter((r) => r.naoExplicado !== 0)).toEqual([]);
    expect(relatorio.recusas.map((r) => `${r.entidade}#${r.legadoId}:${r.motivo}`).sort()).toEqual(
      [
        'prontuarios#3:PACIENTE_NAO_MIGRADO',
        'evolucoes_atendimento#4:AGENDAMENTO_NAO_ENCONTRADO',
        'evolucoes_atendimento#5:EVOLUCAO_SEM_AGENDAMENTO',
        'evolucoes_atendimento#6:EVOLUCAO_SEM_TEXTO',
        'evolucoes_atendimento:atendimentos#3:AGENDAMENTO_NAO_MIGRADO',
        'evolucoes_atendimento:atendimentos#4:SEM_EVOLUCAO_VALIDA',
        'receitas#2:RECEITA_TIPO_DESCONHECIDO',
      ].sort(),
    );
  });

  it('prontuário: id do paciente, campos clínicos e tipo sanguíneo nas observações', async () => {
    await migrar();

    expect(await novoId('prontuarios', 2)).toBe(outroPaciente);
    expect(
      await prisma.prontuario.findUniqueOrThrow({ where: { id: outroPaciente } }),
    ).toMatchObject({
      alergias: 'Alergia fictícia',
      observacoes: 'Tipo sanguíneo: O+',
      createdAt: new Date('2026-06-01T13:00:00.000Z'),
    });
    await expectAudit(prisma, {
      action: 'CREATE',
      entity: 'Prontuario',
      entityId: outroPaciente,
      userId: 'system',
    });
  });

  it('prontuário sem conteúdo clínico migra vazio, com aviso', async () => {
    const relatorio = await migrar();

    expect(relatorio.avisos).toContainEqual({
      entidade: 'prontuarios',
      legadoId: '1',
      mensagem: 'PRONTUARIO_SEM_CONTEUDO',
    });
    expect(
      await prisma.prontuario.findUniqueOrThrow({ where: { id: await novoId('prontuarios', 1) } }),
    ).toMatchObject({ alergias: null, observacoes: null });
  });

  it('prontuário já preenchido no sistema novo não é sobrescrito', async () => {
    await prisma.prontuario.create({ data: { id: outroPaciente, alergias: 'Editado no novo' } });

    const relatorio = await migrar();
    // Reexecutar também não sobrescreve.
    const reexecucao = await migrar();

    // Só o prontuário vazio (paciente 100) é criado.
    expect(relatorio.contagens.prontuarios).toMatchObject({ vinculados: 1, criados: 1 });
    expect(reexecucao.contagens.prontuarios).toMatchObject({ vinculados: 1, atualizados: 0 });
    expect(
      (await prisma.prontuario.findUniqueOrThrow({ where: { id: outroPaciente } })).alergias,
    ).toBe('Editado no novo');
  });

  it('atendimento sintético por agendamento: não assinado, data e profissional originais (#290)', async () => {
    await migrar();

    const atendimento = await prisma.atendimento.findUniqueOrThrow({
      where: { id: await novoId('evolucoes_atendimento:atendimentos', 1) },
      include: {
        evolucoes: { orderBy: { createdAt: 'asc' } },
        receitas: true,
      },
    });
    expect(atendimento).toMatchObject({
      pacienteId: paciente,
      profissionalId: profissional,
      agendamentoId: agendamentos.get(1),
      status: 'FINALIZADO',
      assinadoEm: null,
      createdAt: new Date('2026-07-10T12:00:00.000Z'),
      finalizadoEm: new Date('2026-07-10T12:00:00.000Z'),
    });
    expect(atendimento.evolucoes.map((e) => [e.tipo, e.texto, e.createdAt])).toEqual([
      ['EVOLUCAO', 'Evolução fictícia 1', new Date('2026-07-10T13:00:00.000Z')],
      ['PRESCRICAO', 'Evolução fictícia 2', new Date('2026-07-10T13:05:00.000Z')],
    ]);
    // Receita sem agendamento: vai para o atendimento com a evolução mais próxima no tempo.
    expect(atendimento.receitas).toEqual([
      expect.objectContaining({
        tipo: 'PRESCRICAO',
        controlada: false,
        validadeDias: 30,
        texto: 'Medicamento fictício 1\n\nMedicamento 2',
        createdAt: new Date('2026-07-10T13:30:00.000Z'),
      }),
    ]);
    // A evolução do agendamento cancelado também migra.
    expect(
      await prisma.atendimento.findUnique({ where: { agendamentoId: agendamentos.get(2) } }),
    ).not.toBeNull();
    await expectAudit(prisma, {
      action: 'CREATE',
      entity: 'AtendimentoEvolucao',
      entityId: await novoId('evolucoes_atendimento', 1),
      userId: 'system',
    });
  });

  it('atendimento já aberto no sistema novo para o agendamento recebe as evoluções sem ser alterado', async () => {
    const existente = await prisma.atendimento.create({
      data: {
        pacienteId: paciente,
        profissionalId: profissional,
        agendamentoId: agendamentos.get(2),
        queixa: 'Registrado no novo',
      },
    });

    await migrar();
    // Reexecutar também não altera o atendimento aberto no novo.
    const relatorio = await migrar();

    expect(relatorio.contagens['evolucoes_atendimento:atendimentos']).toMatchObject({
      inalterados: 1,
      vinculados: 1,
      atualizados: 0,
    });
    const atendimento = await prisma.atendimento.findUniqueOrThrow({
      where: { id: existente.id },
      include: { evolucoes: true },
    });
    expect(atendimento).toMatchObject({ queixa: 'Registrado no novo', status: 'EM_ANDAMENTO' });
    expect(atendimento.evolucoes.map((e) => e.texto)).toEqual(['Evolução fictícia 3']);
  });

  it('reexecutar não duplica nem audita de novo', async () => {
    await migrar();
    const auditoria = await prisma.auditLog.count();

    const relatorio = await migrar();

    expect(await prisma.auditLog.count()).toBe(auditoria);
    expect(await prisma.atendimento.count()).toBe(2);
    expect(relatorio.contagens.evolucoes_atendimento).toMatchObject({ criados: 0, inalterados: 3 });
  });

  it('dry-run devolve o relatório e não grava nada', async () => {
    const relatorio = await migrar(true);

    expect(relatorio.dryRun).toBe(true);
    expect(relatorio.contagens.evolucoes_atendimento?.criados).toBe(3);
    expect(await prisma.atendimento.count()).toBe(0);
    expect(await prisma.prontuario.count()).toBe(0);
  });
});

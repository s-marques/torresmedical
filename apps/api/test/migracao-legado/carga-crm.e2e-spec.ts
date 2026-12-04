import { randomUUID } from 'node:crypto';
import { Test } from '@nestjs/testing';
import { ENTIDADES_CRM } from '../../src/common/migracao-legado/carga-crm';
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

function opcao(id: number, tipo: string, valor: string, label: string): Linha {
  return { id, tipo, valor, label, ativo: true, created_at: '2026-05-29 14:51:18' };
}

function estagio(id: number, pipelineId: number, nome: string, marco: string | null): Linha {
  return {
    id,
    pipeline_id: pipelineId,
    nome,
    cor: '#3B82F6',
    marco,
    created_at: '2026-05-29 14:51:18',
    updated_at: null,
  };
}

function negocio(id: number, parcial: Linha = {}): Linha {
  return {
    id,
    pipeline_id: 1,
    estagio_id: 1,
    cliente_id: null,
    responsavel_id: null,
    titulo: `Negócio fictício ${id}`,
    valor: '1500.00',
    data_previsao_fechamento: null,
    status: 'aberto',
    motivo_perda: null,
    observacoes: null,
    origem: null,
    indicado_por: null,
    data_primeiro_contato: '2026-07-01',
    data_visita: null,
    data_proposta: null,
    data_contrato: null,
    created_at: '2026-07-01 10:00:00',
    updated_at: '2026-07-02 10:00:00',
    ...parcial,
  };
}

function pesquisa(id: number, parcial: Linha = {}): Linha {
  return {
    id,
    agendamento_id: null,
    cliente_id: null,
    profissional_id: null,
    nota: 9,
    comentario: null,
    status: 'finalizado',
    enviado_em: '2026-07-10 18:00:00',
    respondido_em: '2026-07-10 19:00:00',
    created_at: '2026-07-10 18:00:00',
    ...parcial,
  };
}

function envio(id: number, parcial: Linha = {}): Linha {
  return {
    id,
    cliente_id: 50,
    campanha_id: 1,
    tipo: 'automatica',
    enviado_em: '2026-08-01 09:00:10',
    ...parcial,
  };
}

/** Legado fictício: cada consulta é respondida pela tabela do primeiro `from`. */
const LEGADO: Record<string, Linha[]> = {
  crm_opcoes: [
    // Já migrada pelo domínio `cadastros` (origens_cliente): só é vinculada.
    opcao(1, 'origem', 'indicacao', 'Indicação'),
    opcao(2, 'origem', 'campanha_trafego_280726', 'Campanha tráfego 28/07/26'),
    opcao(3, 'origem', ' ', ' '),
    // Já cadastrado no novo: só é vinculado.
    opcao(10, 'motivo_perda', 'preco', 'Preço'),
    opcao(11, 'motivo_perda', 'concorrencia', 'Concorrência'),
    opcao(20, 'tipo_atividade', 'ligacao', 'Ligação'),
  ],
  pipelines: [
    { id: 1, nome: 'VENDAS FICTÍCIAS', created_at: '2026-05-29 14:51:18', updated_at: null },
    { id: 2, nome: 'funil existente', created_at: null, updated_at: null },
  ],
  estagios: [
    estagio(1, 1, 'CONTATO INICIADO', null),
    estagio(2, 1, 'PROPOSTA APRESENTADA', 'proposta'),
    // Mesma posição do anterior no legado: a ordem segue o id.
    estagio(3, 1, 'VENDA GANHA', 'contrato'),
    estagio(4, 1, 'ESTRANHO', 'estranho'),
    estagio(5, 3, 'SEM FUNIL', null),
  ],
  negocios: [
    negocio(1, {
      estagio_id: 3,
      status: 'ganho',
      cliente_id: 50,
      responsavel_id: 1,
      origem: 'indicacao',
      indicado_por: '  Dra. Fictícia  ',
      observacoes: 'Linha 1\nLinha 2',
      data_previsao_fechamento: '2026-08-15',
      data_proposta: '2026-08-01',
      data_contrato: '2026-08-10',
    }),
    negocio(2, {
      status: 'perdido',
      cliente_id: 999,
      origem: 'campanha_trafego_280726',
      motivo_perda: 'preco',
      updated_at: '2026-09-01 10:00:00',
    }),
    negocio(3, { status: 'perdido', motivo_perda: 'Não informado' }),
    negocio(4, { estagio_id: 4 }),
    negocio(5, { status: 'arquivado' }),
    negocio(6, { origem: 'tiktok', responsavel_id: 999 }),
  ],
  pesquisa_satisfacao: [
    pesquisa(1, {
      agendamento_id: 70,
      cliente_id: 50,
      profissional_id: 5,
      nota: 10,
      comentario: 'Comentário fictício',
    }),
    pesquisa(2, { agendamento_id: 71, cliente_id: 50, profissional_id: 5, nota: 7 }),
    // Órfã respondida: entra com os campos vazios (dev, PR #333).
    pesquisa(3),
    pesquisa(4, { status: 'enviado', nota: null, respondido_em: null }),
    // Mesmo agendamento da 1: o atendimento é único, fica só o agendamento.
    pesquisa(5, { agendamento_id: 70, cliente_id: 50, profissional_id: 5 }),
    pesquisa(6, { nota: null }),
  ],
  mensagens_auto: [
    {
      id: 1,
      nome: 'Aniversariantes do Dia',
      tipo_mensagem: 'texto',
      mensagem: 'Feliz aniversário, {nome}!',
      filtro_clientes: 'aniversariantes_hoje',
      dias_apos_compra: null,
      destino_tipo: 'clientes',
      horario_envio: '09:00:00',
      dias_semana: [6, 0, 1, 2, 3, 4, 5],
      ativo: true,
      ultimo_envio: '2026-11-30 09:00:48',
      created_at: '2026-07-20 14:45:58',
      updated_at: null,
    },
    {
      id: 2,
      nome: 'Com imagem',
      tipo_mensagem: 'imagem',
      mensagem: 'Texto fictício',
      filtro_clientes: 'todos',
      dias_apos_compra: null,
      destino_tipo: 'clientes',
      horario_envio: '10:00:00',
      dias_semana: [1],
      ativo: false,
      ultimo_envio: null,
      created_at: null,
      updated_at: null,
    },
  ],
  campanha_envios_log: [
    envio(1),
    // Repetido no mesmo dia: fica o primeiro (dev, PR #338).
    envio(2, { enviado_em: '2026-08-01 09:00:40' }),
    envio(3, { enviado_em: '2026-08-02 09:00:10' }),
    envio(4, { cliente_id: 999 }),
    envio(5, { campanha_id: 2 }),
    envio(6, { tipo: 'manual' }),
  ],
};

class FonteFalsa implements FonteLegado {
  consultar<T>(sql: string, parametros: unknown[] = []): Promise<T[]> {
    const tabela = /from\s+(\w+)/i.exec(sql)?.[1] ?? '';
    let linhas = LEGADO[tabela] ?? [];
    if (tabela === 'crm_opcoes') {
      const tipo = /tipo = '(\w+)'/.exec(sql)?.[1] ?? parametros[1];
      linhas = linhas.filter((linha) => linha.tipo === tipo);
    }
    if (/count\(/i.test(sql)) return Promise.resolve([{ total: String(linhas.length) }] as T[]);
    return Promise.resolve(linhas as T[]);
  }

  encerrar(): Promise<void> {
    return Promise.resolve();
  }
}

describe('Carga do CRM do legado (#178, e2e)', () => {
  let prisma: PrismaService;
  let service: MigracaoLegadoService;
  const fonte = new FonteFalsa();
  let usuario: string;
  let paciente: string;
  let profissional: string;
  let origemExistente: string;
  let motivoExistente: string;
  let pipelineExistente: string;
  const agendamento70 = randomUUID();
  const agendamento71 = randomUUID();
  const atendimento70 = randomUUID();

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
    // Domínios anteriores já rodaram: usuário, paciente, profissional, agendamentos e atendimento.
    const empresa = await prisma.empresa.create({
      data: { nome: 'Clínica Fictícia', documento: '11222333000181' },
    });
    usuario = (
      await prisma.usuario.create({
        data: { empresaId: empresa.id, nome: 'Vendedora Fictícia', email: 'vendas@example.com' },
      })
    ).id;
    paciente = (await prisma.paciente.create({ data: { nome: 'Paciente Fictício' } })).id;
    profissional = (
      await prisma.profissional.create({ data: { nome: 'Dra. Fictícia', corCalendario: 'verde' } })
    ).id;
    // Origem criada pela migração do `cadastros`: tem o CREATE do `system` no audit_log.
    origemExistente = (
      await prisma.origemCliente.create({
        data: {
          nome: 'Indicação',
          codigo: 'indicacao',
          ordem: 1,
          createdAt: new Date('2026-07-24'),
        },
      })
    ).id;
    await prisma.auditLog.create({
      data: {
        userId: 'system',
        action: 'CREATE',
        entity: 'OrigemCliente',
        entityId: origemExistente,
      },
    });
    motivoExistente = (
      await prisma.motivoPerda.create({ data: { nome: 'Preço', codigo: 'preco', ordem: 1 } })
    ).id;
    pipelineExistente = (
      await prisma.pipeline.create({ data: { nome: 'Funil Existente', ordem: 1 } })
    ).id;
    await prisma.migracaoLegadoId.createMany({
      data: [
        { entidade: 'usuarios', legadoId: 1n, novoModelo: 'usuario', novoId: usuario },
        { entidade: 'clientes', legadoId: 50n, novoModelo: 'paciente', novoId: paciente },
        {
          entidade: 'profissionais',
          legadoId: 5n,
          novoModelo: 'profissional',
          novoId: profissional,
        },
        {
          entidade: 'origens_cliente',
          legadoId: 2n,
          novoModelo: 'origemCliente',
          novoId: origemExistente,
        },
        {
          entidade: 'agendamentos',
          legadoId: 70n,
          novoModelo: 'agendamento',
          novoId: agendamento70,
        },
        {
          entidade: 'agendamentos',
          legadoId: 71n,
          novoModelo: 'agendamento',
          novoId: agendamento71,
        },
        {
          entidade: 'evolucoes_atendimento:atendimentos',
          legadoId: 70n,
          novoModelo: 'atendimento',
          novoId: atendimento70,
        },
      ],
    });
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  const migrar = (dryRun = false): Promise<RelatorioMigracao> =>
    executarDominio({ dominio: 'crm', dryRun, tenantId: 8 }, service, fonte);

  const novoId = async (entidade: string, legadoId: number): Promise<string> =>
    (
      await prisma.migracaoLegadoId.findUniqueOrThrow({
        where: { entidade_legadoId: { entidade, legadoId: BigInt(legadoId) } },
      })
    ).novoId;

  it('sem a agenda migrada, para e não grava nada', async () => {
    await prisma.migracaoLegadoId.deleteMany({ where: { entidade: 'agendamentos' } });
    await expect(migrar()).rejects.toMatchObject({ codigo: 'DOMINIO_PRE_REQUISITO' });
    expect(await prisma.negocio.count()).toBe(0);
  });

  it('concilia sem divergência não explicada e explica as recusas e os avisos', async () => {
    const relatorio = await migrar();

    expect(relatorio.ordem).toEqual(ENTIDADES_CRM.map((e) => e.nome));
    expect(relatorio.reconciliacao.filter((r) => r.naoExplicado !== 0)).toEqual([]);
    expect(relatorio.recusas.map((r) => `${r.entidade}#${r.legadoId}:${r.motivo}`).sort()).toEqual([
      'campanha_envios_log#2:ENVIO_REPETIDO_NO_DIA',
      'campanha_envios_log#4:PACIENTE_NAO_MIGRADO',
      'campanha_envios_log#5:AUTOMACAO_NAO_MIGRADA',
      'campanha_envios_log#6:TIPO_NAO_SUPORTADO',
      'crm_opcoes:origem#3:OPCAO_SEM_NOME',
      'estagios#4:MARCO_DESCONHECIDO',
      'estagios#5:PIPELINE_NAO_MIGRADO',
      'mensagens_auto#2:TIPO_NAO_SUPORTADO',
      'negocios#4:ESTAGIO_NAO_MIGRADO',
      'negocios#5:STATUS_DESCONHECIDO',
      'pesquisa_satisfacao#4:PESQUISA_NAO_RESPONDIDA',
      'pesquisa_satisfacao#6:NOTA_INVALIDA',
    ]);
    expect(relatorio.avisos.map((a) => `${a.entidade}#${a.legadoId}:${a.mensagem}`).sort()).toEqual(
      [
        'mensagens_auto#1:TROCAR_CANAL_ANTES_DO_CORTE',
        'negocios#2:PACIENTE_NAO_MIGRADO',
        'negocios#3:MOTIVO_PERDA_FORA_DA_LISTA',
        'negocios#6:ORIGEM_FORA_DA_LISTA',
        'negocios#6:RESPONSAVEL_NAO_MIGRADO',
        'pesquisa_satisfacao#5:ATENDIMENTO_COM_OUTRA_PESQUISA',
      ],
    );
  });

  it('origens e motivos: a lista única com as origens de cliente; o que já existe só é vinculado', async () => {
    const relatorio = await migrar();

    expect(relatorio.contagens['crm_opcoes:origem']).toMatchObject({ criados: 1, vinculados: 1 });
    expect(relatorio.contagens['crm_opcoes:motivo_perda']).toMatchObject({
      criados: 1,
      vinculados: 1,
    });
    expect(await novoId('crm_opcoes:origem', 1)).toBe(origemExistente);
    const campanha = await prisma.origemCliente.findUniqueOrThrow({
      where: { id: await novoId('crm_opcoes:origem', 2) },
    });
    expect(campanha).toMatchObject({
      nome: 'Campanha tráfego 28/07/26',
      codigo: 'campanha_trafego_28_07_26',
      ordem: 2,
      ativa: true,
    });
    await expectAudit(prisma, {
      action: 'CREATE',
      entity: 'OrigemCliente',
      entityId: campanha.id,
      userId: 'system',
    });
    expect(await novoId('crm_opcoes:motivo_perda', 10)).toBe(motivoExistente);
    const concorrencia = await prisma.motivoPerda.findUniqueOrThrow({
      where: { id: await novoId('crm_opcoes:motivo_perda', 11) },
    });
    expect(concorrencia).toMatchObject({ nome: 'Concorrência', codigo: 'concorrencia', ordem: 2 });
  });

  it('funil e estágios na ordem do legado; o funil com o mesmo nome só é vinculado', async () => {
    await migrar();

    expect(await novoId('pipelines', 2)).toBe(pipelineExistente);
    const pipeline = await prisma.pipeline.findUniqueOrThrow({
      where: { id: await novoId('pipelines', 1) },
      include: { estagios: { orderBy: { ordem: 'asc' } } },
    });
    expect(pipeline).toMatchObject({ nome: 'VENDAS FICTÍCIAS', ordem: 2, deletedAt: null });
    expect(pipeline.estagios.map((e) => [e.nome, e.marco, e.ordem, e.cor])).toEqual([
      ['CONTATO INICIADO', null, 1, '#3b82f6'],
      ['PROPOSTA APRESENTADA', 'PROPOSTA', 2, '#3b82f6'],
      ['VENDA GANHA', 'CONTRATO', 3, '#3b82f6'],
    ]);
  });

  it('negócios com contato, origem, indicação, motivo e datas do funil (#295)', async () => {
    await migrar();

    const ganho = await prisma.negocio.findUniqueOrThrow({
      where: { id: await novoId('negocios', 1) },
    });
    expect(ganho).toMatchObject({
      pipelineId: await novoId('pipelines', 1),
      estagioId: await novoId('estagios', 3),
      titulo: 'Negócio fictício 1',
      status: 'GANHO',
      contatoTipo: 'PACIENTE',
      contatoId: paciente,
      responsavelId: usuario,
      origemClienteId: origemExistente,
      indicadoPor: 'Dra. Fictícia',
      observacoes: 'Linha 1\nLinha 2',
      previsaoFechamento: new Date('2026-08-15T00:00:00Z'),
      // Datas do funil: meia-noite em São Paulo.
      marcoPrimeiroContatoEm: new Date('2026-07-01T03:00:00Z'),
      marcoPropostaEm: new Date('2026-08-01T03:00:00Z'),
      marcoContratoEm: new Date('2026-08-10T03:00:00Z'),
      // Ganho: fecha na data do contrato.
      fechadoEm: new Date('2026-08-10T03:00:00Z'),
      createdAt: new Date('2026-07-01T13:00:00Z'),
    });
    expect(Number(ganho.valor)).toBe(1500);
    await expectAudit(prisma, {
      action: 'CREATE',
      entity: 'Negocio',
      entityId: ganho.id,
      userId: 'system',
    });

    const perdido = await prisma.negocio.findUniqueOrThrow({
      where: { id: await novoId('negocios', 2) },
    });
    expect(perdido).toMatchObject({
      status: 'PERDIDO',
      contatoTipo: null,
      contatoId: null,
      motivoPerdaId: motivoExistente,
      origemClienteId: await novoId('crm_opcoes:origem', 2),
      // Perdido: fecha no `updated_at`.
      fechadoEm: new Date('2026-09-01T13:00:00Z'),
    });
    const semMotivo = await prisma.negocio.findUniqueOrThrow({
      where: { id: await novoId('negocios', 3) },
    });
    expect(semMotivo).toMatchObject({ motivoPerdaId: null, status: 'PERDIDO' });
    const aberto = await prisma.negocio.findUniqueOrThrow({
      where: { id: await novoId('negocios', 6) },
    });
    expect(aberto).toMatchObject({ fechadoEm: null, origemClienteId: null, responsavelId: null });
  });

  it('pesquisas respondidas com o atendimento, o agendamento e as datas originais (#296)', async () => {
    await migrar();

    const pesquisas = await prisma.pesquisaNps.findMany({ orderBy: { createdAt: 'asc' } });
    expect(pesquisas).toHaveLength(4);
    const primeira = await prisma.pesquisaNps.findUniqueOrThrow({
      where: { id: await novoId('pesquisa_satisfacao', 1) },
    });
    expect(primeira).toMatchObject({
      atendimentoId: atendimento70,
      agendamentoId: agendamento70,
      pacienteId: paciente,
      profissionalId: profissional,
      status: 'RESPONDIDA',
      nota: 10,
      comentario: 'Comentário fictício',
      enviadaEm: new Date('2026-07-10T21:00:00Z'),
      respondidaEm: new Date('2026-07-10T22:00:00Z'),
    });
    expect(
      await prisma.pesquisaNps.findUniqueOrThrow({
        where: { id: await novoId('pesquisa_satisfacao', 2) },
      }),
    ).toMatchObject({ atendimentoId: null, agendamentoId: agendamento71, nota: 7 });
    expect(
      await prisma.pesquisaNps.findUniqueOrThrow({
        where: { id: await novoId('pesquisa_satisfacao', 3) },
      }),
    ).toMatchObject({
      atendimentoId: null,
      agendamentoId: null,
      pacienteId: null,
      profissionalId: null,
    });
    expect(
      await prisma.pesquisaNps.findUniqueOrThrow({
        where: { id: await novoId('pesquisa_satisfacao', 5) },
      }),
    ).toMatchObject({ atendimentoId: null, agendamentoId: agendamento70 });
  });

  it('automação de aniversário ativa no canal Legado e histórico de envios como ENVIADO (#298)', async () => {
    await migrar();

    const automacao = await prisma.mensagemAutomatica.findUniqueOrThrow({
      where: { id: await novoId('mensagens_auto', 1) },
      include: { canal: true, envios: { orderBy: { dia: 'asc' } } },
    });
    expect(automacao).toMatchObject({
      nome: 'Aniversariantes do Dia',
      tipoEnvio: 'TEXTO',
      filtro: 'ANIVERSARIANTES_DIA',
      horario: '09:00',
      diasSemana: [0, 1, 2, 3, 4, 5, 6],
      mensagem: 'Feliz aniversário, {nome}!',
      ativa: true,
      ultimaExecucaoDia: new Date('2026-11-30T00:00:00Z'),
      ultimoEnvioEm: new Date('2026-11-30T12:00:48Z'),
    });
    expect(automacao.canal).toMatchObject({ nome: 'Legado', numero: '' });
    expect(
      automacao.envios.map((e) => [e.status, e.pacienteId, e.dia?.toISOString().slice(0, 10)]),
    ).toEqual([
      ['ENVIADO', paciente, '2026-08-01'],
      ['ENVIADO', paciente, '2026-08-02'],
    ]);
    expect(automacao.envios[0]).toMatchObject({
      programadoPara: new Date('2026-08-01T12:00:10Z'),
      enfileiradoEm: new Date('2026-08-01T12:00:10Z'),
    });
    await expectAudit(prisma, {
      action: 'CREATE',
      entity: 'MensagemAutomatica',
      entityId: automacao.id,
      userId: 'system',
    });
  });

  it('reexecutar não duplica nem audita de novo, e a origem do cadastros segue só vinculada', async () => {
    await migrar();
    const auditoria = await prisma.auditLog.count();

    const relatorio = await migrar();

    expect(await prisma.auditLog.count()).toBe(auditoria);
    expect(await prisma.negocio.count()).toBe(4);
    expect(await prisma.envioCampanha.count()).toBe(2);
    expect(await prisma.canalWhatsapp.count()).toBe(1);
    expect(relatorio.contagens['crm_opcoes:origem']).toMatchObject({
      atualizados: 0,
      inalterados: 1,
      vinculados: 1,
    });
    expect(relatorio.contagens.negocios).toMatchObject({ criados: 0, inalterados: 4 });
    expect(relatorio.contagens.pesquisa_satisfacao).toMatchObject({ criados: 0, inalterados: 4 });
    expect(relatorio.contagens.campanha_envios_log).toMatchObject({ criados: 0, inalterados: 2 });
    const origem = await prisma.origemCliente.findUniqueOrThrow({ where: { id: origemExistente } });
    expect(origem.createdAt).toEqual(new Date('2026-07-24'));
  });

  it('dry-run devolve o relatório e não grava nada', async () => {
    const relatorio = await migrar(true);

    expect(relatorio.dryRun).toBe(true);
    expect(relatorio.contagens.negocios?.criados).toBe(4);
    expect(await prisma.negocio.count()).toBe(0);
    expect(await prisma.mensagemAutomatica.count()).toBe(0);
  });
});

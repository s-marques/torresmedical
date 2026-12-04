import { Test } from '@nestjs/testing';
import { ENTIDADES_AGENDA } from '../../src/common/migracao-legado/carga-agenda';
import { ENTIDADES_CATALOGOS } from '../../src/common/migracao-legado/carga-catalogos';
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
import { criarMotivoOutro } from '../utils/motivos-cancelamento';

type Linha = Record<string, unknown>;

function agendamento(id: number, parcial: Linha = {}): Linha {
  return {
    id,
    cliente_id: 100,
    profissional_id: 200,
    data_hora: '2026-07-10 09:00:00',
    duracao: 30,
    status: 'agendado',
    tipo: null,
    observacoes: null,
    valor: null,
    confirmado: 'pendente',
    data_confirmacao: null,
    cancelado_em: null,
    motivo_cancelamento: null,
    recorrencia_id: null,
    pacote_id: null,
    produto_id: null,
    convenio_id: null,
    created_at: '2026-07-01 08:00:00',
    updated_at: null,
    ...parcial,
  };
}

function confirmacao(id: number, parcial: Linha): Linha {
  return {
    id,
    agendamento_id: 1,
    canal: 'whatsapp',
    status: 'enviado',
    mensagem: 'msg_confirmacao_1_enviada',
    respondido_em: null,
    created_at: `2026-07-0${id % 9} 09:00:00`,
    ...parcial,
  };
}

/**
 * Legado fictício (o banco do legado não fica no CI e os dados reais não entram em teste): cada
 * consulta é respondida pela tabela do primeiro `from`.
 */
const LEGADO: Record<string, Linha[]> = {
  formas_pgto: [
    // Já existe no sistema novo (mesmo nome e finalidade): só vincula.
    {
      id: 9,
      nome: 'pix',
      tipo: 'pix',
      taxa_percentual: '0',
      prazo_recebimento: 0,
      ativo: true,
      max_parcelas: 1,
      movimenta_banco: true,
      sistema: false,
    },
    {
      id: 13,
      nome: 'Convênio',
      tipo: 'convenio',
      taxa_percentual: '0',
      prazo_recebimento: 30,
      ativo: true,
      max_parcelas: 1,
      movimenta_banco: true,
      sistema: false,
    },
    // Inativa e fora do sistema: migra inativa (dev, 04/12/2026).
    {
      id: 28,
      nome: 'teste',
      tipo: 'dinheiro',
      taxa_percentual: '0',
      prazo_recebimento: 0,
      ativo: false,
      max_parcelas: 1,
      movimenta_banco: true,
      sistema: false,
    },
  ],
  categorias: [
    { id: 1, nome: 'Serviços Fictícios', descricao: null, cor: null, tipo: 'servico' },
    // Mesmo nome: vira a mesma categoria.
    { id: 2, nome: 'serviços fictícios', descricao: null, cor: null, tipo: 'servico' },
  ],
  fornecedores: [
    {
      id: 1,
      nome: 'Fornecedor Fictício',
      nome_fantasia: null,
      documento: '11.222.333/0001-81',
      email: null,
      telefone: null,
      celular: null,
      contato: null,
      endereco: 'Rua Fictícia, 1',
      logradouro: null,
      numero: null,
      complemento: null,
      bairro: null,
      cidade: null,
      uf: '',
      cep: null,
      observacoes: null,
      ativo: true,
      created_at: null,
      updated_at: null,
    },
  ],
  produtos: [
    {
      id: 50,
      categoria_id: 2,
      nome: 'Procedimento Fictício',
      descricao: null,
      codigo_barras: null,
      sku: null,
      tipo: 'servico',
      preco_custo: null,
      preco_venda: '300.00',
      estoque_minimo: '0',
      estoque_atual: '0',
      controla_estoque: false,
      ncm: null,
      tem_foto: false,
      ativo: true,
      codigo_fornecedor: null,
      marca: null,
      created_at: '2026-05-01 10:00:00',
      updated_at: null,
    },
  ],
  tipos_agendamento: [
    // "Consulta" já existe no sistema novo: só vincula.
    {
      id: 1,
      nome: 'Consulta',
      permite_procedimento: true,
      cor: '#f0ccd7',
      duracao_padrao: 60,
      ativo: true,
      permite_pacote: true,
      is_soroterapia: false,
      created_at: null,
    },
    {
      id: 2,
      nome: 'Reunião',
      permite_procedimento: false,
      cor: '#bdf94e',
      duracao_padrao: 30,
      ativo: true,
      permite_pacote: false,
      is_soroterapia: false,
      created_at: null,
    },
  ],
  modelos_confirmacao: [
    {
      id: 1,
      tipo_agendamento: 'Reunião',
      msg1_texto: 'Olá {paciente}',
      msg2_texto: 'Lembrete 2',
      msg3_texto: 'Lembrete 3',
      lembrete_texto: 'Hoje',
      lembrete_nao_confirmou_texto: 'Confirme',
      created_at: null,
      updated_at: null,
    },
    {
      id: 2,
      tipo_agendamento: 'Tipo Inexistente',
      msg1_texto: 'x',
      msg2_texto: 'x',
      msg3_texto: 'x',
      lembrete_texto: 'x',
      lembrete_nao_confirmou_texto: 'x',
      created_at: null,
      updated_at: null,
    },
  ],
  horarios: [
    {
      id: 1,
      profissional_id: 200,
      dia_semana: 1,
      hora_inicio: '08:00:00',
      hora_fim: '18:00:00',
      intervalo_inicio: '12:00:00',
      intervalo_fim: '13:00:00',
      ativo: true,
      created_at: null,
    },
  ],
  bloqueios: [
    {
      id: 1,
      profissional_id: 200,
      data_inicio: '2026-06-27 09:00:00',
      data_fim: '2026-06-27 18:00:00',
      motivo: 'Congresso / Curso',
      recorrente: false,
      created_at: null,
    },
    // Profissional que não migrou.
    {
      id: 2,
      profissional_id: 999,
      data_inicio: '2026-07-01 00:00:00',
      data_fim: '2026-07-02 23:59:00',
      motivo: 'Férias',
      recorrente: false,
      created_at: null,
    },
  ],
  pacotes: [
    {
      id: 1,
      cliente_id: 100,
      profissional_id: 200,
      nome: '10 sessões',
      descricao: null,
      quantidade_total: 10,
      quantidade_usada: 1,
      valor_total: '900.00',
      data_inicio: '2026-07-01',
      data_vencimento: null,
      status: 'ativo',
      observacoes: null,
      created_at: null,
      updated_at: null,
    },
  ],
  pacote_itens: [
    {
      id: 1,
      pacote_id: 1,
      produto_id: 50,
      nome: 'Sessão',
      quantidade_total: 10,
      valor_unitario: '90.00',
    },
  ],
  agendamentos: [
    agendamento(1, {
      status: 'realizado',
      tipo: 'consulta',
      confirmado: 'confirmado',
      data_confirmacao: '2026-07-09 18:00:00',
      produto_id: 50,
      convenio_id: 13,
      pacote_id: 1,
      valor: '250.00',
      recorrencia_id: 7,
    }),
    agendamento(2, {
      data_hora: '2026-07-17 09:00:00',
      tipo: 'Reunião Online',
      recorrencia_id: 7,
    }),
    agendamento(3, {
      status: 'cancelado',
      cancelado_em: '2026-07-05 14:00:00',
      motivo_cancelamento: 'Motivo fictício',
    }),
    // Data de 1968 (erro de digitação): migra como está, com aviso (dev, 04/12/2026).
    agendamento(4, { data_hora: '1968-12-28 15:00:00' }),
    // Paciente que não migrou: recusado, e o cancelamento também.
    agendamento(5, { cliente_id: 999, status: 'cancelado' }),
  ],
  confirmacoes_agendamentos: [
    confirmacao(1, {
      status: 'falha',
      mensagem:
        "msg_confirmacao_1_enviada: {'error': 'no LID found for 5500000000000@s.whatsapp.net'}",
    }),
    confirmacao(2, {}),
    confirmacao(3, { mensagem: 'lembrete_nao_confirmou_enviado' }),
    confirmacao(4, {
      status: 'confirmado',
      mensagem: 'Paciente respondeu',
      respondido_em: '2026-07-04 10:00:00',
    }),
    confirmacao(5, { status: 'confirmado', canal: 'manual', mensagem: 'Confirmado pela agenda' }),
    // Agendamento recusado (paciente não migrado): a confirmação também é recusada.
    confirmacao(6, { agendamento_id: 5 }),
    confirmacao(7, { mensagem: 'etapa_desconhecida' }),
  ],
  pacote_utilizacoes: [
    {
      id: 1,
      pacote_id: 1,
      agendamento_id: 1,
      pacote_item_id: 1,
      profissional_id: null,
      agendamento_profissional_id: 200,
      data_uso: '2026-07-10 10:00:00',
      quantidade: 1,
      observacoes: null,
      created_at: '2026-07-16 08:00:00',
    },
  ],
};

const ehResposta = (l: Linha): boolean =>
  ['confirmado', 'reagendar', 'cancelado'].includes(String(l.status));

/** Contagens filtradas das entidades com ":" (mesmo critério das consultas da carga). */
function contar(sql: string, linhas: Linha[]): number {
  if (/count\(distinct recorrencia_id\)/.test(sql)) {
    return new Set(linhas.map((l) => l.recorrencia_id).filter((r) => r != null)).size;
  }
  if (/status\)\) = 'cancelado'/.test(sql))
    return linhas.filter((l) => l.status === 'cancelado').length;
  if (/and not \(/.test(sql)) return linhas.filter((l) => !ehResposta(l)).length;
  if (/status\)\) in/.test(sql)) return linhas.filter(ehResposta).length;
  return linhas.length;
}

class FonteFalsa implements FonteLegado {
  consultar<T>(sql: string): Promise<T[]> {
    const tabela = /from\s+(\w+)/i.exec(sql)?.[1] ?? '';
    const linhas = LEGADO[tabela] ?? [];
    if (/count\(/i.test(sql)) {
      return Promise.resolve([{ total: String(contar(sql, linhas)) }] as T[]);
    }
    return Promise.resolve(linhas as T[]);
  }

  encerrar(): Promise<void> {
    return Promise.resolve();
  }
}

describe('Carga de catálogos e agenda do legado (#178, e2e)', () => {
  let prisma: PrismaService;
  let service: MigracaoLegadoService;
  const fonte = new FonteFalsa();
  let pacienteId: string;
  let profissionalId: string;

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
    await criarMotivoOutro(prisma, 'CONSULTA');
    await prisma.tipoAgendamento.create({ data: { nome: 'Consulta', duracaoMinutos: 30 } });
    await prisma.formaPagamento.create({
      data: { nome: 'PIX', finalidade: 'RECEBER', tipo: 'PIX' },
    });
    // Domínio `cadastros` já rodou: paciente e profissional com de-para.
    pacienteId = (await prisma.paciente.create({ data: { nome: 'Paciente Fictício' } })).id;
    profissionalId = (await prisma.profissional.create({ data: { nome: 'Profissional Fictício' } }))
      .id;
    await prisma.migracaoLegadoId.createMany({
      data: [
        { entidade: 'clientes', legadoId: 100n, novoModelo: 'paciente', novoId: pacienteId },
        {
          entidade: 'profissionais',
          legadoId: 200n,
          novoModelo: 'profissional',
          novoId: profissionalId,
        },
      ],
    });
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  const migrar = (dominio: string, dryRun = false): Promise<RelatorioMigracao> =>
    executarDominio({ dominio, dryRun, tenantId: 8 }, service, fonte);

  const novoId = async (entidade: string, legadoId: number): Promise<string> =>
    (
      await prisma.migracaoLegadoId.findUniqueOrThrow({
        where: { entidade_legadoId: { entidade, legadoId: BigInt(legadoId) } },
      })
    ).novoId;

  const recusas = (relatorio: RelatorioMigracao): string[] =>
    relatorio.recusas.map((r) => `${r.entidade}#${r.legadoId}:${r.motivo}`);

  it('catálogos: vincula o que já existe, migra a forma inativa e concilia', async () => {
    const relatorio = await migrar('catalogos');

    expect(relatorio.ordem).toEqual(ENTIDADES_CATALOGOS.map((e) => e.nome));
    expect(relatorio.reconciliacao.every((r) => r.naoExplicado === 0)).toBe(true);
    expect(recusas(relatorio)).toEqual([]);
    expect(relatorio.contagens.formas_pgto).toMatchObject({ criados: 2, vinculados: 1 });
    const inativa = await prisma.formaPagamento.findUniqueOrThrow({
      where: { id: await novoId('formas_pgto', 28) },
    });
    expect(inativa.ativo).toBe(false);
    expect(relatorio.contagens.categorias).toMatchObject({ criados: 1, vinculados: 1 });
    expect(await novoId('categorias', 2)).toBe(await novoId('categorias', 1));

    const produto = await prisma.produto.findUniqueOrThrow({
      where: { id: await novoId('produtos', 50) },
    });
    expect(produto).toMatchObject({ tipo: 'SERVICO', categoriaId: await novoId('categorias', 1) });
    expect(Number(produto.precoVenda)).toBe(300);
    await expectAudit(prisma, {
      action: 'CREATE',
      entity: 'Produto',
      entityId: produto.id,
      userId: 'system',
    });
    const fornecedor = await prisma.fornecedor.findUniqueOrThrow({
      where: { id: await novoId('fornecedores', 1) },
    });
    expect(fornecedor).toMatchObject({
      documento: '11222333000181',
      logradouro: 'Rua Fictícia, 1',
      uf: null,
    });
  });

  it('forma já vinculada a um registro do novo não é alterada ao reexecutar, mesmo com outro tipo', async () => {
    // Vínculo de uma carga anterior (casado só por nome e finalidade) com tipo diferente do legado.
    const existente = await prisma.formaPagamento.create({
      data: { nome: 'Convênio', finalidade: 'RECEBER', tipo: 'DINHEIRO' },
    });
    await prisma.migracaoLegadoId.create({
      data: {
        entidade: 'formas_pgto',
        legadoId: 13n,
        novoModelo: 'formaPagamento',
        novoId: existente.id,
      },
    });

    const relatorio = await migrar('catalogos');

    expect(await novoId('formas_pgto', 13)).toBe(existente.id);
    expect(
      (await prisma.formaPagamento.findUniqueOrThrow({ where: { id: existente.id } })).tipo,
    ).toBe('DINHEIRO');
    expect(relatorio.contagens.formas_pgto).toMatchObject({ atualizados: 0, vinculados: 2 });
    expect(await prisma.auditLog.count({ where: { entityId: existente.id } })).toBe(0);
  });

  it('agenda sem os domínios anteriores para e não grava nada', async () => {
    await expect(migrar('agenda')).rejects.toMatchObject({ codigo: 'DOMINIO_PRE_REQUISITO' });
    expect(await prisma.agendamento.count()).toBe(0);
  });

  it('agenda: concilia sem divergência não explicada e explica as recusas', async () => {
    await migrar('catalogos');
    const relatorio = await migrar('agenda');

    expect(relatorio.ordem).toEqual(ENTIDADES_AGENDA.map((e) => e.nome));
    expect(relatorio.reconciliacao.filter((r) => r.naoExplicado !== 0)).toEqual([]);
    expect(recusas(relatorio).sort()).toEqual(
      [
        'modelos_confirmacao#2:TIPO_NAO_MIGRADO',
        'bloqueios#2:PROFISSIONAL_NAO_MIGRADO',
        'agendamentos#5:PACIENTE_NAO_MIGRADO',
        'agendamentos:cancelamentos#5:AGENDAMENTO_NAO_MIGRADO',
        'confirmacoes_agendamentos:envios#6:AGENDAMENTO_NAO_MIGRADO',
        'confirmacoes_agendamentos:envios#7:CONFIRMACAO_DESCONHECIDA',
      ].sort(),
    );
    expect(relatorio.contagens.tipos_agendamento).toMatchObject({ criados: 1, vinculados: 1 });
    expect(relatorio.avisos.map((a) => `${a.entidade}#${a.legadoId}`)).toContain('agendamentos#4');
    const antigo = await prisma.agendamento.findUniqueOrThrow({
      where: { id: await novoId('agendamentos', 4) },
    });
    expect(antigo.inicio.toISOString()).toBe('1968-12-28T18:00:00.000Z');
  });

  it('agendamento: status, confirmação, tipo, procedimento, convênio, pacote e série (#287)', async () => {
    await migrar('catalogos');
    await migrar('agenda');

    const primeiro = await prisma.agendamento.findUniqueOrThrow({
      where: { id: await novoId('agendamentos', 1) },
      include: { tipoAgendamento: true },
    });
    expect(primeiro).toMatchObject({
      pacienteId,
      profissionalId,
      salaId: null,
      inicio: new Date('2026-07-10T12:00:00.000Z'),
      status: 'ATENDIDO',
      confirmacao: 'CONFIRMADO',
      confirmadoEm: new Date('2026-07-09T21:00:00.000Z'),
      produtoId: await novoId('produtos', 50),
      convenio: true,
      convenioFormaPagamentoId: await novoId('formas_pgto', 13),
      pacoteId: await novoId('pacotes', 1),
      createdAt: new Date('2026-07-01T11:00:00.000Z'),
    });
    expect(primeiro.tipoAgendamento?.nome).toBe('Consulta');

    const segundo = await prisma.agendamento.findUniqueOrThrow({
      where: { id: await novoId('agendamentos', 2) },
      include: { tipoAgendamento: true },
    });
    expect(segundo.tipoAgendamento?.nome).toBe('Reunião');
    expect(segundo.recorrenciaId).toBe(primeiro.recorrenciaId);
    expect(segundo.recorrenciaId).toBe(await novoId('agendamentos:recorrencias', 7));
  });

  it('cancelado ganha Cancelamento com motivo Outro e o texto do legado', async () => {
    await migrar('catalogos');
    await migrar('agenda');

    const agendamentoId = await novoId('agendamentos', 3);
    const cancelamento = await prisma.cancelamento.findUniqueOrThrow({
      where: { id: await novoId('agendamentos:cancelamentos', 3) },
      include: { motivo: true },
    });
    expect(cancelamento).toMatchObject({
      tipo: 'CONSULTA',
      entidade: 'Agendamento',
      entidadeId: agendamentoId,
      motivoNome: 'Outro',
      observacao: 'Motivo fictício',
      canceladoEm: new Date('2026-07-05T17:00:00.000Z'),
      canceladoPorId: null,
      profissionalId,
    });
    expect(cancelamento.motivo?.codigo).toBe('outro');
  });

  it('confirmações: tentativas por etapa, falha sem dado pessoal e respostas (#288)', async () => {
    await migrar('catalogos');
    await migrar('agenda');
    const agendamentoId = await novoId('agendamentos', 1);

    const envios = await prisma.envioConfirmacao.findMany({
      where: { agendamentoId },
      orderBy: [{ etapa: 'asc' }, { tentativa: 'asc' }],
    });
    expect(envios.map((e) => [e.etapa, e.tentativa, e.status, e.erro])).toEqual([
      ['MSG1', 1, 'FALHA', 'SEM_WHATSAPP'],
      ['MSG1', 2, 'ENVIADO', null],
      ['LEMBRETE_NAO_CONFIRMOU', 1, 'ENVIADO', null],
    ]);
    const respostas = await prisma.respostaConfirmacao.findMany({
      where: { agendamentoId },
      orderBy: { createdAt: 'asc' },
    });
    expect(respostas.map((r) => [r.tipo, r.canal])).toEqual([
      ['CONFIRMOU', 'WHATSAPP'],
      ['CONFIRMOU', 'MANUAL'],
    ]);
    expect(respostas[0]?.respondidoEm).toEqual(new Date('2026-07-04T13:00:00.000Z'));
  });

  it('horários, bloqueios, modelo de confirmação, pacote e uso migram com os de-paras', async () => {
    await migrar('catalogos');
    await migrar('agenda');

    expect(
      await prisma.horarioAtendimento.findUniqueOrThrow({
        where: { id: await novoId('horarios', 1) },
      }),
    ).toMatchObject({
      profissionalId,
      tipo: 'SEMANAL',
      diaSemana: 1,
      inicio: '08:00',
      fim: '18:00',
      almocoInicio: '12:00',
      almocoFim: '13:00',
    });
    expect(
      await prisma.bloqueioAgenda.findUniqueOrThrow({
        where: { id: await novoId('bloqueios', 1) },
      }),
    ).toMatchObject({
      tipo: 'HORARIO',
      horaInicio: '09:00',
      horaFim: '18:00',
      motivo: 'CONGRESSO_CURSO',
    });

    const reuniao = await novoId('tipos_agendamento', 2);
    expect(
      await prisma.modeloConfirmacao.findUniqueOrThrow({ where: { tipoAgendamentoId: reuniao } }),
    ).toMatchObject({ msg1: 'Olá {paciente}', lembreteNaoConfirmado: 'Confirme' });

    const pacoteId = await novoId('pacotes', 1);
    expect(await prisma.pacote.findUniqueOrThrow({ where: { id: pacoteId } })).toMatchObject({
      pacienteId,
      profissionalId,
      sessoesTotal: 10,
      sessoesUsadas: 1,
      status: 'ATIVO',
    });
    expect(
      await prisma.pacoteItem.findUniqueOrThrow({ where: { id: await novoId('pacote_itens', 1) } }),
    ).toMatchObject({ pacoteId, produtoId: await novoId('produtos', 50), quantidade: 10 });
    expect(
      await prisma.pacoteUso.findUniqueOrThrow({
        where: { id: await novoId('pacote_utilizacoes', 1) },
      }),
    ).toMatchObject({
      pacoteId,
      profissionalId,
      agendamentoId: await novoId('agendamentos', 1),
      pacoteItemId: await novoId('pacote_itens', 1),
      dataUso: new Date('2026-07-10T13:00:00.000Z'),
    });
  });

  it('audita cada registro criado com o usuário system', async () => {
    await migrar('catalogos');
    await migrar('agenda');

    await expectAudit(prisma, {
      action: 'CREATE',
      entity: 'Agendamento',
      entityId: await novoId('agendamentos', 1),
      userId: 'system',
    });
    await expectAudit(prisma, {
      action: 'CREATE',
      entity: 'Cancelamento',
      entityId: await novoId('agendamentos:cancelamentos', 3),
      userId: 'system',
    });
    await expectAudit(prisma, {
      action: 'CREATE',
      entity: 'RespostaConfirmacao',
      entityId: await novoId('confirmacoes_agendamentos:respostas', 4),
      userId: 'system',
    });
  });

  it('reexecutar não duplica nem audita de novo o que não mudou', async () => {
    await migrar('catalogos');
    await migrar('agenda');
    const auditoria = await prisma.auditLog.count();
    const agendamentos = await prisma.agendamento.count();

    await migrar('catalogos');
    const relatorio = await migrar('agenda');

    expect(await prisma.auditLog.count()).toBe(auditoria);
    expect(await prisma.agendamento.count()).toBe(agendamentos);
    expect(relatorio.contagens.agendamentos).toMatchObject({ criados: 0, inalterados: 4 });
    expect(relatorio.contagens['confirmacoes_agendamentos:envios']).toMatchObject({
      criados: 0,
      inalterados: 3,
    });
  });

  it('dry-run devolve o relatório e não grava nada', async () => {
    await migrar('catalogos');
    const antes = await prisma.migracaoLegadoId.count();

    const relatorio = await migrar('agenda', true);

    expect(relatorio.dryRun).toBe(true);
    expect(relatorio.contagens.agendamentos?.criados).toBe(4);
    expect(await prisma.agendamento.count()).toBe(0);
    expect(await prisma.migracaoLegadoId.count()).toBe(antes);
  });
});

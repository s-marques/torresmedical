import { Test } from '@nestjs/testing';
import { ENTIDADES_FINANCEIRO } from '../../src/common/migracao-legado/carga-financeiro';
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

function plano(id: number, paiId: number | null, codigo: string, tipo: string): Linha {
  return {
    id,
    pai_id: paiId,
    codigo,
    nome: `Conta ${codigo}`,
    tipo,
    natureza: tipo === 'R' ? 'credora' : 'devedora',
    nivel: codigo.split('.').length,
    ativo: true,
    created_at: '2026-05-01 10:00:00',
    updated_at: null,
  };
}

function receber(id: number, parcial: Linha = {}): Linha {
  return {
    id,
    cliente_id: 100,
    plano_conta_id: null,
    conta_bancaria_id: null,
    contrato_sala_id: null,
    usuario_pagamento_id: null,
    plano_conta_juros_id: null,
    descricao: `Título fictício ${id}`,
    valor: '100.00',
    valor_recebido: null,
    data_emissao: '2026-06-01',
    data_vencimento: '2026-06-10',
    data_recebimento: null,
    forma_pagamento: null,
    documento: null,
    parcela: 1,
    total_parcelas: 1,
    status: 'pendente',
    observacoes: null,
    juros: null,
    desconto_pgto: null,
    grupo_parcela: null,
    created_at: '2026-06-01 10:00:00',
    updated_at: null,
    ...parcial,
  };
}

function pagar(id: number, parcial: Linha = {}): Linha {
  return {
    id,
    fornecedor_id: 300,
    funcionario_id: null,
    plano_conta_id: 2,
    conta_bancaria_id: null,
    plano_conta_juros_id: null,
    descricao: `Despesa fictícia ${id}`,
    valor: '30.00',
    valor_pago: null,
    data_emissao: '2026-06-01',
    data_vencimento: '2026-06-10',
    data_pagamento: null,
    forma_pagamento: null,
    documento: null,
    parcela: 1,
    total_parcelas: 1,
    status: 'pendente',
    observacoes: null,
    comprovante_url: null,
    juros: null,
    desconto_pgto: null,
    grupo_parcela: null,
    created_at: '2026-06-01 10:00:00',
    updated_at: null,
    ...parcial,
  };
}

function receita(id: number, parcial: Linha = {}): Linha {
  return {
    id,
    profissional_id: 200,
    cliente_id: 100,
    agendamento_id: 400,
    plano_conta_id: null,
    usuario_pagamento_id: null,
    descricao: `Receita fictícia ${id}`,
    valor: '80.00',
    valor_recebido: '80.00',
    data_emissao: '2026-06-05',
    data_vencimento: '2026-06-05',
    data_recebimento: '2026-06-05',
    forma_pagamento: 'Permuta',
    parcela: 1,
    total_parcelas: 1,
    status: 'recebido',
    observacoes: null,
    comprovante_url: null,
    created_at: '2026-06-05 10:00:00',
    updated_at: '2026-06-06 10:00:00',
    ...parcial,
  };
}

/** Legado fictício: cada consulta é respondida pela tabela do primeiro `from`. */
const LEGADO: Record<string, Linha[]> = {
  plano_contas: [
    plano(1, null, '6', 'D'),
    plano(2, 1, '6.1', 'D'),
    { ...plano(3, null, '9', 'D'), tipo: 'Z' },
    // Já cadastrada no sistema novo com o mesmo código: só vincula.
    plano(4, null, '4', 'R'),
  ],
  contas_bancarias: [
    {
      id: 1,
      nome: 'Conta Fictícia',
      banco: null,
      agencia: null,
      conta: null,
      tipo: 'corrente',
      saldo_atual: '-50.00',
      ativo: true,
      data_saldo_inicial: null,
      created_at: null,
      updated_at: null,
    },
    {
      id: 2,
      nome: 'caixa fictício',
      banco: null,
      agencia: null,
      conta: null,
      tipo: 'caixa',
      saldo_atual: '10.00',
      ativo: true,
      data_saldo_inicial: null,
      created_at: null,
      updated_at: null,
    },
  ],
  cargos: [
    {
      id: 1,
      nome: 'Cargo Fictício',
      descricao: null,
      departamento: null,
      salario_base: null,
      created_at: null,
      updated_at: null,
    },
  ],
  funcionarios: [
    {
      id: 1,
      cargo_id: 1,
      nome: 'Funcionário Fictício',
      cpf: null,
      rg: null,
      data_nascimento: null,
      data_admissao: '2026-01-05',
      data_demissao: null,
      telefone: null,
      email: null,
      endereco: null,
      salario: null,
      tipo_contrato: null,
      carga_horaria: null,
      pis: null,
      ctps: null,
      banco: null,
      agencia: null,
      conta: null,
      observacoes: null,
      ativo: true,
      created_at: null,
      updated_at: null,
    },
  ],
  receber: [
    receber(1, {
      status: 'recebido',
      valor_recebido: '98.00',
      desconto_pgto: '2.00',
      data_recebimento: '2026-06-12',
      conta_bancaria_id: 1,
      forma_pagamento: 'PIX',
      contrato_sala_id: 1,
      parcela: 1,
      total_parcelas: 2,
      grupo_parcela: '7f9c1b1e-0000-4000-8000-000000000001',
    }),
    // Mesmo contrato e mês: migra como título avulso.
    receber(2, { contrato_sala_id: 1, data_vencimento: '2026-06-20' }),
    receber(3, { cliente_id: 999 }),
    receber(4, { status: 'renegociado' }),
  ],
  pagar: [
    pagar(1, {
      status: 'pago',
      valor_pago: '30.00',
      data_pagamento: '2026-06-15',
      conta_bancaria_id: 1,
      forma_pagamento: 'Boleto',
      comprovante_url: 'r2://bucket/comprovante.pdf',
      data_vencimento: '0026-06-10',
    }),
    pagar(2, { fornecedor_id: null, funcionario_id: 1 }),
  ],
  receber_profissionais: [
    receita(1),
    receita(2, { profissional_id: 999 }),
    receita(3, { status: 'estornado', observacoes: 'Motivo fictício' }),
  ],
};

const status = (linha: Linha) => String(linha.status);

/** Contagens do legado com os mesmos filtros das consultas de `carga-financeiro.ts`. */
function contar(sql: string, linhas: Linha[]): number {
  if (/status = 'recebido'/.test(sql)) return linhas.filter((l) => status(l) === 'recebido').length;
  if (/status = 'pago'/.test(sql)) return linhas.filter((l) => status(l) === 'pago').length;
  if (/contrato_sala_id is not null/.test(sql)) {
    return linhas.filter((l) => l.contrato_sala_id != null && status(l) !== 'cancelado').length;
  }
  return linhas.length;
}

/** Recebido e pago por conta, como a consulta do saldo de abertura. */
function efeitosPorConta(): Linha[] {
  const contas = new Map<number, { recebido: number; pago: number; datas: string[] }>();
  const somar = (conta: unknown, data: unknown, recebido: number, pago: number) => {
    if (conta == null || data == null) return;
    const atual = contas.get(Number(conta)) ?? { recebido: 0, pago: 0, datas: [] };
    contas.set(Number(conta), {
      recebido: atual.recebido + recebido,
      pago: atual.pago + pago,
      datas: [...atual.datas, String(data)],
    });
  };
  for (const r of LEGADO.receber!.filter((l) => status(l) === 'recebido')) {
    somar(r.conta_bancaria_id, r.data_recebimento, Number(r.valor_recebido ?? r.valor), 0);
  }
  for (const p of LEGADO.pagar!.filter((l) => status(l) === 'pago')) {
    somar(p.conta_bancaria_id, p.data_pagamento, 0, Number(p.valor_pago ?? p.valor));
  }
  return [...contas].map(([conta, e]) => ({
    conta_bancaria_id: conta,
    recebido: String(e.recebido),
    pago: String(e.pago),
    primeira: e.datas.sort()[0],
  }));
}

class FonteFalsa implements FonteLegado {
  consultar<T>(sql: string): Promise<T[]> {
    if (/group by conta_bancaria_id/i.test(sql)) return Promise.resolve(efeitosPorConta() as T[]);
    const tabela = /from\s+(\w+)/i.exec(sql)?.[1] ?? '';
    const linhas = LEGADO[tabela] ?? [];
    if (/count\(/i.test(sql))
      return Promise.resolve([{ total: String(contar(sql, linhas)) }] as T[]);
    return Promise.resolve(linhas as T[]);
  }

  encerrar(): Promise<void> {
    return Promise.resolve();
  }
}

describe('Carga do financeiro do legado (#178, e2e)', () => {
  let prisma: PrismaService;
  let service: MigracaoLegadoService;
  const fonte = new FonteFalsa();
  let paciente: string;
  let profissional: string;
  let fornecedor: string;
  let agendamento: string;
  let contrato: string;
  let pix: string;
  let boleto: string;
  let permuta: string;
  let planoExistente: string;
  let caixaExistente: string;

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
    // Domínios anteriores já rodaram: de-para de pacientes, profissional, fornecedor, agenda e
    // contratos. O usuário do de-para não é usado pelo legado fictício.
    paciente = (await prisma.paciente.create({ data: { nome: 'Paciente Fictício' } })).id;
    profissional = (await prisma.profissional.create({ data: { nome: 'Profissional Fictício' } }))
      .id;
    fornecedor = (await prisma.fornecedor.create({ data: { nome: 'Fornecedor Fictício' } })).id;
    agendamento = (
      await prisma.agendamento.create({
        data: {
          pacienteId: paciente,
          profissionalId: profissional,
          inicio: new Date('2026-06-05T12:00:00.000Z'),
        },
      })
    ).id;
    const sala = await prisma.sala.create({ data: { nome: 'Sala Fictícia' } });
    contrato = (
      await prisma.contratoSala.create({
        data: {
          salaId: sala.id,
          modalidade: 'MENSAL',
          locatarioTipo: 'PROFISSIONAL',
          profissionalId: profissional,
          valorUnitario: 100,
          dataInicio: new Date('2026-01-01'),
        },
      })
    ).id;
    const forma = (nome: string, finalidade: 'RECEBER' | 'PAGAR', tipo: 'PIX' | 'PAGAMENTO') =>
      prisma.formaPagamento.create({ data: { nome, finalidade, tipo } });
    pix = (await forma('PIX', 'RECEBER', 'PIX')).id;
    boleto = (await forma('Boleto', 'PAGAR', 'PAGAMENTO')).id;
    permuta = (
      await prisma.formaPagamento.create({
        data: {
          nome: 'Permuta',
          finalidade: 'RECEBER',
          tipo: 'PERMUTA',
          sistema: true,
          movimentaContaBancaria: false,
        },
      })
    ).id;
    planoExistente = (
      await prisma.planoConta.create({ data: { codigo: '4', nome: 'Receitas', tipo: 'RECEITA' } })
    ).id;
    caixaExistente = (
      await prisma.contaBancaria.create({ data: { nome: 'Caixa Fictício', tipo: 'CAIXA' } })
    ).id;
    await prisma.migracaoLegadoId.createMany({
      data: [
        { entidade: 'clientes', legadoId: 100n, novoModelo: 'paciente', novoId: paciente },
        {
          entidade: 'profissionais',
          legadoId: 200n,
          novoModelo: 'profissional',
          novoId: profissional,
        },
        {
          entidade: 'usuarios',
          legadoId: 1n,
          novoModelo: 'usuario',
          novoId: '00000000-0000-4000-8000-000000000001',
        },
        { entidade: 'formas_pgto', legadoId: 1n, novoModelo: 'formaPagamento', novoId: pix },
        { entidade: 'fornecedores', legadoId: 300n, novoModelo: 'fornecedor', novoId: fornecedor },
        {
          entidade: 'agendamentos',
          legadoId: 400n,
          novoModelo: 'agendamento',
          novoId: agendamento,
        },
        { entidade: 'contratos_sala', legadoId: 1n, novoModelo: 'contratoSala', novoId: contrato },
      ],
    });
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  const migrar = (dryRun = false): Promise<RelatorioMigracao> =>
    executarDominio({ dominio: 'financeiro', dryRun, tenantId: 8 }, service, fonte);

  const novoId = async (entidade: string, legadoId: number): Promise<string> =>
    (
      await prisma.migracaoLegadoId.findUniqueOrThrow({
        where: { entidade_legadoId: { entidade, legadoId: BigInt(legadoId) } },
      })
    ).novoId;

  it('sem os contratos de sala migrados, para e não grava nada', async () => {
    await prisma.migracaoLegadoId.deleteMany({ where: { entidade: 'contratos_sala' } });
    await expect(migrar()).rejects.toMatchObject({ codigo: 'DOMINIO_PRE_REQUISITO' });
    expect(await prisma.contaReceber.count()).toBe(0);
  });

  it('concilia sem divergência não explicada e explica as recusas e os avisos', async () => {
    const relatorio = await migrar();

    expect(relatorio.ordem).toEqual(ENTIDADES_FINANCEIRO.map((e) => e.nome));
    expect(relatorio.reconciliacao.filter((r) => r.naoExplicado !== 0)).toEqual([]);
    expect(relatorio.recusas.map((r) => `${r.entidade}#${r.legadoId}:${r.motivo}`).sort()).toEqual(
      [
        'plano_contas#3:CODIGO_NOME_OU_TIPO_INVALIDO',
        'receber#3:PACIENTE_NAO_MIGRADO',
        'receber#4:STATUS_DESCONHECIDO',
        'receber:cobrancas#2:COMPETENCIA_JA_COBRADA',
        'receber_profissionais#2:PROFISSIONAL_NAO_MIGRADO',
      ].sort(),
    );
    expect(relatorio.avisos.map((a) => `${a.entidade}#${a.legadoId}:${a.mensagem}`).sort()).toEqual(
      [
        'contas_bancarias#2:SALDO_NAO_AJUSTADO_CONTA_JA_EXISTENTE',
        'pagar#1:COMPROVANTE_NAO_MIGRADO',
        'pagar#1:VENCIMENTO_ANO_CORRIGIDO',
        'receber#2:TITULO_AVULSO_DO_CONTRATO',
      ].sort(),
    );
  });

  it('plano de contas com hierarquia; o código já cadastrado só é vinculado (#306)', async () => {
    await migrar();

    expect(await novoId('plano_contas', 4)).toBe(planoExistente);
    const filha = await prisma.planoConta.findUniqueOrThrow({
      where: { id: await novoId('plano_contas', 2) },
    });
    expect(filha).toMatchObject({
      codigo: '6.1',
      tipo: 'DESPESA',
      natureza: 'DEVEDORA',
      nivel: 2,
      contaPaiId: await novoId('plano_contas', 1),
    });
    await expectAudit(prisma, {
      action: 'CREATE',
      entity: 'PlanoConta',
      entityId: filha.id,
      userId: 'system',
    });
  });

  it('saldo de abertura faz o saldo da conta bater com o legado (#310)', async () => {
    await migrar();

    const conta = await prisma.contaBancaria.findUniqueOrThrow({
      where: { id: await novoId('contas_bancarias', 1) },
    });
    // -50 (legado) = abertura + 98 recebido − 30 pago
    expect(Number(conta.saldoInicial)).toBe(-118);
    expect(conta).toMatchObject({
      dataSaldoInicial: new Date('2026-06-12T00:00:00.000Z'),
      saldoInicialConfirmado: false,
    });
    expect(await novoId('contas_bancarias', 2)).toBe(caixaExistente);
    expect(
      Number(
        (await prisma.contaBancaria.findUniqueOrThrow({ where: { id: caixaExistente } }))
          .saldoInicial,
      ),
    ).toBe(0);
  });

  it('receber: parcela, grupo, baixa com os valores do título e cobrança da competência (#307)', async () => {
    await migrar();

    const titulo = await prisma.contaReceber.findUniqueOrThrow({
      where: { id: await novoId('receber', 1) },
    });
    expect(titulo).toMatchObject({
      pacienteId: paciente,
      status: 'RECEBIDO',
      numeroParcela: 1,
      totalParcelas: 2,
      grupoParcelaId: '7f9c1b1e-0000-4000-8000-000000000001',
      contratoSalaId: contrato,
      competencia: '2026-06',
      formaPagamentoId: pix,
      dataEmissao: new Date('2026-06-01T00:00:00.000Z'),
    });
    const baixa = await prisma.contaReceberBaixa.findUniqueOrThrow({
      where: { id: await novoId('receber:baixas', 1) },
    });
    expect(baixa).toMatchObject({ contaReceberId: titulo.id, formaPagamentoId: pix });
    expect([Number(baixa.valorRecebido), Number(baixa.desconto)]).toEqual([98, 2]);
    expect(
      await prisma.contratoSalaCobranca.findUniqueOrThrow({
        where: { contratoSalaId_competencia: { contratoSalaId: contrato, competencia: '2026-06' } },
      }),
    ).toMatchObject({ contaReceberId: titulo.id });
    // O segundo título do mesmo mês migra, sem ser a cobrança do mês.
    expect(
      await prisma.contaReceber.findUniqueOrThrow({ where: { id: await novoId('receber', 2) } }),
    ).toMatchObject({ contratoSalaId: contrato, competencia: '2026-06', status: 'PENDENTE' });
  });

  it('pagar: aprovado, beneficiário funcionário, baixa com comprovante e ano corrigido (#308)', async () => {
    await migrar();

    const pago = await prisma.contaPagar.findUniqueOrThrow({
      where: { id: await novoId('pagar', 1) },
    });
    expect(pago).toMatchObject({
      beneficiarioTipo: 'FORNECEDOR',
      fornecedorId: fornecedor,
      status: 'PAGO',
      aprovacao: 'APROVADA',
      dataVencimento: new Date('2026-06-10T00:00:00.000Z'),
      planoContaId: await novoId('plano_contas', 2),
    });
    expect(
      await prisma.contaPagarBaixa.findUniqueOrThrow({
        where: { id: await novoId('pagar:baixas', 1) },
      }),
    ).toMatchObject({
      contaPagarId: pago.id,
      formaPagamentoId: boleto,
      divergencia: null,
      observacoes: 'Comprovante no sistema anterior: r2://bucket/comprovante.pdf',
    });
    const funcionarioId = await novoId('funcionarios', 1);
    expect(
      await prisma.contaPagar.findUniqueOrThrow({ where: { id: await novoId('pagar', 2) } }),
    ).toMatchObject({
      beneficiarioTipo: 'FUNCIONARIO',
      funcionarioId,
      fornecedorId: null,
      aprovacao: 'APROVADA',
    });
    expect(
      (await prisma.funcionario.findUniqueOrThrow({ where: { id: funcionarioId } })).cargoId,
    ).toBe(await novoId('cargos', 1));
  });

  it('receitas de profissionais: permuta de sistema, agendamento e estorno (#313)', async () => {
    await migrar();

    expect(
      await prisma.contaReceber.findUniqueOrThrow({
        where: { id: await novoId('receber_profissionais', 1) },
      }),
    ).toMatchObject({
      profissionalId: profissional,
      pacienteId: paciente,
      agendamentoId: agendamento,
      formaPagamentoId: permuta,
      status: 'RECEBIDO',
    });
    expect(
      await prisma.contaReceber.findUniqueOrThrow({
        where: { id: await novoId('receber_profissionais', 3) },
      }),
    ).toMatchObject({
      status: 'ESTORNADO',
      motivoEstorno: 'Motivo fictício',
      estornadoEm: new Date('2026-06-06T13:00:00.000Z'),
    });
  });

  it('reexecutar não duplica nem audita de novo', async () => {
    await migrar();
    const auditoria = await prisma.auditLog.count();

    const relatorio = await migrar();

    expect(await prisma.auditLog.count()).toBe(auditoria);
    expect(await prisma.contaReceber.count()).toBe(4);
    expect(relatorio.contagens.receber).toMatchObject({ criados: 0, inalterados: 2 });
    expect(relatorio.contagens.contas_bancarias).toMatchObject({ inalterados: 1, vinculados: 1 });
    expect(relatorio.avisos.map((a) => a.mensagem)).not.toContain('SALDO_DIFERENTE_DO_LEGADO');
  });

  it('dry-run devolve o relatório e não grava nada', async () => {
    const relatorio = await migrar(true);

    expect(relatorio.dryRun).toBe(true);
    expect(relatorio.contagens.pagar?.criados).toBe(2);
    expect(await prisma.contaPagar.count()).toBe(0);
    expect(await prisma.planoConta.count()).toBe(1);
  });
});

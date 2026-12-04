import {
  competenciaDoVencimento,
  dataTituloLegado,
  montarCargoLegado,
  montarContaBancariaLegado,
  montarContaPagarLegado,
  montarContaReceberLegado,
  montarFuncionarioLegado,
  montarPlanoContaLegado,
  montarReceitaProfissionalLegado,
  saldoDeAbertura,
  type ContaPagarLegadoLinha,
  type ContaReceberLegadoLinha,
  type FuncionarioLegadoLinha,
  type ReceitaProfissionalLegadoLinha,
} from './financeiro-legado';

/** Dados fictícios (CLAUDE.md, seção 6): nada vem do banco do legado. */
const RECEBER: ContaReceberLegadoLinha = {
  id: 1,
  cliente_id: 10,
  plano_conta_id: null,
  conta_bancaria_id: 1,
  contrato_sala_id: null,
  usuario_pagamento_id: null,
  plano_conta_juros_id: null,
  descricao: ' Mensalidade fictícia ',
  valor: '100.00',
  valor_recebido: '98.00',
  data_emissao: '2026-06-01',
  data_vencimento: '2026-06-10',
  data_recebimento: '2026-06-12',
  forma_pagamento: 'PIX',
  documento: null,
  parcela: 2,
  total_parcelas: 4,
  status: 'recebido',
  observacoes: null,
  juros: '0.00',
  desconto_pgto: '2.00',
  grupo_parcela: '7f9c1b1e-0000-4000-8000-000000000001',
  created_at: '2026-06-01 10:00:00',
  updated_at: '2026-06-12 15:00:00',
};

const PAGAR: ContaPagarLegadoLinha = {
  id: 1,
  fornecedor_id: 30,
  funcionario_id: null,
  plano_conta_id: 5,
  conta_bancaria_id: 1,
  plano_conta_juros_id: null,
  descricao: 'Conta fictícia',
  valor: '197.17',
  valor_pago: '201.32',
  data_emissao: '2026-07-01',
  data_vencimento: '2026-07-05',
  data_pagamento: '2026-07-08',
  forma_pagamento: 'Boleto',
  documento: '123',
  parcela: 1,
  total_parcelas: 1,
  status: 'pago',
  observacoes: null,
  comprovante_url: null,
  juros: '4.15',
  desconto_pgto: '0.00',
  grupo_parcela: null,
  created_at: '2026-07-01 09:00:00',
  updated_at: '2026-07-08 11:00:00',
};

const FUNCIONARIO: FuncionarioLegadoLinha = {
  id: 1,
  cargo_id: 2,
  nome: ' Funcionário Fictício ',
  cpf: '000.000.000-00',
  rg: null,
  data_nascimento: '0001-01-01',
  data_admissao: '2026-01-05',
  data_demissao: null,
  telefone: '(00) 0000-0000',
  email: ' FICTICIO@EXEMPLO.TEST ',
  endereco: null,
  salario: '2500.00',
  tipo_contrato: 'estágio',
  carga_horaria: 30,
  pis: null,
  ctps: null,
  banco: null,
  agencia: null,
  conta: null,
  observacoes: ' ',
  ativo: true,
  created_at: null,
  updated_at: null,
};

const RECEITA: ReceitaProfissionalLegadoLinha = {
  id: 1,
  profissional_id: 20,
  cliente_id: 10,
  agendamento_id: 5,
  plano_conta_id: null,
  usuario_pagamento_id: 3,
  descricao: 'Atendimento fictício',
  valor: '150.00',
  valor_recebido: '150.00',
  data_emissao: '2026-09-28',
  data_vencimento: '2026-09-28',
  data_recebimento: '2026-09-28',
  forma_pagamento: 'Voucher',
  parcela: 1,
  total_parcelas: 1,
  status: 'estornado',
  observacoes: ' Agendamento cancelado ',
  comprovante_url: 'r2://bucket/arquivo.pdf',
  created_at: '2026-09-28 10:00:00',
  updated_at: '2026-09-29 08:30:00',
};

describe('financeiro-legado (#178)', () => {
  it('plano de contas: os seis tipos (#306), natureza e recusa sem código', () => {
    const linha = {
      id: 1,
      pai_id: null,
      codigo: ' 5.1 ',
      nome: 'Custos',
      tipo: 'c',
      natureza: 'Devedora',
      nivel: 2,
      ativo: true,
      created_at: null,
      updated_at: null,
    };
    expect(montarPlanoContaLegado(linha)).toEqual({
      codigo: '5.1',
      dados: {
        codigo: '5.1',
        nome: 'Custos',
        tipo: 'CUSTO',
        natureza: 'DEVEDORA',
        nivel: 2,
        ativo: true,
      },
    });
    const tipos = ['D', 'R', 'A', 'P', 'X'].map(
      (tipo) => montarPlanoContaLegado({ ...linha, tipo })?.dados.tipo,
    );
    expect(tipos).toEqual(['DESPESA', 'RECEITA', 'ATIVO', 'PASSIVO', 'APURACAO']);
    expect(montarPlanoContaLegado({ ...linha, natureza: 'credora' })?.dados.natureza).toBe(
      'CREDORA',
    );
    expect(montarPlanoContaLegado({ ...linha, natureza: null })?.dados.natureza).toBeNull();
    expect(montarPlanoContaLegado({ ...linha, codigo: ' ' })).toBeNull();
    expect(montarPlanoContaLegado({ ...linha, tipo: 'Z' })).toBeNull();
  });

  it('conta bancária e saldo de abertura que fecha com o saldo do legado (#310)', () => {
    const conta = {
      id: 1,
      nome: ' Conta Fictícia ',
      banco: null,
      agencia: ' 0001 ',
      conta: null,
      tipo: 'Poupança',
      saldo_atual: '-10.00',
      ativo: null,
      created_at: null,
      updated_at: null,
    };
    expect(montarContaBancariaLegado(conta)).toEqual({
      nome: 'Conta Fictícia',
      dados: {
        nome: 'Conta Fictícia',
        tipo: 'POUPANCA',
        banco: null,
        agencia: '0001',
        conta: null,
        ativo: true,
      },
    });
    expect(montarContaBancariaLegado({ ...conta, tipo: 'outro' })?.dados.tipo).toBe('CORRENTE');
    expect(montarContaBancariaLegado({ ...conta, nome: null })).toBeNull();
    // -1.234,50 = abertura + 0,10 recebido − 0,20 pago
    expect(saldoDeAbertura(-1234.5, 0.1, 0.2)).toBe(-1234.4);
    expect(saldoDeAbertura(300, 120, 0)).toBe(180);
  });

  it('cargo e funcionário: tipo de contrato sem acento, data impossível vira aviso', () => {
    expect(
      montarCargoLegado({
        id: 1,
        nome: 'Recepção',
        descricao: null,
        departamento: null,
        salario_base: null,
        created_at: null,
        updated_at: null,
      }),
    ).toEqual({
      nome: 'Recepção',
      dados: { nome: 'Recepção', descricao: null, departamento: null, salarioBase: null },
    });
    expect(montarCargoLegado({ id: 2, nome: '', descricao: null } as never)).toBeNull();

    const funcionario = montarFuncionarioLegado(FUNCIONARIO);
    expect(funcionario?.dados).toMatchObject({
      nome: 'Funcionário Fictício',
      cpf: '00000000000',
      telefone: '0000000000',
      email: 'ficticio@exemplo.test',
      dataNascimento: null,
      dataAdmissao: new Date('2026-01-05T00:00:00.000Z'),
      salario: 2500,
      tipoContrato: 'ESTAGIO',
      observacoes: null,
      ativo: true,
    });
    expect(funcionario?.avisos).toEqual(['DATA_NASCIMENTO_INVALIDA']);
    expect(
      montarFuncionarioLegado({ ...FUNCIONARIO, tipo_contrato: 'freela', data_nascimento: null })
        ?.avisos,
    ).toEqual(['TIPO_CONTRATO_DESCONHECIDO']);
    expect(montarFuncionarioLegado({ ...FUNCIONARIO, nome: null })).toBeNull();
  });

  it('data de título: ano com dois dígitos vira 20xx, com aviso; competência do vencimento', () => {
    const avisos: string[] = [];
    expect(dataTituloLegado('0026-10-15', avisos, 'VENCIMENTO')).toEqual(
      new Date('2026-10-15T00:00:00.000Z'),
    );
    expect(dataTituloLegado('2026-10-15', avisos, 'EMISSAO')).toEqual(
      new Date('2026-10-15T00:00:00.000Z'),
    );
    expect(avisos).toEqual(['VENCIMENTO_ANO_CORRIGIDO']);
    expect(competenciaDoVencimento(new Date('2027-01-05T00:00:00.000Z'))).toBe('2027-01');
  });

  it('receber recebido: parcela, grupo, emissão e uma baixa com os valores do título (#307)', () => {
    expect(montarContaReceberLegado(RECEBER)).toEqual({
      avisos: [],
      dados: {
        descricao: 'Mensalidade fictícia',
        valor: 100,
        dataVencimento: new Date('2026-06-10T00:00:00.000Z'),
        dataEmissao: new Date('2026-06-01T00:00:00.000Z'),
        documento: null,
        numeroParcela: 2,
        totalParcelas: 4,
        grupoParcelaId: '7f9c1b1e-0000-4000-8000-000000000001',
        status: 'RECEBIDO',
        dataRecebimento: new Date('2026-06-12T00:00:00.000Z'),
        observacoes: null,
        createdAt: new Date('2026-06-01T13:00:00.000Z'),
        updatedAt: new Date('2026-06-12T18:00:00.000Z'),
      },
      baixa: {
        dataRecebimento: new Date('2026-06-12T00:00:00.000Z'),
        valorRecebido: 98,
        juros: 0,
        desconto: 2,
        documento: null,
        createdAt: new Date('2026-06-12T18:00:00.000Z'),
      },
    });
  });

  it('receber pendente ou cancelado não tem baixa; status desconhecido é recusado', () => {
    const pendente = montarContaReceberLegado({
      ...RECEBER,
      status: 'pendente',
      descricao: null,
      parcela: 0,
      total_parcelas: null,
      plano_conta_juros_id: 9,
    });
    expect(pendente?.baixa).toBeNull();
    expect(pendente?.dados).toMatchObject({
      descricao: 'Título do legado',
      status: 'PENDENTE',
      numeroParcela: null,
      totalParcelas: 1,
      dataRecebimento: null,
    });
    expect(pendente?.avisos).toEqual(['PLANO_DE_CONTAS_DOS_JUROS_NAO_MIGRADO']);
    expect(montarContaReceberLegado({ ...RECEBER, status: 'cancelado' })?.baixa).toBeNull();
    expect(montarContaReceberLegado({ ...RECEBER, status: 'renegociado' })).toBeNull();
  });

  it('pagar pago: aprovado, juros na baixa sem divergência (#308)', () => {
    const titulo = montarContaPagarLegado(PAGAR);
    expect(titulo?.dados).toMatchObject({
      status: 'PAGO',
      aprovacao: 'APROVADA',
      aprovadoEm: new Date('2026-07-01T12:00:00.000Z'),
      valor: 197.17,
    });
    expect(titulo?.baixa).toEqual({
      dataPagamento: new Date('2026-07-08T00:00:00.000Z'),
      valorPago: 201.32,
      juros: 4.15,
      desconto: 0,
      documento: '123',
      observacoes: null,
      divergencia: null,
      justificativaDivergencia: null,
      createdAt: new Date('2026-07-08T14:00:00.000Z'),
    });
    expect(titulo?.avisos).toEqual([]);
  });

  it('pagar: divergência do valor pago, comprovante nas observações e ano corrigido', () => {
    const titulo = montarContaPagarLegado({
      ...PAGAR,
      valor: '939.96',
      valor_pago: '936.96',
      juros: null,
      comprovante_url: 'r2://bucket/comprovante.pdf',
      data_vencimento: '0026-07-05',
      plano_conta_juros_id: 4,
    });
    expect(titulo?.baixa).toMatchObject({
      valorPago: 936.96,
      divergencia: -3,
      justificativaDivergencia: 'Valor pago no sistema anterior',
      observacoes: 'Comprovante no sistema anterior: r2://bucket/comprovante.pdf',
    });
    expect(titulo?.dados.dataVencimento).toEqual(new Date('2026-07-05T00:00:00.000Z'));
    expect(titulo?.avisos).toEqual([
      'VENCIMENTO_ANO_CORRIGIDO',
      'PLANO_DE_CONTAS_DOS_JUROS_NAO_MIGRADO',
      'COMPROVANTE_NAO_MIGRADO',
    ]);
    const pendente = montarContaPagarLegado({
      ...PAGAR,
      status: 'pendente',
      data_pagamento: null,
      created_at: null,
    });
    expect(pendente?.baixa).toBeNull();
    expect(pendente?.dados).toMatchObject({ aprovacao: 'APROVADA', aprovadoEm: null });
    expect(montarContaPagarLegado({ ...PAGAR, status: 'x' })).toBeNull();
  });

  it('receita de profissional estornada: data e motivo do estorno; comprovante só como link (#313)', () => {
    expect(montarReceitaProfissionalLegado(RECEITA)?.dados).toMatchObject({
      status: 'ESTORNADO',
      valor: 150,
      estornadoEm: new Date('2026-09-29T11:30:00.000Z'),
      motivoEstorno: 'Agendamento cancelado',
      observacoes: null,
      comprovanteUrl: null,
    });
    expect(
      montarReceitaProfissionalLegado({
        ...RECEITA,
        status: 'recebido',
        comprovante_url: '/uploads/comprovantes/x.pdf',
      })?.dados,
    ).toMatchObject({
      status: 'RECEBIDO',
      estornadoEm: null,
      motivoEstorno: null,
      observacoes: 'Agendamento cancelado',
      comprovanteUrl: '/uploads/comprovantes/x.pdf',
    });
    expect(montarReceitaProfissionalLegado({ ...RECEITA, status: 'pendente' })).toBeNull();
  });
});

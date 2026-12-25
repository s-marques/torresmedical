import { negocioInputSchema } from '@torres/shared';
import { Prisma } from '../../../generated/prisma/client';
import { CrmConfigService } from './crm-config.service';
import { instanteDaAtividade, NegociosService, toNegocio } from './negocios.service';

type Entrada = Parameters<typeof toNegocio>[0];

const PIPELINE = '00000000-0000-4000-8000-0000000000a1';
const OUTRO_PIPELINE = '00000000-0000-4000-8000-0000000000a2';
const ESTAGIO = '00000000-0000-4000-8000-0000000000b1';
const ESTAGIO_PROPOSTA = '00000000-0000-4000-8000-0000000000b2';
const ID = '00000000-0000-4000-8000-0000000000c1';
const USUARIO = '00000000-0000-4000-8000-0000000000d1';
const PACIENTE = '00000000-0000-4000-8000-0000000000e1';

const SEM_NOMES = { pacientes: new Map(), profissionais: new Map(), usuarios: new Map() };

function negocio(extra: Partial<Entrada> = {}): Entrada {
  return {
    id: ID,
    pipelineId: PIPELINE,
    estagioId: ESTAGIO,
    titulo: 'Sala 10 - Clínica geral',
    valor: new Prisma.Decimal('1160'),
    contatoTipo: null,
    contatoId: null,
    responsavelId: null,
    previsaoFechamento: null,
    origemClienteId: null,
    leadNome: null,
    especialidadeId: null,
    cidade: null,
    telefone: null,
    instagram: null,
    ondeAtende: null,
    necessidade: null,
    frequencia: null,
    dias: [],
    periodos: [],
    objecao: null,
    interesse: null,
    followUpVisitaId: null,
    status: 'ABERTO',
    motivoPerdaId: null,
    observacoes: null,
    indicadoPor: null,
    fechadoEm: null,
    marcoPrimeiroContatoEm: null,
    marcoVisitaEm: null,
    marcoPropostaEm: null,
    marcoContratoEm: null,
    createdAt: new Date('2026-11-01T12:00:00Z'),
    updatedAt: new Date('2026-11-01T12:00:00Z'),
    deletedAt: null,
    estagio: { nome: 'Contato inicial' },
    origemCliente: null,
    motivoPerda: null,
    atividades: [],
    ...extra,
  } as Entrada;
}

function atividade(dataHora: string) {
  return {
    id: '00000000-0000-4000-8000-0000000000f1',
    negocioId: ID,
    tipo: 'FOLLOW_UP' as const,
    titulo: 'Retornar',
    descricao: null,
    dataHora: new Date(dataHora),
    responsavelId: USUARIO,
    status: 'PENDENTE' as const,
    concluidaEm: null,
    canceladaEm: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    deletedAt: null,
  };
}

describe('toNegocio', () => {
  const agora = new Date('2026-11-14T12:00:00Z');

  it('mapeia valor, contato, responsável, origem e marcos', () => {
    const dto = toNegocio(
      negocio({
        contatoTipo: 'PACIENTE',
        contatoId: PACIENTE,
        responsavelId: USUARIO,
        previsaoFechamento: new Date('2026-12-01T00:00:00Z'),
        origemCliente: { nome: 'Instagram' },
        marcoPropostaEm: new Date('2026-11-10T10:00:00Z'),
      }),
      {
        pacientes: new Map([[PACIENTE, 'Ana Teste']]),
        profissionais: new Map(),
        usuarios: new Map([[USUARIO, 'Usuário Teste']]),
      },
      agora,
    );
    expect(dto).toMatchObject({
      valor: '1160',
      contato: 'Ana Teste',
      responsavel: 'Usuário Teste',
      previsaoFechamento: '2026-12-01',
      origem: 'Instagram',
      marcos: { PROPOSTA: '2026-11-10T10:00:00.000Z' },
    });
  });

  it('negócio aberto sem atividade pendente fica SEM_ACAO', () => {
    expect(toNegocio(negocio(), SEM_NOMES, agora)).toMatchObject({
      proximaAtividade: null,
      situacaoAcao: 'SEM_ACAO',
    });
  });

  it('próxima atividade no passado fica ATRASADA; no futuro, EM_DIA', () => {
    const atrasado = negocio({ atividades: [atividade('2026-11-13T12:00:00Z')] });
    const emDia = negocio({ atividades: [atividade('2026-11-15T12:00:00Z')] });
    expect(toNegocio(atrasado, SEM_NOMES, agora).situacaoAcao).toBe('ATRASADA');
    expect(toNegocio(emDia, SEM_NOMES, agora).situacaoAcao).toBe('EM_DIA');
  });

  it('próxima ação é a última pendente só quando não há outra (negócio aberto)', () => {
    const unica = negocio({ atividades: [atividade('2026-11-15T12:00:00Z')] });
    const duas = negocio({
      atividades: [atividade('2026-11-15T12:00:00Z'), atividade('2026-11-16T12:00:00Z')],
    });
    expect(toNegocio(unica, SEM_NOMES, agora).proximaAtividade?.exigeProximaAcao).toBe(true);
    expect(toNegocio(duas, SEM_NOMES, agora).proximaAtividade?.exigeProximaAcao).toBe(false);
    const ganho = negocio({ status: 'GANHO', atividades: [atividade('2026-11-15T12:00:00Z')] });
    expect(toNegocio(ganho, SEM_NOMES, agora).proximaAtividade?.exigeProximaAcao).toBe(false);
  });

  it('ganho e perdido não têm situação de próxima ação', () => {
    expect(toNegocio(negocio({ status: 'GANHO' }), SEM_NOMES, agora).situacaoAcao).toBeNull();
  });

  it('usa o nome do profissional quando o contato é profissional', () => {
    const dto = toNegocio(
      negocio({ contatoTipo: 'PROFISSIONAL', contatoId: PACIENTE }),
      { ...SEM_NOMES, profissionais: new Map([[PACIENTE, 'Dra. Teste']]) },
      agora,
    );
    expect(dto.contato).toBe('Dra. Teste');
  });
});

describe('instanteDaAtividade', () => {
  it('converte dia e hora do fuso da clínica (UTC-3) para o instante', () => {
    expect(instanteDaAtividade('2026-11-20', '09:30').toISOString()).toBe(
      '2026-11-20T12:30:00.000Z',
    );
  });
});

describe('NegociosService (regras)', () => {
  function criar(atual: Entrada, estagios: Record<string, unknown> = {}) {
    const update = jest.fn(async ({ data }: { data: Record<string, unknown> }) => ({
      ...atual,
      ...data,
    }));
    const tx = {
      negocio: { findFirst: jest.fn(async () => atual), update },
    };
    const config = {
      buscarEstagio: jest.fn(async (id: string) => {
        const estagio = estagios[id];
        if (!estagio) throw new Error('404');
        return estagio;
      }),
      buscarMotivoPerda: jest.fn(async () => ({ id: 'm', nome: 'Preço' })),
    } as unknown as CrmConfigService;
    const usuarios = {
      nomesPorIds: jest.fn(async () => new Map()),
      garantirAtivo: jest.fn(async () => undefined),
    };
    const vazio = {
      nomesPorIds: jest.fn(async () => new Map()),
      fichasPorIds: jest.fn(async () => new Map()),
    };
    const cancelamentos = {
      registrar: jest.fn().mockResolvedValue({ motivo: 'Motivo fictício' }),
      registrarContratoCancelado: jest.fn(),
      registrarNegocioPerdido: jest.fn(),
    };
    const service = new NegociosService(
      { tx } as never,
      config,
      vazio as never,
      vazio as never,
      usuarios as never,
      {} as never,
      cancelamentos as never,
      vazio as never,
      { record: jest.fn() } as never,
    );
    return { service, update, tx, usuarios, cancelamentos };
  }

  const estagio = (id: string, pipelineId = PIPELINE, marco: string | null = null) => ({
    id,
    pipelineId,
    marco,
  });

  it('mover grava a data do marco só na primeira entrada no estágio', async () => {
    const { service, update } = criar(negocio(), {
      [ESTAGIO_PROPOSTA]: estagio(ESTAGIO_PROPOSTA, PIPELINE, 'PROPOSTA'),
    });
    await service.mover(ID, { estagioId: ESTAGIO_PROPOSTA });
    expect(update.mock.calls[0]?.[0].data).toMatchObject({
      estagioId: ESTAGIO_PROPOSTA,
      marcoPropostaEm: expect.any(Date),
    });

    const jaPassou = criar(negocio({ marcoPropostaEm: new Date('2026-01-01') }), {
      [ESTAGIO_PROPOSTA]: estagio(ESTAGIO_PROPOSTA, PIPELINE, 'PROPOSTA'),
    });
    await jaPassou.service.mover(ID, { estagioId: ESTAGIO_PROPOSTA });
    expect(jaPassou.update.mock.calls[0]?.[0].data).not.toHaveProperty('marcoPropostaEm');
  });

  it('não move para estágio de outro pipeline nem negócio fechado', async () => {
    const outro = criar(negocio(), { [ESTAGIO]: estagio(ESTAGIO, OUTRO_PIPELINE) });
    await expect(outro.service.mover(ID, { estagioId: ESTAGIO })).rejects.toMatchObject({
      response: { code: 'ESTAGIO_DE_OUTRO_PIPELINE' },
    });

    const ganho = criar(negocio({ status: 'GANHO' }), { [ESTAGIO]: estagio(ESTAGIO) });
    await expect(ganho.service.mover(ID, { estagioId: ESTAGIO })).rejects.toMatchObject({
      response: { code: 'NEGOCIO_FECHADO', message: 'O negócio já foi marcado como ganho.' },
    });
  });

  it('ganho fecha o negócio e perdido grava o motivo', async () => {
    const { service, update } = criar(negocio());
    await service.ganhar(ID);
    expect(update.mock.calls[0]?.[0].data).toMatchObject({
      status: 'GANHO',
      fechadoEm: expect.any(Date),
      motivoPerdaId: null,
    });

    const perdido = criar(negocio());
    await perdido.service.perder(ID, { motivoPerdaId: 'm' });
    expect(perdido.update.mock.calls[0]?.[0].data).toMatchObject({
      status: 'PERDIDO',
      motivoPerdaId: 'm',
    });

    expect(perdido.cancelamentos.registrarNegocioPerdido).toHaveBeenCalledWith(
      ID,
      'Preço',
      undefined,
    );

    const jaPerdido = criar(negocio({ status: 'PERDIDO' }));
    await expect(jaPerdido.service.ganhar(ID)).rejects.toMatchObject({
      response: { code: 'NEGOCIO_FECHADO', message: 'O negócio já foi marcado como perdido.' },
    });
  });

  it('ganhar grava o marco de contrato só quando estava vazio (paridade com o legado)', async () => {
    const { service, update } = criar(negocio());
    await service.ganhar(ID);
    expect(update.mock.calls[0]?.[0].data).toMatchObject({ marcoContratoEm: expect.any(Date) });

    const jaTinha = criar(negocio({ marcoContratoEm: new Date('2026-01-01') }));
    await jaTinha.service.ganhar(ID);
    expect(jaTinha.update.mock.calls[0]?.[0].data).not.toHaveProperty('marcoContratoEm');
  });

  it('perder não grava o marco de contrato', async () => {
    const { service, update } = criar(negocio());
    await service.perder(ID, { motivoPerdaId: 'm' });
    expect(update.mock.calls[0]?.[0].data).not.toHaveProperty('marcoContratoEm');
  });

  it('editar pela tela para ganho grava o marco de contrato; reeditar ganho não regrava', async () => {
    const estagios = { [ESTAGIO]: estagio(ESTAGIO) };
    const { service, update } = criar(negocio(), estagios);
    await service.updateDaTela(ID, { titulo: 'A', status: 'GANHO' } as never);
    expect(update.mock.calls[0]?.[0].data).toMatchObject({ marcoContratoEm: expect.any(Date) });

    const jaTinha = criar(
      negocio({ status: 'GANHO', marcoContratoEm: new Date('2026-01-01') }),
      estagios,
    );
    await jaTinha.service.updateDaTela(ID, { titulo: 'A', status: 'GANHO' } as never);
    expect(jaTinha.update.mock.calls[0]?.[0].data).not.toHaveProperty('marcoContratoEm');
  });

  it('criar grava o primeiro contato mesmo em estágio sem marco e o marco do estágio, se houver', async () => {
    const create = jest.fn(async ({ data }: { data: Record<string, unknown> }) => ({
      ...negocio({ atividades: [atividade('2099-01-10T12:00:00Z')] }),
      ...data,
    }));
    const { service, tx } = criar(negocio(), {
      [ESTAGIO]: estagio(ESTAGIO, PIPELINE, null),
      [ESTAGIO_PROPOSTA]: estagio(ESTAGIO_PROPOSTA, PIPELINE, 'PROPOSTA'),
    });
    (tx.negocio as Record<string, unknown>).create = create;

    await service.create({ titulo: 'A', estagioId: ESTAGIO } as never);
    expect(create.mock.calls[0]?.[0].data).toMatchObject({
      marcoPrimeiroContatoEm: expect.any(Date),
    });
    expect(create.mock.calls[0]?.[0].data).not.toHaveProperty('marcoPropostaEm');

    await service.createDaTela({
      titulo: 'B',
      estagioId: ESTAGIO_PROPOSTA,
      status: 'ABERTO',
    } as never);
    expect(create.mock.calls[1]?.[0].data).toMatchObject({
      marcoPrimeiroContatoEm: expect.any(Date),
      marcoPropostaEm: expect.any(Date),
    });

    await service.createDaTela({ titulo: 'C', estagioId: ESTAGIO, status: 'GANHO' } as never);
    expect(create.mock.calls[2]?.[0].data).toMatchObject({
      marcoContratoEm: expect.any(Date),
    });
  });

  it('indicadoPor só é gravado quando informado e vai para o DTO', async () => {
    const { service, update } = criar(negocio({ indicadoPor: 'Dra. Fulana' }), {
      [ESTAGIO]: estagio(ESTAGIO),
    });
    const dto = await service.update(ID, {
      titulo: 'A',
      estagioId: ESTAGIO,
      indicadoPor: 'Dr. Beltrano',
    } as never);
    expect(update.mock.calls[0]?.[0].data).toMatchObject({ indicadoPor: 'Dr. Beltrano' });
    expect(dto.indicadoPor).toBe('Dr. Beltrano');

    await service.update(ID, { titulo: 'A', estagioId: ESTAGIO } as never);
    expect(update.mock.calls[1]?.[0].data).not.toHaveProperty('indicadoPor');

    await service.update(ID, { titulo: 'A', estagioId: ESTAGIO, indicadoPor: null } as never);
    expect(update.mock.calls[2]?.[0].data).toMatchObject({ indicadoPor: null });
  });
});

describe('NegociosService (próxima ação, #407)', () => {
  function preparar(atividades: ReturnType<typeof atividade>[] = []) {
    const criado = negocio({ responsavelId: USUARIO, atividades });
    const atividadeNegocio = {
      create: jest.fn(async ({ data }) => ({ ...atividade('2099-01-10T12:00:00Z'), ...data })),
    };
    const tx = {
      negocio: { findFirst: jest.fn(async () => criado), create: jest.fn(async () => criado) },
      atividadeNegocio,
    };
    const nomes = {
      nomesPorIds: jest.fn(async () => new Map()),
      fichasPorIds: jest.fn(async () => new Map()),
      garantirAtivo: jest.fn(async () => undefined),
    };
    const config = { buscarEstagio: jest.fn(async () => ({ id: ESTAGIO, pipelineId: PIPELINE })) };
    const audit = { record: jest.fn() };
    const service = new NegociosService(
      { tx } as never,
      config as never,
      nomes as never,
      nomes as never,
      nomes as never,
      {} as never,
      {} as never,
      nomes as never,
      audit as never,
    );
    return { service, atividadeNegocio, audit };
  }

  const entrada = negocioInputSchema.parse({ titulo: 'Negócio', estagioId: ESTAGIO });
  const acao = {
    tipo: 'FOLLOW_UP' as const,
    titulo: 'Retornar',
    data: '2099-01-10',
    hora: '09:00',
    responsavelId: USUARIO,
  };

  it('sem próxima ação não cria o negócio aberto', async () => {
    await expect(preparar().service.create(entrada)).rejects.toMatchObject({
      code: 'NEGOCIO_SEM_PROXIMA_ACAO',
    });
  });

  it('grava a ação informada e audita', async () => {
    const { service, atividadeNegocio, audit } = preparar();
    await service.create({ ...entrada, proximaAcao: acao });
    expect(atividadeNegocio.create.mock.calls[0]?.[0].data).toMatchObject({
      negocioId: ID,
      titulo: 'Retornar',
      dataHora: new Date('2099-01-10T12:00:00.000Z'),
      responsavelId: USUARIO,
    });
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'CREATE', entity: 'AtividadeNegocio' }),
    );
  });
});

describe('NegociosService (ficha do lead)', () => {
  const ORIGEM = '00000000-0000-4000-8000-000000000a01';

  function preparar(
    codigo: string,
    atual: Entrada = negocio({ atividades: [atividade('2099-01-10T12:00:00Z')] }),
  ) {
    let gravado = atual;
    const gravar = jest.fn(async ({ data }: { data: Record<string, unknown> }) => {
      gravado = { ...gravado, ...data } as Entrada;
      return gravado;
    });
    const atividadeNegocio = {
      findFirst: jest.fn(async () => atividade('2026-11-11T12:00:00Z')),
      create: jest.fn(async ({ data }) => ({ ...atividade('2026-11-11T12:00:00Z'), ...data })),
      update: jest.fn(async ({ data }) => ({ ...atividade('2026-11-11T12:00:00Z'), ...data })),
    };
    const tx = {
      negocio: { findFirst: jest.fn(async () => gravado), update: gravar, create: gravar },
      atividadeNegocio,
    };
    const config = { buscarEstagio: jest.fn(async () => ({ id: ESTAGIO, pipelineId: PIPELINE })) };
    const nomes = {
      nomesPorIds: jest.fn(async () => new Map()),
      fichasPorIds: jest.fn(async () => new Map()),
    };
    const audit = { record: jest.fn() };
    const service = new NegociosService(
      { tx } as never,
      config as never,
      nomes as never,
      nomes as never,
      nomes as never,
      { findById: jest.fn(async () => ({ codigo })) } as never,
      {} as never,
      nomes as never,
      audit as never,
    );
    return { service, gravar, atividadeNegocio, audit };
  }

  const entrada = (extra: Record<string, unknown> = {}) =>
    negocioInputSchema.parse({
      titulo: 'Lead fictício',
      estagioId: ESTAGIO,
      origemClienteId: ORIGEM,
      ...extra,
    });

  it('indicação sem "quem indicou" não salva', async () => {
    const { service, gravar } = preparar('indicacao');
    await expect(service.create(entrada())).rejects.toMatchObject({
      code: 'INDICADO_POR_OBRIGATORIO',
    });
    expect(gravar).not.toHaveBeenCalled();
  });

  it('indicação aceita o nome já gravado quando o campo não vem', async () => {
    const { service } = preparar('indicacao', negocio({ indicadoPor: 'Dra. Fictícia' }));
    await expect(service.update(ID, entrada())).resolves.toBeDefined();
  });

  it('data da visita cria o follow-up no dia seguinte, com auditoria', async () => {
    const { service, atividadeNegocio, audit } = preparar('prospeccao_ativa');
    await service.create(entrada({ dataVisita: '2026-11-10' }));
    expect(atividadeNegocio.create.mock.calls[0]?.[0].data).toMatchObject({
      tipo: 'FOLLOW_UP',
      dataHora: new Date('2026-11-11T12:00:00.000Z'),
    });
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'CREATE', entity: 'AtividadeNegocio' }),
    );
  });

  it('mudar a data remarca o follow-up pendente; manter a data não mexe', async () => {
    const atual = negocio({
      followUpVisitaId: '00000000-0000-4000-8000-0000000000f1',
      marcoVisitaEm: new Date('2026-11-10T03:00:00Z'),
    });
    const igual = preparar('prospeccao_ativa', atual);
    await igual.service.update(ID, entrada({ dataVisita: '2026-11-10' }));
    expect(igual.atividadeNegocio.update).not.toHaveBeenCalled();
    expect(igual.atividadeNegocio.create).not.toHaveBeenCalled();

    const nova = preparar('prospeccao_ativa', atual);
    await nova.service.update(ID, entrada({ dataVisita: '2026-11-20' }));
    expect(nova.atividadeNegocio.update.mock.calls[0]?.[0].data).toEqual({
      dataHora: new Date('2026-11-21T12:00:00.000Z'),
    });
    expect(nova.atividadeNegocio.create).not.toHaveBeenCalled();
  });

  it('fora da prospecção ativa a data não grava o marco nem cria follow-up', async () => {
    const { service, gravar, atividadeNegocio } = preparar('instagram');
    await service.create(entrada({ dataVisita: '2026-11-10' }));
    expect(gravar.mock.calls[0]?.[0].data).not.toHaveProperty('marcoVisitaEm');
    expect(atividadeNegocio.create).not.toHaveBeenCalled();
  });

  it('o telefone é gravado só com dígitos', async () => {
    const { service, gravar } = preparar('instagram');
    await service.create(entrada({ telefone: '(11) 90000-0000', dias: ['SEX', 'SEG'] }));
    expect(gravar.mock.calls[0]?.[0].data).toMatchObject({
      telefone: '11900000000',
      dias: ['SEG', 'SEX'],
    });
  });
});

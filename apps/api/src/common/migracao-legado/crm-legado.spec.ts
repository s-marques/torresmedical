import {
  codigoOpcaoNegocio,
  montarEnvioLegado,
  montarEstagioLegado,
  montarMensagemAutoLegado,
  montarNegocioLegado,
  montarOpcaoCrm,
  montarPesquisaLegado,
  type EstagioLegadoLinha,
  type MensagemAutoLegadoLinha,
  type NegocioLegadoLinha,
  type PesquisaLegadoLinha,
} from './crm-legado';

describe('montarOpcaoCrm', () => {
  it('usa o label como nome e gera o código a partir dele', () => {
    expect(
      montarOpcaoCrm({
        id: 1,
        valor: 'campanha_trafego_280726',
        label: 'Campanha tráfego 28/07/26',
        ativo: true,
        created_at: '2026-05-29 14:51:18',
      }),
    ).toEqual({
      nome: 'Campanha tráfego 28/07/26',
      codigo: 'campanha_trafego_28_07_26',
      ativa: true,
      createdAt: new Date('2026-05-29T17:51:18Z'),
    });
  });

  it('sem label usa o valor; inativa fica inativa', () => {
    expect(
      montarOpcaoCrm({ id: 1, valor: 'site', label: ' ', ativo: false, created_at: null }),
    ).toEqual({ nome: 'site', codigo: 'site', ativa: false });
  });

  it('sem nome nem código aproveitável devolve null', () => {
    expect(montarOpcaoCrm({ id: 1, valor: null, label: '', ativo: true, created_at: null })).toBe(
      null,
    );
    expect(
      montarOpcaoCrm({ id: 1, valor: null, label: '!!!', ativo: true, created_at: null }),
    ).toBe(null);
  });
});

describe('montarEstagioLegado', () => {
  const linha = (parcial: Partial<EstagioLegadoLinha> = {}): EstagioLegadoLinha => ({
    id: 1,
    pipeline_id: 1,
    nome: 'PROPOSTA',
    cor: '#AAF901',
    marco: 'proposta',
    created_at: null,
    updated_at: null,
    ...parcial,
  });

  it('mapeia o marco e normaliza a cor', () => {
    expect(montarEstagioLegado(linha(), 3)).toEqual({
      ok: true,
      dados: { nome: 'PROPOSTA', cor: '#aaf901', marco: 'PROPOSTA', ordem: 3 },
    });
  });

  it('sem marco fica nulo; cor inválida vira a padrão', () => {
    expect(montarEstagioLegado(linha({ marco: null, cor: 'azul' }), 1)).toMatchObject({
      ok: true,
      dados: { marco: null, cor: '#64748b' },
    });
    expect(montarEstagioLegado(linha({ marco: 'primeiro_contato' }), 1)).toMatchObject({
      dados: { marco: 'PRIMEIRO_CONTATO' },
    });
  });

  it('recusa sem nome ou com marco desconhecido', () => {
    expect(montarEstagioLegado(linha({ nome: ' ' }), 1)).toEqual({
      ok: false,
      codigo: 'ESTAGIO_SEM_NOME',
    });
    expect(montarEstagioLegado(linha({ marco: 'assinatura' }), 1)).toEqual({
      ok: false,
      codigo: 'MARCO_DESCONHECIDO',
    });
  });
});

describe('montarNegocioLegado', () => {
  const linha = (parcial: Partial<NegocioLegadoLinha> = {}): NegocioLegadoLinha => ({
    id: 1,
    pipeline_id: 1,
    estagio_id: 1,
    cliente_id: null,
    responsavel_id: null,
    titulo: 'Negócio fictício',
    valor: '250.50',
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
    created_at: null,
    updated_at: '2026-07-05 08:30:00',
    ...parcial,
  });

  it('aberto: sem data de fechamento, com o primeiro contato à meia-noite de São Paulo', () => {
    expect(montarNegocioLegado(linha())).toMatchObject({
      ok: true,
      avisos: [],
      dados: {
        status: 'ABERTO',
        valor: 250.5,
        fechadoEm: null,
        marcoPrimeiroContatoEm: new Date('2026-07-01T03:00:00Z'),
        marcoContratoEm: null,
      },
    });
  });

  it('ganho fecha na data do contrato; sem ela, no updated_at com aviso', () => {
    expect(
      montarNegocioLegado(linha({ status: 'GANHO', data_contrato: '2026-08-10' })),
    ).toMatchObject({ dados: { fechadoEm: new Date('2026-08-10T03:00:00Z') } });
    expect(montarNegocioLegado(linha({ status: 'ganho' }))).toMatchObject({
      avisos: ['GANHO_SEM_DATA_CONTRATO'],
      dados: { fechadoEm: new Date('2026-07-05T11:30:00Z') },
    });
  });

  it('perdido fecha no updated_at, mesmo com data de contrato', () => {
    expect(
      montarNegocioLegado(linha({ status: 'perdido', data_contrato: '2026-06-01' })),
    ).toMatchObject({ dados: { fechadoEm: new Date('2026-07-05T11:30:00Z') } });
    expect(montarNegocioLegado(linha({ status: 'perdido', updated_at: null }))).toMatchObject({
      dados: { fechadoEm: null },
    });
  });

  it('indicado por aparado e cortado no limite; observações mantêm as linhas', () => {
    expect(
      montarNegocioLegado(linha({ indicado_por: '  Dra.   Fictícia ', observacoes: ' A\nB ' })),
    ).toMatchObject({ dados: { indicadoPor: 'Dra. Fictícia', observacoes: 'A\nB' } });
    const longo = montarNegocioLegado(linha({ indicado_por: 'x'.repeat(250) }));
    expect(longo).toMatchObject({ avisos: ['INDICADO_POR_CORTADO'] });
    expect(longo.ok && (longo.dados.indicadoPor as string).length).toBe(200);
  });

  it('previsão de fechamento é data sem hora', () => {
    expect(montarNegocioLegado(linha({ data_previsao_fechamento: '2026-09-30' }))).toMatchObject({
      dados: { previsaoFechamento: new Date('2026-09-30T00:00:00Z') },
    });
  });

  it('recusa status desconhecido ou sem título', () => {
    expect(montarNegocioLegado(linha({ status: 'arquivado' }))).toEqual({
      ok: false,
      codigo: 'STATUS_DESCONHECIDO',
    });
    expect(montarNegocioLegado(linha({ status: null }))).toEqual({
      ok: false,
      codigo: 'STATUS_DESCONHECIDO',
    });
    expect(montarNegocioLegado(linha({ titulo: '  ' }))).toEqual({
      ok: false,
      codigo: 'NEGOCIO_SEM_TITULO',
    });
  });
});

describe('codigoOpcaoNegocio', () => {
  it('apara o código e trata vazio como nulo', () => {
    expect(codigoOpcaoNegocio(' preco ')).toBe('preco');
    expect(codigoOpcaoNegocio('')).toBe(null);
    expect(codigoOpcaoNegocio(undefined)).toBe(null);
  });
});

describe('montarPesquisaLegado', () => {
  const linha = (parcial: Partial<PesquisaLegadoLinha> = {}): PesquisaLegadoLinha => ({
    id: 1,
    agendamento_id: 1,
    cliente_id: 1,
    profissional_id: 1,
    nota: 8,
    comentario: '  Comentário fictício ',
    status: 'finalizado',
    enviado_em: '2026-07-10 18:00:00',
    respondido_em: '2026-07-10 19:00:00',
    created_at: '2026-07-10 17:59:00',
    ...parcial,
  });

  it('respondida com nota, comentário e datas originais', () => {
    expect(montarPesquisaLegado(linha())).toEqual({
      ok: true,
      dados: {
        status: 'RESPONDIDA',
        nota: 8,
        comentario: 'Comentário fictício',
        enviadaEm: new Date('2026-07-10T21:00:00Z'),
        respondidaEm: new Date('2026-07-10T22:00:00Z'),
        createdAt: new Date('2026-07-10T20:59:00Z'),
      },
    });
  });

  it('sem data de envio usa a criação; sem data de resposta usa o envio', () => {
    expect(
      montarPesquisaLegado(linha({ enviado_em: null, respondido_em: null, comentario: null })),
    ).toMatchObject({
      dados: {
        comentario: null,
        enviadaEm: new Date('2026-07-10T20:59:00Z'),
        respondidaEm: new Date('2026-07-10T20:59:00Z'),
      },
    });
    const semDatas = montarPesquisaLegado(
      linha({ enviado_em: null, respondido_em: null, created_at: null }),
    );
    expect(semDatas.ok && semDatas.dados).toEqual({
      status: 'RESPONDIDA',
      nota: 8,
      comentario: 'Comentário fictício',
      respondidaEm: null,
    });
  });

  it('recusa a enviada sem resposta, status desconhecido e nota fora de 0 a 10', () => {
    expect(montarPesquisaLegado(linha({ status: 'enviado' }))).toEqual({
      ok: false,
      codigo: 'PESQUISA_NAO_RESPONDIDA',
    });
    expect(montarPesquisaLegado(linha({ status: 'cancelado' }))).toEqual({
      ok: false,
      codigo: 'STATUS_DESCONHECIDO',
    });
    for (const nota of [null, 11, -1, 7.5]) {
      expect(montarPesquisaLegado(linha({ nota }))).toEqual({ ok: false, codigo: 'NOTA_INVALIDA' });
    }
  });
});

describe('montarMensagemAutoLegado', () => {
  const linha = (parcial: Partial<MensagemAutoLegadoLinha> = {}): MensagemAutoLegadoLinha => ({
    id: 1,
    nome: 'Aniversariantes do Dia',
    tipo_mensagem: 'texto',
    mensagem: ' Feliz aniversário, {nome}!\nAbraços ',
    filtro_clientes: 'aniversariantes_hoje',
    dias_apos_compra: 30,
    destino_tipo: 'clientes',
    horario_envio: '09:00:00',
    dias_semana: [3, 1, 1, 0],
    ativo: true,
    ultimo_envio: '2026-11-30 09:00:48',
    created_at: null,
    updated_at: null,
    ...parcial,
  });

  it('aniversário com horário, dias da semana e o último disparo', () => {
    expect(montarMensagemAutoLegado(linha())).toEqual({
      ok: true,
      dados: {
        nome: 'Aniversariantes do Dia',
        tipoEnvio: 'TEXTO',
        filtro: 'ANIVERSARIANTES_DIA',
        diasCompra: null,
        horario: '09:00',
        diasSemana: [0, 1, 3],
        mensagem: 'Feliz aniversário, {nome}!\nAbraços',
        ativa: true,
        ultimaExecucaoDia: new Date('2026-11-30T00:00:00Z'),
        ultimoEnvioEm: new Date('2026-11-30T12:00:48Z'),
      },
    });
  });

  it('compra recente leva os dias; sem filtro vale todos; sem último envio fica vazio', () => {
    expect(
      montarMensagemAutoLegado(linha({ filtro_clientes: 'compra_recente', ativo: false })),
    ).toMatchObject({ dados: { filtro: 'COMPRA_RECENTE', diasCompra: 30, ativa: false } });
    expect(
      montarMensagemAutoLegado(
        linha({
          filtro_clientes: null,
          tipo_mensagem: null,
          destino_tipo: null,
          ultimo_envio: null,
        }),
      ),
    ).toMatchObject({ dados: { filtro: 'TODOS', ultimaExecucaoDia: null, ultimoEnvioEm: null } });
  });

  it('recusa o que o novo não tem', () => {
    const casos: [Partial<MensagemAutoLegadoLinha>, string][] = [
      [{ mensagem: ' ' }, 'MENSAGEM_AUTO_INCOMPLETA'],
      [{ nome: null }, 'MENSAGEM_AUTO_INCOMPLETA'],
      [{ tipo_mensagem: 'imagem' }, 'TIPO_NAO_SUPORTADO'],
      [{ destino_tipo: 'grupo' }, 'DESTINO_NAO_SUPORTADO'],
      [{ filtro_clientes: 'origem_x' }, 'FILTRO_DESCONHECIDO'],
      [{ horario_envio: null }, 'AGENDA_INVALIDA'],
      [{ dias_semana: [] }, 'AGENDA_INVALIDA'],
      [{ dias_semana: [7] }, 'AGENDA_INVALIDA'],
      [{ dias_semana: 'todos' }, 'AGENDA_INVALIDA'],
    ];
    for (const [parcial, codigo] of casos) {
      expect(montarMensagemAutoLegado(linha(parcial))).toEqual({ ok: false, codigo });
    }
  });
});

describe('montarEnvioLegado', () => {
  it('enviado no dia de São Paulo, com o instante do envio', () => {
    expect(
      montarEnvioLegado({
        id: 1,
        cliente_id: 1,
        campanha_id: 1,
        tipo: 'automatica',
        enviado_em: '2026-08-01 22:30:00',
      }),
    ).toEqual({
      ok: true,
      chaveDia: '2026-08-01',
      dados: {
        dia: new Date('2026-08-01T00:00:00Z'),
        programadoPara: new Date('2026-08-02T01:30:00Z'),
        enfileiradoEm: new Date('2026-08-02T01:30:00Z'),
        status: 'ENVIADO',
        createdAt: new Date('2026-08-02T01:30:00Z'),
      },
    });
  });

  it('recusa o envio de campanha e o sem data', () => {
    const base = { id: 1, cliente_id: 1, campanha_id: 1 };
    expect(montarEnvioLegado({ ...base, tipo: 'campanha', enviado_em: '2026-08-01' })).toEqual({
      ok: false,
      codigo: 'TIPO_NAO_SUPORTADO',
    });
    expect(montarEnvioLegado({ ...base, tipo: 'automatica', enviado_em: null })).toEqual({
      ok: false,
      codigo: 'SEM_DATA_ENVIO',
    });
  });
});

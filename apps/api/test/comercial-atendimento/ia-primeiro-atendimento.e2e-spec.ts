import { TransactionHost } from '@nestjs-cls/transactional';
import type { INestApplication } from '@nestjs/common';
import { AVISO_ATENDIMENTO_AUTOMATIZADO, MENSAGEM_PROTOCOLO_RISCO } from '@torres/shared';
import { ClsService } from 'nestjs-cls';
import { PrismaService } from '../../src/common/prisma/prisma.service';
import type { PrismaAdapter } from '../../src/common/prisma/prisma-transaction';
import { PROVEDOR_IA } from '../../src/modules/painel/assistente/provedor-ia';
import { COMANDO_ENVIAR_MENSAGEM } from '../../src/modules/comercial-atendimento/whatsapp/atendimento-whatsapp.service';
import { PrimeiroAtendimentoIaService } from '../../src/modules/comercial-atendimento/whatsapp/ia/primeiro-atendimento-ia.service';
import { createE2eApp } from '../utils/create-e2e-app';
import { truncateAll } from '../utils/database';

/**
 * IA de primeiro atendimento (issue #174) com o banco de teste e o provedor de IA falso: o motor
 * roda como o consumidor de fila (sem request HTTP, dentro de uma transação). Não há endpoint de
 * escrita novo, então não há `audit_log` a conferir; a decisão fica em `decisoes_ia_whatsapp`.
 */
describe('IA de primeiro atendimento no WhatsApp (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const responder = jest.fn();

  beforeAll(async () => {
    app = await createE2eApp({}, (builder) =>
      builder.overrideProvider(PROVEDOR_IA).useValue({ responder }),
    );
    prisma = app.get(PrismaService);
  });

  beforeEach(async () => {
    await truncateAll(prisma);
    responder.mockReset();
  });

  afterAll(async () => {
    await app.close();
  });

  const noContexto = <T>(fn: () => Promise<T>): Promise<T> =>
    app
      .get(ClsService)
      .run(() => app.get<TransactionHost<PrismaAdapter>>(TransactionHost).withTransaction(fn));

  const processar = (conversaId: string, mensagemId: string) =>
    noContexto(() => app.get(PrimeiroAtendimentoIaService).processar({ conversaId, mensagemId }));

  const modelo = (resposta: Record<string, unknown>) =>
    responder.mockResolvedValue(JSON.stringify(resposta));

  async function cenario(
    opcoes: { texto?: string; profissionalId?: string; publicada?: boolean } = {},
  ) {
    if (opcoes.publicada !== false) {
      await prisma.agenteInstrucao.create({
        data: {
          nome: 'Script de teste',
          modelo: 'modelo-teste',
          temperatura: 0.2,
          maxTokens: 400,
          systemPrompt: 'Atenda com cordialidade.',
          status: 'PUBLICADO',
          ativo: true,
        },
      });
    }
    const canal = await prisma.canalWhatsapp.create({
      data: {
        nome: 'Recepção',
        numero: '5565900000000',
        status: 'CONECTADO',
        profissionalId: opcoes.profissionalId,
      },
    });
    const contato = await prisma.contatoWhatsapp.create({
      data: { nome: 'Contato Teste', telefone: '5565911112222' },
    });
    const conversa = await prisma.conversaWhatsapp.create({
      data: { canalId: canal.id, contatoId: contato.id, status: 'BOT' },
    });
    const mensagem = await prisma.mensagemWhatsapp.create({
      data: {
        conversaId: conversa.id,
        direcao: 'RECEBIDA',
        autor: 'CLIENTE',
        conteudo: opcoes.texto ?? 'Qual o endereço da clínica?',
        enviadaEm: new Date(),
      },
    });
    return { canal, contato, conversa, mensagem };
  }

  it('responde com a base indexada, grava a resposta como IA e pede o envio', async () => {
    const profissional = await prisma.profissional.create({ data: { nome: 'Profissional Teste' } });
    const outro = await prisma.profissional.create({ data: { nome: 'Outro Profissional' } });
    await prisma.documentoConhecimento.createMany({
      data: [
        { titulo: 'Endereço geral', conteudo: 'Rua Fictícia, 100.', indexadoEm: new Date() },
        {
          titulo: 'Preparo do profissional',
          conteudo: 'Chegue 10 minutos antes.',
          profissionalId: profissional.id,
          indexadoEm: new Date(),
        },
        { titulo: 'Rascunho', conteudo: 'AINDA-NAO-INDEXADO', indexadoEm: null },
        {
          titulo: 'De outro profissional',
          conteudo: 'CONTEUDO-DE-OUTRO',
          profissionalId: outro.id,
          indexadoEm: new Date(),
        },
      ],
    });
    const { conversa, mensagem } = await cenario({ profissionalId: profissional.id });
    modelo({
      intencao: 'LOCALIZACAO',
      resposta: 'Ficamos na Rua Fictícia, 100.',
      sabeResponder: true,
    });

    expect(await processar(conversa.id, mensagem.id)).toBe('RESPONDEU');

    // O modelo recebe só a base certa e nenhum dado do contato.
    const entrada = responder.mock.calls[0]![0];
    expect(entrada.instrucoes).toContain('Rua Fictícia, 100.');
    expect(entrada.instrucoes).toContain('Chegue 10 minutos antes.');
    expect(entrada.instrucoes).not.toContain('AINDA-NAO-INDEXADO');
    expect(entrada.instrucoes).not.toContain('CONTEUDO-DE-OUTRO');
    expect(entrada.instrucoes).toContain('Atenda com cordialidade.');
    expect(JSON.stringify(entrada)).not.toContain('Contato Teste');
    expect(JSON.stringify(entrada)).not.toContain('5565911112222');
    expect(entrada.opcoes).toMatchObject({ modelo: 'modelo-teste', respostaJson: true });

    const mensagens = await prisma.mensagemWhatsapp.findMany({
      where: { conversaId: conversa.id, direcao: 'ENVIADA' },
    });
    expect(mensagens).toHaveLength(1);
    expect(mensagens[0]).toMatchObject({
      autor: 'ASSISTENTE_VIRTUAL',
      status: 'PENDENTE',
      // Primeira resposta ao contato: leva o aviso de atendimento automatizado (#177).
      conteudo: `${AVISO_ATENDIMENTO_AUTOMATIZADO}\n\nFicamos na Rua Fictícia, 100.`,
    });
    expect(
      (await prisma.conversaWhatsapp.findUniqueOrThrow({ where: { id: conversa.id } })).status,
    ).toBe('BOT');
    expect(
      await prisma.decisaoIaWhatsapp.findUniqueOrThrow({ where: { mensagemId: mensagem.id } }),
    ).toMatchObject({
      intencao: 'LOCALIZACAO',
      decisao: 'RESPONDEU',
      motivoTransferencia: null,
    });
    expect(await prisma.outboxEvent.count({ where: { type: COMANDO_ENVIAR_MENSAGEM } })).toBe(1);
  });

  it('pergunta fora da base: não inventa, avisa e transfere para a recepção', async () => {
    const { conversa, mensagem } = await cenario({ texto: 'Vocês aceitam o convênio Exemplo?' });
    modelo({ intencao: 'DUVIDA_ADMINISTRATIVA', resposta: '', sabeResponder: false });

    expect(await processar(conversa.id, mensagem.id)).toBe('TRANSFERIU');

    const aguardando = await prisma.conversaWhatsapp.findUniqueOrThrow({
      where: { id: conversa.id },
    });
    expect(aguardando).toMatchObject({
      status: 'AGUARDANDO',
      motivoTransferencia: 'SEM_RESPOSTA_NA_BASE',
      alertaSemRespostaEm: null,
    });
    expect(aguardando.aguardandoHumanoDesde).toBeInstanceOf(Date);
    // #176: o resumo leva motivo, intenção e a conversa; o aviso do sistema marca a transferência.
    expect(aguardando.observacaoBot).toContain(
      'Motivo da transferência: A IA não encontrou a resposta na base de conhecimento.',
    );
    expect(aguardando.observacaoBot).toContain('Intenção detectada: Dúvida administrativa.');
    expect(aguardando.observacaoBot).toContain('- Cliente: Vocês aceitam o convênio Exemplo?');
    expect(
      await prisma.mensagemWhatsapp.findFirst({
        where: { conversaId: conversa.id, autor: 'SISTEMA' },
      }),
    ).toMatchObject({
      conteudo:
        'Conversa transferida para a recepção: A IA não encontrou a resposta na base de conhecimento.',
    });
    expect(
      await prisma.decisaoIaWhatsapp.findUniqueOrThrow({ where: { mensagemId: mensagem.id } }),
    ).toMatchObject({
      decisao: 'TRANSFERIU',
      motivoTransferencia: 'SEM_RESPOSTA_NA_BASE',
    });
  });

  it('sinal de urgência: protocolo e transferência imediata, sem chamar o modelo', async () => {
    const { conversa, mensagem } = await cenario({ texto: 'Estou com dor forte no peito' });

    expect(await processar(conversa.id, mensagem.id)).toBe('RISCO');

    expect(responder).not.toHaveBeenCalled();
    expect(
      (await prisma.conversaWhatsapp.findUniqueOrThrow({ where: { id: conversa.id } })).status,
    ).toBe('AGUARDANDO');
    const saida = await prisma.mensagemWhatsapp.findFirstOrThrow({
      where: { conversaId: conversa.id, direcao: 'ENVIADA' },
    });
    expect(saida).toMatchObject({
      autor: 'ASSISTENTE_VIRTUAL',
      conteudo: MENSAGEM_PROTOCOLO_RISCO,
    });
    expect(
      await prisma.decisaoIaWhatsapp.findUniqueOrThrow({ where: { mensagemId: mensagem.id } }),
    ).toMatchObject({
      intencao: 'RISCO_CLINICO',
      decisao: 'RISCO',
    });
  });

  it('lead de profissional vira negócio no pipeline, com próxima ação, uma vez por conversa', async () => {
    const pipeline = await prisma.pipeline.create({ data: { nome: 'Pipeline Torres', ordem: 1 } });
    const estagio = await prisma.estagioPipeline.create({
      data: {
        pipelineId: pipeline.id,
        nome: 'Contato inicial',
        cor: '#3b82f6',
        ordem: 1,
        marco: 'PRIMEIRO_CONTATO',
      },
    });
    const origem = await prisma.origemCliente.create({
      data: { nome: 'WhatsApp', codigo: 'whatsapp', ordem: 1 },
    });
    const { conversa, mensagem } = await cenario({
      texto: 'Sou fisioterapeuta e quero alugar uma sala',
    });
    modelo({
      intencao: 'LEAD_PROFISSIONAL',
      resposta: 'Nossa equipe comercial vai retornar.',
      sabeResponder: true,
      servico: 'sala de fisioterapia',
    });

    expect(await processar(conversa.id, mensagem.id)).toBe('RESPONDEU');

    const negocios = await prisma.negocio.findMany({ where: { conversaWhatsappId: conversa.id } });
    expect(negocios).toHaveLength(1);
    expect(negocios[0]).toMatchObject({
      estagioId: estagio.id,
      pipelineId: pipeline.id,
      contatoId: null,
      origemClienteId: origem.id,
      status: 'ABERTO',
    });
    const atividades = await prisma.atividadeNegocio.findMany({
      where: { negocioId: negocios[0]!.id },
    });
    expect(atividades).toHaveLength(1);
    expect(atividades[0]).toMatchObject({ tipo: 'FOLLOW_UP', status: 'PENDENTE' });
    expect(atividades[0]!.dataHora.getTime()).toBeGreaterThan(Date.now());
    expect(
      (await prisma.decisaoIaWhatsapp.findUniqueOrThrow({ where: { mensagemId: mensagem.id } }))
        .negocioId,
    ).toBe(negocios[0]!.id);

    // Nova mensagem do mesmo lead: continua um único negócio.
    const segunda = await prisma.mensagemWhatsapp.create({
      data: {
        conversaId: conversa.id,
        direcao: 'RECEBIDA',
        autor: 'CLIENTE',
        conteudo: 'Atendo às terças e quintas',
        enviadaEm: new Date(Date.now() + 1000),
      },
    });
    await processar(conversa.id, segunda.id);
    expect(await prisma.negocio.count({ where: { conversaWhatsappId: conversa.id } })).toBe(1);
    expect(await prisma.atividadeNegocio.count({ where: { negocioId: negocios[0]!.id } })).toBe(1);
  });

  it('é idempotente: a mesma mensagem não gera segunda resposta nem segunda decisão', async () => {
    const { conversa, mensagem } = await cenario();
    modelo({ intencao: 'OUTRO', resposta: 'Posso ajudar!', sabeResponder: true });

    expect(await processar(conversa.id, mensagem.id)).toBe('RESPONDEU');
    expect(await processar(conversa.id, mensagem.id)).toBe('IGNORADA');

    expect(responder).toHaveBeenCalledTimes(1);
    expect(
      await prisma.mensagemWhatsapp.count({
        where: { conversaId: conversa.id, direcao: 'ENVIADA' },
      }),
    ).toBe(1);
    expect(await prisma.decisaoIaWhatsapp.count()).toBe(1);
  });

  it('número em bypass não recebe resposta: vai direto para a fila de atendentes', async () => {
    await prisma.bypassAgente.create({
      data: { telefone: '5565911112222', nome: 'Pessoa de teste', ativo: true },
    });
    const { conversa, mensagem } = await cenario();

    expect(await processar(conversa.id, mensagem.id)).toBe('TRANSFERIU');

    expect(responder).not.toHaveBeenCalled();
    expect(
      await prisma.mensagemWhatsapp.count({
        where: { conversaId: conversa.id, direcao: 'ENVIADA', autor: { not: 'SISTEMA' } },
      }),
    ).toBe(0);
    expect(
      (await prisma.conversaWhatsapp.findUniqueOrThrow({ where: { id: conversa.id } })).status,
    ).toBe('AGUARDANDO');
  });

  it('sem script publicado ativo, não chama o modelo e transfere', async () => {
    const { conversa, mensagem } = await cenario({ publicada: false });
    await prisma.agenteInstrucao.create({
      data: {
        nome: 'Rascunho',
        modelo: 'm',
        temperatura: 0.2,
        maxTokens: 100,
        systemPrompt: 'x',
        status: 'RASCUNHO',
        ativo: false,
      },
    });

    expect(await processar(conversa.id, mensagem.id)).toBe('TRANSFERIU');
    expect(responder).not.toHaveBeenCalled();
    expect(
      await prisma.decisaoIaWhatsapp.findUniqueOrThrow({ where: { mensagemId: mensagem.id } }),
    ).toMatchObject({
      motivoTransferencia: 'IA_INDISPONIVEL',
    });
  });
});

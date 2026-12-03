import type { TransactionHost } from '@nestjs-cls/transactional';
import type { EventPublisher } from '../../../../common/messaging/event-publisher';
import type { PrismaAdapter } from '../../../../common/prisma/prisma-transaction';
import type { BypassAgenteService } from '../../../configuracoes-gestao/bypass-agente/bypass-agente.service';
import type { BaseConhecimentoService } from '../../../configuracoes-gestao/base-conhecimento/base-conhecimento.service';
import type { AgenteInstrucoesExtrasService } from '../../../configuracoes-gestao/instrucoes-agente/agente-instrucoes-extras.service';
import type { AgenteInstrucoesService } from '../../../configuracoes-gestao/instrucoes-agente/agente-instrucoes.service';
import type { ContatoLgpdService } from './contato-lgpd.service';
import type { AtendimentoHumanoService } from '../atendimento-humano.service';
import type { AgendamentoIaService } from './agendamento-ia.service';
import type { AnalisadorIaService } from './analisador-ia.service';
import type { LeadsWhatsappService } from './leads-whatsapp.service';
import { PrimeiroAtendimentoIaService } from './primeiro-atendimento-ia.service';

const CONVERSA = 'c0000000-0000-4000-8000-000000000001';
const MENSAGEM = 'a0000000-0000-4000-8000-000000000001';
const PROFISSIONAL = 'b0000000-0000-4000-8000-000000000001';
const DATA = new Date('2026-11-30T12:00:00.000Z');

const RESPOSTA_OK = {
  tipo: 'ok' as const,
  resposta: {
    intencao: 'VALORES' as const,
    resposta: 'Veja a tabela.',
    sabeResponder: true,
    risco: false,
    profissionalDesejado: null,
    servico: null,
    agenda: null,
  },
};

function setup(
  parcial: {
    conversa?: Record<string, unknown> | null;
    mensagem?: Record<string, unknown> | null;
    jaDecidida?: boolean;
    maisNovas?: number;
    historico?: Record<string, unknown>[];
    agenda?: Record<string, unknown> | null;
    precisaDeAviso?: boolean;
  } = {},
) {
  const conversa =
    parcial.conversa === null
      ? null
      : {
          id: CONVERSA,
          status: 'BOT',
          contato: {
            id: 'ct1',
            nome: 'Contato Teste',
            telefone: '5565900000001',
            pacienteId: 'p1',
            optOutEm: null,
          },
          canal: { profissionalId: PROFISSIONAL },
          ...parcial.conversa,
        };
  const mensagem =
    parcial.mensagem === null
      ? null
      : {
          id: MENSAGEM,
          conversaId: CONVERSA,
          direcao: 'RECEBIDA',
          tipo: 'TEXTO',
          conteudo: 'Quanto custa?',
          enviadaEm: DATA,
          ...parcial.mensagem,
        };
  const tx = {
    conversaWhatsapp: {
      findUnique: jest.fn().mockResolvedValue(conversa),
      update: jest.fn().mockResolvedValue(undefined),
    },
    mensagemWhatsapp: {
      findUnique: jest.fn().mockResolvedValue(mensagem),
      count: jest.fn().mockResolvedValue(parcial.maisNovas ?? 0),
      findMany: jest
        .fn()
        .mockResolvedValue(
          parcial.historico ?? [
            { direcao: 'RECEBIDA', autor: 'CLIENTE', conteudo: 'Quanto custa?' },
          ],
        ),
      create: jest.fn().mockResolvedValue({ id: 'saida-1' }),
    },
    decisaoIaWhatsapp: {
      findUnique: jest.fn().mockResolvedValue(parcial.jaDecidida ? { id: 'd1' } : null),
      create: jest.fn().mockResolvedValue(undefined),
    },
  };
  const analisador = { analisar: jest.fn().mockResolvedValue(RESPOSTA_OK) };
  const base = { indexadosParaIa: jest.fn().mockResolvedValue([]) };
  const agendaIa = {
    contexto: jest.fn().mockResolvedValue({
      prompt: {
        hoje: '2026-11-30',
        diaDaSemana: 'segunda-feira',
        profissionais: [],
        tipos: [],
        aguardandoResposta: false,
      },
      profissionais: new Map(),
      tipos: new Map(),
      propostaAberta: null,
    }),
    tratar: jest.fn().mockResolvedValue(parcial.agenda ?? null),
  };
  const humano = { registrarTransferencia: jest.fn().mockResolvedValue(undefined) };
  const lgpd = {
    precisaDeAviso: jest.fn().mockResolvedValue(parcial.precisaDeAviso ?? false),
    registrarAviso: jest.fn().mockResolvedValue(undefined),
    registrarOptOut: jest.fn().mockResolvedValue(new Date()),
    registrarOptIn: jest.fn().mockResolvedValue(undefined),
  };
  const servico = new PrimeiroAtendimentoIaService(
    { tx } as unknown as TransactionHost<PrismaAdapter>,
    { publish: jest.fn().mockResolvedValue(undefined) } as unknown as EventPublisher,
    { telefoneEmBypass: jest.fn().mockResolvedValue(false) } as unknown as BypassAgenteService,
    {
      ativaPublicada: jest.fn().mockResolvedValue({
        id: 'i1',
        modelo: 'm',
        temperatura: 0.2,
        maxTokens: 300,
        systemPrompt: 'Script',
      }),
    } as unknown as AgenteInstrucoesService,
    { ativas: jest.fn().mockResolvedValue([]) } as unknown as AgenteInstrucoesExtrasService,
    base as unknown as BaseConhecimentoService,
    analisador as unknown as AnalisadorIaService,
    { criarParaConversa: jest.fn() } as unknown as LeadsWhatsappService,
    agendaIa as unknown as AgendamentoIaService,
    humano as unknown as AtendimentoHumanoService,
    lgpd as unknown as ContatoLgpdService,
  );
  return { servico, tx, analisador, base, agendaIa, humano, lgpd };
}

describe('PrimeiroAtendimentoIaService', () => {
  it.each([
    ['conversa inexistente', { conversa: null }],
    ['mensagem inexistente', { mensagem: null }],
    ['mensagem de outra conversa', { mensagem: { conversaId: 'outra' } }],
    ['mensagem enviada pela clínica', { mensagem: { direcao: 'ENVIADA' } }],
    ['conversa já com atendente', { conversa: { status: 'EM_ATENDIMENTO' } }],
    ['conversa aguardando a recepção', { conversa: { status: 'AGUARDANDO' } }],
    ['mensagem já decidida (idempotência)', { jaDecidida: true }],
    ['chegou mensagem mais nova do cliente', { maisNovas: 1 }],
  ])('ignora: %s', async (_nome, parcial) => {
    const { servico, tx, analisador } = setup(parcial);

    expect(await servico.processar({ conversaId: CONVERSA, mensagemId: MENSAGEM })).toBe(
      'IGNORADA',
    );
    expect(analisador.analisar).not.toHaveBeenCalled();
    expect(tx.decisaoIaWhatsapp.create).not.toHaveBeenCalled();
    expect(tx.mensagemWhatsapp.create).not.toHaveBeenCalled();
  });

  it('usa a base do profissional do canal e manda ao modelo só o texto da conversa', async () => {
    const { servico, analisador, base } = setup({
      historico: [
        {
          direcao: 'ENVIADA',
          autor: 'ASSISTENTE_VIRTUAL',
          conteudo: 'Olá, sou a assistente virtual.',
        },
        { direcao: 'RECEBIDA', autor: 'CLIENTE', conteudo: 'Quanto custa?' },
        { direcao: 'RECEBIDA', autor: 'CLIENTE', conteudo: '   ' },
      ].reverse(),
    });

    await servico.processar({ conversaId: CONVERSA, mensagemId: MENSAGEM });

    expect(base.indexadosParaIa).toHaveBeenCalledWith(PROFISSIONAL);
    const entrada = analisador.analisar.mock.calls[0]![0];
    expect(entrada.historico).toEqual([
      { papel: 'assistant', conteudo: 'Olá, sou a assistente virtual.' },
      { papel: 'user', conteudo: 'Quanto custa?' },
    ]);
    expect(entrada.primeiraResposta).toBe(false);
    expect(entrada.pacienteCadastrado).toBe(true);
    expect(JSON.stringify(entrada)).not.toContain('Contato Teste');
    expect(JSON.stringify(entrada)).not.toContain('5565900000001');
  });

  it('é a primeira resposta quando a IA ainda não escreveu na conversa', async () => {
    const { servico, analisador } = setup();
    await servico.processar({ conversaId: CONVERSA, mensagemId: MENSAGEM });
    expect(analisador.analisar.mock.calls[0]![0].primeiraResposta).toBe(true);
  });

  it('passa a análise para a agenda automática (#175) e grava o agendamento na decisão', async () => {
    const { servico, tx, analisador, agendaIa, humano } = setup({
      agenda: {
        decisao: 'AGENDOU',
        intencao: 'AGENDAR',
        motivoTransferencia: null,
        texto: 'Pronto! Seu agendamento está confirmado.',
        transferir: false,
        criarLead: false,
        profissionalDesejado: null,
        servico: null,
        agendamentoId: 'ag-1',
      },
    });

    const resultado = await servico.processar({ conversaId: CONVERSA, mensagemId: MENSAGEM });

    expect(resultado).toBe('AGENDOU');
    expect(agendaIa.contexto).toHaveBeenCalledWith({
      id: CONVERSA,
      pacienteId: 'p1',
      profissionalDoCanal: PROFISSIONAL,
    });
    // O bloco da agenda vai ao prompt, só com os nomes da clínica.
    expect(analisador.analisar.mock.calls[0]![0].agenda).toMatchObject({ hoje: '2026-11-30' });
    expect(tx.decisaoIaWhatsapp.create.mock.calls[0]![0].data).toMatchObject({
      decisao: 'AGENDOU',
      agendamentoId: 'ag-1',
    });
    expect(humano.registrarTransferencia).not.toHaveBeenCalled();
  });

  it('sem decisão da agenda, segue o decisor da #174', async () => {
    const { servico, tx } = setup();
    const resultado = await servico.processar({ conversaId: CONVERSA, mensagemId: MENSAGEM });
    expect(resultado).toBe('RESPONDEU');
    expect(tx.decisaoIaWhatsapp.create.mock.calls[0]![0].data.agendamentoId).toBeNull();
  });

  describe('LGPD (#177)', () => {
    const contatoEmOptOut = {
      id: 'ct1',
      nome: 'Contato Teste',
      telefone: '5565900000001',
      pacienteId: null,
      optOutEm: DATA,
    };

    it('"PARAR" registra o opt-out, confirma por mensagem, encerra o bot e não chama o modelo', async () => {
      const { servico, tx, analisador, lgpd } = setup({ mensagem: { conteudo: ' Parar. ' } });

      const resultado = await servico.processar({ conversaId: CONVERSA, mensagemId: MENSAGEM });

      expect(resultado).toBe('OPT_OUT');
      expect(lgpd.registrarOptOut).toHaveBeenCalledWith('ct1', 'WHATSAPP');
      expect(analisador.analisar).not.toHaveBeenCalled();
      expect(tx.mensagemWhatsapp.create.mock.calls[0]![0].data).toMatchObject({
        autor: 'ASSISTENTE_VIRTUAL',
        conteudo: expect.stringContaining('não receberá mais mensagens'),
      });
      expect(tx.conversaWhatsapp.update).toHaveBeenCalledWith({
        where: { id: CONVERSA },
        data: { status: 'FINALIZADA' },
      });
      expect(tx.decisaoIaWhatsapp.create.mock.calls[0]![0].data).toMatchObject({
        decisao: 'OPT_OUT',
      });
    });

    it('"PARAR" vale também com a conversa nas mãos da recepção, sem mudar o status', async () => {
      const { servico, tx, lgpd } = setup({
        conversa: { status: 'EM_ATENDIMENTO' },
        mensagem: { conteudo: 'parar' },
      });

      expect(await servico.processar({ conversaId: CONVERSA, mensagemId: MENSAGEM })).toBe(
        'OPT_OUT',
      );
      expect(lgpd.registrarOptOut).toHaveBeenCalled();
      expect(tx.conversaWhatsapp.update).not.toHaveBeenCalledWith(
        expect.objectContaining({ data: { status: 'FINALIZADA' } }),
      );
    });

    it('"PARAR" é tratado mesmo que tenha chegado outra mensagem depois', async () => {
      const { servico, lgpd } = setup({ mensagem: { conteudo: 'parar' }, maisNovas: 2 });
      expect(await servico.processar({ conversaId: CONVERSA, mensagemId: MENSAGEM })).toBe(
        'OPT_OUT',
      );
      expect(lgpd.registrarOptOut).toHaveBeenCalled();
    });

    it('"VOLTAR" desfaz o opt-out e confirma, sem encerrar a conversa', async () => {
      const { servico, tx, lgpd } = setup({ mensagem: { conteudo: 'VOLTAR' } });

      expect(await servico.processar({ conversaId: CONVERSA, mensagemId: MENSAGEM })).toBe(
        'RESPONDEU',
      );
      expect(lgpd.registrarOptIn).toHaveBeenCalledWith('ct1', 'WHATSAPP');
      expect(tx.conversaWhatsapp.update).not.toHaveBeenCalledWith(
        expect.objectContaining({ data: { status: 'FINALIZADA' } }),
      );
    });

    it('frase que só contém a palavra não conta como opt-out', async () => {
      const { servico, lgpd } = setup({ mensagem: { conteudo: 'quero parar de pagar o plano' } });
      await servico.processar({ conversaId: CONVERSA, mensagemId: MENSAGEM });
      expect(lgpd.registrarOptOut).not.toHaveBeenCalled();
    });

    it('contato em opt-out não é respondido pela IA: vai para a recepção sem mensagem', async () => {
      const { servico, tx, analisador, humano } = setup({
        conversa: { contato: contatoEmOptOut },
      });

      const resultado = await servico.processar({ conversaId: CONVERSA, mensagemId: MENSAGEM });

      expect(resultado).toBe('TRANSFERIU');
      expect(analisador.analisar).not.toHaveBeenCalled();
      expect(tx.mensagemWhatsapp.create).not.toHaveBeenCalled();
      expect(humano.registrarTransferencia).toHaveBeenCalledWith(
        expect.objectContaining({ motivo: 'CONTATO_OPT_OUT' }),
      );
    });

    it('a primeira resposta da IA leva o aviso de atendimento automatizado e registra o consentimento', async () => {
      const { servico, tx, lgpd } = setup({ precisaDeAviso: true });

      await servico.processar({ conversaId: CONVERSA, mensagemId: MENSAGEM });

      const texto = tx.mensagemWhatsapp.create.mock.calls[0]![0].data.conteudo as string;
      expect(texto).toContain('assistente virtual');
      expect(texto).toContain('PARAR');
      expect(texto.endsWith('Veja a tabela.')).toBe(true);
      expect(lgpd.registrarAviso).toHaveBeenCalledWith('ct1');
    });

    it('depois do aviso, a resposta vai sem repeti-lo', async () => {
      const { servico, tx, lgpd } = setup({ precisaDeAviso: false });
      await servico.processar({ conversaId: CONVERSA, mensagemId: MENSAGEM });
      expect(tx.mensagemWhatsapp.create.mock.calls[0]![0].data.conteudo).toBe('Veja a tabela.');
      expect(lgpd.registrarAviso).not.toHaveBeenCalled();
    });

    it('o protocolo de risco clínico não leva o aviso', async () => {
      const { servico, tx, lgpd } = setup({
        precisaDeAviso: true,
        mensagem: { conteudo: 'quero me matar' },
      });
      await servico.processar({ conversaId: CONVERSA, mensagemId: MENSAGEM });
      expect(tx.mensagemWhatsapp.create.mock.calls[0]![0].data.conteudo).not.toContain(
        'assistente virtual da clínica',
      );
      expect(lgpd.registrarAviso).not.toHaveBeenCalled();
    });
  });
});

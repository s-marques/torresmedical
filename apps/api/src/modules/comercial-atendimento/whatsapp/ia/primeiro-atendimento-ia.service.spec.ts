import type { TransactionHost } from '@nestjs-cls/transactional';
import type { EventPublisher } from '../../../../common/messaging/event-publisher';
import type { PrismaAdapter } from '../../../../common/prisma/prisma-transaction';
import type { BypassAgenteService } from '../../../configuracoes-gestao/bypass-agente/bypass-agente.service';
import type { BaseConhecimentoService } from '../../../configuracoes-gestao/base-conhecimento/base-conhecimento.service';
import type { AgenteInstrucoesExtrasService } from '../../../configuracoes-gestao/instrucoes-agente/agente-instrucoes-extras.service';
import type { AgenteInstrucoesService } from '../../../configuracoes-gestao/instrucoes-agente/agente-instrucoes.service';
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
  },
};

function setup(
  parcial: {
    conversa?: Record<string, unknown> | null;
    mensagem?: Record<string, unknown> | null;
    jaDecidida?: boolean;
    maisNovas?: number;
    historico?: Record<string, unknown>[];
  } = {},
) {
  const conversa =
    parcial.conversa === null
      ? null
      : {
          id: CONVERSA,
          status: 'BOT',
          contato: { nome: 'Contato Teste', telefone: '5565900000001', pacienteId: 'p1' },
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
  );
  return { servico, tx, analisador, base };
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
});

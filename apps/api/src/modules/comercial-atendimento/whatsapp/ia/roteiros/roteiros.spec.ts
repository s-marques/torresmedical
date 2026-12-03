import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { TransactionHost } from '@nestjs-cls/transactional';
import {
  MENSAGEM_MIDIA_NAO_SUPORTADA,
  MENSAGEM_PROTOCOLO_RISCO,
  MENSAGEM_TRANSFERENCIA,
} from '@torres/shared';
import type { EventPublisher } from '../../../../../common/messaging/event-publisher';
import type { PrismaAdapter } from '../../../../../common/prisma/prisma-transaction';
import type { BypassAgenteService } from '../../../../configuracoes-gestao/bypass-agente/bypass-agente.service';
import type { BaseConhecimentoService } from '../../../../configuracoes-gestao/base-conhecimento/base-conhecimento.service';
import type { AgenteInstrucoesExtrasService } from '../../../../configuracoes-gestao/instrucoes-agente/agente-instrucoes-extras.service';
import type { AgenteInstrucoesService } from '../../../../configuracoes-gestao/instrucoes-agente/agente-instrucoes.service';
import type { ProvedorIa } from '../../../../painel/assistente/provedor-ia';
import { COMANDO_ENVIAR_MENSAGEM } from '../../atendimento-whatsapp.service';
import { AgendamentoIaService } from '../agendamento-ia.service';
import { AnalisadorIaService } from '../analisador-ia.service';
import { TEXTO_PACIENTE_NAO_IDENTIFICADO } from '../mensagens-agenda-ia';
import type { AtendimentoHumanoService } from '../../atendimento-humano.service';
import type { ContatoLgpdService } from '../contato-lgpd.service';
import type { LeadsWhatsappService } from '../leads-whatsapp.service';
import { PrimeiroAtendimentoIaService } from '../primeiro-atendimento-ia.service';

/**
 * Roteiros de conversa da IA de primeiro atendimento (issue #174): cada item de `roteiros.json`
 * traz a mensagem do cliente, o que o modelo (falso) devolve e o resultado esperado. Rodam no
 * `pnpm test`, portanto no CI, e cobrem os critérios de aceite: sem inventar, protocolo de risco,
 * lead de profissional e transferência. Os dados são fictícios.
 */
interface Roteiro {
  nome: string;
  mensagem: string;
  tipo?: 'TEXTO' | 'AUDIO';
  bypass?: boolean;
  semScript?: boolean;
  modelo?: Record<string, unknown> | string;
  esperado: {
    resultado: string;
    intencao: string;
    motivo?: string;
    transferiu: boolean;
    texto: 'MODELO' | 'TRANSFERENCIA' | 'PROTOCOLO' | 'MIDIA' | 'PACIENTE' | 'NENHUM';
    chamouModelo: boolean;
    criouLead?: boolean;
  };
}

const ROTEIROS = JSON.parse(readFileSync(join(__dirname, 'roteiros.json'), 'utf8')) as Roteiro[];

const CONVERSA = 'c0000000-0000-4000-8000-000000000001';
const MENSAGEM = 'a0000000-0000-4000-8000-000000000001';
const TEXTOS = {
  TRANSFERENCIA: MENSAGEM_TRANSFERENCIA,
  PROTOCOLO: MENSAGEM_PROTOCOLO_RISCO,
  MIDIA: MENSAGEM_MIDIA_NAO_SUPORTADA,
  PACIENTE: TEXTO_PACIENTE_NAO_IDENTIFICADO,
} as const;

function montar(roteiro: Roteiro) {
  const agora = new Date('2026-11-30T12:00:00.000Z');
  const recebida = {
    id: MENSAGEM,
    conversaId: CONVERSA,
    direcao: 'RECEBIDA',
    autor: 'CLIENTE',
    tipo: roteiro.tipo ?? 'TEXTO',
    conteudo: roteiro.mensagem,
    enviadaEm: agora,
  };
  const conversa = {
    id: CONVERSA,
    status: 'BOT',
    contato: {
      id: 'ct1',
      optOutEm: null,
      nome: 'Contato Teste',
      telefone: '5565900000001',
      pacienteId: null,
    },
    canal: { profissionalId: null },
  };
  const tx = {
    conversaWhatsapp: {
      findUnique: jest.fn().mockResolvedValue(conversa),
      update: jest.fn().mockResolvedValue(undefined),
    },
    mensagemWhatsapp: {
      findUnique: jest.fn().mockResolvedValue(recebida),
      count: jest.fn().mockResolvedValue(0),
      findMany: jest.fn().mockResolvedValue([recebida]),
      create: jest
        .fn()
        .mockImplementation(({ data }) => Promise.resolve({ id: 'saida-1', ...data })),
    },
    decisaoIaWhatsapp: {
      findUnique: jest.fn().mockResolvedValue(null),
      create: jest.fn().mockResolvedValue(undefined),
    },
    propostaAgendaIa: { findFirst: jest.fn().mockResolvedValue(null) },
  };
  const responder = jest.fn().mockImplementation(() => {
    if (roteiro.modelo === 'FALHA') return Promise.reject(new Error('fora do ar'));
    return Promise.resolve(
      typeof roteiro.modelo === 'string' ? roteiro.modelo : JSON.stringify(roteiro.modelo),
    );
  });
  const leads = { criarParaConversa: jest.fn().mockResolvedValue('neg-1') };
  const events = { publish: jest.fn().mockResolvedValue(undefined) };
  const humano = { registrarTransferencia: jest.fn().mockResolvedValue(undefined) };
  const servico = new PrimeiroAtendimentoIaService(
    { tx } as unknown as TransactionHost<PrismaAdapter>,
    events as unknown as EventPublisher,
    {
      telefoneEmBypass: jest.fn().mockResolvedValue(roteiro.bypass ?? false),
    } as unknown as BypassAgenteService,
    {
      ativaPublicada: jest.fn().mockResolvedValue(
        roteiro.semScript
          ? null
          : {
              id: 'i1',
              modelo: 'modelo-x',
              temperatura: 0.2,
              maxTokens: 500,
              systemPrompt: 'Script',
            },
      ),
    } as unknown as AgenteInstrucoesService,
    { ativas: jest.fn().mockResolvedValue([]) } as unknown as AgenteInstrucoesExtrasService,
    {
      indexadosParaIa: jest
        .fn()
        .mockResolvedValue([
          { titulo: 'Endereço', categoria: 'Geral', conteudo: 'Rua Fictícia, 100.' },
        ]),
    } as unknown as BaseConhecimentoService,
    new AnalisadorIaService({ responder } as unknown as ProvedorIa),
    leads as unknown as LeadsWhatsappService,
    agendaSemPaciente(tx),
    humano as unknown as AtendimentoHumanoService,
    {
      precisaDeAviso: jest.fn().mockResolvedValue(false),
      registrarAviso: jest.fn(),
      registrarOptOut: jest.fn(),
      registrarOptIn: jest.fn(),
    } as unknown as ContatoLgpdService,
  );
  return { servico, tx, responder, leads, events, humano };
}

/**
 * Agenda automática real (#175) com as dependências falsas: nos roteiros o contato não é paciente
 * cadastrado, então pedido de agenda vai para a recepção. O fluxo completo (oferta, reserva,
 * confirmação) roda com banco em `test/comercial-atendimento/ia-agendamento.e2e-spec.ts`.
 */
function agendaSemPaciente(tx: object): AgendamentoIaService {
  const vazio = {} as never;
  return new AgendamentoIaService(
    { tx } as unknown as TransactionHost<PrismaAdapter>,
    vazio,
    vazio,
    vazio,
    { listarParaAgenda: jest.fn().mockResolvedValue([]) } as never,
    { agendaveisPelaIa: jest.fn().mockResolvedValue([]) } as never,
    vazio,
  );
}

describe('roteiros da IA de primeiro atendimento', () => {
  it('há roteiros para os quatro critérios de aceite', () => {
    const motivos = ROTEIROS.map((r) => r.esperado.motivo);
    expect(motivos).toContain('SEM_RESPOSTA_NA_BASE');
    expect(motivos).toContain('RISCO_CLINICO');
    expect(ROTEIROS.some((r) => r.esperado.criouLead)).toBe(true);
    expect(ROTEIROS.length).toBeGreaterThanOrEqual(10);
  });

  it.each(ROTEIROS.map((r) => [r.nome, r] as const))('%s', async (_nome, roteiro) => {
    const { servico, tx, responder, leads, events, humano } = montar(roteiro);
    const esperado = roteiro.esperado;

    const resultado = await servico.processar({ conversaId: CONVERSA, mensagemId: MENSAGEM });

    expect(resultado).toBe(esperado.resultado);
    expect(responder).toHaveBeenCalledTimes(esperado.chamouModelo ? 1 : 0);

    // Decisão registrada, uma por mensagem, sem o texto da conversa.
    expect(tx.decisaoIaWhatsapp.create).toHaveBeenCalledTimes(1);
    const registro = tx.decisaoIaWhatsapp.create.mock.calls[0]![0].data;
    expect(registro).toMatchObject({
      conversaId: CONVERSA,
      mensagemId: MENSAGEM,
      intencao: esperado.intencao,
      decisao: esperado.resultado,
      motivoTransferencia: esperado.motivo ?? null,
      negocioId: esperado.criouLead ? 'neg-1' : null,
    });
    expect(JSON.stringify(registro)).not.toContain(roteiro.mensagem || '\u0000');

    // Transferência: a conversa sai do bot e entra na fila da recepção.
    expect(humano.registrarTransferencia).toHaveBeenCalledTimes(esperado.transferiu ? 1 : 0);
    if (esperado.transferiu) {
      expect(humano.registrarTransferencia).toHaveBeenCalledWith(
        expect.objectContaining({ conversaId: CONVERSA, motivo: esperado.motivo ?? null }),
      );
    }

    // Resposta: gravada como IA (assistente virtual) e enviada ao provedor.
    if (esperado.texto === 'NENHUM') {
      expect(tx.mensagemWhatsapp.create).not.toHaveBeenCalled();
      expect(events.publish).not.toHaveBeenCalled();
    } else {
      const saida = tx.mensagemWhatsapp.create.mock.calls[0]![0].data;
      expect(saida).toMatchObject({
        direcao: 'ENVIADA',
        autor: 'ASSISTENTE_VIRTUAL',
        status: 'PENDENTE',
        conversaId: CONVERSA,
      });
      const textoEsperado =
        esperado.texto === 'MODELO'
          ? (roteiro.modelo as { resposta: string }).resposta
          : TEXTOS[esperado.texto];
      expect(saida.conteudo).toBe(textoEsperado);
      expect(events.publish).toHaveBeenCalledWith(COMANDO_ENVIAR_MENSAGEM, {
        mensagemId: 'saida-1',
      });
    }

    // Lead de profissional: negócio com próxima ação (criado pelo LeadsWhatsappService).
    expect(leads.criarParaConversa).toHaveBeenCalledTimes(esperado.criouLead ? 1 : 0);
  });
});

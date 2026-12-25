import type { TransactionHost } from '@nestjs-cls/transactional';
import type { AuditService } from '../../../common/audit/audit.service';
import type { UsuariosService } from '../../configuracoes-gestao/usuarios/usuarios.service';
import type { PrismaAdapter } from '../../../common/prisma/prisma-transaction';
import { ALERTAS_POR_RODADA, AtendimentoHumanoService } from './atendimento-humano.service';
import { AtendimentoHumanoAgendador } from './atendimento-humano.agendador';

// Sem CLS no teste unitário: a transação é testada no e2e.
jest.mock('@nestjs-cls/transactional', () => ({
  ...jest.requireActual('@nestjs-cls/transactional'),
  Transactional: () => () => undefined,
}));

const CONVERSA = 'c0000000-0000-4000-8000-000000000001';
const USUARIO = 'd0000000-0000-4000-8000-000000000001';
const AGORA = new Date('2026-12-02T15:00:00.000Z');

function setup(config: { minutosSemResposta: number; updatedAt: Date } | null = null) {
  const conversaWhatsapp = {
    update: jest.fn().mockResolvedValue(undefined),
    findMany: jest.fn().mockResolvedValue([]),
    updateMany: jest.fn().mockResolvedValue({ count: 0 }),
  };
  const mensagemWhatsapp = {
    findMany: jest.fn().mockResolvedValue([
      { autor: 'ASSISTENTE_VIRTUAL', conteudo: 'Resposta' },
      { autor: 'CLIENTE', conteudo: 'Pergunta' },
    ]),
    create: jest.fn().mockResolvedValue(undefined),
  };
  const configuracaoAtendimentoHumano = {
    findUnique: jest.fn().mockResolvedValue(config),
    upsert: jest
      .fn()
      .mockImplementation(({ create }) => Promise.resolve({ ...create, updatedAt: AGORA })),
  };
  const audit = { record: jest.fn().mockResolvedValue(undefined) };
  const usuarios = {
    responsaveis: jest.fn().mockResolvedValue([{ id: USUARIO, nome: 'Usuário Teste' }]),
    garantirAtivo: jest.fn().mockResolvedValue(undefined),
  };
  const service = new AtendimentoHumanoService(
    {
      tx: { conversaWhatsapp, mensagemWhatsapp, configuracaoAtendimentoHumano },
    } as unknown as TransactionHost<PrismaAdapter>,
    audit as unknown as AuditService,
    usuarios as unknown as UsuariosService,
  );
  return {
    service,
    conversaWhatsapp,
    mensagemWhatsapp,
    configuracaoAtendimentoHumano,
    audit,
    usuarios,
  };
}

describe('AtendimentoHumanoService', () => {
  describe('responsável padrão pelos leads', () => {
    it('sem nada salvo vem vazio, com os usuários que podem ser escolhidos', async () => {
      expect(await setup().service.responsavelLeads()).toEqual({
        responsavelId: null,
        responsaveis: [{ id: USUARIO, nome: 'Usuário Teste' }],
      });
    });

    it('salvar confere o usuário, grava e audita', async () => {
      const { service, audit, usuarios, configuracaoAtendimentoHumano } = setup();

      await service.salvarResponsavelLeads({ responsavelId: USUARIO });

      expect(usuarios.garantirAtivo).toHaveBeenCalledWith(USUARIO, 'Responsável');
      expect(configuracaoAtendimentoHumano.upsert).toHaveBeenCalledWith({
        where: { id: 1 },
        create: { id: 1, minutosSemResposta: 15, responsavelLeadsId: USUARIO },
        update: { responsavelLeadsId: USUARIO },
      });
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({
          before: { responsavelLeadsId: null },
          after: { responsavelLeadsId: USUARIO },
        }),
      );
    });

    it('vazio remove, sem conferir usuário', async () => {
      const { service, usuarios } = setup();
      await service.salvarResponsavelLeads({ responsavelId: null });
      expect(usuarios.garantirAtivo).not.toHaveBeenCalled();
    });
  });

  describe('configuração', () => {
    it('sem nada salvo vale o padrão de 15 minutos', async () => {
      expect(await setup().service.configuracao()).toEqual({
        minutosSemResposta: 15,
        atualizadoEm: null,
      });
    });

    it('salvar grava e audita antes e depois', async () => {
      const { service, audit, configuracaoAtendimentoHumano } = setup();

      const salvo = await service.salvarConfiguracao({ minutosSemResposta: 30 });

      expect(salvo).toEqual({ minutosSemResposta: 30, atualizadoEm: AGORA.toISOString() });
      expect(configuracaoAtendimentoHumano.upsert).toHaveBeenCalledWith({
        where: { id: 1 },
        create: { id: 1, minutosSemResposta: 30 },
        update: { minutosSemResposta: 30 },
      });
      expect(audit.record).toHaveBeenCalledWith({
        action: 'UPDATE',
        entity: 'ConfiguracaoAtendimentoHumano',
        entityId: '1',
        before: { minutosSemResposta: 15, atualizadoEm: null },
        after: { minutosSemResposta: 30, atualizadoEm: AGORA.toISOString() },
      });
    });
  });

  describe('registrarTransferencia', () => {
    it('põe a conversa em Aguardando com motivo, resumo, hora da espera e aviso no histórico', async () => {
      const { service, conversaWhatsapp, mensagemWhatsapp } = setup();

      await service.registrarTransferencia({
        conversaId: CONVERSA,
        motivo: 'PEDIDO_DE_AGENDA',
        intencao: 'AGENDAR',
        profissionalDesejado: null,
        servico: 'Consulta',
      });

      const { where, data } = conversaWhatsapp.update.mock.calls[0]![0];
      expect(where).toEqual({ id: CONVERSA });
      expect(data).toMatchObject({
        status: 'AGUARDANDO',
        motivoTransferencia: 'PEDIDO_DE_AGENDA',
        alertaSemRespostaEm: null,
      });
      expect(data.aguardandoHumanoDesde).toBeInstanceOf(Date);
      // Cronológico: as mensagens vêm da mais nova para a mais antiga e são invertidas.
      expect(data.observacaoBot).toBe(
        [
          'Motivo da transferência: Pedido de agenda.',
          'Intenção detectada: Agendar consulta.',
          'Serviço: Consulta.',
          'Últimas mensagens:',
          '- Cliente: Pergunta',
          '- Assistente virtual: Resposta',
        ].join('\n'),
      );
      expect(mensagemWhatsapp.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          conversaId: CONVERSA,
          autor: 'SISTEMA',
          conteudo: 'Conversa transferida para a recepção: Pedido de agenda.',
        }),
      });
    });

    it('sem motivo, o aviso não cita um motivo', async () => {
      const { service, mensagemWhatsapp } = setup();

      await service.registrarTransferencia({
        conversaId: CONVERSA,
        motivo: null,
        intencao: null,
        profissionalDesejado: null,
        servico: null,
      });

      expect(mensagemWhatsapp.create.mock.calls[0]![0].data.conteudo).toBe(
        'Conversa transferida para a recepção.',
      );
    });
  });

  describe('alertarSemResposta', () => {
    it('procura só Aguardando além do limite configurado e ainda sem alerta', async () => {
      const { service, conversaWhatsapp } = setup({
        minutosSemResposta: 20,
        updatedAt: AGORA,
      });

      expect(await service.alertarSemResposta(AGORA)).toBe(0);

      expect(conversaWhatsapp.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            status: 'AGUARDANDO',
            aguardandoHumanoDesde: { lte: new Date('2026-12-02T14:40:00.000Z') },
            alertaSemRespostaEm: null,
          },
          take: ALERTAS_POR_RODADA,
        }),
      );
      expect(conversaWhatsapp.updateMany).not.toHaveBeenCalled();
    });

    it('marca as conversas devidas uma única vez e audita cada uma', async () => {
      const { service, conversaWhatsapp, audit } = setup();
      conversaWhatsapp.findMany.mockResolvedValue([{ id: 'a' }, { id: 'b' }]);

      expect(await service.alertarSemResposta(AGORA)).toBe(2);

      expect(conversaWhatsapp.updateMany).toHaveBeenCalledWith({
        where: { id: { in: ['a', 'b'] }, alertaSemRespostaEm: null },
        data: { alertaSemRespostaEm: AGORA },
      });
      expect(audit.record).toHaveBeenCalledTimes(2);
      expect(audit.record).toHaveBeenCalledWith({
        action: 'UPDATE',
        entity: 'ConversaWhatsapp',
        entityId: 'a',
        before: { semResposta: false },
        after: { semResposta: true },
      });
    });
  });
});

describe('AtendimentoHumanoAgendador', () => {
  const cls = { run: jest.fn((fn: () => unknown) => fn()) };

  it('roda o alerta e devolve quantas conversas foram marcadas', async () => {
    const humano = { alertarSemResposta: jest.fn().mockResolvedValue(3) };
    const agendador = new AtendimentoHumanoAgendador(cls as never, humano as never);

    expect(await agendador.rodar(AGORA)).toBe(3);
    expect(humano.alertarSemResposta).toHaveBeenCalledWith(AGORA);
  });

  it('um erro não derruba o agendador nem vaza a mensagem', async () => {
    const humano = {
      alertarSemResposta: jest.fn().mockRejectedValue(new Error('dado pessoal no erro')),
    };
    const agendador = new AtendimentoHumanoAgendador(cls as never, humano as never);
    const erro = jest
      .spyOn(
        (agendador as unknown as { logger: { error: (...a: unknown[]) => void } }).logger,
        'error',
      )
      .mockImplementation();

    expect(await agendador.rodar(AGORA)).toBe(0);
    expect(JSON.stringify(erro.mock.calls)).not.toContain('dado pessoal');
  });
});

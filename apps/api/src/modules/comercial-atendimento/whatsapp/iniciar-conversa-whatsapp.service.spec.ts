import type { TransactionHost } from '@nestjs-cls/transactional';
import type { RequestContextService } from '../../../common/context/request-context.service';
import { BusinessException } from '../../../common/errors/api.exception';
import type { PrismaAdapter } from '../../../common/prisma/prisma-transaction';
import type { CanaisWhatsappService } from '../../configuracoes-gestao/canais-whatsapp/canais-whatsapp.service';
import type { AtendimentoWhatsappService } from './atendimento-whatsapp.service';
import { IniciarConversaWhatsappService } from './iniciar-conversa-whatsapp.service';

const ID = 'c0000000-0000-4000-8000-000000000001';
const NOVA_ID = 'c0000000-0000-4000-8000-000000000002';
const ABERTA_ID = 'c0000000-0000-4000-8000-000000000003';
const USUARIO_ID = 'a0000000-0000-4000-8000-000000000001';
const CONTATO_ID = 'b0000000-0000-4000-8000-000000000001';
const RECEPCAO = { id: 'd0000000-0000-4000-8000-000000000001', nome: 'Recepção', numero: '5565' };
const GERENCIA = { id: 'd0000000-0000-4000-8000-000000000002', nome: 'Gerência', numero: '5566' };

function setup({
  status = 'FINALIZADA',
  conectados = [RECEPCAO, GERENCIA],
  abertas = [],
  usuarioId = USUARIO_ID,
}: {
  status?: string;
  conectados?: (typeof RECEPCAO)[];
  abertas?: { id: string; status: string; canalId: string }[];
  usuarioId?: string | undefined | null;
} = {}) {
  const conversaWhatsapp = {
    findMany: jest.fn().mockResolvedValue(abertas),
    update: jest.fn().mockResolvedValue(undefined),
    create: jest.fn().mockResolvedValue({ id: NOVA_ID }),
  };
  const atendimento = {
    detalhe: jest
      .fn()
      .mockImplementation((id: string) =>
        Promise.resolve({ id, status, contato: { id: CONTATO_ID }, canal: RECEPCAO }),
      ),
  };
  const service = new IniciarConversaWhatsappService(
    { tx: { conversaWhatsapp } } as unknown as TransactionHost<PrismaAdapter>,
    atendimento as unknown as AtendimentoWhatsappService,
    {
      conectados: jest.fn().mockResolvedValue(conectados),
    } as unknown as CanaisWhatsappService,
    {
      getUserId: jest.fn().mockReturnValue(usuarioId ?? undefined),
    } as unknown as RequestContextService,
  );
  return { service, conversaWhatsapp, atendimento };
}

async function erroDe(promessa: Promise<unknown>): Promise<BusinessException> {
  const erro = await promessa.catch((e: unknown) => e);
  expect(erro).toBeInstanceOf(BusinessException);
  return erro as BusinessException;
}

describe('IniciarConversaWhatsappService', () => {
  it('canaisParaIniciar: canais conectados, com a conversa aberta do contato em cada um', async () => {
    const { service, conversaWhatsapp } = setup({
      abertas: [{ id: ABERTA_ID, status: 'BOT', canalId: GERENCIA.id }],
    });

    expect(await service.canaisParaIniciar(ID)).toEqual({
      canais: [
        { ...RECEPCAO, conversaAberta: null },
        { ...GERENCIA, conversaAberta: { id: ABERTA_ID, status: 'BOT' } },
      ],
    });
    expect(conversaWhatsapp.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          contatoId: CONTATO_ID,
          canalId: { in: [RECEPCAO.id, GERENCIA.id] },
          status: { not: 'FINALIZADA' },
        },
      }),
    );
  });

  describe('reabrir', () => {
    it('Finalizada → Em Atendimento, com o usuário como atendente, sem criar outra', async () => {
      const { service, conversaWhatsapp } = setup();

      expect(await service.reabrir(ID)).toMatchObject({ id: ID });

      expect(conversaWhatsapp.update).toHaveBeenCalledWith({
        where: { id: ID },
        data: {
          status: 'EM_ATENDIMENTO',
          atendenteId: USUARIO_ID,
          aguardandoHumanoDesde: null,
          alertaSemRespostaEm: null,
        },
      });
      expect(conversaWhatsapp.create).not.toHaveBeenCalled();
    });

    it.each(['BOT', 'AGUARDANDO', 'EM_ATENDIMENTO'])('409 numa conversa %s', async (status) => {
      const { service, conversaWhatsapp } = setup({ status });

      const erro = await erroDe(service.reabrir(ID));

      expect(erro).toMatchObject({ code: 'CONVERSA_NAO_FINALIZADA' });
      expect(erro.getStatus()).toBe(409);
      expect(conversaWhatsapp.update).not.toHaveBeenCalled();
    });

    it('409 com o canal desconectado ou com outra conversa aberta nele', async () => {
      const desconectado = setup({ conectados: [GERENCIA] });
      expect(await erroDe(desconectado.service.reabrir(ID))).toMatchObject({
        code: 'CANAL_WHATSAPP_DESCONECTADO',
      });

      const ocupado = setup({
        abertas: [{ id: ABERTA_ID, status: 'AGUARDANDO', canalId: RECEPCAO.id }],
      });
      expect(await erroDe(ocupado.service.reabrir(ID))).toMatchObject({
        code: 'CONVERSA_CONTATO_EM_ANDAMENTO',
      });
      expect(ocupado.conversaWhatsapp.update).not.toHaveBeenCalled();
    });
  });

  describe('iniciarEmOutroCanal', () => {
    it('cria a conversa do mesmo contato no canal escolhido, sem alterar a antiga', async () => {
      const { service, conversaWhatsapp } = setup();

      const nova = await service.iniciarEmOutroCanal(ID, { canalId: GERENCIA.id });

      expect(nova.id).toBe(NOVA_ID);
      expect(conversaWhatsapp.create).toHaveBeenCalledWith({
        data: {
          contatoId: CONTATO_ID,
          canalId: GERENCIA.id,
          status: 'EM_ATENDIMENTO',
          atendenteId: USUARIO_ID,
        },
        select: { id: true },
      });
      expect(conversaWhatsapp.update).not.toHaveBeenCalled();
    });

    it('409 se não estiver finalizada, canal desconectado ou contato com conversa aberta', async () => {
      const casos = [
        [setup({ status: 'BOT' }), 'CONVERSA_NAO_FINALIZADA'],
        [setup({ conectados: [RECEPCAO] }), 'CANAL_WHATSAPP_DESCONECTADO'],
        [
          setup({ abertas: [{ id: ABERTA_ID, status: 'BOT', canalId: GERENCIA.id }] }),
          'CONVERSA_CONTATO_EM_ANDAMENTO',
        ],
      ] as const;
      for (const [{ service, conversaWhatsapp }, code] of casos) {
        const erro = await erroDe(service.iniciarEmOutroCanal(ID, { canalId: GERENCIA.id }));
        expect(erro).toMatchObject({ code });
        expect(conversaWhatsapp.create).not.toHaveBeenCalled();
      }
    });
  });

  it('sem usuário no contexto, a conversa fica sem atendente', async () => {
    const { service, conversaWhatsapp } = setup({ usuarioId: null });

    await service.reabrir(ID);
    await service.iniciarEmOutroCanal(ID, { canalId: GERENCIA.id });

    expect(conversaWhatsapp.update.mock.calls[0]![0].data.atendenteId).toBeNull();
    expect(conversaWhatsapp.create.mock.calls[0]![0].data.atendenteId).toBeNull();
  });
});

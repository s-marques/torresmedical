import type { TransactionHost } from '@nestjs-cls/transactional';
import type { RequestContextService } from '../../../common/context/request-context.service';
import { BusinessException } from '../../../common/errors/api.exception';
import type { EventPublisher } from '../../../common/messaging/event-publisher';
import type { PrismaAdapter } from '../../../common/prisma/prisma-transaction';
import type { ArquivosService } from '../../../common/storage/arquivos.service';
import type { CanaisWhatsappService } from '../../configuracoes-gestao/canais-whatsapp/canais-whatsapp.service';
import type { UsuariosLookupService } from '../../configuracoes-gestao/usuarios/usuarios.service';
import type { PacientesService } from '../pacientes/pacientes.service';
import {
  AtendimentoWhatsappService,
  COMANDO_ENVIAR_MENSAGEM,
} from './atendimento-whatsapp.service';
import type { TagsAtendimentoService } from './tags-atendimento.service';

const ID = 'c0000000-0000-4000-8000-000000000001';
const USUARIO_ID = 'a0000000-0000-4000-8000-000000000001';
const OUTRO_USUARIO_ID = 'a0000000-0000-4000-8000-000000000002';
const TAG_ID = 'f0000000-0000-4000-8000-000000000001';
const PACIENTE_ID = 'b0000000-0000-4000-8000-000000000001';
const DATA = new Date('2026-10-14T12:00:00.000Z');
const FILTRO_ACESSO = { OR: [{ usuarios: { none: {} } }] };

function conversa(parcial: Record<string, unknown> = {}) {
  return {
    id: ID,
    status: 'EM_ATENDIMENTO',
    naoLidas: 0,
    ultimaMensagemEm: null,
    atendenteId: USUARIO_ID,
    transferidaDeId: null,
    transferidaEm: null,
    observacaoBot: null,
    motivoTransferencia: null,
    aguardandoHumanoDesde: null,
    alertaSemRespostaEm: null,
    decisoesIa: [],
    anuncioOrigem: null,
    anuncioTitulo: null,
    anuncioUrl: null,
    createdAt: DATA,
    contato: {
      id: 'k1',
      nome: 'Contato',
      telefone: '5565900000001',
      pacienteId: null,
      fotoUrl: null,
    },
    canal: { id: 'n1', nome: 'Recepção' },
    tags: [],
    anuncios: [],
    _count: { anuncios: 0 },
    ...parcial,
  };
}

function setup(conversaAtual: ReturnType<typeof conversa> | null = conversa()) {
  const conversaWhatsapp = {
    findFirst: jest.fn().mockResolvedValue(conversaAtual),
    update: jest.fn().mockResolvedValue(undefined),
  };
  const mensagemWhatsapp = {
    findFirst: jest.fn().mockResolvedValue(null),
    findMany: jest.fn().mockResolvedValue([]),
    count: jest.fn().mockResolvedValue(0),
    create: jest
      .fn()
      .mockImplementation(({ data }) =>
        Promise.resolve({ id: 'm1', duracaoSegundos: null, respondeA: null, ...data }),
      ),
  };
  const conversaTag = {
    createMany: jest.fn().mockResolvedValue({ count: 1 }),
    deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
  };
  const txHost = {
    tx: { conversaWhatsapp, mensagemWhatsapp, conversaTag },
  } as unknown as TransactionHost<PrismaAdapter>;
  const pacientes = { findById: jest.fn() };
  const usuarios = {
    nomesPorIds: jest.fn().mockResolvedValue(new Map([[USUARIO_ID, 'Atendente Teste']])),
    selecionarPorId: jest.fn().mockResolvedValue({ id: OUTRO_USUARIO_ID, nome: 'Outro' }),
  };
  const tags = { findById: jest.fn().mockResolvedValue({ id: TAG_ID }) };
  const events = { publish: jest.fn().mockResolvedValue(undefined) };
  const contexto = { getUserId: jest.fn().mockReturnValue(USUARIO_ID) };
  const canais = { filtroAcesso: jest.fn().mockReturnValue(FILTRO_ACESSO) };
  const arquivos = {
    link: jest.fn().mockResolvedValue({ url: '/api/arquivos/x/conteudo', expiraEm: DATA }),
    metadadosPorIds: jest.fn().mockResolvedValue(new Map()),
  };
  const service = new AtendimentoWhatsappService(
    txHost,
    pacientes as unknown as PacientesService,
    usuarios as unknown as UsuariosLookupService,
    tags as unknown as TagsAtendimentoService,
    events as unknown as EventPublisher,
    contexto as unknown as RequestContextService,
    canais as unknown as CanaisWhatsappService,
    arquivos as unknown as ArquivosService,
  );
  return {
    service,
    conversaWhatsapp,
    mensagemWhatsapp,
    conversaTag,
    pacientes,
    usuarios,
    tags,
    events,
    arquivos,
  };
}

async function erroDe(promessa: Promise<unknown>): Promise<BusinessException> {
  const erro = await promessa.catch((e: unknown) => e);
  expect(erro).toBeInstanceOf(BusinessException);
  return erro as BusinessException;
}

describe('AtendimentoWhatsappService', () => {
  describe('detalhe', () => {
    it('traz e-mail e observações do paciente vinculado, o atendente e as tags não excluídas', async () => {
      const { service, pacientes } = setup(
        conversa({
          contato: {
            id: 'k1',
            nome: 'Contato',
            telefone: '5565900000001',
            pacienteId: PACIENTE_ID,
          },
          anuncioOrigem: 'Facebook',
          anuncioTitulo: 'Título',
          anuncioUrl: 'https://example.com',
          anuncios: [
            {
              anuncioId: '120250455763930738',
              corpo: 'Texto',
              midiaUrl: '',
              fonteConversao: 'FB_Ads',
              cliqueEm: DATA,
            },
          ],
          _count: { anuncios: 2 },
          tags: [
            { tag: { id: 't2', nome: 'Beta', cor: '#000000', deletedAt: null } },
            { tag: { id: 't1', nome: 'Alfa', cor: '#111111', deletedAt: null } },
            { tag: { id: 't3', nome: 'Antiga', cor: '#222222', deletedAt: DATA } },
          ],
        }),
      );
      pacientes.findById.mockResolvedValue({
        id: PACIENTE_ID,
        email: 'p@example.com',
        observacoes: 'Obs',
      });

      const detalhe = await service.detalhe(ID);

      expect(detalhe.contato).toMatchObject({
        email: 'p@example.com',
        observacoes: 'Obs',
        pacienteId: PACIENTE_ID,
      });
      expect(detalhe.atendente).toEqual({ id: USUARIO_ID, nome: 'Atendente Teste' });
      expect(detalhe.anuncio).toEqual({
        origem: 'Facebook',
        titulo: 'Título',
        url: 'https://example.com',
        anuncioId: '120250455763930738',
        corpo: 'Texto',
        midiaUrl: null,
        conversionSource: 'FB_Ads',
        cliqueEm: DATA,
        cliques: 2,
      });
      expect(detalhe.tags.map((t) => t.nome)).toEqual(['Alfa', 'Beta']);
    });

    it('paciente excluído equivale a "sem paciente"; outros erros continuam', async () => {
      const { service, pacientes } = setup(
        conversa({
          contato: { id: 'k1', nome: null, telefone: '5565900000001', pacienteId: PACIENTE_ID },
        }),
      );
      pacientes.findById.mockRejectedValueOnce(
        new BusinessException('NOT_FOUND', 'Paciente não encontrado', { status: 404 }),
      );

      expect((await service.detalhe(ID)).contato).toMatchObject({
        email: null,
        observacoes: null,
        pacienteId: null,
      });

      pacientes.findById.mockRejectedValueOnce(new Error('banco fora do ar'));
      await expect(service.detalhe(ID)).rejects.toThrow('banco fora do ar');
    });

    it('404 para conversa inexistente', async () => {
      const { service } = setup(null);

      expect((await erroDe(service.detalhe(ID))).getStatus()).toBe(404);
    });
  });

  describe('enviarMensagem', () => {
    it('grava como Pendente do usuário, atualiza a conversa e publica só o id', async () => {
      const { service, mensagemWhatsapp, conversaWhatsapp, events } = setup();

      const mensagem = await service.enviarMensagem(ID, { conteudo: 'Olá' });

      expect(mensagemWhatsapp.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            conversaId: ID,
            direcao: 'ENVIADA',
            autor: 'ATENDENTE',
            autorUsuarioId: USUARIO_ID,
            status: 'PENDENTE',
            tipo: 'TEXTO',
            conteudo: 'Olá',
          }),
        }),
      );
      expect(conversaWhatsapp.update).toHaveBeenCalledWith({
        where: { id: ID },
        data: { ultimaMensagemEm: expect.any(Date) },
      });
      expect(events.publish).toHaveBeenCalledWith(COMANDO_ENVIAR_MENSAGEM, { mensagemId: 'm1' });
      expect(mensagem).toMatchObject({ autorNome: 'Atendente Teste', status: 'PENDENTE' });
    });

    it('409 fora de Em Atendimento, sem gravar nem publicar', async () => {
      const { service, mensagemWhatsapp, events } = setup(conversa({ status: 'AGUARDANDO' }));

      const erro = await erroDe(service.enviarMensagem(ID, { conteudo: 'Olá' }));

      expect(erro.getStatus()).toBe(409);
      expect(mensagemWhatsapp.create).not.toHaveBeenCalled();
      expect(events.publish).not.toHaveBeenCalled();
    });
  });

  describe('assumir, encerrar e transferir', () => {
    it('assumir: só Aguardando, com o usuário do contexto como atendente', async () => {
      const { service, conversaWhatsapp } = setup(
        conversa({ status: 'AGUARDANDO', atendenteId: null }),
      );

      await service.assumir(ID);

      expect(conversaWhatsapp.update).toHaveBeenCalledWith({
        where: { id: ID },
        data: {
          status: 'EM_ATENDIMENTO',
          atendenteId: USUARIO_ID,
          aguardandoHumanoDesde: null,
          alertaSemRespostaEm: null,
        },
      });
      const outra = setup();
      expect((await erroDe(outra.service.assumir(ID))).getStatus()).toBe(409);
    });

    it('encerrar: Aguardando ou Em Atendimento, e zera a espera da recepção', async () => {
      const dados = {
        status: 'FINALIZADA',
        aguardandoHumanoDesde: null,
        alertaSemRespostaEm: null,
      };
      for (const status of ['EM_ATENDIMENTO', 'AGUARDANDO']) {
        const { service, conversaWhatsapp } = setup(conversa({ status }));
        await service.encerrar(ID);
        expect(conversaWhatsapp.update).toHaveBeenCalledWith({ where: { id: ID }, data: dados });
      }
      for (const status of ['FINALIZADA', 'BOT']) {
        const outra = setup(conversa({ status }));
        expect((await erroDe(outra.service.encerrar(ID))).getStatus()).toBe(409);
      }
    });

    it('devolver à IA: volta para o bot, sem atendente, com aviso do sistema no histórico', async () => {
      for (const status of ['EM_ATENDIMENTO', 'AGUARDANDO']) {
        const { service, conversaWhatsapp, mensagemWhatsapp } = setup(conversa({ status }));

        await service.devolverParaIa(ID);

        expect(conversaWhatsapp.update).toHaveBeenCalledWith({
          where: { id: ID },
          data: {
            status: 'BOT',
            atendenteId: null,
            aguardandoHumanoDesde: null,
            alertaSemRespostaEm: null,
          },
        });
        expect(mensagemWhatsapp.create).toHaveBeenCalledWith({
          data: expect.objectContaining({
            conversaId: ID,
            autor: 'SISTEMA',
            conteudo: 'Conversa devolvida ao assistente virtual.',
          }),
        });
      }
      for (const status of ['BOT', 'FINALIZADA']) {
        const outra = setup(conversa({ status }));
        expect((await erroDe(outra.service.devolverParaIa(ID))).getStatus()).toBe(409);
        expect(outra.mensagemWhatsapp.create).not.toHaveBeenCalled();
      }
    });

    it('detalhe: motivo, intenção e dados coletados pela IA, e o alerta de sem resposta', async () => {
      const desde = new Date('2026-10-14T11:00:00.000Z');
      const { service } = setup(
        conversa({
          status: 'AGUARDANDO',
          atendenteId: null,
          motivoTransferencia: 'PEDIDO_DE_AGENDA',
          aguardandoHumanoDesde: desde,
          alertaSemRespostaEm: DATA,
          observacaoBot: 'Resumo',
          decisoesIa: [
            { intencao: 'AGENDAR', profissionalDesejado: 'Dra. Fictícia', servico: 'Consulta' },
          ],
        }),
      );

      const detalhe = await service.detalhe(ID);

      expect(detalhe.semResposta).toBe(true);
      expect(detalhe.observacaoBot).toBe('Resumo');
      expect(detalhe.transferenciaIa).toEqual({
        motivo: 'PEDIDO_DE_AGENDA',
        intencao: 'AGENDAR',
        profissionalDesejado: 'Dra. Fictícia',
        servico: 'Consulta',
        aguardandoDesde: desde.toISOString(),
      });
      // Sem alerta, ou já devolvida ao bot, nada disso aparece.
      const semAlerta = setup(
        conversa({
          status: 'AGUARDANDO',
          alertaSemRespostaEm: null,
          motivoTransferencia: 'RISCO_CLINICO',
        }),
      );
      expect((await semAlerta.service.detalhe(ID)).semResposta).toBe(false);
      const noBot = setup(conversa({ status: 'BOT', motivoTransferencia: 'RISCO_CLINICO' }));
      expect((await noBot.service.detalhe(ID)).transferenciaIa).toBeNull();
    });

    it('transferir: só Em Atendimento, para outro usuário ativo', async () => {
      const { service, conversaWhatsapp, usuarios } = setup();

      await service.transferir(ID, { usuarioId: OUTRO_USUARIO_ID });

      expect(usuarios.selecionarPorId).toHaveBeenCalledWith(OUTRO_USUARIO_ID);
      expect(conversaWhatsapp.update).toHaveBeenCalledWith({
        where: { id: ID },
        data: {
          atendenteId: OUTRO_USUARIO_ID,
          transferidaDeId: USUARIO_ID,
          transferidaEm: expect.any(Date),
        },
      });
      const mesmo = setup();
      mesmo.usuarios.selecionarPorId.mockResolvedValue({ id: USUARIO_ID, nome: 'Atendente Teste' });
      expect(
        (await erroDe(mesmo.service.transferir(ID, { usuarioId: USUARIO_ID }))).getStatus(),
      ).toBe(409);
      const aguardando = setup(conversa({ status: 'AGUARDANDO' }));
      expect(
        (
          await erroDe(aguardando.service.transferir(ID, { usuarioId: OUTRO_USUARIO_ID }))
        ).getStatus(),
      ).toBe(409);
    });
  });

  describe('histórico do legado', () => {
    it('detalhe traz foto, observação do bot, transferência e quem aplicou a tag', async () => {
      const { service, usuarios } = setup(
        conversa({
          contato: {
            id: 'k1',
            nome: 'Contato',
            telefone: '5565900000001',
            pacienteId: null,
            fotoUrl: 'https://example.com/foto.jpg',
          },
          transferidaDeId: OUTRO_USUARIO_ID,
          transferidaEm: DATA,
          observacaoBot: 'Quer remarcar',
          tags: [
            {
              aplicadaPorId: OUTRO_USUARIO_ID,
              tag: { id: 't1', nome: 'Alfa', cor: '#111111', deletedAt: null },
            },
            {
              aplicadaPorId: null,
              tag: { id: 't2', nome: 'Beta', cor: '#000000', deletedAt: null },
            },
          ],
        }),
      );
      usuarios.nomesPorIds.mockResolvedValue(
        new Map([
          [USUARIO_ID, 'Atendente Teste'],
          [OUTRO_USUARIO_ID, 'Outro'],
        ]),
      );

      const detalhe = await service.detalhe(ID);

      expect(detalhe.contato.fotoUrl).toBe('https://example.com/foto.jpg');
      expect(detalhe.observacaoBot).toBe('Quer remarcar');
      expect(detalhe.transferencia).toEqual({ de: 'Outro', em: DATA });
      expect(detalhe.tags.map((t) => t.aplicadaPor)).toEqual(['Outro', null]);
    });

    it('detalhe sem transferência devolve null', async () => {
      const { service } = setup();
      expect((await service.detalhe(ID)).transferencia).toBeNull();
    });

    it('mensagens traz mídia, id externo, edição, exclusão e o tipo da citação', async () => {
      const { service, mensagemWhatsapp, arquivos } = setup();
      const base = {
        autor: 'CLIENTE',
        autorUsuarioId: null,
        status: 'ENTREGUE',
        tipo: 'IMAGEM',
        conteudo: '',
        duracaoSegundos: null,
        enviadaEm: DATA,
        idExterno: 'wamid.1',
        arquivoId: 'ar1',
        midiaIndisponivel: false,
        editadaEm: null,
        apagadaEm: null,
        conteudoOriginal: null,
        respondeA: null,
      };
      mensagemWhatsapp.findMany.mockResolvedValue([
        base,
        {
          ...base,
          id: 'm2',
          tipo: 'TEXTO',
          arquivoId: null,
          idExterno: null,
          conteudo: '[Mensagem apagada]',
          apagadaEm: DATA,
          conteudoOriginal: 'texto antigo',
          editadaEm: DATA,
          respondeA: {
            autor: 'ASSISTENTE_VIRTUAL',
            autorUsuarioId: null,
            tipo: 'INTERATIVA',
            conteudo: 'Menu',
          },
        },
        { ...base, id: 'm3', arquivoId: null, midiaIndisponivel: true },
      ]);
      arquivos.metadadosPorIds.mockResolvedValue(
        new Map([['ar1', { id: 'ar1', nomeOriginal: 'foto.jpg', contentType: 'image/jpeg' }]]),
      );

      const pagina = await service.mensagens(ID, {
        page: 1,
        pageSize: 10,
        sort: { field: 'enviadaEm', direction: 'desc' },
      } as never);

      expect(arquivos.metadadosPorIds).toHaveBeenCalledWith(['ar1']);
      const [comMidia, apagada, indisponivel] = pagina.data;
      expect(comMidia).toMatchObject({
        idExterno: 'wamid.1',
        midia: { nome: 'foto.jpg', contentType: 'image/jpeg' },
        midiaIndisponivel: false,
      });
      expect(apagada).toMatchObject({
        midia: null,
        apagadaEm: DATA,
        conteudoOriginal: 'texto antigo',
        editadaEm: DATA,
        citacao: { autor: 'ASSISTENTE_VIRTUAL', tipo: 'INTERATIVA', conteudo: 'Menu' },
      });
      expect(indisponivel).toMatchObject({ midia: null, midiaIndisponivel: true });
    });

    it('linkMidia: gera o link da mídia da própria conversa e 404 sem arquivo', async () => {
      const { service, mensagemWhatsapp, arquivos } = setup();
      mensagemWhatsapp.findFirst.mockResolvedValueOnce({ arquivoId: 'ar1' });

      await service.linkMidia(ID, 'm1');

      expect(mensagemWhatsapp.findFirst).toHaveBeenCalledWith({
        where: { id: 'm1', conversaId: ID, arquivoId: { not: null } },
        select: { arquivoId: true },
      });
      expect(arquivos.link).toHaveBeenCalledWith('ar1');
      expect((await erroDe(service.linkMidia(ID, 'm2'))).getStatus()).toBe(404);
      expect(arquivos.link).toHaveBeenCalledTimes(1);
    });
  });

  describe('tags', () => {
    it('aplicar ignora duplicata e valida a tag; remover apaga só o par', async () => {
      const { service, conversaTag, tags } = setup();

      await service.aplicarTag(ID, TAG_ID);
      await service.removerTag(ID, TAG_ID);

      expect(tags.findById).toHaveBeenCalledWith(TAG_ID);
      expect(conversaTag.createMany).toHaveBeenCalledWith({
        data: [{ conversaId: ID, tagId: TAG_ID, aplicadaPorId: USUARIO_ID }],
        skipDuplicates: true,
      });
      expect(conversaTag.deleteMany).toHaveBeenCalledWith({
        where: { conversaId: ID, tagId: TAG_ID },
      });
    });
  });
});

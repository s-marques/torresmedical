import type { TransactionHost } from '@nestjs-cls/transactional';
import { Logger } from '@nestjs/common';
import type { AuditService } from '../../../common/audit/audit.service';
import { BusinessException } from '../../../common/errors/api.exception';
import { createEnvelope } from '../../../common/messaging/message-envelope';
import type { PrismaAdapter } from '../../../common/prisma/prisma-transaction';
import type { ConexaoCanalWhatsappService } from '../../configuracoes-gestao/conexao-whatsapp/conexao-canal-whatsapp.service';
import { EnviarMensagemWhatsappConsumer } from './enviar-mensagem-whatsapp.consumer';
import { EnvioWhatsappService, idExternoDaMensagem } from './envio-whatsapp.service';
import { ReceberEventoWhatsappConsumer } from './receber-evento-whatsapp.consumer';
import type { RecebimentoWhatsappService } from './recebimento-whatsapp.service';

const MSG = '7d1c6a8e-1f2b-4c3d-9e8f-0a1b2c3d4e5f';
const TELEFONE = '5565988887777';

function pendente(dados: Record<string, unknown> = {}) {
  return {
    id: MSG,
    direcao: 'ENVIADA',
    status: 'PENDENTE',
    conteudo: 'Seu horário está confirmado',
    idExterno: null,
    conversa: { canalId: 'canal-1', contato: { id: 'contato-1', telefone: TELEFONE } },
    ...dados,
  };
}

function setup(mensagem: Record<string, unknown> | null = pendente()) {
  const mensagemWhatsapp = {
    findUnique: jest.fn().mockResolvedValue(mensagem),
    update: jest.fn().mockResolvedValue(undefined),
  };
  const contatoWhatsapp = {
    findUnique: jest.fn().mockResolvedValue(null),
    update: jest.fn().mockResolvedValue(undefined),
  };
  const txHost = {
    tx: { mensagemWhatsapp, contatoWhatsapp },
  } as unknown as TransactionHost<PrismaAdapter>;
  const conexao = { enviarTexto: jest.fn().mockResolvedValue('3EB0PROV') };
  const audit = { record: jest.fn().mockResolvedValue(undefined) };
  const service = new EnvioWhatsappService(
    txHost,
    conexao as unknown as ConexaoCanalWhatsappService,
    audit as unknown as AuditService,
  );
  return { service, mensagemWhatsapp, contatoWhatsapp, conexao, audit };
}

describe('EnvioWhatsappService', () => {
  let logWarn: jest.SpyInstance;
  beforeEach(() => {
    logWarn = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
  });
  afterEach(() => jest.restoreAllMocks());

  it('envia pelo canal da conversa e marca como enviada, com o id do provedor', async () => {
    const { service, conexao, mensagemWhatsapp, audit } = setup();

    await expect(service.enviar(MSG)).resolves.toBe('ENVIADA');

    expect(conexao.enviarTexto).toHaveBeenCalledWith('canal-1', {
      telefone: TELEFONE,
      texto: 'Seu horário está confirmado',
      idExterno: idExternoDaMensagem(MSG),
    });
    expect(mensagemWhatsapp.update).toHaveBeenCalledWith({
      where: { id: MSG },
      data: { status: 'ENVIADA', idExterno: '3EB0PROV' },
    });
    expect(audit.record).toHaveBeenCalledWith({
      action: 'UPDATE',
      entity: 'MensagemWhatsapp',
      entityId: MSG,
      before: { status: 'PENDENTE', idExterno: null },
      after: { status: 'ENVIADA', idExterno: '3EB0PROV' },
    });
  });

  it('id no formato do whatsmeow, o mesmo em todas as tentativas', () => {
    expect(idExternoDaMensagem(MSG)).toMatch(/^3EB0[0-9A-F]{18}$/);
    expect(idExternoDaMensagem(MSG)).toBe(idExternoDaMensagem(MSG));
    expect(idExternoDaMensagem('outra')).not.toBe(idExternoDaMensagem(MSG));
  });

  it('já enviada, recebida ou inexistente: não envia de novo', async () => {
    for (const mensagem of [
      pendente({ status: 'ENVIADA' }),
      pendente({ direcao: 'RECEBIDA' }),
      null,
    ]) {
      const { service, conexao } = setup(mensagem);
      await expect(service.enviar(MSG)).resolves.toBe('IGNORADA');
      expect(conexao.enviarTexto).not.toHaveBeenCalled();
    }
  });

  it('canal desconectado ou recusa do provedor: falha na hora, log só com ids', async () => {
    const { service, conexao, mensagemWhatsapp } = setup();
    conexao.enviarTexto.mockRejectedValueOnce(
      new BusinessException('CANAL_WHATSAPP_DESCONECTADO', 'O canal não está conectado.'),
    );

    await expect(service.enviar(MSG)).resolves.toBe('FALHA');

    expect(mensagemWhatsapp.update).toHaveBeenCalledWith({
      where: { id: MSG },
      data: { status: 'FALHA', idExterno: null },
    });
    const logado = JSON.stringify(logWarn.mock.calls);
    expect(logado).toContain('CANAL_WHATSAPP_DESCONECTADO');
    expect(logado).not.toContain(TELEFONE);
    expect(logado).not.toContain('confirmado');
  });

  describe('número com e sem o 9º dígito (#384)', () => {
    const SEM_NONO = '556588887777';
    const recusou = () => new BusinessException('WHATSAPP_PROVEDOR_RECUSOU', 'recusou');

    it('recusa no número do contato: envia pela outra forma e grava no contato', async () => {
      const { service, conexao, contatoWhatsapp, mensagemWhatsapp, audit } = setup();
      conexao.enviarTexto.mockRejectedValueOnce(recusou());

      await expect(service.enviar(MSG)).resolves.toBe('ENVIADA');

      expect(conexao.enviarTexto.mock.calls.map(([, envio]) => envio.telefone)).toEqual([
        TELEFONE,
        SEM_NONO,
      ]);
      expect(conexao.enviarTexto.mock.calls[1]![1].idExterno).toBe(idExternoDaMensagem(MSG));
      expect(contatoWhatsapp.update).toHaveBeenCalledWith({
        where: { id: 'contato-1' },
        data: { telefone: SEM_NONO },
      });
      expect(audit.record).toHaveBeenCalledWith({
        action: 'UPDATE',
        entity: 'ContatoWhatsapp',
        entityId: 'contato-1',
        before: { nonoDigito: true },
        after: { nonoDigito: false },
        userId: 'system',
      });
      expect(mensagemWhatsapp.update).toHaveBeenCalledWith({
        where: { id: MSG },
        data: { status: 'ENVIADA', idExterno: '3EB0PROV' },
      });
    });

    it('a outra forma já é de outro contato: envia sem alterar o telefone', async () => {
      const { service, conexao, contatoWhatsapp } = setup();
      conexao.enviarTexto.mockRejectedValueOnce(recusou());
      contatoWhatsapp.findUnique.mockResolvedValueOnce({ id: 'outro' });

      await expect(service.enviar(MSG)).resolves.toBe('ENVIADA');

      expect(contatoWhatsapp.update).not.toHaveBeenCalled();
    });

    it('recusa nas duas formas: falha com a recusa, sem alterar o contato', async () => {
      const { service, conexao, contatoWhatsapp, mensagemWhatsapp } = setup();
      conexao.enviarTexto.mockRejectedValue(recusou());

      await expect(service.enviar(MSG)).resolves.toBe('FALHA');

      expect(conexao.enviarTexto).toHaveBeenCalledTimes(2);
      expect(contatoWhatsapp.update).not.toHaveBeenCalled();
      expect(mensagemWhatsapp.update).toHaveBeenCalledWith({
        where: { id: MSG },
        data: { status: 'FALHA', idExterno: null },
      });
      expect(JSON.stringify(logWarn.mock.calls)).toContain('WHATSAPP_PROVEDOR_RECUSOU');
    });

    it('número sem outra forma (fixo ou exterior): não tenta de novo', async () => {
      const { service, conexao } = setup(
        pendente({
          conversa: { canalId: 'canal-1', contato: { id: 'c', telefone: '14155550000' } },
        }),
      );
      conexao.enviarTexto.mockRejectedValue(recusou());

      await expect(service.enviar(MSG)).resolves.toBe('FALHA');

      expect(conexao.enviarTexto).toHaveBeenCalledTimes(1);
    });

    it('outra recusa (canal desconectado) não tenta a outra forma', async () => {
      const { service, conexao } = setup();
      conexao.enviarTexto.mockRejectedValue(
        new BusinessException('CANAL_WHATSAPP_DESCONECTADO', 'desconectado'),
      );

      await expect(service.enviar(MSG)).resolves.toBe('FALHA');

      expect(conexao.enviarTexto).toHaveBeenCalledTimes(1);
    });

    it('provedor sem resposta na outra forma: lança para a fila tentar de novo', async () => {
      const { service, conexao, mensagemWhatsapp } = setup();
      conexao.enviarTexto
        .mockRejectedValueOnce(recusou())
        .mockRejectedValueOnce(new BusinessException('WHATSAPP_PROVEDOR_INDISPONIVEL', 'fora'));

      await expect(service.enviar(MSG)).rejects.toMatchObject({
        code: 'WHATSAPP_PROVEDOR_INDISPONIVEL',
      });
      expect(mensagemWhatsapp.update).not.toHaveBeenCalled();
    });
  });

  it('mensagem vazia: falha sem chamar o provedor', async () => {
    const { service, conexao } = setup(pendente({ conteudo: '  ' }));

    await expect(service.enviar(MSG)).resolves.toBe('FALHA');

    expect(conexao.enviarTexto).not.toHaveBeenCalled();
  });

  it('provedor sem resposta ou erro inesperado: lança para a fila tentar de novo', async () => {
    const indisponivel = setup();
    indisponivel.conexao.enviarTexto.mockRejectedValueOnce(
      new BusinessException('WHATSAPP_PROVEDOR_INDISPONIVEL', 'fora'),
    );
    await expect(indisponivel.service.enviar(MSG)).rejects.toMatchObject({
      code: 'WHATSAPP_PROVEDOR_INDISPONIVEL',
    });
    expect(indisponivel.mensagemWhatsapp.update).not.toHaveBeenCalled();

    const inesperado = setup();
    inesperado.conexao.enviarTexto.mockRejectedValueOnce(new Error('banco fora'));
    await expect(inesperado.service.enviar(MSG)).rejects.toThrow('banco fora');
  });

  it('marcarFalha (tentativas esgotadas): só a mensagem ainda pendente', async () => {
    const pend = setup();
    await pend.service.marcarFalha(MSG);
    expect(pend.mensagemWhatsapp.update).toHaveBeenCalledWith({
      where: { id: MSG },
      data: { status: 'FALHA', idExterno: null },
    });

    const enviada = setup(pendente({ status: 'ENVIADA' }));
    await enviada.service.marcarFalha(MSG);
    expect(enviada.mensagemWhatsapp.update).not.toHaveBeenCalled();
  });
});

describe('consumidores do WhatsApp', () => {
  it('enviar-mensagem: envia e, na DLQ, marca a falha', async () => {
    const envio = { enviar: jest.fn(), marcarFalha: jest.fn() };
    const consumidor = new EnviarMensagemWhatsappConsumer(envio as unknown as EnvioWhatsappService);
    const envelope = createEnvelope(
      'comercial.whatsapp.enviar-mensagem',
      { mensagemId: MSG },
      { userId: 'system' },
    );

    await consumidor.handle(envelope);
    await consumidor.onDeadLetter(envelope);

    expect(envio.enviar).toHaveBeenCalledWith(MSG);
    expect(envio.marcarFalha).toHaveBeenCalledWith(MSG);
  });

  it('receber-evento: processa o evento da caixa de entrada', async () => {
    const recebimento = { processar: jest.fn() };
    const consumidor = new ReceberEventoWhatsappConsumer(
      recebimento as unknown as RecebimentoWhatsappService,
    );

    await consumidor.handle(
      createEnvelope(
        'configuracoes-gestao.evento-whatsapp.recebido',
        { eventoId: MSG },
        { userId: 'system' },
      ),
    );

    expect(recebimento.processar).toHaveBeenCalledWith(MSG);
  });
});

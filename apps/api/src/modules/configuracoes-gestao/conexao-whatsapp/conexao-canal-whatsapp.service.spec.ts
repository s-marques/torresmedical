import type { TransactionHost } from '@nestjs-cls/transactional';
import type { AuditService } from '../../../common/audit/audit.service';
import { SegredosService } from '../../../common/crypto/segredos.service';
import type { PrismaAdapter } from '../../../common/prisma/prisma-transaction';
import type { IntegracoesWhatsappService } from '../integracoes-whatsapp/integracoes-whatsapp.service';
import { ConexaoCanalWhatsappService } from './conexao-canal-whatsapp.service';
import type { EventosWhatsappRecebidosService } from './eventos-whatsapp-recebidos.service';
import type { ClienteProvedorWhatsapp } from './provedores/cliente-provedor';
import { DinastiApiCliente } from './provedores/dinasti-api.cliente';
import { EvolutionGoCliente } from './provedores/evolution-go.cliente';

jest.mock('@nestjs-cls/transactional', () => ({
  ...jest.requireActual('@nestjs-cls/transactional'),
  Transactional: () => () => undefined,
}));

const ID = '0b9c1f7e-1a2b-4c3d-8e9f-0a1b2c3d4e5f';
const QR = 'data:image/png;base64,iVBORw0KGgo=';
const SEGREDO = 'a'.repeat(64);
const segredos = new SegredosService({ SECRETS_ENCRYPTION_KEY: 'k'.repeat(32) });

function canal(dados: Record<string, unknown> = {}) {
  return {
    id: ID,
    nome: 'Recepção',
    numero: '5565999990000',
    tipo: 'DINASTI_API',
    status: 'DESCONECTADO',
    profissionalId: null,
    instanciaId: null,
    instanciaToken: null,
    webhookToken: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    deletedAt: null,
    ...dados,
  };
}

function conectado(dados: Record<string, unknown> = {}) {
  return canal({
    instanciaId: 'inst-1',
    instanciaToken: segredos.cifrar('token-instancia'),
    webhookToken: segredos.cifrar(SEGREDO),
    ...dados,
  });
}

function clienteFalso(): jest.Mocked<ClienteProvedorWhatsapp> {
  return {
    criarInstancia: jest.fn().mockResolvedValue('inst-1'),
    conectar: jest.fn().mockResolvedValue(undefined),
    qrCode: jest.fn().mockResolvedValue(QR),
    estado: jest.fn().mockResolvedValue({ logado: false, numero: null }),
    desvincular: jest.fn().mockResolvedValue(undefined),
    excluirInstancia: jest.fn().mockResolvedValue(undefined),
    enviarTexto: jest.fn().mockResolvedValue('3EB0ABC'),
    assinarEventos: jest.fn().mockResolvedValue(undefined),
  };
}

class ServiceTeste extends ConexaoCanalWhatsappService {
  tipoCriado: string | null = null;
  constructor(
    ...args: [...ConstructorParameters<typeof ConexaoCanalWhatsappService>, ClienteProvedorWhatsapp]
  ) {
    super(args[0], args[1], args[2], args[3], args[4]);
    this.fake = args[5];
  }
  private readonly fake: ClienteProvedorWhatsapp;
  protected override criarCliente(tipo: 'DINASTI_API' | 'EVOLUTION_GO') {
    this.tipoCriado = tipo;
    return this.fake;
  }
}

function setup(registro: ReturnType<typeof canal> | null = canal(), integracao = true) {
  const canalWhatsapp = {
    findFirst: jest.fn().mockResolvedValue(registro),
    findMany: jest.fn().mockResolvedValue(registro ? [registro] : []),
    update: jest.fn().mockImplementation(({ data }) => Promise.resolve({ ...registro, ...data })),
  };
  const txHost = { tx: { canalWhatsapp } } as unknown as TransactionHost<PrismaAdapter>;
  const integracoes = {
    conexao: jest
      .fn()
      .mockResolvedValue(integracao ? { baseUrl: 'http://gw', token: 'admin' } : null),
  };
  const audit = { record: jest.fn().mockResolvedValue(undefined) };
  const recebidos = { registrar: jest.fn().mockResolvedValue('evento-1') };
  const cliente = clienteFalso();
  const service = new ServiceTeste(
    txHost,
    integracoes as unknown as IntegracoesWhatsappService,
    segredos,
    audit as unknown as AuditService,
    recebidos as unknown as EventosWhatsappRecebidosService,
    cliente,
  );
  return { service, canalWhatsapp, audit, cliente, integracoes, recebidos };
}

describe('ConexaoCanalWhatsappService', () => {
  const env = process.env.WHATSAPP_WEBHOOK_BASE_URL;
  afterEach(() => {
    process.env.WHATSAPP_WEBHOOK_BASE_URL = env;
  });

  describe('conectar', () => {
    it('cria a instância com token e webhook gerados, conecta e devolve o QR Code', async () => {
      process.env.WHATSAPP_WEBHOOK_BASE_URL = 'http://api:3000/';
      const { service, cliente, canalWhatsapp, audit } = setup();

      const conexao = await service.conectar(ID);

      expect(conexao).toEqual({ status: 'AGUARDANDO_QR', qrCode: QR, numeroDiferente: false });
      const { nome, token, webhookUrl } = cliente.criarInstancia.mock.calls[0]![0];
      expect(nome).toBe(`torres-${ID}`);
      expect(token).toMatch(/^[0-9a-f]{64}$/);
      expect(webhookUrl).toMatch(
        new RegExp(
          `^http://api:3000/api/configuracoes-gestao/canais-whatsapp/${ID}/webhook/[0-9a-f]{64}$`,
        ),
      );
      expect(cliente.conectar).toHaveBeenCalledWith(token, webhookUrl);
      // Tokens gravados cifrados.
      const gravado = canalWhatsapp.update.mock.calls[0]![0].data;
      expect(gravado.instanciaId).toBe('inst-1');
      expect(segredos.decifrar(gravado.instanciaToken)).toBe(token);
      expect(webhookUrl).toContain(segredos.decifrar(gravado.webhookToken));
      // Auditoria sem tokens.
      expect(JSON.stringify(audit.record.mock.calls)).not.toContain(token);
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({
          before: { status: 'DESCONECTADO' },
          after: { status: 'AGUARDANDO_QR' },
        }),
      );
    });

    it('sem WHATSAPP_WEBHOOK_BASE_URL a instância fica sem webhook', async () => {
      delete process.env.WHATSAPP_WEBHOOK_BASE_URL;
      const { service, cliente } = setup();

      await service.conectar(ID);

      expect(cliente.criarInstancia.mock.calls[0]![0].webhookUrl).toBeNull();
    });

    it('reaproveita a instância existente', async () => {
      const { service, cliente } = setup(conectado());

      await service.conectar(ID);

      expect(cliente.criarInstancia).not.toHaveBeenCalled();
      expect(cliente.conectar).toHaveBeenCalledWith('token-instancia', expect.anything());
    });

    it('credenciais ilegíveis: cria outra instância', async () => {
      const { service, cliente } = setup(conectado({ instanciaToken: 'x' }));

      await service.conectar(ID);

      expect(cliente.criarInstancia).toHaveBeenCalled();
    });

    it('usa o cliente do provedor do canal', async () => {
      const { service } = setup(canal({ tipo: 'EVOLUTION_GO' }));

      await service.conectar(ID);

      expect(service.tipoCriado).toBe('EVOLUTION_GO');
    });

    it('sem integração configurada: 422 apontando para Minha Empresa', async () => {
      const { service } = setup(canal(), false);

      await expect(service.conectar(ID)).rejects.toMatchObject({
        code: 'CANAL_WHATSAPP_SEM_INTEGRACAO',
        message: 'Configure a conexão do DinastiAPI em Minha Empresa › Integrações.',
      });
    });

    it('Cloud API não conecta por QR Code', async () => {
      const { service } = setup(canal({ tipo: 'CLOUD_API' }));

      await expect(service.conectar(ID)).rejects.toMatchObject({
        code: 'CANAL_WHATSAPP_SEM_QR_CODE',
      });
    });

    it('canal inexistente: 404', async () => {
      const { service } = setup(null);

      await expect(service.conectar(ID)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    });
  });

  describe('consultar', () => {
    it('sem instância: devolve o status gravado, sem chamar o provedor', async () => {
      const { service, integracoes } = setup(canal({ status: 'DESCONECTADO' }));

      expect(await service.consultar(ID)).toEqual({
        status: 'DESCONECTADO',
        qrCode: null,
        numeroDiferente: false,
      });
      expect(integracoes.conexao).not.toHaveBeenCalled();
    });

    it('celular leu com o número do canal (sem o 9º dígito): conectado', async () => {
      const { service, cliente, canalWhatsapp } = setup(conectado({ status: 'AGUARDANDO_QR' }));
      cliente.estado.mockResolvedValueOnce({ logado: true, numero: '556599990000' });

      expect(await service.consultar(ID)).toEqual({
        status: 'CONECTADO',
        qrCode: null,
        numeroDiferente: false,
      });
      expect(canalWhatsapp.update).toHaveBeenCalledWith({
        where: { id: ID },
        data: { status: 'CONECTADO' },
      });
      expect(cliente.desvincular).not.toHaveBeenCalled();
    });

    it('QR lido por outro número: desvincula e avisa', async () => {
      const { service, cliente } = setup(conectado({ status: 'AGUARDANDO_QR' }));
      cliente.estado.mockResolvedValueOnce({ logado: true, numero: '5511988887777' });

      expect(await service.consultar(ID)).toEqual({
        status: 'DESCONECTADO',
        qrCode: null,
        numeroDiferente: true,
      });
      expect(cliente.desvincular).toHaveBeenCalledWith('token-instancia');
    });

    it('provedor sem o número: aceita (não há como conferir)', async () => {
      const { service, cliente } = setup(conectado({ status: 'AGUARDANDO_QR' }));
      cliente.estado.mockResolvedValueOnce({ logado: true, numero: null });

      expect((await service.consultar(ID)).status).toBe('CONECTADO');
    });

    it('conectado que caiu (sem QR): desconectado', async () => {
      const { service, cliente } = setup(conectado({ status: 'CONECTADO' }));
      cliente.qrCode.mockResolvedValueOnce(null);

      expect(await service.consultar(ID)).toEqual({
        status: 'DESCONECTADO',
        qrCode: null,
        numeroDiferente: false,
      });
    });

    it('status igual ao gravado: não grava nem audita', async () => {
      const { service, canalWhatsapp, audit } = setup(conectado({ status: 'AGUARDANDO_QR' }));

      await service.consultar(ID);

      expect(canalWhatsapp.update).not.toHaveBeenCalled();
      expect(audit.record).not.toHaveBeenCalled();
    });
  });

  it('desconectar: desvincula no provedor e grava desconectado', async () => {
    const { service, cliente, audit } = setup(conectado({ status: 'CONECTADO' }));

    expect(await service.desconectar(ID)).toEqual({
      status: 'DESCONECTADO',
      qrCode: null,
      numeroDiferente: false,
    });
    expect(cliente.desvincular).toHaveBeenCalledWith('token-instancia');
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        before: { status: 'CONECTADO' },
        after: { status: 'DESCONECTADO' },
      }),
    );
  });

  describe('removerInstancia', () => {
    it('exclui a instância no provedor', async () => {
      const { service, cliente } = setup();

      await service.removerInstancia(conectado() as never);

      expect(cliente.excluirInstancia).toHaveBeenCalledWith('inst-1');
    });

    it('falha no provedor não impede a exclusão do canal', async () => {
      const { service, cliente } = setup();
      cliente.excluirInstancia.mockRejectedValueOnce(new Error('fora do ar'));

      await expect(service.removerInstancia(conectado() as never)).resolves.toBeUndefined();
    });

    it('sem instância ou sem integração: nada a fazer', async () => {
      const { service, cliente } = setup(canal(), false);

      await service.removerInstancia(canal() as never);
      await service.removerInstancia(conectado() as never);

      expect(cliente.excluirInstancia).not.toHaveBeenCalled();
    });
  });

  describe('webhook', () => {
    it('segredo errado ou canal sem instância: 404', async () => {
      await expect(
        setup(conectado()).service.webhook(ID, 'b'.repeat(64), {}),
      ).rejects.toMatchObject({ code: 'NOT_FOUND' });
      await expect(setup(canal()).service.webhook(ID, SEGREDO, {})).rejects.toMatchObject({
        code: 'NOT_FOUND',
      });
    });

    it('LoggedOut (DinastiAPI): desconectado, auditado como system', async () => {
      const { service, audit } = setup(conectado({ status: 'CONECTADO' }));

      await service.webhook(ID, SEGREDO, { eventType: 'LoggedOut', data: {} });

      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({ after: { status: 'DESCONECTADO' }, userId: 'system' }),
      );
    });

    it('QRCode (Evolution Go): aguardando QR, mas não derruba um canal conectado', async () => {
      const aguardando = setup(conectado({ status: 'DESCONECTADO' }));
      await aguardando.service.webhook(ID, SEGREDO, { event: 'QRCode' });
      expect(aguardando.audit.record).toHaveBeenCalledWith(
        expect.objectContaining({ after: { status: 'AGUARDANDO_QR' } }),
      );

      const ligado = setup(conectado({ status: 'CONECTADO' }));
      await ligado.service.webhook(ID, SEGREDO, { event: 'QRCode' });
      expect(ligado.audit.record).not.toHaveBeenCalled();
    });

    it('Connected: confere o número no provedor antes de conectar', async () => {
      const { service, cliente, audit } = setup(conectado({ status: 'AGUARDANDO_QR' }));
      cliente.estado.mockResolvedValueOnce({ logado: true, numero: '5565999990000' });

      await service.webhook(ID, SEGREDO, { event: 'Connected' });

      expect(cliente.estado).toHaveBeenCalledWith('token-instancia', 'inst-1');
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({ after: { status: 'CONECTADO' }, userId: 'system' }),
      );
    });

    it('mensagem de texto (DinastiAPI): vai para a caixa de entrada, convertida', async () => {
      const { service, recebidos, audit } = setup(conectado({ status: 'CONECTADO' }));

      await service.webhook(ID, SEGREDO, {
        eventType: 'Message',
        data: {
          type: 'Message',
          event: {
            Info: {
              ID: '3EB0AAA',
              Chat: '5565988887777@s.whatsapp.net',
              Sender: '5565988887777@s.whatsapp.net',
              IsFromMe: false,
              IsGroup: false,
              PushName: 'Contato',
              Timestamp: '2026-12-15T12:00:00Z',
            },
            Message: { conversation: 'Oi' },
          },
        },
      });

      expect(recebidos.registrar).toHaveBeenCalledWith(
        ID,
        expect.objectContaining({
          tipo: 'MENSAGEM',
          idExterno: '3EB0AAA',
          telefone: '5565988887777',
          conteudo: 'Oi',
          deMim: false,
        }),
      );
      expect(audit.record).not.toHaveBeenCalled();
    });

    it('confirmação de leitura (Evolution Go): vai para a caixa de entrada', async () => {
      const { service, recebidos } = setup(
        conectado({ status: 'CONECTADO', tipo: 'EVOLUTION_GO' }),
      );

      await service.webhook(ID, SEGREDO, {
        event: 'Receipt',
        state: 'Read',
        data: { MessageIDs: ['3EB0BBB'], Chat: '5565988887777@s.whatsapp.net' },
      });

      expect(recebidos.registrar).toHaveBeenCalledWith(ID, {
        tipo: 'RECIBO',
        idsExternos: ['3EB0BBB'],
        estado: 'LIDA',
      });
    });

    it('grupo, corpo inválido e canal Cloud API: nada é gravado', async () => {
      const { service, audit, cliente, recebidos } = setup(conectado());

      await service.webhook(ID, SEGREDO, {
        eventType: 'Message',
        data: {
          event: {
            Info: { ID: 'G1', Chat: '120363@g.us', IsGroup: true },
            Message: { conversation: 'Oi grupo' },
          },
        },
      });
      await service.webhook(ID, SEGREDO, null);
      await setup(conectado({ tipo: 'CLOUD_API' })).service.webhook(ID, SEGREDO, {
        eventType: 'LoggedOut',
      });

      expect(recebidos.registrar).not.toHaveBeenCalled();
      expect(audit.record).not.toHaveBeenCalled();
      expect(cliente.estado).not.toHaveBeenCalled();
    });
  });

  describe('enviarTexto', () => {
    const envio = { telefone: '5565988887777', texto: 'Olá', idExterno: '3EB0CCC' };

    it('canal conectado: envia com o token da instância', async () => {
      const { service, cliente } = setup(conectado({ status: 'CONECTADO' }));

      await expect(service.enviarTexto(ID, envio)).resolves.toBe('3EB0ABC');

      expect(cliente.enviarTexto).toHaveBeenCalledWith('token-instancia', envio);
    });

    it('canal desconectado ou sem instância: CANAL_WHATSAPP_DESCONECTADO', async () => {
      await expect(
        setup(conectado({ status: 'DESCONECTADO' })).service.enviarTexto(ID, envio),
      ).rejects.toMatchObject({ code: 'CANAL_WHATSAPP_DESCONECTADO' });
      await expect(
        setup(canal({ status: 'CONECTADO' })).service.enviarTexto(ID, envio),
      ).rejects.toMatchObject({ code: 'CANAL_WHATSAPP_DESCONECTADO' });
    });
  });

  describe('assinarEventosDosCanais', () => {
    it('regrava webhook e eventos das instâncias existentes', async () => {
      process.env.WHATSAPP_WEBHOOK_BASE_URL = 'http://api:3000';
      const { service, cliente, canalWhatsapp } = setup(conectado({ status: 'CONECTADO' }));

      await expect(service.assinarEventosDosCanais()).resolves.toBe(1);

      expect(canalWhatsapp.findMany).toHaveBeenCalledWith({
        where: { deletedAt: null, instanciaId: { not: null }, tipo: { not: 'CLOUD_API' } },
      });
      expect(cliente.assinarEventos).toHaveBeenCalledWith(
        'token-instancia',
        `http://api:3000/api/configuracoes-gestao/canais-whatsapp/${ID}/webhook/${SEGREDO}`,
      );
    });

    it('sem URL base ou com o provedor fora do ar, segue sem contar o canal', async () => {
      delete process.env.WHATSAPP_WEBHOOK_BASE_URL;
      const sem = setup(conectado());
      await expect(sem.service.assinarEventosDosCanais()).resolves.toBe(0);
      expect(sem.cliente.assinarEventos).not.toHaveBeenCalled();

      process.env.WHATSAPP_WEBHOOK_BASE_URL = 'http://api:3000';
      const fora = setup(conectado());
      fora.cliente.assinarEventos.mockRejectedValueOnce(new Error('timeout'));
      await expect(fora.service.assinarEventosDosCanais()).resolves.toBe(0);
    });
  });

  it('cria o cliente de cada provedor', () => {
    const service = new ConexaoCanalWhatsappService(
      {} as never,
      {} as never,
      segredos,
      {} as never,
      {} as never,
    ) as unknown as { criarCliente: (t: string, c: unknown) => unknown };
    const conexao = { baseUrl: 'http://gw', token: 'admin' };
    expect(service.criarCliente('DINASTI_API', conexao)).toBeInstanceOf(DinastiApiCliente);
    expect(service.criarCliente('EVOLUTION_GO', conexao)).toBeInstanceOf(EvolutionGoCliente);
  });
});

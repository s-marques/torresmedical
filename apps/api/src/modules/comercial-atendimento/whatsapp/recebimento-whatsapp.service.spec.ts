import type { PesquisaNpsService } from '../pesquisa-nps/pesquisa-nps.service';
import type { TransactionHost } from '@nestjs-cls/transactional';
import type { AuditService } from '../../../common/audit/audit.service';
import type { EventPublisher } from '../../../common/messaging/event-publisher';
import type { PrismaAdapter } from '../../../common/prisma/prisma-transaction';
import type {
  EventosWhatsappRecebidosService,
  MensagemGuardada,
} from '../../configuracoes-gestao/conexao-whatsapp/eventos-whatsapp-recebidos.service';
import { EVENTO_MENSAGEM_RECEBIDA } from './ia/primeiro-atendimento-ia.service';
import { RecebimentoWhatsappService } from './recebimento-whatsapp.service';
import { variantesTelefoneWhatsapp } from './telefone-whatsapp';

const TELEFONE = '5565988887777';

const CANAL = 'canal-1';
const QUANDO = new Date('2026-12-15T12:00:00Z');

function recebida(dados: Partial<MensagemGuardada> = {}): MensagemGuardada {
  return {
    tipo: 'MENSAGEM',
    idExterno: '3EB0AAA',
    telefone: TELEFONE,
    deMim: false,
    nomePerfil: 'Contato Teste',
    enviadaEm: QUANDO,
    tipoMensagem: 'TEXTO',
    conteudo: 'Quero marcar',
    duracaoSegundos: null,
    respondeAIdExterno: null,
    midia: null,
    ...dados,
  };
}

interface Cenario {
  evento?: unknown;
  duplicada?: boolean;
  contato?: Record<string, unknown> | null;
  /** Outro contato que já tem o número do WhatsApp. */
  outroComONumero?: boolean;
  aberta?: Record<string, unknown> | null;
  ultima?: Record<string, unknown> | null;
  citada?: { id: string } | null;
  enviadas?: { id: string; status: string }[];
  midiaBaixada?: string | null;
}

function setup(c: Cenario = {}) {
  const mensagemWhatsapp = {
    findFirst: jest.fn(({ where }: { where: { conversaId?: string } }) =>
      Promise.resolve(where.conversaId ? (c.citada ?? null) : c.duplicada ? { id: 'ja' } : null),
    ),
    create: jest.fn(({ data }: { data: Record<string, unknown> }) =>
      Promise.resolve({ id: 'msg-1', ...data }),
    ),
    findMany: jest.fn().mockResolvedValue(c.enviadas ?? []),
    updateMany: jest.fn().mockResolvedValue({ count: c.enviadas?.length ?? 0 }),
  };
  const contato = c.contato ? { telefone: TELEFONE, ...c.contato } : null;
  const contatoWhatsapp = {
    findFirst: jest.fn().mockResolvedValue(contato),
    findUnique: jest.fn().mockResolvedValue(c.outroComONumero ? { id: 'outro' } : null),
    create: jest.fn(({ data }: { data: Record<string, unknown> }) =>
      Promise.resolve({ id: 'contato-1', ...data }),
    ),
    update: jest.fn(({ data }: { data: Record<string, unknown> }) =>
      Promise.resolve({ ...contato, ...data }),
    ),
  };
  const conversaWhatsapp = {
    findFirst: jest.fn(({ where }: { where: { status?: unknown } }) =>
      Promise.resolve(where.status ? (c.aberta ?? null) : (c.ultima ?? null)),
    ),
    create: jest.fn(({ data }: { data: Record<string, unknown> }) =>
      Promise.resolve({ id: 'conversa-nova', ultimaMensagemEm: null, ...data }),
    ),
    update: jest.fn(({ where, data }: { where: { id: string }; data: Record<string, unknown> }) =>
      Promise.resolve({ ...c.ultima, ...c.aberta, id: where.id, ...data }),
    ),
  };
  const txHost = {
    tx: { mensagemWhatsapp, contatoWhatsapp, conversaWhatsapp },
  } as unknown as TransactionHost<PrismaAdapter>;
  const recebidos = {
    ler: jest
      .fn()
      .mockResolvedValue(
        c.evento === undefined ? null : { id: 'ev-1', canalId: CANAL, evento: c.evento },
      ),
    remover: jest.fn().mockResolvedValue(undefined),
    baixarMidia: jest.fn().mockResolvedValue(c.midiaBaixada ?? null),
  };
  const events = { publish: jest.fn().mockResolvedValue(undefined) };
  const audit = { record: jest.fn().mockResolvedValue(undefined) };
  const pesquisas = { responderPeloWhatsapp: jest.fn().mockResolvedValue(false) };
  const service = new RecebimentoWhatsappService(
    txHost,
    recebidos as unknown as EventosWhatsappRecebidosService,
    events as unknown as EventPublisher,
    audit as unknown as AuditService,
    pesquisas as unknown as PesquisaNpsService,
  );
  return {
    service,
    mensagemWhatsapp,
    contatoWhatsapp,
    conversaWhatsapp,
    recebidos,
    events,
    audit,
    pesquisas,
  };
}

describe('RecebimentoWhatsappService', () => {
  it('evento já processado: só limpa a caixa de entrada', async () => {
    const { service, recebidos, mensagemWhatsapp } = setup();

    await expect(service.processar('ev-1')).resolves.toBe('JA_PROCESSADO');

    expect(recebidos.remover).toHaveBeenCalledWith('ev-1');
    expect(mensagemWhatsapp.create).not.toHaveBeenCalled();
  });

  it('primeira mensagem do contato: cria contato e conversa com a IA, aciona a IA', async () => {
    const {
      service,
      mensagemWhatsapp,
      contatoWhatsapp,
      conversaWhatsapp,
      events,
      audit,
      recebidos,
    } = setup({ evento: recebida() });

    await expect(service.processar('ev-1')).resolves.toBe('GRAVADA');

    expect(contatoWhatsapp.findFirst).toHaveBeenCalledWith({
      where: { telefone: { in: ['5565988887777', '556588887777'] } },
      orderBy: { createdAt: 'asc' },
    });
    expect(contatoWhatsapp.create).toHaveBeenCalledWith({
      data: { telefone: '5565988887777', nome: 'Contato Teste' },
    });
    expect(conversaWhatsapp.create).toHaveBeenCalledWith({
      data: { contatoId: 'contato-1', canalId: CANAL, status: 'BOT' },
    });
    expect(mensagemWhatsapp.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        conversaId: 'conversa-nova',
        direcao: 'RECEBIDA',
        autor: 'CLIENTE',
        tipo: 'TEXTO',
        conteudo: 'Quero marcar',
        idExterno: '3EB0AAA',
        arquivoId: null,
        midiaIndisponivel: false,
        enviadaEm: QUANDO,
      }),
    });
    expect(conversaWhatsapp.update).toHaveBeenCalledWith({
      where: { id: 'conversa-nova' },
      data: { ultimaMensagemEm: QUANDO, naoLidas: { increment: 1 } },
    });
    expect(events.publish).toHaveBeenCalledWith(
      EVENTO_MENSAGEM_RECEBIDA,
      { conversaId: 'conversa-nova', mensagemId: 'msg-1' },
      { userId: 'system' },
    );
    expect(audit.record.mock.calls.map(([a]) => `${a.action} ${a.entity}`)).toEqual([
      'CREATE ContatoWhatsapp',
      'CREATE ConversaWhatsapp',
      'CREATE MensagemWhatsapp',
    ]);
    // A auditoria não leva telefone nem texto.
    const auditado = JSON.stringify(audit.record.mock.calls);
    expect(auditado).not.toContain('5565988887777');
    expect(auditado).not.toContain('Quero marcar');
    expect(recebidos.remover).toHaveBeenCalledWith('ev-1');
  });

  it('a mesma mensagem reenviada pelo provedor não duplica', async () => {
    const { service, mensagemWhatsapp, events, recebidos } = setup({
      evento: recebida(),
      duplicada: true,
    });

    await expect(service.processar('ev-1')).resolves.toBe('DUPLICADA');

    expect(mensagemWhatsapp.findFirst).toHaveBeenCalledWith({
      where: { idExterno: '3EB0AAA', conversa: { canalId: CANAL } },
      select: { id: true },
    });
    expect(mensagemWhatsapp.create).not.toHaveBeenCalled();
    expect(events.publish).not.toHaveBeenCalled();
    expect(recebidos.remover).toHaveBeenCalled();
  });

  it('conversa aberta: entra nela; contato sem nome ganha o nome do perfil', async () => {
    const { service, conversaWhatsapp, contatoWhatsapp, mensagemWhatsapp, audit } = setup({
      evento: recebida(),
      contato: { id: 'contato-9', nome: null },
      aberta: {
        id: 'conversa-9',
        status: 'EM_ATENDIMENTO',
        ultimaMensagemEm: new Date('2027-01-01'),
      },
    });

    await service.processar('ev-1');

    expect(contatoWhatsapp.update).toHaveBeenCalledWith({
      where: { id: 'contato-9' },
      data: { nome: 'Contato Teste' },
    });
    expect(conversaWhatsapp.create).not.toHaveBeenCalled();
    expect(mensagemWhatsapp.create.mock.calls[0]![0].data.conversaId).toBe('conversa-9');
    // Mensagem mais antiga que a última da conversa não mexe na ordenação.
    expect(conversaWhatsapp.update).toHaveBeenCalledWith({
      where: { id: 'conversa-9' },
      data: { naoLidas: { increment: 1 } },
    });
    expect(audit.record.mock.calls.map(([a]) => `${a.action} ${a.entity}`)).toEqual([
      'UPDATE ContatoWhatsapp',
      'CREATE MensagemWhatsapp',
    ]);
  });

  it('resposta a uma conversa finalizada (ex.: campanha) reabre com a IA', async () => {
    const { service, conversaWhatsapp, audit } = setup({
      evento: recebida(),
      contato: { id: 'contato-9', nome: 'Paciente' },
      ultima: { id: 'conversa-9', status: 'FINALIZADA', ultimaMensagemEm: null },
    });

    await service.processar('ev-1');

    expect(conversaWhatsapp.update).toHaveBeenCalledWith({
      where: { id: 'conversa-9' },
      data: {
        status: 'BOT',
        atendenteId: null,
        aguardandoHumanoDesde: null,
        alertaSemRespostaEm: null,
      },
    });
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'UPDATE',
        entity: 'ConversaWhatsapp',
        before: { status: 'FINALIZADA' },
        after: { status: 'BOT' },
      }),
    );
  });

  describe('enviada pelo próprio celular', () => {
    it('autor CELULAR, sem não lidas, sem IA e sem reabrir a conversa', async () => {
      const { service, conversaWhatsapp, mensagemWhatsapp, events } = setup({
        evento: recebida({ deMim: true, nomePerfil: null }),
        contato: { id: 'contato-9', nome: 'Paciente' },
        ultima: { id: 'conversa-9', status: 'FINALIZADA', ultimaMensagemEm: null },
      });

      await service.processar('ev-1');

      expect(mensagemWhatsapp.create.mock.calls[0]![0].data).toMatchObject({
        conversaId: 'conversa-9',
        direcao: 'ENVIADA',
        autor: 'CELULAR',
        status: 'ENVIADA',
      });
      expect(conversaWhatsapp.update).toHaveBeenCalledTimes(1);
      expect(conversaWhatsapp.update).toHaveBeenCalledWith({
        where: { id: 'conversa-9' },
        data: { ultimaMensagemEm: QUANDO },
      });
      expect(events.publish).not.toHaveBeenCalled();
    });

    it('sem conversa: abre uma já finalizada, fora da fila de atendimento', async () => {
      const { service, conversaWhatsapp } = setup({ evento: recebida({ deMim: true }) });

      await service.processar('ev-1');

      expect(conversaWhatsapp.create).toHaveBeenCalledWith({
        data: { contatoId: 'contato-1', canalId: CANAL, status: 'FINALIZADA' },
      });
    });
  });

  describe('mídia e citação', () => {
    it('arquivo já guardado pelo webhook', async () => {
      const { service, mensagemWhatsapp, recebidos } = setup({
        evento: recebida({
          tipoMensagem: 'AUDIO',
          conteudo: '',
          duracaoSegundos: 7,
          midia: { arquivoId: 'arq-1', url: null, contentType: 'audio/ogg', nomeArquivo: null },
        }),
      });

      await service.processar('ev-1');

      expect(recebidos.baixarMidia).not.toHaveBeenCalled();
      expect(mensagemWhatsapp.create.mock.calls[0]![0].data).toMatchObject({
        tipo: 'AUDIO',
        duracaoSegundos: 7,
        arquivoId: 'arq-1',
        midiaIndisponivel: false,
      });
    });

    it('link do S3 do provedor: baixa; sem sucesso, mídia indisponível', async () => {
      const midia = { arquivoId: null, url: 'https://s3/x', contentType: null, nomeArquivo: null };
      const baixou = setup({
        evento: recebida({ tipoMensagem: 'IMAGEM', midia }),
        midiaBaixada: 'arq-2',
      });
      await baixou.service.processar('ev-1');
      expect(baixou.recebidos.baixarMidia).toHaveBeenCalledWith(midia);
      expect(baixou.mensagemWhatsapp.create.mock.calls[0]![0].data.arquivoId).toBe('arq-2');

      const falhou = setup({ evento: recebida({ tipoMensagem: 'IMAGEM', midia }) });
      await falhou.service.processar('ev-1');
      expect(falhou.mensagemWhatsapp.create.mock.calls[0]![0].data).toMatchObject({
        arquivoId: null,
        midiaIndisponivel: true,
      });
    });

    it('resposta a uma mensagem da conversa liga a citação', async () => {
      const { service, mensagemWhatsapp } = setup({
        evento: recebida({ respondeAIdExterno: '3EB0ORIG' }),
        citada: { id: 'msg-orig' },
      });

      await service.processar('ev-1');

      expect(mensagemWhatsapp.findFirst).toHaveBeenCalledWith({
        where: { conversaId: 'conversa-nova', idExterno: '3EB0ORIG' },
        select: { id: true },
      });
      expect(mensagemWhatsapp.create.mock.calls[0]![0].data.respondeAId).toBe('msg-orig');
    });
  });

  describe('número do contato com e sem o 9º dígito (#384)', () => {
    it('contato salvo na outra forma passa a ter o número do WhatsApp, com auditoria', async () => {
      const { service, contatoWhatsapp, mensagemWhatsapp, audit } = setup({
        evento: recebida({ telefone: '556588887777' }),
        contato: { id: 'contato-9', nome: 'Paciente', telefone: TELEFONE },
        aberta: { id: 'conversa-9', status: 'EM_ATENDIMENTO', ultimaMensagemEm: null },
      });

      await service.processar('ev-1');

      expect(contatoWhatsapp.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({ where: { telefone: { in: ['556588887777', TELEFONE] } } }),
      );
      expect(contatoWhatsapp.update).toHaveBeenCalledWith({
        where: { id: 'contato-9' },
        data: { telefone: '556588887777' },
      });
      expect(contatoWhatsapp.create).not.toHaveBeenCalled();
      expect(mensagemWhatsapp.create.mock.calls[0]![0].data.conversaId).toBe('conversa-9');
      expect(audit.record).toHaveBeenCalledWith({
        action: 'UPDATE',
        entity: 'ContatoWhatsapp',
        entityId: 'contato-9',
        before: { nonoDigito: true },
        after: { nonoDigito: false },
        userId: 'system',
      });
      expect(JSON.stringify(audit.record.mock.calls)).not.toContain('88887777');
    });

    it('mesmo número ou número já de outro contato: não altera o telefone', async () => {
      const igual = setup({
        evento: recebida(),
        contato: { id: 'contato-9', nome: 'Paciente' },
        aberta: { id: 'conversa-9', status: 'EM_ATENDIMENTO', ultimaMensagemEm: null },
      });
      await igual.service.processar('ev-1');
      expect(igual.contatoWhatsapp.findUnique).not.toHaveBeenCalled();
      expect(igual.contatoWhatsapp.update).not.toHaveBeenCalled();

      const ocupado = setup({
        evento: recebida({ telefone: '556588887777' }),
        contato: { id: 'contato-9', nome: 'Paciente', telefone: TELEFONE },
        aberta: { id: 'conversa-9', status: 'EM_ATENDIMENTO', ultimaMensagemEm: null },
        outroComONumero: true,
      });
      await ocupado.service.processar('ev-1');
      expect(ocupado.contatoWhatsapp.update).not.toHaveBeenCalled();
      expect(ocupado.mensagemWhatsapp.create.mock.calls[0]![0].data.conversaId).toBe('conversa-9');
    });
  });

  describe('confirmações de entrega e leitura', () => {
    it('atualiza só as mensagens enviadas pelo canal, sempre para a frente, e audita', async () => {
      const { service, mensagemWhatsapp, audit, recebidos } = setup({
        evento: { tipo: 'RECIBO', idsExternos: ['A', 'B'], estado: 'LIDA' },
        enviadas: [
          { id: 'm-a', status: 'ENVIADA' },
          { id: 'm-b', status: 'ENTREGUE' },
        ],
      });

      await expect(service.processar('ev-1')).resolves.toBe('RECIBO');

      expect(mensagemWhatsapp.findMany).toHaveBeenCalledWith({
        where: {
          idExterno: { in: ['A', 'B'] },
          direcao: 'ENVIADA',
          status: { in: ['PENDENTE', 'ENVIADA', 'ENTREGUE', 'FALHA'] },
          conversa: { canalId: CANAL },
        },
        select: { id: true, status: true },
      });
      expect(mensagemWhatsapp.updateMany).toHaveBeenCalledWith({
        where: { id: { in: ['m-a', 'm-b'] } },
        data: { status: 'LIDA' },
      });
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({
          entityId: 'm-b',
          before: { status: 'ENTREGUE' },
          after: { status: 'LIDA' },
          userId: 'system',
        }),
      );
      expect(recebidos.remover).toHaveBeenCalled();
    });

    it('entregue não rebaixa uma mensagem lida; sem mensagens, nada muda', async () => {
      const { service, mensagemWhatsapp } = setup();

      await expect(
        service.registrarRecibo(CANAL, { tipo: 'RECIBO', idsExternos: ['A'], estado: 'ENTREGUE' }),
      ).resolves.toBe(0);

      expect(mensagemWhatsapp.findMany.mock.calls[0]![0].where.status).toEqual({
        in: ['PENDENTE', 'ENVIADA', 'FALHA'],
      });
      expect(mensagemWhatsapp.updateMany).not.toHaveBeenCalled();
    });
  });
});

describe('variantesTelefoneWhatsapp', () => {
  it('celular brasileiro com e sem o 9º dígito; outros números como estão', () => {
    expect(variantesTelefoneWhatsapp('5565988887777')).toEqual(['5565988887777', '556588887777']);
    expect(variantesTelefoneWhatsapp('556588887777')).toEqual(['556588887777', '5565988887777']);
    // Fixo (começa em 2 a 5) não ganha o 9.
    expect(variantesTelefoneWhatsapp('556533334444')).toEqual(['556533334444']);
    expect(variantesTelefoneWhatsapp('14155550000')).toEqual(['14155550000']);
  });
});

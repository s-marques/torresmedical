import { Test } from '@nestjs/testing';
import { ENTIDADES_WHATSAPP } from '../../src/common/migracao-legado/carga-whatsapp';
import { executarDominio } from '../../src/common/migracao-legado/dominios-migracao';
import type { FonteLegado } from '../../src/common/migracao-legado/fonte-legado';
import { MigracaoLegadoModule } from '../../src/common/migracao-legado/migracao-legado.module';
import {
  MigracaoLegadoService,
  type RelatorioMigracao,
} from '../../src/common/migracao-legado/migracao-legado.service';
import { PrismaModule } from '../../src/common/prisma/prisma.module';
import { PrismaService } from '../../src/common/prisma/prisma.service';
import { truncateAll } from '../utils/database';
import { expectAudit } from '../utils/expect-audit';

type Linha = Record<string, unknown>;

function conversa(id: number, parcial: Linha = {}): Linha {
  return {
    id,
    cliente_id: null,
    telefone_cliente: '(65) 90000-0001',
    nome_cliente: null,
    foto_url: null,
    atendente_id: null,
    status: 'finalizada',
    ultimo_mensagem_em: '2026-06-01 10:00:00',
    transferido_de: null,
    transferido_em: null,
    observacao_bot: null,
    created_at: '2026-06-01 09:00:00',
    updated_at: null,
    ...parcial,
  };
}

function mensagem(id: number, parcial: Linha = {}): Linha {
  return {
    id,
    conversa_id: 1,
    remetente: 'cliente',
    remetente_id: null,
    tipo: 'text',
    conteudo: `Mensagem fictícia ${id}`,
    media_url: null,
    whatsapp_id: `WA${id}`,
    reply_to_id: null,
    status: 'received',
    metadata: null,
    created_at: `2026-06-01 10:0${id}:00`,
    ...parcial,
  };
}

function anuncio(id: number, parcial: Linha = {}): Linha {
  return {
    id: String(id),
    mensagem_id: 1,
    conversa_id: 1,
    wa_message_id: `CLIQUE${id}`,
    source_app: 'instagram',
    source_type: 'ad',
    source_id: '777',
    source_url: 'https://anuncio.example.com/1',
    media_url: null,
    titulo: 'Anúncio fictício',
    corpo: null,
    ctwa_clid: null,
    conversion_source: null,
    criado_em: new Date('2026-06-01T12:00:00Z'),
    ...parcial,
  };
}

function regra(id: number, parcial: Linha = {}): Linha {
  return {
    id,
    nome: `regra_${id}`,
    descricao: 'Regra fictícia',
    tipo: 'pos_resposta',
    gatilho: 'qualquer',
    condicao: { operador: 'AND', regras: [{ campo: 'resposta_tamanho', op: '>', valor: 500 }] },
    acao: 'bloquear',
    mensagem_cliente: null,
    mensagem_log: null,
    ativo: true,
    ordem: id,
    modo: 'observacao',
    created_at: new Date('2026-06-01T12:00:00Z'),
    updated_at: null,
    ...parcial,
  };
}

/** Legado fictício: cada consulta é respondida pela tabela do primeiro `from`. */
const LEGADO: Record<string, Linha[]> = {
  tags: [
    { id: 1, nome: 'VIP', cor: '#ff0000', ativo: true, created_at: '2026-06-01 09:00:00' },
    { id: 2, nome: 'EXISTENTE', cor: '#00ff00', ativo: true, created_at: null },
    { id: 3, nome: ' ', cor: null, ativo: true, created_at: null },
  ],
  conversas: [
    conversa(1, {
      cliente_id: 50,
      nome_cliente: 'Contato Fictício',
      atendente_id: 1,
      status: 'em_atendimento',
      transferido_de: 1,
      transferido_em: '2026-06-01 11:00:00',
      observacao_bot: 'Resumo fictício',
    }),
    // Mesmo número da conversa 1: mesmo contato.
    conversa(2),
    // Número de um contato que já existe no sistema novo: só é vinculado.
    conversa(3, { telefone_cliente: '65900000002', status: 'aguardando', nome_cliente: 'Outro' }),
    conversa(4, { status: 'arquivada' }),
    conversa(5, { telefone_cliente: '' }),
    conversa(6, { telefone_cliente: '+44 7000 000000', atendente_id: 999 }),
  ],
  conversa_tags: [
    { id: 1, conversa_id: 1, tag_id: 1, usuario_id: 1, created_at: '2026-06-01 09:30:00' },
    { id: 2, conversa_id: 3, tag_id: 2, usuario_id: null, created_at: null },
    { id: 3, conversa_id: 5, tag_id: 1, usuario_id: null, created_at: null },
    { id: 4, conversa_id: 1, tag_id: 3, usuario_id: null, created_at: null },
  ],
  mensagens: [
    mensagem(1),
    mensagem(2, {
      remetente: 'atendente',
      remetente_id: 1,
      tipo: 'texto',
      status: 'read',
      conteudo: 'Versão 1',
      metadata: { editada: true },
    }),
    // Evento de edição da mensagem 2: entra nela (dev, 03/12/2026).
    mensagem(3, {
      remetente: 'atendente',
      remetente_id: 1,
      conteudo: 'Versão 2',
      status: 'sent',
      metadata: { edicao_de: 2, edit: '1' },
    }),
    // Cita o evento: aponta para a mensagem original.
    mensagem(4, { reply_to_id: 3 }),
    mensagem(5, {
      remetente: 'celular',
      tipo: 'audio',
      media_url: 'r2://midia',
      status: 'delivered',
    }),
    mensagem(6, {
      conteudo: '[Mensagem apagada]',
      metadata: { apagada: true, conteudo_original: 'Texto apagado' },
    }),
    mensagem(7, { conversa_id: 5 }),
    mensagem(8, { remetente: 'robo' }),
    mensagem(9, { remetente: 'atendente', remetente_id: 999, status: 'sent' }),
  ],
  whatsapp_anuncio_origem: [
    anuncio(1),
    // Clique mais recente, na mensagem de edição: vira o resumo da conversa.
    anuncio(2, {
      mensagem_id: 3,
      source_app: 'facebook',
      titulo: 'Outro anúncio',
      criado_em: new Date('2026-06-02T12:00:00Z'),
    }),
    anuncio(3, { wa_message_id: null, criado_em: new Date('2026-06-03T12:00:00Z') }),
    anuncio(4, { conversa_id: 5 }),
  ],
  regras_agente: [
    regra(1, { nome: 'nao_vender_convênio', modo: 'ativo', acao: 'substituir', gatilho: 'venda' }),
    regra(2, { nome: 'regra_existente' }),
    regra(3, { acao: 'ignorar' }),
  ],
};

class FonteFalsa implements FonteLegado {
  consultar<T>(sql: string): Promise<T[]> {
    const tabela = /from\s+(\w+)/i.exec(sql)?.[1] ?? '';
    const linhas = LEGADO[tabela] ?? [];
    if (/count\(/i.test(sql)) return Promise.resolve([{ total: String(linhas.length) }] as T[]);
    return Promise.resolve(linhas as T[]);
  }

  encerrar(): Promise<void> {
    return Promise.resolve();
  }
}

describe('Carga do WhatsApp do legado (#178, e2e)', () => {
  let prisma: PrismaService;
  let service: MigracaoLegadoService;
  const fonte = new FonteFalsa();
  let usuario: string;
  let paciente: string;
  let tagExistente: string;
  let contatoExistente: string;
  let regraExistente: string;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [PrismaModule, MigracaoLegadoModule],
    }).compile();
    await moduleRef.init();
    prisma = moduleRef.get(PrismaService);
    service = moduleRef.get(MigracaoLegadoService);
  });

  beforeEach(async () => {
    await truncateAll(prisma);
    // Domínio `cadastros` já rodou: o usuário 1 e o paciente 50 do legado estão no de-para.
    const empresa = await prisma.empresa.create({
      data: { nome: 'Clínica Fictícia', documento: '11222333000181' },
    });
    usuario = (
      await prisma.usuario.create({
        data: { empresaId: empresa.id, nome: 'Atendente Fictícia', email: 'atendente@example.com' },
      })
    ).id;
    paciente = (await prisma.paciente.create({ data: { nome: 'Paciente Fictício' } })).id;
    tagExistente = (
      await prisma.tagAtendimento.create({ data: { nome: 'Existente', cor: '#000000' } })
    ).id;
    contatoExistente = (
      await prisma.contatoWhatsapp.create({
        data: { telefone: '5565900000002', nome: 'Existente' },
      })
    ).id;
    regraExistente = (
      await prisma.agenteRegra.create({
        data: {
          nome: 'regra_existente',
          descricao: 'Cadastrada no novo',
          tipo: 'POS_RESPOSTA',
          gatilho: 'qualquer',
          acao: 'ALERTAR',
        },
      })
    ).id;
    await prisma.migracaoLegadoId.createMany({
      data: [
        { entidade: 'usuarios', legadoId: 1n, novoModelo: 'usuario', novoId: usuario },
        { entidade: 'clientes', legadoId: 50n, novoModelo: 'paciente', novoId: paciente },
      ],
    });
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  const migrar = (dryRun = false): Promise<RelatorioMigracao> =>
    executarDominio({ dominio: 'whatsapp', dryRun, tenantId: 8 }, service, fonte);

  const novoId = async (entidade: string, legadoId: number): Promise<string> =>
    (
      await prisma.migracaoLegadoId.findUniqueOrThrow({
        where: { entidade_legadoId: { entidade, legadoId: BigInt(legadoId) } },
      })
    ).novoId;

  it('sem os cadastros migrados, para e não grava nada', async () => {
    await prisma.migracaoLegadoId.deleteMany({ where: { entidade: 'clientes' } });
    await expect(migrar()).rejects.toMatchObject({ codigo: 'DOMINIO_PRE_REQUISITO' });
    expect(await prisma.conversaWhatsapp.count()).toBe(0);
  });

  it('concilia sem divergência não explicada e explica as recusas e os avisos', async () => {
    const relatorio = await migrar();

    expect(relatorio.ordem).toEqual(ENTIDADES_WHATSAPP.map((e) => e.nome));
    expect(relatorio.reconciliacao.filter((r) => r.naoExplicado !== 0)).toEqual([]);
    expect(relatorio.recusas.map((r) => `${r.entidade}#${r.legadoId}:${r.motivo}`).sort()).toEqual([
      'conversa_tags#3:CONVERSA_NAO_MIGRADA',
      'conversa_tags#4:TAG_NAO_MIGRADA',
      'conversas#4:STATUS_DESCONHECIDO',
      'conversas#5:SEM_TELEFONE',
      'mensagens#3:EDICAO_INCORPORADA',
      'mensagens#7:CONVERSA_NAO_MIGRADA',
      'mensagens#8:REMETENTE_TIPO_OU_STATUS_DESCONHECIDO',
      'regras_agente#3:REGRA_INVALIDA',
      'tags#3:TAG_SEM_NOME',
      'whatsapp_anuncio_origem#3:SEM_ID_EXTERNO',
      'whatsapp_anuncio_origem#4:CONVERSA_NAO_MIGRADA',
    ]);
    expect(relatorio.avisos.map((a) => `${a.entidade}#${a.legadoId}:${a.mensagem}`).sort()).toEqual(
      [
        'conversas#6:ATENDENTE_NAO_MIGRADO',
        'conversas:contato#6:TELEFONE_FORA_DO_PADRAO',
        'mensagens#5:MIDIA_NAO_MIGRADA',
        'mensagens#9:AUTOR_NAO_MIGRADO',
        'regras_agente#1:NOME_SEM_ACENTO',
      ],
    );
    expect(relatorio.contagens['conversas:contato']).toMatchObject({ criados: 2, vinculados: 1 });
  });

  it('contatos por número, conversas no canal Legado, transferência e anúncio (#293, #294)', async () => {
    await migrar();

    const canal = await prisma.canalWhatsapp.findFirstOrThrow({ where: { nome: 'Legado' } });
    expect(canal).toMatchObject({ numero: '', status: 'DESCONECTADO', profissionalId: null });
    await expectAudit(prisma, {
      action: 'CREATE',
      entity: 'CanalWhatsapp',
      entityId: canal.id,
      userId: 'system',
    });

    const contato = await prisma.contatoWhatsapp.findUniqueOrThrow({
      where: { telefone: '5565900000001' },
      include: { conversas: true },
    });
    expect(contato).toMatchObject({ nome: 'Contato Fictício', pacienteId: paciente });
    expect(contato.conversas).toHaveLength(2);

    const primeira = await prisma.conversaWhatsapp.findUniqueOrThrow({
      where: { id: await novoId('conversas', 1) },
    });
    expect(primeira).toMatchObject({
      canalId: canal.id,
      status: 'EM_ATENDIMENTO',
      atendenteId: usuario,
      transferidaDeId: usuario,
      transferidaEm: new Date('2026-06-01T14:00:00.000Z'),
      observacaoBot: 'Resumo fictício',
      naoLidas: 0,
      anuncioOrigem: 'Facebook',
      anuncioTitulo: 'Outro anúncio',
      createdAt: new Date('2026-06-01T12:00:00.000Z'),
    });
    await expectAudit(prisma, {
      action: 'CREATE',
      entity: 'ConversaWhatsapp',
      entityId: primeira.id,
      userId: 'system',
    });

    // O contato que já existia só foi vinculado: o nome não mudou.
    expect(await novoId('conversas:contato', 3)).toBe(contatoExistente);
    expect(
      (await prisma.contatoWhatsapp.findUniqueOrThrow({ where: { id: contatoExistente } })).nome,
    ).toBe('Existente');

    const cliques = await prisma.anuncioOrigemWhatsapp.findMany({ orderBy: { cliqueEm: 'asc' } });
    expect(cliques).toEqual([
      expect.objectContaining({
        conversaId: primeira.id,
        mensagemId: await novoId('mensagens', 1),
        idExternoMensagem: 'CLIQUE1',
        origemApp: 'instagram',
        anuncioId: '777',
      }),
      expect.objectContaining({ mensagemId: await novoId('mensagens', 2), origemApp: 'facebook' }),
    ]);
  });

  it('tags e tags da conversa, com quem aplicou', async () => {
    await migrar();

    expect(await novoId('tags', 2)).toBe(tagExistente);
    const conversaId = await novoId('conversas', 1);
    const tags = await prisma.conversaTag.findMany({ where: { conversaId } });
    expect(tags).toEqual([
      expect.objectContaining({
        tagId: await novoId('tags', 1),
        aplicadaPorId: usuario,
        createdAt: new Date('2026-06-01T12:30:00.000Z'),
      }),
    ]);
    await expectAudit(prisma, {
      action: 'CREATE',
      entity: 'ConversaTag',
      entityId: conversaId,
      userId: 'system',
    });
    expect(
      await prisma.conversaTag.count({ where: { conversaId: await novoId('conversas', 3) } }),
    ).toBe(1);
  });

  it('mensagens: edição incorporada, citação, mídia indisponível e apagada', async () => {
    await migrar();

    const editada = await prisma.mensagemWhatsapp.findUniqueOrThrow({
      where: { id: await novoId('mensagens', 2) },
    });
    expect(editada).toMatchObject({
      direcao: 'ENVIADA',
      autor: 'ATENDENTE',
      autorUsuarioId: usuario,
      status: 'LIDA',
      conteudo: 'Versão 2',
      editadaEm: new Date('2026-06-01T13:03:00.000Z'),
      edicoes: [{ texto: 'Versão 1', editadaEm: '2026-06-01T13:03:00.000Z' }],
    });
    expect(await prisma.migracaoLegadoId.count({ where: { entidade: 'mensagens' } })).toBe(6);

    const resposta = await prisma.mensagemWhatsapp.findUniqueOrThrow({
      where: { id: await novoId('mensagens', 4) },
    });
    expect(resposta.respondeAId).toBe(editada.id);

    expect(
      await prisma.mensagemWhatsapp.findUniqueOrThrow({
        where: { id: await novoId('mensagens', 5) },
      }),
    ).toMatchObject({
      autor: 'CELULAR',
      tipo: 'AUDIO',
      status: 'ENTREGUE',
      midiaIndisponivel: true,
    });

    const apagada = await prisma.mensagemWhatsapp.findUniqueOrThrow({
      where: { id: await novoId('mensagens', 6) },
    });
    expect(apagada).toMatchObject({
      conteudo: '[Mensagem apagada]',
      conteudoOriginal: 'Texto apagado',
      apagadaEm: new Date('2026-06-01T13:06:00.000Z'),
    });
    await expectAudit(prisma, {
      action: 'CREATE',
      entity: 'MensagemWhatsapp',
      entityId: apagada.id,
      userId: 'system',
    });
  });

  it('regras do agente: nome sem acento e a já cadastrada só vinculada (#297)', async () => {
    await migrar();

    const migrada = await prisma.agenteRegra.findUniqueOrThrow({
      where: { id: await novoId('regras_agente', 1) },
    });
    expect(migrada).toMatchObject({
      nome: 'nao_vender_convenio',
      tipo: 'POS_RESPOSTA',
      gatilho: 'venda',
      acao: 'SUBSTITUIR',
      modo: 'ATIVO',
      ordem: 1,
      condicao: { operador: 'AND', regras: [{ campo: 'resposta_tamanho', op: '>', valor: 500 }] },
    });
    expect(await novoId('regras_agente', 2)).toBe(regraExistente);
    expect(
      (await prisma.agenteRegra.findUniqueOrThrow({ where: { id: regraExistente } })).acao,
    ).toBe('ALERTAR');
  });

  it('reexecutar não duplica nem audita de novo', async () => {
    await migrar();
    const auditoria = await prisma.auditLog.count();

    const relatorio = await migrar();

    expect(await prisma.auditLog.count()).toBe(auditoria);
    expect(await prisma.canalWhatsapp.count()).toBe(1);
    expect(await prisma.mensagemWhatsapp.count()).toBe(6);
    expect(relatorio.contagens.mensagens).toMatchObject({ criados: 0, inalterados: 6 });
    expect(relatorio.contagens.regras_agente).toMatchObject({ criados: 0, inalterados: 1 });
    expect(relatorio.contagens.conversa_tags).toMatchObject({ criados: 0, inalterados: 2 });
  });

  it('dry-run devolve o relatório e não grava nada', async () => {
    const relatorio = await migrar(true);

    expect(relatorio.dryRun).toBe(true);
    expect(relatorio.contagens.conversas?.criados).toBe(4);
    expect(await prisma.conversaWhatsapp.count()).toBe(0);
    expect(await prisma.canalWhatsapp.count()).toBe(0);
  });
});

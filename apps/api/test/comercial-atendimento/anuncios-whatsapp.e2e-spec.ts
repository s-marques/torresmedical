import { TransactionHost } from '@nestjs-cls/transactional';
import type { INestApplication } from '@nestjs/common';
import { anunciosWhatsappResponseSchema, conversaWhatsappDetalheSchema } from '@torres/shared';
import { ClsService } from 'nestjs-cls';
import request from 'supertest';
import type { PrismaAdapter } from '../../src/common/prisma/prisma-transaction';
import { PrismaService } from '../../src/common/prisma/prisma.service';
import { AnunciosWhatsappService } from '../../src/modules/comercial-atendimento/whatsapp/anuncios-whatsapp.service';
import { comUsuario, criarUsuarioTeste, type UsuarioTeste } from '../utils/auth';
import { createE2eApp } from '../utils/create-e2e-app';
import { truncateAll } from '../utils/database';

const ANUNCIOS = '/api/comercial-atendimento/anuncios-whatsapp';
const CONVERSAS = '/api/comercial-atendimento/conversas-whatsapp';
const INEXISTENTE = '00000000-0000-4000-8000-000000000000';
const ANUNCIO_A = '120252193241510738';
const ANUNCIO_B = '120250455763930738';

describe('Anúncios do WhatsApp (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let usuario: UsuarioTeste;
  let canalId: string;
  let contador = 0;

  beforeAll(async () => {
    app = await createE2eApp();
    prisma = app.get(PrismaService);
  });

  beforeEach(async () => {
    await truncateAll(prisma);
    usuario = await criarUsuarioTeste(app, {
      permissoes: ['comercial-atendimento.whatsapp.ver'],
    });
    canalId = (
      await prisma.canalWhatsapp.create({
        data: { nome: 'Recepção', numero: '5565900000000', status: 'CONECTADO' },
      })
    ).id;
  });

  afterAll(async () => {
    await app.close();
  });

  const http = () => comUsuario(app, usuario);
  /** Roda como o consumidor de fila: sem request HTTP, dentro de uma transação. */
  const noContexto = <T>(fn: () => Promise<T>): Promise<T> =>
    app
      .get(ClsService)
      .run(() => app.get<TransactionHost<PrismaAdapter>>(TransactionHost).withTransaction(fn));

  async function novaConversa() {
    contador += 1;
    const contato = await prisma.contatoWhatsapp.create({
      data: { nome: 'Contato Teste', telefone: `5565900000${String(contador).padStart(3, '0')}` },
    });
    return prisma.conversaWhatsapp.create({
      data: { canalId, contatoId: contato.id, status: 'AGUARDANDO' },
    });
  }

  const clique = (
    conversaId: string,
    anuncioId: string,
    cliqueEm: string,
    extra: { titulo?: string; origemApp?: string } = {},
  ) =>
    prisma.anuncioOrigemWhatsapp.create({
      data: {
        conversaId,
        idExternoMensagem: `wa-${conversaId}-${cliqueEm}`,
        origemApp: extra.origemApp ?? 'instagram',
        tipo: 'ad',
        anuncioId,
        titulo: extra.titulo ?? 'Consultório completo',
        url: 'https://example.com/anuncio',
        cliqueEm: new Date(cliqueEm),
      },
    });

  describe('GET /anuncios-whatsapp', () => {
    it('200: agrupa os cliques e as conversas por anúncio no período', async () => {
      const [c1, c2, c3] = [await novaConversa(), await novaConversa(), await novaConversa()];
      if (!c1 || !c2 || !c3) throw new Error('conversas');
      await clique(c1.id, ANUNCIO_A, '2026-11-10T12:00:00Z', { titulo: 'Antigo' });
      // Segundo clique da mesma conversa no mesmo anúncio: 2 cliques, 1 conversa.
      await clique(c1.id, ANUNCIO_A, '2026-11-12T12:00:00Z', { titulo: 'Novo' });
      await clique(c2.id, ANUNCIO_A, '2026-11-11T12:00:00Z');
      await clique(c3.id, ANUNCIO_B, '2026-11-11T12:00:00Z', { origemApp: 'facebook' });
      await clique(c3.id, ANUNCIO_B, '2026-10-01T12:00:00Z'); // fora do período

      const res = await http().get(`${ANUNCIOS}?de=2026-11-01&ate=2026-11-30`).expect(200);

      const corpo = anunciosWhatsappResponseSchema.parse(res.body);
      expect(corpo.de).toBe('2026-11-01');
      expect(corpo.data).toHaveLength(2);
      expect(corpo.data[0]).toMatchObject({
        anuncioId: ANUNCIO_A,
        titulo: 'Novo',
        cliques: 3,
        conversas: 2,
        primeiroCliqueEm: '2026-11-10T12:00:00.000Z',
        ultimoCliqueEm: '2026-11-12T12:00:00.000Z',
      });
      expect(corpo.data[1]).toMatchObject({
        anuncioId: ANUNCIO_B,
        origemApp: 'facebook',
        cliques: 1,
        conversas: 1,
      });
    });

    it('200: sem período usa os últimos 30 dias; sem cliques devolve lista vazia', async () => {
      const res = await http().get(ANUNCIOS).expect(200);

      expect(anunciosWhatsappResponseSchema.parse(res.body).data).toEqual([]);
    });

    it('400: data inválida ou De maior que Até', async () => {
      await http().get(`${ANUNCIOS}?de=ontem`).expect(400);
      const res = await http().get(`${ANUNCIOS}?de=2026-12-02&ate=2026-12-01`).expect(400);
      expect(res.body.code).toBe('PERIODO_INVALIDO');
    });

    it('não conta cliques de conversa em canal sem acesso para o usuário', async () => {
      const restrito = await prisma.canalWhatsapp.create({
        data: { nome: 'Restrito', numero: '5565900000001', status: 'CONECTADO' },
      });
      const outro = await criarUsuarioTeste(app, {
        permissoes: ['comercial-atendimento.whatsapp.ver'],
      });
      await prisma.canalWhatsapp.update({
        where: { id: restrito.id },
        data: { usuarios: { create: { usuarioId: outro.id } } },
      });
      const contato = await prisma.contatoWhatsapp.create({
        data: { nome: 'Contato', telefone: '5565900009999' },
      });
      const conversa = await prisma.conversaWhatsapp.create({
        data: { canalId: restrito.id, contatoId: contato.id, status: 'AGUARDANDO' },
      });
      const hoje = new Date().toISOString();
      await clique(conversa.id, ANUNCIO_A, hoje);

      const semAcesso = await http().get(ANUNCIOS).expect(200);
      const comAcesso = await comUsuario(app, outro).get(ANUNCIOS).expect(200);

      expect(semAcesso.body.data).toEqual([]);
      expect(comAcesso.body.data).toHaveLength(1);
    });

    it('401 sem token e 403 sem a permissão', async () => {
      await request(app.getHttpServer()).get(ANUNCIOS).expect(401);
      const semPermissao = await criarUsuarioTeste(app, { permissoes: [] });
      const res = await comUsuario(app, semPermissao).get(ANUNCIOS).expect(403);
      expect(res.body).toMatchObject({ code: 'FORBIDDEN', message: 'Sem permissão' });
    });
  });

  describe('registrar o clique (integração com o provedor)', () => {
    const entrada = (idExternoMensagem: string, cliqueEm: string) => ({
      idExternoMensagem,
      origemApp: 'instagram',
      tipo: 'ad',
      anuncioId: ANUNCIO_A,
      titulo: `Anúncio ${cliqueEm}`,
      url: 'https://example.com/anuncio',
      corpo: 'Texto do anúncio',
      ctwaClid: 'clid-1',
      fonteConversao: 'FB_Ads',
      cliqueEm,
    });

    it('grava o clique, atualiza o resumo da conversa e é idempotente por mensagem', async () => {
      const conversa = await novaConversa();
      const servico = app.get(AnunciosWhatsappService);

      const primeiro = await noContexto(() =>
        servico.registrar(conversa.id, null, entrada('wa-1', '2026-11-10T12:00:00.000Z')),
      );
      const repetido = await noContexto(() =>
        servico.registrar(conversa.id, null, entrada('wa-1', '2026-11-10T12:00:00.000Z')),
      );
      await noContexto(() =>
        servico.registrar(conversa.id, null, entrada('wa-2', '2026-11-12T12:00:00.000Z')),
      );
      // Clique mais antigo chegando depois não troca o resumo.
      await noContexto(() =>
        servico.registrar(conversa.id, null, entrada('wa-0', '2026-11-01T12:00:00.000Z')),
      );

      expect(repetido.id).toBe(primeiro.id);
      expect(await prisma.anuncioOrigemWhatsapp.count({ where: { conversaId: conversa.id } })).toBe(
        3,
      );
      const atual = await prisma.conversaWhatsapp.findUniqueOrThrow({ where: { id: conversa.id } });
      expect(atual).toMatchObject({
        anuncioOrigem: 'Instagram',
        anuncioTitulo: 'Anúncio 2026-11-12T12:00:00.000Z',
      });

      const res = await http().get(`${CONVERSAS}/${conversa.id}`).expect(200);
      expect(conversaWhatsappDetalheSchema.parse(res.body).anuncio).toMatchObject({
        origem: 'Instagram',
        anuncioId: ANUNCIO_A,
        corpo: 'Texto do anúncio',
        conversionSource: 'FB_Ads',
        cliqueEm: '2026-11-12T12:00:00.000Z',
        cliques: 3,
      });
    });

    it('404 para conversa inexistente', async () => {
      const servico = app.get(AnunciosWhatsappService);

      await expect(
        noContexto(() =>
          servico.registrar(INEXISTENTE, null, entrada('wa-9', '2026-11-10T12:00:00.000Z')),
        ),
      ).rejects.toMatchObject({ status: 404 });
    });
  });
});

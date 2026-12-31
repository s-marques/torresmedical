import type { INestApplication } from '@nestjs/common';
import { PrismaService } from '../../src/common/prisma/prisma.service';
import { createE2eApp } from '../utils/create-e2e-app';
import { truncateAll } from '../utils/database';
import { expectNoAudit } from '../utils/expect-audit';
import { comUsuario, criarUsuarioTeste, type UsuarioTeste } from '../utils/auth';

const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.from('conteúdo fictício de imagem'),
]);
const PERMISSOES = [
  'configuracoes-gestao.configuracoes.ver',
  'configuracoes-gestao.configuracoes.editar',
] as const;
const AVATAR = '/api/configuracoes-gestao/configuracoes/perfil/avatar';

describe('Arquivos: envio por uso e vínculo (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let dono: UsuarioTeste;

  beforeAll(async () => {
    app = await createE2eApp();
    prisma = app.get(PrismaService);
  });

  beforeEach(async () => {
    await truncateAll(prisma);
    dono = await criarUsuarioTeste(app, { permissoes: PERMISSOES });
  });

  afterAll(async () => {
    await app.close();
  });

  function enviar(usuario: UsuarioTeste, uso: string) {
    return comUsuario(app, usuario)
      .post('/api/arquivos')
      .query({ uso })
      .attach('arquivo', PNG, { filename: 'foto.png', contentType: 'image/png' });
  }

  async function temporario(usuario = dono): Promise<string> {
    const res = await enviar(usuario, 'avatar').expect(201);
    return res.body.id as string;
  }

  const vincular = (usuario: UsuarioTeste, arquivoId: string) =>
    comUsuario(app, usuario).put(AVATAR).send({ arquivoId });

  async function recusado(usuario: UsuarioTeste, arquivoId: string): Promise<void> {
    const res = await vincular(usuario, arquivoId).expect(400);
    expect(res.body.code).toBe('ARQUIVO_USO_INVALIDO');
    const registro = await prisma.usuario.findUniqueOrThrow({ where: { id: usuario.id } });
    expect(registro.avatarArquivoId).not.toBe(arquivoId);
    await expectNoAudit(prisma, { entity: 'Usuario' });
  }

  describe('envio por uso', () => {
    it.each([
      'logo-empresa',
      'foto-profissional',
      'documento-profissional',
      'contrato-sala',
      'anexo-atendimento',
      'documento-conta-pagar',
      'comprovante-conta-pagar',
      'nota-fiscal-compra',
    ])('403 para %s sem a permissão da tela, sem gravar', async (uso) => {
      await enviar(dono, uso).expect(403);
      expect(await prisma.arquivo.count()).toBe(0);
    });

    it.each(['whatsapp-midia', 'exportacao-lote', 'whatsapp-anexo', 'base-conhecimento'])(
      '403 para %s: nenhum usuário envia',
      async (uso) => {
        await enviar(dono, uso).expect(403);
        expect(await prisma.arquivo.count()).toBe(0);
      },
    );
  });

  describe('comprovante da baixa e NF de compra', () => {
    const criarDeOutro = async (uso: string) =>
      (
        await prisma.arquivo.create({
          data: {
            uso,
            nomeOriginal: 'doc.pdf',
            contentType: 'application/pdf',
            tamanho: 10,
            chave: `e2e/${uso}`,
            criadoPor: (await criarUsuarioTeste(app)).id,
          },
        })
      ).id;

    it('400 na baixa com comprovante de outra pessoa, sem gravar', async () => {
      const usuario = await criarUsuarioTeste(app, {
        permissoes: ['financeiro.contas-pagar.editar'],
      });
      const conta = await prisma.contaPagar.create({
        data: {
          beneficiarioTipo: 'FORNECEDOR',
          descricao: 'Conta fictícia',
          valor: 10,
          dataEmissao: new Date(),
          dataVencimento: new Date(),
          aprovacao: 'APROVADA',
        },
      });
      const res = await comUsuario(app, usuario)
        .post(`/api/financeiro/contas-pagar/${conta.id}/baixar`)
        .send({
          dataPagamento: new Date().toISOString().slice(0, 10),
          valorPago: 10,
          comprovanteArquivoId: await criarDeOutro('comprovante-conta-pagar'),
        })
        .expect(400);
      expect(res.body.code).toBe('ARQUIVO_USO_INVALIDO');
      expect(await prisma.contaPagarBaixa.count()).toBe(0);
    });
  });

  describe('vínculo', () => {
    it('200: quem enviou vincula o arquivo temporário', async () => {
      await vincular(dono, await temporario()).expect(200);
    });

    it('200: reenviar o arquivo que já é do registro não muda nada', async () => {
      const id = await temporario();
      await vincular(dono, id).expect(200);
      await vincular(dono, id).expect(200);
    });

    it('400 para o temporário de outra pessoa', async () => {
      const outro = await criarUsuarioTeste(app, { permissoes: PERMISSOES });
      await recusado(dono, await temporario(outro));
    });

    it('400 para o temporário com mais de 24 horas', async () => {
      const id = await temporario();
      await prisma.arquivo.update({
        where: { id },
        data: { createdAt: new Date(Date.now() - 25 * 3_600_000) },
      });
      await recusado(dono, id);
    });

    it('400 para arquivo já vinculado, mesmo depois de sair do registro', async () => {
      const antigo = await temporario();
      await vincular(dono, antigo).expect(200);
      await vincular(dono, await temporario()).expect(200);
      await prisma.auditLog.deleteMany();
      await recusado(dono, antigo);
    });

    it('400 para arquivo inexistente, com a mesma resposta', async () => {
      await recusado(dono, '00000000-0000-4000-8000-000000000000');
    });
  });
});

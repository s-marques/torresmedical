import type { INestApplication } from '@nestjs/common';
import type { Permissao } from '@torres/shared';
import request from 'supertest';
import { PrismaService } from '../../src/common/prisma/prisma.service';
import {
  STORAGE_DRIVER,
  type StorageDriver,
} from '../../src/common/storage/drivers/storage-driver';
import { createE2eApp } from '../utils/create-e2e-app';
import { truncateAll } from '../utils/database';
import { expectNoAudit } from '../utils/expect-audit';
import { comUsuario, criarUsuarioTeste, type UsuarioTeste } from '../utils/auth';

const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.from('conteúdo fictício de imagem'),
]);
const EDITA: Permissao = 'configuracoes-gestao.configuracoes.editar';

describe('Arquivos: acesso pelo registro dono (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let storage: StorageDriver;
  let dono: UsuarioTeste;
  let contador = 0;

  beforeAll(async () => {
    app = await createE2eApp();
    prisma = app.get(PrismaService);
    storage = app.get(STORAGE_DRIVER);
  });

  beforeEach(async () => {
    await truncateAll(prisma);
    dono = await criarUsuarioTeste(app, { permissoes: [EDITA] });
  });

  afterAll(async () => {
    await app.close();
  });

  /** Arquivo com conteúdo no storage; `vinculado: false` é um envio temporário. */
  async function arquivo(uso: string, vinculado = true, criadoPor = dono.id): Promise<string> {
    contador += 1;
    const chave = `${uso}/e2e-acesso-${Date.now()}-${contador}`;
    await storage.put(chave, PNG, 'image/png');
    const criado = await prisma.arquivo.create({
      data: {
        uso,
        nomeOriginal: 'doc.png',
        contentType: 'image/png',
        tamanho: PNG.length,
        chave,
        criadoPor,
        vinculadoEm: vinculado ? new Date() : null,
      },
    });
    return criado.id;
  }

  const com = (permissoes: Permissao[] = []) => criarUsuarioTeste(app, { permissoes });
  const ver = (usuario: UsuarioTeste, id: string) =>
    comUsuario(app, usuario).get(`/api/arquivos/${id}/conteudo`);

  it('401 sem sessão, inclusive com um link antigo assinado', async () => {
    const id = await arquivo('avatar', false);
    await request(app.getHttpServer()).get(`/api/arquivos/${id}/conteudo`).expect(401);
    await request(app.getHttpServer())
      .get(`/api/arquivos/${id}/conteudo?expira=9999999999&assinatura=abc`)
      .expect(401);
  });

  it('as rotas genéricas de metadados e de link não existem mais', async () => {
    const id = await arquivo('avatar', false);
    await comUsuario(app, dono).get(`/api/arquivos/${id}`).expect(404);
    await comUsuario(app, dono).get(`/api/arquivos/${id}/link`).expect(404);
  });

  it('temporário: só quem enviou vê, dentro de 24 horas e com a permissão', async () => {
    const id = await arquivo('avatar', false);
    const res = await ver(dono, id).expect(200);
    expect(res.headers['content-disposition']).toContain('attachment');
    await ver(await com([EDITA]), id).expect(404);
    await ver(dono, await arquivo('logo-empresa', false)).expect(404);
    await prisma.arquivo.update({
      where: { id },
      data: { createdAt: new Date(Date.now() - 25 * 3_600_000) },
    });
    await ver(dono, id).expect(404);
  });

  it('avatar em uso: qualquer sessão vê; depois de substituído, ninguém', async () => {
    const id = await arquivo('avatar');
    await prisma.usuario.update({ where: { id: dono.id }, data: { avatarArquivoId: id } });
    const outro = await com();
    await ver(outro, id).expect(200);
    await prisma.usuario.update({ where: { id: dono.id }, data: { avatarArquivoId: null } });
    await ver(outro, id).expect(403);
    await ver(dono, id).expect(403);
  });

  it.each(['avatar', 'nfe-xml', 'exportacao-lote', 'documento-conta-pagar'])(
    '403 para %s sem registro dono, mesmo para quem enviou',
    async (uso) => {
      await ver(dono, await arquivo(uso)).expect(403);
    },
  );

  it('anexo de conta a pagar: ver ou aprovar; sem permissão, 403', async () => {
    const id = await arquivo('documento-conta-pagar');
    const conta = await prisma.contaPagar.create({
      data: { descricao: 'Conta fictícia', valor: 10, dataVencimento: new Date() },
    });
    await prisma.contaPagarAnexo.create({ data: { contaPagarId: conta.id, arquivoId: id } });
    await ver(await com(['financeiro.contas-pagar.ver']), id).expect(200);
    await ver(await com(['financeiro.contas-pagar.aprovar']), id).expect(200);
    await ver(dono, id).expect(403);
    await prisma.contaPagar.update({ where: { id: conta.id }, data: { deletedAt: new Date() } });
    await ver(await com(['financeiro.contas-pagar.ver']), id).expect(403);
  });

  it('documento do profissional: exige a permissão e o escopo', async () => {
    const id = await arquivo('documento-profissional');
    const profissional = await prisma.profissional.create({ data: { nome: 'Ana Fictícia' } });
    await prisma.profissionalDocumento.create({
      data: { profissionalId: profissional.id, tipo: 'REGISTRO_CONSELHO', arquivoId: id },
    });
    const permissoes: Permissao[] = ['gestao-profissionais.profissionais.ver'];
    await ver(await com(permissoes), id).expect(200);
    await ver(dono, id).expect(403);
    const restrito = await criarUsuarioTeste(app, {
      permissoes,
      escopoDados: 'PROFISSIONAIS_VINCULADOS',
    });
    await ver(restrito, id).expect(403);
  });

  it('foto, contrato de sala, comprovante e nota fiscal: ver a tela libera', async () => {
    const profissional = await prisma.profissional.create({ data: { nome: 'Bia Fictícia' } });
    const foto = await arquivo('foto-profissional');
    await prisma.profissional.update({
      where: { id: profissional.id },
      data: { fotoArquivoId: foto },
    });
    const pdf = await arquivo('contrato-sala');
    const sala = await prisma.sala.create({ data: { nome: 'Sala fictícia' } });
    await prisma.contratoSala.create({
      data: {
        salaId: sala.id,
        profissionalId: profissional.id,
        modalidade: 'MENSAL',
        locatarioTipo: 'PROFISSIONAL',
        valorUnitario: 100,
        dataInicio: new Date(),
        pdfArquivoId: pdf,
      },
    });
    const comprovante = await arquivo('comprovante-conta-pagar');
    const conta = await prisma.contaPagar.create({
      data: { descricao: 'Conta fictícia', valor: 10, dataVencimento: new Date() },
    });
    await prisma.contaPagarBaixa.create({
      data: {
        contaPagarId: conta.id,
        dataPagamento: new Date(),
        valorPago: 10,
        comprovanteArquivoId: comprovante,
      },
    });
    const nota = await arquivo('nota-fiscal-compra');
    const fornecedor = await prisma.fornecedor.create({ data: { nome: 'Fornecedor fictício' } });
    await prisma.compra.create({
      data: {
        fornecedorId: fornecedor.id,
        dataEntrada: new Date(),
        valorTotal: 10,
        arquivoNfId: nota,
      },
    });

    const casos: [string, Permissao][] = [
      [foto, 'gestao-profissionais.profissionais.ver'],
      [pdf, 'gestao-profissionais.salas.ver'],
      [comprovante, 'financeiro.contas-pagar.ver'],
      [nota, 'compras-estoque.entrada-compras.ver'],
    ];
    const semPermissao = await com();
    for (const [id, permissao] of casos) {
      await ver(await com([permissao]), id).expect(200);
      await ver(semPermissao, id).expect(403);
    }
    const restrito = await criarUsuarioTeste(app, {
      permissoes: ['gestao-profissionais.salas.ver'],
      escopoDados: 'PROFISSIONAIS_VINCULADOS',
    });
    await ver(restrito, pdf).expect(403);
  });

  it('DELETE só descarta o próprio temporário', async () => {
    const temporario = await arquivo('avatar', false);
    const emUso = await arquivo('avatar');
    await comUsuario(app, await com([EDITA]))
      .delete(`/api/arquivos/${temporario}`)
      .expect(404);
    await comUsuario(app, dono).delete(`/api/arquivos/${emUso}`).expect(404);
    await expectNoAudit(prisma, { entity: 'Arquivo' });
    await comUsuario(app, dono).delete(`/api/arquivos/${temporario}`).expect(200);
  });
});

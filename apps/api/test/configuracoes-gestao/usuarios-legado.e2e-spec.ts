import { faker } from '@faker-js/faker';
import type { INestApplication } from '@nestjs/common';
import { PERFIS_LEGADO_PERSONALIZADOS, permissoesDoPerfilPadrao } from '@torres/shared';
import request from 'supertest';
import { PrismaService } from '../../src/common/prisma/prisma.service';
import { comUsuario, criarUsuarioTeste, type UsuarioTeste } from '../utils/auth';
import { createE2eApp } from '../utils/create-e2e-app';
import { truncateAll } from '../utils/database';

/**
 * Usuário migrado do legado (issue #300): chega sem senha, com a troca obrigatória, e só entra
 * depois de definir uma senha nova. O perfil personalizado vale exatamente o que está no catálogo.
 */
const AUTH = '/api/auth';
const USUARIOS = '/api/configuracoes-gestao/usuarios';
const SENHA_NOVA = 'Senha-Nova-Legado-1';

describe('Usuário migrado do legado (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let admin: UsuarioTeste;
  let ip: string;

  beforeAll(async () => {
    app = await createE2eApp();
    prisma = app.get(PrismaService);
  });

  beforeEach(async () => {
    await truncateAll(prisma);
    admin = await criarUsuarioTeste(app, {
      permissoes: ['configuracoes-gestao.usuarios.ver', 'configuracoes-gestao.usuarios.editar'],
    });
    ip = `10.1.${faker.number.int({ max: 250 })}.${faker.number.int({ max: 250 })}`;
  });

  afterAll(async () => {
    await app.close();
  });

  function login(email: string, senha: string) {
    return request(app.getHttpServer())
      .post(`${AUTH}/login`)
      .set('X-Forwarded-For', ip)
      .send({ email, senha });
  }

  async function migrar(perfilNome: string, ativo = true) {
    const definicao = PERFIS_LEGADO_PERSONALIZADOS.find((p) => p.nome === perfilNome)!;
    // O `truncateAll` apaga os perfis: recria o perfil igual ao que a migration `perfis_legado` grava.
    const perfil = await prisma.perfil.create({
      data: {
        nome: definicao.nome,
        escopoDados: definicao.escopoDados,
        permissoes: {
          create: permissoesDoPerfilPadrao(definicao).map((permissao) => ({ permissao })),
        },
      },
    });
    return prisma.usuario.create({
      data: {
        empresaId: admin.empresaId,
        perfilId: perfil.id,
        nome: faker.person.fullName(),
        email: `legado.${faker.string.uuid()}@example.com`,
        senhaHash: null,
        trocarSenhaNoAcesso: true,
        ativo,
      },
    });
  }

  it.each(PERFIS_LEGADO_PERSONALIZADOS.map((p) => p.nome))(
    '%s: sem senha não entra, nem com senha qualquer',
    async (perfilNome) => {
      const usuario = await migrar(perfilNome);

      for (const senha of [SENHA_NOVA, '', 'x']) {
        const res = await login(usuario.email, senha);
        expect(res.status).toBeGreaterThanOrEqual(400);
        expect(res.body.accessToken).toBeUndefined();
      }
      expect(await prisma.sessao.count({ where: { usuarioId: usuario.id } })).toBe(0);
    },
  );

  it('inativo migrado também não entra, mesmo depois de ganhar uma senha', async () => {
    const usuario = await migrar('Marketing', false);
    await comUsuario(app, admin)
      .patch(`${USUARIOS}/${usuario.id}/resetar-senha`)
      .send({ senha: SENHA_NOVA })
      .expect(200);

    await login(usuario.email, SENHA_NOVA).expect(401);
  });

  it('com a senha redefinida entra só para trocá-la e vê as telas do perfil', async () => {
    const usuario = await migrar('CEO Locatário');
    await comUsuario(app, admin)
      .patch(`${USUARIOS}/${usuario.id}/resetar-senha`)
      .send({ senha: SENHA_NOVA })
      .expect(200);

    const res = await login(usuario.email, SENHA_NOVA).expect(200);

    expect(res.body.usuario.trocarSenha).toBe(true);
    const definicao = PERFIS_LEGADO_PERSONALIZADOS.find((p) => p.nome === 'CEO Locatário')!;
    expect([...res.body.usuario.permissoes].sort()).toEqual(
      [...permissoesDoPerfilPadrao(definicao)].sort(),
    );
    expect(res.body.usuario.permissoes).not.toContain('configuracoes-gestao.usuarios.ver');
  });
});

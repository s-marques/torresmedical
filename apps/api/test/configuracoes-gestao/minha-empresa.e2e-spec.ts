import { fakerPT_BR as faker } from '@faker-js/faker';
import type { INestApplication } from '@nestjs/common';
import { SchedulerRegistry } from '@nestjs/schedule';
import {
  diaHorarioSchema,
  empresaSchema,
  usuarioResumoSchema,
  type DiaHorario,
} from '@torres/shared';
import request from 'supertest';
import { proximoDisparo } from '../../src/common/clinica/cron-clinica';
import { definirFusoClinica, fusoClinica } from '../../src/common/clinica/fuso-clinica';
import { PrismaService } from '../../src/common/prisma/prisma.service';
import { createE2eApp } from '../utils/create-e2e-app';
import { truncateAll } from '../utils/database';
import { comUsuario, criarUsuarioTeste, type UsuarioTeste } from '../utils/auth';
import { expectAudit, expectNoAudit } from '../utils/expect-audit';

const BASE = '/api/configuracoes-gestao/minha-empresa';
const PERMISSOES = [
  'configuracoes-gestao.minha-empresa.ver',
  'configuracoes-gestao.minha-empresa.editar',
] as const;

function diaAberto(diaSemana: number, overrides: Partial<DiaHorario> = {}) {
  return {
    diaSemana,
    fechado: false,
    abre: '08:00',
    fecha: '18:00',
    intervalos: [{ inicio: '12:00', fim: '13:00' }],
    ...overrides,
  };
}

describe('Minha Empresa (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let empresaId: string;
  let usuario: UsuarioTeste;

  beforeAll(async () => {
    app = await createE2eApp();
    prisma = app.get(PrismaService);
  });

  beforeEach(async () => {
    await truncateAll(prisma);
    usuario = await criarUsuarioTeste(app, { permissoes: PERMISSOES });
    empresaId = usuario.empresaId;
  });

  afterEach(() => definirFusoClinica('America/Sao_Paulo'));

  afterAll(async () => {
    await app.close();
  });

  function http() {
    return comUsuario(app, usuario);
  }

  async function criarArquivo(uso: string) {
    return prisma.arquivo.create({
      data: {
        uso,
        nomeOriginal: 'logo.png',
        contentType: 'image/png',
        tamanho: 10,
        chave: `${uso}/${Math.random()}`,
        criadoPor: usuario.id,
      },
    });
  }

  describe('GET /', () => {
    it('200 com os dados da empresa do usuário logado', async () => {
      const res = await http().get(BASE).expect(200);

      const empresa = empresaSchema.parse(res.body);
      expect(empresa.id).toBe(empresaId);
    });
  });

  describe('PUT / (Salvar Alterações, aba Dados)', () => {
    it('200, atualiza e audita UPDATE com before/after', async () => {
      const antes = await prisma.empresa.findUniqueOrThrow({ where: { id: empresaId } });

      const res = await http()
        .put(BASE)
        .send({
          nome: 'Nova Razão Social',
          documento: '11222333000181',
          email: 'a@b.com',
          telefone: '65999998888',
        })
        .expect(200);

      expect(res.body).toMatchObject({ nome: 'Nova Razão Social', documento: '11222333000181' });
      await expectAudit(prisma, {
        action: 'UPDATE',
        entity: 'Empresa',
        entityId: empresaId,
        before: { nome: antes.nome },
        after: { nome: 'Nova Razão Social' },
        userId: usuario.id,
      });
    });

    it('400 com mensagens em português por campo', async () => {
      const res = await http()
        .put(BASE)
        .send({ nome: '', documento: '123', email: 'x' })
        .expect(400);

      expect(res.body.details).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ field: 'nome', message: 'Nome da Empresa é obrigatório.' }),
          expect.objectContaining({ field: 'documento', message: 'CNPJ / CPF inválido' }),
          expect.objectContaining({ field: 'email', message: 'E-mail inválido' }),
        ]),
      );
      await expectNoAudit(prisma, { entity: 'Empresa' });
    });

    it('409 DUPLICATE quando o documento já pertence a outra empresa', async () => {
      const cnpjDeOutra = '11222333000181';
      await prisma.empresa.create({ data: { nome: faker.company.name(), documento: cnpjDeOutra } });

      const res = await http()
        .put(BASE)
        .send({ nome: 'X', documento: cnpjDeOutra, email: null, telefone: null })
        .expect(409);

      expect(res.body.code).toBe('DUPLICATE');
    });
  });

  describe('fuso horário da clínica (issue #364)', () => {
    const DADOS = {
      nome: 'Clínica Teste',
      documento: '11222333000181',
      email: null,
      telefone: null,
    };

    it('o padrão é America/Sao_Paulo e o login já traz o fuso', async () => {
      const empresa = empresaSchema.parse((await http().get(BASE).expect(200)).body);
      expect(empresa.fusoHorario).toBe('America/Sao_Paulo');
      const me = await http().get('/api/auth/me').expect(200);
      expect(me.body.fusoHorario).toBe('America/Sao_Paulo');
    });

    it('200, grava o fuso, vale na hora para a API toda, aparece na sessão e audita', async () => {
      const res = await http()
        .put(BASE)
        .send({ ...DADOS, fusoHorario: 'America/Cuiaba' })
        .expect(200);

      expect(res.body.fusoHorario).toBe('America/Cuiaba');
      expect(fusoClinica()).toBe('America/Cuiaba');
      const me = await http().get('/api/auth/me').expect(200);
      expect(me.body.fusoHorario).toBe('America/Cuiaba');
      await expectAudit(prisma, {
        action: 'UPDATE',
        entity: 'Empresa',
        entityId: empresaId,
        before: { fusoHorario: 'America/Sao_Paulo' },
        after: { fusoHorario: 'America/Cuiaba' },
        userId: usuario.id,
      });
    });

    it('trocar o fuso reagenda as rotinas diárias no relógio da clínica, sem reiniciar (#366)', async () => {
      const registro = app.get(SchedulerRegistry);
      const proximo = (nome: string) =>
        registro.getCronJob(nome).nextDate().toJSDate().toISOString();
      const ROTINAS = [
        ['alertas-do-dia', '0 6 * * *'],
        ['regua-cobranca', '0 8-18 * * *'],
        ['classificacao-parceiro', '0 3 * * *'],
      ] as const;
      for (const [nome, cron] of ROTINAS) {
        expect(proximo(nome)).toBe(proximoDisparo(cron, 'America/Sao_Paulo').toISOString());
      }

      await http()
        .put(BASE)
        .send({ ...DADOS, fusoHorario: 'America/Cuiaba' })
        .expect(200);

      for (const [nome, cron] of ROTINAS) {
        expect(proximo(nome)).toBe(proximoDisparo(cron, 'America/Cuiaba').toISOString());
      }
    });

    it('sem o campo no corpo, mantém o fuso já salvo', async () => {
      await http()
        .put(BASE)
        .send({ ...DADOS, fusoHorario: 'America/Manaus' })
        .expect(200);

      const res = await http().put(BASE).send(DADOS).expect(200);

      expect(res.body.fusoHorario).toBe('America/Manaus');
      expect(fusoClinica()).toBe('America/Manaus');
    });

    it('400 para fuso fora da lista, sem alterar nem auditar', async () => {
      const res = await http()
        .put(BASE)
        .send({ ...DADOS, fusoHorario: 'Europe/Lisbon' })
        .expect(400);

      expect(res.body.details).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ field: 'fusoHorario', message: 'Fuso horário inválido' }),
        ]),
      );
      expect(fusoClinica()).toBe('America/Sao_Paulo');
      await expectNoAudit(prisma, { entity: 'Empresa' });
    });

    it('403 sem a permissão de editar', async () => {
      const somenteVer = await criarUsuarioTeste(app, {
        permissoes: ['configuracoes-gestao.minha-empresa.ver'],
      });
      await comUsuario(app, somenteVer)
        .put(BASE)
        .send({ ...DADOS, fusoHorario: 'America/Cuiaba' })
        .expect(403);
      expect(fusoClinica()).toBe('America/Sao_Paulo');
    });
  });

  describe('PUT / com os dados cadastrais (issue #301)', () => {
    const CADASTRAIS = {
      nome: 'Torres Medical Center',
      documento: '11222333000181',
      razaoSocial: 'Torres Medical Center Ltda',
      nomeFantasia: 'Torres Medical',
      inscricaoEstadual: '123456789',
      inscricaoMunicipal: '987654',
      responsavelNome: 'Responsável Fictício',
      responsavelCpf: '529.982.247-25',
      responsavelTelefone: '(65) 99999-8888',
      cep: '78000-000',
      logradouro: 'Rua Teste',
      numero: '100',
      complemento: 'Sala 2',
      bairro: 'Centro',
      cidade: 'Cuiabá',
      uf: 'MT',
      site: 'https://www.exemplo.com.br',
      observacoes: 'Observação de teste',
    };

    it('200, grava só dígitos, devolve os campos e audita before/after', async () => {
      const res = await http().put(BASE).send(CADASTRAIS).expect(200);

      expect(res.body).toMatchObject({
        razaoSocial: 'Torres Medical Center Ltda',
        responsavelCpf: '52998224725',
        responsavelTelefone: '65999998888',
        cep: '78000000',
        uf: 'MT',
        site: 'https://www.exemplo.com.br',
      });
      empresaSchema.parse(res.body);
      const lida = await http().get(BASE).expect(200);
      expect(lida.body).toMatchObject({ cidade: 'Cuiabá', bairro: 'Centro' });
      await expectAudit(prisma, {
        action: 'UPDATE',
        entity: 'Empresa',
        entityId: empresaId,
        before: { razaoSocial: null, cep: null },
        after: { razaoSocial: 'Torres Medical Center Ltda', cep: '78000000' },
        userId: usuario.id,
      });
    });

    it('vazios viram null (limpar um campo)', async () => {
      await http().put(BASE).send(CADASTRAIS).expect(200);
      const res = await http()
        .put(BASE)
        .send({ nome: 'X', documento: '11222333000181', razaoSocial: '', uf: '', site: '' })
        .expect(200);

      expect(res.body).toMatchObject({ razaoSocial: null, uf: null, site: null, cep: null });
    });

    it('400 com mensagem por campo (CPF, CEP, UF, telefone e site)', async () => {
      const res = await http()
        .put(BASE)
        .send({
          nome: 'X',
          documento: '11222333000181',
          responsavelCpf: '52998224726',
          responsavelTelefone: '123',
          cep: '123',
          uf: 'XX',
          site: 'sem-protocolo',
        })
        .expect(400);

      expect(res.body.details).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ field: 'responsavelCpf', message: 'CPF inválido' }),
          expect.objectContaining({ field: 'responsavelTelefone', message: 'Telefone inválido' }),
          expect.objectContaining({ field: 'cep', message: 'CEP inválido' }),
          expect.objectContaining({ field: 'uf', message: 'UF inválida' }),
          expect.objectContaining({ field: 'site' }),
        ]),
      );
      await expectNoAudit(prisma, { entity: 'Empresa' });
    });
  });

  describe('GET /cep/:cep', () => {
    afterEach(() => {
      jest.restoreAllMocks();
    });

    function simularViaCep(corpo: unknown, ok = true) {
      return jest
        .spyOn(globalThis, 'fetch')
        .mockResolvedValue({ ok, json: () => Promise.resolve(corpo) } as Response);
    }

    it('200 com o endereço do CEP (aceita máscara)', async () => {
      const fetchMock = simularViaCep({
        logradouro: 'Rua Teste',
        bairro: 'Centro',
        localidade: 'Cuiabá',
        uf: 'MT',
      });

      const res = await http().get(`${BASE}/cep/78000-001`).expect(200);

      expect(res.body).toEqual({
        cep: '78000001',
        logradouro: 'Rua Teste',
        bairro: 'Centro',
        cidade: 'Cuiabá',
        uf: 'MT',
      });
      expect(String(fetchMock.mock.calls[0]?.[0])).toContain('/78000001/');
    });

    it('400 quando o CEP não tem 8 dígitos', async () => {
      const res = await http().get(`${BASE}/cep/123`).expect(400);
      expect(res.body.details).toEqual(
        expect.arrayContaining([expect.objectContaining({ message: 'CEP inválido' })]),
      );
    });

    it('404 CEP_NAO_ENCONTRADO quando o ViaCEP responde erro', async () => {
      simularViaCep({ erro: true });
      const res = await http().get(`${BASE}/cep/78000002`).expect(404);
      expect(res.body.code).toBe('CEP_NAO_ENCONTRADO');
    });

    it('503 CEP_SERVICO_INDISPONIVEL quando o ViaCEP falha', async () => {
      jest.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('rede'));
      const res = await http().get(`${BASE}/cep/78000003`).expect(503);
      expect(res.body.code).toBe('CEP_SERVICO_INDISPONIVEL');
    });
  });

  describe('PUT /logo', () => {
    it('grava, rejeita arquivo de outro uso e remove com null', async () => {
      const logo = await criarArquivo('logo-empresa');
      const outro = await criarArquivo('foto-profissional');

      const ok = await http().put(`${BASE}/logo`).send({ arquivoId: logo.id }).expect(200);
      expect(ok.body.logoArquivoId).toBe(logo.id);
      await expectAudit(prisma, {
        action: 'UPDATE',
        entity: 'Empresa',
        entityId: empresaId,
        after: { logoArquivoId: logo.id },
        userId: usuario.id,
      });

      const errado = await http().put(`${BASE}/logo`).send({ arquivoId: outro.id }).expect(400);
      expect(errado.body.code).toBe('ARQUIVO_USO_INVALIDO');

      const removido = await http().put(`${BASE}/logo`).send({ arquivoId: null }).expect(200);
      expect(removido.body.logoArquivoId).toBeNull();
    });

    it('400 para arquivo inexistente', async () => {
      await http()
        .put(`${BASE}/logo`)
        .send({ arquivoId: '00000000-0000-4000-8000-000000000000' })
        .expect(400);
    });
  });

  describe('GET /usuarios', () => {
    it('lista somente os usuários ativos da empresa, sem o de outra empresa', async () => {
      const outraEmpresa = await prisma.empresa.create({
        data: { nome: faker.company.name(), documento: faker.string.numeric(14) },
      });
      await prisma.usuario.create({
        data: {
          empresaId: outraEmpresa.id,
          nome: 'De Outra Empresa',
          email: `x.${faker.string.uuid()}@ex.com`,
        },
      });
      await prisma.usuario.create({
        data: {
          empresaId,
          nome: 'Excluído',
          email: `y.${faker.string.uuid()}@ex.com`,
          deletedAt: new Date(),
        },
      });

      const res = await http().get(`${BASE}/usuarios`).expect(200);

      const lista = res.body.data.map(usuarioResumoSchema.parse.bind(usuarioResumoSchema));
      const emails = lista.map((u: { email: string }) => u.email);
      const nomes = lista.map((u: { nome: string }) => u.nome);
      expect(emails).toContain(usuario.email);
      expect(nomes).not.toContain('De Outra Empresa');
      expect(nomes).not.toContain('Excluído');
    });
  });

  describe('Horários', () => {
    it('GET sem configuração: os 7 dias vêm fechados', async () => {
      const res = await http().get(`${BASE}/horarios`).expect(200);

      const dias = res.body.data.map(diaHorarioSchema.parse.bind(diaHorarioSchema));
      expect(dias).toHaveLength(7);
      expect(dias.every((d: DiaHorario) => d.fechado)).toBe(true);
    });

    it('PUT substitui a semana inteira e audita; GET reflete a troca', async () => {
      const dias = Array.from({ length: 7 }, (_, dia) =>
        dia === 0 ? { diaSemana: 0, fechado: true } : diaAberto(dia),
      );

      const res = await http().put(`${BASE}/horarios`).send({ dias }).expect(200);

      expect(res.body.data).toHaveLength(7);
      const segunda = res.body.data.find((d: DiaHorario) => d.diaSemana === 1);
      expect(segunda).toMatchObject({ fechado: false, abre: '08:00', fecha: '18:00' });
      expect(segunda.intervalos).toHaveLength(1);
      await expectAudit(prisma, {
        action: 'UPDATE',
        entity: 'HorarioFuncionamento',
        entityId: empresaId,
        userId: usuario.id,
      });

      const relido = await http().get(`${BASE}/horarios`).expect(200);
      expect(relido.body.data.find((d: DiaHorario) => d.diaSemana === 1)).toMatchObject({
        abre: '08:00',
        fecha: '18:00',
      });
    });

    it('400 quando falta abre/fecha de um dia aberto ou a pausa fica fora do expediente', async () => {
      const dias = Array.from({ length: 7 }, (_, dia) =>
        dia === 1 ? { diaSemana: 1, fechado: false } : { diaSemana: dia, fechado: true },
      );

      const res = await http().put(`${BASE}/horarios`).send({ dias }).expect(400);

      expect(res.body.details).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            field: 'dias.1.abre',
            message: 'Informe o horário de abertura',
          }),
          expect.objectContaining({
            field: 'dias.1.fecha',
            message: 'Informe o horário de fechamento',
          }),
        ]),
      );
    });

    it('400 quando falta algum dia da semana', async () => {
      const dias = Array.from({ length: 6 }, (_, dia) => ({ diaSemana: dia, fechado: true }));

      await http().put(`${BASE}/horarios`).send({ dias }).expect(400);
    });
  });

  describe('acesso', () => {
    const ROTAS = [
      { metodo: 'get', caminho: BASE, permissao: 'ver' },
      { metodo: 'put', caminho: BASE, permissao: 'editar' },
      { metodo: 'get', caminho: `${BASE}/cep/01001000`, permissao: 'editar' },
      { metodo: 'put', caminho: `${BASE}/logo`, permissao: 'editar' },
      { metodo: 'get', caminho: `${BASE}/usuarios`, permissao: 'ver' },
      { metodo: 'get', caminho: `${BASE}/horarios`, permissao: 'ver' },
      { metodo: 'put', caminho: `${BASE}/horarios`, permissao: 'editar' },
    ] as const;

    it.each(ROTAS)('$metodo $caminho sem token responde 401', async ({ metodo, caminho }) => {
      const res = await request(app.getHttpServer())[metodo](caminho).send({}).expect(401);
      expect(res.body).toMatchObject({ statusCode: 401, code: 'UNAUTHORIZED' });
    });

    it.each(ROTAS)(
      '$metodo $caminho sem a permissão $permissao responde 403',
      async ({ metodo, caminho, permissao }) => {
        const outras = PERMISSOES.filter((p) => !p.endsWith(`.${permissao}`));
        const semPermissao = await criarUsuarioTeste(app, { permissoes: outras, empresaId });

        const res = await comUsuario(app, semPermissao)[metodo](caminho).send({}).expect(403);
        expect(res.body).toMatchObject({ code: 'FORBIDDEN', message: 'Sem permissão' });
      },
    );
  });
});

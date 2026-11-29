import type { INestApplication } from '@nestjs/common';
import {
  apiErrorSchema,
  conversaAssistenteDetalheSchema,
  listaConversasAssistenteSchema,
  respostaAssistenteSchema,
  type Permissao,
} from '@torres/shared';
import request from 'supertest';
import { PrismaService } from '../../src/common/prisma/prisma.service';
import {
  PERGUNTAS_POR_MINUTO,
  ASSISTENTE_INDISPONIVEL,
  ASSISTENTE_LIMITE_EXCEDIDO,
} from '../../src/modules/painel/assistente/assistente.service';
import {
  PROVEDOR_IA,
  ProvedorIaIndisponivelError,
  type EntradaProvedorIa,
  type ProvedorIa,
} from '../../src/modules/painel/assistente/provedor-ia';
import { comUsuario, criarUsuarioTeste } from '../utils/auth';
import { createE2eApp } from '../utils/create-e2e-app';
import { truncateAll } from '../utils/database';
import { expectAudit, expectNoAudit } from '../utils/expect-audit';

const CONVERSAS = '/api/painel/assistente/conversas';
const PERGUNTAS = '/api/painel/assistente/perguntas';
const TUDO: readonly Permissao[] = [
  'painel.busca-inteligente.ver',
  'painel.busca-inteligente.criar',
  'painel.busca-inteligente.excluir',
];

/** Provedor falso: guarda o que recebeu e responde com um texto fixo (ou falha). */
class ProvedorFalso implements ProvedorIa {
  entradas: EntradaProvedorIa[] = [];
  falhar = false;
  resposta = 'Resposta de teste.';
  /** Ferramenta executada a cada pergunta, para conferir escopo e permissão. */
  executar: string | null = null;
  resultados: unknown[] = [];

  async responder(entrada: EntradaProvedorIa): Promise<string> {
    this.entradas.push(entrada);
    if (this.falhar) throw new ProvedorIaIndisponivelError('falha simulada');
    if (this.executar) {
      const ferramenta = entrada.ferramentas.find((f) => f.nome === this.executar);
      if (ferramenta) this.resultados.push(await ferramenta.executar({}));
    }
    return this.resposta;
  }
}

describe('Painel: Assistente Inteligente (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const provedor = new ProvedorFalso();

  beforeAll(async () => {
    app = await createE2eApp({}, (b) => b.overrideProvider(PROVEDOR_IA).useValue(provedor));
    prisma = app.get(PrismaService);
  });

  beforeEach(async () => {
    await truncateAll(prisma);
    Object.assign(provedor, {
      entradas: [],
      falhar: false,
      resposta: 'Resposta de teste.',
      executar: null,
      resultados: [],
    });
  });

  afterAll(async () => {
    await app.close();
  });

  const perguntar = (usuario: Awaited<ReturnType<typeof criarUsuarioTeste>>, corpo: unknown) =>
    comUsuario(app, usuario)
      .post(PERGUNTAS)
      .send(corpo as object);

  describe('POST /perguntas', () => {
    it('abre uma conversa, responde e audita só com ids', async () => {
      const usuario = await criarUsuarioTeste(app, { permissoes: TUDO });
      const pergunta = 'Quantos agendamentos temos hoje?';

      const res = await perguntar(usuario, { pergunta }).expect(201);

      const corpo = respostaAssistenteSchema.parse(res.body);
      expect(corpo.conversa.titulo).toBe(pergunta);
      expect(corpo.pergunta).toMatchObject({ papel: 'USUARIO', conteudo: pergunta });
      expect(corpo.resposta).toMatchObject({ papel: 'ASSISTENTE', conteudo: 'Resposta de teste.' });
      expect(provedor.entradas[0]?.historico).toEqual([{ papel: 'user', conteudo: pergunta }]);

      const registro = await expectAudit(prisma, {
        action: 'CREATE',
        entity: 'ConversaAssistente',
        entityId: corpo.conversa.id,
        userId: usuario.id,
        after: {
          conversaId: corpo.conversa.id,
          conversaNova: true,
          perguntaId: corpo.pergunta.id,
          respostaId: corpo.resposta.id,
        },
      });
      // O texto da conversa pode ter dado pessoal: não pode estar no audit_log.
      expect(JSON.stringify(registro)).not.toContain(pergunta);
      expect(JSON.stringify(registro)).not.toContain('Resposta de teste.');
    });

    it('continua a conversa e manda o histórico ao provedor', async () => {
      const usuario = await criarUsuarioTeste(app, { permissoes: TUDO });
      const primeira = respostaAssistenteSchema.parse(
        (await perguntar(usuario, { pergunta: 'Primeira' }).expect(201)).body,
      );

      const res = await perguntar(usuario, {
        conversaId: primeira.conversa.id,
        pergunta: 'Segunda',
      }).expect(201);

      expect(respostaAssistenteSchema.parse(res.body).conversa.id).toBe(primeira.conversa.id);
      expect(provedor.entradas[1]?.historico).toEqual([
        { papel: 'user', conteudo: 'Primeira' },
        { papel: 'assistant', conteudo: 'Resposta de teste.' },
        { papel: 'user', conteudo: 'Segunda' },
      ]);
      expect(await prisma.mensagemAssistente.count()).toBe(4);
      expect(await prisma.conversaAssistente.count()).toBe(1);
    });

    it('400 com pergunta vazia, longa ou campo extra', async () => {
      const usuario = await criarUsuarioTeste(app, { permissoes: TUDO });

      const vazia = await perguntar(usuario, { pergunta: '   ' }).expect(400);
      expect(apiErrorSchema.parse(vazia.body).details).toMatchObject([
        { field: 'pergunta', message: 'Pergunta é obrigatória.' },
      ]);
      await perguntar(usuario, { pergunta: 'x'.repeat(1001) }).expect(400);
      await perguntar(usuario, { pergunta: 'Oi', extra: true }).expect(400);
      expect(provedor.entradas).toHaveLength(0);
    });

    it('401 sem login e 403 sem a permissão de criar', async () => {
      await request(app.getHttpServer()).post(PERGUNTAS).send({ pergunta: 'Oi' }).expect(401);
      const somenteVer = await criarUsuarioTeste(app, {
        permissoes: ['painel.busca-inteligente.ver'],
      });

      await perguntar(somenteVer, { pergunta: 'Oi' }).expect(403);
      expect(await prisma.conversaAssistente.count()).toBe(0);
    });

    it('404 em conversa de outro usuário, sem chamar o provedor', async () => {
      const dono = await criarUsuarioTeste(app, { permissoes: TUDO });
      const outro = await criarUsuarioTeste(app, { permissoes: TUDO });
      const { conversa } = respostaAssistenteSchema.parse(
        (await perguntar(dono, { pergunta: 'Minha' }).expect(201)).body,
      );
      provedor.entradas = [];

      await perguntar(outro, { conversaId: conversa.id, pergunta: 'Invasão' }).expect(404);

      expect(provedor.entradas).toHaveLength(0);
      expect(await prisma.mensagemAssistente.count()).toBe(2);
    });

    it('503 quando o provedor falha, sem gravar conversa nem auditoria', async () => {
      const usuario = await criarUsuarioTeste(app, { permissoes: TUDO });
      provedor.falhar = true;

      const res = await perguntar(usuario, { pergunta: 'Oi' }).expect(503);

      expect(apiErrorSchema.parse(res.body).code).toBe(ASSISTENTE_INDISPONIVEL);
      expect(await prisma.conversaAssistente.count()).toBe(0);
      await expectNoAudit(prisma, { entity: 'ConversaAssistente' });
    });

    it('429 depois do limite de perguntas por minuto', async () => {
      const usuario = await criarUsuarioTeste(app, { permissoes: TUDO });
      for (let i = 0; i < PERGUNTAS_POR_MINUTO; i++) {
        await perguntar(usuario, { pergunta: `Pergunta ${i}` }).expect(201);
      }

      const res = await perguntar(usuario, { pergunta: 'Mais uma' }).expect(429);

      expect(apiErrorSchema.parse(res.body).code).toBe(ASSISTENTE_LIMITE_EXCEDIDO);
    });
  });

  describe('ferramentas oferecidas ao modelo', () => {
    const nomes = () => provedor.entradas[0]?.ferramentas.map((f) => f.nome);

    it('só a agenda para quem não vê os indicadores financeiros', async () => {
      const usuario = await criarUsuarioTeste(app, { permissoes: TUDO });
      await perguntar(usuario, { pergunta: 'Oi' }).expect(201);
      expect(nomes()).toEqual(['agendamentos_hoje']);
    });

    it('inclui o faturamento com a permissão financeira', async () => {
      const usuario = await criarUsuarioTeste(app, {
        permissoes: [...TUDO, 'financeiro.indicadores.ver'],
      });
      await perguntar(usuario, { pergunta: 'Oi' }).expect(201);
      expect(nomes()).toEqual(['agendamentos_hoje', 'faturamento_mes']);
    });

    it('perfil restrito a profissionais não recebe o faturamento, mesmo com a permissão', async () => {
      const profissional = await prisma.profissional.create({ data: { nome: 'Dra. Teste' } });
      const usuario = await criarUsuarioTeste(app, {
        permissoes: [...TUDO, 'financeiro.indicadores.ver'],
        escopoDados: 'PROFISSIONAIS_VINCULADOS',
        profissionalIds: [profissional.id],
      });
      await perguntar(usuario, { pergunta: 'Oi' }).expect(201);
      expect(nomes()).toEqual(['agendamentos_hoje']);
    });

    it('agendamentos de hoje respeitam o escopo do usuário', async () => {
      const paciente = await prisma.paciente.create({ data: { nome: 'Paciente Teste' } });
      const sala = await prisma.sala.create({ data: { nome: 'Sala 1' } });
      const [meu, outro] = await Promise.all(
        ['Dra. Minha', 'Dr. Outro'].map((nome) => prisma.profissional.create({ data: { nome } })),
      );
      const agora = new Date();
      for (const profissional of [meu!, meu!, outro!]) {
        await prisma.agendamento.create({
          data: {
            pacienteId: paciente.id,
            profissionalId: profissional.id,
            salaId: sala.id,
            inicio: agora,
          },
        });
      }
      provedor.executar = 'agendamentos_hoje';

      const restrito = await criarUsuarioTeste(app, {
        permissoes: TUDO,
        escopoDados: 'PROFISSIONAIS_VINCULADOS',
        profissionalIds: [meu!.id],
      });
      await perguntar(restrito, { pergunta: 'Quantos hoje?' }).expect(201);
      const geral = await criarUsuarioTeste(app, { permissoes: TUDO });
      await perguntar(geral, { pergunta: 'Quantos hoje?' }).expect(201);

      expect(provedor.resultados).toMatchObject([{ agendados: 2 }, { agendados: 3 }]);
    });
  });

  describe('GET /conversas', () => {
    it('lista só as conversas do usuário, da mais recente para a mais antiga', async () => {
      const usuario = await criarUsuarioTeste(app, { permissoes: TUDO });
      const outro = await criarUsuarioTeste(app, { permissoes: TUDO });
      await perguntar(usuario, { pergunta: 'Antiga' }).expect(201);
      await perguntar(outro, { pergunta: 'De outro usuário' }).expect(201);
      await perguntar(usuario, { pergunta: 'Recente' }).expect(201);

      const res = await comUsuario(app, usuario).get(CONVERSAS).expect(200);

      const { data } = listaConversasAssistenteSchema.parse(res.body);
      expect(data.map((c) => c.titulo)).toEqual(['Recente', 'Antiga']);
    });

    it('403 sem a permissão de ver', async () => {
      await comUsuario(app, await criarUsuarioTeste(app))
        .get(CONVERSAS)
        .expect(403);
    });
  });

  describe('GET /conversas/:id', () => {
    it('traz as mensagens em ordem', async () => {
      const usuario = await criarUsuarioTeste(app, { permissoes: TUDO });
      const { conversa } = respostaAssistenteSchema.parse(
        (await perguntar(usuario, { pergunta: 'Oi' }).expect(201)).body,
      );

      const res = await comUsuario(app, usuario).get(`${CONVERSAS}/${conversa.id}`).expect(200);

      const detalhe = conversaAssistenteDetalheSchema.parse(res.body);
      expect(detalhe.mensagens.map((m) => m.papel)).toEqual(['USUARIO', 'ASSISTENTE']);
    });

    it('404 para conversa de outro usuário ou inexistente; 400 para id inválido', async () => {
      const dono = await criarUsuarioTeste(app, { permissoes: TUDO });
      const outro = await criarUsuarioTeste(app, { permissoes: TUDO });
      const { conversa } = respostaAssistenteSchema.parse(
        (await perguntar(dono, { pergunta: 'Oi' }).expect(201)).body,
      );

      await comUsuario(app, outro).get(`${CONVERSAS}/${conversa.id}`).expect(404);
      await comUsuario(app, dono)
        .get(`${CONVERSAS}/00000000-0000-4000-8000-000000000000`)
        .expect(404);
      await comUsuario(app, dono).get(`${CONVERSAS}/nao-e-uuid`).expect(400);
    });
  });

  describe('DELETE /conversas/:id', () => {
    it('exclui logicamente e audita só o id', async () => {
      const usuario = await criarUsuarioTeste(app, { permissoes: TUDO });
      const { conversa } = respostaAssistenteSchema.parse(
        (await perguntar(usuario, { pergunta: 'Texto sigiloso' }).expect(201)).body,
      );

      await comUsuario(app, usuario).delete(`${CONVERSAS}/${conversa.id}`).expect(204);

      const registro = await expectAudit(prisma, {
        action: 'DELETE',
        entity: 'ConversaAssistente',
        entityId: conversa.id,
        userId: usuario.id,
        before: { id: conversa.id },
        after: null,
      });
      expect(JSON.stringify(registro)).not.toContain('Texto sigiloso');
      await comUsuario(app, usuario).get(`${CONVERSAS}/${conversa.id}`).expect(404);
      const { data } = listaConversasAssistenteSchema.parse(
        (await comUsuario(app, usuario).get(CONVERSAS).expect(200)).body,
      );
      expect(data).toHaveLength(0);
      expect(await prisma.conversaAssistente.count({ where: { deletedAt: { not: null } } })).toBe(
        1,
      );
    });

    it('404 em conversa de outro usuário, sem auditar', async () => {
      const dono = await criarUsuarioTeste(app, { permissoes: TUDO });
      const outro = await criarUsuarioTeste(app, { permissoes: TUDO });
      const { conversa } = respostaAssistenteSchema.parse(
        (await perguntar(dono, { pergunta: 'Oi' }).expect(201)).body,
      );

      await comUsuario(app, outro).delete(`${CONVERSAS}/${conversa.id}`).expect(404);

      await expectNoAudit(prisma, { entity: 'ConversaAssistente', action: 'DELETE' });
      expect(await prisma.conversaAssistente.count({ where: { deletedAt: null } })).toBe(1);
    });

    it('403 sem a permissão de excluir', async () => {
      const usuario = await criarUsuarioTeste(app, {
        permissoes: ['painel.busca-inteligente.ver', 'painel.busca-inteligente.criar'],
      });
      const { conversa } = respostaAssistenteSchema.parse(
        (await perguntar(usuario, { pergunta: 'Oi' }).expect(201)).body,
      );

      await comUsuario(app, usuario).delete(`${CONVERSAS}/${conversa.id}`).expect(403);
    });
  });
});

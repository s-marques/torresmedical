import type { TransactionHost } from '@nestjs-cls/transactional';
import type { AuditService } from '../../../common/audit/audit.service';
import { SegredosService } from '../../../common/crypto/segredos.service';
import type { PrismaAdapter } from '../../../common/prisma/prisma-transaction';
import { IntegracoesWhatsappService } from './integracoes-whatsapp.service';

jest.mock('@nestjs-cls/transactional', () => ({
  ...jest.requireActual('@nestjs-cls/transactional'),
  Transactional: () => () => undefined,
}));

const ID = '0b9c1f7e-1a2b-4c3d-8e9f-0a1b2c3d4e5f';
const DATA = new Date('2026-12-14T12:00:00.000Z');
const BASE_URL = 'http://dinastiapi:8080';
const TOKEN = 'token-admin-de-teste-1234';

const segredos = new SegredosService({ SECRETS_ENCRYPTION_KEY: 'k'.repeat(32) });

function registro(extra: Partial<{ token: string; baseUrl: string }> = {}) {
  return {
    id: ID,
    provedor: 'DINASTI_API',
    baseUrl: BASE_URL,
    token: segredos.cifrar(TOKEN),
    createdAt: DATA,
    updatedAt: DATA,
    ...extra,
  };
}

function setup(atual: ReturnType<typeof registro> | null = null) {
  const integracaoWhatsapp = {
    findMany: jest.fn().mockResolvedValue(atual ? [atual] : []),
    findUnique: jest.fn().mockResolvedValue(atual),
    create: jest.fn().mockImplementation(({ data }) => ({ ...registro(), ...data })),
    update: jest.fn().mockImplementation(({ data }) => ({ ...atual, ...data })),
    delete: jest.fn().mockResolvedValue(atual),
  };
  const txHost = { tx: { integracaoWhatsapp } } as unknown as TransactionHost<PrismaAdapter>;
  const audit = { record: jest.fn().mockResolvedValue(undefined) };
  const service = new IntegracoesWhatsappService(
    txHost,
    segredos,
    audit as unknown as AuditService,
  );
  return { service, integracaoWhatsapp, audit };
}

function resposta(status: number): Response {
  return new Response(null, { status });
}

describe('IntegracoesWhatsappService', () => {
  afterEach(() => jest.restoreAllMocks());

  describe('listar', () => {
    it('sempre os dois provedores; o token não volta, só se está definido e o final', async () => {
      const { service } = setup(registro());

      expect(await service.listar()).toEqual([
        {
          provedor: 'DINASTI_API',
          configurado: true,
          baseUrl: BASE_URL,
          tokenDefinido: true,
          tokenFinal: '1234',
          updatedAt: DATA.toISOString(),
        },
        {
          provedor: 'EVOLUTION_GO',
          configurado: false,
          baseUrl: null,
          tokenDefinido: false,
          tokenFinal: null,
          updatedAt: null,
        },
      ]);
    });

    it('token curto não mostra o final', async () => {
      const { service } = setup(registro({ token: segredos.cifrar('abc12345') }));

      const [dinasti] = await service.listar();

      expect(dinasti).toMatchObject({ tokenDefinido: true, tokenFinal: null });
    });
  });

  describe('salvar', () => {
    it('cria com o token cifrado e audita CREATE', async () => {
      const { service, integracaoWhatsapp, audit } = setup();

      const dto = await service.salvar('EVOLUTION_GO', { baseUrl: BASE_URL, token: TOKEN });

      const { data } = integracaoWhatsapp.create.mock.calls[0][0];
      expect(data).toMatchObject({ provedor: 'EVOLUTION_GO', baseUrl: BASE_URL });
      expect(data.token).not.toContain(TOKEN);
      expect(segredos.decifrar(data.token)).toBe(TOKEN);
      expect(dto).toMatchObject({
        provedor: 'EVOLUTION_GO',
        configurado: true,
        tokenFinal: '1234',
      });
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'CREATE', entity: 'IntegracaoWhatsapp', before: null }),
      );
    });

    it('token em branco mantém o atual e audita UPDATE com o antes', async () => {
      const atual = registro();
      const { service, integracaoWhatsapp, audit } = setup(atual);

      await service.salvar('DINASTI_API', { baseUrl: 'http://novo:8080', token: null });

      expect(integracaoWhatsapp.update).toHaveBeenCalledWith({
        where: { id: ID },
        data: { baseUrl: 'http://novo:8080', token: atual.token },
      });
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'UPDATE', entityId: ID, before: atual }),
      );
    });

    it('400 sem token na primeira configuração', async () => {
      const { service, integracaoWhatsapp } = setup();

      await expect(
        service.salvar('DINASTI_API', { baseUrl: BASE_URL, token: null }),
      ).rejects.toMatchObject({ response: { code: 'INTEGRACAO_WHATSAPP_TOKEN_OBRIGATORIO' } });
      expect(integracaoWhatsapp.create).not.toHaveBeenCalled();
    });
  });

  describe('remover', () => {
    it('apaga e audita DELETE', async () => {
      const atual = registro();
      const { service, integracaoWhatsapp, audit } = setup(atual);

      const dto = await service.remover('DINASTI_API');

      expect(integracaoWhatsapp.delete).toHaveBeenCalledWith({ where: { id: ID } });
      expect(dto.configurado).toBe(false);
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'DELETE', entityId: ID, before: atual }),
      );
    });

    it('404 sem configuração', async () => {
      await expect(setup().service.remover('DINASTI_API')).rejects.toMatchObject({
        status: 404,
        response: { code: 'INTEGRACAO_WHATSAPP_NAO_CONFIGURADA' },
      });
    });
  });

  describe('conexao', () => {
    it('devolve a URL e o token decifrado; null sem configuração', async () => {
      expect(await setup(registro()).service.conexao('DINASTI_API')).toEqual({
        baseUrl: BASE_URL,
        token: TOKEN,
      });
      expect(await setup().service.conexao('DINASTI_API')).toBeNull();
    });

    it('422 quando o token não decifra (chave trocada)', async () => {
      const outraChave = new SegredosService({ SECRETS_ENCRYPTION_KEY: 'z'.repeat(32) });
      const { service } = setup(registro({ token: outraChave.cifrar(TOKEN) }));

      await expect(service.conexao('DINASTI_API')).rejects.toMatchObject({
        status: 422,
        response: { code: 'INTEGRACAO_WHATSAPP_TOKEN_ILEGIVEL' },
      });
    });
  });

  describe('testar', () => {
    it('DinastiAPI: /health e /admin/instances/status com Authorization', async () => {
      const fetch = jest
        .spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce(resposta(200))
        .mockResolvedValueOnce(resposta(200));

      const teste = await setup(registro()).service.testar('DINASTI_API');

      expect(teste).toEqual({ ok: true, resultado: 'OK', httpStatus: 200 });
      expect(fetch.mock.calls[0]?.[0]).toBe(`${BASE_URL}/health`);
      expect(fetch.mock.calls[1]?.[0]).toBe(`${BASE_URL}/admin/instances/status`);
      expect(fetch.mock.calls[1]?.[1]).toMatchObject({
        headers: { Authorization: TOKEN },
        redirect: 'manual',
      });
    });

    it('Evolution Go: /server/ok e /instance/all com apikey', async () => {
      const fetch = jest
        .spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce(resposta(200))
        .mockResolvedValueOnce(resposta(200));
      const atual = { ...registro(), provedor: 'EVOLUTION_GO' };

      await setup(atual).service.testar('EVOLUTION_GO');

      expect(fetch.mock.calls[0]?.[0]).toBe(`${BASE_URL}/server/ok`);
      expect(fetch.mock.calls[1]?.[0]).toBe(`${BASE_URL}/instance/all`);
      expect(fetch.mock.calls[1]?.[1]).toMatchObject({ headers: { apikey: TOKEN } });
    });

    it.each([
      [401, 'NAO_AUTORIZADO'],
      [403, 'NAO_AUTORIZADO'],
      [503, 'INDISPONIVEL'],
      [500, 'ERRO_HTTP'],
      [302, 'ERRO_HTTP'],
    ])('rota autenticada %i → %s', async (status, esperado) => {
      jest
        .spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce(resposta(200))
        .mockResolvedValueOnce(resposta(status));

      const teste = await setup(registro()).service.testar('DINASTI_API');

      expect(teste).toEqual({ ok: false, resultado: esperado, httpStatus: status });
    });

    it('saúde fora do ar → INDISPONIVEL, sem chamar a rota autenticada', async () => {
      const fetch = jest.spyOn(globalThis, 'fetch').mockResolvedValueOnce(resposta(503));

      const teste = await setup(registro()).service.testar('DINASTI_API');

      expect(teste).toEqual({ ok: false, resultado: 'INDISPONIVEL', httpStatus: 503 });
      expect(fetch).toHaveBeenCalledTimes(1);
    });

    it('sem resposta (rede ou timeout) → SEM_RESPOSTA', async () => {
      jest.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new TypeError('fetch failed'));

      const teste = await setup(registro()).service.testar('DINASTI_API');

      expect(teste).toEqual({ ok: false, resultado: 'SEM_RESPOSTA', httpStatus: null });
    });

    it('queda na rota autenticada → SEM_RESPOSTA', async () => {
      jest
        .spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce(resposta(200))
        .mockRejectedValueOnce(new Error('timeout'));

      const teste = await setup(registro()).service.testar('DINASTI_API');

      expect(teste.resultado).toBe('SEM_RESPOSTA');
    });

    it('404 sem configuração', async () => {
      await expect(setup().service.testar('EVOLUTION_GO')).rejects.toMatchObject({
        status: 404,
      });
    });
  });
});

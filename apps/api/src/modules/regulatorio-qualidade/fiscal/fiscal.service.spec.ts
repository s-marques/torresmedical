import type { TransactionHost } from '@nestjs-cls/transactional';
import { CONFIGURACAO_FISCAL_PADRAO, configuracaoFiscalInputSchema } from '@torres/shared';
import type { AuditService } from '../../../common/audit/audit.service';
import type { ExportService } from '../../../common/export/export.service';
import type { PrismaAdapter } from '../../../common/prisma/prisma-transaction';
import {
  FiscalService,
  NOTA_FISCAL_EXPORT_DEFINITIONS,
  toConfiguracaoDto,
  toNotaDto,
} from './fiscal.service';

jest.mock('@nestjs-cls/transactional', () => ({
  ...jest.requireActual('@nestjs-cls/transactional'),
  Transactional: () => () => undefined,
}));

const EMPRESA = '0b9c1f7e-1a2b-4c3d-8e9f-0a1b2c3d4e66';
const DATA = new Date('2026-11-30T12:00:00.000Z');

const NOTA = {
  id: '1b9c1f7e-1a2b-4c3d-8e9f-0a1b2c3d4e66',
  tipo: 'NFE',
  numero: 7,
  serie: '1',
  clienteNome: 'Cliente Teste',
  valorTotal: { toString: () => '123.45' },
  status: 'PENDENTE',
  dataEmissao: null,
  createdAt: DATA,
  updatedAt: DATA,
  deletedAt: null,
};

const CONFIG = {
  id: '2b9c1f7e-1a2b-4c3d-8e9f-0a1b2c3d4e66',
  empresaId: EMPRESA,
  ambiente: 'PRODUCAO',
  regimeTributario: 'SIMPLES_NACIONAL',
  inscricaoEstadual: null,
  inscricaoMunicipal: null,
  codigoMunicipioIbge: null,
  cnaePrincipal: null,
  serieNfe: 2,
  proximoNumeroNfe: 5,
  serieNfse: 1,
  proximoNumeroNfse: 1,
  cscId: 'abc',
  cscToken: 'segredo-de-teste',
  createdAt: DATA,
  updatedAt: DATA,
};

const ORDEM = { field: 'dataEmissao', direction: 'desc' } as const;

function setup(configExistente: object | null = null) {
  const notaFiscal = {
    findMany: jest.fn().mockResolvedValue([NOTA]),
    count: jest.fn().mockResolvedValue(1),
  };
  const configuracaoFiscal = {
    findUnique: jest.fn().mockResolvedValue(configExistente),
    upsert: jest.fn().mockResolvedValue(CONFIG),
  };
  const txHost = {
    tx: { notaFiscal, configuracaoFiscal },
  } as unknown as TransactionHost<PrismaAdapter>;
  const exportService = {
    ensureWithinLimit: jest.fn(),
    export: jest.fn().mockResolvedValue({ filename: 'notas-fiscais.xlsx' }),
  };
  const audit = { record: jest.fn().mockResolvedValue(undefined) };
  const service = new FiscalService(
    txHost,
    exportService as unknown as ExportService,
    audit as unknown as AuditService,
  );
  return { service, notaFiscal, configuracaoFiscal, exportService, audit };
}

describe('FiscalService', () => {
  it('toNotaDto: converte decimal e datas', () => {
    expect(toNotaDto(NOTA as never)).toMatchObject({
      tipo: 'NFE',
      numero: 7,
      valorTotal: 123.45,
      dataEmissao: null,
      createdAt: DATA.toISOString(),
    });
  });

  it('toConfiguracaoDto: nunca expõe o CSC Token, só se está definido', () => {
    const dto = toConfiguracaoDto(CONFIG as never);
    expect(dto.cscTokenDefinido).toBe(true);
    expect(JSON.stringify(dto)).not.toContain('segredo-de-teste');
    expect(toConfiguracaoDto({ ...CONFIG, cscToken: null } as never).cscTokenDefinido).toBe(false);
  });

  describe('listNotas', () => {
    it('sem filtros exclui as notas apagadas', async () => {
      const { service, notaFiscal } = setup();

      const page = await service.listNotas({
        page: 1,
        pageSize: 10,
        sort: ORDEM,
        search: undefined,
      });

      expect(page.data).toHaveLength(1);
      expect(notaFiscal.count).toHaveBeenCalledWith({ where: { deletedAt: null } });
    });

    it('tipo e status entram no where', async () => {
      const { service, notaFiscal } = setup();

      await service.listNotas({
        page: 1,
        pageSize: 10,
        sort: ORDEM,
        search: undefined,
        tipo: 'NFE',
        status: 'PENDENTE',
      });

      expect(notaFiscal.count).toHaveBeenCalledWith({
        where: { deletedAt: null, tipo: 'NFE', status: 'PENDENTE' },
      });
    });

    it('busca de texto procura no cliente e na série; número entra também no Número', async () => {
      const { service, notaFiscal } = setup();

      await service.listNotas({ page: 1, pageSize: 10, sort: ORDEM, search: 'ana' });
      await service.listNotas({ page: 1, pageSize: 10, sort: ORDEM, search: '42' });

      const [texto, numero] = notaFiscal.count.mock.calls.map(([arg]) => arg.where.OR);
      expect(texto).toHaveLength(2);
      expect(numero).toEqual(expect.arrayContaining([{ numero: 42 }]));
      expect(numero).toHaveLength(3);
    });
  });

  it('exportNotas: valida o limite, usa os filtros e as colunas pedidas', async () => {
    const { service, exportService } = setup();

    await service.exportNotas({
      format: 'xlsx',
      sort: ORDEM,
      search: undefined,
      tipo: 'NFSE',
      columns: ['tipo', 'valorTotal'],
    });

    expect(exportService.ensureWithinLimit).toHaveBeenCalledWith(1);
    expect(exportService.export).toHaveBeenCalledWith(
      expect.objectContaining({
        format: 'xlsx',
        filename: 'notas-fiscais',
        columns: NOTA_FISCAL_EXPORT_DEFINITIONS.filter((c) =>
          ['tipo', 'valorTotal'].includes(c.key),
        ),
      }),
    );
  });

  describe('obterConfiguracao', () => {
    it('sem registro devolve os padrões sem gravar', async () => {
      const { service, configuracaoFiscal } = setup(null);

      expect(await service.obterConfiguracao(EMPRESA)).toEqual({
        ...CONFIGURACAO_FISCAL_PADRAO,
        updatedAt: null,
      });
      expect(configuracaoFiscal.upsert).not.toHaveBeenCalled();
    });
  });

  describe('salvarConfiguracao', () => {
    const entrada = (extra: object = {}) =>
      configuracaoFiscalInputSchema.parse({
        ambiente: 'PRODUCAO',
        regimeTributario: 'SIMPLES_NACIONAL',
        serieNfe: 2,
        proximoNumeroNfe: 5,
        serieNfse: 1,
        proximoNumeroNfse: 1,
        ...extra,
      });

    it('primeira vez: cria e audita CREATE sem before', async () => {
      const { service, configuracaoFiscal, audit } = setup(null);

      await service.salvarConfiguracao(EMPRESA, entrada({ cscToken: 'novo' }));

      expect(configuracaoFiscal.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { empresaId: EMPRESA },
          create: expect.objectContaining({ empresaId: EMPRESA, cscToken: 'novo' }),
        }),
      );
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'CREATE', entity: 'ConfiguracaoFiscal', before: null }),
      );
    });

    it('já existe: audita UPDATE com before e after e não troca o CSC Token vazio', async () => {
      const { service, configuracaoFiscal, audit } = setup(CONFIG);

      await service.salvarConfiguracao(EMPRESA, entrada());

      const { update } = configuracaoFiscal.upsert.mock.calls[0][0];
      expect(update).not.toHaveProperty('cscToken');
      expect(audit.record).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'UPDATE',
          entityId: CONFIG.id,
          before: CONFIG,
          after: CONFIG,
        }),
      );
    });
  });
});

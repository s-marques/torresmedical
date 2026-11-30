import type { TransactionHost } from '@nestjs-cls/transactional';
import type { PrismaAdapter } from '../../../../common/prisma/prisma-transaction';
import type { AtividadesService } from '../../atividades/atividades.service';
import type { CrmConfigService } from '../../pipeline/crm-config.service';
import type { NegociosService } from '../../pipeline/negocios.service';
import {
  HORA_PROXIMA_ACAO_LEAD,
  LeadsWhatsappService,
  TITULO_PROXIMA_ACAO_LEAD,
} from './leads-whatsapp.service';

const CONVERSA = 'c0000000-0000-4000-8000-000000000001';
const ESTAGIO = 'e0000000-0000-4000-8000-000000000001';
const ORIGEM = 'f0000000-0000-4000-8000-000000000001';

function setup(opcoes: { existente?: boolean; origem?: boolean } = {}) {
  const negocio = {
    findFirst: jest.fn().mockResolvedValue(opcoes.existente ? { id: 'neg-antigo' } : null),
    update: jest.fn().mockResolvedValue(undefined),
  };
  const origemCliente = {
    findFirst: jest.fn().mockResolvedValue(opcoes.origem === false ? null : { id: ORIGEM }),
  };
  const negocios = { create: jest.fn().mockResolvedValue({ id: 'neg-novo' }) };
  const atividades = { agendarDoNegocio: jest.fn().mockResolvedValue({}) };
  const crm = { primeiroEstagio: jest.fn().mockResolvedValue({ id: ESTAGIO }) };
  const servico = new LeadsWhatsappService(
    { tx: { negocio, origemCliente } } as unknown as TransactionHost<PrismaAdapter>,
    negocios as unknown as NegociosService,
    atividades as unknown as AtividadesService,
    crm as unknown as CrmConfigService,
  );
  return { servico, negocio, negocios, atividades };
}

describe('LeadsWhatsappService', () => {
  it('cria o negócio no primeiro estágio, liga à conversa e agenda a próxima ação', async () => {
    const { servico, negocio, negocios, atividades } = setup();

    const id = await servico.criarParaConversa(CONVERSA, 'Contato Teste', 'sala de fisioterapia');

    expect(id).toBe('neg-novo');
    expect(negocios.create).toHaveBeenCalledWith(
      expect.objectContaining({
        titulo: 'Lead WhatsApp: Contato Teste',
        estagioId: ESTAGIO,
        origemClienteId: ORIGEM,
        observacoes: expect.stringContaining('sala de fisioterapia'),
      }),
    );
    expect(negocio.update).toHaveBeenCalledWith({
      where: { id: 'neg-novo' },
      data: { conversaWhatsappId: CONVERSA },
    });
    expect(atividades.agendarDoNegocio).toHaveBeenCalledWith(
      'neg-novo',
      expect.objectContaining({
        tipo: 'FOLLOW_UP',
        titulo: TITULO_PROXIMA_ACAO_LEAD,
        hora: HORA_PROXIMA_ACAO_LEAD,
        data: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
      }),
    );
  });

  it('não duplica: a conversa que já tem negócio devolve o mesmo', async () => {
    const { servico, negocios, atividades } = setup({ existente: true });
    expect(await servico.criarParaConversa(CONVERSA, null, null)).toBe('neg-antigo');
    expect(negocios.create).not.toHaveBeenCalled();
    expect(atividades.agendarDoNegocio).not.toHaveBeenCalled();
  });

  it('funciona sem a origem "WhatsApp" cadastrada e sem nome do contato', async () => {
    const { servico, negocios } = setup({ origem: false });
    await servico.criarParaConversa(CONVERSA, null, null);
    expect(negocios.create).toHaveBeenCalledWith(
      expect.objectContaining({
        titulo: 'Lead WhatsApp: contato sem nome',
        origemClienteId: null,
      }),
    );
  });
});

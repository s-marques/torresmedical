import type { TransactionHost } from '@nestjs-cls/transactional';
import type { PrismaAdapter } from '../../../../common/prisma/prisma-transaction';
import type { UsuariosService } from '../../../configuracoes-gestao/usuarios/usuarios.service';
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
const USUARIO = 'd0000000-0000-4000-8000-000000000001';

function setup(
  opcoes: { existente?: boolean; origem?: boolean; responsavel?: string; ativo?: boolean } = {},
) {
  const negocio = {
    findFirst: jest.fn().mockResolvedValue(opcoes.existente ? { id: 'neg-antigo' } : null),
    update: jest.fn().mockResolvedValue(undefined),
  };
  const origemCliente = {
    findFirst: jest.fn().mockResolvedValue(opcoes.origem === false ? null : { id: ORIGEM }),
  };
  const negocios = { create: jest.fn().mockResolvedValue({ id: 'neg-novo' }) };
  const configuracaoAtendimentoHumano = {
    findUnique: jest
      .fn()
      .mockResolvedValue(opcoes.responsavel ? { responsavelLeadsId: opcoes.responsavel } : null),
  };
  const usuarios = {
    responsaveis: jest
      .fn()
      .mockResolvedValue(opcoes.ativo === false ? [] : [{ id: USUARIO, nome: 'Usuário Teste' }]),
  };
  const crm = { primeiroEstagio: jest.fn().mockResolvedValue({ id: ESTAGIO }) };
  const servico = new LeadsWhatsappService(
    {
      tx: { negocio, origemCliente, configuracaoAtendimentoHumano },
    } as unknown as TransactionHost<PrismaAdapter>,
    negocios as unknown as NegociosService,
    crm as unknown as CrmConfigService,
    usuarios as unknown as UsuariosService,
  );
  return { servico, negocio, negocios };
}

describe('LeadsWhatsappService', () => {
  it('cria o negócio no primeiro estágio com a próxima ação e liga à conversa', async () => {
    const { servico, negocio, negocios } = setup();

    const id = await servico.criarParaConversa(CONVERSA, 'Contato Teste', 'sala de fisioterapia');

    expect(id).toBe('neg-novo');
    expect(negocios.create).toHaveBeenCalledWith(
      expect.objectContaining({
        titulo: 'Lead WhatsApp: Contato Teste',
        estagioId: ESTAGIO,
        origemClienteId: ORIGEM,
        observacoes: expect.stringContaining('sala de fisioterapia'),
      }),
      expect.objectContaining({
        tipo: 'FOLLOW_UP',
        titulo: TITULO_PROXIMA_ACAO_LEAD,
        hora: HORA_PROXIMA_ACAO_LEAD,
        data: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
        responsavelId: null,
      }),
    );
    expect(negocio.update).toHaveBeenCalledWith({
      where: { id: 'neg-novo' },
      data: { conversaWhatsappId: CONVERSA },
    });
  });

  it.each([
    ['usa o responsável padrão configurado', true, USUARIO],
    ['ignora o responsável padrão inativo', false, null],
  ])('%s', async (_caso, ativo, esperado) => {
    const { servico, negocios } = setup({ responsavel: USUARIO, ativo });
    await servico.criarParaConversa(CONVERSA, null, null);
    expect(negocios.create.mock.calls[0]?.[1]).toMatchObject({ responsavelId: esperado });
  });

  it('não duplica: a conversa que já tem negócio devolve o mesmo', async () => {
    const { servico, negocios } = setup({ existente: true });
    expect(await servico.criarParaConversa(CONVERSA, null, null)).toBe('neg-antigo');
    expect(negocios.create).not.toHaveBeenCalled();
  });

  it('funciona sem a origem "WhatsApp" cadastrada e sem nome do contato', async () => {
    const { servico, negocios } = setup({ origem: false });
    await servico.criarParaConversa(CONVERSA, null, null);
    expect(negocios.create).toHaveBeenCalledWith(
      expect.objectContaining({
        titulo: 'Lead WhatsApp: contato sem nome',
        origemClienteId: null,
      }),
      expect.anything(),
    );
  });
});

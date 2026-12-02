import type { TransactionHost } from '@nestjs-cls/transactional';
import { BusinessException } from '../../../common/errors/api.exception';
import type { PrismaAdapter } from '../../../common/prisma/prisma-transaction';
import type { CanaisWhatsappService } from '../../configuracoes-gestao/canais-whatsapp/canais-whatsapp.service';
import { AnunciosWhatsappService, rotuloOrigemAnuncio } from './anuncios-whatsapp.service';

function criarServico() {
  const tx = {
    anuncioOrigemWhatsapp: {
      findUnique: jest.fn().mockResolvedValue(null),
      findFirst: jest.fn().mockResolvedValue(null),
      create: jest.fn().mockImplementation(({ data }: { data: object }) => ({ id: 'a1', ...data })),
    },
    conversaWhatsapp: {
      findUnique: jest.fn().mockResolvedValue({ id: 'c1' }),
      update: jest.fn().mockResolvedValue(undefined),
    },
  };
  const servico = new AnunciosWhatsappService(
    { tx } as unknown as TransactionHost<PrismaAdapter>,
    { filtroAcesso: () => ({}) } as unknown as CanaisWhatsappService,
  );
  return { servico, tx };
}

const ENTRADA = {
  idExternoMensagem: 'wa-1',
  origemApp: 'facebook',
  cliqueEm: '2026-11-10T12:00:00Z',
};

describe('rotuloOrigemAnuncio', () => {
  it('capitaliza o app e cai em "Anúncio" quando o provedor não informou', () => {
    expect(rotuloOrigemAnuncio('instagram')).toBe('Instagram');
    expect(rotuloOrigemAnuncio('FACEBOOK')).toBe('Facebook');
    expect(rotuloOrigemAnuncio('')).toBe('Anúncio');
  });
});

describe('AnunciosWhatsappService', () => {
  it('registrar: clique vazio de título e link deixa o resumo da conversa sem eles', async () => {
    const { servico, tx } = criarServico();

    await servico.registrar('c1', 'm1', ENTRADA);

    expect(tx.anuncioOrigemWhatsapp.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ conversaId: 'c1', mensagemId: 'm1', anuncioId: '' }),
    });
    expect(tx.conversaWhatsapp.update).toHaveBeenCalledWith({
      where: { id: 'c1' },
      data: { anuncioOrigem: 'Facebook', anuncioTitulo: null, anuncioUrl: null },
    });
  });

  it('registrar: mensagem já registrada devolve o clique sem gravar de novo', async () => {
    const { servico, tx } = criarServico();
    tx.anuncioOrigemWhatsapp.findUnique.mockResolvedValue({ id: 'existente' });

    await expect(servico.registrar('c1', null, ENTRADA)).resolves.toEqual({ id: 'existente' });

    expect(tx.anuncioOrigemWhatsapp.create).not.toHaveBeenCalled();
    expect(tx.conversaWhatsapp.update).not.toHaveBeenCalled();
  });

  it('registrar: clique mais antigo que o já gravado não troca o resumo', async () => {
    const { servico, tx } = criarServico();
    tx.anuncioOrigemWhatsapp.findFirst.mockResolvedValue({ id: 'mais-recente' });

    await servico.registrar('c1', null, ENTRADA);

    expect(tx.anuncioOrigemWhatsapp.create).toHaveBeenCalled();
    expect(tx.conversaWhatsapp.update).not.toHaveBeenCalled();
  });

  it('registrar: conversa inexistente responde 404', async () => {
    const { servico, tx } = criarServico();
    tx.conversaWhatsapp.findUnique.mockResolvedValue(null);

    await expect(servico.registrar('c1', null, ENTRADA)).rejects.toMatchObject({ status: 404 });
  });

  it('periodo: De maior que Até é erro de validação; sem datas usa 30 dias', () => {
    const { servico } = criarServico();

    expect(() => servico.periodo({ de: '2026-12-02', ate: '2026-12-01' })).toThrow(
      BusinessException,
    );
    expect(servico.periodo({ ate: '2026-12-31' })).toEqual({ de: '2026-12-01', ate: '2026-12-31' });
  });
});

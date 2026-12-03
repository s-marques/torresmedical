import type { TransactionHost } from '@nestjs-cls/transactional';
import type { AuditService } from '../../../../common/audit/audit.service';
import type { PrismaAdapter } from '../../../../common/prisma/prisma-transaction';
import type { ConsentimentosPacienteService } from '../../pacientes/consentimentos-paciente.service';
import { ContatoLgpdService } from './contato-lgpd.service';

const CONTATO = 'c0000000-0000-4000-8000-000000000001';
const PACIENTE = 'a0000000-0000-4000-8000-000000000001';
const DATA = new Date('2026-12-01T12:00:00.000Z');

function setup(contato: Record<string, unknown> | null) {
  const tx = {
    contatoWhatsapp: {
      findUnique: jest.fn().mockResolvedValue(contato),
      update: jest.fn().mockResolvedValue(undefined),
    },
  };
  const consentimentos = { registrarSeMudou: jest.fn().mockResolvedValue(true) };
  const audit = { record: jest.fn().mockResolvedValue(undefined) };
  const servico = new ContatoLgpdService(
    { tx } as unknown as TransactionHost<PrismaAdapter>,
    consentimentos as unknown as ConsentimentosPacienteService,
    audit as unknown as AuditService,
  );
  return { servico, tx, consentimentos, audit };
}

describe('ContatoLgpdService', () => {
  it('opt-out de paciente marca o contato, revoga comunicação e campanhas e audita', async () => {
    const { servico, tx, consentimentos, audit } = setup({
      id: CONTATO,
      pacienteId: PACIENTE,
      optOutEm: null,
      avisoIaEm: null,
    });

    const em = await servico.registrarOptOut(CONTATO, 'WHATSAPP');

    expect(em).toBeInstanceOf(Date);
    expect(tx.contatoWhatsapp.update.mock.calls[0]![0].data.optOutEm).toBeInstanceOf(Date);
    expect(consentimentos.registrarSeMudou).toHaveBeenCalledTimes(2);
    expect(consentimentos.registrarSeMudou).toHaveBeenCalledWith(
      PACIENTE,
      expect.objectContaining({ tipo: 'COMUNICACAO', aceito: false, canal: 'WHATSAPP' }),
    );
    expect(consentimentos.registrarSeMudou).toHaveBeenCalledWith(
      PACIENTE,
      expect.objectContaining({ tipo: 'CAMPANHAS', aceito: false }),
    );
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'UPDATE',
        entity: 'ContatoWhatsapp',
        entityId: CONTATO,
        before: { optOut: false },
        after: { optOut: true, origem: 'WHATSAPP' },
      }),
    );
  });

  it('opt-out de quem não é paciente só marca o contato', async () => {
    const { servico, consentimentos } = setup({ id: CONTATO, pacienteId: null, optOutEm: null });
    await servico.registrarOptOut(CONTATO, 'RECEPCAO');
    expect(consentimentos.registrarSeMudou).not.toHaveBeenCalled();
  });

  it('opt-out repetido não grava nem audita de novo', async () => {
    const { servico, tx, audit } = setup({ id: CONTATO, pacienteId: PACIENTE, optOutEm: DATA });
    expect(await servico.registrarOptOut(CONTATO, 'WHATSAPP')).toBe(DATA);
    expect(tx.contatoWhatsapp.update).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('opt-in limpa o opt-out e devolve só a comunicação do paciente', async () => {
    const { servico, tx, consentimentos, audit } = setup({
      id: CONTATO,
      pacienteId: PACIENTE,
      optOutEm: DATA,
    });

    await servico.registrarOptIn(CONTATO, 'WHATSAPP');

    expect(tx.contatoWhatsapp.update).toHaveBeenCalledWith({
      where: { id: CONTATO },
      data: { optOutEm: null },
    });
    expect(consentimentos.registrarSeMudou).toHaveBeenCalledTimes(1);
    expect(consentimentos.registrarSeMudou).toHaveBeenCalledWith(
      PACIENTE,
      expect.objectContaining({ tipo: 'COMUNICACAO', aceito: true }),
    );
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        before: { optOut: true },
        after: { optOut: false, origem: 'WHATSAPP' },
      }),
    );
  });

  it('opt-in de quem não estava em opt-out não faz nada', async () => {
    const { servico, tx, audit } = setup({ id: CONTATO, pacienteId: null, optOutEm: null });
    await servico.registrarOptIn(CONTATO, 'RECEPCAO');
    expect(tx.contatoWhatsapp.update).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('o aviso é devido até ser registrado, e o registro guarda a versão e audita', async () => {
    const { servico, tx, audit } = setup({ id: CONTATO, pacienteId: null, avisoIaEm: null });
    expect(await servico.precisaDeAviso(CONTATO)).toBe(true);

    await servico.registrarAviso(CONTATO);

    expect(tx.contatoWhatsapp.update.mock.calls[0]![0].data).toMatchObject({
      avisoIaVersao: expect.any(String),
    });
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'CREATE', entity: 'AvisoAtendimentoAutomatizado' }),
    );
  });

  it('contato que já recebeu o aviso não recebe de novo', async () => {
    const { servico } = setup({ id: CONTATO, avisoIaEm: DATA });
    expect(await servico.precisaDeAviso(CONTATO)).toBe(false);
  });

  it('contato inexistente (ou id inválido) é 404', async () => {
    const { servico } = setup(null);
    await expect(servico.registrarOptOut(CONTATO, 'RECEPCAO')).rejects.toMatchObject({
      status: 404,
    });
    await expect(servico.registrarOptOut('nao-uuid', 'RECEPCAO')).rejects.toMatchObject({
      status: 404,
    });
  });
});

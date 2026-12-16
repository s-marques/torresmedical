import type { TransactionHost } from '@nestjs-cls/transactional';
import type { AuditService } from '../../../common/audit/audit.service';
import type { PrismaAdapter } from '../../../common/prisma/prisma-transaction';

/** Usuário do audit_log no que acontece sem request HTTP (provedor, fila). */
const USUARIO_SISTEMA = 'system';

/**
 * Formas do mesmo celular brasileiro no WhatsApp: com e sem o 9º dígito (`55 65 9 9999-0000` ×
 * `55 65 9999-0000`). Outros números: só ele mesmo. Só dígitos, com DDI.
 */
export function variantesTelefoneWhatsapp(telefone: string): string[] {
  const digitos = telefone.replaceAll(/\D/g, '');
  if (!digitos.startsWith('55')) return [digitos];
  // 55 + DDD + 9 + 8 dígitos: sem o 9.
  if (digitos.length === 13 && digitos.charAt(4) === '9') {
    return [digitos, digitos.slice(0, 4) + digitos.slice(5)];
  }
  // 55 + DDD + 8 dígitos de celular (começa em 6 a 9): com o 9.
  if (digitos.length === 12 && /[6-9]/.test(digitos.charAt(4))) {
    return [digitos, `${digitos.slice(0, 4)}9${digitos.slice(4)}`];
  }
  return [digitos];
}

/**
 * Grava no contato o número como a conta existe no WhatsApp (issue #384): contas antigas de
 * vários DDDs não têm o 9º dígito, e o provedor recusa o envio para a outra forma. Não altera se
 * outro contato já tiver esse número. Devolve se alterou.
 */
export async function gravarTelefoneWhatsapp(
  tx: TransactionHost<PrismaAdapter>['tx'],
  audit: AuditService,
  contato: { id: string; telefone: string },
  telefone: string,
): Promise<boolean> {
  if (contato.telefone === telefone) return false;
  const outro = await tx.contatoWhatsapp.findUnique({ where: { telefone }, select: { id: true } });
  if (outro) return false;
  await tx.contatoWhatsapp.update({ where: { id: contato.id }, data: { telefone } });
  // Como no recebimento (#376), o telefone não vai para a auditoria: só a forma do número.
  await audit.record({
    action: 'UPDATE',
    entity: 'ContatoWhatsapp',
    entityId: contato.id,
    before: { nonoDigito: temNonoDigito(contato.telefone) },
    after: { nonoDigito: temNonoDigito(telefone) },
    userId: USUARIO_SISTEMA,
  });
  return true;
}

/** Celular brasileiro na forma com o 9º dígito (55 + DDD + 9 dígitos). */
function temNonoDigito(telefone: string): boolean {
  return telefone.startsWith('55') && telefone.length === 13;
}

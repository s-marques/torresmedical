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

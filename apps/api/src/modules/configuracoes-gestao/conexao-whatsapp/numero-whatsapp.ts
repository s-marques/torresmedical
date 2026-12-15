/**
 * Compara o número cadastrado no canal com o número que leu o QR Code (validação por número,
 * issue #375). Celular brasileiro pode aparecer com ou sem o 9º dígito no WhatsApp
 * (`55 65 9 9999-0000` × `55 65 9999-0000`): os dois contam como o mesmo número.
 */
export function mesmoNumeroWhatsapp(a: string, b: string): boolean {
  return semNonoDigito(a) === semNonoDigito(b);
}

function semNonoDigito(numero: string): string {
  const digitos = numero.replaceAll(/\D/g, '');
  // 55 + DDD (2) + 9 + 8 dígitos = 13: tira o 9 depois do DDD.
  if (digitos.length === 13 && digitos.startsWith('55') && digitos[4] === '9') {
    return digitos.slice(0, 4) + digitos.slice(5);
  }
  return digitos;
}

import { describe, expect, it } from 'vitest';
import { CANAL_WHATSAPP_TIPO_ROTULO } from './canal-whatsapp';
import {
  INTEGRACAO_WHATSAPP_TOKEN_MAX,
  provedorWhatsappSchema,
  salvarIntegracaoWhatsappSchema,
} from './integracao-whatsapp';

describe('integração WhatsApp (issue #374)', () => {
  it('aceita URL http/https, tira as barras finais e trata token vazio como "manter"', () => {
    expect(
      salvarIntegracaoWhatsappSchema.parse({ baseUrl: ' http://evolution-go:8080// ', token: ' ' }),
    ).toEqual({ baseUrl: 'http://evolution-go:8080', token: null });
    expect(
      salvarIntegracaoWhatsappSchema.parse({ baseUrl: 'https://wa.exemplo.com', token: ' abc ' }),
    ).toEqual({ baseUrl: 'https://wa.exemplo.com', token: 'abc' });
  });

  it('URL obrigatória e só http/https; token com limite; campo extra recusado', () => {
    const mensagens = (dados: unknown) =>
      salvarIntegracaoWhatsappSchema.safeParse(dados).error?.issues.map((i) => i.path.join('.'));
    expect(mensagens({ baseUrl: '' })).toEqual(['baseUrl']);
    expect(mensagens({ baseUrl: 'ftp://servidor' })).toEqual(['baseUrl']);
    expect(
      mensagens({ baseUrl: 'http://x', token: 'a'.repeat(INTEGRACAO_WHATSAPP_TOKEN_MAX + 1) }),
    ).toEqual(['token']);
    expect(mensagens({ baseUrl: 'http://x', provedor: 'X' })).toEqual(['']);
    expect(
      salvarIntegracaoWhatsappSchema.safeParse({ baseUrl: '' }).error?.issues[0]?.message,
    ).toBe('URL do servidor é obrigatória.');
  });

  it('provedores configuráveis e rótulos', () => {
    expect(provedorWhatsappSchema.options).toEqual(['DINASTI_API', 'EVOLUTION_GO']);
    expect(CANAL_WHATSAPP_TIPO_ROTULO).toEqual({
      DINASTI_API: 'DinastiAPI',
      EVOLUTION_GO: 'Evolution Go',
      CLOUD_API: 'Cloud API',
    });
  });
});

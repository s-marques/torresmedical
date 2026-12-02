import { describe, expect, it } from 'vitest';
import '../../zod-pt-br';
import {
  contadoresConversasWhatsappQuerySchema,
  enviarMensagemWhatsappSchema,
  formatarTelefoneWhatsapp,
  lerContatoWhatsapp,
  lerLocalizacaoWhatsapp,
  MENSAGEM_WHATSAPP_ROTULO_TIPO,
  MENSAGEM_WHATSAPP_TIPO,
  MENSAGEM_WHATSAPP_TIPOS_COM_MIDIA,
  listConversasWhatsappQuerySchema,
  listMensagensWhatsappQuerySchema,
  MENSAGEM_WHATSAPP_MAX,
  normalizarTelefoneWhatsapp,
  novaConversaWhatsappSchema,
  transferirConversaWhatsappSchema,
} from './conversa-whatsapp';

const UUID = '00000000-0000-4000-8000-000000000001';

function messages(result: { error?: { issues: { path: PropertyKey[]; message: string }[] } }) {
  return Object.fromEntries(
    (result.error?.issues ?? []).map((i) => [i.path.join('.') || '_', i.message]),
  );
}

describe('listConversasWhatsappQuerySchema', () => {
  it('padrão: mais recentes primeiro, sem filtros', () => {
    expect(listConversasWhatsappQuerySchema.parse({})).toEqual({
      page: 1,
      pageSize: 10,
      sort: { field: 'ultimaMensagemEm', direction: 'desc' },
      search: undefined,
    });
  });

  it('aceita status, canal e busca com 2 caracteres ou mais', () => {
    expect(
      listConversasWhatsappQuerySchema.parse({
        status: 'em-atendimento',
        canalId: UUID,
        search: ' ab ',
      }),
    ).toMatchObject({ status: 'em-atendimento', canalId: UUID, search: 'ab' });
  });

  it('busca com 1 caractere: "Digite pelo menos 2 caracteres"; vazia vira ausente', () => {
    expect(messages(listConversasWhatsappQuerySchema.safeParse({ search: 'a' }))).toEqual({
      search: 'Digite pelo menos 2 caracteres',
    });
    expect(listConversasWhatsappQuerySchema.parse({ search: '  ' }).search).toBeUndefined();
  });

  it('rejeita status e canal inválidos', () => {
    expect(
      messages(listConversasWhatsappQuerySchema.safeParse({ status: 'alertas', canalId: 'x' })),
    ).toEqual({
      status: 'Status deve ser bot, aguardando, em-atendimento ou finalizada',
      canalId: 'Canal inválido',
    });
  });
});

describe('contadoresConversasWhatsappQuerySchema', () => {
  it('canal opcional', () => {
    expect(contadoresConversasWhatsappQuerySchema.parse({})).toEqual({});
    expect(contadoresConversasWhatsappQuerySchema.safeParse({ canalId: 'x' }).success).toBe(false);
  });
});

describe('novaConversaWhatsappSchema', () => {
  it('paciente e canal obrigatórios', () => {
    expect(messages(novaConversaWhatsappSchema.safeParse({ pacienteId: null }))).toEqual({
      pacienteId: 'Paciente é obrigatório.',
      canalId: 'Canal é obrigatório.',
    });
    expect(novaConversaWhatsappSchema.parse({ pacienteId: UUID, canalId: UUID })).toEqual({
      pacienteId: UUID,
      canalId: UUID,
    });
  });

  it('não aceita campos extras', () => {
    expect(
      novaConversaWhatsappSchema.safeParse({ pacienteId: UUID, canalId: UUID, x: 1 }).success,
    ).toBe(false);
  });
});

describe('normalizarTelefoneWhatsapp', () => {
  it('acrescenta o DDI 55 a números com DDD e mantém os já completos', () => {
    expect(normalizarTelefoneWhatsapp('(65) 99999-0000')).toBe('5565999990000');
    expect(normalizarTelefoneWhatsapp('6533330000')).toBe('556533330000');
    expect(normalizarTelefoneWhatsapp('+55 65 99999-0000')).toBe('5565999990000');
    expect(normalizarTelefoneWhatsapp('999990000')).toBe('999990000');
  });
});

describe('enviarMensagemWhatsappSchema', () => {
  it('apara o texto', () => {
    expect(enviarMensagemWhatsappSchema.parse({ conteudo: '  Olá  ' })).toEqual({
      conteudo: 'Olá',
    });
  });

  it('"Mensagem é obrigatória." quando ausente, vazia ou só espaços', () => {
    for (const input of [{}, { conteudo: '' }, { conteudo: '   ' }]) {
      expect(messages(enviarMensagemWhatsappSchema.safeParse(input))).toEqual({
        conteudo: 'Mensagem é obrigatória.',
      });
    }
  });

  it('limita o tamanho e não aceita campos extras', () => {
    expect(
      messages(
        enviarMensagemWhatsappSchema.safeParse({ conteudo: 'x'.repeat(MENSAGEM_WHATSAPP_MAX + 1) }),
      ),
    ).toEqual({
      conteudo: `A mensagem deve ter no máximo ${MENSAGEM_WHATSAPP_MAX} caracteres`,
    });
    expect(enviarMensagemWhatsappSchema.safeParse({ conteudo: 'a', x: 1 }).success).toBe(false);
  });
});

describe('transferirConversaWhatsappSchema', () => {
  it('"Usuário é obrigatório." sem usuário', () => {
    expect(messages(transferirConversaWhatsappSchema.safeParse({}))).toEqual({
      usuarioId: 'Usuário é obrigatório.',
    });
    expect(transferirConversaWhatsappSchema.parse({ usuarioId: UUID })).toEqual({
      usuarioId: UUID,
    });
  });
});

describe('listMensagensWhatsappQuerySchema', () => {
  it('as mais recentes primeiro', () => {
    expect(listMensagensWhatsappQuerySchema.parse({}).sort).toEqual({
      field: 'enviadaEm',
      direction: 'desc',
    });
  });
});

describe('formatarTelefoneWhatsapp', () => {
  it('celular e fixo brasileiros (DDI 55); os demais ficam como vieram', () => {
    expect(formatarTelefoneWhatsapp('5565999979796')).toBe('(65) 99997-9796');
    expect(formatarTelefoneWhatsapp('556533330000')).toBe('(65) 3333-0000');
    // Sem DDI 55 não é brasileiro normalizado: não arrisca uma máscara errada.
    expect(formatarTelefoneWhatsapp('12025550100')).toBe('12025550100');
    expect(formatarTelefoneWhatsapp('+1 202 555 0100')).toBe('+1 202 555 0100');
  });
});

describe('tipos de mensagem do legado', () => {
  it('todo tipo tem rótulo e os tipos de mídia são tipos válidos', () => {
    for (const tipo of MENSAGEM_WHATSAPP_TIPO) {
      expect(MENSAGEM_WHATSAPP_ROTULO_TIPO[tipo]).toBeTruthy();
    }
    for (const tipo of MENSAGEM_WHATSAPP_TIPOS_COM_MIDIA) {
      expect(MENSAGEM_WHATSAPP_TIPO).toContain(tipo);
    }
  });
});

describe('lerLocalizacaoWhatsapp', () => {
  it('lê o formato lat:..,lng:.. do legado', () => {
    expect(lerLocalizacaoWhatsapp('lat:-15.6060712,lng:-56.0456063')).toEqual({
      lat: -15.6060712,
      lng: -56.0456063,
    });
    expect(lerLocalizacaoWhatsapp(' lat:10,lng:20 ')).toEqual({ lat: 10, lng: 20 });
  });

  it('texto fora do formato ou coordenada impossível vira null', () => {
    expect(lerLocalizacaoWhatsapp('Rua das Flores, 10')).toBeNull();
    expect(lerLocalizacaoWhatsapp('lat:91,lng:0')).toBeNull();
    expect(lerLocalizacaoWhatsapp('lat:0,lng:181')).toBeNull();
    expect(lerLocalizacaoWhatsapp('')).toBeNull();
  });
});

describe('lerContatoWhatsapp', () => {
  it('separa nome e telefone do cartão de contato', () => {
    expect(lerContatoWhatsapp('📇 Contato: Fulano de Tal\n📱 5565900000001')).toEqual({
      nome: 'Fulano de Tal',
      telefone: '5565900000001',
    });
  });

  it('sem telefone ou fora do formato, mantém o texto como nome', () => {
    expect(lerContatoWhatsapp('📇 Contato: Fulano')).toEqual({ nome: 'Fulano', telefone: null });
    expect(lerContatoWhatsapp('Fulano')).toEqual({ nome: 'Fulano', telefone: null });
    expect(lerContatoWhatsapp('')).toEqual({ nome: '', telefone: null });
  });
});

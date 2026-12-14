import { describe, expect, it } from 'vitest';
import {
  createPerfilSchema,
  listPerfisQuerySchema,
  permissaoDaPagina,
  telaDaPermissao,
} from './perfil';

function mensagens(resultado: { success: boolean; error?: { issues: { message: string }[] } }) {
  return resultado.error?.issues.map((i) => i.message);
}

describe('createPerfilSchema', () => {
  it('apara o nome, descrição vazia vira null e dedupe das permissões', () => {
    expect(
      createPerfilSchema.parse({
        nome: '  Recepção ',
        descricao: '  ',
        permissoes: ['painel.painel.ver', 'painel.painel.ver'],
      }),
    ).toEqual({
      nome: 'Recepção',
      descricao: null,
      permissoes: ['painel.painel.ver'],
      escopoDados: 'TODOS',
    });
  });

  it('aceita o escopo de dados restrito aos profissionais vinculados (issue #153)', () => {
    const base = { nome: 'Médico', permissoes: ['painel.painel.ver'] };
    expect(
      createPerfilSchema.parse({ ...base, escopoDados: 'PROFISSIONAIS_VINCULADOS' }).escopoDados,
    ).toBe('PROFISSIONAIS_VINCULADOS');
    expect(mensagens(createPerfilSchema.safeParse({ ...base, escopoDados: 'X' }))).toEqual([
      'Escopo de dados inválido',
    ]);
  });

  it('exige Nome e ao menos uma página', () => {
    expect(mensagens(createPerfilSchema.safeParse({ permissoes: [] }))).toEqual([
      'Nome é obrigatório.',
      'Selecione ao menos uma página.',
    ]);
  });

  it('rejeita permissão fora do catálogo e campo desconhecido', () => {
    const base = { nome: 'X', permissoes: ['painel.painel.ver'] };
    expect(
      mensagens(createPerfilSchema.safeParse({ ...base, permissoes: ['pagina.que.nao-existe'] })),
    ).toEqual(['Permissão inválida']);
    expect(createPerfilSchema.safeParse({ ...base, extra: 1 }).success).toBe(false);
  });

  it('aceita ações por página e permissões extras (issue #370)', () => {
    const permissoes = [
      'comercial-atendimento.agenda.ver',
      'comercial-atendimento.agenda.criar',
      'comercial-atendimento.agenda.editar',
      'consultorio-assistencial.prontuarios.ver',
      'consultorio-assistencial.prontuarios.assinar',
    ];
    expect(createPerfilSchema.parse({ nome: 'X', permissoes }).permissoes).toEqual(permissoes);
  });

  it('exige o ver da página para criar, editar, excluir ou exportar', () => {
    const r = createPerfilSchema.safeParse({
      nome: 'X',
      permissoes: ['painel.painel.ver', 'comercial-atendimento.agenda.editar'],
    });
    expect(mensagens(r)).toEqual([
      'A permissão comercial-atendimento.agenda.editar exige a página comercial-atendimento.agenda liberada (ver).',
    ]);
  });

  it('só permissões extras não bastam: falta uma página', () => {
    expect(
      mensagens(
        createPerfilSchema.safeParse({
          nome: 'X',
          permissoes: ['consultorio-assistencial.prontuarios.assinar'],
        }),
      ),
    ).toEqual(['Selecione ao menos uma página.']);
  });
});

describe('telaDaPermissao', () => {
  it('devolve a tela de <tela>.<ação> e nada para as extras', () => {
    expect(telaDaPermissao('comercial-atendimento.agenda.editar')).toBe(
      'comercial-atendimento.agenda',
    );
    expect(telaDaPermissao('consultorio-assistencial.prontuarios.assinar')).toBeUndefined();
    expect(telaDaPermissao('financeiro.contas-pagar.aprovar')).toBeUndefined();
  });
});

describe('permissaoDaPagina', () => {
  it('monta a permissão .ver a partir do id da tela', () => {
    expect(permissaoDaPagina('painel.painel')).toBe('painel.painel.ver');
  });
});

describe('listPerfisQuerySchema', () => {
  it('ordena por nome por padrão e restringe o sort', () => {
    expect(listPerfisQuerySchema.parse({}).sort).toEqual({ field: 'nome', direction: 'asc' });
    expect(listPerfisQuerySchema.safeParse({ sort: 'descricao:asc' }).success).toBe(false);
  });
});

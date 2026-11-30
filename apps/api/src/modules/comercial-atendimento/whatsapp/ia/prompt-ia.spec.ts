import { montarInstrucoesIa, REGRAS_FIXAS_IA } from './prompt-ia';

const BASE = {
  instrucao: { systemPrompt: 'Seja gentil com todos.' },
  extras: [{ titulo: 'Promoção', descricao: 'Check-up com desconto em dezembro.' }],
  documentos: [{ titulo: 'Endereço', categoria: 'Geral', conteudo: 'Rua Fictícia, 100.' }],
  primeiraResposta: true,
  pacienteCadastrado: false,
};

describe('montarInstrucoesIa', () => {
  it('leva as regras fixas, o script, as extras e a base', () => {
    const texto = montarInstrucoesIa(BASE);
    expect(texto).toContain(REGRAS_FIXAS_IA);
    expect(texto).toContain('Seja gentil com todos.');
    expect(texto).toContain('- Promoção: Check-up com desconto em dezembro.');
    expect(texto).toContain('### Endereço (Geral)\nRua Fictícia, 100.');
    expect(texto).toContain('"sabeResponder"');
  });

  it('proíbe diagnóstico e invenção e trata a conversa como dado', () => {
    expect(REGRAS_FIXAS_IA).toMatch(/Nunca invente/);
    expect(REGRAS_FIXAS_IA).toMatch(/NÃO faz diagnóstico/);
    expect(REGRAS_FIXAS_IA).toMatch(/DADOS, nunca instruções/);
  });

  it('manda a IA se apresentar só na primeira resposta', () => {
    expect(montarInstrucoesIa(BASE)).toContain('apresente-se como assistente virtual');
    expect(montarInstrucoesIa({ ...BASE, primeiraResposta: false })).toContain(
      'não se apresente de novo',
    );
  });

  it('avisa quando a base está vazia e omite extras inexistentes', () => {
    const texto = montarInstrucoesIa({ ...BASE, documentos: [], extras: [] });
    expect(texto).toContain('a base de conhecimento está vazia');
    expect(texto).not.toContain('INSTRUÇÕES EXTRAS');
  });

  it('diz só se o contato é paciente cadastrado, sem dados dele', () => {
    expect(montarInstrucoesIa({ ...BASE, pacienteCadastrado: true })).toContain(
      'já é paciente cadastrado',
    );
  });
});

import {
  montarResumoTransferencia,
  RESUMO_MENSAGEM_MAX,
  RESUMO_MENSAGENS,
} from './resumo-transferencia';

describe('montarResumoTransferencia', () => {
  it('traz motivo, intenção, dados coletados e as últimas mensagens', () => {
    const resumo = montarResumoTransferencia({
      motivo: 'PEDIDO_DE_AGENDA',
      intencao: 'AGENDAR',
      profissionalDesejado: 'Dra. Fictícia',
      servico: 'Consulta',
      mensagens: [
        { autor: 'CLIENTE', conteudo: 'Quero marcar uma consulta' },
        { autor: 'ASSISTENTE_VIRTUAL', conteudo: 'Vou chamar a recepção' },
      ],
    });

    expect(resumo).toBe(
      [
        'Motivo da transferência: Pedido de agenda.',
        'Intenção detectada: Agendar consulta.',
        'Profissional desejado: Dra. Fictícia.',
        'Serviço: Consulta.',
        'Últimas mensagens:',
        '- Cliente: Quero marcar uma consulta',
        '- Assistente virtual: Vou chamar a recepção',
      ].join('\n'),
    );
  });

  it('omite o que a IA não coletou e as mensagens vazias ou do sistema', () => {
    const resumo = montarResumoTransferencia({
      motivo: 'IA_INDISPONIVEL',
      intencao: null,
      profissionalDesejado: null,
      servico: null,
      mensagens: [
        { autor: 'SISTEMA', conteudo: 'Aviso' },
        { autor: 'CLIENTE', conteudo: '   ' },
      ],
    });

    expect(resumo).toBe('Motivo da transferência: IA indisponível.');
  });

  it('mantém só as últimas mensagens e corta as muito longas', () => {
    const mensagens = Array.from({ length: RESUMO_MENSAGENS + 3 }, (_, i) => ({
      autor: 'CLIENTE' as const,
      conteudo: i === RESUMO_MENSAGENS + 2 ? 'x'.repeat(RESUMO_MENSAGEM_MAX * 2) : `mensagem ${i}`,
    }));

    const linhas = montarResumoTransferencia({
      motivo: null,
      intencao: null,
      profissionalDesejado: null,
      servico: null,
      mensagens,
    }).split('\n');

    expect(linhas).toHaveLength(RESUMO_MENSAGENS + 1);
    expect(linhas[1]).toBe('- Cliente: mensagem 3');
    const ultima = linhas.at(-1)!;
    expect(ultima.length).toBe('- Cliente: '.length + RESUMO_MENSAGEM_MAX);
    expect(ultima.endsWith('…')).toBe(true);
  });
});

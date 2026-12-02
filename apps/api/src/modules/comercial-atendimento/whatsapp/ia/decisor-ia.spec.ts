import { MENSAGEM_PROTOCOLO_RISCO, MENSAGEM_TRANSFERENCIA, type RespostaIa } from '@torres/shared';
import { decidir, decisaoDireta } from './decisor-ia';

function resposta(parcial: Partial<RespostaIa> = {}): RespostaIa {
  return {
    intencao: 'VALORES',
    resposta: 'A consulta custa o valor da tabela.',
    sabeResponder: true,
    risco: false,
    profissionalDesejado: null,
    servico: null,
    agenda: null,
    ...parcial,
  };
}

describe('decidir', () => {
  it('responde quando a base tem a informação', () => {
    expect(decidir(resposta())).toMatchObject({
      decisao: 'RESPONDEU',
      transferir: false,
      texto: 'A consulta custa o valor da tabela.',
      criarLead: false,
      motivoTransferencia: null,
    });
  });

  it('não inventa: sem informação segura, manda o texto padrão e transfere', () => {
    const decisao = decidir(resposta({ sabeResponder: false, resposta: 'Acho que é às 8h' }));
    expect(decisao).toMatchObject({
      decisao: 'TRANSFERIU',
      transferir: true,
      texto: MENSAGEM_TRANSFERENCIA,
      motivoTransferencia: 'SEM_RESPOSTA_NA_BASE',
    });
  });

  it('transfere também quando diz que sabe, mas a resposta veio vazia', () => {
    expect(decidir(resposta({ resposta: null })).decisao).toBe('TRANSFERIU');
  });

  it('risco clínico segue o protocolo e transfere, mesmo com resposta do modelo', () => {
    const decisao = decidir(resposta({ risco: true, intencao: 'OUTRO' }));
    expect(decisao).toMatchObject({
      decisao: 'RISCO',
      intencao: 'RISCO_CLINICO',
      transferir: true,
      texto: MENSAGEM_PROTOCOLO_RISCO,
      criarLead: false,
    });
    expect(decidir(resposta({ intencao: 'RISCO_CLINICO' })).decisao).toBe('RISCO');
  });

  it.each(['AGENDAR', 'REMARCAR', 'CANCELAR'] as const)(
    '%s: responde com o que a IA coletou e vai para a recepção (agenda automática é a #175)',
    (intencao) => {
      const decisao = decidir(resposta({ intencao, servico: 'Consulta' }));
      expect(decisao).toMatchObject({
        decisao: 'TRANSFERIU',
        motivoTransferencia: 'PEDIDO_DE_AGENDA',
        transferir: true,
        servico: 'Consulta',
      });
      expect(decisao.texto).toBe('A consulta custa o valor da tabela.');
    },
  );

  it('lead de profissional pede a criação do negócio, com ou sem resposta', () => {
    expect(decidir(resposta({ intencao: 'LEAD_PROFISSIONAL' }))).toMatchObject({
      criarLead: true,
      decisao: 'RESPONDEU',
    });
    expect(
      decidir(resposta({ intencao: 'LEAD_PROFISSIONAL', sabeResponder: false })),
    ).toMatchObject({ criarLead: true, decisao: 'TRANSFERIU' });
  });
});

describe('decisaoDireta', () => {
  it('monta a decisão sem passar pelo modelo', () => {
    expect(decisaoDireta('TRANSFERIU', 'NUMERO_EM_BYPASS', null)).toEqual({
      decisao: 'TRANSFERIU',
      intencao: 'OUTRO',
      motivoTransferencia: 'NUMERO_EM_BYPASS',
      texto: null,
      transferir: true,
      criarLead: false,
      profissionalDesejado: null,
      servico: null,
    });
  });
});

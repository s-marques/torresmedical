import {
  montarEspecialidadesLegado,
  montarSalasLegado,
  montarServicosLegado,
  type ServicoLegado,
} from './especialidades-servicos-legado';

describe('montarEspecialidadesLegado', () => {
  it('consolida duplicatas ignorando maiúsculas e mantém "Médico de Família"', () => {
    const resultado = montarEspecialidadesLegado([
      { idLegado: '39', nome: 'Médico de família', ativo: true },
      { idLegado: '40', nome: 'Pediatria', ativo: true },
      { idLegado: '104', nome: 'Médico de Família', ativo: true },
    ]);
    expect(resultado).toHaveLength(2);
    expect(resultado[0]).toEqual({
      idLegado: '104',
      nome: 'Médico de Família',
      ativo: true,
      idsLegado: ['39', '104'],
    });
    expect(resultado[1]).toMatchObject({ nome: 'Pediatria', idsLegado: ['40'] });
  });

  it('sem nome preferido mantém o de menor id e limpa espaços', () => {
    const resultado = montarEspecialidadesLegado([
      { idLegado: '10', nome: '  Clínica   Geral ', ativo: true },
      { idLegado: '9', nome: 'clínica geral', ativo: false },
    ]);
    expect(resultado).toEqual([
      { idLegado: '9', nome: 'clínica geral', ativo: true, idsLegado: ['9', '10'] },
    ]);
  });

  it('ignora nome vazio', () => {
    expect(montarEspecialidadesLegado([{ idLegado: '1', nome: '  ', ativo: true }])).toEqual([]);
  });
});

describe('montarServicosLegado', () => {
  const servico = (idLegado: string, extra: Partial<ServicoLegado> = {}): ServicoLegado => ({
    idLegado,
    profissionalId: 'prof-a',
    nome: 'Axilas',
    descricao: null,
    categoria: 'Depilação',
    valor: '45.00',
    duracaoMinutos: 30,
    ativo: true,
    ...extra,
  });

  it('migra todos, inclusive nome repetido no mesmo profissional', () => {
    const resultado = montarServicosLegado([
      servico('1'),
      servico('2', { valor: '50.00', ativo: false }),
    ]);
    expect(resultado).toHaveLength(2);
    expect(resultado.map((s) => s.valor)).toEqual(['45.00', '50.00']);
    expect(resultado[1]!.ativo).toBe(false);
  });

  it('categoria e descrição vazias viram nulo; aplica trim', () => {
    const [migrado] = montarServicosLegado([
      servico('1', { nome: ' Consulta  geral ', categoria: '  ', descricao: ' ' }),
    ]);
    expect(migrado).toMatchObject({ nome: 'Consulta geral', categoria: null, descricao: null });
  });

  it('mantém categorias como texto livre', () => {
    const resultado = montarServicosLegado([
      servico('1', { categoria: 'Depilação ' }),
      servico('2', { categoria: 'Depilação masculina' }),
    ]);
    expect(resultado.map((s) => s.categoria)).toEqual(['Depilação', 'Depilação masculina']);
  });
});

describe('montarSalasLegado', () => {
  it('mapeia tipo, valor do turno e deixa hora e mensal nulos', () => {
    const [consultorio, reuniao] = montarSalasLegado(
      ['consultorio', 'reuniao'].map((tipo, i) => ({
        idLegado: String(i + 1),
        nome: `Sala ${i + 1}`,
        numero: '0' + (i + 1),
        andar: '3',
        tipo,
        capacidade: 1,
        equipamentos: '1 Mesa',
        metragem: '14.20',
        valorHora: null,
        valorTurno: '290.00',
        valorMensal: null,
        ativo: true,
      })),
    );
    expect(consultorio).toMatchObject({
      tipo: 'CONSULTORIO',
      valorTurno: '290.00',
      valorHora: null,
    });
    expect(reuniao!.tipo).toBe('REUNIAO');
    expect(consultorio!.valorMensal).toBeNull();
  });

  it('tipo desconhecido vira OUTRO e campos ausentes recebem padrão', () => {
    const [sala] = montarSalasLegado([
      {
        idLegado: '1',
        nome: 'Sala X',
        numero: null,
        andar: null,
        tipo: null,
        capacidade: null,
        equipamentos: ' ',
        metragem: null,
        valorHora: null,
        valorTurno: null,
        valorMensal: null,
        ativo: null,
      },
    ]);
    expect(sala).toMatchObject({ tipo: 'OUTRO', capacidade: 1, equipamentos: null, ativo: true });
  });
});

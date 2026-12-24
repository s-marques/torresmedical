import {
  agruparIndicadores,
  agruparVisitas,
  normalizarNome,
  type Visita,
} from './indicadores-visitas';

const visita = (extra: Partial<Visita> = {}): Visita => ({
  origem: 'n1',
  dia: '2026-03-10',
  em: new Date('2026-03-10T12:00:00Z'),
  chaveMedico: 'lead:dr a',
  nome: 'Dr. A',
  especialidadeId: null,
  especialidade: null,
  cidade: null,
  responsavelId: null,
  responsavel: null,
  ...extra,
});

describe('normalizarNome', () => {
  it('ignora maiúsculas, acentos e espaços repetidos', () => {
    expect(normalizarNome('  Dr.  JOÃO ')).toBe('dr. joao');
  });
});

describe('agruparIndicadores', () => {
  it('usa a grafia mais frequente e ignora vazios', () => {
    const linhas = agruparIndicadores([
      { indicadoPor: 'ana', status: 'ABERTO' },
      { indicadoPor: 'Ana', status: 'GANHO' },
      { indicadoPor: 'Ana', status: 'PERDIDO' },
      { indicadoPor: '   ', status: 'GANHO' },
      { indicadoPor: null, status: 'GANHO' },
    ]);

    expect(linhas).toEqual([{ indicador: 'Ana', leads: 3, ganhos: 1, taxa: 33.3 }]);
  });
});

describe('agruparVisitas', () => {
  it('conta uma vez o mesmo negócio no mesmo dia e soma negócios do mesmo médico', () => {
    const linhas = agruparVisitas([
      visita({ responsavel: 'Bia', cidade: 'Santos' }),
      visita({ responsavel: 'Outro' }),
      visita({
        origem: 'n2',
        dia: '2026-03-12',
        em: new Date('2026-03-12T12:00:00Z'),
        responsavel: 'Ana',
      }),
    ]);

    expect(linhas).toEqual([
      {
        nome: 'Dr. A',
        especialidade: null,
        cidade: 'Santos',
        responsavel: 'Ana, Bia',
        visitas: 2,
        ultimaVisita: new Date('2026-03-12T12:00:00Z'),
      },
    ]);
  });

  it('filtra por especialidade e responsável', () => {
    const visitas = [
      visita({ especialidadeId: 'e1', responsavelId: 'u1' }),
      visita({ origem: 'n2', chaveMedico: 'lead:dr b', nome: 'Dr. B' }),
    ];

    expect(agruparVisitas(visitas, { especialidadeId: 'e1' }).map((l) => l.nome)).toEqual([
      'Dr. A',
    ]);
    expect(agruparVisitas(visitas, { responsavelId: 'u1' }).map((l) => l.nome)).toEqual(['Dr. A']);
  });
});

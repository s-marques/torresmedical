const mockConnect = jest.fn().mockResolvedValue(undefined);
const mockQuery = jest.fn().mockResolvedValue({ rows: [{ id: 1 }] });
const mockEnd = jest.fn().mockResolvedValue(undefined);
const MockClient = jest
  .fn()
  .mockImplementation(() => ({ connect: mockConnect, query: mockQuery, end: mockEnd }));

jest.mock('pg', () => ({ ...jest.requireActual('pg'), Client: MockClient }));

import { FonteLegadoPg, TIPOS_LEGADO, contarNoLegado } from './fonte-legado';

describe('FonteLegadoPg', () => {
  beforeEach(() => jest.clearAllMocks());

  it('abre a sessão somente leitura e lê datas como texto', () => {
    new FonteLegadoPg('postgresql://legado');
    expect(MockClient).toHaveBeenCalledWith(
      expect.objectContaining({
        connectionString: 'postgresql://legado',
        options: '-c default_transaction_read_only=on',
        types: TIPOS_LEGADO,
      }),
    );
  });

  it('conecta uma vez e repassa a consulta parametrizada', async () => {
    const fonte = new FonteLegadoPg('postgresql://legado');
    await expect(fonte.consultar('select $1', [8])).resolves.toEqual([{ id: 1 }]);
    await fonte.consultar('select 1');
    expect(mockConnect).toHaveBeenCalledTimes(1);
    expect(mockQuery).toHaveBeenLastCalledWith('select 1', []);
    await fonte.encerrar();
    expect(mockEnd).toHaveBeenCalledTimes(1);
  });

  it('encerrar sem conexão não chama o banco', async () => {
    await new FonteLegadoPg('postgresql://legado').encerrar();
    expect(mockEnd).not.toHaveBeenCalled();
  });
});

describe('TIPOS_LEGADO', () => {
  const parser = (oid: number) =>
    (TIPOS_LEGADO.getTypeParser as (oid: number, formato?: string) => (v: string) => unknown)(
      oid,
      'text',
    );

  it('mantém timestamp sem fuso e date como texto', () => {
    expect(parser(1114)('2019-02-16 23:30:00')).toBe('2019-02-16 23:30:00');
    expect(parser(1082)('2019-02-16')).toBe('2019-02-16');
  });

  it('usa o parser padrão nos demais tipos (int4)', () => {
    expect(parser(23)('42')).toBe(42);
  });
});

describe('contarNoLegado', () => {
  it('conta cada entidade com o tenant em $1', async () => {
    const fonte = {
      consultar: jest
        .fn()
        .mockResolvedValueOnce([{ total: '12' }])
        .mockResolvedValueOnce([]),
      encerrar: jest.fn(),
    };
    await expect(
      contarNoLegado(fonte, 8, { a: 'select count(*) from a', b: 'select count(*) from b' }),
    ).resolves.toEqual({ a: 12, b: 0 });
    expect(fonte.consultar).toHaveBeenCalledWith('select count(*) from a', [8]);
  });
});

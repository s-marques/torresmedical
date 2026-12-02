import { ConsultaCepService } from './consulta-cep.service';

function resposta(corpo: unknown, ok = true): Response {
  return { ok, json: () => Promise.resolve(corpo) } as Response;
}

describe('ConsultaCepService', () => {
  let service: ConsultaCepService;
  let fetchMock: jest.SpyInstance;

  beforeEach(() => {
    service = new ConsultaCepService();
    fetchMock = jest.spyOn(globalThis, 'fetch');
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('converte a resposta do ViaCEP e consulta só o CEP', async () => {
    fetchMock.mockResolvedValue(
      resposta({ logradouro: ' Rua Teste ', bairro: '', localidade: 'Cuiabá', uf: 'MT' }),
    );

    await expect(service.buscar('78000000')).resolves.toEqual({
      cep: '78000000',
      logradouro: 'Rua Teste',
      bairro: null,
      cidade: 'Cuiabá',
      uf: 'MT',
    });
    expect(fetchMock).toHaveBeenCalledWith(
      'https://viacep.com.br/ws/78000000/json/',
      expect.objectContaining({ signal: expect.anything() }),
    );
  });

  it('guarda o resultado em cache', async () => {
    fetchMock.mockResolvedValue(resposta({ localidade: 'Cuiabá', uf: 'MT' }));

    await service.buscar('78000000');
    await service.buscar('78000000');

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('CEP_NAO_ENCONTRADO (404) quando o ViaCEP devolve erro', async () => {
    fetchMock.mockResolvedValue(resposta({ erro: true }));

    await expect(service.buscar('99999999')).rejects.toMatchObject({
      code: 'CEP_NAO_ENCONTRADO',
      status: 404,
    });
  });

  it.each([
    ['falha de rede', () => fetchMock.mockRejectedValue(new Error('rede'))],
    ['status http de erro', () => fetchMock.mockResolvedValue(resposta({}, false))],
    [
      'corpo que não é JSON',
      () =>
        fetchMock.mockResolvedValue({
          ok: true,
          json: () => Promise.reject(new Error('json')),
        } as Response),
    ],
  ])('CEP_SERVICO_INDISPONIVEL (503) em %s, sem guardar em cache', async (_nome, preparar) => {
    preparar();

    await expect(service.buscar('78000000')).rejects.toMatchObject({
      code: 'CEP_SERVICO_INDISPONIVEL',
      status: 503,
    });
    fetchMock.mockResolvedValue(resposta({ localidade: 'Cuiabá', uf: 'MT' }));
    await expect(service.buscar('78000000')).resolves.toMatchObject({ cidade: 'Cuiabá' });
  });
});

import { ApiHttp, ConferenciaError } from './api-http';

const resposta = (status: number, corpo: unknown) =>
  ({ ok: status < 400, status, json: () => Promise.resolve(corpo) }) as Response;

describe('ApiHttp', () => {
  it('entra com e-mail e senha e consulta com o token', async () => {
    const fetcher = jest
      .fn()
      .mockResolvedValueOnce(resposta(200, { accessToken: 'tk' }))
      .mockResolvedValueOnce(resposta(200, { data: [] }));
    const api = new ApiHttp('https://torres.exemplo/', fetcher as unknown as typeof fetch);

    await api.entrar('admin@exemplo.com', 'segredo');
    await expect(
      api.get('/financeiro/relatorios/FIN-22', { de: '2026-06-01', page: 1 }),
    ).resolves.toEqual({ data: [] });

    const [urlLogin, opcoesLogin] = fetcher.mock.calls[0] as [URL, RequestInit];
    expect(urlLogin.toString()).toBe('https://torres.exemplo/api/auth/login');
    expect(opcoesLogin).toMatchObject({ method: 'POST' });
    expect(JSON.parse(opcoesLogin.body as string)).toEqual({
      email: 'admin@exemplo.com',
      senha: 'segredo',
    });
    const [url, opcoes] = fetcher.mock.calls[1] as [URL, RequestInit];
    expect(url.toString()).toBe(
      'https://torres.exemplo/api/financeiro/relatorios/FIN-22?de=2026-06-01&page=1',
    );
    expect(opcoes.headers).toEqual({ authorization: 'Bearer tk' });
  });

  it('login recusado vira erro da ferramenta', async () => {
    const fetcher = jest.fn().mockResolvedValue(resposta(401, {}));
    const api = new ApiHttp('https://torres.exemplo', fetcher as unknown as typeof fetch);
    await expect(api.entrar('a@b.com', 'x')).rejects.toThrow(
      new ConferenciaError('Login na API recusado (HTTP 401)'),
    );
  });

  it('não consulta sem login e informa a falha só com caminho e status', async () => {
    const fetcher = jest
      .fn()
      .mockResolvedValueOnce(resposta(200, { accessToken: 'tk' }))
      .mockResolvedValueOnce(resposta(403, { message: 'Sem permissão' }));
    const api = new ApiHttp('https://torres.exemplo', fetcher as unknown as typeof fetch);
    await expect(api.get('/x', {})).rejects.toThrow('Entre na API antes de consultar');
    await api.entrar('a@b.com', 'x');
    await expect(api.get('/x', {})).rejects.toThrow('GET /x falhou (HTTP 403)');
  });
});

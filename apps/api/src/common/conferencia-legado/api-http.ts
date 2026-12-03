import type { ApiSistemaNovo } from './medidas-novo';

export class ConferenciaError extends Error {
  constructor(mensagem: string) {
    super(mensagem);
    this.name = 'ConferenciaError';
  }
}

type Fetch = typeof fetch;

/**
 * Cliente HTTP da API do sistema novo para a conferência: entra com e-mail e senha de um usuário
 * administrador e faz só `GET`. O token fica em memória; nada é gravado em disco.
 */
export class ApiHttp implements ApiSistemaNovo {
  private token: string | null = null;

  constructor(
    private readonly baseUrl: string,
    private readonly fetcher: Fetch = fetch,
  ) {}

  private url(caminho: string): URL {
    return new URL(`${this.baseUrl.replace(/\/+$/, '')}/api${caminho}`);
  }

  async entrar(email: string, senha: string): Promise<void> {
    const resposta = await this.fetcher(this.url('/auth/login'), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email, senha }),
    });
    if (!resposta.ok) {
      throw new ConferenciaError(`Login na API recusado (HTTP ${resposta.status})`);
    }
    this.token = ((await resposta.json()) as { accessToken: string }).accessToken;
  }

  async get<T>(caminho: string, query: Readonly<Record<string, string | number>>): Promise<T> {
    if (!this.token) throw new ConferenciaError('Entre na API antes de consultar');
    const url = this.url(caminho);
    for (const [chave, valor] of Object.entries(query)) url.searchParams.set(chave, String(valor));
    const resposta = await this.fetcher(url, {
      headers: { authorization: `Bearer ${this.token}` },
    });
    if (!resposta.ok) {
      // Só o caminho e o status: a resposta pode trazer dados do sistema.
      throw new ConferenciaError(`GET ${caminho} falhou (HTTP ${resposta.status})`);
    }
    return (await resposta.json()) as T;
  }
}

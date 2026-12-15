import { mesmoNumeroWhatsapp } from '../numero-whatsapp';
import { numeroDoJid, qrComoDataUrl } from './cliente-provedor';
import { DinastiApiCliente } from './dinasti-api.cliente';
import { EvolutionGoCliente } from './evolution-go.cliente';

const BASE = 'http://gw:8080';
const ADMIN = 'token-admin';
const TOKEN = 'token-instancia';
const PNG = `data:image/png;base64,${'A'.repeat(120)}`;

function resposta(status: number, corpo?: unknown): Response {
  return new Response(corpo === undefined ? null : JSON.stringify(corpo), { status });
}

function espiarFetch(...respostas: Response[]) {
  const fetch = jest.spyOn(globalThis, 'fetch');
  for (const r of respostas) fetch.mockResolvedValueOnce(r);
  return fetch;
}

function chamada(fetch: jest.SpyInstance, indice = 0) {
  const [url, init] = fetch.mock.calls[indice] as [string, RequestInit];
  return {
    url,
    metodo: init.method,
    cabecalhos: init.headers as Record<string, string>,
    corpo: init.body ? JSON.parse(String(init.body)) : undefined,
  };
}

afterEach(() => jest.restoreAllMocks());

describe('utilitários', () => {
  it('numeroDoJid: só o número; @lid não é número', () => {
    expect(numeroDoJid('5565999990000:12@s.whatsapp.net')).toBe('5565999990000');
    expect(numeroDoJid('5565999990000@s.whatsapp.net')).toBe('5565999990000');
    expect(numeroDoJid('100000000000001@lid')).toBeNull();
    expect(numeroDoJid(undefined)).toBeNull();
  });

  it('qrComoDataUrl: aceita data URL PNG ou base64 puro; recusa o resto', () => {
    expect(qrComoDataUrl(PNG)).toBe(PNG);
    expect(qrComoDataUrl('A'.repeat(120))).toBe(PNG);
    expect(qrComoDataUrl('2@abc,def')).toBeNull();
    expect(qrComoDataUrl('data:text/html;base64,AAAA')).toBeNull();
    expect(qrComoDataUrl(null)).toBeNull();
  });

  it('mesmoNumeroWhatsapp: tolera o 9º dígito do celular brasileiro', () => {
    expect(mesmoNumeroWhatsapp('5565999990000', '556599990000')).toBe(true);
    expect(mesmoNumeroWhatsapp('5565999990000', '5565999990000')).toBe(true);
    expect(mesmoNumeroWhatsapp('5565999990000', '5511999990000')).toBe(false);
    expect(mesmoNumeroWhatsapp('14155550000', '14155550000')).toBe(true);
  });
});

describe('DinastiApiCliente', () => {
  const cliente = new DinastiApiCliente({ baseUrl: BASE, token: ADMIN });

  it('criarInstancia: POST /admin/users com o token admin, webhook e eventos de conexão', async () => {
    const fetch = espiarFetch(resposta(201, { code: 201, data: { id: 'abc123' }, success: true }));

    const id = await cliente.criarInstancia({
      nome: 'torres-1',
      token: TOKEN,
      webhookUrl: 'http://api/w',
    });

    expect(id).toBe('abc123');
    expect(chamada(fetch)).toEqual({
      url: `${BASE}/admin/users`,
      metodo: 'POST',
      cabecalhos: { Authorization: ADMIN, 'Content-Type': 'application/json' },
      corpo: {
        name: 'torres-1',
        token: TOKEN,
        webhook: 'http://api/w',
        events: 'Connected,LoggedOut,PairSuccess,QR,Message,ReadReceipt',
      },
    });
  });

  it('criarInstancia sem webhook e resposta sem id', async () => {
    const fetch = espiarFetch(resposta(201, { data: {} }));

    await expect(
      cliente.criarInstancia({ nome: 'torres-1', token: TOKEN, webhookUrl: null }),
    ).rejects.toMatchObject({ code: 'WHATSAPP_PROVEDOR_RECUSOU' });
    expect(chamada(fetch).corpo).toEqual({ name: 'torres-1', token: TOKEN });
  });

  it('conectar e QR Code com o token da instância', async () => {
    const fetch = espiarFetch(
      resposta(200, { data: { details: 'Connected' } }),
      resposta(200, { data: { QRCode: PNG } }),
      resposta(500, { error: 'already logged in' }),
    );

    await cliente.conectar(TOKEN);
    expect(await cliente.qrCode(TOKEN)).toBe(PNG);
    expect(await cliente.qrCode(TOKEN)).toBeNull();

    expect(chamada(fetch, 0)).toMatchObject({
      url: `${BASE}/session/connect`,
      metodo: 'POST',
      cabecalhos: { token: TOKEN },
      corpo: {
        Subscribe: ['Connected', 'LoggedOut', 'PairSuccess', 'QR', 'Message', 'ReadReceipt'],
        Immediate: true,
      },
    });
    expect(chamada(fetch, 1)).toMatchObject({
      url: `${BASE}/session/qr`,
      cabecalhos: { token: TOKEN },
    });
  });

  it('estado: número pelo JID do status ou, sem ele, pelo cadastro da instância', async () => {
    espiarFetch(
      resposta(200, {
        data: { connected: true, loggedIn: true, jid: '5565999990000:3@s.whatsapp.net' },
      }),
      resposta(200, { data: { connected: true, loggedIn: true } }),
      resposta(200, { data: [{ id: 'abc', jid: '5565988880000@s.whatsapp.net' }] }),
      resposta(200, { data: { connected: false, loggedIn: false } }),
    );

    expect(await cliente.estado(TOKEN, 'abc')).toEqual({ logado: true, numero: '5565999990000' });
    expect(await cliente.estado(TOKEN, 'abc')).toEqual({ logado: true, numero: '5565988880000' });
    expect(await cliente.estado(TOKEN, 'abc')).toEqual({ logado: false, numero: null });
  });

  it('desvincular tolera "já deslogado"; excluir usa /full', async () => {
    const fetch = espiarFetch(resposta(500), resposta(202));

    await cliente.desvincular(TOKEN);
    await cliente.excluirInstancia('abc');

    expect(chamada(fetch, 0)).toMatchObject({ url: `${BASE}/session/logout`, metodo: 'POST' });
    expect(chamada(fetch, 1)).toMatchObject({
      url: `${BASE}/admin/users/abc/full`,
      metodo: 'DELETE',
      cabecalhos: { Authorization: ADMIN },
    });
  });

  it('enviarTexto: POST /chat/send/text com o id do sistema; devolve o id do provedor', async () => {
    const fetch = espiarFetch(
      resposta(200, { code: 200, data: { Details: 'Sent', Id: '3EB0AAA' }, success: true }),
      resposta(200, { code: 200, data: { Details: 'Sent' }, success: true }),
    );
    const envio = { telefone: '5565988887777', texto: 'Olá', idExterno: '3EB0AAA' };

    await expect(cliente.enviarTexto(TOKEN, envio)).resolves.toBe('3EB0AAA');
    await expect(cliente.enviarTexto(TOKEN, { ...envio, idExterno: '3EB0BBB' })).resolves.toBe(
      '3EB0BBB',
    );

    expect(chamada(fetch)).toEqual({
      url: `${BASE}/chat/send/text`,
      metodo: 'POST',
      cabecalhos: { token: TOKEN, 'Content-Type': 'application/json' },
      corpo: { Phone: '5565988887777', Body: 'Olá', Id: '3EB0AAA' },
    });
  });

  it('assinarEventos: POST /webhook com a URL e todos os eventos', async () => {
    const fetch = espiarFetch(resposta(200, { data: { webhook: 'http://api/w' } }));

    await cliente.assinarEventos(TOKEN, 'http://api/w');

    expect(chamada(fetch)).toMatchObject({
      url: `${BASE}/webhook`,
      metodo: 'POST',
      cabecalhos: { token: TOKEN },
      corpo: {
        webhookurl: 'http://api/w',
        events: ['Connected', 'LoggedOut', 'PairSuccess', 'QR', 'Message', 'ReadReceipt'],
      },
    });
  });

  it('token recusado (401) e servidor fora do ar viram erros de negócio', async () => {
    espiarFetch(resposta(401));
    await expect(cliente.estado(TOKEN, 'abc')).rejects.toMatchObject({
      code: 'WHATSAPP_PROVEDOR_RECUSOU',
    });

    jest.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new TypeError('fetch failed'));
    await expect(cliente.conectar(TOKEN)).rejects.toMatchObject({
      code: 'WHATSAPP_PROVEDOR_INDISPONIVEL',
    });
  });
});

describe('EvolutionGoCliente', () => {
  const cliente = new EvolutionGoCliente({ baseUrl: BASE, token: ADMIN });

  it('criarInstancia: POST /instance/create com a chave global', async () => {
    const fetch = espiarFetch(resposta(200, { message: 'success', data: { id: 'uuid-1' } }));

    expect(await cliente.criarInstancia({ nome: 'torres-1', token: TOKEN })).toBe('uuid-1');
    const { url, cabecalhos, corpo } = chamada(fetch);
    expect(url).toBe(`${BASE}/instance/create`);
    expect(cabecalhos).toMatchObject({ apikey: ADMIN });
    expect(corpo).toEqual({ instanceId: expect.any(String), name: 'torres-1', token: TOKEN });
  });

  it('criarInstancia sem id na resposta usa o instanceId enviado', async () => {
    const fetch = espiarFetch(resposta(200, { message: 'success', data: {} }));

    const id = await cliente.criarInstancia({ nome: 'torres-1', token: TOKEN });

    expect(id).toBe(chamada(fetch).corpo.instanceId);
  });

  it('conectar leva o webhook e os eventos de conexão; QR Code e "sem QR ainda"', async () => {
    const fetch = espiarFetch(
      resposta(200, { message: 'success', data: { jid: '' } }),
      resposta(200, { message: 'success', data: { qrcode: PNG, code: '2@x' } }),
      resposta(400, { error: 'no QR code available' }),
    );

    await cliente.conectar(TOKEN, 'http://api/w');
    expect(await cliente.qrCode(TOKEN)).toBe(PNG);
    expect(await cliente.qrCode(TOKEN)).toBeNull();

    expect(chamada(fetch, 0)).toMatchObject({
      url: `${BASE}/instance/connect`,
      cabecalhos: { apikey: TOKEN },
      corpo: {
        webhookUrl: 'http://api/w',
        subscribe: ['CONNECTION', 'QRCODE', 'MESSAGE', 'READ_RECEIPT'],
      },
    });
  });

  it('estado: LoggedIn do status e o JID do cadastro da instância', async () => {
    const fetch = espiarFetch(
      resposta(200, { data: { Connected: true, LoggedIn: true, Name: 'x' } }),
      resposta(200, { data: { jid: '5565999990000:1@s.whatsapp.net' } }),
      resposta(200, { data: { Connected: false, LoggedIn: false } }),
    );

    expect(await cliente.estado(TOKEN, 'uuid-1')).toEqual({
      logado: true,
      numero: '5565999990000',
    });
    expect(await cliente.estado(TOKEN, 'uuid-1')).toEqual({ logado: false, numero: null });
    expect(chamada(fetch, 1)).toMatchObject({
      url: `${BASE}/instance/info/uuid-1`,
      cabecalhos: { apikey: ADMIN },
    });
  });

  it('desvincular (DELETE /instance/logout) e excluir a instância', async () => {
    const fetch = espiarFetch(resposta(400), resposta(200, { message: 'success' }));

    await cliente.desvincular(TOKEN);
    await cliente.excluirInstancia('uuid-1');

    expect(chamada(fetch, 0)).toMatchObject({ url: `${BASE}/instance/logout`, metodo: 'DELETE' });
    expect(chamada(fetch, 1)).toMatchObject({
      url: `${BASE}/instance/delete/uuid-1`,
      metodo: 'DELETE',
      cabecalhos: { apikey: ADMIN },
    });
  });

  it('enviarTexto: POST /send/text com a apikey da instância; id em data.Info.ID', async () => {
    const fetch = espiarFetch(
      resposta(200, { message: 'success', data: { Info: { ID: '3EB0CCC' }, Message: {} } }),
    );

    const id = await cliente.enviarTexto(TOKEN, {
      telefone: '5565988887777',
      texto: 'Olá',
      idExterno: '3EB0CCC',
    });

    expect(id).toBe('3EB0CCC');
    expect(chamada(fetch)).toEqual({
      url: `${BASE}/send/text`,
      metodo: 'POST',
      cabecalhos: { apikey: TOKEN, 'Content-Type': 'application/json' },
      corpo: { number: '5565988887777', text: 'Olá', id: '3EB0CCC' },
    });
  });

  it('assinarEventos regrava webhook e eventos pelo /instance/connect', async () => {
    const fetch = espiarFetch(resposta(200, { message: 'success', data: {} }));

    await cliente.assinarEventos(TOKEN, 'http://api/w');

    expect(chamada(fetch)).toMatchObject({
      url: `${BASE}/instance/connect`,
      cabecalhos: { apikey: TOKEN },
      corpo: {
        webhookUrl: 'http://api/w',
        subscribe: ['CONNECTION', 'QRCODE', 'MESSAGE', 'READ_RECEIPT'],
      },
    });
  });
});

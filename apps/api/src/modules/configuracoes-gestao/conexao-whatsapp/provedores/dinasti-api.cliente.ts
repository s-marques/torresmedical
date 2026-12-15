import type { ConexaoWhatsapp } from '../../integracoes-whatsapp/integracoes-whatsapp.service';
import {
  campo,
  chamarProvedor,
  dadosDe,
  numeroDoJid,
  objeto,
  provedorRecusou,
  qrComoDataUrl,
  type ClienteProvedorWhatsapp,
  type EnvioTexto,
  type EstadoSessao,
} from './cliente-provedor';

/**
 * Eventos enviados ao webhook (nomes do whatsmeow, sensíveis à caixa): conexão (#375), mensagens
 * e confirmações de entrega/leitura (#376).
 */
export const EVENTOS_DINASTI = [
  'Connected',
  'LoggedOut',
  'PairSuccess',
  'QR',
  'Message',
  'ReadReceipt',
] as const;

/**
 * DinastiAPI v2.7 (documentação em api.dinastiapi.com/api, issue #375). Admin: cabeçalho
 * `Authorization` com o token admin; instância: cabeçalho `token`.
 */
export class DinastiApiCliente implements ClienteProvedorWhatsapp {
  constructor(private readonly conexao: ConexaoWhatsapp) {}

  async criarInstancia(dados: {
    nome: string;
    token: string;
    webhookUrl: string | null;
  }): Promise<string> {
    const { corpo } = await chamarProvedor(this.conexao.baseUrl, '/admin/users', {
      metodo: 'POST',
      cabecalhos: this.admin(),
      corpo: {
        name: dados.nome,
        token: dados.token,
        ...(dados.webhookUrl
          ? { webhook: dados.webhookUrl, events: EVENTOS_DINASTI.join(',') }
          : {}),
      },
    });
    const id = campo(dadosDe(corpo), 'id');
    if (typeof id !== 'string' && typeof id !== 'number') throw provedorRecusou();
    return String(id);
  }

  async conectar(token: string): Promise<void> {
    await chamarProvedor(this.conexao.baseUrl, '/session/connect', {
      metodo: 'POST',
      cabecalhos: { token },
      corpo: { Subscribe: EVENTOS_DINASTI, Immediate: true },
      // Sessão já iniciada: segue para o QR Code / status.
      aceitos: [409],
    });
  }

  async qrCode(token: string): Promise<string | null> {
    const { status, corpo } = await chamarProvedor(this.conexao.baseUrl, '/session/qr', {
      cabecalhos: { token },
      aceitos: [400, 404, 500],
    });
    if (status >= 300) return null;
    return qrComoDataUrl(campo(dadosDe(corpo), 'QRCode', 'qrcode', 'qrCodeBase64'));
  }

  async estado(token: string, instanciaId: string): Promise<EstadoSessao> {
    const { corpo } = await chamarProvedor(this.conexao.baseUrl, '/session/status', {
      cabecalhos: { token },
    });
    const dados = dadosDe(corpo);
    const logado = campo(dados, 'loggedIn', 'logged_in') === true;
    if (!logado) return { logado, numero: null };
    const numero = numeroDoJid(campo(dados, 'jid'));
    return { logado, numero: numero ?? (await this.numeroDaInstancia(instanciaId)) };
  }

  async desvincular(token: string): Promise<void> {
    await chamarProvedor(this.conexao.baseUrl, '/session/logout', {
      metodo: 'POST',
      cabecalhos: { token },
      // Já deslogado.
      aceitos: [400, 404, 500],
    });
  }

  async excluirInstancia(instanciaId: string): Promise<void> {
    await chamarProvedor(
      this.conexao.baseUrl,
      `/admin/users/${encodeURIComponent(instanciaId)}/full`,
      { metodo: 'DELETE', cabecalhos: this.admin(), aceitos: [404] },
    );
  }

  async enviarTexto(token: string, envio: EnvioTexto): Promise<string> {
    const { corpo } = await chamarProvedor(this.conexao.baseUrl, '/chat/send/text', {
      metodo: 'POST',
      cabecalhos: { token },
      corpo: { Phone: envio.telefone, Body: envio.texto, Id: envio.idExterno },
    });
    const id = campo(dadosDe(corpo), 'Id', 'id', 'messageId');
    return typeof id === 'string' && id !== '' ? id : envio.idExterno;
  }

  /** `POST /webhook` troca a URL e a lista de eventos sem mexer na sessão. */
  async assinarEventos(token: string, webhookUrl: string): Promise<void> {
    await chamarProvedor(this.conexao.baseUrl, '/webhook', {
      metodo: 'POST',
      cabecalhos: { token },
      corpo: { webhookurl: webhookUrl, events: EVENTOS_DINASTI },
    });
  }

  /** Fallback quando `/session/status` não traz o JID: o cadastro da instância. */
  private async numeroDaInstancia(instanciaId: string): Promise<string | null> {
    const { status, corpo } = await chamarProvedor(
      this.conexao.baseUrl,
      `/admin/users/${encodeURIComponent(instanciaId)}`,
      { cabecalhos: this.admin(), aceitos: [404] },
    );
    if (status >= 300) return null;
    const dados = objeto(corpo).data;
    const registro = objeto(Array.isArray(dados) ? dados[0] : dados);
    return numeroDoJid(campo(registro, 'jid'));
  }

  private admin(): Record<string, string> {
    return { Authorization: this.conexao.token };
  }
}

import { randomUUID } from 'node:crypto';
import type { ConexaoWhatsapp } from '../../integracoes-whatsapp/integracoes-whatsapp.service';
import {
  campo,
  chamarProvedor,
  dadosDe,
  numeroDoJid,
  qrComoDataUrl,
  type ClienteProvedorWhatsapp,
  type EstadoSessao,
} from './cliente-provedor';

/** Tipos de evento de conexão (`pkg/internal/event_types/event_types.go`). */
export const EVENTOS_EVOLUTION = ['CONNECTION', 'QRCODE'] as const;

/**
 * Evolution Go (`pkg/routes/routes.go` e `pkg/middleware/auth_middleware.go`, issue #375).
 * Cabeçalho `apikey`: a chave global nas rotas de administração; o token da instância nas
 * demais.
 */
export class EvolutionGoCliente implements ClienteProvedorWhatsapp {
  constructor(private readonly conexao: ConexaoWhatsapp) {}

  async criarInstancia(dados: { nome: string; token: string }): Promise<string> {
    const instanceId = randomUUID();
    const { corpo } = await chamarProvedor(this.conexao.baseUrl, '/instance/create', {
      metodo: 'POST',
      cabecalhos: this.admin(),
      corpo: { instanceId, name: dados.nome, token: dados.token },
    });
    const id = campo(dadosDe(corpo), 'id');
    return typeof id === 'string' ? id : instanceId;
  }

  /** O webhook do Evolution Go é definido a cada conexão. */
  async conectar(token: string, webhookUrl: string | null): Promise<void> {
    await chamarProvedor(this.conexao.baseUrl, '/instance/connect', {
      metodo: 'POST',
      cabecalhos: { apikey: token },
      corpo: { webhookUrl: webhookUrl ?? '', subscribe: EVENTOS_EVOLUTION },
    });
  }

  async qrCode(token: string): Promise<string | null> {
    // 400 "no QR code available": o QR ainda está sendo gerado ou o número já está conectado.
    const { status, corpo } = await chamarProvedor(this.conexao.baseUrl, '/instance/qr', {
      cabecalhos: { apikey: token },
      aceitos: [400],
    });
    if (status >= 300) return null;
    return qrComoDataUrl(campo(dadosDe(corpo), 'qrcode'));
  }

  async estado(token: string, instanciaId: string): Promise<EstadoSessao> {
    const { corpo } = await chamarProvedor(this.conexao.baseUrl, '/instance/status', {
      cabecalhos: { apikey: token },
    });
    const logado = campo(dadosDe(corpo), 'LoggedIn') === true;
    if (!logado) return { logado, numero: null };
    // `/instance/status` não traz o JID: vem do cadastro da instância.
    const { status, corpo: info } = await chamarProvedor(
      this.conexao.baseUrl,
      `/instance/info/${encodeURIComponent(instanciaId)}`,
      { cabecalhos: this.admin(), aceitos: [404] },
    );
    return { logado, numero: status < 300 ? numeroDoJid(campo(dadosDe(info), 'jid')) : null };
  }

  async desvincular(token: string): Promise<void> {
    // 400 "ignoring logout as it was not connected": já desvinculado.
    await chamarProvedor(this.conexao.baseUrl, '/instance/logout', {
      metodo: 'DELETE',
      cabecalhos: { apikey: token },
      aceitos: [400],
    });
  }

  async excluirInstancia(instanciaId: string): Promise<void> {
    await chamarProvedor(
      this.conexao.baseUrl,
      `/instance/delete/${encodeURIComponent(instanciaId)}`,
      { metodo: 'DELETE', cabecalhos: this.admin(), aceitos: [404] },
    );
  }

  private admin(): Record<string, string> {
    return { apikey: this.conexao.token };
  }
}

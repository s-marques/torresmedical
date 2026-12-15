import { randomBytes, timingSafeEqual } from 'node:crypto';
import { Transactional, TransactionHost } from '@nestjs-cls/transactional';
import { Injectable, Logger } from '@nestjs/common';
import {
  ROTULO_PROVEDOR_WHATSAPP,
  type CanalWhatsappStatus,
  type CanalWhatsappTipo,
  type ConexaoCanalWhatsapp,
  type ProvedorWhatsapp,
} from '@torres/shared';
import type { CanalWhatsapp } from '../../../generated/prisma/client';
import { AuditService } from '../../../common/audit/audit.service';
import { SegredosService } from '../../../common/crypto/segredos.service';
import { BusinessException } from '../../../common/errors/api.exception';
import { ErrorCode } from '../../../common/errors/error-codes';
import type { PrismaAdapter } from '../../../common/prisma/prisma-transaction';
import {
  IntegracoesWhatsappService,
  type ConexaoWhatsapp,
} from '../integracoes-whatsapp/integracoes-whatsapp.service';
import { EventosWhatsappRecebidosService } from './eventos-whatsapp-recebidos.service';
import { mesmoNumeroWhatsapp } from './numero-whatsapp';
import type { ClienteProvedorWhatsapp, EnvioTexto } from './provedores/cliente-provedor';
import { DinastiApiCliente } from './provedores/dinasti-api.cliente';
import { converterEvento } from './provedores/eventos-provedor';
import { EvolutionGoCliente } from './provedores/evolution-go.cliente';

const ENTITY = 'CanalWhatsapp';
const NAO_ENCONTRADO = 'Canal não encontrado';
/** Usuário do audit_log nas mudanças avisadas pelo provedor (webhook). */
const USUARIO_SISTEMA = 'system';

/** Eventos de conexão do webhook (DinastiAPI e Evolution Go usam os nomes do whatsmeow). */
const EVENTOS_CONECTADO = new Set(['Connected', 'PairSuccess']);
const EVENTOS_DESVINCULADO = new Set(['LoggedOut']);
const EVENTOS_QR = new Set(['QR', 'QRCode']);

interface Credenciais {
  token: string;
  webhookUrl: string | null;
}

/**
 * Conexão do canal com o provedor (issue #375), no card da tela Agentes IA: "Conectar" cria a
 * instância do número (uma vez) e mostra o QR Code; o modal consulta o status até o celular
 * ler; "Desconectar" desvincula o aparelho. O webhook do provedor atualiza o status fora do
 * modal. QR lido por outro número é recusado (validação por número, requisito do cliente).
 * Tokens e o segredo do webhook ficam cifrados no canal e nunca vão para a API ou o log.
 */
@Injectable()
export class ConexaoCanalWhatsappService {
  private readonly logger = new Logger(ConexaoCanalWhatsappService.name);

  constructor(
    private readonly txHost: TransactionHost<PrismaAdapter>,
    private readonly integracoes: IntegracoesWhatsappService,
    private readonly segredos: SegredosService,
    private readonly audit: AuditService,
    private readonly recebidos: EventosWhatsappRecebidosService,
  ) {}

  async conectar(canalId: string): Promise<ConexaoCanalWhatsapp> {
    const canal = await this.carregar(canalId);
    const cliente = await this.cliente(canal.tipo);
    const { canal: atual, credenciais } = await this.garantirInstancia(canal, cliente);
    await cliente.conectar(credenciais.token, credenciais.webhookUrl);
    return this.sincronizar(atual, cliente, credenciais, { aguardandoQr: true });
  }

  /** Consultado pelo modal a cada poucos segundos: QR Code atual e status. */
  async consultar(canalId: string): Promise<ConexaoCanalWhatsapp> {
    const canal = await this.carregar(canalId);
    const credenciais = this.credenciais(canal);
    if (!credenciais) return { status: canal.status, qrCode: null, numeroDiferente: false };
    const cliente = await this.cliente(canal.tipo);
    return this.sincronizar(canal, cliente, credenciais, { aguardandoQr: false });
  }

  async desconectar(canalId: string): Promise<ConexaoCanalWhatsapp> {
    const canal = await this.carregar(canalId);
    const credenciais = this.credenciais(canal);
    if (credenciais) {
      const cliente = await this.cliente(canal.tipo);
      await cliente.desvincular(credenciais.token);
    }
    await this.gravarStatus(canal, 'DESCONECTADO');
    return { status: 'DESCONECTADO', qrCode: null, numeroDiferente: false };
  }

  /**
   * Ao excluir o canal: remove a instância no provedor. Melhor esforço: se o provedor não
   * responder, a exclusão do canal segue e a falha fica no log (sem dados do canal).
   */
  async removerInstancia(canal: CanalWhatsapp): Promise<void> {
    if (!canal.instanciaId || canal.tipo === 'CLOUD_API') return;
    try {
      const conexao = await this.integracoes.conexao(canal.tipo);
      if (!conexao) return;
      await this.criarCliente(canal.tipo, conexao).excluirInstancia(canal.instanciaId);
    } catch {
      this.logger.warn(`Canal ${canal.id}: não foi possível remover a instância no provedor`);
    }
  }

  /**
   * Envia um texto pelo provedor do canal (consumidor do comercial, #376). Canal desconectado,
   * sem integração ou Cloud API: 422 (a mensagem fica com falha); sem resposta do provedor:
   * `WHATSAPP_PROVEDOR_INDISPONIVEL` (o consumidor tenta de novo).
   */
  async enviarTexto(canalId: string, envio: EnvioTexto): Promise<string> {
    const canal = await this.carregar(canalId);
    const credenciais = canal.status === 'CONECTADO' ? this.credenciais(canal) : null;
    if (!credenciais) {
      throw new BusinessException(
        'CANAL_WHATSAPP_DESCONECTADO',
        'O canal do WhatsApp não está conectado.',
      );
    }
    const cliente = await this.cliente(canal.tipo);
    return cliente.enviarTexto(credenciais.token, envio);
  }

  /**
   * Regrava o webhook e os eventos assinados das instâncias que já existem, para os canais
   * conectados antes da #376 passarem a receber mensagens sem ler outro QR Code. Melhor
   * esforço, canal a canal: devolve quantos foram atualizados.
   */
  async assinarEventosDosCanais(): Promise<number> {
    const canais = await this.txHost.tx.canalWhatsapp.findMany({
      where: { deletedAt: null, instanciaId: { not: null }, tipo: { not: 'CLOUD_API' } },
    });
    let total = 0;
    for (const canal of canais) {
      const credenciais = this.credenciais(canal);
      if (!credenciais?.webhookUrl) continue;
      try {
        const cliente = await this.cliente(canal.tipo);
        await cliente.assinarEventos(credenciais.token, credenciais.webhookUrl);
        total += 1;
      } catch {
        this.logger.warn(`Canal ${canal.id}: não foi possível atualizar os eventos do webhook`);
      }
    }
    return total;
  }

  /**
   * Webhook do provedor (rota pública). O segredo da URL é a credencial: sem canal ou com
   * segredo diferente, 404. Eventos de conexão mudam o status; mensagens e recibos vão para a
   * caixa de entrada e a fila (#376). O corpo nunca vai para o log (pode trazer token e
   * mensagens).
   */
  async webhook(canalId: string, segredo: string, corpo: unknown): Promise<void> {
    const canal = await this.txHost.tx.canalWhatsapp.findFirst({
      where: { id: canalId, deletedAt: null },
    });
    const esperado = canal?.webhookToken ? this.segredos.decifrar(canal.webhookToken) : null;
    if (!canal || !esperado || !iguais(segredo, esperado)) {
      throw new BusinessException(ErrorCode.NOT_FOUND, NAO_ENCONTRADO, { status: 404 });
    }
    if (canal.tipo === 'CLOUD_API') return;
    const evento = converterEvento(canal.tipo, corpo);
    if (evento.tipo === 'MENSAGEM' || evento.tipo === 'RECIBO') {
      await this.recebidos.registrar(canal.id, evento);
    } else if (evento.tipo === 'CONEXAO') {
      await this.eventoDeConexao(canal, evento.nome);
    } else {
      // Só o motivo: nada da mensagem.
      this.logger.debug(`Canal ${canal.id}: evento do WhatsApp descartado (${evento.motivo})`);
    }
  }

  private async eventoDeConexao(canal: CanalWhatsapp, evento: string): Promise<void> {
    if (EVENTOS_DESVINCULADO.has(evento)) {
      await this.gravarStatus(canal, 'DESCONECTADO', USUARIO_SISTEMA);
    } else if (EVENTOS_QR.has(evento) && canal.status !== 'CONECTADO') {
      await this.gravarStatus(canal, 'AGUARDANDO_QR', USUARIO_SISTEMA);
    } else if (EVENTOS_CONECTADO.has(evento)) {
      // Confere o número no provedor antes de dar o canal como conectado.
      const credenciais = this.credenciais(canal);
      if (!credenciais) return;
      const cliente = await this.cliente(canal.tipo);
      await this.sincronizar(canal, cliente, credenciais, {
        aguardandoQr: false,
        userId: USUARIO_SISTEMA,
      });
    }
  }

  /** Estado real no provedor → status do canal (e o QR Code, enquanto não conecta). */
  private async sincronizar(
    canal: CanalWhatsapp,
    cliente: ClienteProvedorWhatsapp,
    credenciais: Credenciais,
    opcoes: { aguardandoQr: boolean; userId?: string },
  ): Promise<ConexaoCanalWhatsapp> {
    const estado = await cliente.estado(credenciais.token, canal.instanciaId ?? '');
    if (estado.logado) {
      if (estado.numero && !mesmoNumeroWhatsapp(estado.numero, canal.numero)) {
        await cliente.desvincular(credenciais.token);
        await this.gravarStatus(canal, 'DESCONECTADO', opcoes.userId);
        this.logger.warn(`Canal ${canal.id}: QR Code lido por outro número; desvinculado`);
        return { status: 'DESCONECTADO', qrCode: null, numeroDiferente: true };
      }
      if (!estado.numero) {
        this.logger.warn(`Canal ${canal.id}: o provedor não informou o número conectado`);
      }
      await this.gravarStatus(canal, 'CONECTADO', opcoes.userId);
      return { status: 'CONECTADO', qrCode: null, numeroDiferente: false };
    }
    const qrCode = await cliente.qrCode(credenciais.token);
    const aguardando = qrCode !== null || opcoes.aguardandoQr || canal.status === 'AGUARDANDO_QR';
    const status: CanalWhatsappStatus = aguardando ? 'AGUARDANDO_QR' : 'DESCONECTADO';
    await this.gravarStatus(canal, status, opcoes.userId);
    return { status, qrCode, numeroDiferente: false };
  }

  /**
   * Instância do canal no provedor: criada no primeiro "Conectar", com token e segredo do
   * webhook gerados aqui (256 bits cada). Credenciais ilegíveis (chave trocada) geram outra.
   */
  private async garantirInstancia(
    canal: CanalWhatsapp,
    cliente: ClienteProvedorWhatsapp,
  ): Promise<{ canal: CanalWhatsapp; credenciais: Credenciais }> {
    const existentes = this.credenciais(canal);
    if (existentes) return { canal, credenciais: existentes };

    const token = randomBytes(32).toString('hex');
    const segredo = randomBytes(32).toString('hex');
    const webhookUrl = urlWebhook(canal.id, segredo);
    const instanciaId = await cliente.criarInstancia({
      nome: `torres-${canal.id}`,
      token,
      webhookUrl,
    });
    const atual = await this.gravarInstancia(canal, {
      instanciaId,
      instanciaToken: this.segredos.cifrar(token),
      webhookToken: this.segredos.cifrar(segredo),
    });
    return { canal: atual, credenciais: { token, webhookUrl } };
  }

  @Transactional()
  private async gravarInstancia(
    canal: CanalWhatsapp,
    dados: { instanciaId: string; instanciaToken: string; webhookToken: string },
  ): Promise<CanalWhatsapp> {
    const atual = await this.txHost.tx.canalWhatsapp.update({
      where: { id: canal.id },
      data: dados,
    });
    await this.audit.record({
      action: 'UPDATE',
      entity: ENTITY,
      entityId: canal.id,
      before: { instanciaId: canal.instanciaId },
      after: { instanciaId: atual.instanciaId },
    });
    return atual;
  }

  @Transactional()
  private async gravarStatus(
    canal: CanalWhatsapp,
    status: CanalWhatsappStatus,
    userId?: string,
  ): Promise<void> {
    if (canal.status === status) return;
    await this.txHost.tx.canalWhatsapp.update({ where: { id: canal.id }, data: { status } });
    await this.audit.record({
      action: 'UPDATE',
      entity: ENTITY,
      entityId: canal.id,
      before: { status: canal.status },
      after: { status },
      userId,
    });
    canal.status = status;
  }

  /** Token da instância e URL do webhook decifrados; `null` sem instância ou se ilegíveis. */
  private credenciais(canal: CanalWhatsapp): Credenciais | null {
    if (!canal.instanciaId || !canal.instanciaToken || !canal.webhookToken) return null;
    const token = this.segredos.decifrar(canal.instanciaToken);
    const segredo = this.segredos.decifrar(canal.webhookToken);
    if (!token || !segredo) {
      this.logger.warn(`Canal ${canal.id}: credenciais da instância ilegíveis`);
      return null;
    }
    return { token, webhookUrl: urlWebhook(canal.id, segredo) };
  }

  private async cliente(tipo: CanalWhatsappTipo): Promise<ClienteProvedorWhatsapp> {
    if (tipo === 'CLOUD_API') {
      throw new BusinessException(
        'CANAL_WHATSAPP_SEM_QR_CODE',
        'Canais Cloud API não são conectados por QR Code.',
      );
    }
    const conexao = await this.integracoes.conexao(tipo);
    if (!conexao) {
      throw new BusinessException(
        'CANAL_WHATSAPP_SEM_INTEGRACAO',
        `Configure a conexão do ${ROTULO_PROVEDOR_WHATSAPP[tipo]} em Minha Empresa › Integrações.`,
      );
    }
    return this.criarCliente(tipo, conexao);
  }

  /** Ponto de troca nos testes. */
  protected criarCliente(
    tipo: ProvedorWhatsapp,
    conexao: ConexaoWhatsapp,
  ): ClienteProvedorWhatsapp {
    return tipo === 'DINASTI_API'
      ? new DinastiApiCliente(conexao)
      : new EvolutionGoCliente(conexao);
  }

  private async carregar(id: string): Promise<CanalWhatsapp> {
    const canal = await this.txHost.tx.canalWhatsapp.findFirst({ where: { id, deletedAt: null } });
    if (!canal) throw new BusinessException(ErrorCode.NOT_FOUND, NAO_ENCONTRADO, { status: 404 });
    return canal;
  }
}

/**
 * URL que o provedor chama a cada evento: `WHATSAPP_WEBHOOK_BASE_URL` (endereço da API visto
 * pelo servidor do WhatsApp, ex.: `http://api-homologacao:3000`) + canal + segredo. Sem a
 * variável, a instância fica sem webhook e o status só muda pela consulta do modal.
 */
function urlWebhook(canalId: string, segredo: string): string | null {
  const base = process.env.WHATSAPP_WEBHOOK_BASE_URL?.trim().replace(/\/+$/, '');
  if (!base) return null;
  return `${base}/api/configuracoes-gestao/canais-whatsapp/${canalId}/webhook/${segredo}`;
}

function iguais(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

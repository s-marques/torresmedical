import { Transactional, TransactionHost } from '@nestjs-cls/transactional';
import { Injectable, Logger } from '@nestjs/common';
import {
  INTEGRACAO_WHATSAPP_TOKEN_FINAL,
  PROVEDORES_WHATSAPP,
  type IntegracaoWhatsapp as IntegracaoWhatsappDto,
  type ProvedorWhatsapp,
  type ResultadoTesteWhatsapp,
  type SalvarIntegracaoWhatsappInput,
  type TesteConexaoWhatsapp,
} from '@torres/shared';
import type { IntegracaoWhatsapp } from '../../../generated/prisma/client';
import { AuditService } from '../../../common/audit/audit.service';
import { SegredosService } from '../../../common/crypto/segredos.service';
import { BusinessException } from '../../../common/errors/api.exception';
import type { PrismaAdapter } from '../../../common/prisma/prisma-transaction';

const ENTITY = 'IntegracaoWhatsapp';
const TIMEOUT_MS = 10_000;

/** Conexão decifrada de um provedor, para a integração (envio, QR Code, webhook). */
export interface ConexaoWhatsapp {
  baseUrl: string;
  token: string;
}

interface RotasTeste {
  /** Verificação de saúde, sem autenticação. */
  saude: string;
  /** Rota administrativa que só responde 200 com o token certo. */
  autenticada: string;
  /** Cabeçalho que leva o token. */
  cabecalho: string;
}

/**
 * Rotas conferidas no código e na documentação oficial de cada provedor (issue #374):
 * DinastiAPI (coleção Postman de `DinastIA-UK/use-dinastiapi`) e Evolution Go
 * (`pkg/routes/routes.go` e `pkg/middleware/auth_middleware.go` de `evolution-foundation/evolution-go`).
 */
const ROTAS_TESTE: Readonly<Record<ProvedorWhatsapp, RotasTeste>> = {
  DINASTI_API: {
    saude: '/health',
    autenticada: '/admin/instances/status',
    cabecalho: 'Authorization',
  },
  EVOLUTION_GO: { saude: '/server/ok', autenticada: '/instance/all', cabecalho: 'apikey' },
};

type Requisicao = { tipo: 'resposta'; status: number } | { tipo: 'sem-resposta' };

/**
 * Conexão com os gateways de WhatsApp da VPS, em Minha Empresa › Integrações (issue #374). Um
 * registro por provedor, com a URL do servidor e o token admin (DinastiAPI) ou a chave global
 * (Evolution Go), cifrado. O token nunca volta na API nem vai para o log ou o audit_log.
 * Sem `:id` nas rotas (o provedor identifica o registro), a auditoria é gravada aqui.
 */
@Injectable()
export class IntegracoesWhatsappService {
  private readonly logger = new Logger(IntegracoesWhatsappService.name);

  constructor(
    private readonly txHost: TransactionHost<PrismaAdapter>,
    private readonly segredos: SegredosService,
    private readonly audit: AuditService,
  ) {}

  /** Sempre os dois provedores, configurados ou não, na ordem de `PROVEDORES_WHATSAPP`. */
  async listar(): Promise<IntegracaoWhatsappDto[]> {
    const registros = await this.txHost.tx.integracaoWhatsapp.findMany();
    const porProvedor = new Map(registros.map((r) => [r.provedor, r]));
    return PROVEDORES_WHATSAPP.map((provedor) => this.toDto(provedor, porProvedor.get(provedor)));
  }

  /** "Salvar": cria ou altera. O token em branco mantém o atual; na criação é obrigatório. */
  @Transactional()
  async salvar(
    provedor: ProvedorWhatsapp,
    input: SalvarIntegracaoWhatsappInput,
  ): Promise<IntegracaoWhatsappDto> {
    const antes = await this.buscar(provedor);
    const token = input.token ? this.segredos.cifrar(input.token) : antes?.token;
    if (!token) {
      throw new BusinessException('INTEGRACAO_WHATSAPP_TOKEN_OBRIGATORIO', 'Informe o token', {
        status: 400,
        details: [{ field: 'token', message: 'Informe o token' }],
      });
    }
    const dados = { baseUrl: input.baseUrl, token };
    const depois = antes
      ? await this.txHost.tx.integracaoWhatsapp.update({ where: { id: antes.id }, data: dados })
      : await this.txHost.tx.integracaoWhatsapp.create({ data: { provedor, ...dados } });
    await this.audit.record({
      action: antes ? 'UPDATE' : 'CREATE',
      entity: ENTITY,
      entityId: depois.id,
      before: antes,
      after: depois,
    });
    return this.toDto(provedor, depois);
  }

  /** "Remover configuração". Os canais do provedor ficam, mas sem conexão até configurar de novo. */
  @Transactional()
  async remover(provedor: ProvedorWhatsapp): Promise<IntegracaoWhatsappDto> {
    const antes = await this.buscarOuFalhar(provedor);
    await this.txHost.tx.integracaoWhatsapp.delete({ where: { id: antes.id } });
    await this.audit.record({
      action: 'DELETE',
      entity: ENTITY,
      entityId: antes.id,
      before: antes,
    });
    return this.toDto(provedor, undefined);
  }

  /**
   * "Testar conexão": a verificação de saúde do provedor e uma rota administrativa com o token.
   * Não lê o corpo das respostas (a lista de instâncias traz números) e não loga URL nem token.
   */
  async testar(provedor: ProvedorWhatsapp): Promise<TesteConexaoWhatsapp> {
    const conexao = await this.conexao(provedor);
    if (!conexao) throw this.naoConfigurada();
    const rotas = ROTAS_TESTE[provedor];

    const saude = await this.requisitar(`${conexao.baseUrl}${rotas.saude}`);
    let teste: TesteConexaoWhatsapp;
    if (saude.tipo === 'sem-resposta') teste = resultado('SEM_RESPOSTA', null);
    else if (!sucesso(saude.status)) teste = resultado('INDISPONIVEL', saude.status);
    else {
      const autenticada = await this.requisitar(`${conexao.baseUrl}${rotas.autenticada}`, {
        [rotas.cabecalho]: conexao.token,
      });
      teste =
        autenticada.tipo === 'sem-resposta'
          ? resultado('SEM_RESPOSTA', null)
          : resultado(classificar(autenticada.status), autenticada.status);
    }
    this.logger.log({ provedor, resultado: teste.resultado }, 'Teste de conexão do WhatsApp');
    return teste;
  }

  /**
   * Conexão decifrada (para a integração). `null` sem configuração. Falha se o token não decifra
   * (ex.: `SECRETS_ENCRYPTION_KEY` trocada depois de salvar).
   */
  async conexao(provedor: ProvedorWhatsapp): Promise<ConexaoWhatsapp | null> {
    const registro = await this.buscar(provedor);
    if (!registro) return null;
    const token = this.segredos.decifrar(registro.token);
    if (token === null) {
      throw new BusinessException(
        'INTEGRACAO_WHATSAPP_TOKEN_ILEGIVEL',
        'O token salvo não pode ser lido. Salve o token de novo.',
      );
    }
    return { baseUrl: registro.baseUrl, token };
  }

  private async requisitar(url: string, cabecalhos?: Record<string, string>): Promise<Requisicao> {
    try {
      const resposta = await fetch(url, {
        headers: cabecalhos,
        redirect: 'manual',
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      await resposta.body?.cancel();
      return { tipo: 'resposta', status: resposta.status };
    } catch {
      return { tipo: 'sem-resposta' };
    }
  }

  private buscar(provedor: ProvedorWhatsapp): Promise<IntegracaoWhatsapp | null> {
    return this.txHost.tx.integracaoWhatsapp.findUnique({ where: { provedor } });
  }

  private async buscarOuFalhar(provedor: ProvedorWhatsapp): Promise<IntegracaoWhatsapp> {
    const registro = await this.buscar(provedor);
    if (!registro) throw this.naoConfigurada();
    return registro;
  }

  private naoConfigurada(): BusinessException {
    return new BusinessException(
      'INTEGRACAO_WHATSAPP_NAO_CONFIGURADA',
      'Provedor de WhatsApp não configurado',
      { status: 404 },
    );
  }

  private toDto(
    provedor: ProvedorWhatsapp,
    registro: IntegracaoWhatsapp | undefined | null,
  ): IntegracaoWhatsappDto {
    if (!registro) {
      return {
        provedor,
        configurado: false,
        baseUrl: null,
        tokenDefinido: false,
        tokenFinal: null,
        updatedAt: null,
      };
    }
    const token = this.segredos.decifrar(registro.token);
    return {
      provedor,
      configurado: true,
      baseUrl: registro.baseUrl,
      tokenDefinido: true,
      tokenFinal:
        token && token.length > INTEGRACAO_WHATSAPP_TOKEN_FINAL * 2
          ? token.slice(-INTEGRACAO_WHATSAPP_TOKEN_FINAL)
          : null,
      updatedAt: registro.updatedAt.toISOString(),
    };
  }
}

function sucesso(status: number): boolean {
  return status >= 200 && status < 300;
}

function classificar(status: number): ResultadoTesteWhatsapp {
  if (sucesso(status)) return 'OK';
  if (status === 401 || status === 403) return 'NAO_AUTORIZADO';
  if (status === 503) return 'INDISPONIVEL';
  return 'ERRO_HTTP';
}

function resultado(
  resultadoTeste: ResultadoTesteWhatsapp,
  httpStatus: number | null,
): TesteConexaoWhatsapp {
  return { ok: resultadoTeste === 'OK', resultado: resultadoTeste, httpStatus };
}

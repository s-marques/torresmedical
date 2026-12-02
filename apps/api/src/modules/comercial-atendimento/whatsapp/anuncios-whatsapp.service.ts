import { TransactionHost } from '@nestjs-cls/transactional';
import { Injectable } from '@nestjs/common';
import {
  ANUNCIOS_WHATSAPP_PERIODO_PADRAO_DIAS,
  registrarAnuncioWhatsappSchema,
  type AnunciosWhatsappResponse,
  type ListAnunciosWhatsappQuery,
  type RegistrarAnuncioWhatsappInput,
} from '@torres/shared';
import type { AnuncioOrigemWhatsapp, Prisma } from '../../../generated/prisma/client';
import { BusinessException } from '../../../common/errors/api.exception';
import { ErrorCode } from '../../../common/errors/error-codes';
import type { PrismaAdapter } from '../../../common/prisma/prisma-transaction';
import { CanaisWhatsappService } from '../../configuracoes-gestao/canais-whatsapp/canais-whatsapp.service';
import { agoraNaClinica } from '../campanhas/relogio-clinica';
import { intervaloDoDia, somarDias } from '../confirmacoes/envio-confirmacao.service';

/** Rótulo do cabeçalho da conversa: "Veio de anúncio · Facebook". */
export function rotuloOrigemAnuncio(origemApp: string): string {
  const app = origemApp.trim();
  return app ? app.charAt(0).toUpperCase() + app.slice(1).toLowerCase() : 'Anúncio';
}

/**
 * Cliques em anúncio (Click-to-WhatsApp) que originam conversas. O registro vem da integração
 * com o provedor (issue própria); a leitura agrupa as conversas por anúncio.
 */
@Injectable()
export class AnunciosWhatsappService {
  constructor(
    private readonly txHost: TransactionHost<PrismaAdapter>,
    private readonly canais: CanaisWhatsappService,
  ) {}

  /**
   * Grava o clique da mensagem e atualiza o resumo do anúncio na conversa (o mais recente
   * vence). Idempotente por `idExternoMensagem`: reprocessar o mesmo evento devolve o registro.
   */
  async registrar(
    conversaId: string,
    mensagemId: string | null,
    entrada: RegistrarAnuncioWhatsappInput,
  ): Promise<AnuncioOrigemWhatsapp> {
    const dados = registrarAnuncioWhatsappSchema.parse(entrada);
    const existente = await this.txHost.tx.anuncioOrigemWhatsapp.findUnique({
      where: { idExternoMensagem: dados.idExternoMensagem },
    });
    if (existente) return existente;

    const conversa = await this.txHost.tx.conversaWhatsapp.findUnique({
      where: { id: conversaId },
      select: { id: true },
    });
    if (!conversa) {
      throw new BusinessException(ErrorCode.NOT_FOUND, 'Conversa não encontrada', { status: 404 });
    }
    const cliqueEm = new Date(dados.cliqueEm);
    const clique = await this.txHost.tx.anuncioOrigemWhatsapp.create({
      data: { ...dados, cliqueEm, conversaId, mensagemId },
    });
    const maisRecente = await this.txHost.tx.anuncioOrigemWhatsapp.findFirst({
      where: { conversaId, cliqueEm: { gt: cliqueEm } },
      select: { id: true },
    });
    if (!maisRecente) {
      await this.txHost.tx.conversaWhatsapp.update({
        where: { id: conversaId },
        data: {
          anuncioOrigem: rotuloOrigemAnuncio(dados.origemApp),
          anuncioTitulo: dados.titulo || null,
          anuncioUrl: dados.url || null,
        },
      });
    }
    return clique;
  }

  /** Período com os padrões: Até = hoje e De = Até menos 30 dias (dias da clínica). */
  periodo(query: ListAnunciosWhatsappQuery): { de: string; ate: string } {
    const ate = query.ate ?? agoraNaClinica().dia;
    const de = query.de ?? somarDias(ate, -ANUNCIOS_WHATSAPP_PERIODO_PADRAO_DIAS);
    if (de > ate) {
      throw new BusinessException(
        'PERIODO_INVALIDO',
        'A data inicial deve ser anterior ou igual à data final',
        { status: 400, details: [{ field: 'de', message: 'Maior que a data final' }] },
      );
    }
    return { de, ate };
  }

  /** Cliques e conversas por anúncio no período, do anúncio com mais cliques para o menor. */
  async porAnuncio(query: ListAnunciosWhatsappQuery): Promise<AnunciosWhatsappResponse> {
    const { de, ate } = this.periodo(query);
    const where: Prisma.AnuncioOrigemWhatsappWhereInput = {
      cliqueEm: { gte: intervaloDoDia(de).gte, lt: intervaloDoDia(ate).lt },
      // Conversa de canal sem acesso para o usuário não entra na conta.
      conversa: { canal: this.canais.filtroAcesso() },
    };
    const [cliques, conversas, recentes] = await Promise.all([
      this.txHost.tx.anuncioOrigemWhatsapp.groupBy({
        by: ['anuncioId'],
        where,
        _count: { _all: true },
        _min: { cliqueEm: true },
        _max: { cliqueEm: true },
      }),
      this.txHost.tx.anuncioOrigemWhatsapp.groupBy({
        by: ['anuncioId', 'conversaId'],
        where,
      }),
      // O título e o link do anúncio podem mudar: vale o do clique mais recente.
      this.txHost.tx.anuncioOrigemWhatsapp.findMany({
        where,
        distinct: ['anuncioId'],
        orderBy: [{ anuncioId: 'asc' }, { cliqueEm: 'desc' }],
        select: { anuncioId: true, titulo: true, url: true, origemApp: true },
      }),
    ]);
    const conversasPorAnuncio = new Map<string, number>();
    for (const { anuncioId } of conversas) {
      conversasPorAnuncio.set(anuncioId, (conversasPorAnuncio.get(anuncioId) ?? 0) + 1);
    }
    const recentePorAnuncio = new Map(recentes.map((r) => [r.anuncioId, r]));
    const data = cliques
      .map((c) => ({
        anuncioId: c.anuncioId,
        titulo: recentePorAnuncio.get(c.anuncioId)?.titulo ?? '',
        url: recentePorAnuncio.get(c.anuncioId)?.url ?? '',
        origemApp: recentePorAnuncio.get(c.anuncioId)?.origemApp ?? '',
        cliques: c._count._all,
        conversas: conversasPorAnuncio.get(c.anuncioId) ?? 0,
        primeiroCliqueEm: (c._min.cliqueEm ?? new Date(0)).toISOString(),
        ultimoCliqueEm: (c._max.cliqueEm ?? new Date(0)).toISOString(),
      }))
      .sort((a, b) => b.cliques - a.cliques || a.anuncioId.localeCompare(b.anuncioId));
    return { de, ate, data };
  }
}

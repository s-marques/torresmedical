import { Transactional, TransactionHost } from '@nestjs-cls/transactional';
import { Injectable } from '@nestjs/common';
import {
  CONTRATO_REAJUSTE_AVISO_DIAS,
  CONTRATO_VALOR_MAX,
  calcularProximoReajuste,
  calcularValorReajustado,
  somarDiasIso,
  valorVigenteNaCompetencia,
  type AplicarReajusteContratoInput,
  type ContratoReajusteAlerta,
  type ContratoSalaReajuste as ReajusteDto,
  type ContratoSalaReajustesResponse,
} from '@torres/shared';
import { AuditService } from '../../../common/audit/audit.service';
import { RequestContextService } from '../../../common/context/request-context.service';
import { EscopoDadosService } from '../../../common/auth/escopo-dados.service';
import { BusinessException } from '../../../common/errors/api.exception';
import type { PrismaAdapter } from '../../../common/prisma/prisma-transaction';
import type { ContratoSalaReajuste } from '../../../generated/prisma/client';
import { ContratosSalaService } from './contratos-sala.service';
import { hojeEmSaoPaulo } from './data-local';

const diaISO = (data: Date) => data.toISOString().slice(0, 10);
const paraData = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const DIA_EM_MS = 86_400_000;

/**
 * Reajuste dos contratos de sala (issue #168): aplicar o percentual, manter o histórico de
 * valores e informar o valor vigente de cada competência para as cobranças.
 */
@Injectable()
export class ContratosSalaReajusteService {
  constructor(
    private readonly txHost: TransactionHost<PrismaAdapter>,
    private readonly contratos: ContratosSalaService,
    private readonly audit: AuditService,
    private readonly escopo: EscopoDadosService,
    private readonly contexto: RequestContextService,
  ) {}

  /** Histórico de valores do contrato, do reajuste mais recente para o mais antigo. */
  async listar(contratoId: string): Promise<ContratoSalaReajustesResponse> {
    await this.contratos.findById(contratoId);
    const registros = await this.txHost.tx.contratoSalaReajuste.findMany({
      where: { contratoSalaId: contratoId },
      orderBy: [{ vigenciaEm: 'desc' }, { createdAt: 'desc' }],
    });
    return { data: await this.toDtos(registros) };
  }

  /**
   * Aplica o percentual ao valor do contrato (valor mensal, por turno ou por hora), grava o
   * histórico e recalcula a próxima data (vigência + periodicidade). O reajuste vale para as
   * cobranças das competências a partir da vigência (`valorVigenteNaCompetencia`).
   */
  @Transactional()
  async aplicar(contratoId: string, input: AplicarReajusteContratoInput): Promise<ReajusteDto> {
    const contrato = await this.contratos.findById(contratoId);
    if (contrato.status !== 'ATIVO') {
      throw new BusinessException(
        'CONTRATO_NAO_ATIVO',
        'Só é possível reajustar um contrato ativo.',
        { status: 409 },
      );
    }
    if (input.vigenciaEm < contrato.dataBaseReajuste) {
      throw this.invalido(
        'vigenciaEm',
        'A vigência não pode ser anterior à data-base (início do contrato ou do último reajuste)',
      );
    }
    const valorNovo = calcularValorReajustado(contrato.valorUnitario, input.percentual);
    if (valorNovo > CONTRATO_VALOR_MAX || valorNovo <= 0) {
      throw this.invalido('percentual', 'O percentual resulta em um valor inválido');
    }

    const antes = await this.txHost.tx.contratoSala.findUniqueOrThrow({
      where: { id: contratoId },
    });
    const proximoReajusteEm = calcularProximoReajuste(
      input.vigenciaEm,
      contrato.periodicidadeMeses,
      contrato.indiceReajuste,
    );
    const depois = await this.txHost.tx.contratoSala.update({
      where: { id: contratoId },
      data: {
        valorUnitario: valorNovo,
        dataBaseReajuste: paraData(input.vigenciaEm),
        proximoReajusteEm: proximoReajusteEm ? paraData(proximoReajusteEm) : null,
        avisoReajusteDe: null,
      },
    });
    await this.audit.record({
      action: 'UPDATE',
      entity: 'ContratoSala',
      entityId: contratoId,
      before: antes,
      after: depois,
    });

    const criado = await this.txHost.tx.contratoSalaReajuste.create({
      data: {
        contratoSalaId: contratoId,
        vigenciaEm: paraData(input.vigenciaEm),
        percentual: input.percentual,
        indice: input.indice,
        valorAnterior: contrato.valorUnitario,
        valorNovo,
        observacao: input.observacao,
        usuarioId: this.contexto.getUserId() ?? null,
      },
    });
    const [dto] = await this.toDtos([criado]);
    if (!dto) throw new Error('Reajuste não encontrado após a criação');
    return dto;
  }

  /**
   * Valor unitário a cobrar na competência `AAAA-MM`: o valor atual, voltando ao anterior quando
   * há reajuste com vigência depois do início do mês.
   */
  async valorNaCompetencia(
    contratoId: string,
    valorAtual: number,
    competencia: string,
  ): Promise<number> {
    const registros = await this.txHost.tx.contratoSalaReajuste.findMany({
      where: { contratoSalaId: contratoId },
      select: { vigenciaEm: true, valorAnterior: true },
    });
    return valorVigenteNaCompetencia(
      valorAtual,
      registros.map((r) => ({
        vigenciaEm: diaISO(r.vigenciaEm),
        valorAnterior: Number(r.valorAnterior),
      })),
      competencia,
    );
  }

  /**
   * Contratos ativos com reajuste previsto nos próximos 30 dias, do mais próximo para o mais
   * distante (insumo da central de notificações, #160). Respeita o escopo do usuário.
   */
  async alertas(agora = new Date()): Promise<ContratoReajusteAlerta[]> {
    const hoje = hojeEmSaoPaulo(agora);
    const limite = somarDiasIso(hoje, CONTRATO_REAJUSTE_AVISO_DIAS);
    const registros = await this.txHost.tx.contratoSala.findMany({
      where: {
        deletedAt: null,
        status: 'ATIVO',
        sala: { deletedAt: null },
        proximoReajusteEm: { gte: paraData(hoje), lte: paraData(limite) },
        profissionalId: this.escopo.filtroProfissional(),
      },
      orderBy: [{ proximoReajusteEm: 'asc' }, { numero: 'asc' }],
      include: { sala: { select: { nome: true } }, profissional: { select: { nome: true } } },
    });
    const ativos = await this.contratos.ativosNoPeriodo(hoje, limite);
    const nomes = new Map(ativos.map((c) => [c.id, c.locatarioNome]));
    return registros.flatMap((r) => {
      if (!r.proximoReajusteEm) return [];
      const proximo = diaISO(r.proximoReajusteEm);
      return [
        {
          contratoId: r.id,
          contratoNumero: r.numero,
          salaNome: r.sala.nome,
          locatarioNome: r.profissional?.nome ?? nomes.get(r.id) ?? '',
          proximoReajusteEm: proximo,
          diasRestantes: Math.round(
            (paraData(proximo).getTime() - paraData(hoje).getTime()) / DIA_EM_MS,
          ),
          indice: r.indiceReajuste,
        },
      ];
    });
  }

  private invalido(field: string, message: string): BusinessException {
    return new BusinessException('REAJUSTE_INVALIDO', message, {
      status: 400,
      details: [{ field, message }],
    });
  }

  private async toDtos(registros: readonly ContratoSalaReajuste[]): Promise<ReajusteDto[]> {
    const ids = [...new Set(registros.flatMap((r) => (r.usuarioId ? [r.usuarioId] : [])))];
    const usuarios =
      ids.length === 0
        ? []
        : await this.txHost.tx.usuario.findMany({
            where: { id: { in: ids } },
            select: { id: true, nome: true },
          });
    const nomes = new Map(usuarios.map((u) => [u.id, u.nome]));
    return registros.map((r) => ({
      id: r.id,
      contratoId: r.contratoSalaId,
      vigenciaEm: diaISO(r.vigenciaEm),
      percentual: Number(r.percentual),
      indice: r.indice,
      valorAnterior: Number(r.valorAnterior),
      valorNovo: Number(r.valorNovo),
      observacao: r.observacao,
      usuarioId: r.usuarioId,
      usuarioNome: r.usuarioId ? (nomes.get(r.usuarioId) ?? null) : null,
      createdAt: r.createdAt.toISOString(),
    }));
  }
}

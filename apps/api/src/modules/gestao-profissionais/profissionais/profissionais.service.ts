import { TransactionHost } from '@nestjs-cls/transactional';
import { Injectable } from '@nestjs/common';
import type {
  AgendaProfissional,
  CreateProfissionalInput,
  ExportProfissionaisQuery,
  ClassificacaoMotivo,
  ClassificacaoParametros,
  ListProfissionaisQuery,
  LookupItem,
  LookupQuery,
  Profissional as ProfissionalDto,
  ProfissionalArquivoCampo,
  ProfissionalCor,
  ProfissionalExportColumn,
  UpdateProfissionalInput,
  ItemBusca,
} from '@torres/shared';
import { textoMotivoClassificacao } from '@torres/shared';
import type { Prisma, Profissional } from '../../../generated/prisma/client';
import { isUuid } from '../../../common/auth/tokens';
import { SegredosService } from '../../../common/crypto/segredos.service';
import { BusinessException } from '../../../common/errors/api.exception';
import { ErrorCode } from '../../../common/errors/error-codes';
import { ExportService, selectColumns } from '../../../common/export/export.service';
import type { ExportColumn, ExportFile } from '../../../common/export/export.types';
import {
  EntidadeLookupService,
  juntarDescricao,
  SELECIONAVEIS,
  type FonteLookup,
} from '../../../common/lookups/lookup-query';
import { paginate, searchWhere, toOrderBy, type Page } from '../../../common/pagination/paginate';
import type { PrismaAdapter } from '../../../common/prisma/prisma-transaction';
import { ArquivosService } from '../../../common/storage/arquivos.service';
import { ProfissionaisOnboardingService } from './profissionais-onboarding.service';
import { AcessoProfissionalService } from './acesso-profissional.service';

const COM_ESPECIALIDADE = { especialidade: { select: { nome: true } } } as const;
const NAO_EXCLUIDOS = { deletedAt: null } as const;

/** Include da tela Profissionais: especialidade, RQEs (com a especialidade de cada um) e contatos. */
const DETALHE = {
  especialidade: { select: { nome: true } },
  rqes: {
    include: { especialidade: { select: { nome: true } } },
    orderBy: { especialidade: { nome: 'asc' } },
  },
  contatosAdministrativos: { orderBy: [{ nome: 'asc' }, { id: 'asc' }] },
} satisfies Prisma.ProfissionalInclude;

type ProfissionalCompleto = Prisma.ProfissionalGetPayload<{ include: typeof DETALHE }>;

/** Profissional com o nome da especialidade. */
export type ProfissionalComEspecialidade = Prisma.ProfissionalGetPayload<{
  include: typeof COM_ESPECIALIDADE;
}>;

/** Uso do arquivo (`ARQUIVO_USOS`) e coluna de cada arquivo do cadastro. */
const ARQUIVOS: Record<
  ProfissionalArquivoCampo,
  { uso: 'foto-profissional' | 'logo-receita'; coluna: 'fotoArquivoId' | 'logoReceitaArquivoId' }
> = {
  foto: { uso: 'foto-profissional', coluna: 'fotoArquivoId' },
  'logo-receita': { uso: 'logo-receita', coluna: 'logoReceitaArquivoId' },
};

/** Colunas exportáveis, iguais às do grid. */
export const PROFISSIONAL_EXPORT_DEFINITIONS: readonly ExportColumn<
  Profissional,
  ProfissionalExportColumn
>[] = [
  { key: 'nome', header: 'Nome', value: (p) => p.nome, width: 3 },
  { key: 'registro', header: 'Registro', value: (p) => p.registro, width: 2 },
  { key: 'telefone', header: 'Telefone', value: (p) => p.telefone, width: 2 },
  { key: 'email', header: 'Email', value: (p) => p.email, width: 3 },
  {
    key: 'duracaoPadrao',
    header: 'Duração (min)',
    type: 'number',
    value: (p) => p.duracaoPadrao,
  },
  {
    key: 'valorConsulta',
    header: 'Consulta',
    type: 'currency',
    value: (p) => (p.valorConsulta === null ? null : Number(p.valorConsulta)),
  },
  { key: 'ativo', header: 'Status', value: (p) => (p.ativo ? 'Ativo' : 'Inativo') },
];

export interface FichaProfissional {
  telefone: string | null;
  especialidadeId: string | null;
  especialidade: string | null;
}

/** Profissional (médico, dentista, nutricionista…) do módulo Gestão Profissionais. */
@Injectable()
export class ProfissionaisService extends EntidadeLookupService<
  LookupQuery<'profissionais'>,
  Prisma.ProfissionalWhereInput,
  ProfissionalComEspecialidade
> {
  protected readonly naoEncontrado = 'Profissional não encontrado';
  protected readonly fonte: FonteLookup<
    Prisma.ProfissionalWhereInput,
    ProfissionalComEspecialidade
  > = {
    findMany: (args) =>
      this.txHost.tx.profissional.findMany({ ...args, include: COM_ESPECIALIDADE }),
    count: (args) => this.txHost.tx.profissional.count(args),
    findFirst: (args) =>
      this.txHost.tx.profissional.findFirst({ ...args, include: COM_ESPECIALIDADE }),
  };

  constructor(
    private readonly txHost: TransactionHost<PrismaAdapter>,
    private readonly exportService: ExportService,
    private readonly segredos: SegredosService,
    private readonly arquivos: ArquivosService,
    private readonly onboarding: ProfissionaisOnboardingService,
    private readonly acesso: AcessoProfissionalService,
  ) {
    super();
  }

  protected filtro(query: LookupQuery<'profissionais'>): Prisma.ProfissionalWhereInput {
    return {
      ...SELECIONAVEIS,
      especialidadeId: query.especialidadeId,
      ...searchWhere(query.search, ['nome', 'registro']),
    };
  }

  /** Total de profissionais ativos (alimenta o painel). */
  contarAtivos(): Promise<number> {
    return this.fonte.count({ where: SELECIONAVEIS });
  }

  protected toItem(profissional: ProfissionalComEspecialidade): LookupItem {
    return {
      id: profissional.id,
      label: profissional.nome,
      descricao: juntarDescricao(profissional.especialidade?.nome, profissional.registro),
    };
  }

  // -------------------------------------------------------------------------------------------
  // Tela Profissionais

  /** Resposta da API: valores decimais viram número e a Secret Key da Memed nunca sai. */
  toDto({
    deletedAt: _deletedAt,
    especialidade,
    memedApiToken,
    memedSecretKey,
    rqes,
    contatosAdministrativos,
    valorConsulta,
    comissao,
    dataNascimento,
    classificacaoMotivo,
    classificacaoParametros,
    classificacaoEm,
    ...resto
  }: ProfissionalCompleto): ProfissionalDto {
    const parametros = (
      classificacaoParametros !== null &&
      typeof classificacaoParametros === 'object' &&
      !Array.isArray(classificacaoParametros)
        ? classificacaoParametros
        : {}
    ) as ClassificacaoParametros;
    return {
      ...resto,
      classificacaoMotivo: classificacaoMotivo as ClassificacaoMotivo | null,
      classificacaoParametros: parametros,
      classificacaoMotivoTexto: classificacaoMotivo
        ? textoMotivoClassificacao(classificacaoMotivo as ClassificacaoMotivo, parametros)
        : null,
      classificacaoEm: classificacaoEm?.toISOString() ?? null,
      especialidadeNome: especialidade?.nome ?? null,
      profissao: resto.profissao,
      rqes: rqes.map((r) => ({
        id: r.id,
        numero: r.numero,
        especialidadeId: r.especialidadeId,
        especialidadeNome: r.especialidade.nome,
      })),
      contatosAdministrativos: contatosAdministrativos.map((c) => ({
        id: c.id,
        nome: c.nome,
        funcao: c.funcao,
        telefone: c.telefone,
        email: c.email,
      })),
      corCalendario: resto.corCalendario as ProfissionalCor,
      valorConsulta: valorConsulta === null ? null : Number(valorConsulta),
      comissao: comissao === null ? null : Number(comissao),
      dataNascimento: dataNascimento?.toISOString().slice(0, 10) ?? null,
      memedApiToken: memedApiToken ? this.segredos.decifrar(memedApiToken) : null,
      memedSecretKeyDefinida: memedSecretKey !== null,
      createdAt: resto.createdAt.toISOString(),
      updatedAt: resto.updatedAt.toISOString(),
    };
  }

  list(query: ListProfissionaisQuery): Promise<Page<ProfissionalDto>> {
    const where = this.where(query);
    const orderBy = toOrderBy(query.sort);
    return paginate(query, {
      findMany: async (page) =>
        (
          await this.txHost.tx.profissional.findMany({
            where,
            orderBy,
            include: DETALHE,
            ...page,
          })
        ).map((p) => this.toDto(p)),
      count: () => this.txHost.tx.profissional.count({ where }),
    });
  }

  async detalhe(id: string): Promise<ProfissionalDto> {
    return this.toDto(await this.buscar(id));
  }

  async create(input: CreateProfissionalInput): Promise<ProfissionalDto> {
    await this.validar(input);
    const { rqes, contatosAdministrativos, ...dados } = this.dados(input, null);
    const criado = await this.txHost.tx.profissional.create({
      data: {
        ...dados,
        rqes: { create: rqes },
        contatosAdministrativos: { create: contatosAdministrativos },
      },
      include: DETALHE,
    });
    return this.toDto(criado);
  }

  async update(id: string, input: UpdateProfissionalInput): Promise<ProfissionalDto> {
    const atual = await this.buscar(id);
    await this.validar(input);
    const { rqes, contatosAdministrativos, ...dados } = this.dados(input, atual);
    const alterado = await this.txHost.tx.profissional.update({
      where: { id },
      data: {
        ...dados,
        rqes: { deleteMany: {}, create: rqes },
        contatosAdministrativos: { deleteMany: {}, create: contatosAdministrativos },
      },
      include: DETALHE,
    });
    return this.toDto(alterado);
  }

  /** Ativar / Desativar (menu da linha). */
  async alterarStatus(id: string, ativo: boolean): Promise<ProfissionalDto> {
    const atual = await this.buscar(id);
    // Com onboarding em andamento, só ativa com as etapas obrigatórias concluídas (issue #142).
    if (ativo && !atual.ativo) await this.onboarding.garantirPodeAtivar(id);
    const alterado = await this.txHost.tx.profissional.update({
      where: { id },
      data: { ativo },
      include: DETALHE,
    });
    // Profissional inativo perde o acesso do usuário vinculado (issue #156).
    if (!ativo) await this.acesso.avaliar(id);
    return this.toDto(alterado);
  }

  /** Grava (ou remove, com `null`) a foto ou a logo da receita, já enviadas em `/api/arquivos`. */
  async definirArquivo(
    id: string,
    campo: ProfissionalArquivoCampo,
    arquivoId: string | null,
  ): Promise<ProfissionalDto> {
    const atual = await this.buscar(id);
    const { uso, coluna } = ARQUIVOS[campo];
    if (arquivoId && arquivoId !== atual[coluna]) {
      if (!(await this.arquivos.vincular(arquivoId, uso))) {
        throw new BusinessException('ARQUIVO_USO_INVALIDO', 'Arquivo inválido para este campo', {
          status: 400,
          details: [{ field: 'arquivoId', message: 'O arquivo enviado não é do tipo esperado' }],
        });
      }
    }
    const alterado = await this.txHost.tx.profissional.update({
      where: { id },
      data: { [coluna]: arquivoId },
      include: DETALHE,
    });
    return this.toDto(alterado);
  }

  /** Exclusão lógica: agendamentos e receitas antigas continuam apontando para o profissional. */
  async remove(id: string): Promise<ProfissionalDto> {
    await this.buscar(id);
    const excluido = await this.txHost.tx.profissional.update({
      where: { id },
      data: { deletedAt: new Date() },
      include: DETALHE,
    });
    await this.acesso.avaliar(id);
    return this.toDto(excluido);
  }

  async export(query: ExportProfissionaisQuery): Promise<ExportFile> {
    const where = this.where(query);
    this.exportService.ensureWithinLimit(await this.txHost.tx.profissional.count({ where }));
    const rows = await this.txHost.tx.profissional.findMany({
      where,
      orderBy: toOrderBy(query.sort),
    });
    return this.exportService.export({
      format: query.format,
      title: 'Profissionais',
      filename: 'profissionais',
      columns: selectColumns(PROFISSIONAL_EXPORT_DEFINITIONS, query.columns),
      rows,
    });
  }

  /** Profissionais ativos, em ordem alfabética, com a cor do calendário (colunas e filtro da Agenda). */
  async listarParaAgenda(): Promise<AgendaProfissional[]> {
    const profissionais = await this.txHost.tx.profissional.findMany({
      where: SELECIONAVEIS,
      include: COM_ESPECIALIDADE,
      orderBy: { nome: 'asc' },
    });
    return profissionais.map((p) => ({
      id: p.id,
      nome: p.nome,
      especialidade: p.especialidade?.nome ?? null,
      cor: p.corCalendario as ProfissionalCor,
    }));
  }

  /** Ids dos profissionais não excluídos da especialidade (filtro da Agenda matricial, #137). */
  async idsDaEspecialidade(especialidadeId: string): Promise<string[]> {
    const profissionais = await this.txHost.tx.profissional.findMany({
      where: { especialidadeId, ...NAO_EXCLUIDOS },
      select: { id: true },
    });
    return profissionais.map((p) => p.id);
  }

  /** Profissional não excluído (ativo ou inativo), para as telas de agenda do cadastro. */
  async garantirExiste(id: string): Promise<void> {
    await this.buscar(id);
  }

  /** Especialidade e telefone do cadastro, para a ficha do lead no CRM (issue #406). */
  async fichasPorIds(ids: readonly string[]): Promise<ReadonlyMap<string, FichaProfissional>> {
    if (ids.length === 0) return new Map();
    const profissionais = await this.txHost.tx.profissional.findMany({
      where: { id: { in: [...new Set(ids)] }, ...NAO_EXCLUIDOS },
      select: {
        id: true,
        telefone: true,
        especialidadeId: true,
        especialidade: { select: { nome: true } },
      },
    });
    return new Map(
      profissionais.map((p) => [
        p.id,
        {
          telefone: p.telefone,
          especialidadeId: p.especialidadeId,
          especialidade: p.especialidade?.nome ?? null,
        },
      ]),
    );
  }

  /** Nome dos profissionais não excluídos entre os ids (cartões do CRM). */
  async nomesPorIds(ids: readonly string[]): Promise<ReadonlyMap<string, string>> {
    if (ids.length === 0) return new Map();
    const profissionais = await this.txHost.tx.profissional.findMany({
      where: { id: { in: [...new Set(ids)] }, ...NAO_EXCLUIDOS },
      select: { id: true, nome: true },
    });
    return new Map(profissionais.map((p) => [p.id, p.nome]));
  }

  /** Ids dos profissionais cujo nome, CPF ou telefone casam com a busca (busca do CRM). */
  async idsPorBusca(search: string, limite = 500): Promise<string[]> {
    const digitos = search.replaceAll(/\D/g, '');
    const profissionais = await this.txHost.tx.profissional.findMany({
      where: {
        ...NAO_EXCLUIDOS,
        OR: [
          { nome: { contains: search, mode: 'insensitive' } },
          ...(digitos ? [{ cpf: { contains: digitos } }, { telefone: { contains: digitos } }] : []),
        ],
      },
      select: { id: true },
      take: limite,
    });
    return profissionais.map((p) => p.id);
  }

  /**
   * Busca global do ⌘K (issue #159): nome, CRM (registro), e-mail, telefone e CNPJ. `escopoIds`
   * restringe aos profissionais do escopo do usuário (`null` = todos).
   */
  async buscaGlobal(
    termo: string,
    limite: number,
    escopoIds: readonly string[] | null,
  ): Promise<ItemBusca[]> {
    const profissionais = await this.txHost.tx.profissional.findMany({
      where: {
        ...NAO_EXCLUIDOS,
        ...(escopoIds === null ? {} : { id: { in: [...escopoIds] } }),
        ...this.busca(termo),
      },
      orderBy: [{ nome: 'asc' }, { id: 'asc' }],
      take: limite,
      select: { id: true, nome: true, registro: true },
    });
    return profissionais.map((p) => ({
      id: p.id,
      titulo: p.nome,
      descricao: p.registro,
      rota: `/profissionais?search=${encodeURIComponent(termo)}`,
    }));
  }

  private where(
    query: Pick<ListProfissionaisQuery, 'search' | 'status' | 'classificacao'>,
  ): Prisma.ProfissionalWhereInput {
    return {
      ...NAO_EXCLUIDOS,
      ativo: query.status ? query.status === 'ativo' : undefined,
      classificacao: query.classificacao,
      ...this.busca(query.search),
    };
  }

  /** Busca por nome, registro, e-mail, telefone ou CNPJ (só dígitos, com ou sem máscara). */
  private busca(search: string | undefined): Prisma.ProfissionalWhereInput {
    const texto = searchWhere(search, ['nome', 'registro', 'email', 'telefone']);
    if (!texto) return {};
    const digitos = search?.replaceAll(/\D/g, '') ?? '';
    return { OR: [...texto.OR, ...(digitos ? [{ cnpj: { contains: digitos } }] : [])] };
  }

  private async buscar(id: string): Promise<ProfissionalCompleto> {
    const profissional = isUuid(id)
      ? await this.txHost.tx.profissional.findFirst({
          where: { id, ...NAO_EXCLUIDOS },
          include: DETALHE,
        })
      : null;
    if (!profissional) {
      throw new BusinessException(ErrorCode.NOT_FOUND, this.naoEncontrado, { status: 404 });
    }
    return profissional;
  }

  private dados(input: CreateProfissionalInput, atual: Profissional | null) {
    const { memedSecretKey, memedApiToken, rqes, contatosAdministrativos, ...resto } = input;
    return {
      ...resto,
      rqes: rqes.map(({ numero, especialidadeId }) => ({ numero, especialidadeId })),
      contatosAdministrativos,
      dataNascimento: input.dataNascimento
        ? new Date(`${input.dataNascimento}T00:00:00.000Z`)
        : null,
      memedApiToken: memedApiToken ? this.segredos.cifrar(memedApiToken) : null,
      // Secret Key em branco mantém a gravada; sem API Token não há credencial a guardar.
      memedSecretKey: !memedApiToken
        ? null
        : memedSecretKey
          ? this.segredos.cifrar(memedSecretKey)
          : (atual?.memedSecretKey ?? null),
    };
  }

  /** Regras que dependem do banco: a especialidade e as dos RQEs precisam existir e estar ativas. */
  private async validar(input: CreateProfissionalInput): Promise<void> {
    if (input.especialidadeId) {
      const especialidade = await this.txHost.tx.especialidade.findFirst({
        where: { id: input.especialidadeId, ...NAO_EXCLUIDOS },
        select: { ativo: true },
      });
      if (!especialidade?.ativo) {
        throw new BusinessException('ESPECIALIDADE_INVALIDA', 'Especialidade inválida', {
          status: 400,
          details: [{ field: 'especialidadeId', message: 'Especialidade inexistente ou inativa' }],
        });
      }
    }
    const ids = [...new Set(input.rqes.map((r) => r.especialidadeId))];
    if (ids.length === 0) return;
    const ativas = await this.txHost.tx.especialidade.count({
      where: { id: { in: ids }, ativo: true, ...NAO_EXCLUIDOS },
    });
    if (ativas !== ids.length) {
      throw new BusinessException('RQE_ESPECIALIDADE_INVALIDA', 'Especialidade do RQE inválida', {
        status: 400,
        details: [{ field: 'rqes', message: 'Especialidade do RQE inexistente ou inativa' }],
      });
    }
  }
}

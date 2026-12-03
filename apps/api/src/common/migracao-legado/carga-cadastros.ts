import {
  montarOrigemLegado,
  montarPacienteLegado,
  montarProfissionalLegado,
  montarUsuarioLegado,
  type ClienteLegadoLinha,
  type EnderecoLegado,
  type OrigemLegadoLinha,
  type ProfissionalLegadoLinha,
  type UsuarioLegadoLinha,
} from './cadastros-legado';
import type { ContextoMigracao } from './contexto-migracao';
import {
  montarEspecialidadesLegado,
  montarSalasLegado,
  montarServicosLegado,
} from './especialidades-servicos-legado';
import type { FonteLegado } from './fonte-legado';
import { MigracaoLegadoError } from './migracao-legado.error';
import type { EntidadeLegado } from './plano-de-carga';
import { converterTimestampLegado } from './datas-legado';

/**
 * Carga dos cadastros base do legado (issue #178, primeira entrega): origens, especialidades,
 * salas, profissionais, serviços, clientes (pacientes) e usuários. O nome de cada entidade é a
 * tabela do legado (chave do de-para `migracao_legado_ids`).
 *
 * Idempotência:
 * - pessoas (profissionais, clientes) e serviços: pelo id do legado (`upsertPorLegadoId`);
 *   reexecutar atualiza o mesmo registro;
 * - catálogos e usuários: pela chave natural no sistema novo (código da origem, nome da
 *   especialidade e da sala, e-mail do usuário). O registro que já existe não é alterado: só o
 *   de-para é gravado (`vincular`). Assim a carga não duplica o que a clínica já cadastrou.
 */
export const ENTIDADES_CADASTROS: readonly EntidadeLegado[] = [
  { nome: 'origens_cliente', modelo: 'origemCliente' },
  { nome: 'especialidades', modelo: 'especialidade' },
  { nome: 'salas', modelo: 'sala' },
  { nome: 'profissionais', modelo: 'profissional', dependeDe: ['especialidades'] },
  { nome: 'servicos_profissionais', modelo: 'servicoProfissional', dependeDe: ['profissionais'] },
  { nome: 'clientes', modelo: 'paciente', dependeDe: ['origens_cliente'] },
  { nome: 'usuarios', modelo: 'usuario', dependeDe: ['profissionais'] },
];

/** Motivos de recusa (códigos estáveis do relatório de conciliação). */
export const MOTIVOS_RECUSA_CADASTROS = {
  semNome: 'SEM_NOME',
  semEmail: 'SEM_EMAIL',
  profissionalNaoMigrado: 'PROFISSIONAL_NAO_MIGRADO',
  perfilSemEquivalente: 'PERFIL_SEM_EQUIVALENTE',
  perfilNovoInexistente: 'PERFIL_NOVO_INEXISTENTE',
  emailDeUsuarioExcluido: 'EMAIL_DE_USUARIO_EXCLUIDO',
} as const;

export interface OpcoesCarga {
  /** Tenant do legado (só o 8 tem dados). */
  tenantId: number;
}

const SEM_EXCLUIDOS = { deletedAt: null };

/** `select count(*)` de cada tabela do legado, para a reconciliação. */
export async function contagensCadastros(
  fonte: FonteLegado,
  { tenantId }: OpcoesCarga,
): Promise<Record<string, number>> {
  const contagens: Record<string, number> = {};
  for (const { nome } of ENTIDADES_CADASTROS) {
    // O nome vem da lista fixa acima (nunca de entrada externa).
    const [linha] = await fonte.consultar<{ total: string }>(
      `select count(*)::text as total from ${nome} where tenant_id = $1`,
      [tenantId],
    );
    contagens[nome] = Number(linha?.total ?? 0);
  }
  return contagens;
}

export async function carregarCadastros(
  ctx: ContextoMigracao,
  fonte: FonteLegado,
  opcoes: OpcoesCarga,
): Promise<void> {
  await carregarOrigens(ctx, fonte, opcoes);
  await carregarEspecialidades(ctx, fonte, opcoes);
  await carregarSalas(ctx, fonte, opcoes);
  await carregarProfissionais(ctx, fonte, opcoes);
  await carregarServicos(ctx, fonte, opcoes);
  await carregarPacientes(ctx, fonte, opcoes);
  await carregarUsuarios(ctx, fonte, opcoes);
}

export async function carregarOrigens(
  ctx: ContextoMigracao,
  fonte: FonteLegado,
  { tenantId }: OpcoesCarga,
): Promise<void> {
  const linhas = await fonte.consultar<OrigemLegadoLinha>(
    `select id, codigo, nome, ativo, ordem, created_at, updated_at
       from origens_cliente where tenant_id = $1 order by id`,
    [tenantId],
  );
  for (const linha of linhas) {
    const origem = montarOrigemLegado(linha);
    if (!origem) {
      ctx.recusar('origens_cliente', linha.id, MOTIVOS_RECUSA_CADASTROS.semNome);
      continue;
    }
    const existente = await ctx.prisma.origemCliente.findFirst({
      where: { codigo: origem.codigo, ...SEM_EXCLUIDOS },
      select: { id: true },
      orderBy: { createdAt: 'asc' },
    });
    if (existente) await ctx.vincular('origens_cliente', linha.id, existente.id);
    else await ctx.upsertPorLegadoId('origens_cliente', linha.id, origem.dados);
  }
}

export async function carregarEspecialidades(
  ctx: ContextoMigracao,
  fonte: FonteLegado,
  { tenantId }: OpcoesCarga,
): Promise<void> {
  const linhas = await fonte.consultar<{ id: number; nome: string; ativo: boolean | null }>(
    `select id, nome, ativo from especialidades where tenant_id = $1 order by id`,
    [tenantId],
  );
  const vazias = linhas.filter((l) => !l.nome?.trim());
  for (const linha of vazias) {
    ctx.recusar('especialidades', linha.id, MOTIVOS_RECUSA_CADASTROS.semNome);
  }
  const especialidades = montarEspecialidadesLegado(
    linhas.map((l) => ({ idLegado: String(l.id), nome: l.nome ?? '', ativo: l.ativo ?? true })),
  );
  for (const especialidade of especialidades) {
    const existente = await ctx.prisma.especialidade.findFirst({
      where: { nome: { equals: especialidade.nome, mode: 'insensitive' }, ...SEM_EXCLUIDOS },
      select: { id: true },
      orderBy: { createdAt: 'asc' },
    });
    const novoId =
      existente?.id ??
      (
        await ctx.upsertPorLegadoId('especialidades', especialidade.idLegado, {
          nome: especialidade.nome,
          ativo: especialidade.ativo,
        })
      ).novoId;
    // Duplicatas absorvidas (e a própria, se já existia) apontam para a especialidade mantida.
    for (const idLegado of especialidade.idsLegado) {
      if (existente || idLegado !== especialidade.idLegado) {
        await ctx.vincular('especialidades', idLegado, novoId);
      }
    }
  }
}

export async function carregarSalas(
  ctx: ContextoMigracao,
  fonte: FonteLegado,
  { tenantId }: OpcoesCarga,
): Promise<void> {
  const linhas = await fonte.consultar<{
    id: number;
    nome: string;
    numero: string | null;
    andar: string | null;
    tipo: string | null;
    capacidade: number | null;
    equipamentos: string | null;
    metragem: string | null;
    valor_hora: string | null;
    valor_turno: string | null;
    valor_mensal: string | null;
    ativo: boolean | null;
  }>(
    `select id, nome, numero, andar, tipo, capacidade, equipamentos, metragem, valor_hora,
            valor_turno, valor_mensal, ativo
       from salas where tenant_id = $1 order by id`,
    [tenantId],
  );
  const salas = montarSalasLegado(
    linhas.map((l) => ({
      idLegado: String(l.id),
      nome: l.nome ?? '',
      numero: l.numero,
      andar: l.andar,
      tipo: l.tipo,
      capacidade: l.capacidade,
      equipamentos: l.equipamentos,
      metragem: l.metragem,
      valorHora: l.valor_hora,
      valorTurno: l.valor_turno,
      valorMensal: l.valor_mensal,
      ativo: l.ativo,
    })),
  );
  for (const sala of salas) {
    if (!sala.nome) {
      ctx.recusar('salas', sala.idLegado, MOTIVOS_RECUSA_CADASTROS.semNome);
      continue;
    }
    const existente = await ctx.prisma.sala.findFirst({
      where: { nome: { equals: sala.nome, mode: 'insensitive' }, ...SEM_EXCLUIDOS },
      select: { id: true },
      orderBy: { createdAt: 'asc' },
    });
    const { idLegado, ...dados } = sala;
    if (existente) await ctx.vincular('salas', idLegado, existente.id);
    else await ctx.upsertPorLegadoId('salas', idLegado, dados);
  }
}

export async function carregarProfissionais(
  ctx: ContextoMigracao,
  fonte: FonteLegado,
  { tenantId }: OpcoesCarga,
): Promise<void> {
  const linhas = await fonte.consultar<ProfissionalLegadoLinha>(
    `select id, nome, especialidade, outras_especialidades, subespecialidade,
            registro_profissional, telefone, email, cor, duracao_padrao,
            valor_consulta::text as valor_consulta,
            comissao_percentual::text as comissao_percentual, cpf, rg, cnpj, data_nascimento,
            estado_civil, endereco, naturalidade, endereco_consultorio, telefone_receita,
            rodape_receita, cnes, layout_receita, ativo,
            coalesce(foto_url, '') <> '' as tem_foto,
            coalesce(logo_receita_url, cabecalho_receita_url, rodape_receita_img_url, '') <> ''
              as tem_arquivos_receita,
            coalesce(memed_token, memed_secret_key, '') <> '' as tem_memed,
            coalesce(certificado_a1_path, '') <> '' as tem_certificado,
            created_at, updated_at
       from profissionais where tenant_id = $1 order by id`,
    [tenantId],
  );
  for (const linha of linhas) {
    const profissional = montarProfissionalLegado(linha);
    if (!profissional.dados.nome) {
      ctx.recusar('profissionais', linha.id, MOTIVOS_RECUSA_CADASTROS.semNome);
      continue;
    }
    const especialidadeId = await especialidadePorNome(
      ctx,
      linha.id,
      profissional.nomeEspecialidade,
    );
    const { novoId } = await ctx.upsertPorLegadoId('profissionais', linha.id, {
      ...profissional.dados,
      especialidadeId,
    });
    for (const aviso of profissional.avisos) ctx.avisar('profissionais', linha.id, aviso);
    if (profissional.rqe) {
      if (especialidadeId) await gravarRqe(ctx, novoId, especialidadeId, profissional.rqe);
      else ctx.avisar('profissionais', linha.id, 'RQE_SEM_ESPECIALIDADE_MANTIDO_NO_REGISTRO');
    }
  }
}

/** Especialidade pelo nome (sem diferenciar maiúsculas); cria se não existir (#311). */
async function especialidadePorNome(
  ctx: ContextoMigracao,
  profissionalLegadoId: number,
  nome: string | null,
): Promise<string | null> {
  if (!nome) return null;
  const existente = await ctx.prisma.especialidade.findFirst({
    where: { nome: { equals: nome, mode: 'insensitive' }, ...SEM_EXCLUIDOS },
    select: { id: true },
    orderBy: { createdAt: 'asc' },
  });
  if (existente) return existente.id;
  ctx.avisar('profissionais', profissionalLegadoId, 'ESPECIALIDADE_CRIADA_PELO_NOME');
  return (await ctx.criarAuditado('especialidade', 'Especialidade', { nome })).id;
}

async function gravarRqe(
  ctx: ContextoMigracao,
  profissionalId: string,
  especialidadeId: string,
  numero: string,
): Promise<void> {
  const chave = { profissionalId_especialidadeId: { profissionalId, especialidadeId } };
  const atual = await ctx.prisma.profissionalRqe.findUnique({ where: chave });
  if (atual?.numero === numero) return;
  if (atual) {
    const depois = await ctx.prisma.profissionalRqe.update({ where: chave, data: { numero } });
    await ctx.auditar({
      action: 'UPDATE',
      entity: 'ProfissionalRqe',
      entityId: atual.id,
      before: atual,
      after: depois,
    });
    return;
  }
  await ctx.criarAuditado('profissionalRqe', 'ProfissionalRqe', {
    profissionalId,
    especialidadeId,
    numero,
  });
}

export async function carregarServicos(
  ctx: ContextoMigracao,
  fonte: FonteLegado,
  { tenantId }: OpcoesCarga,
): Promise<void> {
  const linhas = await fonte.consultar<{
    id: number;
    profissional_id: number;
    nome: string;
    descricao: string | null;
    categoria: string | null;
    valor: string;
    duracao_minutos: number | null;
    ativo: boolean | null;
    created_at: string | null;
    updated_at: string | null;
  }>(
    `select id, profissional_id, nome, descricao, categoria, valor::text as valor,
            duracao_minutos, ativo, created_at, updated_at
       from servicos_profissionais where tenant_id = $1 order by id`,
    [tenantId],
  );
  for (const linha of linhas) {
    const profissionalId = await ctx.novoIdSeMigrado('profissionais', linha.profissional_id);
    if (!profissionalId) {
      ctx.recusar(
        'servicos_profissionais',
        linha.id,
        MOTIVOS_RECUSA_CADASTROS.profissionalNaoMigrado,
      );
      continue;
    }
    const [servico] = montarServicosLegado([
      {
        idLegado: String(linha.id),
        profissionalId,
        nome: linha.nome ?? '',
        descricao: linha.descricao,
        categoria: linha.categoria,
        valor: linha.valor,
        duracaoMinutos: linha.duracao_minutos ?? 30,
        ativo: linha.ativo ?? true,
      },
    ]);
    if (!servico?.nome) {
      ctx.recusar('servicos_profissionais', linha.id, MOTIVOS_RECUSA_CADASTROS.semNome);
      continue;
    }
    const { idLegado, ...dados } = servico;
    const createdAt = linha.created_at ? converterTimestampLegado(linha.created_at) : undefined;
    await ctx.upsertPorLegadoId('servicos_profissionais', idLegado, {
      ...dados,
      ...(createdAt ? { createdAt } : {}),
    });
  }
}

export async function carregarPacientes(
  ctx: ContextoMigracao,
  fonte: FonteLegado,
  { tenantId }: OpcoesCarga,
): Promise<void> {
  const origens = await fonte.consultar<{ id: number; codigo: string }>(
    `select id, codigo from origens_cliente where tenant_id = $1`,
    [tenantId],
  );
  const origemPorCodigo = new Map<string, number>(
    origens.map((o) => [o.codigo.trim().toLowerCase(), o.id]),
  );
  const enderecos = await fonte.consultar<EnderecoLegado & { cliente_id: number }>(
    // Um endereço por cliente: o principal; sem principal, o mais recente.
    `select distinct on (cliente_id) cliente_id, cep, logradouro, numero, complemento, bairro,
            cidade, uf, codigo_ibge
       from enderecos where tenant_id = $1
      order by cliente_id, principal desc nulls last, updated_at desc nulls last, id desc`,
    [tenantId],
  );
  const enderecoPorCliente = new Map(enderecos.map((e) => [e.cliente_id, e]));
  const linhas = await fonte.consultar<ClienteLegadoLinha>(
    `select id, tipo_pessoa, nome, nome_social, email, telefone, celular, cpf, cnpj, rg,
            data_nascimento, sexo, profissao, observacoes, origem, ativo, status_paciente,
            menor_idade, responsavel_nome, responsavel_parentesco, responsavel_celular,
            razao_social, nome_fantasia, inscricao_estadual, cep, logradouro, numero,
            complemento, bairro, cidade, uf, codigo_ibge, aceita_whatsapp, created_at, updated_at
       from clientes where tenant_id = $1 order by id`,
    [tenantId],
  );

  const primeiroComDocumento = new Map<string, number>();
  for (const linha of linhas) {
    const codigoOrigem = linha.origem?.trim().toLowerCase();
    const origemLegadoId = codigoOrigem ? origemPorCodigo.get(codigoOrigem) : undefined;
    if (codigoOrigem && origemLegadoId === undefined) {
      ctx.avisar('clientes', linha.id, 'ORIGEM_DESCONHECIDA');
    }
    const origemClienteId =
      origemLegadoId === undefined
        ? null
        : await ctx.novoIdSeMigrado('origens_cliente', origemLegadoId);

    const paciente = montarPacienteLegado(
      linha,
      enderecoPorCliente.get(linha.id) ?? null,
      origemClienteId,
    );
    if (!paciente) {
      ctx.recusar('clientes', linha.id, MOTIVOS_RECUSA_CADASTROS.semNome);
      continue;
    }
    const { novoId } = await ctx.upsertPorLegadoId('clientes', linha.id, paciente.dados);
    for (const aviso of paciente.avisos) ctx.avisar('clientes', linha.id, aviso);
    if (paciente.documento) {
      await conferirDocumentoRepetido(
        ctx,
        linha.id,
        novoId,
        paciente.documento,
        primeiroComDocumento,
      );
    }
  }
}

/**
 * Documento repetido não impede a migração (nada se perde), mas vai para o relatório: dentro do
 * legado (o legado tem CPFs repetidos) ou com um paciente do sistema novo que não veio do legado.
 */
async function conferirDocumentoRepetido(
  ctx: ContextoMigracao,
  legadoId: number,
  novoId: string,
  documento: string,
  primeiroComDocumento: Map<string, number>,
): Promise<void> {
  const primeiro = primeiroComDocumento.get(documento);
  if (primeiro === undefined) primeiroComDocumento.set(documento, legadoId);
  else ctx.avisar('clientes', legadoId, `DOCUMENTO_REPETIDO_NO_LEGADO (cliente #${primeiro})`);

  const outros = await ctx.prisma.paciente.findMany({
    where: { documento, id: { not: novoId }, ...SEM_EXCLUIDOS },
    select: { id: true },
  });
  if (outros.length === 0) return;
  const migrados = await ctx.prisma.migracaoLegadoId.count({
    where: { entidade: 'clientes', novoId: { in: outros.map((o) => o.id) } },
  });
  if (migrados < outros.length) {
    ctx.avisar('clientes', legadoId, 'DOCUMENTO_JA_CADASTRADO_NO_SISTEMA_NOVO');
  }
}

export async function carregarUsuarios(
  ctx: ContextoMigracao,
  fonte: FonteLegado,
  { tenantId }: OpcoesCarga,
): Promise<void> {
  const linhas = await fonte.consultar<UsuarioLegadoLinha>(
    `select u.id, u.nome, u.email, u.telefone, u.cargo, u.ativo, u.ver_dados_sensiveis,
            u.profissional_id, p.nome as perfil_nome,
            coalesce(u.avatar_url, '') <> '' as tem_avatar, u.created_at, u.updated_at
       from usuarios u left join perfis p on p.id = u.perfil_id
      where u.tenant_id = $1 order by u.id`,
    [tenantId],
  );
  if (linhas.length === 0) return;
  const empresa = await ctx.prisma.empresa.findFirst({
    where: SEM_EXCLUIDOS,
    select: { id: true },
    orderBy: { createdAt: 'asc' },
  });
  if (!empresa) {
    throw new MigracaoLegadoError(
      'EMPRESA_INEXISTENTE',
      'Cadastre a empresa (Minha Empresa) antes de migrar os usuários',
    );
  }

  for (const linha of linhas) {
    const usuario = montarUsuarioLegado(linha);
    if (!usuario) {
      ctx.recusar('usuarios', linha.id, MOTIVOS_RECUSA_CADASTROS.semEmail);
      continue;
    }
    const existente = await ctx.prisma.usuario.findFirst({
      where: { email: { equals: usuario.email, mode: 'insensitive' } },
      select: { id: true, deletedAt: true },
    });
    if (existente?.deletedAt) {
      ctx.recusar('usuarios', linha.id, MOTIVOS_RECUSA_CADASTROS.emailDeUsuarioExcluido);
      continue;
    }

    let usuarioId: string;
    if (existente) {
      // Usuário já cadastrado no sistema novo: perfil, senha e dados ficam como estão.
      await ctx.vincular('usuarios', linha.id, existente.id);
      usuarioId = existente.id;
    } else {
      if (!usuario.perfilNovo) {
        ctx.recusar('usuarios', linha.id, MOTIVOS_RECUSA_CADASTROS.perfilSemEquivalente);
        continue;
      }
      const perfil = await ctx.prisma.perfil.findFirst({
        where: { nome: usuario.perfilNovo, ...SEM_EXCLUIDOS },
        select: { id: true },
      });
      if (!perfil) {
        ctx.recusar('usuarios', linha.id, MOTIVOS_RECUSA_CADASTROS.perfilNovoInexistente);
        continue;
      }
      ({ novoId: usuarioId } = await ctx.upsertPorLegadoId('usuarios', linha.id, {
        ...usuario.dados,
        empresaId: empresa.id,
        perfilId: perfil.id,
      }));
    }
    for (const aviso of usuario.avisos) ctx.avisar('usuarios', linha.id, aviso);
    if (linha.profissional_id != null) {
      await vincularProfissional(ctx, linha, usuarioId);
    }
  }
}

/** `usuarios.profissional_id` → `UsuarioProfissional` (escopo do médico, issue #153). */
async function vincularProfissional(
  ctx: ContextoMigracao,
  linha: UsuarioLegadoLinha,
  usuarioId: string,
): Promise<void> {
  const profissionalId = await ctx.novoIdSeMigrado('profissionais', linha.profissional_id!);
  if (!profissionalId) {
    ctx.avisar('usuarios', linha.id, 'PROFISSIONAL_DO_USUARIO_NAO_MIGRADO');
    return;
  }
  const chave = { usuarioId_profissionalId: { usuarioId, profissionalId } };
  if (await ctx.prisma.usuarioProfissional.findUnique({ where: chave })) return;
  const vinculo = await ctx.prisma.usuarioProfissional.create({
    data: { usuarioId, profissionalId },
  });
  await ctx.auditar({
    action: 'CREATE',
    entity: 'UsuarioProfissional',
    entityId: usuarioId,
    after: vinculo,
  });
}

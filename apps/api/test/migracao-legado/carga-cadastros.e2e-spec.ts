import { Test } from '@nestjs/testing';
import {
  ENTIDADES_CADASTROS,
  carregarCadastros,
} from '../../src/common/migracao-legado/carga-cadastros';
import { executarDominio } from '../../src/common/migracao-legado/dominios-migracao';
import type { FonteLegado } from '../../src/common/migracao-legado/fonte-legado';
import { MigracaoLegadoModule } from '../../src/common/migracao-legado/migracao-legado.module';
import {
  MigracaoLegadoService,
  type RelatorioMigracao,
} from '../../src/common/migracao-legado/migracao-legado.service';
import { PrismaModule } from '../../src/common/prisma/prisma.module';
import { PrismaService } from '../../src/common/prisma/prisma.service';
import { truncateAll } from '../utils/database';
import { expectAudit } from '../utils/expect-audit';

/**
 * Legado fictício (o banco do legado não fica no CI e os dados reais não entram em teste):
 * cada consulta da carga é respondida pela tabela citada no `from`.
 */
const LEGADO: Record<string, Record<string, unknown>[]> = {
  origens_cliente: [
    // Já existe no sistema novo (mesmo código): só vincula.
    {
      id: 1,
      codigo: 'indicacao',
      nome: 'Indicação',
      ativo: true,
      ordem: 1,
      created_at: null,
      updated_at: null,
    },
    {
      id: 2,
      codigo: 'site',
      nome: 'Site',
      ativo: true,
      ordem: 2,
      created_at: '2025-01-01 10:00:00',
      updated_at: null,
    },
    {
      id: 3,
      codigo: 'vazia',
      nome: '  ',
      ativo: true,
      ordem: 3,
      created_at: null,
      updated_at: null,
    },
  ],
  especialidades: [
    { id: 10, nome: 'Pediatria', ativo: true },
    { id: 11, nome: 'pediatria', ativo: true },
    // Já existe no sistema novo: só vincula.
    { id: 12, nome: 'Cardiologia', ativo: true },
  ],
  salas: [
    {
      id: 20,
      nome: 'Sala Fictícia 1',
      numero: '101',
      andar: '1',
      tipo: 'consultorio',
      capacidade: 1,
      equipamentos: null,
      metragem: '12.50',
      valor_hora: null,
      valor_turno: '290.00',
      valor_mensal: null,
      ativo: true,
    },
  ],
  profissionais: [
    profissional(30, { especialidade: 'Pediatria', registro_profissional: 'CRM 1 / RQE 9' }),
    profissional(31, { especialidade: 'Especialidade Nova' }),
  ],
  servicos_profissionais: [
    servico(40, 30),
    // Profissional que não existe no legado: recusado.
    servico(41, 99),
  ],
  enderecos: [
    {
      cliente_id: 50,
      cep: '01000-000',
      logradouro: 'Av. Fictícia',
      numero: '10',
      complemento: null,
      bairro: 'Centro',
      cidade: 'São Paulo',
      uf: 'SP',
      codigo_ibge: null,
    },
  ],
  clientes: [
    cliente(50, { origem: 'site', cpf: '529.982.247-25' }),
    cliente(51, { cpf: '52998224725' }),
    cliente(52, { nome: '   ' }),
    cliente(53, { origem: 'origem_que_nao_existe', ativo: false }),
  ],
  usuarios: [
    usuario(60, {
      email: 'medica@example.com',
      perfil_nome: 'Médico / Profissional',
      profissional_id: 30,
    }),
    // Já existe no sistema novo (mesmo e-mail, outra caixa): só vincula.
    usuario(61, { email: 'JA.EXISTE@example.com', perfil_nome: 'Administrador' }),
    usuario(62, { email: 'sem.perfil@example.com', perfil_nome: 'Perfil Inexistente' }),
  ],
};

function profissional(id: number, extra: Record<string, unknown>): Record<string, unknown> {
  return {
    id,
    nome: `Profissional Fictício ${id}`,
    especialidade: null,
    outras_especialidades: null,
    subespecialidade: null,
    registro_profissional: null,
    telefone: null,
    email: null,
    cor: '#3b82f6',
    duracao_padrao: 60,
    valor_consulta: '300.00',
    comissao_percentual: null,
    cpf: null,
    rg: null,
    cnpj: null,
    data_nascimento: null,
    estado_civil: 'Solteiro(a)',
    endereco: null,
    naturalidade: null,
    endereco_consultorio: null,
    telefone_receita: null,
    rodape_receita: null,
    cnes: null,
    layout_receita: 'padrao',
    ativo: true,
    tem_foto: false,
    tem_arquivos_receita: false,
    tem_memed: false,
    tem_certificado: false,
    created_at: '2024-05-01 09:00:00',
    updated_at: null,
    ...extra,
  };
}

function servico(id: number, profissionalId: number): Record<string, unknown> {
  return {
    id,
    profissional_id: profissionalId,
    nome: ` Consulta ${id} `,
    descricao: '',
    categoria: 'Consulta',
    valor: '250.00',
    duracao_minutos: 45,
    ativo: true,
    created_at: '2024-06-01 10:00:00',
    updated_at: null,
  };
}

function cliente(id: number, extra: Record<string, unknown>): Record<string, unknown> {
  return {
    id,
    tipo_pessoa: 'PF',
    nome: `Paciente Fictício ${id}`,
    nome_social: null,
    email: null,
    telefone: null,
    celular: '65999990000',
    cpf: null,
    cnpj: null,
    rg: null,
    data_nascimento: '1990-01-01',
    sexo: 'M',
    profissao: null,
    observacoes: null,
    origem: null,
    ativo: true,
    status_paciente: 'novo',
    menor_idade: false,
    responsavel_nome: null,
    responsavel_parentesco: null,
    responsavel_celular: null,
    razao_social: null,
    nome_fantasia: null,
    inscricao_estadual: null,
    cep: null,
    logradouro: null,
    numero: null,
    complemento: null,
    bairro: null,
    cidade: null,
    uf: null,
    codigo_ibge: null,
    aceita_whatsapp: true,
    created_at: '2025-02-01 08:00:00',
    updated_at: null,
    ...extra,
  };
}

function usuario(id: number, extra: Record<string, unknown>): Record<string, unknown> {
  return {
    id,
    nome: `Usuário Fictício ${id}`,
    telefone: null,
    cargo: null,
    ativo: true,
    ver_dados_sensiveis: false,
    profissional_id: null,
    tem_avatar: false,
    created_at: '2024-01-01 12:00:00',
    updated_at: null,
    ...extra,
  };
}

/** Responde cada consulta pela primeira tabela do `from`; `count(*)` conta as linhas. */
class FonteFalsa implements FonteLegado {
  readonly consultas: string[] = [];

  consultar<T>(sql: string): Promise<T[]> {
    this.consultas.push(sql);
    const tabela = /from\s+(\w+)/i.exec(sql)?.[1] ?? '';
    const linhas = LEGADO[tabela] ?? [];
    if (/count\(\*\)/i.test(sql)) return Promise.resolve([{ total: String(linhas.length) }] as T[]);
    return Promise.resolve(linhas as T[]);
  }

  encerrar(): Promise<void> {
    return Promise.resolve();
  }
}

describe('Carga dos cadastros do legado (#178, e2e)', () => {
  let prisma: PrismaService;
  let service: MigracaoLegadoService;
  let fonte: FonteFalsa;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [PrismaModule, MigracaoLegadoModule],
    }).compile();
    await moduleRef.init();
    prisma = moduleRef.get(PrismaService);
    service = moduleRef.get(MigracaoLegadoService);
  });

  beforeEach(async () => {
    await truncateAll(prisma);
    fonte = new FonteFalsa();
    const empresa = await prisma.empresa.create({
      data: { nome: 'Clínica Fictícia', documento: '11222333000181' },
    });
    await prisma.perfil.createMany({
      data: [{ nome: 'Médico' }, { nome: 'Administrador' }],
    });
    await prisma.origemCliente.create({
      data: { nome: 'Indicação (já cadastrada)', codigo: 'indicacao', ordem: 1 },
    });
    await prisma.especialidade.create({ data: { nome: 'cardiologia' } });
    await prisma.usuario.create({
      data: { empresaId: empresa.id, nome: 'Já Existe', email: 'ja.existe@example.com' },
    });
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  const migrar = (dryRun = false): Promise<RelatorioMigracao> =>
    executarDominio({ dominio: 'cadastros', dryRun, tenantId: 8 }, service, fonte);

  const novoId = async (entidade: string, legadoId: number): Promise<string> =>
    (
      await prisma.migracaoLegadoId.findUniqueOrThrow({
        where: { entidade_legadoId: { entidade, legadoId: BigInt(legadoId) } },
      })
    ).novoId;

  it('carrega tudo, concilia sem divergência não explicada e explica as recusas', async () => {
    const relatorio = await migrar();

    expect(relatorio.ordem).toEqual(ENTIDADES_CADASTROS.map((e) => e.nome));
    for (const linha of relatorio.reconciliacao) {
      expect(linha.naoExplicado).toBe(0);
    }
    expect(relatorio.recusas).toEqual(
      expect.arrayContaining([
        { entidade: 'origens_cliente', legadoId: '3', motivo: 'SEM_NOME' },
        { entidade: 'servicos_profissionais', legadoId: '41', motivo: 'PROFISSIONAL_NAO_MIGRADO' },
        { entidade: 'clientes', legadoId: '52', motivo: 'SEM_NOME' },
        { entidade: 'usuarios', legadoId: '62', motivo: 'PERFIL_SEM_EQUIVALENTE' },
      ]),
    );
    expect(relatorio.recusas).toHaveLength(4);
    expect(relatorio.avisos).toEqual(
      expect.arrayContaining([
        { entidade: 'profissionais', legadoId: '31', mensagem: 'ESPECIALIDADE_CRIADA_PELO_NOME' },
        {
          entidade: 'clientes',
          legadoId: '51',
          mensagem: 'DOCUMENTO_REPETIDO_NO_LEGADO (cliente #50)',
        },
        { entidade: 'clientes', legadoId: '53', mensagem: 'ORIGEM_DESCONHECIDA' },
      ]),
    );
    expect(relatorio.contagens.origens_cliente).toMatchObject({ criados: 1, vinculados: 1 });
    // Pediatria criada uma vez; a duplicata (11) e a Cardiologia que já existia só vinculam.
    expect(relatorio.contagens.especialidades).toMatchObject({ criados: 1, vinculados: 2 });
    expect(relatorio.contagens.usuarios).toMatchObject({ criados: 1, vinculados: 1 });
    // A carga só leu o legado.
    expect(fonte.consultas.every((sql) => /^\s*select/i.test(sql))).toBe(true);
  });

  it('grava os cadastros com os de-paras e as datas originais', async () => {
    await migrar();

    expect(await novoId('especialidades', 11)).toBe(await novoId('especialidades', 10));
    expect(await prisma.especialidade.count()).toBe(3);

    const profissional = await prisma.profissional.findUniqueOrThrow({
      where: { id: await novoId('profissionais', 30) },
      include: { rqes: true },
    });
    expect(profissional).toMatchObject({
      profissao: 'MEDICO',
      especialidadeId: await novoId('especialidades', 10),
      corCalendario: 'azul',
      estadoCivil: 'SOLTEIRO',
      duracaoPadrao: 60,
    });
    expect(profissional.createdAt.toISOString()).toBe('2024-05-01T12:00:00.000Z');
    expect(profissional.rqes).toEqual([expect.objectContaining({ numero: '9' })]);

    const paciente = await prisma.paciente.findUniqueOrThrow({
      where: { id: await novoId('clientes', 50) },
    });
    expect(paciente).toMatchObject({
      documento: '52998224725',
      status: 'ATIVO',
      sexo: 'MASCULINO',
      cidade: 'São Paulo',
      cep: '01000000',
      origemClienteId: await novoId('origens_cliente', 2),
    });
    const inativo = await prisma.paciente.findUniqueOrThrow({
      where: { id: await novoId('clientes', 53) },
    });
    expect(inativo).toMatchObject({ status: 'INATIVO', origemClienteId: null });

    const servicoMigrado = await prisma.servicoProfissional.findUniqueOrThrow({
      where: { id: await novoId('servicos_profissionais', 40) },
    });
    expect(servicoMigrado).toMatchObject({ nome: 'Consulta 40', descricao: null });

    const medica = await prisma.usuario.findUniqueOrThrow({
      where: { id: await novoId('usuarios', 60) },
      include: { perfil: true, profissionais: true },
    });
    expect(medica).toMatchObject({
      email: 'medica@example.com',
      senhaHash: null,
      trocarSenhaNoAcesso: true,
      perfil: { nome: 'Médico' },
    });
    expect(medica.profissionais).toEqual([
      expect.objectContaining({ profissionalId: profissional.id }),
    ]);

    // O usuário que já existia não foi alterado.
    const existente = await prisma.usuario.findUniqueOrThrow({
      where: { id: await novoId('usuarios', 61) },
    });
    expect(existente).toMatchObject({ nome: 'Já Existe', perfilId: null });
  });

  it('audita cada registro criado com o usuário system', async () => {
    await migrar();

    await expectAudit(prisma, {
      action: 'CREATE',
      entity: 'Paciente',
      entityId: await novoId('clientes', 50),
      userId: 'system',
      before: null,
      after: { nome: 'Paciente Fictício 50', documento: '52998224725' },
    });
    const usuarioAuditado = await expectAudit(prisma, {
      action: 'CREATE',
      entity: 'Usuario',
      entityId: await novoId('usuarios', 60),
      userId: 'system',
    });
    expect(usuarioAuditado.after).not.toHaveProperty('senhaHash');
    await expectAudit(prisma, {
      action: 'CREATE',
      entity: 'UsuarioProfissional',
      entityId: await novoId('usuarios', 60),
    });
    expect(await prisma.auditLog.count({ where: { entity: 'ProfissionalRqe' } })).toBe(1);
    expect(await prisma.auditLog.count({ where: { userId: { not: 'system' } } })).toBe(0);
  });

  it('reexecutar não duplica, não regrava o que não mudou e aplica o que mudou', async () => {
    await migrar();
    const contagem = async () => ({
      pacientes: await prisma.paciente.count(),
      profissionais: await prisma.profissional.count(),
      usuarios: await prisma.usuario.count(),
      especialidades: await prisma.especialidade.count(),
      origens: await prisma.origemCliente.count(),
      salas: await prisma.sala.count(),
      servicos: await prisma.servicoProfissional.count(),
      vinculos: await prisma.usuarioProfissional.count(),
      rqes: await prisma.profissionalRqe.count(),
      deParas: await prisma.migracaoLegadoId.count(),
    });
    const antes = await contagem();
    const auditados = await prisma.auditLog.count();

    const segunda = await migrar();

    expect(await contagem()).toEqual(antes);
    expect(await prisma.auditLog.count()).toBe(auditados);
    expect(segunda.contagens.clientes).toMatchObject({
      criados: 0,
      atualizados: 0,
      inalterados: 3,
    });

    // Correção no legado: a próxima carga atualiza o mesmo registro e audita o UPDATE.
    LEGADO.clientes![0] = { ...LEGADO.clientes![0], nome: 'Paciente Fictício 50 Corrigido' };
    try {
      const terceira = await migrar();
      expect(terceira.contagens.clientes).toMatchObject({ atualizados: 1, inalterados: 2 });
      await expectAudit(prisma, {
        action: 'UPDATE',
        entity: 'Paciente',
        entityId: await novoId('clientes', 50),
        before: { nome: 'Paciente Fictício 50' },
        after: { nome: 'Paciente Fictício 50 Corrigido' },
      });
    } finally {
      LEGADO.clientes![0] = { ...LEGADO.clientes![0], nome: 'Paciente Fictício 50' };
    }
  });

  it('dry-run devolve o relatório e não grava nada', async () => {
    const relatorio = await migrar(true);

    expect(relatorio.dryRun).toBe(true);
    expect(relatorio.contagens.clientes).toMatchObject({ criados: 3 });
    expect(await prisma.migracaoLegadoId.count()).toBe(0);
    expect(await prisma.paciente.count()).toBe(0);
    expect(await prisma.auditLog.count()).toBe(0);
  });

  it('sem empresa cadastrada, a carga para e desfaz tudo', async () => {
    await prisma.usuario.deleteMany();
    await prisma.empresa.deleteMany();

    await expect(
      service.executar({ entidades: ENTIDADES_CADASTROS }, (ctx) =>
        carregarCadastros(ctx, fonte, { tenantId: 8 }),
      ),
    ).rejects.toMatchObject({ codigo: 'EMPRESA_INEXISTENTE' });
    expect(await prisma.paciente.count()).toBe(0);
  });

  it('perfil novo ausente e e-mail de usuário excluído viram recusa', async () => {
    await prisma.perfil.deleteMany({ where: { nome: 'Médico' } });
    await prisma.usuario.updateMany({ data: { deletedAt: new Date() } });

    const relatorio = await migrar();

    expect(relatorio.recusas).toEqual(
      expect.arrayContaining([
        { entidade: 'usuarios', legadoId: '60', motivo: 'PERFIL_NOVO_INEXISTENTE' },
        { entidade: 'usuarios', legadoId: '61', motivo: 'EMAIL_DE_USUARIO_EXCLUIDO' },
      ]),
    );
    for (const linha of relatorio.reconciliacao) expect(linha.naoExplicado).toBe(0);
  });
});

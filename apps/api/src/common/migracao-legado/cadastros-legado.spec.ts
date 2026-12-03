import {
  digitosLegado,
  extrairRqeLegado,
  mapearLayoutReceitaLegado,
  montarOrigemLegado,
  montarPacienteLegado,
  montarProfissionalLegado,
  montarUsuarioLegado,
  perfilNovoDoLegado,
  textoLegado,
  type ClienteLegadoLinha,
  type ProfissionalLegadoLinha,
  type UsuarioLegadoLinha,
} from './cadastros-legado';

/** Dados fictícios (CLAUDE.md, seção 6): nada vem do banco do legado. */
const CLIENTE: ClienteLegadoLinha = {
  id: 10,
  tipo_pessoa: 'PF',
  nome: '  Maria   Teste  ',
  nome_social: null,
  email: 'maria@example.com',
  telefone: null,
  celular: '(65) 99999-0000',
  cpf: '529.982.247-25',
  cnpj: null,
  rg: '123',
  data_nascimento: '1990-05-20',
  sexo: 'F',
  profissao: null,
  observacoes: '',
  origem: 'whatsapp',
  ativo: true,
  status_paciente: 'novo',
  menor_idade: false,
  responsavel_nome: null,
  responsavel_parentesco: null,
  responsavel_celular: null,
  razao_social: null,
  nome_fantasia: null,
  inscricao_estadual: null,
  cep: '78000-000',
  logradouro: 'Rua A',
  numero: '1',
  complemento: null,
  bairro: 'Centro',
  cidade: 'Cuiabá',
  uf: 'mt',
  codigo_ibge: '5103403',
  aceita_whatsapp: true,
  created_at: '2025-03-10 09:30:00',
  updated_at: null,
};

const PROFISSIONAL: ProfissionalLegadoLinha = {
  id: 3,
  nome: 'Dra. Fictícia',
  especialidade: 'Pediatra',
  outras_especialidades: null,
  subespecialidade: null,
  registro_profissional: 'CRM-MT 1234 / RQE 5678',
  telefone: '65 3333-0000',
  email: 'dra@example.com',
  cor: '#06b6d4',
  duracao_padrao: null,
  valor_consulta: '350.00',
  comissao_percentual: null,
  cpf: '111.444.777-35',
  rg: null,
  cnpj: null,
  data_nascimento: '0001-12-03',
  estado_civil: 'Casado(a)',
  endereco: null,
  naturalidade: null,
  endereco_consultorio: null,
  telefone_receita: null,
  rodape_receita: null,
  cnes: null,
  layout_receita: 'padrao',
  ativo: null,
  tem_foto: true,
  tem_arquivos_receita: false,
  tem_memed: false,
  tem_certificado: false,
  created_at: '2024-01-02 08:00:00',
  updated_at: '2024-02-02 08:00:00',
};

const USUARIO: UsuarioLegadoLinha = {
  id: 7,
  nome: 'Usuária Teste',
  email: ' Usuaria@Example.com ',
  telefone: '(65) 98888-0000',
  cargo: 'Recepção',
  ativo: false,
  ver_dados_sensiveis: true,
  profissional_id: 3,
  perfil_nome: 'Médico / Profissional',
  tem_avatar: true,
  created_at: null,
  updated_at: null,
};

describe('textoLegado / digitosLegado', () => {
  it('limpa espaços e devolve null para vazio', () => {
    expect(textoLegado('  a   b ')).toBe('a b');
    expect(textoLegado('   ')).toBeNull();
    expect(textoLegado(null)).toBeNull();
    expect(digitosLegado('(65) 9-99')).toBe('65999');
    expect(digitosLegado('abc')).toBeNull();
  });
});

describe('montarOrigemLegado', () => {
  it('usa o código do legado como chave natural', () => {
    expect(
      montarOrigemLegado({
        id: 1,
        codigo: ' WhatsApp ',
        nome: 'WhatsApp',
        ativo: true,
        ordem: 5,
        created_at: '2025-01-01 10:00:00',
        updated_at: null,
      }),
    ).toEqual({
      codigo: 'whatsapp',
      dados: {
        nome: 'WhatsApp',
        codigo: 'whatsapp',
        ordem: 5,
        ativa: true,
        createdAt: new Date('2025-01-01T13:00:00.000Z'),
        updatedAt: new Date('2025-01-01T13:00:00.000Z'),
      },
    });
  });

  it('sem nome ou código não monta', () => {
    const base = { id: 1, ativo: true, ordem: 1, created_at: null, updated_at: null };
    expect(montarOrigemLegado({ ...base, codigo: 'x', nome: ' ' })).toBeNull();
    expect(montarOrigemLegado({ ...base, codigo: '', nome: 'X' })).toBeNull();
  });
});

describe('montarProfissionalLegado', () => {
  it('aplica os de-paras da #311 e separa o RQE', () => {
    const montado = montarProfissionalLegado(PROFISSIONAL);
    expect(montado.nomeEspecialidade).toBe('Pediatra');
    expect(montado.rqe).toBe('5678');
    expect(montado.dados).toMatchObject({
      nome: 'Dra. Fictícia',
      registro: 'CRM-MT 1234 / RQE 5678',
      profissao: 'MEDICO',
      corCalendario: 'turquesa',
      duracaoPadrao: 30,
      valorConsulta: '350.00',
      cpf: '11144477735',
      telefone: '6533330000',
      estadoCivil: 'CASADO',
      layoutReceita: 'PADRAO',
      ativo: true,
      dataNascimento: null,
      createdAt: new Date('2024-01-02T11:00:00.000Z'),
    });
    expect(montado.avisos).toEqual(['FOTO_NAO_MIGRADA', 'DATA_NASCIMENTO_INVALIDA']);
  });

  it('__outro__ fica sem especialidade e preserva outras_especialidades', () => {
    const montado = montarProfissionalLegado({
      ...PROFISSIONAL,
      especialidade: '__outro__',
      outras_especialidades: 'locação, aluguel',
      registro_profissional: null,
      data_nascimento: '1980-01-01',
      tem_foto: false,
      tem_arquivos_receita: true,
      tem_memed: true,
      tem_certificado: true,
    });
    expect(montado.nomeEspecialidade).toBeNull();
    expect(montado.rqe).toBeNull();
    expect(montado.dados).toMatchObject({
      outrasEspecialidades: 'locação, aluguel',
      profissao: 'OUTRA',
      dataNascimento: new Date('1980-01-01T00:00:00.000Z'),
    });
    expect(montado.avisos).toEqual([
      'ARQUIVOS_DA_RECEITA_NAO_MIGRADOS',
      'CREDENCIAIS_MEMED_NAO_MIGRADAS',
      'CERTIFICADO_A1_NAO_MIGRADO',
    ]);
  });

  it.each([
    ['CRM 1 / RQE: 22', '22'],
    ['rqe nº 33', '33'],
    ['CRM 44', null],
    [null, null],
  ])('extrairRqeLegado(%p) = %p', (registro, rqe) => {
    expect(extrairRqeLegado(registro)).toBe(rqe);
  });

  it.each([
    ['compacto', 'COMPACTO'],
    ['TIMBRADO', 'TIMBRADO'],
    ['outro', 'PADRAO'],
    [null, 'PADRAO'],
  ])('mapearLayoutReceitaLegado(%p) = %p', (valor, layout) => {
    expect(mapearLayoutReceitaLegado(valor)).toBe(layout);
  });
});

describe('montarPacienteLegado', () => {
  it('PF: dígitos, status, endereço do cliente e datas em UTC', () => {
    const montado = montarPacienteLegado(CLIENTE, null, 'origem-uuid');
    expect(montado?.documento).toBe('52998224725');
    expect(montado?.avisos).toEqual([]);
    expect(montado?.dados).toMatchObject({
      tipo: 'PF',
      nome: 'Maria Teste',
      documento: '52998224725',
      celular: '65999990000',
      observacoes: null,
      origemClienteId: 'origem-uuid',
      // 'novo' vira ATIVO (decisão da #292).
      status: 'ATIVO',
      sexo: 'FEMININO',
      rg: '123',
      menorIdade: false,
      cep: '78000000',
      uf: 'MT',
      razaoSocial: null,
      dataNascimento: new Date('1990-05-20T00:00:00.000Z'),
      createdAt: new Date('2025-03-10T12:30:00.000Z'),
    });
  });

  it('o endereço principal de `enderecos` prevalece', () => {
    const montado = montarPacienteLegado(
      CLIENTE,
      {
        cep: '01000000',
        logradouro: 'Av. B',
        numero: '2',
        complemento: 'ap 3',
        bairro: 'Sé',
        cidade: 'São Paulo',
        uf: 'SP',
        codigo_ibge: null,
      },
      null,
    );
    expect(montado?.dados).toMatchObject({
      cep: '01000000',
      logradouro: 'Av. B',
      cidade: 'São Paulo',
      uf: 'SP',
      codigoIbge: null,
    });
  });

  it('inativo, responsável que marca menor e avisos de dados fora do padrão', () => {
    const montado = montarPacienteLegado(
      {
        ...CLIENTE,
        ativo: false,
        responsavel_nome: 'Responsável Teste',
        responsavel_celular: '65 97777-0000',
        nome_fantasia: 'Fantasia',
        sexo: 'x',
        uf: 'Mato Grosso',
        cpf: '123',
        data_nascimento: '0001-01-01',
        aceita_whatsapp: false,
      },
      null,
      null,
    );
    expect(montado?.dados).toMatchObject({
      status: 'INATIVO',
      menorIdade: true,
      responsavelNome: 'Responsável Teste',
      responsavelCelular: '65977770000',
      nomeFantasia: null,
      sexo: null,
      uf: null,
      documento: '123',
      dataNascimento: null,
    });
    expect(montado?.avisos).toEqual([
      'DOCUMENTO_FORA_DO_TIPO_DE_PESSOA',
      'SEXO_DESCONHECIDO',
      'UF_INVALIDA',
      'DADOS_DE_PJ_EM_PESSOA_FISICA',
      'OPT_OUT_WHATSAPP_NAO_MIGRADO',
      'DATA_NASCIMENTO_INVALIDA',
    ]);
  });

  it('PJ: documento do CNPJ (ou CPF, se só houver ele) e sem dados de PF', () => {
    const pj = {
      ...CLIENTE,
      tipo_pessoa: 'pj',
      cpf: null,
      cnpj: '11.222.333/0001-81',
      razao_social: 'Empresa Teste',
      responsavel_nome: 'Fulano',
    };
    const montado = montarPacienteLegado(pj, null, null);
    expect(montado?.dados).toMatchObject({
      tipo: 'PJ',
      documento: '11222333000181',
      razaoSocial: 'Empresa Teste',
      rg: null,
      sexo: null,
      menorIdade: false,
      responsavelNome: null,
    });
    expect(montado?.avisos).toEqual(['DADOS_DE_PF_EM_PESSOA_JURIDICA']);

    const soCpf = montarPacienteLegado(
      { ...pj, cnpj: null, cpf: '52998224725', rg: null, sexo: null, responsavel_nome: null },
      null,
      null,
    );
    expect(soCpf?.documento).toBe('52998224725');
    expect(soCpf?.avisos).toEqual(['DOCUMENTO_FORA_DO_TIPO_DE_PESSOA']);
  });

  it('sem nome não monta (recusa na carga)', () => {
    expect(montarPacienteLegado({ ...CLIENTE, nome: '  ' }, null, null)).toBeNull();
  });
});

describe('montarUsuarioLegado', () => {
  it('sem senha, trocando no acesso, inativo e com o perfil equivalente (#300)', () => {
    const montado = montarUsuarioLegado(USUARIO);
    expect(montado).toEqual({
      email: 'usuaria@example.com',
      perfilNovo: 'Médico',
      avisos: ['AVATAR_NAO_MIGRADO'],
      dados: {
        nome: 'Usuária Teste',
        email: 'usuaria@example.com',
        telefone: '65988880000',
        cargo: 'Recepção',
        verDadosSensiveis: true,
        ativo: false,
        senhaHash: null,
        trocarSenhaNoAcesso: true,
      },
    });
  });

  it('sem e-mail não monta; perfil desconhecido não tem equivalente', () => {
    expect(montarUsuarioLegado({ ...USUARIO, email: ' ' })).toBeNull();
    expect(perfilNovoDoLegado('Perfil que não existe')).toBeNull();
    expect(perfilNovoDoLegado(null)).toBeNull();
    expect(perfilNovoDoLegado('Administrador')).toBe('Administrador');
    expect(perfilNovoDoLegado('Polinny (Assistente ADM)')).toBe('Assistente Administrativo');
  });
});

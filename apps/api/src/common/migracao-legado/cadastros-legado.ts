import {
  EQUIVALENCIA_PERFIL_LEGADO,
  interpretarRegistroLegado,
  mapearCorLegado,
  mapearEstadoCivilLegado,
  resolverEspecialidadeLegado,
  type PerfilLegado,
} from '@torres/shared';
import {
  DataLegadoInvalidaError,
  converterDataLegado,
  converterTimestampLegado,
} from './datas-legado';

/**
 * De-para dos cadastros base do legado (DrIntelli) para o sistema novo (issue #178): origens,
 * profissionais, clientes (pacientes) e usuários. Funções puras: a carga (`carga-cadastros.ts`)
 * lê o legado, chama estas funções e grava. Os avisos são códigos sem dado pessoal.
 *
 * Regras vindas dos cards de preparação (decisões confirmadas pelo dev em cada um):
 * - profissionais: #311 (`profissional-legado.ts`, `docs/decisoes/profissionais-legado-de-para.md`);
 * - pacientes: #292 (PR #323): `status_paciente='novo'` vira ATIVO e `ativo=false` vira INATIVO; o
 *   endereço de `enderecos` (principal) prevalece; responsável preenchido marca `menorIdade`;
 *   CPF inválido e telefone fora do padrão migram como vieram (só dígitos);
 * - usuários: #300 (`perfis-legado.ts`): o perfil do legado define o perfil novo; sem senha e com
 *   `trocarSenhaNoAcesso`; inativos migram inativos.
 */

type Texto = string | null | undefined;

/** Texto sem espaços nas pontas e com espaços internos simples; vazio vira `null`. */
export function textoLegado(valor: Texto): string | null {
  const limpo = valor?.replaceAll(/\s+/g, ' ').trim();
  return limpo || null;
}

/** Só os dígitos; vazio vira `null`. */
export function digitosLegado(valor: Texto): string | null {
  const digitos = valor?.replaceAll(/\D/g, '');
  return digitos || null;
}

/** Ano mínimo aceito numa data de nascimento (o legado tem datas como 0001-12-03). */
export const ANO_MINIMO_DATA_LEGADO = 1900;

/**
 * Coluna `date` do legado. Data impossível ou anterior a 1900 vira `null` e o aviso
 * `<CAMPO>_INVALIDA` (só o código, sem o valor: data de nascimento é dado pessoal).
 */
export function dataOuNula(
  valor: string | null | undefined,
  campo: string,
  avisos: string[],
): Date | null {
  if (!valor) return null;
  try {
    const data = converterDataLegado(valor);
    if (data.getUTCFullYear() >= ANO_MINIMO_DATA_LEGADO) return data;
  } catch (erro) {
    if (!(erro instanceof DataLegadoInvalidaError)) throw erro;
  }
  avisos.push(`${campo}_INVALIDA`);
  return null;
}

function instanteOuNulo(valor: string | null | undefined): Date | null {
  return valor ? converterTimestampLegado(valor) : null;
}

/** `created_at`/`updated_at` do legado, quando existem (o Prisma aceita o valor informado). */
function datasDoRegistro(linha: { created_at?: string | null; updated_at?: string | null }): {
  createdAt?: Date;
  updatedAt?: Date;
} {
  const createdAt = instanteOuNulo(linha.created_at);
  const updatedAt = instanteOuNulo(linha.updated_at) ?? createdAt;
  return {
    ...(createdAt ? { createdAt } : {}),
    ...(updatedAt ? { updatedAt } : {}),
  };
}

// ---------------------------------------------------------------------------------------------
// Origens de cliente
// ---------------------------------------------------------------------------------------------

export interface OrigemLegadoLinha {
  id: number;
  codigo: string;
  nome: string;
  ativo: boolean;
  ordem: number;
  created_at: string | null;
  updated_at: string | null;
}

export interface OrigemMontada {
  /** Chave natural: o código do legado é o mesmo formato do novo (`gerarCodigoOrigemCliente`). */
  codigo: string;
  dados: {
    nome: string;
    codigo: string;
    ordem: number;
    ativa: boolean;
    createdAt?: Date;
    updatedAt?: Date;
  };
}

export function montarOrigemLegado(linha: OrigemLegadoLinha): OrigemMontada | null {
  const nome = textoLegado(linha.nome);
  const codigo = textoLegado(linha.codigo)?.toLowerCase();
  if (!nome || !codigo) return null;
  return {
    codigo,
    dados: { nome, codigo, ordem: linha.ordem, ativa: linha.ativo, ...datasDoRegistro(linha) },
  };
}

// ---------------------------------------------------------------------------------------------
// Profissionais
// ---------------------------------------------------------------------------------------------

export interface ProfissionalLegadoLinha {
  id: number;
  nome: string;
  especialidade: string | null;
  outras_especialidades: string | null;
  subespecialidade: string | null;
  registro_profissional: string | null;
  telefone: string | null;
  email: string | null;
  cor: string | null;
  duracao_padrao: number | null;
  valor_consulta: string | null;
  comissao_percentual: string | null;
  cpf: string | null;
  rg: string | null;
  cnpj: string | null;
  data_nascimento: string | null;
  estado_civil: string | null;
  endereco: string | null;
  naturalidade: string | null;
  endereco_consultorio: string | null;
  telefone_receita: string | null;
  rodape_receita: string | null;
  cnes: string | null;
  layout_receita: string | null;
  ativo: boolean | null;
  /** Indicadores de dados que não migram nesta carga (arquivos e credenciais). */
  tem_foto: boolean;
  tem_arquivos_receita: boolean;
  tem_memed: boolean;
  tem_certificado: boolean;
  created_at: string | null;
  updated_at: string | null;
}

export type LayoutReceitaMigrado = 'PADRAO' | 'COMPACTO' | 'TIMBRADO' | 'PERSONALIZADO';

export interface ProfissionalMontado {
  /** Nome da especialidade a vincular (busca sem diferenciar maiúsculas); `null` sem especialidade. */
  nomeEspecialidade: string | null;
  /** Número do RQE encontrado no texto do registro ("CRM 5682 / RQE 3132"), para `ProfissionalRqe`. */
  rqe: string | null;
  dados: Record<string, unknown>;
  avisos: string[];
}

const LAYOUTS_RECEITA = new Set<LayoutReceitaMigrado>([
  'PADRAO',
  'COMPACTO',
  'TIMBRADO',
  'PERSONALIZADO',
]);

/** Duração padrão do novo quando o legado não informa. */
const DURACAO_PADRAO_MINUTOS = 30;

/** "CRM-MT 5682 / RQE 3132" → "3132". */
export function extrairRqeLegado(registro: Texto): string | null {
  return /RQE\D{0,5}(\d+)/i.exec(registro ?? '')?.[1] ?? null;
}

export function mapearLayoutReceitaLegado(valor: Texto): LayoutReceitaMigrado {
  const chave = valor?.trim().toUpperCase() as LayoutReceitaMigrado | undefined;
  return chave && LAYOUTS_RECEITA.has(chave) ? chave : 'PADRAO';
}

export function montarProfissionalLegado(linha: ProfissionalLegadoLinha): ProfissionalMontado {
  const registro = interpretarRegistroLegado(linha.registro_profissional);
  const especialidade = resolverEspecialidadeLegado(
    linha.especialidade,
    linha.outras_especialidades,
  );
  const avisos: string[] = [];
  if (linha.tem_foto) avisos.push('FOTO_NAO_MIGRADA');
  if (linha.tem_arquivos_receita) avisos.push('ARQUIVOS_DA_RECEITA_NAO_MIGRADOS');
  if (linha.tem_memed) avisos.push('CREDENCIAIS_MEMED_NAO_MIGRADAS');
  if (linha.tem_certificado) avisos.push('CERTIFICADO_A1_NAO_MIGRADO');

  return {
    nomeEspecialidade: especialidade.nomeEspecialidade
      ? textoLegado(especialidade.nomeEspecialidade)
      : null,
    rqe: extrairRqeLegado(linha.registro_profissional),
    avisos,
    dados: {
      nome: textoLegado(linha.nome) ?? '',
      registro: registro.registro,
      profissao: registro.profissao,
      subespecialidade: textoLegado(linha.subespecialidade),
      outrasEspecialidades: especialidade.outrasEspecialidades,
      telefone: digitosLegado(linha.telefone),
      email: textoLegado(linha.email),
      corCalendario: mapearCorLegado(linha.cor),
      duracaoPadrao: linha.duracao_padrao ?? DURACAO_PADRAO_MINUTOS,
      valorConsulta: linha.valor_consulta ?? null,
      comissao: linha.comissao_percentual ?? null,
      cpf: digitosLegado(linha.cpf),
      rg: textoLegado(linha.rg),
      cnpj: digitosLegado(linha.cnpj),
      dataNascimento: dataOuNula(linha.data_nascimento, 'DATA_NASCIMENTO', avisos),
      estadoCivil: mapearEstadoCivilLegado(linha.estado_civil),
      endereco: textoLegado(linha.endereco),
      naturalidade: textoLegado(linha.naturalidade),
      enderecoConsultorio: textoLegado(linha.endereco_consultorio),
      telefoneReceita: digitosLegado(linha.telefone_receita),
      rodapeReceita: textoLegado(linha.rodape_receita),
      cnes: textoLegado(linha.cnes),
      layoutReceita: mapearLayoutReceitaLegado(linha.layout_receita),
      ativo: linha.ativo ?? true,
      ...datasDoRegistro(linha),
    },
  };
}

// ---------------------------------------------------------------------------------------------
// Clientes (pacientes)
// ---------------------------------------------------------------------------------------------

export interface EnderecoLegado {
  cep: string | null;
  logradouro: string | null;
  numero: string | null;
  complemento: string | null;
  bairro: string | null;
  cidade: string | null;
  uf: string | null;
  codigo_ibge: string | null;
}

export interface ClienteLegadoLinha extends EnderecoLegado {
  id: number;
  tipo_pessoa: string | null;
  nome: string;
  nome_social: string | null;
  email: string | null;
  telefone: string | null;
  celular: string | null;
  cpf: string | null;
  cnpj: string | null;
  rg: string | null;
  data_nascimento: string | null;
  sexo: string | null;
  profissao: string | null;
  observacoes: string | null;
  /** Código da origem (`origens_cliente.codigo`), sem FK no legado. */
  origem: string | null;
  ativo: boolean | null;
  status_paciente: string | null;
  menor_idade: boolean;
  responsavel_nome: string | null;
  responsavel_parentesco: string | null;
  responsavel_celular: string | null;
  razao_social: string | null;
  nome_fantasia: string | null;
  inscricao_estadual: string | null;
  aceita_whatsapp: boolean | null;
  created_at: string | null;
  updated_at: string | null;
}

export interface PacienteMontado {
  /** Documento (só dígitos) para conferir repetição; `null` sem documento. */
  documento: string | null;
  dados: Record<string, unknown>;
  avisos: string[];
}

const SEXOS: Record<string, 'FEMININO' | 'MASCULINO' | 'OUTRO'> = {
  f: 'FEMININO',
  feminino: 'FEMININO',
  m: 'MASCULINO',
  masculino: 'MASCULINO',
  o: 'OUTRO',
  outro: 'OUTRO',
};

/** Tamanho do CPF e do CNPJ, em dígitos. */
const DIGITOS_CPF = 11;
const DIGITOS_CNPJ = 14;

function enderecoLimpo(endereco: EnderecoLegado): Record<string, string | null> {
  const uf = textoLegado(endereco.uf)?.toUpperCase() ?? null;
  return {
    cep: digitosLegado(endereco.cep),
    logradouro: textoLegado(endereco.logradouro),
    numero: textoLegado(endereco.numero),
    complemento: textoLegado(endereco.complemento),
    bairro: textoLegado(endereco.bairro),
    cidade: textoLegado(endereco.cidade),
    uf: uf && /^[A-Z]{2}$/.test(uf) ? uf : null,
    codigoIbge: digitosLegado(endereco.codigo_ibge),
  };
}

/**
 * `clientes` (+ `enderecos` principal) → `Paciente`. `origemClienteId` chega resolvido pelo código
 * da origem. Retorna `null` quando o cadastro não tem nome (recusado na carga).
 */
export function montarPacienteLegado(
  linha: ClienteLegadoLinha,
  enderecoPrincipal: EnderecoLegado | null,
  origemClienteId: string | null,
): PacienteMontado | null {
  const nome = textoLegado(linha.nome);
  if (!nome) return null;
  const avisos: string[] = [];
  const pj = linha.tipo_pessoa?.trim().toUpperCase() === 'PJ';
  const cpf = digitosLegado(linha.cpf);
  const cnpj = digitosLegado(linha.cnpj);
  // Documento do tipo de pessoa; sem ele, o outro (há PF com CNPJ e PJ com CPF no legado).
  const documento = pj ? (cnpj ?? cpf) : (cpf ?? cnpj);
  if (documento && documento.length !== (pj ? DIGITOS_CNPJ : DIGITOS_CPF)) {
    avisos.push('DOCUMENTO_FORA_DO_TIPO_DE_PESSOA');
  }

  const sexoTexto = linha.sexo?.trim().toLowerCase();
  const sexo = sexoTexto ? (SEXOS[sexoTexto] ?? null) : null;
  if (sexoTexto && !sexo) avisos.push('SEXO_DESCONHECIDO');

  const endereco = enderecoLimpo(enderecoPrincipal ?? linha);
  if ((enderecoPrincipal?.uf ?? linha.uf) && !endereco.uf) avisos.push('UF_INVALIDA');

  const responsavel = {
    responsavelNome: textoLegado(linha.responsavel_nome),
    responsavelParentesco: textoLegado(linha.responsavel_parentesco),
    responsavelCelular: digitosLegado(linha.responsavel_celular),
  };
  const temResponsavel = Object.values(responsavel).some((valor) => valor !== null);
  const pjDados = {
    razaoSocial: textoLegado(linha.razao_social),
    nomeFantasia: textoLegado(linha.nome_fantasia),
    inscricaoEstadual: textoLegado(linha.inscricao_estadual),
  };
  if (!pj && Object.values(pjDados).some((valor) => valor !== null)) {
    avisos.push('DADOS_DE_PJ_EM_PESSOA_FISICA');
  }
  if (pj && (temResponsavel || linha.rg || sexo)) avisos.push('DADOS_DE_PF_EM_PESSOA_JURIDICA');
  if (linha.aceita_whatsapp === false) avisos.push('OPT_OUT_WHATSAPP_NAO_MIGRADO');

  return {
    documento,
    avisos,
    dados: {
      tipo: pj ? 'PJ' : 'PF',
      nome,
      nomeSocial: textoLegado(linha.nome_social),
      email: textoLegado(linha.email),
      documento,
      telefone: digitosLegado(linha.telefone),
      celular: digitosLegado(linha.celular),
      dataNascimento: dataOuNula(linha.data_nascimento, 'DATA_NASCIMENTO', avisos),
      profissao: textoLegado(linha.profissao),
      observacoes: textoLegado(linha.observacoes),
      origemClienteId,
      status: linha.ativo === false ? 'INATIVO' : 'ATIVO',
      ...endereco,
      // Mesma regra do cadastro (schema de paciente): PJ não guarda dados de PF e vice-versa.
      ...(pj
        ? {
            ...pjDados,
            rg: null,
            sexo: null,
            menorIdade: false,
            responsavelNome: null,
            responsavelParentesco: null,
            responsavelCelular: null,
          }
        : {
            rg: textoLegado(linha.rg),
            sexo,
            menorIdade: linha.menor_idade || temResponsavel,
            ...responsavel,
            razaoSocial: null,
            nomeFantasia: null,
            inscricaoEstadual: null,
          }),
      ...datasDoRegistro(linha),
    },
  };
}

// ---------------------------------------------------------------------------------------------
// Usuários
// ---------------------------------------------------------------------------------------------

export interface UsuarioLegadoLinha {
  id: number;
  nome: string;
  email: string;
  telefone: string | null;
  cargo: string | null;
  ativo: boolean | null;
  ver_dados_sensiveis: boolean | null;
  profissional_id: number | null;
  perfil_nome: string | null;
  tem_avatar: boolean;
  created_at: string | null;
  updated_at: string | null;
}

export interface UsuarioMontado {
  /** Chave natural: e-mail em minúsculas (único no sistema novo). */
  email: string;
  /** Nome do perfil no sistema novo; `null` quando o perfil do legado não tem equivalente. */
  perfilNovo: string | null;
  dados: Record<string, unknown>;
  avisos: string[];
}

export function perfilNovoDoLegado(perfilLegado: Texto): string | null {
  const chave = perfilLegado?.trim() as PerfilLegado | undefined;
  if (!chave || !Object.hasOwn(EQUIVALENCIA_PERFIL_LEGADO, chave)) return null;
  return EQUIVALENCIA_PERFIL_LEGADO[chave].perfilNovo;
}

/**
 * `usuarios` → `Usuario` sem senha: só entra depois de definir uma (`trocarSenhaNoAcesso`). O
 * `role` do legado não é usado (o perfil define tudo). Retorna `null` sem e-mail.
 */
export function montarUsuarioLegado(linha: UsuarioLegadoLinha): UsuarioMontado | null {
  const email = textoLegado(linha.email)?.toLowerCase();
  if (!email) return null;
  return {
    email,
    perfilNovo: perfilNovoDoLegado(linha.perfil_nome),
    avisos: linha.tem_avatar ? ['AVATAR_NAO_MIGRADO'] : [],
    dados: {
      nome: textoLegado(linha.nome) ?? email,
      email,
      telefone: digitosLegado(linha.telefone),
      cargo: textoLegado(linha.cargo),
      verDadosSensiveis: linha.ver_dados_sensiveis ?? false,
      ativo: linha.ativo ?? true,
      senhaHash: null,
      trocarSenhaNoAcesso: true,
      ...datasDoRegistro(linha),
    },
  };
}

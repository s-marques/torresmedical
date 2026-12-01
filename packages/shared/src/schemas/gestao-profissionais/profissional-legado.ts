import {
  PROFISSIONAL_COR_PADRAO,
  PROFISSIONAL_CORES,
  type ProfissionalCor,
  type ProfissionalEstadoCivil,
  type ProfissionalProfissao,
} from './profissional';

/**
 * Regras de de-para dos profissionais do sistema legado (issue #311).
 * Funções puras, sem acesso a banco: o script de migração (issue #178) as usa.
 */

/** Sentinela que o legado grava em `especialidade` quando o nome real está em `outras_especialidades`. */
export const ESPECIALIDADE_LEGADO_OUTRO = '__outro__';

/**
 * Colunas do legado sem correspondente no novo sistema e sem dados úteis (23 linhas conferidas).
 * Descartadas na migração (decisão confirmada pelo dev na issue #311).
 */
export const PROFISSIONAL_LEGADO_CAMPOS_DESCARTADOS = [
  'tipo_pessoa',
  'tipo_escala',
  'classe_estrategica',
  'razao_social',
  'nome_fantasia',
  'inscricao_municipal',
  'endereco_empresa',
  'telefone_empresa',
  'email_empresa',
  'conjuge_*',
  'medico_*',
  'unidade_id',
] as const;

const PROFISSAO_POR_CONSELHO: Record<string, ProfissionalProfissao> = {
  CRM: 'MEDICO',
  CRP: 'PSICOLOGO',
  CRN: 'NUTRICIONISTA',
  CREFITO: 'FISIOTERAPEUTA',
  CRBM: 'BIOMEDICO',
};

export interface RegistroLegado {
  /** Registro completo, como veio (sem espaços nas pontas). Nulo se vazio. */
  registro: string | null;
  /** Sigla do conselho em maiúsculas ("CRM"). Sem conselho conhecido, a primeira palavra do texto. */
  conselho: string | null;
  profissao: ProfissionalProfissao;
}

/**
 * Deduz a profissão pela sigla do conselho em `registro_profissional`, em qualquer posição
 * ("CRM 12345", "CRM-MT 2187", "15995 CRN MT"). Sem conselho conhecido, a profissão é `OUTRA`.
 * O registro é mantido inteiro.
 */
export function interpretarRegistroLegado(valor: string | null | undefined): RegistroLegado {
  const registro = valor?.trim() || null;
  if (!registro) return { registro: null, conselho: null, profissao: 'OUTRA' };
  const palavras = Array.from(registro.matchAll(/[A-Za-z]+/g), (m) => m[0].toUpperCase());
  const conhecido = palavras.find((palavra) => palavra in PROFISSAO_POR_CONSELHO);
  return {
    registro,
    conselho: conhecido ?? palavras[0] ?? null,
    profissao: (conhecido && PROFISSAO_POR_CONSELHO[conhecido]) || 'OUTRA',
  };
}

function normalizar(texto: string): string {
  return texto
    .normalize('NFD')
    .replaceAll(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .trim();
}

const ESTADO_CIVIL_LEGADO: Record<string, ProfissionalEstadoCivil> = {
  'solteiro(a)': 'SOLTEIRO',
  solteiro: 'SOLTEIRO',
  solteira: 'SOLTEIRO',
  'casado(a)': 'CASADO',
  casado: 'CASADO',
  casada: 'CASADO',
  'divorciado(a)': 'DIVORCIADO',
  divorciado: 'DIVORCIADO',
  divorciada: 'DIVORCIADO',
  'viuvo(a)': 'VIUVO',
  viuvo: 'VIUVO',
  viuva: 'VIUVO',
  'uniao estavel': 'UNIAO_ESTAVEL',
};

/** "Solteiro(a)", "União Estável"… → enum do novo sistema. Valor desconhecido ou vazio vira `null`. */
export function mapearEstadoCivilLegado(
  valor: string | null | undefined,
): ProfissionalEstadoCivil | null {
  if (!valor) return null;
  return ESTADO_CIVIL_LEGADO[normalizar(valor)] ?? null;
}

function rgb(hex: string): [number, number, number] {
  const n = Number.parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function expandirHex(valor: string): string | null {
  const texto = valor.trim();
  if (/^#[0-9a-f]{6}$/i.test(texto)) return texto;
  const curto = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(texto);
  return curto ? `#${curto[1]}${curto[1]}${curto[2]}${curto[2]}${curto[3]}${curto[3]}` : null;
}

/**
 * Cor hex do legado (`#ec4899`) → chave da paleta do calendário, pela menor distância de cor.
 * Hex igual ao da paleta dá a própria cor. Valor vazio ou inválido dá a cor padrão.
 */
export function mapearCorLegado(valor: string | null | undefined): ProfissionalCor {
  const hex = valor ? expandirHex(valor) : null;
  if (!hex) return PROFISSIONAL_COR_PADRAO;
  const [r, g, b] = rgb(hex);
  let melhor: ProfissionalCor = PROFISSIONAL_COR_PADRAO;
  let menor = Number.POSITIVE_INFINITY;
  for (const [chave, { hex: ref }] of Object.entries(PROFISSIONAL_CORES)) {
    const [r2, g2, b2] = rgb(ref);
    const distancia = (r - r2) ** 2 + (g - g2) ** 2 + (b - b2) ** 2;
    if (distancia < menor) {
      menor = distancia;
      melhor = chave as ProfissionalCor;
    }
  }
  return melhor;
}

export interface EspecialidadeLegado {
  /** Nome para buscar em `Especialidade` (sem diferenciar maiúsculas; criar se não existir). */
  nomeEspecialidade: string | null;
  /** Texto de `outras_especialidades`, preservado como está. */
  outrasEspecialidades: string | null;
}

/**
 * `especialidade` (texto) + `outras_especialidades` → especialidade a vincular.
 * Com o sentinela `__outro__` não há especialidade a vincular: no legado o texto de
 * `outras_especialidades` é uma lista de termos ("locação, aluguel, contrato"), não um nome.
 * `outras_especialidades` nunca se perde.
 */
export function resolverEspecialidadeLegado(
  especialidade: string | null | undefined,
  outrasEspecialidades: string | null | undefined,
): EspecialidadeLegado {
  const outras = outrasEspecialidades?.trim() || null;
  const nome = especialidade?.trim() || null;
  if (nome === ESPECIALIDADE_LEGADO_OUTRO) {
    return { nomeEspecialidade: null, outrasEspecialidades: outras };
  }
  return { nomeEspecialidade: nome, outrasEspecialidades: outras };
}

/**
 * Regras de migração de `especialidades`, `servicos_profissionais` e `salas` do legado (DrIntelli),
 * issue #314. O script da #178 chama `montar*Legado` e grava o resultado.
 *
 * Decisões confirmadas pelo dev (#314):
 * - especialidades duplicadas (ignorando maiúsculas) viram uma só, com o nome "Médico de Família"
 *   (grafia do profissional que a usa); os dois ids legados apontam para a especialidade mantida;
 * - os 82 serviços migram como estão, inclusive os que repetem nome no mesmo profissional;
 * - a categoria do serviço continua texto livre (só `trim`; vazia vira `null`).
 *
 * O id do profissional chega já convertido para o id novo (uuid) por quem chama.
 */

export interface EspecialidadeLegado {
  idLegado: string;
  nome: string;
  ativo: boolean;
}

export interface EspecialidadeMigrada {
  /** Id legado da especialidade mantida (chave do de-para). */
  idLegado: string;
  nome: string;
  ativo: boolean;
  /** Ids legados que apontam para esta especialidade: o próprio e os das duplicatas absorvidas. */
  idsLegado: string[];
}

export interface ServicoLegado {
  idLegado: string;
  profissionalId: string;
  nome: string;
  descricao: string | null;
  categoria: string | null;
  valor: string | number;
  duracaoMinutos: number;
  ativo: boolean;
}

export interface ServicoMigrado {
  idLegado: string;
  profissionalId: string;
  nome: string;
  descricao: string | null;
  categoria: string | null;
  valor: string;
  duracaoMinutos: number;
  ativo: boolean;
}

export interface SalaLegado {
  idLegado: string;
  nome: string;
  numero: string | null;
  andar: string | null;
  tipo: string | null;
  capacidade: number | null;
  equipamentos: string | null;
  metragem: string | number | null;
  valorHora: string | number | null;
  valorTurno: string | number | null;
  valorMensal: string | number | null;
  ativo: boolean | null;
}

export type SalaTipoMigrado = 'CONSULTORIO' | 'PROCEDIMENTO' | 'EXAME' | 'REUNIAO' | 'OUTRO';

export interface SalaMigrada {
  idLegado: string;
  nome: string;
  numero: string | null;
  andar: string | null;
  tipo: SalaTipoMigrado;
  capacidade: number;
  equipamentos: string | null;
  metragem: string | null;
  valorHora: string | null;
  valorTurno: string | null;
  valorMensal: string | null;
  ativo: boolean;
}

/** Nome mantido quando há duplicata (confirmado pelo dev). Fora daqui vale o de menor id legado. */
const NOMES_PREFERIDOS = new Set(['Médico de Família']);

const limpar = (texto: string): string => texto.trim().replace(/\s+/g, ' ');

const textoOuNulo = (texto: string | null | undefined): string | null => {
  const limpo = texto?.trim();
  return limpo ? limpo : null;
};

const decimalOuNulo = (valor: string | number | null | undefined): string | null =>
  valor === null || valor === undefined || valor === '' ? null : String(valor);

const idNumerico = (id: string): number => Number(id);

export function montarEspecialidadesLegado(
  especialidades: readonly EspecialidadeLegado[],
): EspecialidadeMigrada[] {
  const grupos = new Map<string, EspecialidadeLegado[]>();
  for (const especialidade of especialidades) {
    const nome = limpar(especialidade.nome);
    if (!nome) continue;
    const chave = nome.toLowerCase();
    const grupo = grupos.get(chave) ?? [];
    grupo.push({ ...especialidade, nome });
    grupos.set(chave, grupo);
  }

  return [...grupos.values()].map((grupo) => {
    const ordenado = [...grupo].sort((a, b) => idNumerico(a.idLegado) - idNumerico(b.idLegado));
    const mantida = ordenado.find((e) => NOMES_PREFERIDOS.has(e.nome)) ?? ordenado[0]!;
    return {
      idLegado: mantida.idLegado,
      nome: mantida.nome,
      ativo: grupo.some((e) => e.ativo),
      idsLegado: ordenado.map((e) => e.idLegado),
    };
  });
}

export function montarServicosLegado(servicos: readonly ServicoLegado[]): ServicoMigrado[] {
  return servicos.map((servico) => ({
    idLegado: servico.idLegado,
    profissionalId: servico.profissionalId,
    nome: limpar(servico.nome),
    descricao: textoOuNulo(servico.descricao),
    categoria: textoOuNulo(servico.categoria),
    valor: String(servico.valor),
    duracaoMinutos: servico.duracaoMinutos,
    ativo: servico.ativo,
  }));
}

const TIPOS_SALA: Record<string, SalaTipoMigrado> = {
  consultorio: 'CONSULTORIO',
  procedimento: 'PROCEDIMENTO',
  exame: 'EXAME',
  reuniao: 'REUNIAO',
};

export function montarSalasLegado(salas: readonly SalaLegado[]): SalaMigrada[] {
  return salas.map((sala) => ({
    idLegado: sala.idLegado,
    nome: limpar(sala.nome),
    numero: textoOuNulo(sala.numero),
    andar: textoOuNulo(sala.andar),
    tipo: TIPOS_SALA[sala.tipo?.trim().toLowerCase() ?? ''] ?? 'OUTRO',
    capacidade: sala.capacidade ?? 1,
    equipamentos: textoOuNulo(sala.equipamentos),
    metragem: decimalOuNulo(sala.metragem),
    valorHora: decimalOuNulo(sala.valorHora),
    valorTurno: decimalOuNulo(sala.valorTurno),
    valorMensal: decimalOuNulo(sala.valorMensal),
    ativo: sala.ativo ?? true,
  }));
}

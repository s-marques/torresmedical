import { converterTimestampLegado } from './datas-legado';

/**
 * Regra de migração das evoluções e receitas do legado (DrIntelli), que não têm atendimento:
 * no legado `atendimentos_medicos` está vazia e `evolucoes_atendimento.id_atendimento` e
 * `receitas.atendimento_id` são nulos (issue #290). Cada agendamento com evolução vira **um**
 * `Atendimento` sintético, e as receitas entram no atendimento mais próximo do mesmo paciente e
 * profissional. O script da #178 chama `montarAtendimentosLegado` e grava o resultado.
 *
 * Decisões confirmadas pelo dev (#290):
 * - o atendimento migrado entra **não assinado** (`assinadoEm` nulo): ninguém assinou no legado;
 * - a evolução de agendamento cancelado também é migrada;
 * - a data do atendimento é a do agendamento; evolução e receita mantêm o `created_at` original;
 * - receita sem agendamento vai para o atendimento do mesmo paciente e profissional cuja evolução
 *   está mais próxima no tempo.
 *
 * Os ids de paciente, profissional e agendamento chegam já convertidos para o id novo (uuid) por
 * quem chama; as datas chegam como texto do legado (`timestamp` sem fuso, hora de São Paulo).
 */

export interface AgendamentoLegado {
  /** Id do agendamento no legado (chave do de-para). */
  idLegado: string;
  pacienteId: string;
  profissionalId: string;
  /** `agendamentos.data_hora`. */
  dataHora: string;
}

export interface EvolucaoLegado {
  idLegado: string;
  /** `evolucoes_atendimento.id_agendamento`. */
  agendamentoIdLegado: string | null;
  /** `evolucao`, `prescricao`... em minúsculas. */
  tipo: string;
  descricao: string | null;
  createdAt: string;
}

export interface ReceitaLegado {
  idLegado: string;
  pacienteId: string;
  profissionalId: string;
  /** `receitas.tipo` (`branca`). */
  tipo: string | null;
  /** `receitas.medicamentos`: lista jsonb `[{ descricao }]`. */
  medicamentos: unknown;
  observacoes: string | null;
  validadeDias: number | null;
  createdAt: string;
}

export interface EvolucaoMigrada {
  idLegado: string;
  tipo: 'EVOLUCAO' | 'DIAGNOSTICO' | 'PRESCRICAO' | 'OBSERVACAO' | 'ENCAMINHAMENTO';
  texto: string;
  createdAt: Date;
}

export interface ReceitaMigrada {
  idLegado: string;
  tipo: 'PRESCRICAO';
  controlada: boolean;
  validadeDias: number;
  texto: string;
  observacoes: string | null;
  createdAt: Date;
}

export interface AtendimentoMigrado {
  /** Id do agendamento no legado: o atendimento sintético é 1 por agendamento (idempotência). */
  agendamentoIdLegado: string;
  pacienteId: string;
  profissionalId: string;
  status: 'FINALIZADO';
  /** Data do agendamento. */
  createdAt: Date;
  finalizadoEm: Date;
  /** Sempre nulo: o atendimento migrado entra não assinado. */
  assinadoEm: null;
  evolucoes: EvolucaoMigrada[];
  receitas: ReceitaMigrada[];
}

export type MotivoRecusa =
  | 'EVOLUCAO_SEM_AGENDAMENTO'
  | 'AGENDAMENTO_NAO_ENCONTRADO'
  | 'EVOLUCAO_SEM_TEXTO'
  | 'EVOLUCAO_TIPO_DESCONHECIDO'
  | 'RECEITA_SEM_TEXTO'
  | 'RECEITA_TIPO_DESCONHECIDO'
  | 'RECEITA_SEM_ATENDIMENTO';

export interface RegistroRecusado {
  origem: 'evolucoes_atendimento' | 'receitas';
  idLegado: string;
  motivo: MotivoRecusa;
}

export interface ResultadoAtendimentosLegado {
  atendimentos: AtendimentoMigrado[];
  /** Vão para o relatório de conciliação da #178. */
  recusados: RegistroRecusado[];
}

const TIPOS_EVOLUCAO = {
  evolucao: 'EVOLUCAO',
  diagnostico: 'DIAGNOSTICO',
  prescricao: 'PRESCRICAO',
  observacao: 'OBSERVACAO',
  encaminhamento: 'ENCAMINHAMENTO',
} as const;

/** Tipos de receita do legado conhecidos: só a receita branca existe nos dados (não controlada). */
const RECEITA_NAO_CONTROLADA = new Set(['branca', 'simples']);

const VALIDADE_PADRAO_DIAS = 30;

/** `[{ descricao }, ...]` → texto, um item por bloco. Vazio (ou fora do formato) → `null`. */
export function textoDaReceitaLegado(medicamentos: unknown): string | null {
  if (!Array.isArray(medicamentos)) return null;
  const itens = medicamentos
    .map((item) =>
      item && typeof item === 'object' && 'descricao' in item
        ? String((item as { descricao: unknown }).descricao ?? '').trim()
        : '',
    )
    .filter((descricao) => descricao.length > 0);
  return itens.length > 0 ? itens.join('\n\n') : null;
}

export function montarAtendimentosLegado(entrada: {
  agendamentos: readonly AgendamentoLegado[];
  evolucoes: readonly EvolucaoLegado[];
  receitas: readonly ReceitaLegado[];
}): ResultadoAtendimentosLegado {
  const agendamentos = new Map(entrada.agendamentos.map((a) => [a.idLegado, a]));
  const recusados: RegistroRecusado[] = [];
  const recusar = (
    origem: RegistroRecusado['origem'],
    idLegado: string,
    motivo: MotivoRecusa,
  ): void => {
    recusados.push({ origem, idLegado, motivo });
  };

  const porAgendamento = new Map<string, AtendimentoMigrado>();
  for (const evolucao of entrada.evolucoes) {
    if (!evolucao.agendamentoIdLegado) {
      recusar('evolucoes_atendimento', evolucao.idLegado, 'EVOLUCAO_SEM_AGENDAMENTO');
      continue;
    }
    const agendamento = agendamentos.get(evolucao.agendamentoIdLegado);
    if (!agendamento) {
      recusar('evolucoes_atendimento', evolucao.idLegado, 'AGENDAMENTO_NAO_ENCONTRADO');
      continue;
    }
    const texto = evolucao.descricao?.trim();
    if (!texto) {
      recusar('evolucoes_atendimento', evolucao.idLegado, 'EVOLUCAO_SEM_TEXTO');
      continue;
    }
    const tipo = (TIPOS_EVOLUCAO as Record<string, EvolucaoMigrada['tipo']>)[
      evolucao.tipo.trim().toLowerCase()
    ];
    if (!tipo) {
      recusar('evolucoes_atendimento', evolucao.idLegado, 'EVOLUCAO_TIPO_DESCONHECIDO');
      continue;
    }
    let atendimento = porAgendamento.get(agendamento.idLegado);
    if (!atendimento) {
      const data = converterTimestampLegado(agendamento.dataHora);
      atendimento = {
        agendamentoIdLegado: agendamento.idLegado,
        pacienteId: agendamento.pacienteId,
        profissionalId: agendamento.profissionalId,
        status: 'FINALIZADO',
        createdAt: data,
        finalizadoEm: data,
        assinadoEm: null,
        evolucoes: [],
        receitas: [],
      };
      porAgendamento.set(agendamento.idLegado, atendimento);
    }
    atendimento.evolucoes.push({
      idLegado: evolucao.idLegado,
      tipo,
      texto,
      createdAt: converterTimestampLegado(evolucao.createdAt),
    });
  }
  const atendimentos = [...porAgendamento.values()];

  for (const receita of entrada.receitas) {
    const texto = textoDaReceitaLegado(receita.medicamentos);
    if (!texto) {
      recusar('receitas', receita.idLegado, 'RECEITA_SEM_TEXTO');
      continue;
    }
    const tipo = (receita.tipo ?? 'simples').trim().toLowerCase();
    if (!RECEITA_NAO_CONTROLADA.has(tipo)) {
      recusar('receitas', receita.idLegado, 'RECEITA_TIPO_DESCONHECIDO');
      continue;
    }
    const criadaEm = converterTimestampLegado(receita.createdAt);
    const destino = atendimentoMaisProximo(atendimentos, receita, criadaEm);
    if (!destino) {
      recusar('receitas', receita.idLegado, 'RECEITA_SEM_ATENDIMENTO');
      continue;
    }
    destino.receitas.push({
      idLegado: receita.idLegado,
      tipo: 'PRESCRICAO',
      controlada: false,
      validadeDias: receita.validadeDias ?? VALIDADE_PADRAO_DIAS,
      texto,
      observacoes: receita.observacoes?.trim() || null,
      createdAt: criadaEm,
    });
  }

  return { atendimentos, recusados };
}

/**
 * Atendimento do mesmo paciente e profissional da receita com a evolução mais próxima no tempo.
 * Empate: o de menor id de agendamento no legado (resultado determinístico).
 */
function atendimentoMaisProximo(
  atendimentos: readonly AtendimentoMigrado[],
  receita: ReceitaLegado,
  criadaEm: Date,
): AtendimentoMigrado | null {
  let melhor: AtendimentoMigrado | null = null;
  let menorDistancia = Number.POSITIVE_INFINITY;
  for (const atendimento of atendimentos) {
    if (
      atendimento.pacienteId !== receita.pacienteId ||
      atendimento.profissionalId !== receita.profissionalId
    ) {
      continue;
    }
    for (const evolucao of atendimento.evolucoes) {
      const distancia = Math.abs(evolucao.createdAt.getTime() - criadaEm.getTime());
      const desempate =
        distancia === menorDistancia &&
        melhor !== null &&
        Number(atendimento.agendamentoIdLegado) < Number(melhor.agendamentoIdLegado);
      if (distancia < menorDistancia || desempate) {
        melhor = atendimento;
        menorDistancia = distancia;
      }
    }
  }
  return melhor;
}

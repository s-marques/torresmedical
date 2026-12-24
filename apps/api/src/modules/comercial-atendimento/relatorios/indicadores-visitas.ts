/**
 * Agrupamentos dos relatórios Top Indicadores (COM-05) e Visitas (COM-06), issue #408
 * (R §22 e §27). Funções puras: as consultas ficam em `relatorios-comercial.ts`.
 */

export const SEM_MEDICO = 'Sem médico identificado';

export interface LinhaIndicador {
  indicador: string;
  leads: number;
  ganhos: number;
  /** Ganhos ÷ leads indicados, em % com 1 casa. */
  taxa: number;
}

export interface LinhaVisita {
  nome: string;
  especialidade: string | null;
  cidade: string | null;
  /** Responsáveis pelas visitas, separados por vírgula. */
  responsavel: string | null;
  visitas: number;
  ultimaVisita: Date;
}

/** Uma visita feita: atividade Visita concluída ou a data da visita da ficha do lead. */
export interface Visita {
  /** Negócio (ou a própria atividade, quando avulsa): base para não contar duas vezes no dia. */
  origem: string;
  /** Dia no fuso da clínica (`AAAA-MM-DD`). */
  dia: string;
  em: Date;
  /** Identifica o médico visitado entre negócios diferentes. */
  chaveMedico: string;
  nome: string;
  especialidadeId: string | null;
  especialidade: string | null;
  cidade: string | null;
  responsavelId: string | null;
  responsavel: string | null;
}

/** Ignora maiúsculas, acentos e espaços repetidos ao comparar nomes digitados à mão. */
export function normalizarNome(nome: string): string {
  return nome
    .normalize('NFD')
    .replaceAll(/\p{M}/gu, '')
    .toLowerCase()
    .replaceAll(/\s+/g, ' ')
    .trim();
}

export function agruparIndicadores(
  negocios: readonly { indicadoPor: string | null; status: string }[],
): LinhaIndicador[] {
  const grupos = new Map<string, { grafias: Map<string, number>; leads: number; ganhos: number }>();
  for (const { indicadoPor, status } of negocios) {
    const nome = indicadoPor?.replaceAll(/\s+/g, ' ').trim();
    if (!nome) continue;
    const chave = normalizarNome(nome);
    const grupo = grupos.get(chave) ?? { grafias: new Map(), leads: 0, ganhos: 0 };
    grupo.grafias.set(nome, (grupo.grafias.get(nome) ?? 0) + 1);
    grupo.leads += 1;
    if (status === 'GANHO') grupo.ganhos += 1;
    grupos.set(chave, grupo);
  }
  return [...grupos.values()].map(({ grafias, leads, ganhos }) => ({
    // A grafia mais usada; no empate, a primeira que apareceu.
    indicador: [...grafias].reduce<[string, number]>(
      (maior, atual) => (atual[1] > maior[1] ? atual : maior),
      ['', 0],
    )[0],
    leads,
    ganhos,
    taxa: Math.round((ganhos / leads) * 1000) / 10,
  }));
}

/**
 * Uma linha por médico. O mesmo negócio no mesmo dia conta uma vez: vale a primeira da lista
 * (as atividades vêm antes da data da ficha, porque têm o responsável pela visita).
 */
export function agruparVisitas(
  visitas: readonly Visita[],
  filtros: { especialidadeId?: string; responsavelId?: string } = {},
): LinhaVisita[] {
  const unicas = new Map<string, Visita>();
  for (const visita of visitas) {
    const chave = `${visita.origem}|${visita.dia}`;
    if (!unicas.has(chave)) unicas.set(chave, visita);
  }
  const filtradas = [...unicas.values()]
    .filter(
      (v) =>
        (!filtros.especialidadeId || v.especialidadeId === filtros.especialidadeId) &&
        (!filtros.responsavelId || v.responsavelId === filtros.responsavelId),
    )
    // Mais recentes primeiro: nome, especialidade e cidade saem do último registro preenchido.
    .sort((a, b) => b.em.getTime() - a.em.getTime());

  const porMedico = new Map<string, LinhaVisita & { responsaveis: Set<string> }>();
  for (const visita of filtradas) {
    const linha = porMedico.get(visita.chaveMedico) ?? {
      nome: visita.nome,
      especialidade: null,
      cidade: null,
      responsavel: null,
      visitas: 0,
      ultimaVisita: visita.em,
      responsaveis: new Set<string>(),
    };
    linha.visitas += 1;
    linha.especialidade ??= visita.especialidade;
    linha.cidade ??= visita.cidade;
    if (visita.responsavel) linha.responsaveis.add(visita.responsavel);
    porMedico.set(visita.chaveMedico, linha);
  }
  return [...porMedico.values()].map(({ responsaveis, ...linha }) => ({
    ...linha,
    responsavel: [...responsaveis].sort((a, b) => a.localeCompare(b, 'pt-BR')).join(', ') || null,
  }));
}

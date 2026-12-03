import { mapearContratoSalaLegado, mapearDiaSemanaLegado, mapearHoraLegado } from '@torres/shared';
import { textoLegado } from './cadastros-legado';
import { datasOriginais, decimalLegado } from './catalogos-legado';
import { converterDataLegado } from './datas-legado';

/**
 * De-paras puros do domínio `gestao-profissionais` da migração (#178): protocolos (#289) e
 * contratos de sala (#312). A carga (`carga-gestao-profissionais.ts`) resolve as FKs.
 */

type Texto = string | null | undefined;

// Protocolos (#289): `prescricoes_modelos` + `protocolo_itens`

export interface ProtocoloLegadoLinha {
  id: number;
  nome: Texto;
  conteudo: Texto;
  tipo: Texto;
  profissional_id: number | null;
  ativo: boolean | null;
  categoria: Texto;
  sessoes: number | null;
  valor_sessao: Texto;
  valor_total: Texto;
  total_semanas: number | null;
  created_at: Texto;
}

/** Limite de `observacoes` no cadastro de protocolos. */
const OBSERVACOES_MAX = 2000;

/**
 * Decisões da #289: o conteúdo vai para `observacoes`; total 0 com valor por sessão vira
 * sessões × valor por sessão; `ativo` do legado. `null` sem nome.
 */
export function montarProtocoloLegado(
  linha: ProtocoloLegadoLinha,
): { nome: string; dados: Record<string, unknown>; avisos: string[] } | null {
  const nome = textoLegado(linha.nome);
  if (!nome) return null;
  const avisos: string[] = [];
  const sessoes = Math.max(linha.sessoes ?? 1, 1);
  const valorSessao = decimalLegado(linha.valor_sessao) ?? 0;
  const totalLegado = decimalLegado(linha.valor_total) ?? 0;
  const valorTotal =
    totalLegado === 0 && valorSessao > 0
      ? Math.round(sessoes * valorSessao * 100) / 100
      : totalLegado;
  let observacoes = linha.conteudo?.trim() || null;
  if (observacoes && observacoes.length > OBSERVACOES_MAX) {
    observacoes = observacoes.slice(0, OBSERVACOES_MAX);
    avisos.push('CONTEUDO_CORTADO_EM_2000_CARACTERES');
  }
  return {
    nome,
    avisos,
    dados: {
      nome,
      tipo: (linha.tipo ?? '').trim().toLowerCase() === 'produto' ? 'PRODUTO' : 'PROCEDIMENTO',
      categoria: textoLegado(linha.categoria) ?? 'Geral',
      totalSemanas: Math.max(linha.total_semanas ?? 1, 1),
      sessoes,
      valorSessao,
      valorTotal,
      ativo: linha.ativo !== false,
      observacoes,
      ...datasOriginais(linha.created_at, null),
    },
  };
}

// Contratos de sala (#312)

export interface ContratoSalaLegadoCompleto {
  id: number;
  sala_id: number;
  profissional_id: number | null;
  cliente_id: number | null;
  tipo_contrato: string;
  valor: Texto;
  dia_vencimento: number | null;
  data_inicio: string;
  data_fim: Texto;
  status: string | null;
  observacoes: Texto;
  arquivo_contrato: string | null;
  tipo_receita: string | null;
  especialidade: Texto;
  indice_reajuste: string | null;
  permite_indicacao: boolean | null;
  participa_eventos: boolean | null;
  data_encerramento: string | null;
  observacao_encerramento: string | null;
  quantidade_horas: string | null;
  quantidade_turnos: string | null;
  /** `timestamptz` no legado: já é um instante. */
  created_at: Date | string | null;
  updated_at: Date | string | null;
}

export interface ContratoSalaMontado {
  dados: Record<string, unknown>;
  locatarioTipo: 'PROFISSIONAL' | 'CLIENTE';
  locatarioLegadoId: number;
  avisos: string[];
}

const instante = (valor: Date | string | null): Date | undefined =>
  valor === null ? undefined : new Date(valor);

/**
 * Contrato pelo `mapearContratoSalaLegado` da #312 (sem sala e locatário, que a carga resolve).
 * Sem SKU (contrato anterior ao catálogo, #169); o PDF não vem no backup (aviso).
 */
export function montarContratoSalaLegado(linha: ContratoSalaLegadoCompleto): ContratoSalaMontado {
  const mapeado = mapearContratoSalaLegado(linha);
  const avisos = mapeado.pdfLegado ? ['PDF_DO_CONTRATO_NAO_MIGRADO'] : [];
  const createdAt = instante(linha.created_at);
  const updatedAt = instante(linha.updated_at);
  return {
    locatarioTipo: mapeado.locatarioTipo,
    locatarioLegadoId: mapeado.locatarioLegadoId,
    avisos,
    dados: {
      modalidade: mapeado.modalidade,
      locatarioTipo: mapeado.locatarioTipo,
      especialidade: textoLegado(linha.especialidade),
      valorUnitario: decimalLegado(linha.valor) ?? 0,
      quantidadeMensal: mapeado.quantidadeMensal,
      permuta: mapeado.permuta,
      tipoReceita: mapeado.tipoReceita,
      diaVencimento: linha.dia_vencimento ?? 10,
      indiceReajuste: mapeado.indiceReajuste,
      dataInicio: converterDataLegado(linha.data_inicio),
      dataFim: linha.data_fim ? converterDataLegado(linha.data_fim) : null,
      permiteIndicacao: linha.permite_indicacao !== false,
      participaEventos: linha.participa_eventos === true,
      observacoes: linha.observacoes?.trim() || null,
      status: mapeado.status,
      encerradoEm: mapeado.encerradoEm ? converterDataLegado(mapeado.encerradoEm) : null,
      motivoEncerramento: mapeado.motivoEncerramento,
      ...(createdAt ? { createdAt } : {}),
      ...(updatedAt ? { updatedAt } : {}),
    },
  };
}

export function montarDiaContratoLegado(linha: {
  dia_semana: number;
  hora_inicio: string;
  hora_fim: string;
}): { diaSemana: number; inicio: string; fim: string } {
  return {
    diaSemana: mapearDiaSemanaLegado(linha.dia_semana),
    inicio: mapearHoraLegado(linha.hora_inicio),
    fim: mapearHoraLegado(linha.hora_fim),
  };
}

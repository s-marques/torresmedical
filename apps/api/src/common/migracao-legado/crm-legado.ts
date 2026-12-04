import { gerarCodigoOrigemCliente } from '@torres/shared';
import { decimalLegado, datasOriginais } from './catalogos-legado';
import { textoLegado } from './cadastros-legado';
import { converterDataLegado, converterTimestampLegado } from './datas-legado';

/**
 * De-paras puros do domínio `crm` da migração (#178): opções do CRM, funil e negócios
 * (`docs/decisoes/negocios-legado-de-para.md`, #295), Pesquisa NPS (#296) e a mensagem automática de
 * aniversário com o histórico de envios (#298). A carga (`carga-crm.ts`) resolve as FKs. Nenhum
 * aviso ou recusa leva dado pessoal.
 */

type Texto = string | null | undefined;

/** Texto longo (observações, mensagem): mantém as quebras de linha; vazio vira `null`. */
function textoLongo(valor: Texto): string | null {
  const limpo = valor?.trim();
  return limpo || null;
}

/** `date` do legado → meia-noite do dia em São Paulo (as colunas de destino são `timestamptz`). */
function inicioDoDiaLegado(valor: Texto): Date | null {
  return valor ? converterTimestampLegado(valor.slice(0, 10)) : null;
}

// ---------------------------------------------------------------- opções do CRM

export interface OpcaoCrmLegadoLinha {
  id: number;
  valor: Texto;
  label: Texto;
  ativo: boolean | null;
  created_at: Texto;
}

/**
 * Opção do CRM (`crm_opcoes`) → origem de cliente ou motivo de perda: o `label` é o nome e o código
 * sai do nome, como no cadastro (`gerarCodigoOrigemCliente`). Sem nome, cai no valor do legado.
 */
export function montarOpcaoCrm(
  linha: OpcaoCrmLegadoLinha,
): { nome: string; codigo: string; ativa: boolean; createdAt?: Date } | null {
  const nome = textoLegado(linha.label) ?? textoLegado(linha.valor);
  if (!nome) return null;
  const codigo = gerarCodigoOrigemCliente(nome);
  if (!codigo) return null;
  return {
    nome,
    codigo,
    ativa: linha.ativo !== false,
    ...datasOriginais(linha.created_at, null),
  };
}

// ---------------------------------------------------------------- funil

export interface EstagioLegadoLinha {
  id: number;
  pipeline_id: number;
  nome: Texto;
  cor: Texto;
  marco: Texto;
  created_at: Texto;
  updated_at: Texto;
}

const MARCOS: Readonly<Record<string, string>> = {
  primeiro_contato: 'PRIMEIRO_CONTATO',
  visita: 'VISITA',
  proposta: 'PROPOSTA',
  contrato: 'CONTRATO',
};

const COR_PADRAO_ESTAGIO = '#64748b';

/** Estágio do funil (sem `pipelineId`, resolvido na carga). A probabilidade não tem destino. */
export function montarEstagioLegado(
  linha: EstagioLegadoLinha,
  ordem: number,
): { ok: true; dados: Record<string, unknown> } | { ok: false; codigo: string } {
  const nome = textoLegado(linha.nome);
  if (!nome) return { ok: false, codigo: 'ESTAGIO_SEM_NOME' };
  const marcoLegado = textoLegado(linha.marco)?.toLowerCase();
  const marco = marcoLegado ? MARCOS[marcoLegado] : null;
  if (marco === undefined) return { ok: false, codigo: 'MARCO_DESCONHECIDO' };
  const cor = textoLegado(linha.cor)?.toLowerCase();
  return {
    ok: true,
    dados: {
      nome,
      cor: cor && /^#[0-9a-f]{6}$/.test(cor) ? cor : COR_PADRAO_ESTAGIO,
      marco,
      ordem,
      ...datasOriginais(linha.created_at, linha.updated_at),
    },
  };
}

// ---------------------------------------------------------------- negócios

export interface NegocioLegadoLinha {
  id: number;
  pipeline_id: number;
  estagio_id: number;
  cliente_id: number | null;
  responsavel_id: number | null;
  titulo: Texto;
  valor: Texto;
  data_previsao_fechamento: Texto;
  status: Texto;
  motivo_perda: Texto;
  observacoes: Texto;
  origem: Texto;
  indicado_por: Texto;
  data_primeiro_contato: Texto;
  data_visita: Texto;
  data_proposta: Texto;
  data_contrato: Texto;
  created_at: Texto;
  updated_at: Texto;
}

const STATUS_NEGOCIO: Readonly<Record<string, string>> = {
  aberto: 'ABERTO',
  ganho: 'GANHO',
  perdido: 'PERDIDO',
};

/** Limite do campo "Indicado por" na tela (#295). */
const INDICADO_POR_MAX = 200;

/**
 * Negócio sem as FKs (pipeline, estágio, contato, responsável, origem e motivo), que a carga
 * resolve. `fechadoEm` (#295): ganho usa `data_contrato` (a trigger do legado sempre preenche) e
 * perdido usa `updated_at`; aberto fica sem data.
 */
export function montarNegocioLegado(
  linha: NegocioLegadoLinha,
): { ok: true; dados: Record<string, unknown>; avisos: string[] } | { ok: false; codigo: string } {
  const status = STATUS_NEGOCIO[textoLegado(linha.status)?.toLowerCase() ?? ''];
  if (!status) return { ok: false, codigo: 'STATUS_DESCONHECIDO' };
  const titulo = textoLegado(linha.titulo);
  if (!titulo) return { ok: false, codigo: 'NEGOCIO_SEM_TITULO' };
  const avisos: string[] = [];
  let indicadoPor = textoLegado(linha.indicado_por);
  if (indicadoPor && indicadoPor.length > INDICADO_POR_MAX) {
    indicadoPor = indicadoPor.slice(0, INDICADO_POR_MAX);
    avisos.push('INDICADO_POR_CORTADO');
  }
  const marcoContratoEm = inicioDoDiaLegado(linha.data_contrato);
  const atualizadoEm = linha.updated_at ? converterTimestampLegado(linha.updated_at) : null;
  let fechadoEm: Date | null = null;
  if (status === 'GANHO') {
    fechadoEm = marcoContratoEm ?? atualizadoEm;
    if (!marcoContratoEm) avisos.push('GANHO_SEM_DATA_CONTRATO');
  } else if (status === 'PERDIDO') {
    fechadoEm = atualizadoEm;
  }
  return {
    ok: true,
    avisos,
    dados: {
      titulo,
      valor: decimalLegado(linha.valor),
      previsaoFechamento: linha.data_previsao_fechamento
        ? converterDataLegado(linha.data_previsao_fechamento)
        : null,
      indicadoPor,
      status,
      observacoes: textoLongo(linha.observacoes),
      fechadoEm,
      marcoPrimeiroContatoEm: inicioDoDiaLegado(linha.data_primeiro_contato),
      marcoVisitaEm: inicioDoDiaLegado(linha.data_visita),
      marcoPropostaEm: inicioDoDiaLegado(linha.data_proposta),
      marcoContratoEm,
      ...datasOriginais(linha.created_at, linha.updated_at),
    },
  };
}

/** Código da opção do CRM gravado no negócio (origem ou motivo); vazio vira `null`. */
export function codigoOpcaoNegocio(valor: Texto): string | null {
  return textoLegado(valor);
}

// ---------------------------------------------------------------- Pesquisa NPS

export interface PesquisaLegadoLinha {
  id: number;
  agendamento_id: number | null;
  cliente_id: number | null;
  profissional_id: number | null;
  nota: number | null;
  comentario: Texto;
  status: Texto;
  enviado_em: Texto;
  respondido_em: Texto;
  created_at: Texto;
}

/**
 * Pesquisa respondida (#296): só as `finalizado` migram; as enviadas sem resposta ficam de fora (dev,
 * PR #333), para a resposta nova do WhatsApp não cair numa pesquisa antiga. Sem os vínculos, que a
 * carga resolve.
 */
export function montarPesquisaLegado(
  linha: PesquisaLegadoLinha,
): { ok: true; dados: Record<string, unknown> } | { ok: false; codigo: string } {
  const status = textoLegado(linha.status)?.toLowerCase();
  if (status === 'enviado') return { ok: false, codigo: 'PESQUISA_NAO_RESPONDIDA' };
  if (status !== 'finalizado') return { ok: false, codigo: 'STATUS_DESCONHECIDO' };
  const nota = linha.nota;
  if (nota == null || !Number.isInteger(nota) || nota < 0 || nota > 10) {
    return { ok: false, codigo: 'NOTA_INVALIDA' };
  }
  const enviada = linha.enviado_em ?? linha.created_at;
  const enviadaEm = enviada ? converterTimestampLegado(enviada) : null;
  const respondidaEm = linha.respondido_em
    ? converterTimestampLegado(linha.respondido_em)
    : enviadaEm;
  return {
    ok: true,
    dados: {
      status: 'RESPONDIDA',
      nota,
      comentario: textoLongo(linha.comentario),
      ...(enviadaEm ? { enviadaEm } : {}),
      respondidaEm,
      ...datasOriginais(linha.created_at, null),
    },
  };
}

// ---------------------------------------------------------------- mensagem automática

export interface MensagemAutoLegadoLinha {
  id: number;
  nome: Texto;
  tipo_mensagem: Texto;
  mensagem: Texto;
  filtro_clientes: Texto;
  dias_apos_compra: number | null;
  destino_tipo: Texto;
  horario_envio: Texto;
  dias_semana: unknown;
  ativo: boolean | null;
  ultimo_envio: Texto;
  created_at: Texto;
  updated_at: Texto;
}

const FILTROS: Readonly<Record<string, string>> = {
  todos: 'TODOS',
  aniversariantes_hoje: 'ANIVERSARIANTES_DIA',
  compra_recente: 'COMPRA_RECENTE',
};

function diasDaSemana(valor: unknown): number[] | null {
  if (!Array.isArray(valor)) return null;
  const dias = valor.map(Number);
  if (dias.some((dia) => !Number.isInteger(dia) || dia < 0 || dia > 6)) return null;
  return [...new Set(dias)].sort((a, b) => a - b);
}

/**
 * Mensagem automática (#298) sem o canal, que a carga resolve (canal "Legado", dev 03/12/2026).
 * Só texto para pacientes: grupo, mídia e cards não têm destino. O intervalo entre envios não tem
 * campo no novo. `ultimaExecucaoDia` evita disparo duplo no dia do último envio do legado.
 */
export function montarMensagemAutoLegado(
  linha: MensagemAutoLegadoLinha,
): { ok: true; dados: Record<string, unknown> } | { ok: false; codigo: string } {
  const nome = textoLegado(linha.nome);
  const mensagem = textoLongo(linha.mensagem);
  if (!nome || !mensagem) return { ok: false, codigo: 'MENSAGEM_AUTO_INCOMPLETA' };
  if ((textoLegado(linha.tipo_mensagem)?.toLowerCase() ?? 'texto') !== 'texto') {
    return { ok: false, codigo: 'TIPO_NAO_SUPORTADO' };
  }
  if ((textoLegado(linha.destino_tipo)?.toLowerCase() ?? 'clientes') !== 'clientes') {
    return { ok: false, codigo: 'DESTINO_NAO_SUPORTADO' };
  }
  const filtro = FILTROS[textoLegado(linha.filtro_clientes)?.toLowerCase() ?? 'todos'];
  if (!filtro) return { ok: false, codigo: 'FILTRO_DESCONHECIDO' };
  const horario = /^(\d{2}):(\d{2})/.exec(linha.horario_envio ?? '');
  const diasSemana = diasDaSemana(linha.dias_semana);
  if (!horario || !diasSemana || diasSemana.length === 0) {
    return { ok: false, codigo: 'AGENDA_INVALIDA' };
  }
  return {
    ok: true,
    dados: {
      nome,
      tipoEnvio: 'TEXTO',
      filtro,
      diasCompra: filtro === 'COMPRA_RECENTE' ? linha.dias_apos_compra : null,
      horario: `${horario[1]}:${horario[2]}`,
      diasSemana,
      mensagem,
      ativa: linha.ativo !== false,
      ultimaExecucaoDia: linha.ultimo_envio ? converterDataLegado(linha.ultimo_envio) : null,
      ultimoEnvioEm: linha.ultimo_envio ? converterTimestampLegado(linha.ultimo_envio) : null,
      ...datasOriginais(linha.created_at, linha.updated_at),
    },
  };
}

// ---------------------------------------------------------------- histórico de envios

export interface EnvioLegadoLinha {
  id: number;
  cliente_id: number | null;
  campanha_id: number | null;
  tipo: Texto;
  enviado_em: Texto;
}

/**
 * Envio do legado (#298) → `EnvioCampanha` com status `ENVIADO`: o dia é a data do envio em São
 * Paulo e `programadoPara`/`enfileiradoEm` recebem o instante do envio. Só os envios da mensagem
 * automática (a tabela `campanhas` do legado está vazia).
 */
export function montarEnvioLegado(
  linha: EnvioLegadoLinha,
): { ok: true; dados: Record<string, unknown>; chaveDia: string } | { ok: false; codigo: string } {
  if (textoLegado(linha.tipo)?.toLowerCase() !== 'automatica') {
    return { ok: false, codigo: 'TIPO_NAO_SUPORTADO' };
  }
  if (!linha.enviado_em) return { ok: false, codigo: 'SEM_DATA_ENVIO' };
  const instante = converterTimestampLegado(linha.enviado_em);
  const dia = converterDataLegado(linha.enviado_em);
  return {
    ok: true,
    chaveDia: dia.toISOString().slice(0, 10),
    dados: {
      dia,
      programadoPara: instante,
      enfileiradoEm: instante,
      status: 'ENVIADO',
      createdAt: instante,
    },
  };
}

import { TransactionHost } from '@nestjs-cls/transactional';
import { Injectable } from '@nestjs/common';
import {
  PACIENTE_CANAL_ORIGEM_ROTULOS,
  SOROTERAPIA_STATUS_ROTULOS,
  type FiltroRelatorio,
} from '@torres/shared';
import { EscopoDadosService } from '../../../common/auth/escopo-dados.service';
import type { PrismaAdapter } from '../../../common/prisma/prisma-transaction';
import {
  definirRelatorio,
  type ConsultaRelatorio,
  type ProvedorRelatorios,
  type ReportDefinition,
} from '../../../common/relatorios/relatorio.types';
import { dataHoraLocal } from '../../comercial-atendimento/agenda/agenda-tempo';
import {
  DadosRelatorioAssistencialService,
  type AgendamentoRelatorio,
} from '../../comercial-atendimento/relatorios/dados-relatorio-assistencial.service';
import {
  DIAS_SEM_RETORNO_PADRAO,
  ordenarEPaginar,
} from '../../comercial-atendimento/relatorios/relatorios-comercial';
import { ProfissionaisService } from '../../gestao-profissionais/profissionais/profissionais.service';
import { PacientesVinculadosService } from '../pacientes-vinculados/pacientes-vinculados.service';

export const SEM_PROTOCOLO = 'Sem protocolo';
export const SEM_ORIGEM = 'Sem origem';
export const SEM_PROFISSIONAL = 'Profissional não encontrado';
export const SEM_PACIENTE = 'Paciente não encontrado';
export const SEM_CANAL = 'Sem canal';

/** Agrupamentos do relatório de no-show (ASS-05). */
export const AGRUPAMENTOS_NO_SHOW = ['geral', 'profissional', 'dia', 'origem', 'paciente'] as const;
export type AgrupamentoNoShow = (typeof AGRUPAMENTOS_NO_SHOW)[number];

const ROTULO_AGRUPAMENTO: Readonly<Record<AgrupamentoNoShow, string>> = {
  geral: 'Geral',
  profissional: 'Por profissional',
  dia: 'Por dia',
  origem: 'Por origem do paciente',
  paciente: 'Por paciente',
};

/** Quem chegou à clínica: já passou pela recepção ou foi atendido. */
const STATUS_COMPARECEU = new Set(['CHECK_IN', 'AGUARDANDO', 'EM_ATENDIMENTO', 'ATENDIDO']);

const DIA_MS = 86_400_000;
const MINUTO_MS = 60_000;

const FILTRO_PROFISSIONAL: FiltroRelatorio = {
  tipo: 'entidade',
  parametro: 'profissionalId',
  rotulo: 'Profissional',
  entidade: 'profissionais',
};

const FILTRO_SITUACAO_PACOTE: FiltroRelatorio = {
  tipo: 'select',
  parametro: 'situacao',
  rotulo: 'Situação',
  opcoes: [
    { valor: 'ATIVO', rotulo: 'Ativo' },
    { valor: 'FINALIZADO', rotulo: 'Finalizado' },
    { valor: 'VENCIDO', rotulo: 'Vencido' },
    { valor: 'CANCELADO', rotulo: 'Cancelado' },
  ],
};

const FILTRO_AGRUPAR: FiltroRelatorio = {
  tipo: 'select',
  parametro: 'agrupar',
  rotulo: 'Agrupar por',
  opcoes: AGRUPAMENTOS_NO_SHOW.map((valor) => ({ valor, rotulo: ROTULO_AGRUPAMENTO[valor] })),
};

const FILTRO_DIAS: FiltroRelatorio = {
  tipo: 'select',
  parametro: 'dias',
  rotulo: 'Sem retorno há mais de',
  opcoes: [30, 60, 90, 180].map((d) => ({ valor: String(d), rotulo: `${d} dias` })),
};

export interface LinhaSaldoPacote {
  paciente: string;
  pacote: string;
  sessoes: number;
  usadas: number;
  saldo: number;
  vencimento: Date | null;
  profissional: string | null;
  situacao: string;
}

export interface LinhaAplicacaoProtocolo {
  protocolo: string;
  aplicacoes: number;
  finalizadas: number;
  suspensas: number;
  emAndamento: number;
  /** Média, em minutos, das aplicações finalizadas; `null` sem nenhuma. */
  duracaoMedia: number | null;
}

export interface LinhaTempoConsulta {
  profissional: string;
  atendimentos: number;
  tempoMedio: number;
  tempoMinimo: number;
  tempoMaximo: number;
}

export interface LinhaNoShow {
  grupo: string;
  agendados: number;
  compareceram: number;
  faltaram: number;
  cancelaram: number;
  reagendar: number;
  /** Faltaram ÷ (agendados − cancelados), em % com 1 casa. */
  taxaFalta: number;
}

export interface LinhaTempoAtendimento {
  profissional: string;
  atendimentos: number;
  esperaMedia: number | null;
  esperaMaxima: number | null;
  atrasoMedio: number | null;
  duracaoMedia: number | null;
}

export interface LinhaSemRetorno {
  paciente: string;
  telefone: string | null;
  ultimoAtendimento: Date;
  diasSemRetorno: number;
}

export interface LinhaPacienteNovo {
  paciente: string;
  telefone: string | null;
  cadastradoEm: Date;
  origem: string;
  canal: string;
}

const percentual = (parte: number, total: number): number =>
  total === 0 ? 0 : Math.round((parte / total) * 1000) / 10;

/** Média com 1 casa decimal; `null` sem valores. */
export function media(valores: readonly number[]): number | null {
  if (valores.length === 0) return null;
  return Math.round((valores.reduce((s, v) => s + v, 0) / valores.length) * 10) / 10;
}

/** Minutos entre dois instantes (nunca negativo). */
export function minutosEntre(inicio: Date, fim: Date): number {
  return Math.max(0, (fim.getTime() - inicio.getTime()) / MINUTO_MS);
}

/**
 * Relatórios da tela Relatórios Assistenciais (`/assistencial/relatorios`, issue #43).
 *
 * - ASS-01, 02 e 04 vêm do inventário. **ASS-03 (Intercorrências) não existe ainda**: o sistema não
 *   tem cadastro de intercorrências nem regra documentada (pendente de definição do cliente).
 * - ASS-05 a ASS-08 vêm dos requisitos do cliente (R §8, §11 e §12): no-show, tempos, pacientes sem
 *   retorno e pacientes novos. A numeração é uma inferência a confirmar.
 *
 * O escopo do usuário (#153) vale em todos: restrito vê só os profissionais e pacientes vinculados.
 */
@Injectable()
export class RelatoriosAssistencial implements ProvedorRelatorios {
  readonly relatorios: readonly ReportDefinition[];

  constructor(
    private readonly txHost: TransactionHost<PrismaAdapter>,
    private readonly escopo: EscopoDadosService,
    private readonly vinculados: PacientesVinculadosService,
    private readonly dados: DadosRelatorioAssistencialService,
    private readonly profissionais: ProfissionaisService,
  ) {
    this.relatorios = [
      this.saldoDePacotes(),
      this.aplicacoesPorProtocolo(),
      this.tempoMedioDeConsulta(),
      this.noShow(),
      this.temposDeAtendimento(),
      this.pacientesSemRetorno(),
      this.pacientesNovos(),
    ];
  }

  /** ASS-01: pacotes criados no período, com o saldo de sessões. */
  async linhasSaldoPacotes({ intervalo, filtros }: ConsultaRelatorio): Promise<LinhaSaldoPacote[]> {
    if (filtros.profissionalId) this.escopo.garantirProfissional(filtros.profissionalId);
    const pacotes = await this.dados.pacotes(intervalo, {
      profissionalId: filtros.profissionalId,
      pacienteIds: await this.vinculados.idsNoEscopo(),
    });
    return pacotes
      .filter((p) => !filtros.situacao || p.situacao === filtros.situacao)
      .map((p) => ({
        paciente: p.paciente,
        pacote: p.pacote,
        sessoes: p.sessoes,
        usadas: p.usadas,
        saldo: p.saldo,
        vencimento: p.vencimento,
        profissional: p.profissional,
        situacao: p.situacao,
      }));
  }

  /** ASS-02: aplicações (checklists de soroterapia) iniciadas no período, por protocolo. */
  async linhasAplicacoes({
    intervalo,
    filtros,
  }: ConsultaRelatorio): Promise<LinhaAplicacaoProtocolo[]> {
    const checklists = await this.txHost.tx.soroterapiaChecklist.findMany({
      where: {
        deletedAt: null,
        iniciadoEm: intervalo,
        profissionalId: this.escopo.filtroProfissional(filtros.profissionalId),
      },
      select: { protocoloNome: true, status: true, iniciadoEm: true, finalizadoEm: true },
    });
    const porProtocolo = new Map<string, typeof checklists>();
    for (const c of checklists) {
      const nome = c.protocoloNome.trim() || SEM_PROTOCOLO;
      porProtocolo.set(nome, [...(porProtocolo.get(nome) ?? []), c]);
    }
    return [...porProtocolo].map(([protocolo, lista]) => ({
      protocolo,
      aplicacoes: lista.length,
      finalizadas: lista.filter((c) => c.status === 'FINALIZADO').length,
      suspensas: lista.filter((c) => c.status === 'SUSPENSO').length,
      emAndamento: lista.filter((c) => c.status === 'EM_ANDAMENTO').length,
      duracaoMedia: media(
        lista.flatMap((c) =>
          c.status === 'FINALIZADO' && c.finalizadoEm
            ? [minutosEntre(c.iniciadoEm, c.finalizadoEm)]
            : [],
        ),
      ),
    }));
  }

  /** ASS-04: atendimentos finalizados no período, com início e fim, por profissional. */
  async linhasTempoConsulta({
    intervalo,
    filtros,
  }: ConsultaRelatorio): Promise<LinhaTempoConsulta[]> {
    const atendimentos = await this.txHost.tx.atendimento.findMany({
      where: {
        deletedAt: null,
        status: 'FINALIZADO',
        iniciadoEm: { not: null },
        finalizadoEm: intervalo,
        profissionalId: this.escopo.filtroProfissional(filtros.profissionalId),
      },
      select: { profissionalId: true, iniciadoEm: true, finalizadoEm: true },
    });
    const porProfissional = new Map<string, number[]>();
    for (const a of atendimentos) {
      if (!a.iniciadoEm || !a.finalizadoEm) continue;
      const tempos = porProfissional.get(a.profissionalId) ?? [];
      tempos.push(minutosEntre(a.iniciadoEm, a.finalizadoEm));
      porProfissional.set(a.profissionalId, tempos);
    }
    const nomes = await this.nomesProfissionais([...porProfissional.keys()]);
    return [...porProfissional].map(([id, tempos]) => ({
      profissional: nomes.get(id) ?? SEM_PROFISSIONAL,
      atendimentos: tempos.length,
      tempoMedio: media(tempos) ?? 0,
      tempoMinimo: Math.round(Math.min(...tempos) * 10) / 10,
      tempoMaximo: Math.round(Math.max(...tempos) * 10) / 10,
    }));
  }

  /** ASS-05: agendamentos do período por situação, no agrupamento escolhido. */
  async linhasNoShow({ intervalo, filtros }: ConsultaRelatorio): Promise<LinhaNoShow[]> {
    const agrupar = (filtros.agrupar ?? 'geral') as AgrupamentoNoShow;
    const agendamentos = await this.dados.agendamentos(
      intervalo,
      this.escopo.filtroProfissional(filtros.profissionalId),
    );
    const rotulos = await this.rotulosDoAgrupamento(agrupar, agendamentos);
    const grupos = new Map<string, AgendamentoRelatorio[]>();
    for (const a of agendamentos) {
      const chave = rotulos(a);
      grupos.set(chave, [...(grupos.get(chave) ?? []), a]);
    }
    return [...grupos].map(([grupo, lista]) => {
      const conta = (...status: string[]) => lista.filter((a) => status.includes(a.status)).length;
      const cancelaram = conta('CANCELADO');
      const faltaram = conta('FALTOU');
      return {
        grupo,
        agendados: lista.length,
        compareceram: lista.filter((a) => STATUS_COMPARECEU.has(a.status)).length,
        faltaram,
        cancelaram,
        reagendar: conta('REAGENDAR'),
        taxaFalta: percentual(faltaram, lista.length - cancelaram),
      };
    });
  }

  /** ASS-06: espera, atraso e duração por profissional, a partir dos horários da Recepção (#147). */
  async linhasTemposAtendimento({
    intervalo,
    filtros,
  }: ConsultaRelatorio): Promise<LinhaTempoAtendimento[]> {
    const agendamentos = await this.dados.agendamentos(
      intervalo,
      this.escopo.filtroProfissional(filtros.profissionalId),
    );
    const porProfissional = new Map<string, AgendamentoRelatorio[]>();
    for (const a of agendamentos) {
      if (!a.entradaEm) continue;
      porProfissional.set(a.profissionalId, [...(porProfissional.get(a.profissionalId) ?? []), a]);
    }
    const nomes = await this.nomesProfissionais([...porProfissional.keys()]);
    return [...porProfissional].map(([id, lista]) => {
      const esperas = lista.flatMap((a) =>
        a.chegadaEm && a.entradaEm ? [minutosEntre(a.chegadaEm, a.entradaEm)] : [],
      );
      const atrasos = lista.flatMap((a) =>
        a.entradaEm ? [minutosEntre(a.inicio, a.entradaEm)] : [],
      );
      const duracoes = lista.flatMap((a) =>
        a.entradaEm && a.finalizadoEm ? [minutosEntre(a.entradaEm, a.finalizadoEm)] : [],
      );
      return {
        profissional: nomes.get(id) ?? SEM_PROFISSIONAL,
        atendimentos: lista.length,
        esperaMedia: media(esperas),
        esperaMaxima: esperas.length ? Math.round(Math.max(...esperas) * 10) / 10 : null,
        atrasoMedio: media(atrasos),
        duracaoMedia: media(duracoes),
      };
    });
  }

  /** ASS-07: último atendimento finalizado no período e há mais de N dias (como o COM-02). */
  async linhasSemRetorno(
    { intervalo, filtros }: ConsultaRelatorio,
    agora = new Date(),
  ): Promise<LinhaSemRetorno[]> {
    const dias = Number(filtros.dias ?? DIAS_SEM_RETORNO_PADRAO);
    const limite = new Date(agora.getTime() - dias * DIA_MS);
    const fim = limite < intervalo.lt ? limite : intervalo.lt;
    if (fim <= intervalo.gte) return [];
    const ultimos = await this.vinculados.ultimosAtendimentos({ gte: intervalo.gte, lt: fim });
    const pacientes = await this.dados.pacientes(ultimos.map((u) => u.pacienteId));
    return ultimos.flatMap((ultimo) => {
      const paciente = pacientes.get(ultimo.pacienteId);
      if (!paciente) return [];
      return [
        {
          paciente: paciente.nome,
          telefone: paciente.telefone,
          ultimoAtendimento: ultimo.ultimoEm,
          diasSemRetorno: Math.floor((agora.getTime() - ultimo.ultimoEm.getTime()) / DIA_MS),
        },
      ];
    });
  }

  /** ASS-08: pacientes cadastrados no período (no escopo do usuário). */
  async linhasPacientesNovos({ intervalo }: ConsultaRelatorio): Promise<LinhaPacienteNovo[]> {
    const novos = await this.dados.pacientesNovos(intervalo, await this.vinculados.idsNoEscopo());
    const origens = await this.dados.nomesOrigens(novos.map((p) => p.origemClienteId));
    return novos.map((p) => ({
      paciente: p.nome,
      telefone: p.telefone,
      cadastradoEm: p.cadastradoEm,
      origem: p.origemClienteId ? (origens.get(p.origemClienteId) ?? SEM_ORIGEM) : SEM_ORIGEM,
      canal: p.canalOrigem ? PACIENTE_CANAL_ORIGEM_ROTULOS[p.canalOrigem] : SEM_CANAL,
    }));
  }

  private async nomesProfissionais(ids: readonly string[]): Promise<ReadonlyMap<string, string>> {
    return ids.length === 0 ? new Map() : this.profissionais.nomesPorIds(ids);
  }

  /** Função que devolve o rótulo do grupo de cada agendamento. */
  private async rotulosDoAgrupamento(
    agrupar: AgrupamentoNoShow,
    agendamentos: readonly AgendamentoRelatorio[],
  ): Promise<(a: AgendamentoRelatorio) => string> {
    switch (agrupar) {
      case 'geral':
        return () => 'Geral';
      case 'dia':
        return (a) => dataHoraLocal(a.inicio).data;
      case 'profissional': {
        const nomes = await this.nomesProfissionais([
          ...new Set(agendamentos.map((a) => a.profissionalId)),
        ]);
        return (a) => nomes.get(a.profissionalId) ?? SEM_PROFISSIONAL;
      }
      case 'paciente':
      case 'origem': {
        const pacientes = await this.dados.pacientes([
          ...new Set(agendamentos.map((a) => a.pacienteId)),
        ]);
        if (agrupar === 'paciente') {
          return (a) => pacientes.get(a.pacienteId)?.nome ?? SEM_PACIENTE;
        }
        const origens = await this.dados.nomesOrigens(
          [...pacientes.values()].map((p) => p.origemClienteId),
        );
        return (a) => {
          const id = pacientes.get(a.pacienteId)?.origemClienteId;
          return id ? (origens.get(id) ?? SEM_ORIGEM) : SEM_ORIGEM;
        };
      }
    }
  }

  private saldoDePacotes(): ReportDefinition {
    return definirRelatorio<LinhaSaldoPacote>({
      id: 'ASS-01',
      nome: 'Saldo de Pacotes',
      colunas: [
        {
          key: 'paciente',
          header: 'Paciente',
          value: (l) => l.paciente,
          width: 3,
          ordenavel: true,
        },
        { key: 'pacote', header: 'Pacote', value: (l) => l.pacote, width: 3, ordenavel: true },
        { key: 'sessoes', header: 'Sessões', type: 'number', value: (l) => l.sessoes },
        { key: 'usadas', header: 'Usadas', type: 'number', value: (l) => l.usadas },
        { key: 'saldo', header: 'Saldo', type: 'number', value: (l) => l.saldo, ordenavel: true },
        {
          key: 'vencimento',
          header: 'Vencimento',
          type: 'date',
          value: (l) => l.vencimento,
          ordenavel: true,
        },
        { key: 'profissional', header: 'Profissional', value: (l) => l.profissional, width: 2 },
        { key: 'situacao', header: 'Situação', value: (l) => l.situacao, ordenavel: true },
      ],
      ordenacaoPadrao: 'saldo:asc',
      filtros: [FILTRO_PROFISSIONAL, FILTRO_SITUACAO_PACOTE],
      buscar: async (consulta, pagina) =>
        ordenarEPaginar(await this.linhasSaldoPacotes(consulta), consulta.sort, pagina),
      contar: async (consulta) => (await this.linhasSaldoPacotes(consulta)).length,
    });
  }

  private aplicacoesPorProtocolo(): ReportDefinition {
    return definirRelatorio<LinhaAplicacaoProtocolo>({
      id: 'ASS-02',
      nome: 'Aplicações por Protocolo',
      colunas: [
        {
          key: 'protocolo',
          header: 'Protocolo',
          value: (l) => l.protocolo,
          width: 3,
          ordenavel: true,
        },
        {
          key: 'aplicacoes',
          header: 'Aplicações',
          type: 'number',
          value: (l) => l.aplicacoes,
          ordenavel: true,
        },
        {
          key: 'finalizadas',
          header: SOROTERAPIA_STATUS_ROTULOS.FINALIZADO,
          type: 'number',
          value: (l) => l.finalizadas,
        },
        {
          key: 'suspensas',
          header: SOROTERAPIA_STATUS_ROTULOS.SUSPENSO,
          type: 'number',
          value: (l) => l.suspensas,
        },
        {
          key: 'emAndamento',
          header: SOROTERAPIA_STATUS_ROTULOS.EM_ANDAMENTO,
          type: 'number',
          value: (l) => l.emAndamento,
        },
        {
          key: 'duracaoMedia',
          header: 'Duração média (min)',
          type: 'number',
          value: (l) => l.duracaoMedia,
          ordenavel: true,
        },
      ],
      ordenacaoPadrao: 'aplicacoes:desc',
      filtros: [FILTRO_PROFISSIONAL],
      buscar: async (consulta, pagina) =>
        ordenarEPaginar(await this.linhasAplicacoes(consulta), consulta.sort, pagina),
      contar: async (consulta) => (await this.linhasAplicacoes(consulta)).length,
    });
  }

  private tempoMedioDeConsulta(): ReportDefinition {
    return definirRelatorio<LinhaTempoConsulta>({
      id: 'ASS-04',
      nome: 'Tempo Médio de Consulta',
      colunas: [
        {
          key: 'profissional',
          header: 'Profissional',
          value: (l) => l.profissional,
          width: 3,
          ordenavel: true,
        },
        {
          key: 'atendimentos',
          header: 'Atendimentos',
          type: 'number',
          value: (l) => l.atendimentos,
          ordenavel: true,
        },
        {
          key: 'tempoMedio',
          header: 'Tempo médio (min)',
          type: 'number',
          value: (l) => l.tempoMedio,
          ordenavel: true,
        },
        {
          key: 'tempoMinimo',
          header: 'Menor (min)',
          type: 'number',
          value: (l) => l.tempoMinimo,
        },
        {
          key: 'tempoMaximo',
          header: 'Maior (min)',
          type: 'number',
          value: (l) => l.tempoMaximo,
        },
      ],
      ordenacaoPadrao: 'tempoMedio:desc',
      filtros: [FILTRO_PROFISSIONAL],
      buscar: async (consulta, pagina) =>
        ordenarEPaginar(await this.linhasTempoConsulta(consulta), consulta.sort, pagina),
      contar: async (consulta) => (await this.linhasTempoConsulta(consulta)).length,
    });
  }

  private noShow(): ReportDefinition {
    return definirRelatorio<LinhaNoShow>({
      id: 'ASS-05',
      nome: 'No-show e Faltas',
      colunas: [
        { key: 'grupo', header: 'Grupo', value: (l) => l.grupo, width: 3, ordenavel: true },
        {
          key: 'agendados',
          header: 'Agendados',
          type: 'number',
          value: (l) => l.agendados,
          ordenavel: true,
        },
        {
          key: 'compareceram',
          header: 'Compareceram',
          type: 'number',
          value: (l) => l.compareceram,
          ordenavel: true,
        },
        {
          key: 'faltaram',
          header: 'Faltaram',
          type: 'number',
          value: (l) => l.faltaram,
          ordenavel: true,
        },
        {
          key: 'cancelaram',
          header: 'Cancelaram',
          type: 'number',
          value: (l) => l.cancelaram,
          ordenavel: true,
        },
        {
          key: 'reagendar',
          header: 'Reagendar',
          type: 'number',
          value: (l) => l.reagendar,
        },
        {
          key: 'taxaFalta',
          header: 'Taxa de falta (%)',
          type: 'number',
          value: (l) => l.taxaFalta,
          ordenavel: true,
        },
      ],
      ordenacaoPadrao: 'faltaram:desc',
      filtros: [FILTRO_AGRUPAR, FILTRO_PROFISSIONAL],
      buscar: async (consulta, pagina) =>
        ordenarEPaginar(await this.linhasNoShow(consulta), consulta.sort, pagina),
      contar: async (consulta) => (await this.linhasNoShow(consulta)).length,
    });
  }

  private temposDeAtendimento(): ReportDefinition {
    return definirRelatorio<LinhaTempoAtendimento>({
      id: 'ASS-06',
      nome: 'Tempos de Espera e Atendimento',
      colunas: [
        {
          key: 'profissional',
          header: 'Profissional',
          value: (l) => l.profissional,
          width: 3,
          ordenavel: true,
        },
        {
          key: 'atendimentos',
          header: 'Atendimentos',
          type: 'number',
          value: (l) => l.atendimentos,
          ordenavel: true,
        },
        {
          key: 'esperaMedia',
          header: 'Espera média (min)',
          type: 'number',
          value: (l) => l.esperaMedia,
          ordenavel: true,
        },
        {
          key: 'esperaMaxima',
          header: 'Maior espera (min)',
          type: 'number',
          value: (l) => l.esperaMaxima,
          ordenavel: true,
        },
        {
          key: 'atrasoMedio',
          header: 'Atraso médio (min)',
          type: 'number',
          value: (l) => l.atrasoMedio,
          ordenavel: true,
        },
        {
          key: 'duracaoMedia',
          header: 'Duração média (min)',
          type: 'number',
          value: (l) => l.duracaoMedia,
          ordenavel: true,
        },
      ],
      ordenacaoPadrao: 'esperaMedia:desc',
      filtros: [FILTRO_PROFISSIONAL],
      buscar: async (consulta, pagina) =>
        ordenarEPaginar(await this.linhasTemposAtendimento(consulta), consulta.sort, pagina),
      contar: async (consulta) => (await this.linhasTemposAtendimento(consulta)).length,
    });
  }

  private pacientesSemRetorno(): ReportDefinition {
    return definirRelatorio<LinhaSemRetorno>({
      id: 'ASS-07',
      nome: 'Pacientes Sem Retorno',
      colunas: [
        {
          key: 'paciente',
          header: 'Paciente',
          value: (l) => l.paciente,
          width: 3,
          ordenavel: true,
        },
        { key: 'telefone', header: 'Telefone', value: (l) => l.telefone, width: 2 },
        {
          key: 'ultimoAtendimento',
          header: 'Último atendimento',
          type: 'date',
          value: (l) => l.ultimoAtendimento,
          ordenavel: true,
        },
        {
          key: 'diasSemRetorno',
          header: 'Dias sem retorno',
          type: 'number',
          value: (l) => l.diasSemRetorno,
          ordenavel: true,
        },
      ],
      ordenacaoPadrao: 'diasSemRetorno:desc',
      filtros: [FILTRO_DIAS],
      buscar: async (consulta, pagina) =>
        ordenarEPaginar(await this.linhasSemRetorno(consulta), consulta.sort, pagina),
      contar: async (consulta) => (await this.linhasSemRetorno(consulta)).length,
    });
  }

  private pacientesNovos(): ReportDefinition {
    return definirRelatorio<LinhaPacienteNovo>({
      id: 'ASS-08',
      nome: 'Pacientes Novos',
      colunas: [
        {
          key: 'paciente',
          header: 'Paciente',
          value: (l) => l.paciente,
          width: 3,
          ordenavel: true,
        },
        { key: 'telefone', header: 'Telefone', value: (l) => l.telefone, width: 2 },
        {
          key: 'cadastradoEm',
          header: 'Cadastro',
          type: 'date',
          value: (l) => l.cadastradoEm,
          ordenavel: true,
        },
        { key: 'origem', header: 'Origem', value: (l) => l.origem, width: 2, ordenavel: true },
        { key: 'canal', header: 'Canal', value: (l) => l.canal, width: 2 },
      ],
      ordenacaoPadrao: 'cadastradoEm:desc',
      buscar: async (consulta, pagina) =>
        ordenarEPaginar(await this.linhasPacientesNovos(consulta), consulta.sort, pagina),
      contar: async (consulta) => (await this.linhasPacientesNovos(consulta)).length,
    });
  }
}

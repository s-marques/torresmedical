import { diaDaSemana } from '@torres/shared';
import { formatarDia } from '../../../../common/relatorios/periodo';
import { dataHoraLocal } from '../../agenda/agenda-tempo';

/**
 * Textos da agenda automática (#175). Datas e horários são escritos aqui, a partir do que o
 * sistema encontrou na agenda: o modelo nunca escreve um horário (regra "não inventar horários"
 * do legado).
 */

const DIAS_DA_SEMANA = [
  'domingo',
  'segunda-feira',
  'terça-feira',
  'quarta-feira',
  'quinta-feira',
  'sexta-feira',
  'sábado',
] as const;

export function nomeDoDia(data: string): string {
  return DIAS_DA_SEMANA[diaDaSemana(data)] ?? '';
}

/** "terça-feira, 08/12, às 09:00" no fuso da clínica. */
export function descreverHorario(inicio: Date): string {
  const { data, hora } = dataHoraLocal(inicio);
  return `${nomeDoDia(data)}, ${formatarDia(data).slice(0, 5)}, às ${hora}`;
}

export interface DescricaoDoAtendimento {
  inicio: Date;
  profissionalNome: string;
  tipoNome: string | null;
}

function comQuem(a: DescricaoDoAtendimento): string {
  return a.tipoNome ? `com ${a.profissionalNome} (${a.tipoNome})` : `com ${a.profissionalNome}`;
}

/** Um horário por vez (regra ativa do legado `nao_oferecer_multiplas_opcoes_horario`). */
export function textoOferta(a: DescricaoDoAtendimento, remarcacao: boolean): string {
  const acao = remarcacao ? 'remarcar seu atendimento' : 'seu atendimento';
  return (
    `Tenho este horário disponível para ${acao} ${comQuem(a)}: ${descreverHorario(a.inicio)}. ` +
    'Posso confirmar?'
  );
}

export function textoAgendado(a: DescricaoDoAtendimento): string {
  return (
    `Pronto! Seu agendamento ${comQuem(a)} está confirmado para ${descreverHorario(a.inicio)}. ` +
    'Até lá!'
  );
}

export function textoRemarcado(a: DescricaoDoAtendimento): string {
  return `Pronto! Seu atendimento ${comQuem(a)} foi remarcado para ${descreverHorario(a.inicio)}.`;
}

export function textoPedirConfirmacaoCancelamento(a: DescricaoDoAtendimento): string {
  return `Você confirma o cancelamento do atendimento ${comQuem(a)} de ${descreverHorario(a.inicio)}?`;
}

export function textoCancelado(a: DescricaoDoAtendimento): string {
  return (
    `Pronto, o atendimento ${comQuem(a)} de ${descreverHorario(a.inicio)} foi cancelado. ` +
    'Se quiser marcar outro horário, é só me chamar.'
  );
}

export const TEXTO_CANCELAMENTO_DESISTIU = 'Tudo bem, seu agendamento continua marcado.';

export function textoEscolherAgendamento(
  agendamentos: readonly DescricaoDoAtendimento[],
  acao: 'remarcar' | 'cancelar',
): string {
  const linhas = agendamentos.map(
    (a, i) => `${i + 1}) ${descreverHorario(a.inicio)} ${comQuem(a)}`,
  );
  return `Encontrei estes agendamentos:\n${linhas.join('\n')}\nQual deles você quer ${acao}?`;
}

export function textoPerguntarProfissional(nomes: readonly string[]): string {
  return nomes.length > 0
    ? `Com qual profissional você quer agendar: ${nomes.join(', ')}?`
    : 'Com qual profissional você quer agendar?';
}

export function textoPerguntarTipo(nomes: readonly string[]): string {
  return `Qual atendimento você quer agendar: ${nomes.join(', ')}?`;
}

export const TEXTO_SEM_HORARIO =
  'No momento não encontrei horário disponível nos próximos dias. Vou chamar alguém da nossa ' +
  'equipe para ajudar você.';

export const TEXTO_PACIENTE_NAO_IDENTIFICADO =
  'Para marcar, remarcar ou cancelar, preciso que alguém da nossa equipe confirme o seu cadastro. ' +
  'Vou chamar a recepção para continuar este atendimento.';

export const TEXTO_AGENDAMENTO_NAO_ENCONTRADO =
  'Não encontrei agendamento futuro no seu cadastro. Vou chamar alguém da nossa equipe para ajudar você.';

/** Horário escrito pelo modelo (ex.: "9h", "14:30"): a resposta não é usada. */
const PADRAO_HORARIO = /\b\d{1,2}\s?h\b|\b\d{1,2}:\d{2}\b/i;

export function contemHorario(texto: string): boolean {
  return PADRAO_HORARIO.test(texto);
}

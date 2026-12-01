import {
  CONFIRMACAO_ETAPA_ROTULO,
  confirmacaoHistoricoPageSchema,
  listHistoricoConfirmacoesQuerySchema,
  type ConfirmacaoHistorico,
} from '@torres/shared';
import { DataGrid } from '@/components/shared/data-grid/DataGrid';
import type { ColunaGrid } from '@/components/shared/data-grid/tipos';
import { StatusBadge } from '@/components/shared/StatusBadge';
import { formatarDataHoraCurta } from './formatar';
import { URL_CONFIRMACOES } from './use-confirmacoes';

const MOTIVOS: Record<string, string> = {
  SEM_CANAL: 'falha_canal',
  SEM_CELULAR: 'falha_celular',
  SEM_CONSENTIMENTO: 'falha_consentimento',
};

const RESPOSTAS: Record<NonNullable<ConfirmacaoHistorico['resposta']>, string> = {
  CONFIRMOU: 'confirmado',
  REAGENDAR: 'reagendar',
  CANCELOU: 'cancelado',
};

/** Resultado como no legado: "whatsapp - enviado", "whatsapp - falha_canal" ou "manual - confirmado". */
function resultado(h: ConfirmacaoHistorico): string {
  if (h.tipo === 'RESPOSTA') {
    return `${h.canal === 'MANUAL' ? 'manual' : 'whatsapp'} - ${RESPOSTAS[h.resposta ?? 'CONFIRMOU']}`;
  }
  if (h.status === 'ENVIADO') return 'whatsapp - enviado';
  return `whatsapp - ${(h.erro && MOTIVOS[h.erro]) ?? 'falha'}`;
}

function tomDoResultado(h: ConfirmacaoHistorico): 'sucesso' | 'perigo' | 'alerta' {
  if (h.tipo === 'ENVIO') return h.status === 'ENVIADO' ? 'sucesso' : 'perigo';
  if (h.resposta === 'CANCELOU') return 'perigo';
  return h.resposta === 'REAGENDAR' ? 'alerta' : 'sucesso';
}

/** Envio: etapa (e tentativa, a partir da 2ª); resposta: "Resposta do paciente" ou da recepção. */
function mensagem(h: ConfirmacaoHistorico): string {
  if (h.tipo === 'RESPOSTA')
    return h.canal === 'MANUAL' ? 'Resposta manual (agenda)' : 'Resposta do paciente';
  const etapa = h.etapa ? CONFIRMACAO_ETAPA_ROTULO[h.etapa] : '';
  return h.tentativa && h.tentativa > 1 ? `${etapa} (tentativa ${h.tentativa})` : etapa;
}

const COLUNAS: ColunaGrid<ConfirmacaoHistorico>[] = [
  {
    id: 'agendamentoNumero',
    titulo: 'Agendamento',
    ocultavel: false,
    celula: (h) => `Agendamento #${h.agendamentoNumero}`,
  },
  {
    id: 'etapa',
    titulo: 'Mensagem',
    celula: mensagem,
  },
  {
    id: 'status',
    titulo: 'Resultado',
    celula: (h) => <StatusBadge tom={tomDoResultado(h)}>{resultado(h)}</StatusBadge>,
  },
  {
    id: 'ocorridoEm',
    titulo: 'Data',
    celula: (h) => formatarDataHoraCurta(h.ocorridoEm),
  },
];

/** Aba Histórico: cada envio de confirmação e o resultado, do mais recente ao mais antigo. */
export function AbaHistorico() {
  return (
    <div className="grid gap-3">
      <h2 className="text-base font-semibold">Historico de Confirmacoes</h2>
      <DataGrid
        url={`${URL_CONFIRMACOES}/historico`}
        schema={confirmacaoHistoricoPageSchema}
        querySchema={listHistoricoConfirmacoesQuerySchema}
        colunas={COLUNAS}
        busca={false}
        mensagemVazio="Nenhum envio ou resposta de confirmação."
      />
    </div>
  );
}

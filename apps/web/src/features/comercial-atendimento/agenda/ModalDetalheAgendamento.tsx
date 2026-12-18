import {
  AGENDA_STATUS_ALTERAVEIS,
  AGENDAMENTO_CONFIRMACAO_ROTULOS,
  AGENDAMENTO_STATUS_CANCELAVEIS,
  AGENDAMENTO_STATUS_ROTULOS,
  type AgendaStatusAlteravel,
  type Agendamento,
} from '@torres/shared';
import { PencilIcon, TicketIcon, UserIcon, XCircleIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { Modal } from '@/components/shared/Modal';
import { SePermitido } from '@/components/shared/SePermitido';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { usePermissao } from '@/lib/auth/use-sessao';
import { usePagamento } from '@/features/consultorio-assistencial/atendimento-medico/use-atendimento-medico';
import { formatarData } from '@/lib/formatar';
import { cn } from '@/lib/utils';
import { diaLocal, horaLocal } from './agenda-datas';
import { COR_STATUS } from './agenda-status';
import { SeloOrigemIa } from './SeloOrigemIa';
import { useAlterarStatusAgendamento } from './use-agenda';

const MOEDA = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

export interface ModalDetalheAgendamentoProps {
  agendamento: Agendamento;
  onFechar: () => void;
  /** Abre a edição (sala, data, hora e duração); só aparece com a permissão editar. */
  onEditar: (agendamento: Agendamento) => void;
  /** Abre o cancelamento com motivo (issue #162); só aparece com a permissão editar. */
  onCancelar: (agendamento: Agendamento) => void;
  /** Status trocado pelo seletor: a tela passa a mostrar o agendamento devolvido pela API. */
  onAtualizado: (agendamento: Agendamento) => void;
}

function Campo({ rotulo, children }: Readonly<{ rotulo: string; children: ReactNode }>) {
  return (
    <div className="grid gap-1">
      <dt className="text-muted-foreground text-sm">{rotulo}</dt>
      <dd className="font-medium">{children}</dd>
    </div>
  );
}

/**
 * Modal "Agendamento #N" aberto ao clicar num cartão da agenda (somente leitura).
 * Confirmar, Check-in, Faltou e Registrar Recebimento ficam para outras issues; o Cancelar tem motivo (#162); o Editar
 * troca sala, data, hora e duração (issue #136).
 */
export function ModalDetalheAgendamento({
  agendamento: a,
  onFechar,
  onEditar,
  onCancelar,
  onAtualizado,
}: Readonly<ModalDetalheAgendamentoProps>) {
  const { t } = useTranslation();
  const podeEditar = usePermissao('comercial-atendimento.agenda.editar');
  const alterarStatus = useAlterarStatusAgendamento(a.id);
  const valor = a.valor ?? 0;
  return (
    <Modal
      aberto
      onAbertoChange={(aberto) => aberto || onFechar()}
      titulo={`Agendamento #${a.numero}`}
      rodape={
        <SePermitido permissao="comercial-atendimento.agenda.editar">
          <div className="flex flex-wrap justify-end gap-2">
            {AGENDAMENTO_STATUS_CANCELAVEIS.includes(a.status) && (
              <Button
                type="button"
                variant="outline"
                className="text-destructive hover:text-destructive"
                onClick={() => onCancelar(a)}
              >
                <XCircleIcon aria-hidden />
                {t('cancelamento.agenda.acao')}
              </Button>
            )}
            <Button type="button" variant="outline" onClick={() => onEditar(a)}>
              <PencilIcon aria-hidden />
              {t('agenda.detalhe.editar')}
            </Button>
          </div>
        </SePermitido>
      }
    >
      <div className="grid gap-4 pb-2">
        <div className="flex items-center gap-3">
          <span className="bg-primary/10 text-primary flex size-12 items-center justify-center rounded-full">
            <UserIcon aria-hidden className="size-6" />
          </span>
          <div>
            <p className="text-lg font-semibold">{a.pacienteNome}</p>
            <p className="text-muted-foreground text-sm uppercase">{a.profissionalNome}</p>
            <SeloOrigemIa origem={a.origem} />
          </div>
        </div>

        <dl className="grid grid-cols-2 gap-4 rounded-lg border p-4">
          <Campo rotulo="Data">{formatarData(diaLocal(a.inicio))}</Campo>
          <Campo rotulo="Horário">{horaLocal(a.inicio)}</Campo>
          <Campo rotulo="Duração">{a.duracaoMinutos} min</Campo>
          <Campo rotulo={t('agenda.campos.sala')}>{a.salaNome ?? t('agenda.sala.semSala')}</Campo>
          <Campo rotulo="Status">
            {podeEditar && a.status !== 'CANCELADO' ? (
              <SeletorStatus
                status={a.status}
                desabilitado={alterarStatus.isPending}
                onAlterar={async (status) =>
                  onAtualizado(await alterarStatus.mutateAsync({ status }))
                }
              />
            ) : (
              <PilulaStatus status={a.status} />
            )}
          </Campo>
          {a.tipoNome && <Campo rotulo="Tipo">{a.tipoNome}</Campo>}
          {valor > 0 && (
            <Campo rotulo="Valor">
              <span className="text-emerald-600">{MOEDA.format(valor)}</span>
            </Campo>
          )}
          {a.convenio && (
            <Campo rotulo="Convênio">{a.convenioNome ?? t('agenda.detalhe.convenioSim')}</Campo>
          )}
          {a.produtoNome && <Campo rotulo={t('agenda.campos.procedimento')}>{a.produtoNome}</Campo>}
          {a.pacoteNome && <Campo rotulo={t('agenda.campos.pacote')}>{a.pacoteNome}</Campo>}
          <Campo rotulo={t('agenda.detalhe.confirmacao')}>
            {t(`agenda.confirmacao.${a.confirmacao}`, {
              defaultValue: AGENDAMENTO_CONFIRMACAO_ROTULOS[a.confirmacao],
            })}
            {a.confirmadoEm && ` · ${formatarData(diaLocal(a.confirmadoEm))}`}
          </Campo>
          {a.recorrenciaId && (
            <Campo rotulo={t('agenda.recorrencia.titulo')}>{t('agenda.detalhe.emSerie')}</Campo>
          )}
        </dl>

        {a.observacoes && (
          <div className="grid gap-1 rounded-lg border p-4">
            <p className="text-muted-foreground text-sm">Observações</p>
            <p className="whitespace-pre-line">{a.observacoes}</p>
          </div>
        )}

        <AtalhoVoucher agendamento={a} />

        {valor > 0 && (
          // Ainda não há recebimentos: tudo é "Pendente" até a tela de Registrar Recebimento existir.
          <div className="flex items-center justify-between rounded-lg border border-red-200 bg-red-50 p-4 dark:border-red-900 dark:bg-red-950">
            <div>
              <p className="text-muted-foreground text-sm">Pagamento</p>
              <p className="font-bold text-red-700 dark:text-red-300">Pendente</p>
            </div>
            <div className="text-right text-sm">
              <p className="text-muted-foreground">R$ 0.00 / R$ {valor.toFixed(2)}</p>
              <p className="font-bold text-orange-600">Restam R$ {valor.toFixed(2)}</p>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}

/** Cancelado e Faltou devolvem o voucher sozinhos: não há baixa a dar (#393, #396). */
const STATUS_SEM_ATALHO_VOUCHER: ReadonlySet<Agendamento['status']> = new Set([
  'CANCELADO',
  'FALTOU',
]);

/**
 * "Dar baixa por voucher" (#393): leva à aba Pagamento do Atendimento Médico, onde se lança o
 * voucher da permuta. Só aparece para quem tem a permissão daquela aba, com o atendimento ainda
 * não pago e a profissional com contrato de permuta vigente. Fora do escopo a API responde 403 e
 * o atalho some.
 */
function AtalhoVoucher({ agendamento: a }: Readonly<{ agendamento: Agendamento }>) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const podeLancar = usePermissao('consultorio-assistencial.atendimento-medico.criar');
  const { data } = usePagamento(a.id, podeLancar && !STATUS_SEM_ATALHO_VOUCHER.has(a.status));
  const resumo = data?.voucher.resumo;
  if (!podeLancar || !data || data.pago || !resumo || STATUS_SEM_ATALHO_VOUCHER.has(a.status)) {
    return null;
  }
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-4">
      <p className="text-muted-foreground max-w-md text-sm">
        {t('voucherPermuta.agenda.descricao', { saldo: resumo.saldo, total: resumo.total })}
      </p>
      <Button
        type="button"
        disabled={resumo.saldo <= 0}
        onClick={() => navigate(`/atendimento-medico?agendamento=${a.id}&aba=pagamento`)}
      >
        <TicketIcon aria-hidden />
        {t('voucherPermuta.agenda.acao')}
      </Button>
    </div>
  );
}

function PilulaStatus({ status }: Readonly<{ status: Agendamento['status'] }>) {
  return (
    <span
      className={cn(
        'inline-block rounded-full px-3 py-0.5 text-xs font-bold',
        COR_STATUS[status].pilula,
      )}
    >
      {AGENDAMENTO_STATUS_ROTULOS[status]}
    </span>
  );
}

/**
 * Seletor "Status" do detalhe (pedido da cliente). Cancelar fica no botão próprio, com motivo; um
 * status interno (Aguardando, Em Atendimento) aparece como valor atual, mas não é opção.
 */
function SeletorStatus({
  status,
  desabilitado,
  onAlterar,
}: Readonly<{
  status: Agendamento['status'];
  desabilitado: boolean;
  onAlterar: (status: AgendaStatusAlteravel) => Promise<void>;
}>) {
  const { t } = useTranslation();
  const opcoes: readonly Agendamento['status'][] = (
    AGENDA_STATUS_ALTERAVEIS as readonly Agendamento['status'][]
  ).includes(status)
    ? AGENDA_STATUS_ALTERAVEIS
    : [status, ...AGENDA_STATUS_ALTERAVEIS];
  return (
    <Select
      value={status}
      disabled={desabilitado}
      onValueChange={(valor) => {
        if (valor !== status) void onAlterar(valor as AgendaStatusAlteravel).catch(() => undefined);
      }}
    >
      <SelectTrigger aria-label={t('agenda.status.rotulo')} className="h-8 w-44">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {opcoes.map((opcao) => (
          <SelectItem
            key={opcao}
            value={opcao}
            disabled={!(AGENDA_STATUS_ALTERAVEIS as readonly string[]).includes(opcao)}
          >
            <span aria-hidden className={cn('size-2.5 rounded-full', COR_STATUS[opcao].ponto)} />
            {AGENDAMENTO_STATUS_ROTULOS[opcao]}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

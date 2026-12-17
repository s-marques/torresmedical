import {
  recebimentoInputSchema,
  type PagamentoAtendimento,
  type RecebimentoFormulario,
} from '@torres/shared';
import { CreditCardIcon, Loader2Icon, TicketIcon } from 'lucide-react';
import { useState } from 'react';
import { useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { ConfirmDialog } from '@/components/shared/ConfirmDialog';
import { FormAcoes } from '@/components/shared/form/FormAcoes';
import { FormField } from '@/components/shared/form/FormField';
import { FormLayout } from '@/components/shared/form/FormLayout';
import { useFormulario } from '@/components/shared/form/use-formulario';
import { StatusBadge } from '@/components/shared/StatusBadge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { usePermissao } from '@/lib/auth/use-sessao';
import { formatarMoeda } from '@/lib/forms/mascaras';
import { formatarDataHora } from '@/lib/formatar';
import {
  useEstornarVoucher,
  useLancarVoucher,
  usePagamento,
  useRegistrarRecebimento,
} from './use-atendimento-medico';

const ID_FORMULARIO = 'form-recebimento';

/** Aba "Pagamento": card "Registrar Recebimento" (recebimento parcial ou total da consulta). */
export function AbaPagamento({
  agendamentoId,
  cancelado,
}: Readonly<{ agendamentoId: string; cancelado: boolean }>) {
  const { data, isPending, isError } = usePagamento(agendamentoId);
  const podeRegistrar = usePermissao('consultorio-assistencial.atendimento-medico.criar');

  if (isPending)
    return <Skeleton className="mx-auto h-64 w-full max-w-md" aria-label="Carregando" />;
  if (isError) {
    return (
      <p role="alert" className="text-sm text-destructive">
        Não foi possível carregar o pagamento.
      </p>
    );
  }

  return (
    <Card className="mx-auto w-full max-w-md">
      <CardHeader className="grid gap-3">
        <CardTitle className="flex items-center gap-2 text-base text-primary">
          <CreditCardIcon aria-hidden className="size-4" />
          Registrar Recebimento
        </CardTitle>
        <div className="flex justify-center">
          <StatusBadge tom={data.pago ? 'sucesso' : 'perigo'}>
            {data.pago ? 'Pago' : 'Não Pago'}
          </StatusBadge>
        </div>
      </CardHeader>
      <CardContent className="grid gap-4">
        <Resumo pagamento={data} />
        {data.recebimentos.length > 0 && (
          <ul className="grid gap-1 text-sm" aria-label="Recebimentos">
            {data.recebimentos.map((r) => (
              <li key={r.id} className="flex justify-between gap-2 text-muted-foreground">
                <span>
                  {formatarDataHora(r.recebidoEm)} · {r.formaPagamentoNome}
                </span>
                <span>{formatarMoeda(r.valor)}</span>
              </li>
            ))}
          </ul>
        )}
        {data.voucher.uso && (
          <VoucherUsado
            agendamentoId={agendamentoId}
            pagamento={data}
            podeEstornar={podeRegistrar}
          />
        )}
        {podeRegistrar && !data.pago && !cancelado && (
          <FormRecebimento agendamentoId={agendamentoId} pagamento={data} />
        )}
      </CardContent>
    </Card>
  );
}

function Resumo({ pagamento }: Readonly<{ pagamento: PagamentoAtendimento }>) {
  const linhas = [
    { rotulo: 'Valor da consulta', valor: pagamento.valorConsulta, classe: 'font-semibold' },
    { rotulo: 'Já recebido', valor: pagamento.recebido, classe: 'font-semibold text-emerald-600' },
    { rotulo: 'Saldo a receber', valor: pagamento.saldo, classe: 'font-semibold' },
  ];
  return (
    <dl className="grid gap-1 rounded-md border p-3 text-sm">
      {linhas.map(({ rotulo, valor, classe }) => (
        <div key={rotulo} className="flex justify-between gap-2">
          <dt className="text-muted-foreground">{rotulo}</dt>
          <dd className={classe}>{valor === null ? '-' : formatarMoeda(valor)}</dd>
        </div>
      ))}
    </dl>
  );
}

function FormRecebimento({
  agendamentoId,
  pagamento,
}: Readonly<{ agendamentoId: string; pagamento: PagamentoAtendimento }>) {
  const registrar = useRegistrarRecebimento(agendamentoId);
  // Sem saldo conhecido (consulta sem valor), o campo abre vazio e sem erro (#388).
  const valoresIniciais = {
    valor: pagamento.saldo ?? undefined,
    formaPagamentoId: '',
  } as unknown as RecebimentoFormulario;
  const form = useFormulario(recebimentoInputSchema, { defaultValues: valoresIniciais });
  const opcoes = pagamento.formasPagamento.map((f) => ({ valor: f.id, rotulo: f.label }));
  const formaId = useWatch({ control: form.control, name: 'formaPagamentoId' });
  const voucher = pagamento.voucher.formaId !== null && formaId === pagamento.voucher.formaId;

  return (
    <FormLayout
      id={ID_FORMULARIO}
      form={form}
      acoes={
        voucher ? (
          <AcaoVoucher agendamentoId={agendamentoId} pagamento={pagamento} />
        ) : (
          <FormAcoes form={form} formId={ID_FORMULARIO} rotuloEnviar="Registrar Pagamento" />
        )
      }
      onSubmit={async (valores) => {
        // Voucher não é recebimento: o botão próprio lança o crédito (sem caixa).
        if (!voucher) await registrar.mutateAsync(valores);
      }}
    >
      {!voucher && <FormField name="valor" label="Valor a Receber (R$)" tipo="moeda" obrigatorio />}
      <FormField
        name="formaPagamentoId"
        label="Forma de Pagamento"
        tipo="select"
        opcoes={opcoes}
        placeholder="Selecione"
        obrigatorio
        descricao={
          <>
            Cartão se lança pela <strong>Agenda</strong>: a conciliação precisa de bandeira, NSU e
            parcelas, que só existem no modal de recebimento de lá.
          </>
        }
      />
      {voucher && <ResumoVoucher pagamento={pagamento} />}
    </FormLayout>
  );
}

/** Saldo do contrato de permuta da profissional, ou o motivo de não poder lançar o voucher. */
function ResumoVoucher({ pagamento }: Readonly<{ pagamento: PagamentoAtendimento }>) {
  const { t } = useTranslation();
  const resumo = pagamento.voucher.resumo;
  let mensagem: string;
  if (!resumo) mensagem = t('voucherPermuta.semContrato');
  else if (resumo.saldo <= 0) mensagem = t('voucherPermuta.semSaldo');
  else mensagem = t('voucherPermuta.saldo', { saldo: resumo.saldo, total: resumo.total });
  return (
    <div className="grid gap-1 rounded-md border bg-muted/40 p-3 text-sm">
      <p className="flex items-center gap-2 font-medium text-primary">
        <TicketIcon aria-hidden className="size-4" />
        {t('voucherPermuta.titulo')}
      </p>
      <p className="text-muted-foreground">{t('voucherPermuta.descricao')}</p>
      <p role={resumo && resumo.saldo > 0 ? undefined : 'alert'}>
        {resumo && (
          <span className="text-muted-foreground">
            {t('voucherPermuta.contrato', { numero: resumo.contratoNumero })}:{' '}
          </span>
        )}
        {mensagem}
      </p>
      {resumo && resumo.saldo > 0 && (
        <p>
          {t('voucherPermuta.valor')}: <strong>{formatarMoeda(resumo.valorVoucher)}</strong>
        </p>
      )}
    </div>
  );
}

/** Botão "Lançar crédito do profissional": só com contrato de permuta e saldo. */
function AcaoVoucher({
  agendamentoId,
  pagamento,
}: Readonly<{ agendamentoId: string; pagamento: PagamentoAtendimento }>) {
  const { t } = useTranslation();
  const lancar = useLancarVoucher(agendamentoId);
  const disponivel = pagamento.voucher.resumo !== null && pagamento.voucher.resumo.saldo > 0;
  return (
    <div className="flex justify-end">
      <Button
        type="button"
        disabled={!disponivel || lancar.isPending}
        onClick={() => lancar.mutate()}
      >
        {lancar.isPending && <Loader2Icon aria-hidden className="animate-spin" />}
        {t('voucherPermuta.lancar')}
      </Button>
    </div>
  );
}

/** Atendimento pago com voucher: número, valor, contrato e o estorno (volta ao saldo). */
function VoucherUsado({
  agendamentoId,
  pagamento,
  podeEstornar,
}: Readonly<{ agendamentoId: string; pagamento: PagamentoAtendimento; podeEstornar: boolean }>) {
  const { t } = useTranslation();
  const [confirmando, setConfirmando] = useState(false);
  const estornar = useEstornarVoucher(agendamentoId);
  const uso = pagamento.voucher.uso;
  if (!uso) return null;
  const contrato = pagamento.voucher.resumo?.contratoNumero;
  return (
    <div className="grid gap-2 rounded-md border bg-muted/40 p-3 text-sm">
      <p className="flex items-center gap-2">
        <TicketIcon aria-hidden className="size-4 text-primary" />
        {t('voucherPermuta.pagoCom', {
          numero: uso.numero,
          valor: formatarMoeda(uso.valor),
          contrato: contrato ?? '-',
        })}
      </p>
      {podeEstornar && (
        <div className="flex justify-end">
          <Button type="button" variant="outline" onClick={() => setConfirmando(true)}>
            {t('voucherPermuta.estornar')}
          </Button>
        </div>
      )}
      <ConfirmDialog
        aberto={confirmando}
        onAbertoChange={setConfirmando}
        titulo={t('voucherPermuta.estornarTitulo', { numero: uso.numero })}
        descricao={t('voucherPermuta.estornarDescricao')}
        rotuloConfirmar={t('voucherPermuta.estornar')}
        onConfirmar={() => estornar.mutateAsync()}
      />
    </div>
  );
}

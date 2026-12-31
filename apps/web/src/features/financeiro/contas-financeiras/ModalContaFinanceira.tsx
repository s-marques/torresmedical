import type { ReactNode } from 'react';
import type { FieldValues, UseFormReturn } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { FormAcoes } from '@/components/shared/form/FormAcoes';
import { FormField } from '@/components/shared/form/FormField';
import { FormLayout } from '@/components/shared/form/FormLayout';
import type { OpcaoCampo } from '@/components/shared/form/tipos';
import { Modal } from '@/components/shared/Modal';
import { usePlanoContas } from '../plano-contas/use-plano-contas';

export interface ModalContaFinanceiraProps<TIn extends FieldValues, TOut> {
  titulo: string;
  editando: boolean;
  form: UseFormReturn<TIn, unknown, TOut>;
  formId: string;
  /** Devolver `false` mantém o modal aberto (ex.: o usuário ainda vai confirmar um alerta). */
  onSubmit: (valores: TOut) => Promise<unknown>;
  onFechar: () => void;
  /** Formas de pagamento oferecidas: as de pagar ou as de receber. */
  finalidade: 'pagar' | 'receber';
  opcoesStatus: readonly OpcaoCampo[];
  /** Campo da pessoa (fornecedor/funcionário ou cliente), logo abaixo da Descrição. */
  pessoa: ReactNode;
  /** Campos da tela logo após o Status (ex.: dados do recebimento em Contas a Receber). */
  aposStatus?: ReactNode;
  /** Separa os campos em "Lançamento", "Pagamento" e "Parcelamento e documento". */
  agrupar?: boolean;
  /** Campos que só existem com `agrupar`, no grupo de parcelamento e documento. */
  complemento?: ReactNode;
}

/** Modal "Nova/Editar Conta" de Contas a Pagar e Contas a Receber. */
export function ModalContaFinanceira<TIn extends FieldValues, TOut>({
  titulo,
  editando,
  form,
  formId,
  onSubmit,
  onFechar,
  finalidade,
  opcoesStatus,
  pessoa,
  aposStatus,
  agrupar = false,
  complemento,
}: Readonly<ModalContaFinanceiraProps<TIn, TOut>>) {
  const planoContas = usePlanoContas({ search: '' });
  const opcoesPlanoContas = (planoContas.data?.data ?? []).map((pc) => ({
    valor: pc.id,
    rotulo: `${pc.codigo} - ${pc.nome}`,
  }));

  return (
    <Modal
      aberto
      onAbertoChange={(aberto) => aberto || onFechar()}
      titulo={titulo}
      rodape={
        <FormAcoes
          form={form}
          formId={formId}
          rotuloEnviar={editando ? 'Salvar' : 'Cadastrar'}
          onCancelar={onFechar}
        />
      }
    >
      <FormLayout
        id={formId}
        form={form}
        acoes={null}
        colunas={2}
        onSubmit={async (valores) => {
          const resultado = await onSubmit(valores);
          if (resultado === false) return;
          onFechar();
        }}
      >
        <Grupos
          agrupar={agrupar}
          lancamento={
            <>
              <FormField name="descricao" label="Descrição" obrigatorio className="sm:col-span-2" />
              {pessoa}
              <FormField name="valor" label="Valor" tipo="moeda" obrigatorio />
              <FormField name="dataVencimento" label="Data de Vencimento" tipo="data" obrigatorio />
            </>
          }
          pagamento={
            <>
              <FormField
                name="formaPagamentoId"
                label="Forma de Pagamento"
                tipo="entidade"
                entidade="formas-pagamento"
                filtros={{ finalidade }}
                placeholder="Selecione"
              />
              <FormField
                name="planoContaId"
                label="Plano de Contas"
                tipo="select"
                opcoes={opcoesPlanoContas}
                placeholder="Selecione (opcional)"
              />
            </>
          }
          parcelamento={
            <>
              <FormField name="documento" label="Documento" />
              <FormField name="totalParcelas" label="Total Parcelas" tipo="numero" />
            </>
          }
          status={
            <>
              <FormField name="status" label="Status" tipo="select" opcoes={opcoesStatus} />
              {aposStatus}
            </>
          }
          complemento={complemento}
          observacoes={
            <FormField
              name="observacoes"
              label="Observações"
              tipo="textarea"
              className="sm:col-span-2"
            />
          }
        />
      </FormLayout>
    </Modal>
  );
}

interface GruposProps {
  agrupar: boolean;
  lancamento: ReactNode;
  pagamento: ReactNode;
  parcelamento: ReactNode;
  status: ReactNode;
  complemento: ReactNode;
  observacoes: ReactNode;
}

/** Sem agrupar, os campos saem em sequência, como em Contas a Receber e Receitas. */
function Grupos({
  agrupar,
  lancamento,
  pagamento,
  parcelamento,
  status,
  complemento,
  observacoes,
}: Readonly<GruposProps>) {
  const { t } = useTranslation();
  if (!agrupar) {
    return (
      <>
        {lancamento}
        {pagamento}
        {parcelamento}
        {status}
        {observacoes}
      </>
    );
  }
  return (
    <>
      <Grupo titulo={t('contasPagar.grupos.lancamento')}>{lancamento}</Grupo>
      <Grupo titulo={t('contasPagar.grupos.pagamento')}>
        {pagamento}
        {status}
      </Grupo>
      <Grupo titulo={t('contasPagar.grupos.parcelamento')}>
        {parcelamento}
        {complemento}
        {observacoes}
      </Grupo>
    </>
  );
}

function Grupo({ titulo, children }: Readonly<{ titulo: string; children: ReactNode }>) {
  return (
    <fieldset className="min-w-0 sm:col-span-2">
      <legend className="mb-3 w-full border-b pb-1 text-base font-semibold">{titulo}</legend>
      <div className="grid gap-4 sm:grid-cols-2">{children}</div>
    </fieldset>
  );
}

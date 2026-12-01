import {
  baixarContaReceberSchema,
  type BaixarContaReceberFormulario,
  type ContaReceber,
} from '@torres/shared';
import { useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { FormAcoes } from '@/components/shared/form/FormAcoes';
import { FormField } from '@/components/shared/form/FormField';
import { FormLayout } from '@/components/shared/form/FormLayout';
import { useFormulario } from '@/components/shared/form/use-formulario';
import { Modal } from '@/components/shared/Modal';
import { formatarMoeda } from '@/lib/forms/mascaras';
import { useOpcoesContasBancarias } from '../contas-bancarias/use-contas-bancarias';
import { useBaixarContaReceber } from './use-contas-receber';

const ID_FORMULARIO = 'form-baixar-conta-receber';

export interface ModalBaixaContaReceberProps {
  conta: ContaReceber;
  onFechar: () => void;
}

/** Quanto a baixa abate do título: recebido sem os juros, mais o desconto. */
function AbateDoTitulo() {
  const { t } = useTranslation();
  const [recebido, juros, desconto] = useWatch<BaixarContaReceberFormulario>({
    name: ['valorRecebido', 'juros', 'desconto'],
  });
  const abate = (Number(recebido) || 0) - (Number(juros) || 0) + (Number(desconto) || 0);
  return (
    <p className="text-sm text-muted-foreground sm:col-span-2">
      {t('contasReceber.baixa.abate', { valor: formatarMoeda(abate) })}
    </p>
  );
}

/**
 * Modal "Baixar Conta a Receber": registra um recebimento, total ou parcial. O valor sugerido é o
 * saldo em aberto; menos que isso deixa a conta Parcial, e a soma das baixas no total leva a Pago.
 */
export function ModalBaixaContaReceber({ conta, onFechar }: Readonly<ModalBaixaContaReceberProps>) {
  const { t } = useTranslation();
  const baixar = useBaixarContaReceber(conta.id);
  const opcoesContas = useOpcoesContasBancarias();
  const saldo = Number(conta.saldo);
  const form = useFormulario(baixarContaReceberSchema, {
    defaultValues: {
      dataRecebimento: new Date().toISOString().slice(0, 10),
      valorRecebido: saldo,
      juros: 0,
      desconto: 0,
      formaPagamentoId: null,
      contaBancariaId: null,
      documento: '',
      observacoes: '',
    },
  });

  return (
    <Modal
      aberto
      onAbertoChange={(aberto) => aberto || onFechar()}
      titulo={t('contasReceber.baixa.titulo')}
      rodape={
        <FormAcoes
          form={form}
          formId={ID_FORMULARIO}
          rotuloEnviar={t('contasReceber.baixa.confirmar')}
          onCancelar={onFechar}
        />
      }
    >
      <p className="mb-4 text-sm text-muted-foreground">
        {t('contasReceber.baixa.descricao', { descricao: conta.descricao })}{' '}
        <strong className="text-foreground">
          {t('contasReceber.baixa.saldoEmAberto', { saldo: formatarMoeda(saldo) })}
        </strong>
      </p>
      <FormLayout
        id={ID_FORMULARIO}
        form={form}
        acoes={null}
        colunas={2}
        onSubmit={async (valores) => {
          await baixar.mutateAsync(valores);
          onFechar();
        }}
      >
        <FormField
          name="dataRecebimento"
          label={t('contasReceber.baixa.dataRecebimento')}
          tipo="data"
          obrigatorio
        />
        <FormField
          name="valorRecebido"
          label={t('contasReceber.baixa.valorRecebido')}
          tipo="moeda"
          obrigatorio
          descricao={t('contasReceber.baixa.valorAjuda')}
        />
        <FormField
          name="juros"
          label={t('contasReceber.baixa.juros')}
          tipo="moeda"
          descricao={t('contasReceber.baixa.jurosAjuda')}
        />
        <FormField
          name="desconto"
          label={t('contasReceber.baixa.desconto')}
          tipo="moeda"
          descricao={t('contasReceber.baixa.descontoAjuda')}
        />
        <AbateDoTitulo />
        <FormField
          name="formaPagamentoId"
          label={t('contasReceber.baixa.formaPagamento')}
          tipo="entidade"
          entidade="formas-pagamento"
          filtros={{ finalidade: 'receber' }}
          placeholder={t('contasReceber.baixa.selecione')}
        />
        <FormField
          name="contaBancariaId"
          label={t('contasReceber.baixa.contaBancaria')}
          tipo="select"
          opcoes={opcoesContas}
          placeholder={t('contasReceber.baixa.selecione')}
        />
        <FormField
          name="documento"
          label={t('contasReceber.baixa.documento')}
          className="sm:col-span-2"
        />
        <FormField
          name="observacoes"
          label={t('contasReceber.baixa.observacoes')}
          tipo="textarea"
          className="sm:col-span-2"
        />
      </FormLayout>
    </Modal>
  );
}

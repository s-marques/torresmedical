import {
  aplicarReajusteContratoSchema,
  CONTRATO_INDICE_REAJUSTE_ROTULOS,
  CONTRATO_INDICES_REAJUSTE,
  calcularValorReajustado,
  type AplicarReajusteContratoFormulario,
  type ContratoSala,
} from '@torres/shared';
import { Loader2Icon, TrendingUpIcon } from 'lucide-react';
import { useFormContext, useFormState, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { FormField } from '@/components/shared/form/FormField';
import { FormLayout } from '@/components/shared/form/FormLayout';
import { useFormulario } from '@/components/shared/form/use-formulario';
import { Modal } from '@/components/shared/Modal';
import { Button } from '@/components/ui/button';
import { formatarMoeda } from '@/lib/forms/mascaras';
import { cn } from '@/lib/utils';
import { useAplicarReajuste } from './use-reajustes-contrato';

const ID_FORMULARIO = 'form-reajuste-contrato';

const OPCOES_INDICE = CONTRATO_INDICES_REAJUSTE.map((valor) => ({
  valor,
  rotulo: CONTRATO_INDICE_REAJUSTE_ROTULOS[valor],
}));

export interface ModalReajusteContratoProps {
  contrato: ContratoSala;
  onFechar: () => void;
}

/** Mostra o valor que o percentual digitado resulta, antes de confirmar. */
function NovoValor({ contrato }: Readonly<{ contrato: ContratoSala }>) {
  const { t } = useTranslation();
  const { control } = useFormContext<AplicarReajusteContratoFormulario>();
  const percentual = useWatch({ control, name: 'percentual' });
  if (typeof percentual !== 'number' || !Number.isFinite(percentual)) return null;
  return (
    <p className="text-sm sm:col-span-2" aria-live="polite">
      {t('contratoReajuste.modal.novoValor', {
        valor: formatarMoeda(calcularValorReajustado(contrato.valorUnitario, percentual)),
      })}
    </p>
  );
}

/**
 * "Aplicar reajuste" (issue #168): percentual informado pelo usuário, índice de referência e
 * vigência. O histórico de valores do contrato guarda cada reajuste.
 */
export function ModalReajusteContrato({
  contrato,
  onFechar,
}: Readonly<ModalReajusteContratoProps>) {
  const { t } = useTranslation();
  const aplicar = useAplicarReajuste(contrato.id);
  const form = useFormulario<
    AplicarReajusteContratoFormulario,
    ReturnType<typeof aplicarReajusteContratoSchema.parse>
  >(aplicarReajusteContratoSchema, {
    defaultValues: {
      percentual: undefined,
      indice: contrato.indiceReajuste === 'NENHUM' ? 'LIVRE_NEGOCIACAO' : contrato.indiceReajuste,
      vigenciaEm: contrato.proximoReajusteEm ?? '',
      observacao: '',
    },
  });
  const { isSubmitting } = useFormState({ control: form.control });

  return (
    <Modal
      aberto
      onAbertoChange={(aberto) => aberto || onFechar()}
      titulo={t('contratoReajuste.modal.titulo')}
      tamanho="md"
      rodape={
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="outline" onClick={onFechar}>
            {t('comum.cancelar')}
          </Button>
          <Button
            type="submit"
            form={ID_FORMULARIO}
            aria-disabled={isSubmitting}
            className={cn(isSubmitting && 'opacity-50')}
            onClick={(evento) => isSubmitting && evento.preventDefault()}
          >
            {isSubmitting ? (
              <Loader2Icon aria-hidden className="animate-spin" />
            ) : (
              <TrendingUpIcon aria-hidden />
            )}
            {t('contratoReajuste.modal.confirmar')}
          </Button>
        </div>
      }
    >
      <p className="mb-1 text-sm text-muted-foreground">
        {t('contratoReajuste.modal.contrato', {
          sala: contrato.salaNome,
          locatario: contrato.locatarioNome,
        })}
      </p>
      <p className="mb-4 text-sm text-muted-foreground">
        {t('contratoReajuste.modal.valorAtual', { valor: formatarMoeda(contrato.valorUnitario) })}
      </p>
      <FormLayout
        id={ID_FORMULARIO}
        form={form}
        acoes={null}
        onSubmit={async (valores) => {
          await aplicar.mutateAsync(valores);
          onFechar();
        }}
        colunas={2}
      >
        <FormField
          name="percentual"
          label={t('contratoReajuste.modal.percentual')}
          tipo="numero"
          obrigatorio
        />
        <FormField
          name="indice"
          label={t('contratoReajuste.modal.indice')}
          tipo="select"
          opcoes={OPCOES_INDICE}
          obrigatorio
        />
        <FormField
          name="vigenciaEm"
          label={t('contratoReajuste.modal.vigencia')}
          tipo="data"
          obrigatorio
        />
        <NovoValor contrato={contrato} />
        <FormField
          name="observacao"
          label={t('contratoReajuste.modal.observacao')}
          tipo="textarea"
          className="sm:col-span-2"
        />
        <p className="text-xs text-muted-foreground sm:col-span-2">
          {t('contratoReajuste.modal.aviso')}
        </p>
      </FormLayout>
    </Modal>
  );
}

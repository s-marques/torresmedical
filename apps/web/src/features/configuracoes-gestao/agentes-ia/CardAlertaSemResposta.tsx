import {
  ATENDIMENTO_HUMANO_MINUTOS_MAX,
  ATENDIMENTO_HUMANO_MINUTOS_MIN,
  atendimentoHumanoConfigInputSchema,
  type AtendimentoHumanoConfig,
  type AtendimentoHumanoConfigInput,
} from '@torres/shared';
import { BellRingIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { FormField } from '@/components/shared/form/FormField';
import { FormLayout } from '@/components/shared/form/FormLayout';
import { useFormulario } from '@/components/shared/form/use-formulario';
import { SePermitido } from '@/components/shared/SePermitido';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import {
  useConfiguracaoAtendimentoHumano,
  useSalvarAtendimentoHumano,
} from './use-atendimento-humano';

function Formulario({ config }: Readonly<{ config: AtendimentoHumanoConfig }>) {
  const { t } = useTranslation();
  const salvar = useSalvarAtendimentoHumano();
  const form = useFormulario<{ minutosSemResposta: number | null }, AtendimentoHumanoConfigInput>(
    atendimentoHumanoConfigInputSchema,
    { defaultValues: { minutosSemResposta: config.minutosSemResposta } },
  );
  return (
    <FormLayout
      form={form}
      className="sm:max-w-xs"
      acoes={
        <SePermitido permissao="configuracoes-gestao.agentes-ia.editar">
          <div>
            <Button type="submit" disabled={form.formState.isSubmitting}>
              {t('comum.salvar')}
            </Button>
          </div>
        </SePermitido>
      }
      onSubmit={(valores) => salvar.mutateAsync(valores)}
    >
      <FormField
        name="minutosSemResposta"
        label={t('whatsappTransferencia.config.campo')}
        tipo="numero"
        descricao={t('whatsappTransferencia.config.ajuda', {
          min: ATENDIMENTO_HUMANO_MINUTOS_MIN,
          max: ATENDIMENTO_HUMANO_MINUTOS_MAX,
        })}
        obrigatorio
      />
    </FormLayout>
  );
}

/** Limite do alerta "Conversa sem resposta" da recepção (issue #176). */
export function CardAlertaSemResposta() {
  const { t } = useTranslation();
  const config = useConfiguracaoAtendimentoHumano();
  return (
    <section
      aria-label={t('whatsappTransferencia.config.titulo')}
      className="grid gap-3 rounded-xl border bg-card p-4 text-card-foreground shadow-xs"
    >
      <div className="grid gap-1">
        <h2 className="flex items-center gap-2 text-base font-medium">
          <BellRingIcon aria-hidden className="size-4 text-muted-foreground" />
          {t('whatsappTransferencia.config.titulo')}
        </h2>
        <p className="text-sm text-muted-foreground">
          {t('whatsappTransferencia.config.descricao')}
        </p>
      </div>
      {config.isPending && <Skeleton className="h-16 sm:max-w-xs" />}
      {config.isError && (
        <p role="alert" className="text-sm text-destructive">
          {t('whatsappTransferencia.config.erro')}
        </p>
      )}
      {config.data && <Formulario config={config.data} />}
    </section>
  );
}

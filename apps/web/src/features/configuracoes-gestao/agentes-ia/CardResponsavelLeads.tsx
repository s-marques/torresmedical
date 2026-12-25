import {
  responsavelLeadsInputSchema,
  responsavelLeadsSchema,
  type ResponsavelLeads,
  type ResponsavelLeadsInput,
} from '@torres/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { UserRoundIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { FormField } from '@/components/shared/form/FormField';
import { FormLayout } from '@/components/shared/form/FormLayout';
import { useFormulario } from '@/components/shared/form/use-formulario';
import { SePermitido } from '@/components/shared/SePermitido';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { apiFetch } from '@/lib/api/client';
import { META_FORMULARIO } from '@/lib/api/query-client';

const URL_RESPONSAVEL_LEADS = '/api/comercial-atendimento/atendimento-humano/leads';
const CHAVE = ['atendimento-humano', 'leads'] as const;

function Formulario({ config }: Readonly<{ config: ResponsavelLeads }>) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const salvar = useMutation({
    mutationFn: (dados: ResponsavelLeadsInput) =>
      apiFetch(URL_RESPONSAVEL_LEADS, {
        method: 'PUT',
        body: dados,
        schema: responsavelLeadsSchema,
      }),
    meta: META_FORMULARIO,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: CHAVE });
      toast.success(t('leadsIa.salvo'));
    },
  });
  const form = useFormulario(responsavelLeadsInputSchema, {
    defaultValues: { responsavelId: config.responsavelId ?? '' },
  });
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
        name="responsavelId"
        label={t('leadsIa.campo')}
        tipo="select"
        placeholder={t('leadsIa.nenhum')}
        opcoes={config.responsaveis.map((r) => ({ valor: r.id, rotulo: r.nome }))}
      />
    </FormLayout>
  );
}

/** Responsável pela próxima ação dos leads criados pela IA (#407). */
export function CardResponsavelLeads() {
  const { t } = useTranslation();
  const config = useQuery({
    queryKey: CHAVE,
    queryFn: ({ signal }) =>
      apiFetch(URL_RESPONSAVEL_LEADS, { schema: responsavelLeadsSchema, signal }),
  });
  return (
    <section
      aria-label={t('leadsIa.titulo')}
      className="grid gap-3 rounded-xl border bg-card p-4 text-card-foreground shadow-xs"
    >
      <div className="grid gap-1">
        <h2 className="flex items-center gap-2 text-base font-medium">
          <UserRoundIcon aria-hidden className="size-4 text-muted-foreground" />
          {t('leadsIa.titulo')}
        </h2>
        <p className="text-sm text-muted-foreground">{t('leadsIa.descricao')}</p>
      </div>
      {config.isPending && <Skeleton className="h-16 sm:max-w-xs" />}
      {config.isError && (
        <p role="alert" className="text-sm text-destructive">
          {t('leadsIa.erro')}
        </p>
      )}
      {config.data && <Formulario config={config.data} />}
    </section>
  );
}

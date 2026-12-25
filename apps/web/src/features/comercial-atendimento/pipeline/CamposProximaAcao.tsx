import { ATIVIDADE_TIPO_ROTULO, ATIVIDADE_TIPOS, type Responsavel } from '@torres/shared';
import { useEffect, useRef } from 'react';
import { useFormContext, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { FormField } from '@/components/shared/form/FormField';

/**
 * Bloco "Próxima ação" do negócio aberto (requisito R §23, #407). O responsável acompanha o do
 * negócio enquanto não for trocado.
 */
export function CamposProximaAcao({
  responsaveis,
}: Readonly<{ responsaveis: readonly Responsavel[] }>) {
  const { t } = useTranslation();
  const { control, getValues, setValue } = useFormContext();
  const doNegocio = (useWatch({ control, name: 'responsavelId' }) as string | null) ?? '';
  const anterior = useRef('');
  useEffect(() => {
    const atual = (getValues('proximaAcao.responsavelId') as string | undefined) ?? '';
    if (atual === anterior.current) setValue('proximaAcao.responsavelId', doNegocio);
    anterior.current = doNegocio;
  }, [doNegocio, getValues, setValue]);

  return (
    <fieldset className="grid gap-4 rounded-lg border p-3">
      <legend className="px-1 text-sm font-semibold">{t('proximaAcao.titulo')}</legend>
      <div className="grid gap-4 sm:grid-cols-[12rem_1fr]">
        <FormField
          name="proximaAcao.tipo"
          label={t('proximaAcao.tipo')}
          tipo="select"
          opcoes={ATIVIDADE_TIPOS.map((tipo) => ({
            valor: tipo,
            rotulo: ATIVIDADE_TIPO_ROTULO[tipo],
          }))}
        />
        <FormField
          name="proximaAcao.titulo"
          label={t('proximaAcao.acao')}
          placeholder={t('proximaAcao.exemplo')}
          obrigatorio
        />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField name="proximaAcao.data" label={t('proximaAcao.data')} tipo="data" obrigatorio />
        <FormField name="proximaAcao.hora" label={t('proximaAcao.hora')} tipo="hora" obrigatorio />
      </div>
      <FormField
        name="proximaAcao.responsavelId"
        label={t('proximaAcao.responsavel')}
        tipo="select"
        placeholder={t('proximaAcao.selecione')}
        opcoes={responsaveis.map((r) => ({ valor: r.id, rotulo: r.nome }))}
        obrigatorio
      />
    </fieldset>
  );
}

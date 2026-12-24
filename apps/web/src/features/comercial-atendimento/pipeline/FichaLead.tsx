import { useQuery } from '@tanstack/react-query';
import {
  LEAD_DIAS,
  LEAD_INTERESSES,
  LEAD_PERIODOS,
  regrasFichaLeadSchema,
  type Negocio,
} from '@torres/shared';
import { useFormContext, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { FormField } from '@/components/shared/form/FormField';
import { apiFetch } from '@/lib/api/client';
import { formatarMascara } from '@/lib/forms/mascaras';

export interface FichaLeadProps {
  /** URL da tela (Negócios ou Pipeline), para as regras das origens. */
  url: string;
  negocio?: Negocio;
}

/** Ficha do lead médico (requisito R §22): o mesmo bloco nas telas Negócios e Pipeline. */
export function FichaLead({ url, negocio }: Readonly<FichaLeadProps>) {
  const { t } = useTranslation();
  const { control } = useFormContext();
  const [contatoTipo, contatoId, origemId] = useWatch({
    control,
    name: ['contatoTipo', 'contatoId', 'origemClienteId'],
  }) as (string | null | undefined)[];
  const regras = useQuery({
    queryKey: [url, 'regras-ficha'],
    queryFn: ({ signal }) =>
      apiFetch(`${url}/regras-ficha`, { schema: regrasFichaLeadSchema, signal }),
  }).data;

  const indicacao = Boolean(origemId) && origemId === regras?.origemIndicacaoId;
  const prospeccao = Boolean(origemId) && origemId === regras?.origemProspeccaoId;
  const doCadastro = contatoTipo === 'PROFISSIONAL' && Boolean(contatoId);
  // Os dados do cadastro só são conhecidos para o profissional já gravado no negócio.
  const cadastro = negocio?.contatoId === contatoId ? negocio : undefined;

  return (
    <fieldset className="grid gap-4 rounded-lg border p-3">
      <legend className="px-1 text-sm font-semibold">{t('fichaLead.titulo')}</legend>
      <FormField name="leadNome" label={t('fichaLead.leadNome')} />
      {doCadastro ? (
        <p className="text-sm text-muted-foreground">
          {t('fichaLead.doCadastro')}
          {cadastro && (
            <span className="block text-foreground">
              {t('fichaLead.especialidade')}: {cadastro.especialidade ?? '-'} ·{' '}
              {t('fichaLead.telefone')}:{' '}
              {cadastro.telefone ? formatarMascara('telefone', cadastro.telefone) : '-'}
            </span>
          )}
        </p>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField
            name="especialidadeId"
            label={t('fichaLead.especialidade')}
            tipo="entidade"
            entidade="especialidades"
            placeholder={t('fichaLead.naoInformado')}
          />
          <FormField name="telefone" label={t('fichaLead.telefone')} tipo="telefone" />
        </div>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField name="cidade" label={t('fichaLead.cidade')} />
        <FormField name="instagram" label={t('fichaLead.instagram')} />
      </div>
      <FormField name="ondeAtende" label={t('fichaLead.ondeAtende')} />
      <FormField name="necessidade" label={t('fichaLead.necessidade')} tipo="textarea" />
      <FormField name="frequencia" label={t('fichaLead.frequencia')} />
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField
          name="dias"
          label={t('fichaLead.dias')}
          tipo="multipla"
          opcoes={LEAD_DIAS.map((d) => ({ valor: d, rotulo: t(`fichaLead.dia.${d}`) }))}
        />
        <FormField
          name="periodos"
          label={t('fichaLead.periodos')}
          tipo="multipla"
          opcoes={LEAD_PERIODOS.map((p) => ({ valor: p, rotulo: t(`fichaLead.periodo.${p}`) }))}
        />
      </div>
      <FormField name="objecao" label={t('fichaLead.objecao')} tipo="textarea" />
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField
          name="interesse"
          label={t('fichaLead.interesse')}
          tipo="select"
          placeholder={t('fichaLead.naoInformado')}
          opcoes={LEAD_INTERESSES.map((i) => ({
            valor: i,
            rotulo: t(`fichaLead.nivel.${i}`),
          }))}
        />
        <FormField
          name="indicadoPor"
          label={t('fichaLead.indicadoPor')}
          placeholder={t('fichaLead.quemIndicou')}
          obrigatorio={indicacao}
        />
      </div>
      {prospeccao && (
        <FormField
          name="dataVisita"
          label={t('fichaLead.dataVisita')}
          tipo="data"
          descricao={t('fichaLead.dataVisitaAjuda')}
        />
      )}
    </fieldset>
  );
}

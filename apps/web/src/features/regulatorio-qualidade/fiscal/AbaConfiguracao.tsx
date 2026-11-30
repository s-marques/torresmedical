import {
  AMBIENTES_FISCAIS,
  configuracaoFiscalInputSchema,
  REGIMES_TRIBUTARIOS,
  type ConfiguracaoFiscal,
  type ConfiguracaoFiscalFormInput,
} from '@torres/shared';
import { SettingsIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { FormField } from '@/components/shared/form/FormField';
import { FormLayout } from '@/components/shared/form/FormLayout';
import { useFormulario } from '@/components/shared/form/use-formulario';
import { usePermissao } from '@/lib/auth/use-sessao';
import { useConfiguracaoFiscal, useSalvarConfiguracaoFiscal } from './use-fiscal';

function valoresIniciais(c: ConfiguracaoFiscal): ConfiguracaoFiscalFormInput {
  return {
    ambiente: c.ambiente,
    regimeTributario: c.regimeTributario,
    inscricaoEstadual: c.inscricaoEstadual ?? '',
    inscricaoMunicipal: c.inscricaoMunicipal ?? '',
    codigoMunicipioIbge: c.codigoMunicipioIbge ?? '',
    cnaePrincipal: c.cnaePrincipal ?? '',
    serieNfe: c.serieNfe,
    proximoNumeroNfe: c.proximoNumeroNfe,
    serieNfse: c.serieNfse,
    proximoNumeroNfse: c.proximoNumeroNfse,
    cscId: c.cscId ?? '',
    // O CSC Token nunca volta da API: vazio mantém o atual.
    cscToken: '',
  };
}

function FormularioConfiguracao({ configuracao }: Readonly<{ configuracao: ConfiguracaoFiscal }>) {
  const { t } = useTranslation();
  const salvar = useSalvarConfiguracaoFiscal();
  const podeEditar = usePermissao('regulatorio-qualidade.fiscal.editar');
  const form = useFormulario(configuracaoFiscalInputSchema, {
    defaultValues: valoresIniciais(configuracao),
  });
  const c = (chave: string) => t(`fiscal.configuracao.campos.${chave}`);

  return (
    <FormLayout
      form={form}
      colunas={2}
      rotuloEnviar={t('fiscal.configuracao.salvar')}
      acoes={podeEditar ? undefined : null}
      onSubmit={(valores) => salvar.mutateAsync(valores)}
    >
      <FormField
        name="ambiente"
        label={c('ambiente')}
        tipo="select"
        disabled={!podeEditar}
        opcoes={AMBIENTES_FISCAIS.map((valor) => ({
          valor,
          rotulo: t(`fiscal.configuracao.ambientes.${valor}`),
        }))}
      />
      <FormField
        name="regimeTributario"
        label={c('regimeTributario')}
        tipo="select"
        disabled={!podeEditar}
        opcoes={REGIMES_TRIBUTARIOS.map((valor) => ({
          valor,
          rotulo: t(`fiscal.configuracao.regimes.${valor}`),
        }))}
      />
      <FormField name="inscricaoEstadual" label={c('inscricaoEstadual')} disabled={!podeEditar} />
      <FormField name="inscricaoMunicipal" label={c('inscricaoMunicipal')} disabled={!podeEditar} />
      <FormField
        name="codigoMunicipioIbge"
        label={c('codigoMunicipioIbge')}
        placeholder="Ex: 3550308"
        disabled={!podeEditar}
      />
      <FormField
        name="cnaePrincipal"
        label={c('cnaePrincipal')}
        placeholder="Ex: 8630503"
        disabled={!podeEditar}
      />
      <FormField name="serieNfe" label={c('serieNfe')} tipo="numero" disabled={!podeEditar} />
      <FormField
        name="proximoNumeroNfe"
        label={c('proximoNumeroNfe')}
        tipo="numero"
        disabled={!podeEditar}
      />
      <FormField name="serieNfse" label={c('serieNfse')} tipo="numero" disabled={!podeEditar} />
      <FormField
        name="proximoNumeroNfse"
        label={c('proximoNumeroNfse')}
        tipo="numero"
        disabled={!podeEditar}
      />
      <FormField name="cscId" label={c('cscId')} disabled={!podeEditar} />
      <FormField
        name="cscToken"
        label={c('cscToken')}
        tipo="senha"
        disabled={!podeEditar}
        placeholder={
          configuracao.cscTokenDefinido ? t('fiscal.configuracao.tokenDefinido') : undefined
        }
        descricao={configuracao.cscTokenDefinido ? t('fiscal.configuracao.tokenAjuda') : undefined}
      />
    </FormLayout>
  );
}

/** Aba "Configuração": configuração fiscal da empresa (ambiente, regime, séries, CSC). */
export function AbaConfiguracao() {
  const { t } = useTranslation();
  const configuracao = useConfiguracaoFiscal();

  return (
    <div className="grid gap-6 rounded-lg border p-6">
      <h2 className="flex items-center gap-2 text-lg font-semibold">
        <SettingsIcon aria-hidden className="size-5" />
        {t('fiscal.configuracao.titulo')}
      </h2>
      {configuracao.isError && (
        <p className="text-sm text-destructive" role="alert">
          {t('fiscal.configuracao.erroCarregar')}
        </p>
      )}
      {configuracao.data && (
        <FormularioConfiguracao
          key={configuracao.data.updatedAt ?? 'novo'}
          configuracao={configuracao.data}
        />
      )}
    </div>
  );
}

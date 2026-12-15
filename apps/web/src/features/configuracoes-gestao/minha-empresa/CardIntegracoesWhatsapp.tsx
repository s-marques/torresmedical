import {
  ROTULO_PROVEDOR_WHATSAPP,
  salvarIntegracaoWhatsappSchema,
  type IntegracaoWhatsapp,
  type TesteConexaoWhatsapp,
} from '@torres/shared';
import { Loader2Icon, MessageCircleIcon, PlugZapIcon, Trash2Icon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ConfirmDialog } from '@/components/shared/ConfirmDialog';
import { FormField } from '@/components/shared/form/FormField';
import { FormLayout } from '@/components/shared/form/FormLayout';
import { useFormulario } from '@/components/shared/form/use-formulario';
import { StatusBadge } from '@/components/shared/StatusBadge';
import { Button } from '@/components/ui/button';
import {
  useIntegracoesWhatsapp,
  useRemoverIntegracaoWhatsapp,
  useSalvarIntegracaoWhatsapp,
  useTestarIntegracaoWhatsapp,
} from './use-integracoes-whatsapp';

const PLACEHOLDER_URL = {
  DINASTI_API: 'http://dinastiapi:8080',
  EVOLUTION_GO: 'http://evolution-go:8080',
} as const;

/**
 * Card "WhatsApp" da aba Integrações (issue #374): URL do servidor e token de cada gateway
 * (DinastiAPI e Evolution Go). O provedor de cada número é escolhido no canal (Agentes IA).
 */
export function CardIntegracoesWhatsapp() {
  const { t } = useTranslation();
  const integracoes = useIntegracoesWhatsapp(true);

  return (
    <div className="grid gap-4 rounded-lg border p-6">
      <div>
        <h2 className="flex items-center gap-2 text-lg font-semibold">
          <MessageCircleIcon aria-hidden className="size-5" />
          {t('minhaEmpresa.integracoes.whatsapp.titulo')}
        </h2>
        <p className="text-sm text-muted-foreground">
          {t('minhaEmpresa.integracoes.whatsapp.descricao')}
        </p>
      </div>
      {integracoes.isError && (
        <p className="text-sm text-destructive" role="alert">
          {t('minhaEmpresa.integracoes.whatsapp.erroCarregar')}
        </p>
      )}
      <div className="grid gap-4 lg:grid-cols-2">
        {integracoes.data?.map((integracao) => (
          <Provedor key={integracao.provedor} integracao={integracao} />
        ))}
      </div>
    </div>
  );
}

function Provedor({ integracao }: Readonly<{ integracao: IntegracaoWhatsapp }>) {
  const { t } = useTranslation();
  const { provedor } = integracao;
  const salvar = useSalvarIntegracaoWhatsapp(provedor);
  const remover = useRemoverIntegracaoWhatsapp(provedor);
  const testar = useTestarIntegracaoWhatsapp(provedor);
  const [removendo, setRemovendo] = useState(false);
  const form = useFormulario(salvarIntegracaoWhatsappSchema, {
    defaultValues: { baseUrl: integracao.baseUrl ?? '', token: '' },
  });
  const { reset } = form;
  const { reset: limparTeste } = testar;

  // Depois de salvar ou remover: o token volta a ficar em branco ("mantém o atual").
  useEffect(() => {
    reset({ baseUrl: integracao.baseUrl ?? '', token: '' });
    limparTeste();
  }, [integracao.baseUrl, integracao.updatedAt, reset, limparTeste]);

  const nome = ROTULO_PROVEDOR_WHATSAPP[provedor];
  const chave = `minhaEmpresa.integracoes.whatsapp.${provedor}` as const;

  return (
    <section aria-label={nome} className="grid content-start gap-4 rounded-md border p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold">{nome}</h3>
        <StatusBadge tom={integracao.configurado ? 'sucesso' : 'neutro'}>
          {t(
            integracao.configurado
              ? 'minhaEmpresa.integracoes.whatsapp.configurado'
              : 'minhaEmpresa.integracoes.whatsapp.naoConfigurado',
          )}
        </StatusBadge>
      </div>
      <FormLayout
        form={form}
        rotuloEnviar={t('comum.salvar')}
        onSubmit={(valores) => salvar.mutateAsync(valores)}
      >
        <FormField
          name="baseUrl"
          label={t('minhaEmpresa.integracoes.whatsapp.baseUrl')}
          obrigatorio
          placeholder={PLACEHOLDER_URL[provedor]}
          descricao={t('minhaEmpresa.integracoes.whatsapp.baseUrlDica')}
        />
        <FormField
          name="token"
          label={t(`${chave}.token`)}
          tipo="segredo"
          obrigatorio={!integracao.tokenDefinido}
          placeholder={integracao.tokenFinal ? `••••${integracao.tokenFinal}` : undefined}
          descricao={
            integracao.tokenDefinido
              ? t('minhaEmpresa.integracoes.whatsapp.tokenManter')
              : t(`${chave}.tokenDica`)
          }
        />
      </FormLayout>
      {integracao.configurado && (
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={testar.isPending}
            onClick={() => testar.mutate()}
          >
            {testar.isPending ? (
              <Loader2Icon aria-hidden className="animate-spin" />
            ) : (
              <PlugZapIcon aria-hidden />
            )}
            {t('minhaEmpresa.integracoes.whatsapp.testar')}
          </Button>
          <Button
            type="button"
            variant="ghost"
            className="text-destructive hover:text-destructive"
            onClick={() => setRemovendo(true)}
          >
            <Trash2Icon aria-hidden />
            {t('minhaEmpresa.integracoes.whatsapp.remover')}
          </Button>
        </div>
      )}
      {testar.data && <ResultadoTeste teste={testar.data} />}
      <ConfirmDialog
        aberto={removendo}
        onAbertoChange={setRemovendo}
        titulo={t('minhaEmpresa.integracoes.whatsapp.removerTitulo', { provedor: nome })}
        descricao={t('minhaEmpresa.integracoes.whatsapp.removerDescricao')}
        rotuloConfirmar={t('minhaEmpresa.integracoes.whatsapp.remover')}
        onConfirmar={() => remover.mutateAsync()}
      />
    </section>
  );
}

function ResultadoTeste({ teste }: Readonly<{ teste: TesteConexaoWhatsapp }>) {
  const { t } = useTranslation();
  return (
    <p
      role="status"
      className={
        teste.ok ? 'text-sm text-emerald-700 dark:text-emerald-300' : 'text-sm text-destructive'
      }
    >
      {t(`minhaEmpresa.integracoes.whatsapp.resultado.${teste.resultado}`, {
        status: teste.httpStatus ?? '',
      })}
    </p>
  );
}

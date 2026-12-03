import {
  formatarTelefoneWhatsapp,
  ROTULO_MOTIVO_TRANSFERENCIA,
  type IaMonitoramentoQuery,
} from '@torres/shared';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import { EmptyState } from '@/components/shared/EmptyState';
import { FormField } from '@/components/shared/form/FormField';
import { FormLayout } from '@/components/shared/form/FormLayout';
import { useFormulario } from '@/components/shared/form/use-formulario';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { formatoNumero } from '@/lib/i18n';
import { useCanaisWhatsapp } from '../agentes-ia/use-canais-whatsapp';
import { formatarDuracao } from './formatar-duracao';
import { useIaMonitoramento } from './use-monitoramento-ia';

const filtrosSchema = z.object({ de: z.string(), ate: z.string(), canalId: z.string() });
type Filtros = z.infer<typeof filtrosSchema>;

function dia(deslocamentoDias: number): string {
  const data = new Date();
  data.setDate(data.getDate() + deslocamentoDias);
  const mes = String(data.getMonth() + 1).padStart(2, '0');
  return `${data.getFullYear()}-${mes}-${String(data.getDate()).padStart(2, '0')}`;
}

function Indicador({ rotulo, valor }: Readonly<{ rotulo: string; valor: string }>) {
  return (
    <div className="rounded-xl border bg-card p-4 shadow-xs">
      <dt className="text-sm text-muted-foreground">{rotulo}</dt>
      <dd className="mt-1 text-2xl font-semibold tabular-nums">{valor}</dd>
    </div>
  );
}

/**
 * Monitoramento da IA (seção da tela Agentes IA, issue #177): indicadores do primeiro
 * atendimento por número e período, e os números de LGPD do atendimento automatizado (aviso,
 * consentimento e opt-out). A trilha de cada opt-out e consentimento fica na tela Auditoria.
 */
export function PainelMonitoramentoIa() {
  const { t } = useTranslation();
  const canais = useCanaisWhatsapp();
  const form = useFormulario<Filtros, Filtros>(filtrosSchema, {
    mode: 'onChange',
    defaultValues: { de: dia(-29), ate: dia(0), canalId: '' },
  });
  const [filtros, setFiltros] = useState<Filtros>({ de: dia(-29), ate: dia(0), canalId: '' });

  useEffect(() => {
    const assinatura = form.watch((valores) =>
      setFiltros({
        de: valores.de ?? '',
        ate: valores.ate ?? '',
        canalId: valores.canalId ?? '',
      }),
    );
    return () => assinatura.unsubscribe();
  }, [form]);

  const periodoValido = filtros.de !== '' && filtros.ate !== '' && filtros.de <= filtros.ate;
  const consulta: IaMonitoramentoQuery = {
    de: filtros.de || undefined,
    ate: filtros.ate || undefined,
    canalId: filtros.canalId || undefined,
  };
  const dados = useIaMonitoramento(consulta, periodoValido);
  const opcoesCanal = useMemo(
    () => [
      { valor: '', rotulo: t('monitoramentoIa.todosNumeros') },
      ...(canais.data?.data ?? []).map((c) => ({
        valor: c.id,
        rotulo: `${c.nome} (${formatarTelefoneWhatsapp(c.numero)})`,
      })),
    ],
    [canais.data, t],
  );
  const numero = (valor: number) => formatoNumero().format(valor);
  const resultado = dados.data;

  return (
    <section aria-label={t('monitoramentoIa.titulo')} className="grid gap-6">
      <div>
        <h2 className="text-lg font-medium">{t('monitoramentoIa.titulo')}</h2>
        <p className="text-sm text-muted-foreground">{t('monitoramentoIa.descricao')}</p>
      </div>
      <section
        aria-label={t('monitoramentoIa.filtros')}
        className="rounded-xl border bg-card p-4 shadow-xs"
      >
        <FormLayout form={form} onSubmit={() => undefined} acoes={null} colunas={3}>
          <FormField
            name="canalId"
            label={t('monitoramentoIa.numero')}
            tipo="select"
            opcoes={opcoesCanal}
          />
          <FormField name="de" label={t('relatorio.de')} tipo="data" obrigatorio />
          <FormField name="ate" label={t('relatorio.ate')} tipo="data" obrigatorio />
        </FormLayout>
      </section>
      {!periodoValido && <EmptyState titulo={t('monitoramentoIa.periodoInvalido')} />}
      {periodoValido && dados.isPending && <Skeleton className="h-48 rounded-xl" aria-busy />}
      {periodoValido && dados.isError && (
        <EmptyState
          titulo={t('monitoramentoIa.erro')}
          acao={
            <Button type="button" variant="outline" onClick={() => void dados.refetch()}>
              {t('monitoramentoIa.tentarDeNovo')}
            </Button>
          }
        />
      )}
      {periodoValido && resultado && (
        <>
          <section aria-label={t('monitoramentoIa.indicadores')}>
            <dl className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <Indicador
                rotulo={t('monitoramentoIa.conversas')}
                valor={numero(resultado.conversas)}
              />
              <Indicador
                rotulo={t('monitoramentoIa.resolvidasPelaIa')}
                valor={numero(resultado.resolvidasPelaIa)}
              />
              <Indicador
                rotulo={t('monitoramentoIa.transferidas')}
                valor={numero(resultado.transferidas)}
              />
              <Indicador
                rotulo={t('monitoramentoIa.agendamentos')}
                valor={numero(resultado.agendamentos)}
              />
              <Indicador
                rotulo={t('monitoramentoIa.conversoesLead')}
                valor={numero(resultado.conversoesLead)}
              />
              <Indicador
                rotulo={t('monitoramentoIa.tempoPrimeiraResposta')}
                valor={formatarDuracao(resultado.tempoPrimeiraRespostaSegundos)}
              />
              <Indicador
                rotulo={t('monitoramentoIa.semResposta')}
                valor={numero(resultado.semResposta)}
              />
            </dl>
          </section>
          <section aria-label={t('monitoramentoIa.transferenciasPorMotivo')} className="grid gap-2">
            <h2 className="text-base font-medium">
              {t('monitoramentoIa.transferenciasPorMotivo')}
            </h2>
            {resultado.transferidasPorMotivo.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                {t('monitoramentoIa.semTransferencias')}
              </p>
            ) : (
              <ul className="grid gap-1 text-sm">
                {resultado.transferidasPorMotivo.map((item) => (
                  <li
                    key={item.motivo ?? 'sem-motivo'}
                    className="flex justify-between rounded-md border bg-card px-3 py-2"
                  >
                    <span>
                      {item.motivo
                        ? t(`monitoramentoIa.motivos.${item.motivo}`, {
                            defaultValue: ROTULO_MOTIVO_TRANSFERENCIA[item.motivo],
                          })
                        : t('monitoramentoIa.motivos.SEM_MOTIVO')}
                    </span>
                    <span className="tabular-nums">{numero(item.total)}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section aria-label={t('monitoramentoIa.lgpd.titulo')} className="grid gap-2">
            <h2 className="text-base font-medium">{t('monitoramentoIa.lgpd.titulo')}</h2>
            <p className="text-sm text-muted-foreground">{t('monitoramentoIa.lgpd.descricao')}</p>
            <dl className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <Indicador
                rotulo={t('monitoramentoIa.lgpd.avisos')}
                valor={numero(resultado.lgpd.avisosEnviados)}
              />
              <Indicador
                rotulo={t('monitoramentoIa.lgpd.optOuts')}
                valor={numero(resultado.lgpd.optOuts)}
              />
              <Indicador
                rotulo={t('monitoramentoIa.lgpd.optIns')}
                valor={numero(resultado.lgpd.optIns)}
              />
              <Indicador
                rotulo={t('monitoramentoIa.lgpd.emOptOut')}
                valor={numero(resultado.lgpd.contatosEmOptOut)}
              />
            </dl>
          </section>
        </>
      )}
    </section>
  );
}

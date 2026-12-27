import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { usePipelines, useQuadro } from '@/features/comercial-atendimento/pipeline/use-pipeline';

const CARTOES_POR_COLUNA = 3;

/** Funil de um pipeline por vez, com poucos cartões por estágio. O quadro completo é o Pipeline. */
export function FunilResumo() {
  const { t } = useTranslation();
  const pipelines = usePipelines();
  const [escolhido, setEscolhido] = useState<string>();
  const pipelineId = escolhido ?? pipelines.data?.[0]?.id;
  const quadro = useQuadro(pipelineId, '');

  return (
    <Card>
      <CardHeader className="flex flex-wrap items-center justify-between gap-2">
        <CardTitle>{t('crmVisaoGeral.funil.titulo')}</CardTitle>
        <div className="flex items-center gap-3">
          {(pipelines.data?.length ?? 0) > 1 && (
            <Select value={pipelineId} onValueChange={setEscolhido}>
              <SelectTrigger aria-label={t('crmVisaoGeral.funil.pipeline')} className="w-56">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {pipelines.data?.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.nome}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          <Link to="/crm" className="text-sm font-medium text-primary hover:underline">
            {t('crmVisaoGeral.funil.verTodos')}
          </Link>
        </div>
      </CardHeader>
      <CardContent>
        {pipelines.data?.length === 0 && (
          <p className="text-sm text-muted-foreground">{t('crmVisaoGeral.funil.semPipeline')}</p>
        )}
        {pipelines.isError || quadro.isError ? (
          <p role="alert" className="text-sm text-destructive">
            {t('crmVisaoGeral.erroCarregar')}
          </p>
        ) : null}
        {!quadro.data && (pipelines.isPending || quadro.isFetching) && (
          <Skeleton className="h-40 w-full" />
        )}
        {quadro.data && (
          <ul className="flex gap-3 overflow-x-auto pb-1">
            {quadro.data.colunas.map((coluna) => (
              <li
                key={coluna.estagioId}
                data-testid={`coluna-${coluna.estagioId}`}
                className="flex w-44 shrink-0 flex-col gap-2 rounded-lg bg-muted/50 p-2"
              >
                <h3
                  className="border-t-4 pt-1 text-sm font-semibold"
                  style={{ borderColor: coluna.cor }}
                >
                  {coluna.nome} <span className="text-muted-foreground">{coluna.quantidade}</span>
                </h3>
                {coluna.negocios.slice(0, CARTOES_POR_COLUNA).map((negocio) => (
                  <div key={negocio.id} className="rounded-md border bg-card p-2">
                    <p className="truncate text-sm font-medium">{negocio.titulo}</p>
                    <p className="truncate text-xs text-muted-foreground">{negocio.contato}</p>
                  </div>
                ))}
                {coluna.quantidade > CARTOES_POR_COLUNA && (
                  <p className="text-xs text-muted-foreground">
                    {t('crmVisaoGeral.funil.mais', {
                      total: coluna.quantidade - CARTOES_POR_COLUNA,
                    })}
                  </p>
                )}
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

import type { Atividade } from '@torres/shared';
import { PlusIcon } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { SePermitido } from '@/components/shared/SePermitido';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import {
  ModalAtividade,
  type FechamentoAtividade,
} from '@/features/comercial-atendimento/atividades/ModalAtividade';
import { useFecharAtividade } from '@/features/comercial-atendimento/atividades/use-atividades';
import { usePermissao } from '@/lib/auth/use-sessao';
import { formatarDataHora } from '@/lib/formatar';
import { useRetornos } from './use-visao-geral';

export function RetornosMarcados() {
  const { t } = useTranslation();
  const retornos = useRetornos();
  const concluir = useFecharAtividade('concluir');
  const podeConcluir = usePermissao('comercial-atendimento.atividades.editar');
  const [criando, setCriando] = useState(false);
  const [fechamento, setFechamento] = useState<FechamentoAtividade | null>(null);

  function marcar(atividade: Atividade) {
    // Última pendente de negócio aberto: antes de concluir é preciso agendar a próxima.
    if (atividade.exigeProximaAcao) setFechamento({ atividade, acao: 'concluir' });
    else concluir.mutate({ id: atividade.id });
  }

  return (
    <Card>
      <CardHeader className="flex items-center justify-between gap-2">
        <CardTitle>{t('crmVisaoGeral.retornos.titulo')}</CardTitle>
        <SePermitido permissao="comercial-atendimento.atividades.criar">
          <Button variant="ghost" size="sm" onClick={() => setCriando(true)}>
            <PlusIcon aria-hidden />
            {t('crmVisaoGeral.retornos.novaTarefa')}
          </Button>
        </SePermitido>
      </CardHeader>
      <CardContent>
        {retornos.isPending && <Skeleton className="h-32 w-full" />}
        {retornos.isError && (
          <p role="alert" className="text-sm text-destructive">
            {t('crmVisaoGeral.erroCarregar')}
          </p>
        )}
        {retornos.data?.data.length === 0 && (
          <p className="text-sm text-muted-foreground">{t('crmVisaoGeral.retornos.vazio')}</p>
        )}
        <ul className="divide-y">
          {retornos.data?.data.map((atividade) => (
            <li key={atividade.id} className="flex items-center gap-3 py-2">
              {podeConcluir && (
                <input
                  type="checkbox"
                  className="size-4 accent-primary"
                  aria-label={t('crmVisaoGeral.retornos.concluir', { titulo: atividade.titulo })}
                  checked={false}
                  disabled={concluir.isPending}
                  onChange={() => marcar(atividade)}
                />
              )}
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm">{atividade.titulo}</p>
                {atividade.negocio && (
                  <p className="truncate text-xs text-muted-foreground">{atividade.negocio}</p>
                )}
              </div>
              <time dateTime={atividade.dataHora} className="text-xs text-muted-foreground">
                {formatarDataHora(atividade.dataHora)}
              </time>
            </li>
          ))}
        </ul>
      </CardContent>
      {criando && <ModalAtividade onFechar={() => setCriando(false)} />}
      {fechamento && (
        <ModalAtividade fechamento={fechamento} onFechar={() => setFechamento(null)} />
      )}
    </Card>
  );
}

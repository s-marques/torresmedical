import { lazy, Suspense } from 'react';
import { useTranslation } from 'react-i18next';
import { Skeleton } from '@/components/ui/skeleton';
import { usePermissao } from '@/lib/auth/use-sessao';
import { SemPermissaoPage } from './SemPermissaoPage';

const AprovacaoContasPagarPage = lazy(
  () => import('@/features/financeiro/contas-pagar/AprovacaoContasPagarPage'),
);

/** Aprovação de Contas a Pagar: só para quem pode aprovar e recusar (a mesma permissão da lista). */
export function PaginaAprovacaoContasPagar() {
  const permitida = usePermissao('financeiro.contas-pagar.aprovar');
  const { t } = useTranslation();
  if (!permitida) return <SemPermissaoPage />;
  return (
    <Suspense fallback={<Skeleton className="h-64 w-full" aria-label={t('paginas.carregando')} />}>
      <AprovacaoContasPagarPage />
    </Suspense>
  );
}

import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';

/** Tom da pílula de status (prints do inventário: Ativo verde, Inativo vermelho, Pendente laranja…). */
export type TomStatus = 'sucesso' | 'perigo' | 'alerta' | 'info' | 'destaque' | 'neutro';

const CORES: Record<TomStatus, string> = {
  sucesso: 'border-success/30 bg-success/10 text-success',
  perigo: 'border-destructive/30 bg-destructive/10 text-destructive',
  alerta: 'border-warning/30 bg-warning/10 text-warning',
  info: 'border-info/30 bg-info/10 text-info',
  destaque: 'border-highlight/30 bg-highlight/10 text-highlight',
  neutro: 'border-border bg-muted text-muted-foreground',
};

export interface StatusBadgeProps {
  tom?: TomStatus;
  children: ReactNode;
  className?: string;
}

/** Pílula de status das tabelas e detalhes. Ex.: `<StatusBadge tom="alerta">Pendente</StatusBadge>`. */
export function StatusBadge({ tom = 'neutro', children, className }: Readonly<StatusBadgeProps>) {
  return (
    <Badge variant="outline" data-tom={tom} className={cn(CORES[tom], className)}>
      {children}
    </Badge>
  );
}

/** Status Ativo/Inativo, o mais comum do inventário. */
export function StatusAtivo({ ativo }: Readonly<{ ativo: boolean }>) {
  const { t } = useTranslation();
  return (
    <StatusBadge tom={ativo ? 'sucesso' : 'perigo'}>
      {t(ativo ? 'comum.ativo' : 'comum.inativo')}
    </StatusBadge>
  );
}

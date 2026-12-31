import { BanknoteIcon, LayersIcon, ScaleIcon, type LucideIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/utils';

export type IdAbaContasPagar = 'contas' | 'divergencias' | 'centros-custo';

const ABAS: readonly { id: IdAbaContasPagar; chave: string; icone: LucideIcon }[] = [
  { id: 'contas', chave: 'contasPagar.abas.contas', icone: BanknoteIcon },
  { id: 'divergencias', chave: 'contasPagar.abas.divergencias', icone: ScaleIcon },
  { id: 'centros-custo', chave: 'contasPagar.abas.centrosCusto', icone: LayersIcon },
];

export interface AbasContasPagarProps {
  aba: IdAbaContasPagar;
  onAba: (aba: IdAbaContasPagar) => void;
}

/** Abas de Contas a Pagar: lista de contas, relatório de divergências e centros de custo. */
export function AbasContasPagar({ aba, onAba }: Readonly<AbasContasPagarProps>) {
  const { t } = useTranslation();
  return (
    <div
      role="tablist"
      aria-label={t('contasPagar.abas.rotulo')}
      className="flex max-w-full gap-4 overflow-x-auto border-b"
    >
      {ABAS.map(({ id, chave, icone: Icone }) => (
        <button
          key={id}
          type="button"
          role="tab"
          id={`aba-${id}`}
          aria-selected={aba === id}
          aria-controls="painel-aba-contas-pagar"
          className={cn(
            'flex shrink-0 items-center gap-2 border-b-2 px-1 py-2 text-sm font-medium whitespace-nowrap transition-colors',
            aba === id
              ? 'border-primary text-foreground'
              : 'border-transparent text-muted-foreground hover:text-foreground',
          )}
          onClick={() => onAba(id)}
        >
          <Icone aria-hidden className="size-4" />
          {t(chave)}
        </button>
      ))}
    </div>
  );
}

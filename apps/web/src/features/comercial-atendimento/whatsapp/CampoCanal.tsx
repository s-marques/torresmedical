import { useId } from 'react';
import { useController, useFormContext } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Chip, PontoCanal } from './Chip';

/** Campo `canalId` do formulário, em chips (sem "Todos"). */
export function CampoCanal({
  canais,
}: Readonly<{ canais: readonly { id: string; label: string }[] }>) {
  const { t } = useTranslation();
  const rotuloId = useId();
  const { control } = useFormContext<{ canalId: string | null }>();
  const { field, fieldState } = useController({ name: 'canalId', control });
  return (
    <div className="grid gap-2">
      <div role="group" aria-labelledby={rotuloId} className="flex flex-wrap gap-1.5">
        <span id={rotuloId} className="w-full text-xs text-muted-foreground">
          {t('whatsappIniciar.canal')}
        </span>
        {canais.map((canal) => (
          <Chip
            key={canal.id}
            tamanho="sm"
            ativo={field.value === canal.id}
            onClick={() => field.onChange(canal.id)}
          >
            <PontoCanal />
            {canal.label}
          </Chip>
        ))}
      </div>
      {fieldState.error && <p className="text-sm text-destructive">{fieldState.error.message}</p>}
    </div>
  );
}

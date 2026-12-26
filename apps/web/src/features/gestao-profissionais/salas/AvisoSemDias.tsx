import { TriangleAlertIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';

/** Contrato sem dias da semana: aviso de que ele não conta na ocupação (issue #422). */
export function AvisoSemDias({ tipo }: Readonly<{ tipo: 'aviso' | 'selo' }>) {
  const { t } = useTranslation();
  return (
    <p className="flex items-start gap-1 text-left text-xs text-amber-600">
      <TriangleAlertIcon aria-hidden className="mt-0.5 size-3 shrink-0" />
      {t(`contratoSemDias.${tipo}`)}
    </p>
  );
}

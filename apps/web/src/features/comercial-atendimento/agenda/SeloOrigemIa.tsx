import type { AgendamentoOrigem } from '@torres/shared';
import { BotIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Badge } from '@/components/ui/badge';

/** Selo dos agendamentos feitos pela IA do WhatsApp (#175); nada para os da recepção. */
export function SeloOrigemIa({ origem }: Readonly<{ origem: AgendamentoOrigem }>) {
  const { t } = useTranslation();
  if (origem !== 'IA_WHATSAPP') return null;
  return (
    <Badge variant="secondary" title={t('agenda.origem.dica')} className="gap-1">
      <BotIcon aria-hidden className="size-3" />
      {t('agenda.origem.iaWhatsapp')}
    </Badge>
  );
}

import { CalendarIcon, LinkIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { usePermissao } from '@/lib/auth/use-sessao';
import { CardIntegracoesWhatsapp } from './CardIntegracoesWhatsapp';

/**
 * Aba "Integrações". Google Calendar: só exibição (confirmado com o dev; a integração OAuth fica
 * para uma issue futura). WhatsApp: conexão com os gateways da VPS, só com a permissão própria
 * (issue #374).
 */
export function AbaIntegracoes() {
  const { t } = useTranslation();
  const gereWhatsapp = usePermissao('configuracoes-gestao.integracoes-whatsapp.gerir');

  return (
    <div className="grid gap-6">
      {gereWhatsapp && <CardIntegracoesWhatsapp />}
      <div className="grid gap-4 rounded-lg border p-6">
        <h2 className="flex items-center gap-2 text-lg font-semibold">
          <CalendarIcon aria-hidden className="size-5" />
          Google Calendar
        </h2>
        <p className="text-sm text-muted-foreground">
          {t('minhaEmpresa.integracoes.google.descricao')}
        </p>
        <div className="grid justify-items-center gap-3 py-8 text-center">
          <CalendarIcon aria-hidden className="size-10 text-muted-foreground" />
          <p className="text-sm text-muted-foreground">
            {t('minhaEmpresa.integracoes.google.nenhuma')}
          </p>
          <Button type="button" disabled>
            <LinkIcon aria-hidden />
            {t('minhaEmpresa.integracoes.google.conectar')}
          </Button>
        </div>
      </div>
    </div>
  );
}

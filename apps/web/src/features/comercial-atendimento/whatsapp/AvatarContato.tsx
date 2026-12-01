import { useState } from 'react';
import { cn } from '@/lib/utils';
import { iniciais } from './formatar';

/**
 * Avatar do contato: a foto do perfil do WhatsApp, quando houver, ou as iniciais (também quando
 * a foto não carrega).
 */
export function AvatarContato({
  nome,
  fotoUrl = null,
  className,
}: Readonly<{ nome: string | null; fotoUrl?: string | null; className?: string }>) {
  const [falhou, setFalhou] = useState(false);
  const classes = cn(
    'flex size-10 shrink-0 items-center justify-center rounded-full bg-emerald-50 text-sm font-semibold text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300',
    className,
  );
  if (fotoUrl && !falhou) {
    return (
      <img
        alt=""
        src={fotoUrl}
        referrerPolicy="no-referrer"
        className={cn(classes, 'object-cover')}
        onError={() => setFalhou(true)}
      />
    );
  }
  return (
    <span aria-hidden className={classes}>
      {iniciais(nome)}
    </span>
  );
}

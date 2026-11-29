import type { MensagemAssistente } from '@torres/shared';
import { BotIcon, Loader2Icon, UserIcon } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/utils';

export interface MensagensAssistenteProps {
  mensagens: readonly Pick<MensagemAssistente, 'id' | 'papel' | 'conteudo'>[];
  /** Pergunta enviada que ainda espera a resposta. */
  pendente: string | null;
}

function Bolha({
  doUsuario,
  children,
}: Readonly<{ doUsuario: boolean; children: React.ReactNode }>) {
  const { t } = useTranslation();
  const Icone = doUsuario ? UserIcon : BotIcon;
  return (
    <div className={cn('flex items-start gap-3', doUsuario && 'flex-row-reverse')}>
      <span
        role="img"
        aria-label={t(doUsuario ? 'assistente.voce' : 'assistente.assistente')}
        className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary"
      >
        <Icone className="size-4" aria-hidden />
      </span>
      <div
        className={cn(
          'max-w-[80%] rounded-2xl px-4 py-3 text-sm whitespace-pre-wrap',
          doUsuario ? 'bg-primary text-primary-foreground' : 'bg-muted',
        )}
      >
        {children}
      </div>
    </div>
  );
}

/** Mensagens da conversa: a pergunta à direita e a resposta à esquerda. */
export function MensagensAssistente({ mensagens, pendente }: Readonly<MensagensAssistenteProps>) {
  const { t } = useTranslation();
  const fim = useRef<HTMLDivElement>(null);

  useEffect(() => {
    fim.current?.scrollIntoView?.({ block: 'end' });
  }, [mensagens.length, pendente]);

  return (
    <div className="flex-1 space-y-4 overflow-y-auto p-6" role="log" aria-live="polite">
      {mensagens.map((mensagem) => (
        <Bolha key={mensagem.id} doUsuario={mensagem.papel === 'USUARIO'}>
          {mensagem.conteudo}
        </Bolha>
      ))}
      {pendente !== null && (
        <>
          <Bolha doUsuario>{pendente}</Bolha>
          <Bolha doUsuario={false}>
            <span className="flex items-center gap-2 text-muted-foreground">
              <Loader2Icon className="size-4 animate-spin" aria-hidden />{' '}
              {t('assistente.consultando')}
            </span>
          </Bolha>
        </>
      )}
      <div ref={fim} />
    </div>
  );
}

import type { ConversaAssistente } from '@torres/shared';
import { MessageSquareIcon, PanelLeftCloseIcon, PlusIcon, Trash2Icon } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { agruparConversas } from './agrupar-conversas';

export interface ListaConversasProps {
  conversas: readonly ConversaAssistente[];
  selecionada: string | null;
  podeExcluir: boolean;
  onNova: () => void;
  onSelecionar: (id: string) => void;
  onExcluir: (conversa: ConversaAssistente) => void;
  onRecolher: () => void;
}

/** Painel lateral do assistente: nova conversa e as conversas agrupadas por dia. */
export function ListaConversas({
  conversas,
  selecionada,
  podeExcluir,
  onNova,
  onSelecionar,
  onExcluir,
  onRecolher,
}: Readonly<ListaConversasProps>) {
  const { t } = useTranslation();
  const grupos = agruparConversas(conversas);

  return (
    <aside
      aria-label={t('assistente.conversas')}
      className="flex max-h-56 w-full shrink-0 flex-col border-b md:max-h-none md:w-72 md:border-r md:border-b-0"
    >
      <div className="flex items-center gap-2 border-b p-3">
        <Button type="button" className="flex-1" onClick={onNova}>
          <PlusIcon aria-hidden /> {t('assistente.novaConversa')}
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={t('assistente.recolherPainel')}
          onClick={onRecolher}
        >
          <PanelLeftCloseIcon aria-hidden />
        </Button>
      </div>
      <div className="flex-1 overflow-y-auto p-2">
        {grupos.length === 0 ? (
          <p className="p-4 text-center text-sm text-muted-foreground">
            {t('assistente.semConversas')}
          </p>
        ) : (
          grupos.map(({ grupo, conversas: doGrupo }) => (
            <section key={grupo} className="mb-3">
              <h2 className="px-2 py-1 text-xs font-medium text-muted-foreground uppercase">
                {t(`assistente.grupos.${grupo}`)}
              </h2>
              <ul className="space-y-1">
                {doGrupo.map((conversa) => (
                  <li
                    key={conversa.id}
                    className={cn(
                      'group flex items-center rounded-md text-sm',
                      conversa.id === selecionada ? 'bg-primary/10 text-primary' : 'hover:bg-muted',
                    )}
                  >
                    <button
                      type="button"
                      className="flex min-w-0 flex-1 items-center gap-2 px-2 py-2 text-left"
                      aria-current={conversa.id === selecionada ? 'true' : undefined}
                      onClick={() => onSelecionar(conversa.id)}
                    >
                      <MessageSquareIcon className="size-4 shrink-0" aria-hidden />
                      <span className="truncate">{conversa.titulo}</span>
                    </button>
                    {podeExcluir && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="size-8 text-destructive opacity-100 md:opacity-0 md:group-focus-within:opacity-100 md:group-hover:opacity-100"
                        aria-label={t('assistente.excluirConversa')}
                        onClick={() => onExcluir(conversa)}
                      >
                        <Trash2Icon aria-hidden />
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          ))
        )}
      </div>
    </aside>
  );
}

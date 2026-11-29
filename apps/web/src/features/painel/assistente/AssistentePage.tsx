import type { ConversaAssistente } from '@torres/shared';
import { PanelLeftOpenIcon, SendIcon, SparklesIcon } from 'lucide-react';
import { useState, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { ConfirmDialog } from '@/components/shared/ConfirmDialog';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { usePermissao } from '@/lib/auth/use-sessao';
import { ListaConversas } from './ListaConversas';
import { MensagensAssistente } from './MensagensAssistente';
import { useConversa, useConversas, useExcluirConversa, usePerguntar } from './use-assistente';

const SUGESTOES = [0, 1, 2, 3] as const;

/**
 * Busca Inteligente (`/busca`, docs/inventario/telas/painel-busca-inteligente.md, issue #59):
 * conversa com o assistente, que responde consultando os dados do sistema. As conversas são
 * pessoais e ficam na lista lateral, agrupadas por dia.
 */
export default function AssistentePage() {
  const { t } = useTranslation();
  const podePerguntar = usePermissao('painel.busca-inteligente.criar');
  const podeExcluir = usePermissao('painel.busca-inteligente.excluir');
  const [conversaId, setConversaId] = useState<string | null>(null);
  const [painelAberto, setPainelAberto] = useState(true);
  const [texto, setTexto] = useState('');
  const [pendente, setPendente] = useState<string | null>(null);
  const [aExcluir, setAExcluir] = useState<ConversaAssistente | null>(null);

  const conversas = useConversas();
  const conversa = useConversa(conversaId);
  const perguntar = usePerguntar();
  const excluir = useExcluirConversa();

  const enviar = async (pergunta: string) => {
    const limpa = pergunta.trim();
    if (!limpa || pendente !== null || !podePerguntar) return;
    setPendente(limpa);
    setTexto('');
    try {
      const resposta = await perguntar.mutateAsync({
        ...(conversaId ? { conversaId } : {}),
        pergunta: limpa,
      });
      setConversaId(resposta.conversa.id);
    } catch {
      // O erro já aparece em toast (tratamento global); a pergunta volta para o campo.
      setTexto(limpa);
    } finally {
      setPendente(null);
    }
  };

  const aoTeclar = (evento: KeyboardEvent<HTMLTextAreaElement>) => {
    if (evento.key === 'Enter' && !evento.shiftKey) {
      evento.preventDefault();
      void enviar(texto);
    }
  };

  const confirmarExclusao = async () => {
    if (!aExcluir) return;
    await excluir.mutateAsync(aExcluir.id);
    if (aExcluir.id === conversaId) setConversaId(null);
  };

  const mensagens = conversa.data?.mensagens ?? [];
  const vazia = conversaId === null && pendente === null;

  return (
    <div className="flex h-[calc(100dvh-7rem)] min-h-[28rem] flex-col overflow-hidden rounded-lg border bg-card md:flex-row">
      {painelAberto && (
        <ListaConversas
          conversas={conversas.data?.data ?? []}
          selecionada={conversaId}
          podeExcluir={podeExcluir}
          onNova={() => setConversaId(null)}
          onSelecionar={setConversaId}
          onExcluir={setAExcluir}
          onRecolher={() => setPainelAberto(false)}
        />
      )}
      <section className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-start gap-2 border-b px-6 py-4">
          {!painelAberto && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={t('assistente.expandirPainel')}
              onClick={() => setPainelAberto(true)}
            >
              <PanelLeftOpenIcon aria-hidden />
            </Button>
          )}
          <div>
            <h1 className="text-2xl font-bold">{t('assistente.titulo')}</h1>
            <p className="text-sm text-muted-foreground">{t('assistente.descricao')}</p>
          </div>
        </header>

        {vazia ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-4 overflow-y-auto p-6 text-center">
            <span className="flex size-16 items-center justify-center rounded-2xl bg-primary/10 text-primary">
              <SparklesIcon className="size-8" aria-hidden />
            </span>
            <h2 className="text-lg font-semibold">{t('assistente.boasVindas')}</h2>
            <p className="max-w-md text-sm text-muted-foreground">{t('assistente.explicacao')}</p>
            {podePerguntar && (
              <div className="grid w-full max-w-xl gap-2 sm:grid-cols-2">
                {SUGESTOES.map((indice) => {
                  const sugestao = t(`assistente.sugestoes.${indice}`);
                  return (
                    <Button
                      key={indice}
                      type="button"
                      variant="outline"
                      className="h-auto justify-start px-3 py-3 text-left font-normal whitespace-normal"
                      onClick={() => void enviar(sugestao)}
                    >
                      {sugestao}
                    </Button>
                  );
                })}
              </div>
            )}
          </div>
        ) : conversa.isPending && conversaId !== null && pendente === null ? (
          <div className="flex-1 space-y-3 p-6">
            <Skeleton className="h-12 w-1/2" aria-label={t('comum.carregando')} />
            <Skeleton className="ml-auto h-12 w-1/3" />
          </div>
        ) : conversa.isError ? (
          <p role="alert" className="p-6 text-sm text-destructive">
            {t('assistente.erroCarregar')}
          </p>
        ) : (
          <MensagensAssistente mensagens={mensagens} pendente={pendente} />
        )}

        {podePerguntar && (
          <form
            className="flex items-center gap-3 border-t p-4"
            onSubmit={(evento) => {
              evento.preventDefault();
              void enviar(texto);
            }}
          >
            <Textarea
              value={texto}
              onChange={(evento) => setTexto(evento.target.value)}
              onKeyDown={aoTeclar}
              rows={1}
              maxLength={1000}
              aria-label={t('assistente.campoPergunta')}
              placeholder={t('assistente.placeholder')}
              className="max-h-40 min-h-10 flex-1 resize-none"
            />
            <Button
              type="submit"
              size="icon"
              className="size-10"
              aria-label={t('assistente.enviar')}
              disabled={texto.trim() === '' || pendente !== null}
            >
              <SendIcon aria-hidden />
            </Button>
          </form>
        )}
      </section>

      <ConfirmDialog
        aberto={aExcluir !== null}
        onAbertoChange={(aberto) => !aberto && setAExcluir(null)}
        titulo={t('assistente.excluirTitulo')}
        descricao={t('assistente.excluirDescricao')}
        rotuloConfirmar={t('assistente.excluir')}
        onConfirmar={confirmarExclusao}
      />
    </div>
  );
}

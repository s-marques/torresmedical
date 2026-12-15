import { formatarTamanho, type ContaPagarAnexo } from '@torres/shared';
import { PaperclipIcon } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useLinkArquivo } from '@/hooks/use-link-arquivo';

function ItemAnexo({ anexo }: Readonly<{ anexo: ContaPagarAnexo }>) {
  const { t } = useTranslation();
  const link = useLinkArquivo(anexo.arquivoId);
  const nome = anexo.nome ?? anexo.arquivoId;
  return (
    <li className="flex items-center gap-2 text-sm">
      <PaperclipIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
      {link.data ? (
        <a
          href={link.data.url}
          target="_blank"
          rel="noreferrer"
          aria-label={t('contasPagar.anexos.abrir', { nome })}
          className="truncate text-primary underline"
        >
          {nome}
        </a>
      ) : (
        <span className="truncate">{nome}</span>
      )}
      {anexo.tamanho !== null && (
        <span className="shrink-0 text-muted-foreground">{formatarTamanho(anexo.tamanho)}</span>
      )}
    </li>
  );
}

export interface ListaAnexosContaPagarProps {
  anexos: readonly ContaPagarAnexo[];
}

/** Anexos da conta (boleto, NF, comprovantes), cada um com link para abrir o arquivo. */
export function ListaAnexosContaPagar({ anexos }: Readonly<ListaAnexosContaPagarProps>) {
  const { t } = useTranslation();
  if (anexos.length === 0) {
    return <p className="text-sm text-muted-foreground">{t('contasPagar.anexos.vazio')}</p>;
  }
  return (
    <ul className="grid gap-1">
      {anexos.map((anexo) => (
        <ItemAnexo key={anexo.id} anexo={anexo} />
      ))}
    </ul>
  );
}

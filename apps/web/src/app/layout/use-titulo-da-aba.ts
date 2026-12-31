import { TELAS } from '@torres/shared';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { matchPath, useLocation } from 'react-router';
import { nomeTela } from '@/lib/i18n';
import { ROTA_APROVACAO_CONTAS_PAGAR } from '../rotas-extras';

const SISTEMA = 'Torres Medical';

/** Título da aba do navegador com o nome da tela atual, no idioma do usuário. */
export function useTituloDaAba(): void {
  const { pathname } = useLocation();
  const { t } = useTranslation();
  const tela = TELAS.find((item) => matchPath(item.rota, pathname));
  let nome = tela && nomeTela(t, tela);
  if (matchPath(ROTA_APROVACAO_CONTAS_PAGAR, pathname)) {
    nome = t('contasPagar.aprovacaoTela.titulo');
  }
  const titulo = nome ? `${nome} · ${SISTEMA}` : SISTEMA;

  useEffect(() => {
    document.title = titulo;
    // Ao sair das telas (logout), a aba não fica com o nome da última.
    return () => {
      document.title = SISTEMA;
    };
  }, [titulo]);
}

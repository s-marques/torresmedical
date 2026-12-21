import type {
  CanalParaIniciarConversa,
  ConversaWhatsappDetalhe,
  ConversaWhatsappStatus,
} from '@torres/shared';
import { MessageSquareIcon } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ConfirmDialog } from '@/components/shared/ConfirmDialog';
import { Button } from '@/components/ui/button';
import { ModalIniciarEmOutroCanal } from './ModalIniciarEmOutroCanal';
import { useCanaisParaIniciar, useReabrirConversa } from './use-whatsapp';

/** Conversa que a tela deve mostrar: painel, chip de status e canal. */
export interface ConversaParaAbrir {
  id: string;
  status: ConversaWhatsappStatus;
  canalId: string;
}

export interface IniciarConversaProps {
  conversa: ConversaWhatsappDetalhe;
  onAbrirConversa: (conversa: ConversaParaAbrir) => void;
}

/**
 * "Iniciar conversa" da conversa Finalizada (#404). Com o canal conectado, reabre a mesma
 * conversa. Com o canal desconectado (ex.: "Legado"), pede outro canal. Se o contato já tiver
 * uma conversa aberta no canal, oferece abri-la.
 */
export function IniciarConversa({ conversa, onAbrirConversa }: Readonly<IniciarConversaProps>) {
  const { t } = useTranslation();
  const consultar = useCanaisParaIniciar(conversa.id);
  const reabrir = useReabrirConversa(conversa.id);
  const [aberta, setAberta] = useState<ConversaParaAbrir | null>(null);
  const [outrosCanais, setOutrosCanais] = useState<CanalParaIniciarConversa[] | null>(null);

  async function iniciar() {
    const canalId = conversa.canal.id;
    try {
      const { canais } = await consultar.mutateAsync();
      const canal = canais.find((c) => c.id === canalId);
      if (!canal) {
        setOutrosCanais(canais);
      } else if (canal.conversaAberta) {
        setAberta({ ...canal.conversaAberta, canalId });
      } else {
        const { id, status } = await reabrir.mutateAsync();
        onAbrirConversa({ id, status, canalId });
      }
    } catch {
      // O erro já aparece pelo tratamento global da API.
    }
  }

  return (
    <>
      <Button
        type="button"
        className="bg-emerald-600 text-white hover:bg-emerald-700"
        disabled={consultar.isPending || reabrir.isPending}
        onClick={() => void iniciar()}
      >
        <MessageSquareIcon aria-hidden />
        {t('whatsappIniciar.iniciar')}
      </Button>
      <ConfirmDialog
        aberto={aberta !== null}
        onAbertoChange={(novo) => novo || setAberta(null)}
        titulo={t('whatsappIniciar.emAndamentoTitulo')}
        descricao={t('whatsappIniciar.emAndamentoDescricao', { canal: conversa.canal.nome })}
        rotuloConfirmar={t('whatsappIniciar.abrir')}
        destrutivo={false}
        onConfirmar={() => aberta && onAbrirConversa(aberta)}
      />
      {outrosCanais && (
        <ModalIniciarEmOutroCanal
          conversa={conversa}
          canais={outrosCanais}
          onFechar={() => setOutrosCanais(null)}
          onAbrirConversa={onAbrirConversa}
        />
      )}
    </>
  );
}

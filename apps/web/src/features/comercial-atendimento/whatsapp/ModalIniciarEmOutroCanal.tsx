import {
  iniciarConversaEmOutroCanalSchema,
  type CanalParaIniciarConversa,
  type ConversaWhatsappDetalhe,
  type IniciarConversaEmOutroCanalInput,
} from '@torres/shared';
import { useTranslation } from 'react-i18next';
import { FormLayout } from '@/components/shared/form/FormLayout';
import { useFormulario } from '@/components/shared/form/use-formulario';
import { Modal } from '@/components/shared/Modal';
import { Button } from '@/components/ui/button';
import { CampoCanal } from './CampoCanal';
import type { ConversaParaAbrir } from './IniciarConversa';
import { useIniciarEmOutroCanal } from './use-whatsapp';

const FORM_ID = 'form-iniciar-em-outro-canal';

export interface ModalIniciarEmOutroCanalProps {
  conversa: ConversaWhatsappDetalhe;
  /** Canais conectados a que o usuário tem acesso. */
  canais: readonly CanalParaIniciarConversa[];
  onFechar: () => void;
  onAbrirConversa: (conversa: ConversaParaAbrir) => void;
}

/** O canal da conversa finalizada está desconectado: escolhe em qual canal falar com o contato. */
export function ModalIniciarEmOutroCanal({
  conversa,
  canais,
  onFechar,
  onAbrirConversa,
}: Readonly<ModalIniciarEmOutroCanalProps>) {
  const { t } = useTranslation();
  const form = useFormulario<{ canalId: string | null }, IniciarConversaEmOutroCanalInput>(
    iniciarConversaEmOutroCanalSchema,
    { defaultValues: { canalId: null } },
  );
  const iniciar = useIniciarEmOutroCanal(conversa.id);
  const canalId = form.watch('canalId');
  const aberta = canais.find((canal) => canal.id === canalId)?.conversaAberta;

  return (
    <Modal
      aberto
      onAbertoChange={(novo) => novo || onFechar()}
      titulo={t('whatsappIniciar.iniciar')}
      descricao={t('whatsappIniciar.outroCanalDescricao', { canal: conversa.canal.nome })}
      tamanho="sm"
      rodape={
        <>
          <Button type="button" variant="outline" onClick={onFechar}>
            {t('comum.cancelar')}
          </Button>
          {canais.length > 0 && (
            <Button type="submit" form={FORM_ID} disabled={form.formState.isSubmitting}>
              {aberta ? t('whatsappIniciar.abrir') : t('whatsappIniciar.iniciar')}
            </Button>
          )}
        </>
      }
    >
      {canais.length === 0 ? (
        <p role="status" className="text-sm text-muted-foreground">
          {t('whatsappIniciar.semCanal')}
        </p>
      ) : (
        <FormLayout
          id={FORM_ID}
          form={form}
          acoes={null}
          onSubmit={async (valores) => {
            const alvo = aberta ?? (await iniciar.mutateAsync(valores));
            onFechar();
            onAbrirConversa({ id: alvo.id, status: alvo.status, canalId: valores.canalId });
          }}
        >
          <div className="sm:col-span-2">
            <CampoCanal
              canais={canais.map(({ id, nome, numero }) => ({
                id,
                label: numero ? `${nome} (${numero})` : nome,
              }))}
            />
          </div>
          {aberta && (
            <p role="status" className="text-sm text-muted-foreground sm:col-span-2">
              {t('whatsappIniciar.abertaNoCanal')}
            </p>
          )}
        </FormLayout>
      )}
    </Modal>
  );
}

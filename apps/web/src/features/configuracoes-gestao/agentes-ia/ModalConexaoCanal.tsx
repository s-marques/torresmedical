import { formatarTelefoneWhatsapp, type CanalWhatsapp } from '@torres/shared';
import { useQueryClient } from '@tanstack/react-query';
import { CircleCheckIcon, Loader2Icon, RefreshCwIcon, TriangleAlertIcon } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Modal } from '@/components/shared/Modal';
import { Button } from '@/components/ui/button';
import { CHAVE_CANAIS_WHATSAPP } from './use-canais-whatsapp';
import { useConectarCanal, useConsultaConexaoCanal } from './use-conexao-canal';

function Aviso({
  tom,
  icone,
  children,
  acao,
}: Readonly<{
  tom: 'sucesso' | 'alerta';
  icone: ReactNode;
  children: ReactNode;
  acao?: ReactNode;
}>) {
  return (
    <div
      role={tom === 'alerta' ? 'alert' : 'status'}
      className={
        tom === 'alerta'
          ? 'grid gap-3 rounded-lg border border-destructive/40 bg-destructive/5 p-4 text-sm'
          : 'grid gap-3 rounded-lg border border-emerald-500/40 bg-emerald-500/5 p-4 text-sm'
      }
    >
      <p className="flex items-start gap-2">
        {icone}
        <span>{children}</span>
      </p>
      {acao}
    </div>
  );
}

function Carregando({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
      <Loader2Icon aria-hidden className="size-4 animate-spin" />
      {children}
    </p>
  );
}

/**
 * Conexão do canal pelo QR Code (#375). Ao abrir, pede o pareamento ao provedor e mostra o QR;
 * consulta o status a cada ~3 s até o celular ler. Se o QR for lido por outro número, a API
 * desvincula e o modal oferece um QR novo (cada QR novo é uma "rodada"). Os erros da API já
 * aparecem no toast global; aqui fica só o "Tentar novamente".
 */
export function ModalConexaoCanal({
  canal,
  onFechar,
}: Readonly<{ canal: CanalWhatsapp; onFechar: () => void }>) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [rodada, setRodada] = useState(0);
  const conectar = useConectarCanal(canal.id);
  const consulta = useConsultaConexaoCanal(
    canal.id,
    rodada,
    conectar.isSuccess && conectar.variables === rodada,
  );
  const { mutate } = conectar;
  const iniciada = useRef<number | null>(null);

  useEffect(() => {
    if (iniciada.current === rodada) return;
    iniciada.current = rodada;
    mutate(rodada);
  }, [mutate, rodada]);

  function fechar() {
    // O conectar muda o status do canal (Aguardando QR, Conectado): o card precisa refletir.
    void queryClient.invalidateQueries({ queryKey: CHAVE_CANAIS_WHATSAPP });
    onFechar();
  }

  const numero = formatarTelefoneWhatsapp(canal.numero);
  const conexao = conectar.isPending ? undefined : consulta.data;
  const novaRodada = () => setRodada((atual) => atual + 1);

  function conteudo(): ReactNode {
    if (conectar.isError) {
      return (
        <Aviso
          tom="alerta"
          icone={<TriangleAlertIcon aria-hidden className="mt-0.5 size-4 shrink-0" />}
          acao={
            <Button
              type="button"
              variant="outline"
              className="justify-self-start"
              onClick={novaRodada}
            >
              {t('comum.tentarNovamente')}
            </Button>
          }
        >
          {t('agentesIa.conexao.erroConectar')}
        </Aviso>
      );
    }
    if (!conexao) return <Carregando>{t('agentesIa.conexao.gerandoQr')}</Carregando>;
    if (conexao.numeroDiferente) {
      return (
        <Aviso
          tom="alerta"
          icone={<TriangleAlertIcon aria-hidden className="mt-0.5 size-4 shrink-0" />}
          acao={
            <Button
              type="button"
              variant="outline"
              className="justify-self-start"
              onClick={novaRodada}
            >
              <RefreshCwIcon aria-hidden />
              {t('agentesIa.conexao.gerarNovoQr')}
            </Button>
          }
        >
          {t('agentesIa.conexao.numeroDiferente', { numero })}
        </Aviso>
      );
    }
    if (conexao.status === 'CONECTADO') {
      return (
        <Aviso
          tom="sucesso"
          icone={
            <CircleCheckIcon aria-hidden className="mt-0.5 size-4 shrink-0 text-emerald-600" />
          }
        >
          {t('agentesIa.conexao.conectado', { numero })}
        </Aviso>
      );
    }
    return (
      <div className="grid justify-items-center gap-4">
        {conexao.qrCode ? (
          <img
            src={conexao.qrCode}
            alt={t('agentesIa.conexao.qrAlt')}
            className="size-64 rounded-lg border bg-white p-2"
          />
        ) : (
          <Carregando>{t('agentesIa.conexao.aguardandoQr')}</Carregando>
        )}
        <ol className="grid list-decimal gap-1 justify-self-stretch pl-5 text-sm">
          <li>{t('agentesIa.conexao.passo1', { numero })}</li>
          <li>{t('agentesIa.conexao.passo2')}</li>
          <li>{t('agentesIa.conexao.passo3')}</li>
        </ol>
        {consulta.isError ? (
          <Aviso
            tom="alerta"
            icone={<TriangleAlertIcon aria-hidden className="mt-0.5 size-4 shrink-0" />}
            acao={
              <Button
                type="button"
                variant="outline"
                className="justify-self-start"
                onClick={() => void consulta.refetch()}
              >
                {t('comum.tentarNovamente')}
              </Button>
            }
          >
            {t('agentesIa.conexao.erroConsultar')}
          </Aviso>
        ) : (
          <Carregando>{t('agentesIa.conexao.aguardandoLeitura')}</Carregando>
        )}
      </div>
    );
  }

  return (
    <Modal
      aberto
      onAbertoChange={(aberto) => aberto || fechar()}
      titulo={t('agentesIa.conexao.titulo', { nome: canal.nome })}
      tamanho="sm"
      rodape={
        <Button type="button" variant="outline" onClick={fechar}>
          {t('comum.fechar')}
        </Button>
      }
    >
      <div className="grid gap-4 py-1">{conteudo()}</div>
    </Modal>
  );
}

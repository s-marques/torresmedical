import { toast } from 'sonner';
import {
  CONTA_PAGAR_ROTULO_STATUS_EXIBICAO,
  rotuloParcelaContaPagar,
  statusExibicaoContaPagar,
  type ContaPagar,
} from '@torres/shared';
import { ArrowLeftIcon, BanIcon, CheckCircle2Icon } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { ConfirmDialog } from '@/components/shared/ConfirmDialog';
import { PageHeader } from '@/components/shared/PageHeader';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import { formatarData } from '@/lib/formatar';
import { formatarMoeda } from '@/lib/forms/mascaras';
import { ItemDetalhe } from '../contas-financeiras/DetalheContaFinanceira';
import { ListaAnexosContaPagar } from './ListaAnexosContaPagar';
import { ModalRecusaContaPagar } from './ModalRecusaContaPagar';
import { formatarCompetencia } from './regras-conta-pagar';
import {
  useAprovarContaPagar,
  useBaixasContaPagar,
  useContasAguardandoAprovacao,
} from './use-contas-pagar';
import { baixarArquivoDoSistema } from './baixar-anexo';

function LinkComprovante({ arquivoId }: Readonly<{ arquivoId: string }>) {
  const { t } = useTranslation();
  return (
    <button
      type="button"
      onClick={() =>
        baixarArquivoDoSistema(arquivoId).catch(() =>
          toast.error(t('contasPagar.anexos.erroBaixar')),
        )
      }
      className="text-primary underline"
    >
      {t('contasPagar.anexos.comprovante')}
    </button>
  );
}

/** Comprovantes das baixas já registradas, quando houver (a baixa vem depois da aprovação). */
function ComprovantesDasBaixas({ contaId }: Readonly<{ contaId: string }>) {
  const { t } = useTranslation();
  const baixas = useBaixasContaPagar(contaId);
  const comComprovante = (baixas.data ?? []).filter((b) => b.comprovanteArquivoId);
  if (comComprovante.length === 0) return null;
  return (
    <section className="grid gap-2">
      <h3 className="text-sm font-medium">{t('contasPagar.anexos.comprovantesBaixa')}</h3>
      <ul className="grid gap-1 text-sm">
        {comComprovante.map((baixa) => (
          <li key={baixa.id} className="flex gap-2">
            <span>{formatarData(baixa.dataPagamento)}</span>
            <LinkComprovante arquivoId={baixa.comprovanteArquivoId as string} />
          </li>
        ))}
      </ul>
    </section>
  );
}

interface ConferenciaProps {
  conta: ContaPagar;
  onAprovar: () => void;
  onRecusar: () => void;
}

/** Dados da conta lado a lado com todos os documentos anexados, para conferir antes de decidir. */
function Conferencia({ conta, onAprovar, onRecusar }: Readonly<ConferenciaProps>) {
  const { t } = useTranslation();
  return (
    <section
      aria-label={t('contasPagar.aprovacaoTela.dados')}
      className="grid content-start gap-4 rounded-lg border p-4"
    >
      <h2 className="text-base font-semibold">{conta.descricao}</h2>
      <dl className="grid gap-3 sm:grid-cols-2">
        <ItemDetalhe rotulo={t('contasPagar.aprovacaoTela.campos.beneficiario')}>
          {conta.beneficiarioNome}
        </ItemDetalhe>
        <ItemDetalhe rotulo={t('contasPagar.aprovacaoTela.campos.valor')}>
          {formatarMoeda(Number(conta.valor))}
        </ItemDetalhe>
        <ItemDetalhe rotulo={t('contasPagar.aprovacaoTela.campos.vencimento')}>
          {formatarData(conta.dataVencimento)}
        </ItemDetalhe>
        <ItemDetalhe rotulo={t('contasPagar.aprovacaoTela.campos.status')}>
          {CONTA_PAGAR_ROTULO_STATUS_EXIBICAO[statusExibicaoContaPagar(conta)]}
        </ItemDetalhe>
        <ItemDetalhe rotulo={t('contasPagar.detalhe.parcela')}>
          {rotuloParcelaContaPagar(conta) || null}
        </ItemDetalhe>
        <ItemDetalhe rotulo={t('contasPagar.detalhe.competencia')}>
          {formatarCompetencia(conta.competencia)}
        </ItemDetalhe>
        <ItemDetalhe rotulo={t('contasPagar.detalhe.centroCusto')}>
          {conta.centroCustoNome}
        </ItemDetalhe>
        <ItemDetalhe rotulo={t('contasPagar.aprovacaoTela.campos.documento')}>
          {conta.documento}
        </ItemDetalhe>
        <ItemDetalhe rotulo={t('contasPagar.aprovacaoTela.campos.observacoes')}>
          {conta.observacoes}
        </ItemDetalhe>
      </dl>

      <section className="grid gap-2">
        <h3 className="text-sm font-medium">
          {t('contasPagar.aprovacaoTela.documentos', { count: conta.anexos.length })}
        </h3>
        {conta.anexos.length === 0 && (
          <p role="alert" className="text-sm text-destructive">
            {t('contasPagar.aprovacaoTela.semAnexos')}
          </p>
        )}
        <ListaAnexosContaPagar anexos={conta.anexos} />
      </section>
      <ComprovantesDasBaixas contaId={conta.id} />

      <p className="text-xs text-muted-foreground">{t('contasPagar.aprovacaoTela.proximoPasso')}</p>
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="outline" onClick={onRecusar}>
          <BanIcon aria-hidden />
          {t('contasPagar.aprovacao.recusar')}
        </Button>
        <Button type="button" onClick={onAprovar}>
          <CheckCircle2Icon aria-hidden />
          {t('contasPagar.aprovacao.aprovar')}
        </Button>
      </div>
    </section>
  );
}

/**
 * Tela de aprovação de Contas a Pagar (`/pagar/aprovacao`, issue #379): a gestora vê a fila das
 * contas aguardando aprovação e, para cada uma, os dados e todos os documentos anexados por quem
 * lançou. Aprova ou recusa (com motivo); a baixa continua em Contas a Pagar. A regra "quem lançou
 * não aprova" é da API.
 */
export default function AprovacaoContasPagarPage() {
  const { t } = useTranslation();
  const fila = useContasAguardandoAprovacao();
  const aprovar = useAprovarContaPagar();
  const [selecionadaId, setSelecionadaId] = useState<string | null>(null);
  const [aprovando, setAprovando] = useState<ContaPagar | null>(null);
  const [recusando, setRecusando] = useState<ContaPagar | null>(null);

  const contas = fila.data?.data ?? [];
  const selecionada = contas.find((conta) => conta.id === selecionadaId) ?? null;

  return (
    <div className="grid gap-6">
      <PageHeader
        titulo={t('contasPagar.aprovacaoTela.titulo')}
        descricao={t('contasPagar.aprovacaoTela.descricao')}
        acoes={
          <Button asChild variant="outline">
            <Link to="/pagar">
              <ArrowLeftIcon aria-hidden />
              {t('contasPagar.aprovacaoTela.voltar')}
            </Link>
          </Button>
        }
      />
      <div className="grid gap-4 lg:grid-cols-[minmax(16rem,1fr)_2fr]">
        <nav aria-label={t('contasPagar.aprovacaoTela.fila')} className="grid content-start gap-2">
          <h2 className="text-sm font-medium">
            {t('contasPagar.aprovacaoTela.fila')} ({contas.length})
          </h2>
          {fila.isLoading && <Skeleton className="h-24 w-full" />}
          {!fila.isLoading && contas.length === 0 && (
            <p className="text-sm text-muted-foreground">
              {t('contasPagar.aprovacaoTela.filaVazia')}
            </p>
          )}
          <ul className="grid gap-2">
            {contas.map((conta) => (
              <li key={conta.id}>
                <button
                  type="button"
                  aria-pressed={conta.id === selecionadaId}
                  onClick={() => setSelecionadaId(conta.id)}
                  className={cn(
                    'grid w-full gap-1 rounded-lg border p-3 text-left text-sm transition-colors hover:bg-muted/50',
                    conta.id === selecionadaId && 'border-primary bg-muted/50',
                  )}
                >
                  <span className="font-medium">{conta.descricao}</span>
                  <span className="text-muted-foreground">
                    {conta.beneficiarioNome ?? '-'} · {formatarMoeda(Number(conta.valor))}
                  </span>
                  <span className="text-muted-foreground">
                    {formatarData(conta.dataVencimento)} · {conta.anexos.length}{' '}
                    {t('contasPagar.anexos.titulo').toLowerCase()}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </nav>
        {selecionada ? (
          <Conferencia
            conta={selecionada}
            onAprovar={() => setAprovando(selecionada)}
            onRecusar={() => setRecusando(selecionada)}
          />
        ) : (
          <p className="rounded-lg border border-dashed p-6 text-sm text-muted-foreground">
            {t('contasPagar.aprovacaoTela.selecione')}
          </p>
        )}
      </div>
      {recusando && <ModalRecusaContaPagar conta={recusando} onFechar={() => setRecusando(null)} />}
      <ConfirmDialog
        aberto={aprovando !== null}
        onAbertoChange={(aberto) => aberto || setAprovando(null)}
        titulo={t('contasPagar.aprovacao.aprovarTitulo')}
        descricao={t('contasPagar.aprovacao.aprovarDescricao', {
          descricao: aprovando?.descricao ?? '',
        })}
        rotuloConfirmar={t('contasPagar.aprovacao.aprovar')}
        onConfirmar={() => (aprovando ? aprovar.mutateAsync(aprovando.id) : undefined)}
      />
    </div>
  );
}

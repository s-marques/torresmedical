import { useTranslation } from 'react-i18next';
import { formatarData } from '@/lib/formatar';
import { formatarMoeda } from '@/lib/forms/mascaras';

interface ParcelaDoGrupo {
  id: string;
  numero: number;
  dataVencimento: string;
  valor: string;
}

export interface ParcelasDoGrupoProps<P extends ParcelaDoGrupo> {
  /** Raiz das chaves de tradução da tela (`contasPagar` ou `contasReceber`). */
  prefixoI18n: 'contasPagar' | 'contasReceber';
  /** Título aberto no detalhe: a linha dele fica destacada. */
  contaId: string;
  /** Parcelas do mesmo grupo (some quando há menos de duas). */
  parcelas: readonly P[];
  /** "3/12", ou vazio quando o título não tem parcelamento informado. */
  rotuloParcela: (parcela: P) => string;
  rotuloStatus: (parcela: P) => string;
}

/** Tabela das parcelas geradas juntas, no detalhe de Contas a Pagar e de Contas a Receber. */
export function ParcelasDoGrupo<P extends ParcelaDoGrupo>({
  prefixoI18n,
  contaId,
  parcelas,
  rotuloParcela,
  rotuloStatus,
}: Readonly<ParcelasDoGrupoProps<P>>) {
  const { t } = useTranslation();
  if (parcelas.length < 2) return null;
  const cabecalhos = [
    `${prefixoI18n}.colunas.parcela`,
    `${prefixoI18n}.detalhe.parcelaVencimento`,
    `${prefixoI18n}.detalhe.parcelaValor`,
    `${prefixoI18n}.detalhe.parcelaStatus`,
  ];
  return (
    <div className="mt-4 grid gap-2">
      <h3 className="text-sm font-medium">{t(`${prefixoI18n}.detalhe.parcelasDoGrupo`)}</h3>
      <div className="overflow-x-auto rounded-lg border text-sm">
        <table className="w-full">
          <thead className="bg-muted/50 text-left">
            <tr>
              {cabecalhos.map((chave) => (
                <th key={chave} className="px-3 py-2 font-medium">
                  {t(chave)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {parcelas.map((parcela) => (
              <tr
                key={parcela.id}
                className={parcela.id === contaId ? 'border-t bg-muted/30' : 'border-t'}
              >
                <td className="px-3 py-2">{rotuloParcela(parcela) || `#${parcela.numero}`}</td>
                <td className="px-3 py-2">{formatarData(parcela.dataVencimento)}</td>
                <td className="px-3 py-2">{formatarMoeda(Number(parcela.valor))}</td>
                <td className="px-3 py-2">{rotuloStatus(parcela)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

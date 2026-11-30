import { CONTRATO_INDICE_REAJUSTE_ROTULOS, type ContratoSala } from '@torres/shared';
import { TrendingUpIcon } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { SePermitido } from '@/components/shared/SePermitido';
import { Button } from '@/components/ui/button';
import { formatarData, formatarDataHora } from '@/lib/formatar';
import { formatarMoeda } from '@/lib/forms/mascaras';
import { formatoNumero } from '@/lib/i18n';
import { ModalReajusteContrato } from './ModalReajusteContrato';
import { useReajustesContrato } from './use-reajustes-contrato';

function Linha({ rotulo, valor }: Readonly<{ rotulo: string; valor: string }>) {
  return (
    <div className="flex items-start justify-between gap-4 border-b py-2 text-sm">
      <dt className="text-muted-foreground">{rotulo}</dt>
      <dd className="text-right font-medium">{valor}</dd>
    </div>
  );
}

function formatarPercentual(valor: number): string {
  return `${formatoNumero({ maximumFractionDigits: 4 }).format(valor)}%`;
}

/**
 * Seção "Reajuste" do detalhe do contrato (issue #168): periodicidade, data-base, próxima data e
 * o histórico de valores, com o botão "Aplicar reajuste" para o contrato ativo.
 */
export function SecaoReajuste({ contrato }: Readonly<{ contrato: ContratoSala }>) {
  const { t } = useTranslation();
  const [aplicando, setAplicando] = useState(false);
  const historico = useReajustesContrato(contrato.id);
  const semPrevisao = t('contratoReajuste.semPrevisao');

  return (
    <section className="mt-4" aria-label={t('contratoReajuste.secao')}>
      <div className="mb-1 flex items-center justify-between gap-2">
        <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
          {t('contratoReajuste.secao')}
        </h3>
        {contrato.status === 'ATIVO' && (
          <SePermitido permissao="gestao-profissionais.salas.editar">
            <Button type="button" variant="outline" size="sm" onClick={() => setAplicando(true)}>
              <TrendingUpIcon aria-hidden />
              {t('contratoReajuste.aplicar')}
            </Button>
          </SePermitido>
        )}
      </div>
      <dl>
        <Linha
          rotulo={t('contratoReajuste.periodicidade')}
          valor={
            contrato.periodicidadeMeses === null
              ? semPrevisao
              : t('contratoReajuste.periodicidadeMeses', { count: contrato.periodicidadeMeses })
          }
        />
        <Linha
          rotulo={t('contratoReajuste.dataBase')}
          valor={formatarData(contrato.dataBaseReajuste)}
        />
        <Linha
          rotulo={t('contratoReajuste.proximo')}
          valor={
            contrato.proximoReajusteEm ? formatarData(contrato.proximoReajusteEm) : semPrevisao
          }
        />
      </dl>
      <h4 className="mt-3 mb-1 text-sm font-medium">{t('contratoReajuste.historico.titulo')}</h4>
      {historico.isPending && (
        <p className="text-sm text-muted-foreground">{t('comum.carregando')}</p>
      )}
      {historico.data?.data.length === 0 && (
        <p className="text-sm text-muted-foreground">{t('contratoReajuste.historico.vazio')}</p>
      )}
      {historico.data && historico.data.data.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-left text-xs text-muted-foreground">
                <th className="py-1 pr-2 font-medium">
                  {t('contratoReajuste.historico.vigencia')}
                </th>
                <th className="py-1 pr-2 text-right font-medium">
                  {t('contratoReajuste.historico.percentual')}
                </th>
                <th className="py-1 pr-2 text-right font-medium">
                  {t('contratoReajuste.historico.valorAnterior')}
                </th>
                <th className="py-1 pr-2 text-right font-medium">
                  {t('contratoReajuste.historico.valorNovo')}
                </th>
                <th className="py-1 font-medium">{t('contratoReajuste.historico.usuario')}</th>
              </tr>
            </thead>
            <tbody>
              {historico.data.data.map((r) => (
                <tr key={r.id} className="border-b align-top">
                  <td className="py-1 pr-2">
                    {formatarData(r.vigenciaEm)}
                    <span className="block text-xs text-muted-foreground">
                      {CONTRATO_INDICE_REAJUSTE_ROTULOS[r.indice]}
                    </span>
                  </td>
                  <td className="py-1 pr-2 text-right">{formatarPercentual(r.percentual)}</td>
                  <td className="py-1 pr-2 text-right">{formatarMoeda(r.valorAnterior)}</td>
                  <td className="py-1 pr-2 text-right font-medium">{formatarMoeda(r.valorNovo)}</td>
                  <td className="py-1">
                    {r.usuarioNome ?? '-'}
                    <span className="block text-xs text-muted-foreground">
                      {formatarDataHora(r.createdAt)}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {aplicando && (
        <ModalReajusteContrato contrato={contrato} onFechar={() => setAplicando(false)} />
      )}
    </section>
  );
}

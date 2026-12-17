import type { ContratoSala } from '@torres/shared';
import { useTranslation } from 'react-i18next';
import { formatarMoeda } from '@/lib/forms/mascaras';
import { useVouchersContrato } from './use-contratos-sala';

/**
 * Vouchers da permuta no detalhe do contrato (issue #388): total, usados, saldo e o valor
 * equivalente já consumido. Indicador gerencial, sem relação com cobrança.
 */
export function SecaoVouchers({ contrato }: Readonly<{ contrato: ContratoSala }>) {
  const { t } = useTranslation();
  const { data } = useVouchersContrato(contrato.permuta ? contrato.id : null);
  const resumo = data?.resumo;
  if (!contrato.permuta || !resumo) return null;

  const linhas = [
    { rotulo: t('voucherPermuta.resumoContrato.total'), valor: String(resumo.total) },
    { rotulo: t('voucherPermuta.resumoContrato.usados'), valor: String(resumo.usados) },
    { rotulo: t('voucherPermuta.resumoContrato.saldo'), valor: String(resumo.saldo) },
    {
      rotulo: t('voucherPermuta.resumoContrato.valorConsumido'),
      valor: formatarMoeda(resumo.valorConsumido),
    },
    {
      rotulo: t('voucherPermuta.resumoContrato.valorTotal'),
      valor: formatarMoeda(resumo.valorTotal),
    },
  ];
  return (
    <section className="mt-4">
      <h3 className="mb-1 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
        {t('voucherPermuta.resumoContrato.titulo')} ({formatarMoeda(resumo.valorVoucher)} ×{' '}
        {resumo.vouchersMensais}/{t('voucherPermuta.campos.porMes')})
      </h3>
      <dl>
        {linhas.map(({ rotulo, valor }) => (
          <div
            key={rotulo}
            className="flex items-start justify-between gap-4 border-b py-2 text-sm"
          >
            <dt className="text-muted-foreground">{rotulo}</dt>
            <dd className="text-right font-medium">{valor}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

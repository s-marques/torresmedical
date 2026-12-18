import type { ContratoSala } from '@torres/shared';
import { useTranslation } from 'react-i18next';
import { formatarMoeda } from '@/lib/forms/mascaras';
import { formatarData, formatarDataHora } from '@/lib/formatar';
import { useVouchersContrato } from './use-contratos-sala';

/**
 * Vouchers da permuta no detalhe do contrato (issue #388): total, usados, saldo e o valor
 * equivalente já consumido. Indicador gerencial, sem relação com cobrança.
 */
export function SecaoVouchers({ contrato }: Readonly<{ contrato: ContratoSala }>) {
  const { t } = useTranslation();
  const { data } = useVouchersContrato(contrato.permuta ? contrato.id : null);
  const resumo = data?.resumo;
  const extrato = data?.extrato ?? [];
  if (!contrato.permuta || !resumo) return null;

  const linhas = [
    { rotulo: t('voucherPermuta.resumoContrato.total'), valor: String(resumo.total) },
    { rotulo: t('voucherPermuta.resumoContrato.usados'), valor: String(resumo.usados) },
    ...(resumo.anteriores > 0
      ? [
          {
            rotulo: t('voucherPermuta.resumoContrato.anteriores'),
            valor: String(resumo.anteriores),
          },
        ]
      : []),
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
      <h4 className="mt-4 mb-1 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
        {t('voucherPermuta.extrato.titulo')}
      </h4>
      {extrato.length === 0 ? (
        <p className="py-2 text-sm text-muted-foreground">{t('voucherPermuta.extrato.vazio')}</p>
      ) : (
        <div className="max-h-64 overflow-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-left text-muted-foreground">
                <th className="py-1 pr-3 font-medium">{t('voucherPermuta.extrato.numero')}</th>
                <th className="py-1 pr-3 font-medium">{t('voucherPermuta.extrato.data')}</th>
                <th className="py-1 pr-3 font-medium">{t('voucherPermuta.extrato.atendimento')}</th>
                <th className="py-1 pr-3 text-right font-medium">
                  {t('voucherPermuta.extrato.valor')}
                </th>
                <th className="py-1 font-medium">{t('voucherPermuta.extrato.situacao')}</th>
              </tr>
            </thead>
            <tbody>
              {extrato.map((uso) => (
                <tr key={uso.id} className="border-b">
                  <td className="py-1 pr-3">{uso.numero}</td>
                  <td className="py-1 pr-3">{formatarData(uso.usadoEm)}</td>
                  <td className="py-1 pr-3">#{uso.agendamentoNumero}</td>
                  <td className="py-1 pr-3 text-right">{formatarMoeda(uso.valor)}</td>
                  <td className="py-1">
                    {uso.estornadoEm
                      ? t('voucherPermuta.extrato.estornado', {
                          data: formatarDataHora(uso.estornadoEm),
                        })
                      : t('voucherPermuta.extrato.ativo')}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

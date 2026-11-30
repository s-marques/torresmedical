import { useTranslation } from 'react-i18next';
import { ReportPage } from '@/components/shared/report-page/ReportPage';

/**
 * Relatórios Regulatórios (`/regulatorio/relatorios`,
 * docs/inventario/telas/regulatorio-qualidade-relatorios.md). Os relatórios REG-01 a REG-04
 * vêm da API (`RelatoriosRegulatorio`).
 */
export default function RelatoriosRegulatorioPage() {
  const { t } = useTranslation();
  return (
    <ReportPage
      tela="regulatorio-qualidade.relatorios"
      titulo={t('relatoriosRegulatorio.titulo')}
      descricao={t('relatoriosRegulatorio.descricao')}
      breadcrumb={[
        { rotulo: t('relatoriosRegulatorio.painel'), para: '/' },
        { rotulo: t('relatoriosRegulatorio.modulo') },
        { rotulo: t('relatoriosRegulatorio.relatorios') },
      ]}
    />
  );
}

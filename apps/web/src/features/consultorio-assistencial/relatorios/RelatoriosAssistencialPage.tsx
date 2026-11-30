import { useTranslation } from 'react-i18next';
import { ReportPage } from '@/components/shared/report-page/ReportPage';

/**
 * Relatórios Assistenciais (`/assistencial/relatorios`,
 * docs/inventario/telas/consultorio-assistencial-relatorios.md). Os relatórios ASS-01 a ASS-08
 * vêm da API (`RelatoriosAssistencial`); o ASS-03 (Intercorrências) ainda não existe.
 */
export default function RelatoriosAssistencialPage() {
  const { t } = useTranslation();
  return (
    <ReportPage
      tela="consultorio-assistencial.relatorios"
      titulo={t('relatoriosAssistencial.titulo')}
      descricao={t('relatoriosAssistencial.descricao')}
      breadcrumb={[
        { rotulo: t('relatoriosAssistencial.painel'), para: '/' },
        { rotulo: t('relatoriosAssistencial.modulo') },
        { rotulo: t('relatoriosAssistencial.relatorios') },
      ]}
    />
  );
}

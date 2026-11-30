import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { PageHeader } from '@/components/shared/PageHeader';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { AbaConfiguracao } from './AbaConfiguracao';
import { AbaNotasFiscais } from './AbaNotasFiscais';

/**
 * Fiscal (`/fiscal`, docs/inventario/telas/regulatorio-qualidade-fiscal.md): abas Notas Fiscais e
 * Configuração. A emissão de NFSe e NFe/NFCe (botões do cabeçalho e abas de emissão) fica para a
 * issue de emissão fiscal (#280).
 */
export default function FiscalPage() {
  const { t } = useTranslation();
  const [aba, setAba] = useState('notas');

  return (
    <div className="grid gap-6">
      <PageHeader titulo={t('fiscal.titulo')} descricao={t('fiscal.descricao')} />
      <Tabs value={aba} onValueChange={setAba}>
        <TabsList>
          <TabsTrigger value="notas">{t('fiscal.abas.notas')}</TabsTrigger>
          <TabsTrigger value="configuracao">{t('fiscal.abas.configuracao')}</TabsTrigger>
        </TabsList>
        <TabsContent value="notas">
          <AbaNotasFiscais />
        </TabsContent>
        <TabsContent value="configuracao">
          <AbaConfiguracao />
        </TabsContent>
      </Tabs>
    </div>
  );
}

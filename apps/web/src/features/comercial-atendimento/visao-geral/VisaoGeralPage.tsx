import { CRM_PERIODO_PADRAO, CRM_PERIODOS_DIAS, type CrmEventoTipo } from '@torres/shared';
import {
  BriefcaseIcon,
  CheckCircleIcon,
  MailIcon,
  MapPinIcon,
  PhoneIcon,
  TargetIcon,
  TrophyIcon,
  UsersIcon,
  WalletIcon,
  XCircleIcon,
  type LucideIcon,
} from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { PageHeader } from '@/components/shared/PageHeader';
import { SePermitido } from '@/components/shared/SePermitido';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { formatarDataHora } from '@/lib/formatar';
import { formatarMoeda } from '@/lib/forms/mascaras';
import { FunilResumo } from './FunilResumo';
import { RetornosMarcados } from './RetornosMarcados';
import { useVisaoGeral } from './use-visao-geral';

const ICONES: Record<CrmEventoTipo, LucideIcon> = {
  ATIVIDADE: CheckCircleIcon,
  PRIMEIRO_CONTATO: PhoneIcon,
  VISITA: MapPinIcon,
  PROPOSTA: MailIcon,
  CONTRATO: BriefcaseIcon,
  GANHO: TrophyIcon,
  PERDIDO: XCircleIcon,
};

function Indicador({
  id,
  icone: Icone,
  rotulo,
  valor,
}: Readonly<{ id: string; icone: LucideIcon; rotulo: string; valor: string | number }>) {
  return (
    <Card className="py-4" data-testid={`indicador-${id}`}>
      <CardContent className="flex items-center gap-3 px-4">
        <span className="rounded-lg bg-primary/10 p-2 text-primary">
          <Icone aria-hidden className="size-5" />
        </span>
        <div>
          <p className="text-sm text-muted-foreground">{rotulo}</p>
          <p className="text-xl font-semibold">{valor}</p>
        </div>
      </CardContent>
    </Card>
  );
}

/** Visão Geral do CRM (`/crm/visao-geral`, issue #426): reúne Pipeline, Negócios e Atividades. */
export default function VisaoGeralPage() {
  const { t } = useTranslation();
  const [dias, setDias] = useState<number>(CRM_PERIODO_PADRAO);
  const resumo = useVisaoGeral(dias);
  const dados = resumo.data;

  return (
    <div className="grid gap-4">
      <PageHeader
        titulo={t('crmVisaoGeral.titulo')}
        descricao={t('crmVisaoGeral.descricao')}
        acoes={
          <Select value={String(dias)} onValueChange={(v) => setDias(Number(v))}>
            <SelectTrigger aria-label={t('crmVisaoGeral.periodo')} className="w-44">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {CRM_PERIODOS_DIAS.map((opcao) => (
                <SelectItem key={opcao} value={String(opcao)}>
                  {t('crmVisaoGeral.ultimosDias', { total: opcao })}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        }
      />
      {resumo.isError && (
        <Alert variant="destructive">
          <AlertDescription>{t('crmVisaoGeral.erroCarregar')}</AlertDescription>
        </Alert>
      )}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Indicador
          id="leads"
          icone={UsersIcon}
          rotulo={t('crmVisaoGeral.indicadores.leads')}
          valor={dados?.leads ?? '-'}
        />
        <Indicador
          id="negociacao"
          icone={BriefcaseIcon}
          rotulo={t('crmVisaoGeral.indicadores.emNegociacao')}
          valor={dados?.emNegociacao ?? '-'}
        />
        <Indicador
          id="funil"
          icone={WalletIcon}
          rotulo={t('crmVisaoGeral.indicadores.noFunil')}
          valor={dados ? formatarMoeda(Number(dados.valorNoFunil)) : '-'}
        />
        <Indicador
          id="fechados"
          icone={TargetIcon}
          rotulo={t('crmVisaoGeral.indicadores.fechados')}
          valor={dados?.fechados ?? '-'}
        />
      </div>
      <SePermitido permissao="comercial-atendimento.pipeline.ver">
        <FunilResumo />
      </SePermitido>
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>{t('crmVisaoGeral.atividadeRecente.titulo')}</CardTitle>
          </CardHeader>
          <CardContent>
            {dados?.atividadeRecente.length === 0 && (
              <p className="text-sm text-muted-foreground">
                {t('crmVisaoGeral.atividadeRecente.vazio')}
              </p>
            )}
            <ul className="divide-y">
              {dados?.atividadeRecente.map((evento) => {
                const Icone = ICONES[evento.tipo];
                return (
                  <li key={evento.id} className="flex items-center gap-3 py-2">
                    <Icone aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                    <p className="min-w-0 flex-1 text-sm">
                      {t(`crmVisaoGeral.eventos.${evento.tipo}`, { titulo: evento.titulo })}
                    </p>
                    <time dateTime={evento.ocorridoEm} className="text-xs text-muted-foreground">
                      {formatarDataHora(evento.ocorridoEm)}
                    </time>
                  </li>
                );
              })}
            </ul>
          </CardContent>
        </Card>
        <SePermitido permissao="comercial-atendimento.atividades.ver">
          <RetornosMarcados />
        </SePermitido>
      </div>
    </div>
  );
}

import type { AuditAction, Paciente, PacienteHistoricoItem } from '@torres/shared';
import { useTranslation } from 'react-i18next';
import { Modal } from '@/components/shared/Modal';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { usePermissao } from '@/lib/auth/use-sessao';
import { formatarDataHora } from '@/lib/formatar';
import { camposAlterados } from './formatadores';
import { useAlteracoesPaciente, useHistoricoPaciente } from './use-pacientes';

const ACOES_AUDITORIA: Record<AuditAction, string> = {
  CREATE: 'cadastro',
  UPDATE: 'alteracao',
  DELETE: 'exclusao',
  EXPORT: 'exportacao',
};

export interface HistoricoPacienteProps {
  paciente: Paciente;
  onFechar: () => void;
}

/**
 * Modal "Histórico" (issue #386): os agendamentos e atendimentos do paciente, do mais recente ao
 * mais antigo. Quem pode ver a auditoria tem também a aba "Alterações do cadastro" (audit_log).
 */
export function HistoricoPaciente({ paciente, onFechar }: Readonly<HistoricoPacienteProps>) {
  const { t } = useTranslation();
  const veAuditoria = usePermissao('configuracoes-gestao.auditoria.ver');
  return (
    <Modal
      aberto
      onAbertoChange={(aberto) => aberto || onFechar()}
      titulo={t('pacientes.historico.titulo', { nome: paciente.nome })}
      tamanho="lg"
      rodape={
        <Button type="button" variant="outline" onClick={onFechar}>
          {t('comum.fechar')}
        </Button>
      }
    >
      {veAuditoria ? (
        <Tabs defaultValue="atendimentos">
          <TabsList>
            <TabsTrigger value="atendimentos">
              {t('pacientes.historico.abaAtendimentos')}
            </TabsTrigger>
            <TabsTrigger value="alteracoes">{t('pacientes.historico.abaAlteracoes')}</TabsTrigger>
          </TabsList>
          <TabsContent value="atendimentos" className="pt-4">
            <LinhaDoTempo pacienteId={paciente.id} />
          </TabsContent>
          <TabsContent value="alteracoes" className="pt-4">
            <AlteracoesCadastro pacienteId={paciente.id} />
          </TabsContent>
        </Tabs>
      ) : (
        <LinhaDoTempo pacienteId={paciente.id} />
      )}
    </Modal>
  );
}

function Estado({
  carregando,
  erro,
  vazio,
  mensagemVazio,
}: Readonly<{ carregando: boolean; erro: boolean; vazio: boolean; mensagemVazio: string }>) {
  const { t } = useTranslation();
  if (carregando) return <p className="text-sm text-muted-foreground">{t('comum.carregando')}</p>;
  if (erro) {
    return (
      <p role="alert" className="text-sm text-destructive">
        {t('pacientes.historico.erroCarregar')}
      </p>
    );
  }
  if (vazio) return <p className="text-sm text-muted-foreground">{mensagemVazio}</p>;
  return null;
}

function LinhaDoTempo({ pacienteId }: Readonly<{ pacienteId: string }>) {
  const { t } = useTranslation();
  const consulta = useHistoricoPaciente(pacienteId);
  const itens = consulta.data?.data ?? [];
  return (
    <>
      <Estado
        carregando={consulta.isPending}
        erro={consulta.isError}
        vazio={consulta.isSuccess && itens.length === 0}
        mensagemVazio={t('pacientes.historico.vazio')}
      />
      {itens.length > 0 && (
        <ol
          aria-label={t('pacientes.historico.abaAtendimentos')}
          className="grid max-h-[60vh] gap-3 overflow-y-auto"
        >
          {itens.map((item) => (
            <ItemHistorico key={item.id} item={item} />
          ))}
        </ol>
      )}
    </>
  );
}

const STATUS_DESTAQUE: Record<string, 'default' | 'secondary' | 'destructive' | 'outline'> = {
  ATENDIDO: 'default',
  CANCELADO: 'destructive',
  FALTOU: 'destructive',
};

function ItemHistorico({ item }: Readonly<{ item: PacienteHistoricoItem }>) {
  const { t } = useTranslation();
  const { agendamento, atendimento } = item;
  const detalhes = [
    item.profissional,
    agendamento?.tipoAgendamento,
    agendamento?.procedimento,
    agendamento?.sala,
  ].filter(Boolean);
  return (
    <li className="rounded-md border p-3 text-sm" data-testid="historico-item">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <strong>
            {agendamento
              ? t('pacientes.historico.agendamento', { numero: agendamento.numero })
              : t('pacientes.historico.atendimento')}
          </strong>
          {agendamento && (
            <Badge variant={STATUS_DESTAQUE[agendamento.status] ?? 'secondary'}>
              {t(`pacientes.historico.statusAgendamento.${agendamento.status}`)}
            </Badge>
          )}
        </div>
        <time dateTime={item.data} className="text-muted-foreground">
          {formatarDataHora(item.data)}
        </time>
      </div>
      {detalhes.length > 0 && <p className="mt-1 text-muted-foreground">{detalhes.join(' · ')}</p>}
      {atendimento && (
        <p className="mt-1 text-muted-foreground">
          {t('pacientes.historico.resumoAtendimento', {
            tipo: atendimento.tipo
              ? t(`pacientes.historico.tipoAtendimento.${atendimento.tipo}`)
              : t('pacientes.historico.atendimento'),
            status: t(`pacientes.historico.statusAtendimento.${atendimento.status}`),
          })}
        </p>
      )}
    </li>
  );
}

function AlteracoesCadastro({ pacienteId }: Readonly<{ pacienteId: string }>) {
  const { t } = useTranslation();
  const consulta = useAlteracoesPaciente(pacienteId);
  const itens = consulta.data?.data ?? [];
  return (
    <>
      <Estado
        carregando={consulta.isPending}
        erro={consulta.isError}
        vazio={consulta.isSuccess && itens.length === 0}
        mensagemVazio={t('pacientes.historico.semAlteracoes')}
      />
      {itens.length > 0 && (
        <ol aria-label={t('pacientes.historico.abaAlteracoes')} className="grid gap-3">
          {itens.map((item) => {
            const campos = item.action === 'UPDATE' ? camposAlterados(item) : [];
            return (
              <li key={item.id} className="rounded-md border p-3 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <strong>{t(`pacientes.historico.acoes.${ACOES_AUDITORIA[item.action]}`)}</strong>
                  <time dateTime={item.occurredAt} className="text-muted-foreground">
                    {formatarDataHora(item.occurredAt)}
                  </time>
                </div>
                {campos.length > 0 && (
                  <p className="mt-1 text-muted-foreground">
                    {t('pacientes.historico.campos', { campos: campos.join(', ') })}
                  </p>
                )}
              </li>
            );
          })}
        </ol>
      )}
    </>
  );
}

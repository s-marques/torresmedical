import {
  createAgendamentoSchema,
  RECORRENCIA_OCORRENCIAS_MAX,
  RECORRENCIA_OCORRENCIAS_MIN,
  type AgendamentoFormulario,
} from '@torres/shared';
import { PlusIcon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { FormAcoes } from '@/components/shared/form/FormAcoes';
import { FormField } from '@/components/shared/form/FormField';
import { FormLayout } from '@/components/shared/form/FormLayout';
import { useFormulario } from '@/components/shared/form/use-formulario';
import { Modal } from '@/components/shared/Modal';
import { SePermitido } from '@/components/shared/SePermitido';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { useItemLookup } from '@/lib/api/lookups';
import { hojeISO } from '@/lib/datas';
import { partesNaClinica } from '@/lib/fuso-clinica';
import { ModalPaciente } from '../pacientes/ModalPaciente';
import { useCriarAgendamento, useSalaSugerida } from './use-agenda';

const ID_FORMULARIO = 'form-novo-agendamento';

export interface ModalNovoAgendamentoProps {
  /** Data inicial do campo Data (padrão: hoje). */
  data?: string;
  /** Hora e sala iniciais (padrão: a hora cheia atual e nenhuma sala). Vêm da Agenda matricial (#137). */
  hora?: string;
  salaId?: string;
  onFechar: () => void;
}

/** Hora cheia atual (`16:00`) no relógio da clínica, valor inicial do campo Hora. */
function horaCheia(agora = new Date()): string {
  return `${String(partesNaClinica(agora).hora).padStart(2, '0')}:00`;
}

/** Modal "Novo Agendamento" (campos e padrões do print do inventário). */
export function ModalNovoAgendamento({
  data,
  hora: horaInicial,
  salaId,
  onFechar,
}: Readonly<ModalNovoAgendamentoProps>) {
  const { t } = useTranslation();
  const criar = useCriarAgendamento();
  const form = useFormulario(createAgendamentoSchema, {
    defaultValues: {
      pacienteId: null,
      profissionalId: null,
      salaId: salaId ?? null,
      data: data ?? hojeISO(),
      hora: horaInicial ?? horaCheia(),
      duracaoMinutos: 30,
      tipoAgendamentoId: null,
      valor: null,
      convenio: false,
      produtoId: null,
      convenioFormaPagamentoId: null,
      pacoteId: null,
      recorrencia: null,
      observacoes: '',
    } as unknown as AgendamentoFormulario,
  });

  const [profissionalId, dia, hora] = useWatch({
    control: form.control,
    name: ['profissionalId', 'data', 'hora'],
  }) as [string | null, string, string];
  const salaAtual = useWatch({ control: form.control, name: 'salaId' }) as string | null;
  const [tipoId, pacienteId, convenio] = useWatch({
    control: form.control,
    name: ['tipoAgendamentoId', 'pacienteId', 'convenio'],
  }) as [string | null, string | null, boolean];
  const [recorrente, setRecorrente] = useState(false);
  const [novoPaciente, setNovoPaciente] = useState(false);

  /** Paciente cadastrado (ou escolhido no alerta de duplicidade) já entra no agendamento. */
  function selecionarPaciente(id: string) {
    form.setValue('pacienteId', id, { shouldValidate: true, shouldDirty: true });
    setNovoPaciente(false);
  }

  // Procedimento e pacote só existem quando o tipo permite (flags do lookup do tipo, #287).
  const tipo = useItemLookup('tipos-agendamento', tipoId);
  const tipoPronto = !tipoId || tipo.data !== undefined;
  const permiteProcedimento = Boolean(tipoId) && tipo.data?.meta?.permiteProcedimento === true;
  const permitePacote = Boolean(tipoId) && tipo.data?.meta?.permitePacote === true;
  useEffect(() => {
    if (!tipoPronto) return;
    if (!permiteProcedimento) form.setValue('produtoId', null);
    if (!permitePacote) form.setValue('pacoteId', null);
  }, [tipoPronto, permiteProcedimento, permitePacote, form]);
  // O pacote é do paciente: trocar o paciente descarta o pacote escolhido.
  useEffect(() => {
    form.setValue('pacoteId', null);
  }, [pacienteId, form]);
  useEffect(() => {
    if (!convenio) form.setValue('convenioFormaPagamentoId', null);
  }, [convenio, form]);

  function alternarRecorrencia(marcado: boolean) {
    setRecorrente(marcado);
    form.setValue('recorrencia', marcado ? { frequencia: 'SEMANAL', ocorrencias: 4 } : null, {
      shouldValidate: form.formState.isSubmitted,
    });
  }
  const sugerida = useSalaSugerida(profissionalId, dia, hora).data?.salaId ?? null;
  const ultimaSugestao = useRef<string | null>(null);

  // A sala do contrato do profissional vem preenchida, mas uma sala escolhida à mão não é trocada.
  useEffect(() => {
    if (!sugerida) return;
    const atual = form.getValues('salaId') as string | null;
    if (atual && atual !== ultimaSugestao.current) return;
    form.setValue('salaId', sugerida, { shouldValidate: form.formState.isSubmitted });
    ultimaSugestao.current = sugerida;
  }, [sugerida, form]);

  return (
    <Modal
      aberto
      onAbertoChange={(aberto) => aberto || onFechar()}
      titulo="Novo Agendamento"
      rodape={
        <FormAcoes
          form={form}
          formId={ID_FORMULARIO}
          rotuloEnviar="Agendar"
          onCancelar={onFechar}
        />
      }
    >
      <FormLayout
        id={ID_FORMULARIO}
        form={form}
        acoes={null}
        colunas={2}
        onSubmit={async (valores) => {
          await criar.mutateAsync(valores);
          onFechar();
        }}
      >
        <div className="flex items-end gap-2 sm:col-span-2">
          <FormField
            name="pacienteId"
            label="Paciente"
            tipo="entidade"
            entidade="pacientes"
            placeholder="Buscar paciente por nome…"
            obrigatorio
            className="min-w-0 flex-1"
          />
          <SePermitido permissao="comercial-atendimento.pacientes.criar">
            <Button
              type="button"
              variant="outline"
              aria-label={t('agenda.novoPaciente.rotulo')}
              onClick={() => setNovoPaciente(true)}
            >
              <PlusIcon aria-hidden />
              {t('agenda.novoPaciente.acao')}
            </Button>
          </SePermitido>
        </div>
        <FormField
          name="profissionalId"
          label="Profissional"
          tipo="entidade"
          entidade="profissionais"
          obrigatorio
          className="sm:col-span-2"
        />
        <FormField
          name="salaId"
          label={t('agenda.campos.sala')}
          tipo="entidade"
          entidade="salas"
          placeholder={t('agenda.sala.placeholder')}
          descricao={sugerida && salaAtual === sugerida ? t('agenda.sala.sugerida') : undefined}
          obrigatorio
          className="sm:col-span-2"
        />
        <FormField name="data" label="Data" tipo="data" />
        <FormField name="hora" label="Hora" tipo="hora" />
        <FormField name="duracaoMinutos" label="Duração (min)" tipo="numero" />
        <FormField
          name="tipoAgendamentoId"
          label="Tipo"
          tipo="entidade"
          entidade="tipos-agendamento"
        />
        <FormField name="valor" label="Valor (R$)" tipo="moeda" placeholder="0.00" />
        <FormField name="convenio" label="Convênio" tipo="checkbox" className="self-end" />
        {convenio && (
          <FormField
            name="convenioFormaPagamentoId"
            label={t('agenda.campos.convenioQual')}
            tipo="entidade"
            entidade="formas-pagamento"
            filtros={{ convenios: 'true' }}
            className="sm:col-span-2"
          />
        )}
        {permiteProcedimento && (
          <FormField
            name="produtoId"
            label={t('agenda.campos.procedimento')}
            tipo="entidade"
            entidade="produtos"
            className="sm:col-span-2"
          />
        )}
        {permitePacote && (
          <FormField
            name="pacoteId"
            label={t('agenda.campos.pacote')}
            tipo="entidade"
            entidade="pacotes"
            filtros={{ pacienteId: pacienteId ?? undefined }}
            disabled={!pacienteId}
            descricao={pacienteId ? undefined : t('agenda.pacote.semPaciente')}
            className="sm:col-span-2"
          />
        )}
        <div className="flex items-center gap-2 sm:col-span-2">
          <Checkbox
            id="agendamento-recorrente"
            checked={recorrente}
            onCheckedChange={(marcado) => alternarRecorrencia(marcado === true)}
          />
          <Label htmlFor="agendamento-recorrente">{t('agenda.recorrencia.titulo')}</Label>
        </div>
        {recorrente && (
          <>
            <FormField
              name="recorrencia.frequencia"
              label={t('agenda.recorrencia.frequencia')}
              tipo="select"
              opcoes={[
                { valor: 'SEMANAL', rotulo: t('agenda.recorrencia.semanal') },
                { valor: 'QUINZENAL', rotulo: t('agenda.recorrencia.quinzenal') },
              ]}
            />
            <FormField
              name="recorrencia.ocorrencias"
              label={t('agenda.recorrencia.ocorrencias')}
              tipo="numero"
              descricao={t('agenda.recorrencia.ajuda', {
                min: RECORRENCIA_OCORRENCIAS_MIN,
                max: RECORRENCIA_OCORRENCIAS_MAX,
              })}
            />
          </>
        )}
        <FormField
          name="observacoes"
          label="Observações"
          tipo="textarea"
          placeholder="Observações…"
          className="sm:col-span-2"
        />
      </FormLayout>
      {/* Fora do <form> do agendamento: o submit do paciente não pode chegar até ele. */}
      {novoPaciente && (
        <ModalPaciente
          onFechar={() => setNovoPaciente(false)}
          onSalvo={(paciente) => selecionarPaciente(paciente.id)}
          onAbrirExistente={selecionarPaciente}
        />
      )}
    </Modal>
  );
}

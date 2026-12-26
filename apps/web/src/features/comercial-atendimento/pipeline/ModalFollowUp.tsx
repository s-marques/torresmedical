import {
  ATIVIDADE_TIPO_ROTULO,
  ATIVIDADE_TIPOS,
  atividadeComResponsavelSchema,
  atividadeNegocioInputSchema,
  type AtividadeNegocioFormulario,
  type AtividadeNegocioInput,
  type Negocio,
} from '@torres/shared';
import { FormAcoes } from '@/components/shared/form/FormAcoes';
import { FormField } from '@/components/shared/form/FormField';
import { FormLayout } from '@/components/shared/form/FormLayout';
import { useFormulario } from '@/components/shared/form/use-formulario';
import { Modal } from '@/components/shared/Modal';
import { useAgendarFollowUp, useConcluirAtividade, useResponsaveis } from './use-pipeline';

const ID_FORMULARIO = 'form-follow-up';

const OPCOES_TIPO = ATIVIDADE_TIPOS.map((tipo) => ({
  valor: tipo,
  rotulo: ATIVIDADE_TIPO_ROTULO[tipo],
}));

export interface ModalFollowUpProps {
  negocio: Negocio;
  /**
   * Concluir a última ação pendente do negócio: agenda a próxima e então conclui esta
   * (requisito do cliente, seção 23).
   */
  concluirAtividadeId?: string;
  onFechar: () => void;
}

/** "Agendar Follow-up": próxima ação do negócio (tipo, título, data, hora e responsável). */
export function ModalFollowUp({
  negocio,
  concluirAtividadeId,
  onFechar,
}: Readonly<ModalFollowUpProps>) {
  const agendar = useAgendarFollowUp(negocio.id);
  const concluir = useConcluirAtividade();
  const responsaveis = useResponsaveis();
  // Sem responsável no negócio, a atividade não tem de quem herdar.
  const exigeResponsavel = !negocio.responsavelId;
  const schema = exigeResponsavel ? atividadeComResponsavelSchema : atividadeNegocioInputSchema;
  const form = useFormulario<AtividadeNegocioFormulario, AtividadeNegocioInput>(schema, {
    defaultValues: {
      tipo: 'FOLLOW_UP',
      titulo: '',
      data: '',
      hora: '',
      responsavelId: negocio.responsavelId ?? '',
    } as AtividadeNegocioFormulario,
  });

  return (
    <Modal
      aberto
      onAbertoChange={(aberto) => aberto || onFechar()}
      titulo={concluirAtividadeId ? 'Agendar próxima ação' : 'Agendar Follow-up'}
      descricao={
        concluirAtividadeId
          ? `"${negocio.titulo}" ficaria sem próxima ação. Agende a próxima para concluir a atual, ou marque o negócio como ganho ou perdido.`
          : negocio.titulo
      }
      rodape={
        <FormAcoes
          form={form}
          formId={ID_FORMULARIO}
          rotuloEnviar={concluirAtividadeId ? 'Agendar e concluir' : 'Agendar'}
          onCancelar={onFechar}
        />
      }
    >
      <FormLayout
        id={ID_FORMULARIO}
        form={form}
        acoes={null}
        onSubmit={async (valores) => {
          await agendar.mutateAsync(valores);
          if (concluirAtividadeId) await concluir.mutateAsync(concluirAtividadeId);
          onFechar();
        }}
      >
        <FormField name="tipo" label="Tipo" tipo="select" opcoes={OPCOES_TIPO} />
        <FormField name="titulo" label="Título" placeholder="Ex: Retornar contato" obrigatorio />
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField name="data" label="Data" tipo="data" obrigatorio />
          <FormField name="hora" label="Hora" tipo="hora" obrigatorio />
        </div>
        <FormField
          name="responsavelId"
          label="Responsável"
          tipo="select"
          placeholder={exigeResponsavel ? 'Selecione' : 'Responsável do negócio'}
          obrigatorio={exigeResponsavel}
          opcoes={(responsaveis.data ?? []).map((r) => ({ valor: r.id, rotulo: r.nome }))}
        />
      </FormLayout>
    </Modal>
  );
}

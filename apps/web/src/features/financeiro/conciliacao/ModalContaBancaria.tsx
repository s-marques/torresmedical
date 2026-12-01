import {
  CONTA_BANCARIA_ROTULO_TIPO,
  CONTA_BANCARIA_TIPOS,
  contaBancariaInputSchema,
  type ContaBancaria,
  type ContaBancariaFormulario,
} from '@torres/shared';
import { FormAcoes } from '@/components/shared/form/FormAcoes';
import { FormField } from '@/components/shared/form/FormField';
import { FormLayout } from '@/components/shared/form/FormLayout';
import type { OpcaoCampo } from '@/components/shared/form/tipos';
import { useFormulario } from '@/components/shared/form/use-formulario';
import { Modal } from '@/components/shared/Modal';
import {
  useAtualizarContaBancaria,
  useCriarContaBancaria,
} from '../contas-bancarias/use-contas-bancarias';

const OPCOES_TIPO: readonly OpcaoCampo[] = CONTA_BANCARIA_TIPOS.map((tipo) => ({
  valor: tipo,
  rotulo: CONTA_BANCARIA_ROTULO_TIPO[tipo],
}));

function valoresIniciais(conta?: ContaBancaria): ContaBancariaFormulario {
  return {
    nome: conta?.nome ?? '',
    tipo: conta?.tipo ?? 'CORRENTE',
    banco: conta?.banco ?? '',
    agencia: conta?.agencia ?? '',
    conta: conta?.conta ?? '',
    saldoInicial: conta ? Number(conta.saldoInicial) : null,
    dataSaldoInicial: conta?.dataSaldoInicial ?? '',
    saldoInicialConfirmado: conta?.saldoInicialConfirmado ?? false,
  };
}

const FORM_ID = 'form-conta-bancaria';

/**
 * Modal "Nova Conta" e "Editar Conta" (aba "Contas Bancárias"). Campos confirmados pelo dev na
 * #46; a confirmação do saldo inicial veio da #310. Com o saldo inicial confirmado, o valor e a
 * data ficam travados até desmarcar a confirmação.
 */
export function ModalContaBancaria({
  conta,
  onFechar,
}: Readonly<{ conta?: ContaBancaria; onFechar: () => void }>) {
  const criar = useCriarContaBancaria();
  const atualizar = useAtualizarContaBancaria();
  const form = useFormulario(contaBancariaInputSchema, { defaultValues: valoresIniciais(conta) });
  const travado =
    Boolean(conta?.saldoInicialConfirmado) && Boolean(form.watch('saldoInicialConfirmado'));

  return (
    <Modal
      aberto
      onAbertoChange={(aberto) => aberto || onFechar()}
      titulo={conta ? 'Editar Conta' : 'Nova Conta'}
      rodape={
        <FormAcoes
          form={form}
          formId={FORM_ID}
          rotuloEnviar={conta ? 'Salvar' : 'Cadastrar'}
          onCancelar={onFechar}
        />
      }
    >
      <FormLayout
        id={FORM_ID}
        form={form}
        acoes={null}
        colunas={2}
        onSubmit={async (valores) => {
          if (conta) await atualizar.mutateAsync({ id: conta.id, dados: valores });
          else await criar.mutateAsync(valores);
          onFechar();
        }}
      >
        <FormField name="nome" label="Nome" obrigatorio className="sm:col-span-2" />
        <FormField name="tipo" label="Tipo" tipo="select" opcoes={OPCOES_TIPO} obrigatorio />
        <FormField name="banco" label="Banco" />
        <FormField name="agencia" label="Agência" />
        <FormField name="conta" label="Conta" />
        <FormField name="saldoInicial" label="Saldo Inicial" tipo="moeda" disabled={travado} />
        <FormField
          name="dataSaldoInicial"
          label="Data do Saldo Inicial"
          tipo="data"
          disabled={travado}
          descricao="Pagamentos e recebimentos a partir desta data somam no saldo."
        />
        <FormField
          name="saldoInicialConfirmado"
          label="Saldo inicial confirmado"
          tipo="checkbox"
          className="sm:col-span-2"
          descricao="Confirmado, o saldo inicial e a data ficam travados. Exige a data do saldo inicial."
        />
      </FormLayout>
    </Modal>
  );
}

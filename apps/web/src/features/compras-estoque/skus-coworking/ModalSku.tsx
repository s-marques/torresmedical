import {
  createSkuCoworkingSchema,
  SKU_CATEGORIAS,
  SKU_UNIDADES,
  updateSkuCoworkingSchema,
  type SkuCoworking,
  type SkuCoworkingEdicaoFormulario,
  type SkuCoworkingFormulario,
} from '@torres/shared';
import { useTranslation } from 'react-i18next';
import { FormAcoes } from '@/components/shared/form/FormAcoes';
import { FormField } from '@/components/shared/form/FormField';
import { FormLayout } from '@/components/shared/form/FormLayout';
import { useFormulario } from '@/components/shared/form/use-formulario';
import { Modal } from '@/components/shared/Modal';
import { useCriarSku, useEditarSku } from './use-skus';

const ID_FORMULARIO = 'form-sku-coworking';

export interface ModalSkuProps {
  /** Sem SKU: "Novo SKU" (com o primeiro preço). Com SKU: "Editar SKU" (o preço muda em "Preços"). */
  sku?: SkuCoworking;
  onFechar: () => void;
}

function hoje(): string {
  return new Date().toISOString().slice(0, 10);
}

/** Opções de categoria e unidade, com o texto no idioma do usuário. */
function useOpcoes() {
  const { t } = useTranslation();
  return {
    categorias: SKU_CATEGORIAS.map((valor) => ({ valor, rotulo: t(`skus.categorias.${valor}`) })),
    unidades: SKU_UNIDADES.map((valor) => ({ valor, rotulo: t(`skus.unidades.${valor}`) })),
  };
}

function CamposComuns() {
  const { t } = useTranslation();
  const { categorias, unidades } = useOpcoes();
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField name="codigo" label={t('skus.campos.codigo')} obrigatorio />
        <FormField name="nome" label={t('skus.campos.nome')} obrigatorio />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField
          name="categoria"
          label={t('skus.campos.categoria')}
          tipo="select"
          obrigatorio
          placeholder={t('comum.selecione')}
          opcoes={categorias}
        />
        <FormField
          name="unidade"
          label={t('skus.campos.unidade')}
          tipo="select"
          obrigatorio
          placeholder={t('comum.selecione')}
          opcoes={unidades}
        />
      </div>
      <FormField name="descricao" label={t('skus.campos.descricao')} tipo="textarea" />
    </>
  );
}

function FormularioNovo({ onFechar }: Readonly<{ onFechar: () => void }>) {
  const { t } = useTranslation();
  const criar = useCriarSku();
  const form = useFormulario(createSkuCoworkingSchema, {
    defaultValues: {
      codigo: '',
      nome: '',
      categoria: '' as SkuCoworkingFormulario['categoria'],
      unidade: '' as SkuCoworkingFormulario['unidade'],
      descricao: '',
      valor: null as unknown as number,
      vigenciaInicio: hoje(),
    },
  });
  return (
    <Modal
      aberto
      onAbertoChange={(aberto) => aberto || onFechar()}
      titulo={t('skus.modal.tituloNovo')}
      rodape={
        <FormAcoes
          form={form}
          formId={ID_FORMULARIO}
          rotuloEnviar={t('skus.modal.criar')}
          onCancelar={onFechar}
        />
      }
    >
      <FormLayout
        id={ID_FORMULARIO}
        form={form}
        acoes={null}
        onSubmit={async (valores) => {
          await criar.mutateAsync(valores);
          onFechar();
        }}
      >
        <CamposComuns />
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField name="valor" label={t('skus.campos.valor')} tipo="moeda" obrigatorio />
          <FormField
            name="vigenciaInicio"
            label={t('skus.campos.vigenciaInicio')}
            tipo="data"
            obrigatorio
          />
        </div>
      </FormLayout>
    </Modal>
  );
}

function FormularioEdicao({
  sku,
  onFechar,
}: Readonly<{ sku: SkuCoworking; onFechar: () => void }>) {
  const { t } = useTranslation();
  const editar = useEditarSku(sku.id);
  const form = useFormulario(updateSkuCoworkingSchema, {
    defaultValues: {
      codigo: sku.codigo,
      nome: sku.nome,
      categoria: sku.categoria,
      unidade: sku.unidade,
      descricao: sku.descricao ?? '',
      ativo: sku.ativo,
    } satisfies SkuCoworkingEdicaoFormulario,
  });
  return (
    <Modal
      aberto
      onAbertoChange={(aberto) => aberto || onFechar()}
      titulo={t('skus.modal.tituloEditar')}
      rodape={
        <FormAcoes
          form={form}
          formId={ID_FORMULARIO}
          rotuloEnviar={t('comum.salvar')}
          onCancelar={onFechar}
        />
      }
    >
      <FormLayout
        id={ID_FORMULARIO}
        form={form}
        acoes={null}
        onSubmit={async (valores) => {
          await editar.mutateAsync(valores);
          onFechar();
        }}
      >
        <CamposComuns />
        <FormField
          name="ativo"
          label={t('skus.campos.ativo')}
          tipo="switch"
          descricao={t('skus.campos.ativoAjuda')}
        />
      </FormLayout>
    </Modal>
  );
}

/** Modal "Novo SKU" e "Editar SKU" do Catálogo do Coworking. */
export function ModalSku({ sku, onFechar }: Readonly<ModalSkuProps>) {
  return sku ? (
    <FormularioEdicao sku={sku} onFechar={onFechar} />
  ) : (
    <FormularioNovo onFechar={onFechar} />
  );
}

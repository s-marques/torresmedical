import {
  CONTRATO_DIA_VENCIMENTO_PADRAO,
  CONTRATO_INDICE_REAJUSTE_ROTULOS,
  CONTRATO_INDICES_REAJUSTE,
  CONTRATO_MODALIDADE_CAMPOS,
  CONTRATO_TIPO_RECEITA_ROTULOS,
  CONTRATO_TIPOS_RECEITA,
  contratoSemDias,
  createContratoSalaSchema,
  precoVigenteSchema,
  updateContratoSalaSchema,
  valorTotalMensal,
  type ContratoSala,
  type ContratoSalaFormulario,
} from '@torres/shared';
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useWatch } from 'react-hook-form';
import { FormAcoes } from '@/components/shared/form/FormAcoes';
import { FormField } from '@/components/shared/form/FormField';
import { FormLayout } from '@/components/shared/form/FormLayout';
import { useFormulario } from '@/components/shared/form/use-formulario';
import { Modal } from '@/components/shared/Modal';
import { URL_SKUS } from '@/features/compras-estoque/skus-coworking/use-skus';
import { apiFetch } from '@/lib/api/client';
import { formatarMoeda } from '@/lib/forms/mascaras';
import { SeletorDias, SeletorLocatario, SeletorModalidade } from './CamposContrato';
import { useSalas } from './use-salas';
import { AvisoSemDias } from './AvisoSemDias';
import { useAlterarContrato, useCriarContrato } from './use-contratos-sala';

const ID_FORMULARIO = 'form-contrato-sala';

const OPCOES_TIPO_RECEITA = CONTRATO_TIPOS_RECEITA.map((valor) => ({
  valor,
  rotulo: CONTRATO_TIPO_RECEITA_ROTULOS[valor],
}));
const OPCOES_INDICE = CONTRATO_INDICES_REAJUSTE.map((valor) => ({
  valor,
  rotulo: CONTRATO_INDICE_REAJUSTE_ROTULOS[valor],
}));

function valoresIniciais(contrato?: ContratoSala): ContratoSalaFormulario {
  return {
    modalidade: contrato?.modalidade ?? 'MENSAL',
    salaId: contrato?.salaId ?? '',
    skuId: contrato?.skuId ?? '',
    locatarioTipo: contrato?.locatarioTipo ?? 'PROFISSIONAL',
    locatarioId: contrato?.locatarioId ?? '',
    especialidade: contrato?.especialidade ?? '',
    valorUnitario: contrato?.valorUnitario as number,
    quantidadeMensal: contrato?.quantidadeMensal ?? null,
    permuta: contrato?.permuta ?? false,
    vouchersMensais: contrato?.vouchersMensais ?? null,
    valorVoucher: contrato?.valorVoucher ?? null,
    vouchersAnteriores: contrato?.vouchersAnteriores ?? 0,
    tipoReceita: contrato?.tipoReceita ?? 'FIXO',
    diaVencimento: contrato?.diaVencimento ?? CONTRATO_DIA_VENCIMENTO_PADRAO,
    formaPagamentoId: contrato?.formaPagamentoId ?? null,
    indiceReajuste: contrato?.indiceReajuste ?? 'NENHUM',
    periodicidadeMeses: contrato?.periodicidadeMeses ?? null,
    dataBaseReajuste: contrato?.dataBaseReajuste ?? '',
    dataInicio: contrato?.dataInicio ?? '',
    dataFim: contrato?.dataFim ?? '',
    dias: contrato?.dias ?? [],
    permiteIndicacao: contrato?.permiteIndicacao ?? true,
    participaEventos: contrato?.participaEventos ?? false,
    aguardandoAssinatura: false,
    observacoes: contrato?.observacoes ?? '',
  };
}

export interface ModalContratoProps {
  /** Sem contrato: "Novo Contrato". Com contrato: "Editar Contrato". */
  contrato?: ContratoSala;
  onFechar: () => void;
}

export function ModalContrato({ contrato, onFechar }: Readonly<ModalContratoProps>) {
  const { t } = useTranslation();
  const criar = useCriarContrato();
  const alterar = useAlterarContrato(contrato?.id ?? '');
  const salas = useSalas();
  const form = useFormulario(contrato ? updateContratoSalaSchema : createContratoSalaSchema, {
    defaultValues: valoresIniciais(contrato),
  });
  const modalidade = useWatch({ control: form.control, name: 'modalidade' }) ?? 'MENSAL';
  const valor = useWatch({ control: form.control, name: 'valorUnitario' });
  const quantidade = useWatch({ control: form.control, name: 'quantidadeMensal' });
  const locatarioTipo = useWatch({ control: form.control, name: 'locatarioTipo' });
  const permuta = useWatch({ control: form.control, name: 'permuta' });
  const skuId = useWatch({ control: form.control, name: 'skuId' });
  const dias = useWatch({ control: form.control, name: 'dias' }) ?? [];
  // O contrato novo nasce ativo (ou aguardando assinatura); o encerrado e o cancelado não contam.
  const semDias = contratoSemDias({ status: contrato?.status ?? 'ATIVO', dias });
  const modalidadeAnterior = useRef(modalidade);
  const skuAnterior = useRef(skuId);

  // Trocar a modalidade pede outro SKU (a unidade do SKU precisa ser a da modalidade).
  useEffect(() => {
    if (modalidadeAnterior.current === modalidade) return;
    modalidadeAnterior.current = modalidade;
    form.setValue('skuId', '', { shouldDirty: true });
  }, [modalidade, form]);

  // Escolher o SKU preenche o valor com o preço vigente (padrão que o usuário pode alterar).
  useEffect(() => {
    if (skuAnterior.current === skuId) return;
    skuAnterior.current = skuId;
    if (!skuId) return;
    const controle = new AbortController();
    apiFetch(`${URL_SKUS}/${skuId}/preco-vigente`, {
      schema: precoVigenteSchema,
      signal: controle.signal,
    })
      .then((preco) => {
        if (preco.valor !== null) {
          form.setValue('valorUnitario', preco.valor, { shouldDirty: true, shouldValidate: true });
        }
      })
      .catch(() => undefined);
    return () => controle.abort();
  }, [skuId, form]);
  const campos = CONTRATO_MODALIDADE_CAMPOS[modalidade];
  const opcoesSala = (salas.data?.data ?? []).map((sala) => ({
    valor: sala.id,
    rotulo: sala.numero ? `${sala.nome} (Nº ${sala.numero})` : sala.nome,
  }));
  const mostrarTotal = campos.quantidade !== null && Number.isFinite(valor) && Boolean(quantidade);

  return (
    <Modal
      aberto
      onAbertoChange={(aberto) => aberto || onFechar()}
      titulo={contrato ? 'Editar Contrato' : 'Novo Contrato'}
      tamanho="lg"
      rodape={
        <FormAcoes form={form} formId={ID_FORMULARIO} rotuloEnviar="Salvar" onCancelar={onFechar} />
      }
    >
      <FormLayout
        id={ID_FORMULARIO}
        form={form}
        acoes={null}
        colunas={2}
        onSubmit={async (valores) => {
          await (contrato ? alterar : criar).mutateAsync(valores);
          onFechar();
        }}
      >
        <div className="sm:col-span-2">
          <SeletorModalidade />
        </div>
        <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase sm:col-span-2">
          Sala e locatário
        </h3>
        <FormField
          name="salaId"
          label="Sala"
          tipo="select"
          opcoes={opcoesSala}
          placeholder="Selecione a sala..."
          obrigatorio
          className="sm:col-span-2"
        />
        <FormField
          key={modalidade}
          name="skuId"
          label={t('skus.contrato.campo')}
          tipo="entidade"
          entidade="skus-coworking"
          filtros={{ modalidade }}
          placeholder={t('skus.contrato.placeholder')}
          obrigatorio={!contrato || Boolean(contrato.skuId)}
          descricao={
            contrato && !contrato.skuId ? t('skus.contrato.semSku') : t('skus.contrato.ajuda')
          }
          className="sm:col-span-2"
        />
        <div className="sm:col-span-2">
          <SeletorLocatario />
        </div>
        {!contrato && locatarioTipo !== 'CLIENTE' && (
          <FormField
            name="aguardandoAssinatura"
            label={t('onboarding.assinatura.aguardando')}
            tipo="checkbox"
            descricao={t('onboarding.assinatura.aguardandoAjuda')}
            className="sm:col-span-2"
          />
        )}
        <FormField
          name="especialidade"
          label="Especialidade"
          placeholder="Ex: Dermatologia, Cardiologia..."
          className="sm:col-span-2"
        />
        <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase sm:col-span-2">
          Valores e condições
        </h3>
        <FormField name="valorUnitario" label={campos.valor} tipo="moeda" obrigatorio />
        {campos.quantidade === null ? (
          <FormField
            name="tipoReceita"
            label="Tipo de Receita"
            tipo="select"
            opcoes={OPCOES_TIPO_RECEITA}
          />
        ) : (
          <FormField
            name="quantidadeMensal"
            label={campos.quantidade}
            tipo="numero"
            placeholder={modalidade === 'TURNO' ? 'Ex: 8' : 'Ex: 20'}
            obrigatorio
          />
        )}
        {mostrarTotal && (
          <p className="text-sm text-blue-600 sm:col-span-2">
            Total mensal estimado:{' '}
            {formatarMoeda(valorTotalMensal(modalidade, valor, quantidade ?? 0))} ({quantidade}{' '}
            {campos.unidadeQuantidade} × {formatarMoeda(valor)})
          </p>
        )}
        <div className="sm:col-span-2">
          <FormField
            name="permuta"
            label="Permuta / sem cobrança (o contrato não vai gerar nenhuma parcela)"
            tipo="checkbox"
          />
        </div>
        {permuta && (
          <>
            <FormField
              name="vouchersMensais"
              label={t('voucherPermuta.campos.vouchersMensais')}
              tipo="numero"
              descricao={t('voucherPermuta.campos.ajuda')}
            />
            <FormField
              name="valorVoucher"
              label={t('voucherPermuta.campos.valorVoucher')}
              tipo="moeda"
            />
            <FormField
              name="vouchersAnteriores"
              label={t('voucherPermuta.campos.vouchersAnteriores')}
              tipo="numero"
              descricao={t('voucherPermuta.campos.vouchersAnterioresAjuda')}
            />
          </>
        )}
        <FormField name="diaVencimento" label="Dia Vencimento" tipo="numero" />
        <FormField
          name="formaPagamentoId"
          label="Forma Pagamento"
          tipo="entidade"
          entidade="formas-pagamento"
          filtros={{ finalidade: 'receber' }}
          placeholder="Não informado"
          descricao={permuta ? t('voucherPermuta.campos.formaOpcional') : undefined}
        />
        <FormField
          name="indiceReajuste"
          label="Índice Reajuste"
          tipo="select"
          opcoes={OPCOES_INDICE}
          className="sm:col-span-2"
        />
        <FormField
          name="periodicidadeMeses"
          label={t('contratoReajuste.campos.periodicidade')}
          descricao={t('contratoReajuste.campos.periodicidadeDescricao')}
          tipo="numero"
        />
        <FormField
          name="dataBaseReajuste"
          label={t('contratoReajuste.campos.dataBase')}
          descricao={t('contratoReajuste.campos.dataBaseDescricao')}
          tipo="data"
        />
        <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase sm:col-span-2">
          Vigência
        </h3>
        <FormField name="dataInicio" label="Data Início" tipo="data" obrigatorio />
        <FormField name="dataFim" label="Data Fim (opcional)" tipo="data" />
        <div className="sm:col-span-2">
          <SeletorDias />
          {semDias && (
            <div role="status" className="mt-2">
              <AvisoSemDias tipo="aviso" />
            </div>
          )}
        </div>
        <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase sm:col-span-2">
          Configurações
        </h3>
        <FormField name="permiteIndicacao" label="Permite indicação de pacientes" tipo="checkbox" />
        <FormField name="participaEventos" label="Participa de eventos" tipo="checkbox" />
        <FormField
          name="observacoes"
          label="Observações"
          tipo="textarea"
          className="sm:col-span-2"
        />
      </FormLayout>
    </Modal>
  );
}

import { createSkuPrecoSchema, type SkuCoworking, type SkuPrecoFormulario } from '@torres/shared';
import { useTranslation } from 'react-i18next';
import { FormAcoes } from '@/components/shared/form/FormAcoes';
import { FormField } from '@/components/shared/form/FormField';
import { FormLayout } from '@/components/shared/form/FormLayout';
import { useFormulario } from '@/components/shared/form/use-formulario';
import { Modal } from '@/components/shared/Modal';
import { SePermitido } from '@/components/shared/SePermitido';
import { StatusBadge } from '@/components/shared/StatusBadge';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { formatarMoeda } from '@/lib/forms/mascaras';
import { formatarDia, hojeIso } from './formatar-sku';
import { useAdicionarPreco, useSkuDetalhe } from './use-skus';

const ID_FORMULARIO = 'form-sku-preco';

function NovoPreco({ skuId, onFechar }: Readonly<{ skuId: string; onFechar: () => void }>) {
  const { t } = useTranslation();
  const adicionar = useAdicionarPreco(skuId);
  const form = useFormulario(createSkuPrecoSchema, {
    defaultValues: {
      valor: null as unknown as number,
      vigenciaInicio: hojeIso(),
    } satisfies SkuPrecoFormulario,
  });
  return (
    <FormLayout
      id={ID_FORMULARIO}
      form={form}
      acoes={null}
      onSubmit={async (valores) => {
        await adicionar.mutateAsync(valores);
        form.reset({ valor: null as unknown as number, vigenciaInicio: valores.vigenciaInicio });
      }}
    >
      <h3 className="text-sm font-medium">{t('skus.precos.novo')}</h3>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField name="valor" label={t('skus.campos.valor')} tipo="moeda" obrigatorio />
        <FormField
          name="vigenciaInicio"
          label={t('skus.campos.vigenciaInicio')}
          tipo="data"
          obrigatorio
        />
      </div>
      <FormAcoes form={form} rotuloEnviar={t('skus.precos.adicionar')} onCancelar={onFechar} />
    </FormLayout>
  );
}

/**
 * Modal "Preços" do SKU: o histórico de preços com a vigência de cada um e o formulário de novo
 * preço. O preço novo vale a partir da data; o anterior vale até o dia anterior.
 */
export function ModalPrecosSku({
  sku,
  onFechar,
}: Readonly<{ sku: SkuCoworking; onFechar: () => void }>) {
  const { t } = useTranslation();
  const detalhe = useSkuDetalhe(sku.id);
  return (
    <Modal
      aberto
      tamanho="lg"
      onAbertoChange={(aberto) => aberto || onFechar()}
      titulo={t('skus.precos.titulo', { codigo: sku.codigo })}
      descricao={t('skus.precos.descricao', { unidade: t(`skus.unidades.${sku.unidade}`) })}
    >
      <div className="grid gap-6">
        {detalhe.isError && (
          <Alert variant="destructive">
            <AlertDescription>{t('skus.precos.erroCarregar')}</AlertDescription>
          </Alert>
        )}
        {detalhe.isPending && <Skeleton className="h-24 w-full" />}
        {detalhe.data && (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('skus.precos.colunas.valor')}</TableHead>
                <TableHead>{t('skus.precos.colunas.inicio')}</TableHead>
                <TableHead>{t('skus.precos.colunas.fim')}</TableHead>
                <TableHead>{t('skus.precos.colunas.situacao')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {detalhe.data.precos.map((preco) => (
                <TableRow key={preco.id}>
                  <TableCell>{formatarMoeda(preco.valor)}</TableCell>
                  <TableCell>{formatarDia(preco.vigenciaInicio)}</TableCell>
                  <TableCell>{formatarDia(preco.vigenciaFim)}</TableCell>
                  <TableCell>
                    {preco.vigente ? (
                      <StatusBadge tom="sucesso">{t('skus.precos.vigente')}</StatusBadge>
                    ) : (
                      <StatusBadge tom={preco.vigenciaInicio > hojeIso() ? 'info' : 'neutro'}>
                        {preco.vigenciaInicio > hojeIso()
                          ? t('skus.precos.futuro')
                          : t('skus.precos.encerrado')}
                      </StatusBadge>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        <SePermitido permissao="compras-estoque.skus-coworking.editar">
          <NovoPreco skuId={sku.id} onFechar={onFechar} />
        </SePermitido>
      </div>
    </Modal>
  );
}

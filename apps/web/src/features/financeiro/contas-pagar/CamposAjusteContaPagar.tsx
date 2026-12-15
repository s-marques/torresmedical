import {
  acceptDoUso,
  ARQUIVO_USOS,
  CONTA_PAGAR_ANEXOS_MAX,
  descreverFormatos,
  formatarTamanho,
  validarArquivo,
  type ContaPagarAnexo,
  type ContaPagarFormulario,
} from '@torres/shared';
import { XIcon } from 'lucide-react';
import { useRef } from 'react';
import { Controller, useFormContext } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { FormField } from '@/components/shared/form/FormField';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';

export const USO_DOCUMENTO_CONTA_PAGAR = 'documento-conta-pagar';

export interface CamposAjusteContaPagarProps {
  /** Arquivos escolhidos e ainda não enviados (o envio acontece ao salvar). */
  novos: File[];
  onNovos: (arquivos: File[]) => void;
  /** Anexos que a conta já tem e continuam nela (edição). */
  existentes: readonly ContaPagarAnexo[];
  onRemoverExistente: (anexoId: string) => void;
  /** A conta já foi aprovada: alterar anexos a devolve para aprovação. */
  avisarReenvio?: boolean;
}

/**
 * Campos da issue #163 no modal "Nova/Editar Conta a Pagar": competência (mês/ano), centro de
 * custo e os anexos (boleto, fatura, NF e comprovantes; até 10 por conta, issue #379).
 */
export function CamposAjusteContaPagar({
  novos,
  onNovos,
  existentes,
  onRemoverExistente,
  avisarReenvio = false,
}: Readonly<CamposAjusteContaPagarProps>) {
  const { t } = useTranslation();
  const { control } = useFormContext<ContaPagarFormulario>();
  const entrada = useRef<HTMLInputElement>(null);
  const restante = CONTA_PAGAR_ANEXOS_MAX - existentes.length - novos.length;

  function selecionar(evento: React.ChangeEvent<HTMLInputElement>) {
    const escolhidos = Array.from(evento.target.files ?? []);
    if (entrada.current) entrada.current.value = '';
    const aceitos: File[] = [];
    for (const arquivo of escolhidos) {
      const invalido = validarArquivo(
        { nome: arquivo.name, tipo: arquivo.type, tamanho: arquivo.size },
        USO_DOCUMENTO_CONTA_PAGAR,
      );
      if (invalido) {
        toast.error(`${arquivo.name}: ${invalido}`);
      } else if (aceitos.length >= restante) {
        toast.error(t('contasPagar.anexos.maximo', { max: CONTA_PAGAR_ANEXOS_MAX }));
        break;
      } else {
        aceitos.push(arquivo);
      }
    }
    if (aceitos.length > 0) onNovos([...novos, ...aceitos]);
  }

  return (
    <>
      <FormField
        name="dataEmissao"
        label={t('contasPagar.campos.dataEmissao')}
        tipo="data"
        descricao={t('contasPagar.campos.dataEmissaoAjuda')}
      />
      <FormField
        name="numeroParcela"
        label={t('contasPagar.campos.numeroParcela')}
        tipo="numero"
        descricao={t('contasPagar.campos.numeroParcelaAjuda')}
      />
      <Controller
        control={control}
        name="competencia"
        render={({ field }) => (
          <div className="grid content-start gap-2">
            <Label htmlFor="competencia">{t('contasPagar.competencia')}</Label>
            <Input
              id="competencia"
              type="month"
              value={field.value ?? ''}
              onChange={(e) => field.onChange(e.target.value)}
              onBlur={field.onBlur}
            />
          </div>
        )}
      />
      <FormField
        name="centroCustoId"
        label={t('contasPagar.centroCusto')}
        tipo="entidade"
        entidade="centros-custo"
        placeholder={t('contasPagar.centroCustoPlaceholder')}
      />
      <div className="grid gap-2 sm:col-span-2">
        <Label htmlFor="documento-anexo">{t('contasPagar.anexoDocumento')}</Label>
        <input
          ref={entrada}
          id="documento-anexo"
          type="file"
          multiple
          disabled={restante <= 0}
          accept={acceptDoUso(USO_DOCUMENTO_CONTA_PAGAR)}
          onChange={selecionar}
          className="text-sm"
        />
        <p className="text-xs text-muted-foreground">
          {t('contasPagar.anexos.dica', {
            max: CONTA_PAGAR_ANEXOS_MAX,
            formatos: descreverFormatos(USO_DOCUMENTO_CONTA_PAGAR),
            tamanho: formatarTamanho(ARQUIVO_USOS[USO_DOCUMENTO_CONTA_PAGAR].maxBytes),
          })}
        </p>
        {existentes.length === 0 && novos.length === 0 && (
          <p className="text-sm text-muted-foreground">{t('contasPagar.anexos.vazio')}</p>
        )}
        <ul className="grid gap-1">
          {existentes.map((anexo) => (
            <ItemEditavel
              key={anexo.id}
              nome={anexo.nome ?? anexo.arquivoId}
              onRemover={() => onRemoverExistente(anexo.id)}
            />
          ))}
          {novos.map((arquivo, indice) => (
            <ItemEditavel
              key={`${arquivo.name}-${indice}`}
              nome={arquivo.name}
              novo
              onRemover={() => onNovos(novos.filter((_, i) => i !== indice))}
            />
          ))}
        </ul>
        {avisarReenvio && (
          <p className="text-xs text-muted-foreground">{t('contasPagar.anexos.reenvio')}</p>
        )}
      </div>
    </>
  );
}

function ItemEditavel({
  nome,
  novo = false,
  onRemover,
}: Readonly<{ nome: string; novo?: boolean; onRemover: () => void }>) {
  const { t } = useTranslation();
  return (
    <li className="flex items-center gap-2 text-sm">
      <span className="truncate">{nome}</span>
      {novo && <span className="text-muted-foreground">({t('contasPagar.anexos.novo')})</span>}
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        aria-label={t('contasPagar.anexos.remover', { nome })}
        onClick={onRemover}
      >
        <XIcon aria-hidden />
      </Button>
    </li>
  );
}

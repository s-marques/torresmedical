import {
  AGENTE_CONDICAO_CAMPO_LISTA,
  AGENTE_CONDICAO_CAMPO_ROTULO,
  AGENTE_CONDICAO_CAMPOS,
  AGENTE_CONDICAO_OP_ROTULO,
  AGENTE_CONDICAO_REGRAS_MAX,
  operadoresDoCampo,
  type AgenteCondicaoCampo,
  type AgenteRegraFormulario,
} from '@torres/shared';
import { PlusIcon, Trash2Icon } from 'lucide-react';
import { useEffect } from 'react';
import { useFieldArray, useFormContext, useWatch } from 'react-hook-form';
import { FormField } from '@/components/shared/form/FormField';
import { Button } from '@/components/ui/button';

const OPCOES_CAMPO = AGENTE_CONDICAO_CAMPO_LISTA.map((valor) => ({
  valor,
  rotulo: AGENTE_CONDICAO_CAMPO_ROTULO[valor],
}));
const OPCOES_OPERADOR = [
  { valor: 'AND', rotulo: 'Todas as condições (E)' },
  { valor: 'OR', rotulo: 'Qualquer condição (OU)' },
];

/** Valor inicial coerente com o tipo do campo escolhido (texto, número ou sem valor). */
function valorPadrao(campo: AgenteCondicaoCampo, op: string): string | number | null {
  if (op === 'is_null') return null;
  return AGENTE_CONDICAO_CAMPOS[campo] === 'numero' ? null : '';
}

function LinhaCondicao({
  indice,
  onRemover,
  podeRemover,
}: Readonly<{ indice: number; onRemover: () => void; podeRemover: boolean }>) {
  const { control, setValue } = useFormContext<AgenteRegraFormulario>();
  const base = `condicao.regras.${indice}` as const;
  const campo = useWatch({ control, name: `${base}.campo` });
  const op = useWatch({ control, name: `${base}.op` });
  const operadores = operadoresDoCampo(campo);
  const opcoesOp = operadores.map((valor) => ({
    valor,
    rotulo: AGENTE_CONDICAO_OP_ROTULO[valor],
  }));

  // Ao trocar o campo, o operador e o valor voltam para algo permitido por ele.
  useEffect(() => {
    if (!operadores.includes(op)) {
      const novo = operadores[0];
      if (novo) {
        setValue(`${base}.op`, novo);
        setValue(`${base}.valor`, valorPadrao(campo, novo));
      }
    }
  }, [base, campo, op, operadores, setValue]);

  const numerico = AGENTE_CONDICAO_CAMPOS[campo] === 'numero';
  return (
    <li className="grid items-start gap-2 sm:grid-cols-[1fr_1fr_1fr_auto]">
      <FormField name={`${base}.campo`} label="Campo" tipo="select" opcoes={OPCOES_CAMPO} />
      <FormField name={`${base}.op`} label="Operador" tipo="select" opcoes={opcoesOp} />
      {op === 'is_null' ? (
        <p className="self-center text-sm text-muted-foreground">Sem valor</p>
      ) : (
        <FormField name={`${base}.valor`} label="Valor" tipo={numerico ? 'numero' : 'texto'} />
      )}
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        className="mt-7 text-destructive hover:text-destructive"
        aria-label={`Remover condição ${indice + 1}`}
        disabled={!podeRemover}
        onClick={onRemover}
      >
        <Trash2Icon aria-hidden />
      </Button>
    </li>
  );
}

/** Condição da regra: operador E/OU e a lista de testes campo + operador + valor. */
export function CondicaoRegra() {
  const { control, formState } = useFormContext<AgenteRegraFormulario>();
  const { fields, append, remove } = useFieldArray({ control, name: 'condicao.regras' });
  const erro =
    formState.errors.condicao?.regras?.message ?? formState.errors.condicao?.regras?.root?.message;

  return (
    <fieldset className="grid gap-3 rounded-lg border bg-muted/30 p-3">
      <legend className="flex gap-1 px-1 text-sm leading-none font-medium">
        Condição
        <span aria-hidden className="text-sm leading-none text-destructive">
          *
        </span>
      </legend>
      <FormField
        name="condicao.operador"
        label="A regra dispara quando"
        tipo="select"
        opcoes={OPCOES_OPERADOR}
      />
      <ul className="grid gap-3" aria-label="Condições da regra">
        {fields.map((item, indice) => (
          <LinhaCondicao
            key={item.id}
            indice={indice}
            podeRemover={fields.length > 1}
            onRemover={() => remove(indice)}
          />
        ))}
      </ul>
      {erro && (
        <p role="alert" className="text-sm text-destructive">
          {erro}
        </p>
      )}
      <div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={fields.length >= AGENTE_CONDICAO_REGRAS_MAX}
          onClick={() => append({ campo: 'resposta_contem', op: 'contains', valor: '' })}
        >
          <PlusIcon aria-hidden />
          Adicionar condição
        </Button>
      </div>
    </fieldset>
  );
}

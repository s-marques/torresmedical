import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { FormProvider, useForm, useWatch } from 'react-hook-form';
import { describe, expect, it } from 'vitest';
import { FormField } from './FormField';

const OPCOES = [
  { valor: 'SEG', rotulo: 'Segunda' },
  { valor: 'TER', rotulo: 'Terça' },
];

function Formulario() {
  const form = useForm({ defaultValues: { dias: ['TER'] } });
  const dias = useWatch({ control: form.control, name: 'dias' });
  return (
    <FormProvider {...form}>
      <FormField name="dias" label="Dias" tipo="multipla" opcoes={OPCOES} />
      <output>{dias.join(',')}</output>
    </FormProvider>
  );
}

describe('FormField multipla', () => {
  it('mostra o grupo com o valor marcado e marca e desmarca opções', async () => {
    const user = userEvent.setup();
    render(<Formulario />);

    expect(screen.getByRole('group', { name: 'Dias' })).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Terça' })).toBeChecked();

    await user.click(screen.getByRole('checkbox', { name: 'Segunda' }));
    expect(screen.getByRole('status')).toHaveTextContent('TER,SEG');

    await user.click(screen.getByRole('checkbox', { name: 'Terça' }));
    expect(screen.getByRole('status')).toHaveTextContent('SEG');
    expect(screen.getByRole('checkbox', { name: 'Terça' })).not.toBeChecked();
  });
});

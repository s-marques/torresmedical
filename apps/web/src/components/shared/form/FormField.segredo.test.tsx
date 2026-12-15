import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { FormField } from './FormField';
import { FormLayout } from './FormLayout';
import { useFormulario } from './use-formulario';

const schema = z.object({ senha: z.string(), token: z.string() });

function Exemplo({ onSubmit }: Readonly<{ onSubmit: (valores: z.infer<typeof schema>) => void }>) {
  const form = useFormulario(schema, { defaultValues: { senha: '', token: '' } });
  return (
    <FormLayout form={form} onSubmit={onSubmit} rotuloEnviar="Enviar">
      <FormField name="senha" label="Senha" tipo="senha" />
      <FormField name="token" label="Token" tipo="segredo" />
    </FormLayout>
  );
}

describe('FormField tipos "senha" e "segredo"', () => {
  it('os dois ficam ocultos; só a senha aceita o preenchimento da senha salva', async () => {
    const onSubmit = vi.fn();
    const user = userEvent.setup();
    render(<Exemplo onSubmit={onSubmit} />);

    expect(screen.getByLabelText('Senha')).toHaveAttribute('type', 'password');
    expect(screen.getByLabelText('Senha')).toHaveAttribute('autocomplete', 'current-password');
    const token = screen.getByLabelText('Token');
    expect(token).toHaveAttribute('type', 'password');
    expect(token).toHaveAttribute('autocomplete', 'new-password');

    await user.type(token, 'abc123');
    await user.click(screen.getByRole('button', { name: 'Enviar' }));
    expect(onSubmit).toHaveBeenCalledWith({ senha: '', token: 'abc123' });
  });
});

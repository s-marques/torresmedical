import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { LogoTorres } from './LogoTorres';

describe('LogoTorres', () => {
  it('completo: símbolo e texto, com o nome da clínica para leitores de tela', () => {
    render(<LogoTorres />);
    const logo = screen.getByRole('img', { name: 'Torres Medical Center' });
    expect(logo).toHaveAttribute('viewBox', '30 278 1522 404');
    expect(logo.querySelectorAll('path')).toHaveLength(4);
  });

  it('símbolo: só a cruz, com a cor grafite trocável por classe', () => {
    render(<LogoTorres variante="simbolo" className="text-sidebar-foreground" />);
    const logo = screen.getByRole('img', { name: 'Torres Medical Center' });
    expect(logo).toHaveAttribute('viewBox', '30 288 378 378');
    expect(logo.querySelectorAll('path')).toHaveLength(2);
    expect(logo).toHaveClass('text-sidebar-foreground');
  });
});

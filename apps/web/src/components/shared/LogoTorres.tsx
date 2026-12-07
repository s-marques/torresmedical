import { cn } from '@/lib/utils';
import {
  SIMBOLO_GRAFITE,
  SIMBOLO_OURO,
  TEXTO_MEDICAL_CENTER,
  TEXTO_TORRES,
} from './logo-torres-paths';

export interface LogoTorresProps {
  /** `completo`: símbolo + "Torres Medical Center"; `simbolo`: só a cruz. */
  variante?: 'completo' | 'simbolo';
  className?: string;
}

const VIEW_BOX = {
  completo: '30 278 1522 404',
  simbolo: '30 288 378 378',
} as const;

/**
 * Logo da Torres Medical Center. O dourado é sempre o da marca; a parte grafite usa
 * `currentColor` (por padrão `text-marca-grafite`, que clareia no tema escuro), para o logo
 * funcionar sobre fundos escuros como o menu lateral.
 */
export function LogoTorres({ variante = 'completo', className }: Readonly<LogoTorresProps>) {
  const completo = variante === 'completo';
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox={VIEW_BOX[variante]}
      role="img"
      aria-label="Torres Medical Center"
      className={cn('text-marca-grafite', className)}
    >
      <g fill="currentColor" fillRule="evenodd">
        <path d={SIMBOLO_GRAFITE} />
        {completo && <path d={TEXTO_TORRES} />}
      </g>
      <g fill="var(--marca-ouro)" fillRule="evenodd">
        <path d={SIMBOLO_OURO} />
        {completo && <path d={TEXTO_MEDICAL_CENTER} />}
      </g>
    </svg>
  );
}

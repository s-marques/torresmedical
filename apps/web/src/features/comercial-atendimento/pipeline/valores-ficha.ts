import type { Negocio, NegocioFormulario } from '@torres/shared';

/** Valores iniciais da ficha do lead, comuns aos modais das telas Negócios e Pipeline. */
export function valoresIniciaisFicha(negocio?: Negocio) {
  // Com contato profissional, especialidade e telefone são do cadastro: não voltam para o negócio.
  const doCadastro = negocio?.contatoTipo === 'PROFISSIONAL' && Boolean(negocio.contatoId);
  return {
    leadNome: negocio?.leadNome ?? '',
    especialidadeId: doCadastro ? undefined : (negocio?.especialidadeId ?? null),
    telefone: doCadastro ? undefined : (negocio?.telefone ?? ''),
    cidade: negocio?.cidade ?? '',
    instagram: negocio?.instagram ?? '',
    ondeAtende: negocio?.ondeAtende ?? '',
    necessidade: negocio?.necessidade ?? '',
    frequencia: negocio?.frequencia ?? '',
    dias: negocio?.dias ?? [],
    periodos: negocio?.periodos ?? [],
    objecao: negocio?.objecao ?? '',
    interesse: negocio?.interesse ?? '',
    indicadoPor: negocio?.indicadoPor ?? '',
    dataVisita: negocio?.dataVisita ?? '',
  } satisfies Partial<NegocioFormulario>;
}

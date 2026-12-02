import { z } from 'zod';
import { traduzirValidacao } from '../../i18n/validacao';

/** `GET /api/configuracoes-gestao/minha-empresa/cep/:cep` (busca de endereço pelo CEP). */
export const cepParamSchema = z.strictObject({
  cep: z
    .string({ error: () => traduzirValidacao('validacao.empresa.cepInvalido') })
    .transform((valor) => valor.replaceAll(/[^0-9]/g, ''))
    .refine((valor) => valor.length === 8, {
      error: () => traduzirValidacao('validacao.empresa.cepInvalido'),
    }),
});

export type CepParam = z.infer<typeof cepParamSchema>;

export const enderecoCepSchema = z.object({
  cep: z.string(),
  logradouro: z.string().nullable(),
  bairro: z.string().nullable(),
  cidade: z.string().nullable(),
  uf: z.string().nullable(),
});

export type EnderecoCep = z.infer<typeof enderecoCepSchema>;

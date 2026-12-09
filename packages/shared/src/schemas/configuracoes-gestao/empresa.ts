import { z } from 'zod';
import { cnpjValido, cpfValido } from '../comercial-atendimento/paciente';
import { traduzirValidacao } from '../../i18n/validacao';
import { textoObrigatorio } from '../common/obrigatorio';
import { fusoHorarioSchema } from './fuso-horario';
import { UNIDADE_UFS } from './unidade';

export const EMPRESA_NOME_MAX = 200;

const nome = textoObrigatorio('Nome da Empresa', { max: EMPRESA_NOME_MAX });

const documento = z
  .string({ error: 'Informe o CNPJ / CPF' })
  .transform((valor) => valor.replaceAll(/\D/g, ''))
  .refine((valor) => valor.length === 11 || valor.length === 14, { error: 'CNPJ / CPF inválido' })
  .refine((valor) => (valor.length === 11 ? cpfValido(valor) : cnpjValido(valor)), {
    error: 'CNPJ / CPF inválido',
  });

const email = z
  .email({ error: 'E-mail inválido' })
  .nullish()
  .transform((valor) => valor || null);

const telefone = z
  .string({ error: 'Telefone inválido' })
  .nullish()
  .transform((valor) => (valor ? valor.replaceAll(/\D/g, '') : null))
  .refine((valor) => valor === null || [10, 11].includes(valor.length), {
    error: 'Telefone inválido',
  });

/** Texto opcional: sem espaços nas pontas; vazio vira `null`. */
const textoOpcional = (max: number, rotulo: string) =>
  z
    .string({
      error: () => traduzirValidacao('validacao.empresa.textoInvalido', { campo: rotulo }),
    })
    .trim()
    .max(max, {
      error: () => traduzirValidacao('validacao.campoMax', { campo: rotulo, count: max }),
    })
    .nullish()
    .transform((valor) => valor || null);

/** Só dígitos (mascara aceita); vazio vira `null`. */
const digitosOpcional = (tamanhos: readonly number[], chave: string) =>
  z
    .string({ error: () => traduzirValidacao(chave) })
    .nullish()
    .transform((valor) => (valor ? valor.replaceAll(/[^0-9]/g, '') : null))
    .refine((valor) => valor === null || tamanhos.includes(valor.length), {
      error: () => traduzirValidacao(chave),
    });

const responsavelCpf = digitosOpcional([11], 'validacao.empresa.cpfInvalido').refine(
  (valor) => valor === null || cpfValido(valor),
  { error: () => traduzirValidacao('validacao.empresa.cpfInvalido') },
);

/** Combobox UF: vazio ("Selecione") vira `null`. */
const uf = z
  .string({ error: () => traduzirValidacao('validacao.empresa.ufInvalida') })
  .nullish()
  .transform((valor) => valor || null)
  .refine((valor) => valor === null || (UNIDADE_UFS as readonly string[]).includes(valor), {
    error: () => traduzirValidacao('validacao.empresa.ufInvalida'),
  });

const site = z
  .string({ error: () => traduzirValidacao('validacao.empresa.siteInvalido') })
  .trim()
  .max(255, { error: () => traduzirValidacao('validacao.campoMax', { campo: 'Site', count: 255 }) })
  .nullish()
  .transform((valor) => valor || null)
  .refine((valor) => valor === null || /^https?:[/][/][^\s/]+[.][^\s/]+/i.test(valor), {
    error: () => traduzirValidacao('validacao.empresa.siteInvalido'),
  });

/**
 * `PUT /api/configuracoes-gestao/minha-empresa` (aba Dados, botão "Salvar Alterações"). Substitui
 * todos os campos. Só nome e documento são obrigatórios; os cadastrais do legado (issue #301)
 * são opcionais, porque o legado não os tem preenchidos.
 */
export const empresaInputSchema = z.strictObject({
  nome,
  documento,
  email,
  telefone,
  razaoSocial: textoOpcional(255, 'Razão Social'),
  nomeFantasia: textoOpcional(255, 'Nome Fantasia'),
  inscricaoEstadual: textoOpcional(20, 'Inscrição Estadual'),
  inscricaoMunicipal: textoOpcional(20, 'Inscrição Municipal'),
  responsavelNome: textoOpcional(255, 'Nome do Responsável'),
  responsavelCpf,
  responsavelTelefone: digitosOpcional([10, 11], 'validacao.empresa.telefoneInvalido'),
  cep: digitosOpcional([8], 'validacao.empresa.cepInvalido'),
  logradouro: textoOpcional(255, 'Logradouro'),
  numero: textoOpcional(20, 'Número'),
  complemento: textoOpcional(100, 'Complemento'),
  bairro: textoOpcional(100, 'Bairro'),
  cidade: textoOpcional(100, 'Cidade'),
  uf,
  site,
  observacoes: textoOpcional(2000, 'Observações'),
  /** Fuso da clínica (issue #364). Ausente: mantém o atual. */
  fusoHorario: fusoHorarioSchema.optional(),
});

export type EmpresaInput = z.infer<typeof empresaInputSchema>;

export const empresaSchema = z.object({
  id: z.uuid(),
  nome: z.string(),
  documento: z.string(),
  email: z.string().nullable(),
  telefone: z.string().nullable(),
  razaoSocial: z.string().nullable(),
  nomeFantasia: z.string().nullable(),
  inscricaoEstadual: z.string().nullable(),
  inscricaoMunicipal: z.string().nullable(),
  responsavelNome: z.string().nullable(),
  responsavelCpf: z.string().nullable(),
  responsavelTelefone: z.string().nullable(),
  cep: z.string().nullable(),
  logradouro: z.string().nullable(),
  numero: z.string().nullable(),
  complemento: z.string().nullable(),
  bairro: z.string().nullable(),
  cidade: z.string().nullable(),
  uf: z.string().nullable(),
  site: z.string().nullable(),
  observacoes: z.string().nullable(),
  logoArquivoId: z.uuid().nullable(),
  fusoHorario: z.string(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

export type Empresa = z.infer<typeof empresaSchema>;

/** `PUT /api/configuracoes-gestao/minha-empresa/logo` (enviado antes em `/api/arquivos`). */
export const empresaLogoInputSchema = z.strictObject({
  arquivoId: z.uuid({ error: 'Arquivo inválido' }).nullable(),
});

export type EmpresaLogoInput = z.infer<typeof empresaLogoInputSchema>;

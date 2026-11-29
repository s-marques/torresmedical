import { z } from 'zod';
import { textoObrigatorio } from '../common/obrigatorio';

/**
 * Assistente Inteligente (issue #59, `/busca`): o usuário pergunta sobre os dados em linguagem
 * natural e o assistente responde consultando o sistema. Cada usuário só enxerga as próprias
 * conversas.
 */
export const PERGUNTA_ASSISTENTE_MAXIMO = 1000;
/** Tamanho do título da conversa (primeira pergunta, truncada). */
export const TITULO_CONVERSA_MAXIMO = 80;

export const PAPEIS_MENSAGEM_ASSISTENTE = ['USUARIO', 'ASSISTENTE'] as const;
export type PapelMensagemAssistente = (typeof PAPEIS_MENSAGEM_ASSISTENTE)[number];
export const papelMensagemAssistenteSchema = z.enum(PAPEIS_MENSAGEM_ASSISTENTE);

export const mensagemAssistenteSchema = z.object({
  id: z.uuid(),
  papel: papelMensagemAssistenteSchema,
  conteudo: z.string(),
  criadaEm: z.iso.datetime(),
});
export type MensagemAssistente = z.output<typeof mensagemAssistenteSchema>;

export const conversaAssistenteSchema = z.object({
  id: z.uuid(),
  titulo: z.string(),
  criadaEm: z.iso.datetime(),
  atualizadaEm: z.iso.datetime(),
});
export type ConversaAssistente = z.output<typeof conversaAssistenteSchema>;

export const conversaAssistenteDetalheSchema = conversaAssistenteSchema.extend({
  mensagens: z.array(mensagemAssistenteSchema),
});
export type ConversaAssistenteDetalhe = z.output<typeof conversaAssistenteDetalheSchema>;

export const listaConversasAssistenteSchema = z.object({
  data: z.array(conversaAssistenteSchema),
});
export type ListaConversasAssistente = z.output<typeof listaConversasAssistenteSchema>;

/** Sem `conversaId`, a pergunta abre uma conversa nova (o título é a pergunta). */
export const perguntarAssistenteSchema = z.strictObject({
  conversaId: z.uuid().optional(),
  pergunta: textoObrigatorio('Pergunta', { genero: 'f', max: PERGUNTA_ASSISTENTE_MAXIMO }),
});
export type PerguntarAssistenteInput = z.output<typeof perguntarAssistenteSchema>;

export const respostaAssistenteSchema = z.object({
  conversa: conversaAssistenteSchema,
  pergunta: mensagemAssistenteSchema,
  resposta: mensagemAssistenteSchema,
});
export type RespostaAssistente = z.output<typeof respostaAssistenteSchema>;

/** Título da conversa a partir da primeira pergunta. */
export function tituloDaConversa(pergunta: string): string {
  const texto = pergunta.replaceAll(/\s+/g, ' ').trim();
  return texto.length > TITULO_CONVERSA_MAXIMO
    ? `${texto.slice(0, TITULO_CONVERSA_MAXIMO - 1)}…`
    : texto;
}

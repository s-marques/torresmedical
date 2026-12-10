import { afterEach, describe, expect, it } from 'vitest';
import { definirFusoClinica } from '@/lib/fuso-clinica';
import {
  formatarDuracao,
  horaDaMensagem,
  iniciais,
  legendaDoAutor,
  quandoDaConversa,
  rotuloDoDia,
  textoNaoLidas,
} from './formatar';

afterEach(() => definirFusoClinica('America/Sao_Paulo'));

describe('quandoDaConversa', () => {
  // Instantes em UTC; a clínica está em Brasília (UTC-3): 18:00 de qui., 15/10/2026.
  const agora = new Date('2026-10-15T21:00:00Z');

  it('hoje: hora; ontem: "Ontem"; na semana: dia abreviado; antes: dd/MM', () => {
    expect(quandoDaConversa(new Date('2026-10-15T12:05:00Z'), agora)).toBe('09:05');
    expect(quandoDaConversa(new Date('2026-10-15T02:59:00Z'), agora)).toBe('Ontem'); // 23:59 de 14/10
    expect(quandoDaConversa(new Date('2026-10-10T11:00:00Z'), agora)).toBe('sáb.');
    expect(quandoDaConversa(new Date('2026-10-08T11:00:00Z'), agora)).toBe('08/10');
  });

  it('usa o dia e a hora da clínica, não os do navegador', () => {
    definirFusoClinica('America/Cuiaba'); // UTC-4
    expect(quandoDaConversa(new Date('2026-10-15T12:05:00Z'), agora)).toBe('08:05');
    // 02:59Z = 22:59 de 14/10 em Cuiabá; "agora" (21:00Z) = 17:00 de 15/10.
    expect(quandoDaConversa(new Date('2026-10-15T02:59:00Z'), agora)).toBe('Ontem');
    // 03:30Z = 23:30 de 14/10 em Cuiabá, mas 00:30 de 15/10 em Brasília (hoje).
    expect(quandoDaConversa(new Date('2026-10-15T03:30:00Z'), agora)).toBe('Ontem');
  });
});

describe('iniciais', () => {
  it('primeira letra do primeiro e do último nome', () => {
    expect(iniciais('maria da silva')).toBe('MS');
    expect(iniciais('Ana')).toBe('A');
    expect(iniciais('  ')).toBe('?');
    expect(iniciais(null)).toBe('?');
  });
});

describe('textoNaoLidas', () => {
  it('até 9 mostra o número; acima, 9+', () => {
    expect(textoNaoLidas(9)).toBe('9');
    expect(textoNaoLidas(10)).toBe('9+');
  });
});

describe('painel da conversa', () => {
  it('horário do balão, separador de dia e duração', () => {
    const agora = new Date('2026-10-15T21:00:00Z');
    expect(horaDaMensagem(new Date('2026-10-15T11:05:00Z'))).toBe('08:05');
    expect(rotuloDoDia(new Date('2026-10-15T03:01:00Z'), agora)).toBe('Hoje'); // 00:01
    expect(rotuloDoDia(new Date('2026-09-25T17:42:00Z'), agora)).toBe('25/09/2026');
    expect(formatarDuracao(47)).toBe('0:47');
    expect(formatarDuracao(125)).toBe('2:05');
  });
  it('legenda do autor: cliente, nome do atendente e rótulos fixos', () => {
    expect(legendaDoAutor('CLIENTE', null)).toBe('Cliente');
    expect(legendaDoAutor('ATENDENTE', 'Maria')).toBe('Maria');
    expect(legendaDoAutor('ATENDENTE', null)).toBe('Atendente');
    expect(legendaDoAutor('ASSISTENTE_VIRTUAL', null)).toBe('Assistente Virtual');
    expect(legendaDoAutor('CELULAR', null)).toBe('Enviado pelo celular');
  });
});

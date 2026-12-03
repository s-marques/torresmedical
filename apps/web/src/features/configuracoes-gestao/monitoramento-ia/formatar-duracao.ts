/** "2 min 30 s" a partir de segundos; vazio vira traço. */
export function formatarDuracao(segundos: number | null): string {
  if (segundos === null) return '—';
  if (segundos < 60) return `${segundos} s`;
  const minutos = Math.floor(segundos / 60);
  const resto = segundos % 60;
  if (minutos < 60) return resto ? `${minutos} min ${resto} s` : `${minutos} min`;
  const horas = Math.floor(minutos / 60);
  return `${horas} h ${minutos % 60} min`;
}

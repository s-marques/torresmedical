import { MigracaoLegadoError } from './migracao-legado.error';

/** Uma entidade do legado a migrar. */
export interface EntidadeLegado {
  /** Chave do de-para: nome da tabela legada (ex.: `agendamentos`). */
  nome: string;
  /** Delegate do Prisma que recebe os registros (ex.: `agendamento`). */
  modelo: string;
  /** Nome da entidade no `audit_log` (ex.: `Paciente`). Padrão: `modelo` em PascalCase. */
  auditoria?: string;
  /** Entidades que precisam estar migradas antes (alvo das FKs desta). */
  dependeDe?: string[];
}

/**
 * Ordem de carga: cada entidade vem depois das que ela referencia. Entre entidades independentes,
 * mantém a ordem recebida (resultado determinístico).
 */
export function planoDeCarga(entidades: readonly EntidadeLegado[]): EntidadeLegado[] {
  const porNome = new Map<string, EntidadeLegado>();
  for (const entidade of entidades) {
    if (porNome.has(entidade.nome)) {
      throw new MigracaoLegadoError('ENTIDADE_DUPLICADA', `Entidade repetida: ${entidade.nome}`);
    }
    porNome.set(entidade.nome, entidade);
  }

  const ordem: EntidadeLegado[] = [];
  const estado = new Map<string, 'visitando' | 'pronta'>();
  const visitar = (entidade: EntidadeLegado, caminho: string[]): void => {
    const atual = estado.get(entidade.nome);
    if (atual === 'pronta') return;
    if (atual === 'visitando') {
      throw new MigracaoLegadoError(
        'DEPENDENCIA_CIRCULAR',
        `Dependência circular: ${[...caminho, entidade.nome].join(' → ')}`,
      );
    }
    estado.set(entidade.nome, 'visitando');
    for (const dependencia of entidade.dependeDe ?? []) {
      const pai = porNome.get(dependencia);
      if (!pai) {
        throw new MigracaoLegadoError(
          'DEPENDENCIA_DESCONHECIDA',
          `${entidade.nome} depende de ${dependencia}, que não está na lista de entidades`,
        );
      }
      visitar(pai, [...caminho, entidade.nome]);
    }
    estado.set(entidade.nome, 'pronta');
    ordem.push(entidade);
  };
  for (const entidade of entidades) visitar(entidade, []);
  return ordem;
}

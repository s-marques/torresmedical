import { TransactionHost } from '@nestjs-cls/transactional';
import { Injectable } from '@nestjs/common';
import type { AtendimentoEvolucaoLista, AtendimentoReceitaLista } from '@torres/shared';
import type { PrismaAdapter } from '../../../common/prisma/prisma-transaction';
import { ProfissionaisService } from '../../gestao-profissionais/profissionais/profissionais.service';
import { toEvolucao, toReceita } from '../atendimento-medico/atendimento-medico.service';
import { AtendimentoAcessoService } from './atendimento-acesso.service';

const NAO_EXCLUIDO = { deletedAt: null } as const;

/**
 * Evoluções e receitas manuais de um atendimento, somente leitura, no detalhe da aba
 * "Atendimentos" da tela Prontuários (issue #290). Vale para os atendimentos da tela Atendimento
 * Médico e para os migrados do legado, cujos registros ficam num atendimento sintético.
 */
@Injectable()
export class AtendimentoEvolucoesReceitasService {
  constructor(
    private readonly txHost: TransactionHost<PrismaAdapter>,
    private readonly acesso: AtendimentoAcessoService,
    private readonly profissionais: ProfissionaisService,
  ) {}

  async evolucoes(pacienteId: string, atendimentoId: string): Promise<AtendimentoEvolucaoLista> {
    const atendimento = await this.acesso.carregar(pacienteId, atendimentoId, 'ATENDIMENTOS');
    const evolucoes = await this.txHost.tx.atendimentoEvolucao.findMany({
      where: { atendimentoId: atendimento.id, ...NAO_EXCLUIDO },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    const nome = await this.nomeDoProfissional(atendimento.profissionalId);
    return { data: evolucoes.map((e) => toEvolucao(e, nome)) };
  }

  async receitas(pacienteId: string, atendimentoId: string): Promise<AtendimentoReceitaLista> {
    const atendimento = await this.acesso.carregar(pacienteId, atendimentoId, 'ATENDIMENTOS');
    const receitas = await this.txHost.tx.atendimentoReceita.findMany({
      where: { atendimentoId: atendimento.id, ...NAO_EXCLUIDO },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    const nome = await this.nomeDoProfissional(atendimento.profissionalId);
    return { data: receitas.map((r) => toReceita(r, nome)) };
  }

  private async nomeDoProfissional(profissionalId: string): Promise<string | null> {
    try {
      return (await this.profissionais.detalhe(profissionalId)).nome;
    } catch {
      // Profissional excluído depois do registro: sem nome.
      return null;
    }
  }
}

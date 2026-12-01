import { TransactionHost } from '@nestjs-cls/transactional';
import { Injectable } from '@nestjs/common';
import type { LookupItem, LookupQuery } from '@torres/shared';
import type { Pacote, Prisma } from '../../../generated/prisma/client';
import { EscopoDadosService } from '../../../common/auth/escopo-dados.service';
import {
  buscarPorId,
  juntarDescricao,
  listarLookup,
  type FonteLookup,
} from '../../../common/lookups/lookup-query';
import type { ProvedorLookup } from '../../../common/lookups/lookup.controller';
import type { Page } from '../../../common/pagination/paginate';
import type { PrismaAdapter } from '../../../common/prisma/prisma-transaction';
import { PacientesVinculadosService } from '../../consultorio-assistencial/pacientes-vinculados/pacientes-vinculados.service';

/**
 * Lookup `GET /api/lookups/pacotes`: pacotes ativos, filtrados por `pacienteId` no campo "Pacote"
 * do Novo Agendamento (#287). Usuário restrito (#153) só vê pacotes de pacientes vinculados.
 */
@Injectable()
export class PacotesLookupService implements ProvedorLookup<'pacotes'> {
  private readonly fonte: FonteLookup<Prisma.PacoteWhereInput, Pacote> = {
    findMany: (args) => this.txHost.tx.pacote.findMany(args),
    count: (args) => this.txHost.tx.pacote.count(args),
    findFirst: (args) => this.txHost.tx.pacote.findFirst(args),
  };

  constructor(
    private readonly txHost: TransactionHost<PrismaAdapter>,
    private readonly escopo: EscopoDadosService,
    private readonly vinculados: PacientesVinculadosService,
  ) {}

  async lookup(query: LookupQuery<'pacotes'>): Promise<Page<LookupItem>> {
    let pacienteId: Prisma.PacoteWhereInput['pacienteId'] = query.pacienteId;
    if (this.escopo.restrito()) {
      if (query.pacienteId) await this.vinculados.garantir(query.pacienteId);
      else pacienteId = { in: (await this.vinculados.idsNoEscopo()) ?? [] };
    }
    const where: Prisma.PacoteWhereInput = {
      deletedAt: null,
      status: 'ATIVO',
      pacienteId,
      ...(query.search ? { nome: { contains: query.search, mode: 'insensitive' } } : {}),
    };
    return listarLookup(query, this.fonte, where, this.toItem);
  }

  async findLookupById(id: string): Promise<LookupItem> {
    const pacote = await buscarPorId(this.fonte, id, 'Pacote não encontrado');
    if (this.escopo.restrito()) await this.vinculados.garantir(pacote.pacienteId);
    return this.toItem(pacote);
  }

  private readonly toItem = (p: Pacote): LookupItem => ({
    id: p.id,
    label: p.nome,
    descricao: juntarDescricao(`${p.sessoesTotal - p.sessoesUsadas} sessão(ões) de saldo`),
  });
}

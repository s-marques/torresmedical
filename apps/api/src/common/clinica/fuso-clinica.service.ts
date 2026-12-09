import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { definirFusoClinica, fusoClinica } from './fuso-clinica';

/** Carrega o fuso da clínica (da primeira e única empresa) ao subir a API. */
@Injectable()
export class FusoClinicaService implements OnModuleInit {
  private readonly logger = new Logger(FusoClinicaService.name);

  constructor(private readonly prisma: PrismaService) {}

  async onModuleInit(): Promise<void> {
    try {
      const empresa = await this.prisma.empresa.findFirst({
        orderBy: { createdAt: 'asc' },
        select: { fusoHorario: true },
      });
      if (empresa) definirFusoClinica(empresa.fusoHorario);
    } catch (erro) {
      // Banco ainda sem a coluna (migration pendente) ou indisponível: fica o fuso padrão.
      this.logger.warn(
        { motivo: erro instanceof Error ? erro.name : 'desconhecido' },
        'Fuso da clínica não carregado; usando o atual',
      );
    }
    this.logger.log({ fuso: fusoClinica() }, 'Fuso da clínica');
  }
}

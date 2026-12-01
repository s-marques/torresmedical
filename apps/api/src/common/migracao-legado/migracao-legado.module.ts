import { Module } from '@nestjs/common';
import { MigracaoLegadoService } from './migracao-legado.service';

/** Ferramenta de migração do legado. Importado pelo script da #178, não pela API em produção. */
@Module({
  providers: [MigracaoLegadoService],
  exports: [MigracaoLegadoService],
})
export class MigracaoLegadoModule {}

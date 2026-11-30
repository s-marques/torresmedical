import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { ClsService } from 'nestjs-cls';
import { agendadorLigado } from '../../comercial-atendimento/campanhas/campanhas.agendador';
import { ContratosSalaReajusteAvisoService } from './contratos-sala-reajuste-aviso.service';

/**
 * Todo dia, às 9h (fuso da clínica): avisa os contratos que serão reajustados em até 30 dias
 * (issue #168). `CAMPANHAS_AGENDADOR=off` desliga (testes e2e e instâncias só de leitura).
 */
@Injectable()
export class ContratosSalaReajusteAgendador {
  private readonly logger = new Logger(ContratosSalaReajusteAgendador.name);
  private rodando = false;

  constructor(
    private readonly cls: ClsService,
    private readonly avisos: ContratosSalaReajusteAvisoService,
  ) {}

  @Cron('0 9 * * *', { name: 'aviso-reajuste-contrato', timeZone: 'America/Sao_Paulo' })
  async todoDia(): Promise<void> {
    if (!agendadorLigado() || this.rodando) return;
    this.rodando = true;
    try {
      await this.rodar(new Date());
    } finally {
      this.rodando = false;
    }
  }

  /** Uma rodada (público para os testes). */
  async rodar(agora: Date): Promise<number> {
    try {
      const avisados = await this.cls.run(() => this.avisos.avisarDevidos(agora));
      if (avisados > 0) this.logger.log({ avisados }, 'Avisos de reajuste de contrato enviados');
      return avisados;
    } catch (erro) {
      // Só o tipo/código do erro: a mensagem pode trazer valores (dados pessoais).
      const codigo = (erro as { code?: unknown }).code;
      this.logger.error(
        {
          erro: erro instanceof Error ? erro.name : 'Erro',
          ...(typeof codigo === 'string' ? { codigo } : {}),
        },
        'Falha ao avisar os reajustes de contrato',
      );
      return 0;
    }
  }
}

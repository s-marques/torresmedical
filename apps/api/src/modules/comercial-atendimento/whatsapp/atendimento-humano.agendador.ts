import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { ClsService } from 'nestjs-cls';
import { agendadorLigado } from '../campanhas/campanhas.agendador';
import { AtendimentoHumanoService } from './atendimento-humano.service';

/** A cada minuto: avisa a recepção das conversas que passaram do limite sem resposta (#176). */
@Injectable()
export class AtendimentoHumanoAgendador {
  private readonly logger = new Logger(AtendimentoHumanoAgendador.name);
  private rodando = false;

  constructor(
    private readonly cls: ClsService,
    private readonly humano: AtendimentoHumanoService,
  ) {}

  @Cron(CronExpression.EVERY_MINUTE, { name: 'atendimento-humano-sem-resposta' })
  async aCadaMinuto(): Promise<void> {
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
      const total = await this.cls.run(() => this.humano.alertarSemResposta(agora));
      if (total > 0) this.logger.log({ total }, 'Conversas sem resposta da recepção');
      return total;
    } catch (erro) {
      // Só o tipo/código do erro: a mensagem pode trazer valores (dados pessoais).
      const codigo = (erro as { code?: unknown }).code;
      this.logger.error(
        {
          erro: erro instanceof Error ? erro.name : 'Erro',
          ...(typeof codigo === 'string' ? { codigo } : {}),
        },
        'Falha no agendador de conversas sem resposta',
      );
      return 0;
    }
  }
}

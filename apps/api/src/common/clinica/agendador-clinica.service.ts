import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import { DiscoveryService, MetadataScanner, Reflector } from '@nestjs/core';
import { SchedulerRegistry } from '@nestjs/schedule';
import { CronJob, CronTime } from 'cron';
import { CRON_CLINICA, type CronClinicaOpcoes } from './cron-clinica';
import { aoMudarFuso, fusoClinica } from './fuso-clinica';

interface JobClinica extends CronClinicaOpcoes {
  job: CronJob<null, null>;
}

/**
 * Agenda os métodos com `@CronClinica` no fuso da clínica (issue #366). Os jobs nascem na subida
 * da API, depois que o `FusoClinicaService` carregou o fuso da empresa (`onModuleInit` roda antes
 * de todo `onApplicationBootstrap`). Quando o fuso é trocado em Minha Empresa, cada job é
 * reagendado na hora, sem reiniciar a API. Ficam no `SchedulerRegistry`, que os para no desligamento.
 */
@Injectable()
export class AgendadorClinicaService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(AgendadorClinicaService.name);
  private readonly jobs: JobClinica[] = [];
  private cancelarInscricao?: () => void;

  constructor(
    private readonly discovery: DiscoveryService,
    private readonly scanner: MetadataScanner,
    private readonly reflector: Reflector,
    private readonly registry: SchedulerRegistry,
  ) {}

  onApplicationBootstrap(): void {
    for (const { instancia, metodo, opcoes } of this.descobrir()) {
      const job = CronJob.from({
        cronTime: opcoes.expressao,
        timeZone: fusoClinica(),
        name: opcoes.nome,
        waitForCompletion: true,
        start: true,
        onTick: () => this.disparar(opcoes.nome, () => metodo.call(instancia)),
      });
      this.registry.addCronJob(opcoes.nome, job);
      this.jobs.push({ ...opcoes, job });
    }
    this.cancelarInscricao = aoMudarFuso((fuso) => this.reagendar(fuso));
    this.logger.log({ jobs: this.jobs.length, fuso: fusoClinica() }, 'Agendadores da clínica');
  }

  onModuleDestroy(): void {
    this.cancelarInscricao?.();
  }

  /** Passa todos os jobs para o fuso informado; o próximo disparo já segue o novo relógio. */
  reagendar(fuso: string): void {
    for (const { expressao, job } of this.jobs) job.setTime(new CronTime(expressao, fuso));
    this.logger.log({ jobs: this.jobs.length, fuso }, 'Agendadores reagendados no novo fuso');
  }

  /** Nomes e próximo disparo de cada job (para testes e diagnóstico). */
  agendados(): { nome: string; proximo: Date }[] {
    return this.jobs.map(({ nome, job }) => ({ nome, proximo: job.nextDate().toJSDate() }));
  }

  private async disparar(nome: string, executar: () => unknown): Promise<void> {
    try {
      await executar();
    } catch (erro) {
      // Os agendadores já tratam os próprios erros; isto só evita derrubar o processo.
      this.logger.error(
        { job: nome, erro: erro instanceof Error ? erro.name : 'Erro' },
        'Falha no agendador',
      );
    }
  }

  private descobrir(): {
    instancia: object;
    metodo: (...args: unknown[]) => unknown;
    opcoes: CronClinicaOpcoes;
  }[] {
    const achados: ReturnType<AgendadorClinicaService['descobrir']> = [];
    for (const wrapper of this.discovery.getProviders()) {
      const instancia: unknown = wrapper.instance;
      if (!wrapper.isDependencyTreeStatic() || !instancia || typeof instancia !== 'object')
        continue;
      const prototipo = Object.getPrototypeOf(instancia) as Record<string, unknown> | null;
      if (!prototipo) continue;
      for (const nome of this.scanner.getAllMethodNames(prototipo)) {
        const metodo = prototipo[nome];
        if (typeof metodo !== 'function') continue;
        const opcoes = this.reflector.get<CronClinicaOpcoes | undefined>(CRON_CLINICA, metodo);
        if (opcoes) {
          achados.push({ instancia, metodo: metodo as (...args: unknown[]) => unknown, opcoes });
        }
      }
    }
    return achados;
  }
}

import { Injectable, type INestApplicationContext } from '@nestjs/common';
import { ScheduleModule, SchedulerRegistry } from '@nestjs/schedule';
import { Test } from '@nestjs/testing';
import { AgendadorClinicaService } from './agendador-clinica.service';
import { ClinicaModule } from './clinica.module';
import { CronClinica, proximoDisparo } from './cron-clinica';
import { definirFusoClinica } from './fuso-clinica';

@Injectable()
class RotinasExemplo {
  readonly chamadas: string[] = [];

  @CronClinica('0 6 * * *', 'exemplo-6h')
  seisHoras(): void {
    this.chamadas.push('6h');
  }

  @CronClinica('0 8-18 * * *', 'exemplo-regua')
  aCadaHora(): Promise<void> {
    this.chamadas.push('regua');
    return Promise.reject(new Error('falha da rotina'));
  }

  /** Sem a anotação: não vira job. */
  semAgenda(): void {}
}

describe('AgendadorClinicaService', () => {
  let app: INestApplicationContext;

  async function subir(): Promise<void> {
    const modulo = await Test.createTestingModule({
      imports: [ScheduleModule.forRoot(), ClinicaModule],
      providers: [RotinasExemplo],
    }).compile();
    app = await modulo.init();
  }

  const job = (nome: string) => app.get(SchedulerRegistry).getCronJob(nome);
  const proximo = (nome: string) => job(nome).nextDate().toJSDate().toISOString();

  afterEach(async () => {
    await app?.close();
    definirFusoClinica('America/Sao_Paulo');
  });

  it('agenda só os métodos com @CronClinica, no fuso da clínica', async () => {
    await subir();
    const nomes = app
      .get(AgendadorClinicaService)
      .agendados()
      .map((a) => a.nome);
    expect(nomes.sort()).toEqual(['exemplo-6h', 'exemplo-regua']);
    expect(job('exemplo-6h').isActive).toBe(true);
    expect(proximo('exemplo-6h')).toBe(
      proximoDisparo('0 6 * * *', 'America/Sao_Paulo').toISOString(),
    );
  });

  it('com a clínica em Cuiabá desde a subida, dispara no horário de Cuiabá', async () => {
    definirFusoClinica('America/Cuiaba');
    await subir();
    expect(proximo('exemplo-6h')).toBe(proximoDisparo('0 6 * * *', 'America/Cuiaba').toISOString());
    expect(proximo('exemplo-regua')).toBe(
      proximoDisparo('0 8-18 * * *', 'America/Cuiaba').toISOString(),
    );
  });

  it('trocar o fuso reagenda todos os jobs na hora, sem reiniciar', async () => {
    await subir();
    definirFusoClinica('America/Cuiaba');
    expect(proximo('exemplo-6h')).toBe(proximoDisparo('0 6 * * *', 'America/Cuiaba').toISOString());
    expect(proximo('exemplo-regua')).toBe(
      proximoDisparo('0 8-18 * * *', 'America/Cuiaba').toISOString(),
    );
    expect(job('exemplo-6h').isActive).toBe(true);

    definirFusoClinica('America/Sao_Paulo');
    expect(proximo('exemplo-6h')).toBe(
      proximoDisparo('0 6 * * *', 'America/Sao_Paulo').toISOString(),
    );
  });

  it('o disparo chama o método da rotina; um erro dela não derruba o processo', async () => {
    await subir();
    const rotinas = app.get(RotinasExemplo);
    await job('exemplo-6h').fireOnTick();
    await expect(job('exemplo-regua').fireOnTick()).resolves.toBeUndefined();
    expect(rotinas.chamadas).toEqual(['6h', 'regua']);
  });

  it('depois de desligar a API, trocar o fuso não mexe mais nos jobs', async () => {
    await subir();
    const servico = app.get(AgendadorClinicaService);
    const reagendar = jest.spyOn(servico, 'reagendar');
    await app.close();
    definirFusoClinica('America/Cuiaba');
    expect(reagendar).not.toHaveBeenCalled();
  });
});

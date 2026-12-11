import { Module } from '@nestjs/common';
import { DiscoveryModule } from '@nestjs/core';
import { AgendadorClinicaService } from './agendador-clinica.service';

/** Agendamento das rotinas no fuso da clínica (`@CronClinica`, issue #366). */
@Module({
  imports: [DiscoveryModule],
  providers: [AgendadorClinicaService],
  exports: [AgendadorClinicaService],
})
export class ClinicaModule {}

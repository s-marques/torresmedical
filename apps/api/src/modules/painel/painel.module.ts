import { Module } from '@nestjs/common';
import { ALERTA_REGRAS } from '../../common/alertas/alerta-regra';
import { ComercialAtendimentoModule } from '../comercial-atendimento/comercial-atendimento.module';
import { ComprasEstoqueModule } from '../compras-estoque/compras-estoque.module';
import { ConfiguracoesGestaoModule } from '../configuracoes-gestao/configuracoes-gestao.module';
import { FinanceiroAlertasRegras } from '../financeiro/alertas/financeiro-alertas.regras';
import { FinanceiroModule } from '../financeiro/financeiro.module';
import { GestaoProfissionaisModule } from '../gestao-profissionais/gestao-profissionais.module';
import { AlertasAgendador } from './alertas/alertas.agendador';
import { AlertasController } from './alertas/alertas.controller';
import { AlertasService } from './alertas/alertas.service';
import { AssistenteController } from './assistente/assistente.controller';
import { AssistenteService } from './assistente/assistente.service';
import { FerramentasAssistente } from './assistente/ferramentas-assistente';
import { PROVEDOR_IA } from './assistente/provedor-ia';
import { carregarConfigOpenAi, ProvedorOpenAi } from './assistente/provedor-openai';
import { BuscaController } from './busca/busca.controller';
import { BuscaService } from './busca/busca.service';
import { DashboardController } from './dashboard/dashboard.controller';
import { DashboardService } from './dashboard/dashboard.service';
import { OcupacaoService } from './ocupacao/ocupacao.service';

/** Módulo PAINEL do inventário. Só consome dados dos outros módulos, por services exportados. */
@Module({
  imports: [
    ComercialAtendimentoModule,
    ComprasEstoqueModule,
    ConfiguracoesGestaoModule,
    FinanceiroModule,
    GestaoProfissionaisModule,
  ],
  controllers: [DashboardController, AlertasController, BuscaController, AssistenteController],
  providers: [
    DashboardService,
    OcupacaoService,
    BuscaService,
    // Assistente Inteligente (#59): o provedor de IA é trocável por este token.
    AssistenteService,
    FerramentasAssistente,
    {
      provide: PROVEDOR_IA,
      useFactory: () => new ProvedorOpenAi(carregarConfigOpenAi(process.env)),
    },
    AlertasService,
    AlertasAgendador,
    // Regras da central de notificações (#160): cada módulo dono do dado contribui com as suas.
    {
      provide: ALERTA_REGRAS,
      useFactory: (financeiro: FinanceiroAlertasRegras) => [...financeiro.regras()],
      inject: [FinanceiroAlertasRegras],
    },
  ],
  // Ocupação no relatório mensal da gestão (#171).
  exports: [OcupacaoService],
})
export class PainelModule {}

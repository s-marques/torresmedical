import { forwardRef, Module } from '@nestjs/common';
import { ComercialAtendimentoModule } from '../../comercial-atendimento/comercial-atendimento.module';
import { ConfiguracoesGestaoModule } from '../../configuracoes-gestao/configuracoes-gestao.module';
import { GestaoProfissionaisModule } from '../../gestao-profissionais/gestao-profissionais.module';
import { OcupacaoService } from './ocupacao.service';

/**
 * Cálculo da ocupação (#139), separado do PainelModule para o Financeiro > Indicadores usar o mesmo
 * número (#409) sem importar o Painel inteiro, que depende do Financeiro.
 */
@Module({
  imports: [
    forwardRef(() => ComercialAtendimentoModule),
    forwardRef(() => ConfiguracoesGestaoModule),
    forwardRef(() => GestaoProfissionaisModule),
  ],
  providers: [OcupacaoService],
  exports: [OcupacaoService],
})
export class OcupacaoModule {}

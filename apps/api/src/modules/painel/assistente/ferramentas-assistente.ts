import { Injectable } from '@nestjs/common';
import type { Permissao } from '@torres/shared';
import { EscopoDadosService } from '../../../common/auth/escopo-dados.service';
import type { UsuarioAutenticado } from '../../../common/auth/usuario-autenticado';
import { RecepcaoService } from '../../comercial-atendimento/recepcao/recepcao.service';
import { IndicadoresFinanceirosService } from '../../financeiro/indicadores/indicadores.service';
import { hojeNaClinica } from '../../financeiro/inadimplencia/inadimplencia.service';
import type { FerramentaIa } from './provedor-ia';

const MES = /^\d{4}-(0[1-9]|1[0-2])$/;
/** Agendamento que saiu do dia não conta como agendado. */
const FORA_DO_DIA = new Set(['CANCELADO', 'REAGENDAR']);

/**
 * Ferramentas que o assistente oferece ao modelo (issue #59). Só entram as que o usuário pode
 * consultar: uma ferramenta fora da permissão ou do escopo dele nem é apresentada ao modelo. Os
 * resultados são totais, sem nome, CPF ou telefone, para o provedor externo receber o mínimo.
 */
@Injectable()
export class FerramentasAssistente {
  constructor(
    private readonly recepcao: RecepcaoService,
    private readonly indicadores: IndicadoresFinanceirosService,
    private readonly escopo: EscopoDadosService,
  ) {}

  para(usuario: Pick<UsuarioAutenticado, 'permissoes'>): FerramentaIa[] {
    const pode = (permissao: Permissao) => usuario.permissoes.has(permissao);
    const ferramentas: FerramentaIa[] = [this.agendamentosHoje()];
    // Financeiro é visão da administração: o perfil restrito a profissionais fica de fora.
    if (pode('financeiro.indicadores.ver') && !this.escopo.restrito()) {
      ferramentas.push(this.faturamentoDoMes());
    }
    return ferramentas;
  }

  private agendamentosHoje(): FerramentaIa {
    return {
      nome: 'agendamentos_hoje',
      descricao:
        'Quantidade de agendamentos de hoje na clínica, no total e por status. ' +
        'Cancelados e "a reagendar" não entram no total de agendados.',
      parametros: { type: 'object', properties: {}, additionalProperties: false },
      executar: async () => {
        const resumo = await this.recepcao.resumoDoDia();
        const porStatus = resumo.porStatus as Record<string, number>;
        const agendados = Object.entries(porStatus)
          .filter(([status]) => !FORA_DO_DIA.has(status))
          .reduce((total, [, quantidade]) => total + quantidade, 0);
        return {
          data: hojeNaClinica(),
          agendados,
          porStatus,
          profissionaisComAtendimento: resumo.profissionaisComAtendimento,
        };
      },
    };
  }

  private faturamentoDoMes(): FerramentaIa {
    return {
      nome: 'faturamento_mes',
      descricao:
        'Faturamento total (contas a receber não canceladas, por competência) de um mês, ' +
        'em reais, com o do mês anterior para comparação. Sem o parâmetro, usa o mês atual.',
      parametros: {
        type: 'object',
        properties: {
          mes: { type: 'string', description: 'Mês no formato AAAA-MM. Opcional.' },
        },
        additionalProperties: false,
      },
      executar: async ({ mes }) => {
        const pedido = typeof mes === 'string' && MES.test(mes) ? mes : undefined;
        const resultado = await this.indicadores.obter({ mes: pedido });
        const faturamento = resultado.indicadores.find((i) => i.id === 'faturamento-total');
        return {
          mes: resultado.mes,
          faturamentoTotal: faturamento?.valor ?? null,
          mesAnterior: resultado.mesAnterior,
          faturamentoMesAnterior: faturamento?.anterior ?? null,
          moeda: 'BRL',
        };
      },
    };
  }
}

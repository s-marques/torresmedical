import { forwardRef, Module } from '@nestjs/common';
import { criarLookupController } from '../../common/lookups/lookup.controller';
import { criarRelatoriosController } from '../../common/relatorios/relatorios.controller';
import { ComercialAtendimentoModule } from '../comercial-atendimento/comercial-atendimento.module';
import { ConfiguracoesGestaoModule } from '../configuracoes-gestao/configuracoes-gestao.module';
import { FinanceiroModule } from '../financeiro/financeiro.module';
import { GestaoProfissionaisModule } from '../gestao-profissionais/gestao-profissionais.module';
import { BaixasInsumosController } from './baixas-insumos/baixas-insumos.controller';
import { BaixasInsumosService } from './baixas-insumos/baixas-insumos.service';
import { CategoriasController } from './categorias/categorias.controller';
import { CategoriasService } from './categorias/categorias.service';
import { ComprasController } from './compras/compras.controller';
import { ComprasService } from './compras/compras.service';
import { EstoqueController } from './estoque/estoque.controller';
import { EstoqueService } from './estoque/estoque.service';
import { FornecedoresController } from './fornecedores/fornecedores.controller';
import { FornecedoresService } from './fornecedores/fornecedores.service';
import { LotesController } from './lotes/lotes.controller';
import { LotesService } from './lotes/lotes.service';
import { PedidosCompraController } from './pedidos-compra/pedidos-compra.controller';
import { PedidosCompraService } from './pedidos-compra/pedidos-compra.service';
import { ProdutosController } from './produtos/produtos.controller';
import { ProdutosService } from './produtos/produtos.service';
import { RelatorioReceitaSku } from './relatorios/relatorio-receita-sku';
import { RelatoriosEstoque } from './relatorios/relatorios-estoque';
import { SkusCoworkingController } from './skus-coworking/skus-coworking.controller';
import { SkusCoworkingService } from './skus-coworking/skus-coworking.service';
import { UnidadesMedidaController } from './unidades-medida/unidades-medida.controller';
import { UnidadesMedidaService } from './unidades-medida/unidades-medida.service';

const SERVICES = [
  FornecedoresService,
  ProdutosService,
  CategoriasService,
  UnidadesMedidaService,
  ComprasService,
  LotesService,
  EstoqueService,
  PedidosCompraService,
  BaixasInsumosService,
  SkusCoworkingService,
  RelatorioReceitaSku,
  RelatoriosEstoque,
];

/**
 * Módulo COMPRAS / ESTOQUE do inventário. Dono das entidades Fornecedor, Produto/Serviço,
 * Categoria e Unidade de medida, da Entrada de Compras, do Estoque (saldo e movimentações), dos
 * Lotes / Validade e dos Pedidos de Compra (Pedidos em Trânsito).
 */ import { ComprasArquivosAcesso } from './compras-arquivos.acesso';

@Module({
  imports: [
    forwardRef(() => FinanceiroModule),
    forwardRef(() => ComercialAtendimentoModule),
    forwardRef(() => GestaoProfissionaisModule),
    forwardRef(() => ConfiguracoesGestaoModule),
  ],
  controllers: [
    criarLookupController('fornecedores', FornecedoresService),
    FornecedoresController,
    criarLookupController('produtos', ProdutosService),
    ProdutosController,
    criarLookupController('categorias', CategoriasService),
    CategoriasController,
    criarLookupController('skus-coworking', SkusCoworkingService),
    SkusCoworkingController,
    criarLookupController('unidades-medida', UnidadesMedidaService),
    UnidadesMedidaController,
    ComprasController,
    EstoqueController,
    LotesController,
    PedidosCompraController,
    BaixasInsumosController,
    criarRelatoriosController('compras-estoque.relatorios', RelatoriosEstoque),
  ],
  providers: [...SERVICES, ComprasArquivosAcesso],
  exports: SERVICES,
})
export class ComprasEstoqueModule {}

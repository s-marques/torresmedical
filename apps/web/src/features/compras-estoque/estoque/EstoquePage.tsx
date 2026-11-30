import {
  listMovimentacoesQuerySchema,
  listPosicaoQuerySchema,
  movimentacaoEstoquePageSchema,
  posicaoEstoquePageSchema,
  ROTULO_ESTOQUE_STATUS,
  ROTULO_TIPO_MOVIMENTACAO,
  TIPOS_MOVIMENTACAO,
  ESTOQUE_STATUS_FILTRO,
} from '@torres/shared';
import { CircleArrowDownIcon, CircleArrowUpIcon, RefreshCwIcon } from 'lucide-react';
import { useMemo, useState } from 'react';
import { DataGrid } from '@/components/shared/data-grid/DataGrid';
import type { FiltroGrid, FiltroStatus } from '@/components/shared/data-grid/tipos';
import { PageHeader } from '@/components/shared/PageHeader';
import { SePermitido } from '@/components/shared/SePermitido';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useLookup } from '@/lib/api/lookups';
import { AbaAjustes } from './AbaAjustes';
import { AbaAlertas } from './AbaAlertas';
import { AbaSugestao } from './AbaSugestao';
import { CardsResumo } from './CardsResumo';
import { COLUNAS_MOVIMENTACOES, COLUNAS_POSICAO } from './colunas';
import { ModalEntrada } from './ModalEntrada';
import { ModalSaida } from './ModalSaida';
import { URL_MOVIMENTACOES, URL_POSICAO } from './use-estoque';

const STATUS_POSICAO: FiltroStatus = {
  opcoes: ESTOQUE_STATUS_FILTRO.map((valor) => ({ valor, rotulo: ROTULO_ESTOQUE_STATUS[valor] })),
};

const TIPOS: FiltroStatus = {
  parametro: 'tipo',
  opcoes: TIPOS_MOVIMENTACAO.map((valor) => ({ valor, rotulo: ROTULO_TIPO_MOVIMENTACAO[valor] })),
};

const PERIODO: readonly FiltroGrid[] = [
  { tipo: 'periodo', rotulo: 'Período', parametroDe: 'de', parametroAte: 'ate' },
];

type Aba = 'posicao' | 'movimentacoes' | 'ajustes' | 'alertas' | 'sugestao';

/** Filtro "Todas categorias" com as categorias de produto. */
function useFiltroCategoria(): readonly FiltroGrid[] {
  const categorias = useLookup('categorias', '', { filtros: { tipo: 'produto' } });
  return useMemo(
    () => [
      {
        tipo: 'select',
        parametro: 'categoriaId',
        rotulo: 'Todas categorias',
        opcoes: (categorias.data?.data ?? []).map((c) => ({ valor: c.id, rotulo: c.label })),
      },
    ],
    [categorias.data],
  );
}

/**
 * Estoque (`/estoque`, docs/inventario/telas/compras-estoque-estoque.md): cards de resumo e as
 * abas Posição, Movimentações, Ajustes, Alertas e Sugestão. O botão "Ajuste" abre a aba Ajustes,
 * como no sistema atual.
 */
export default function EstoquePage() {
  const [aba, setAba] = useState<Aba>('posicao');
  const [modal, setModal] = useState<'entrada' | 'saida' | null>(null);
  const filtroCategoria = useFiltroCategoria();

  return (
    <div className="grid gap-6">
      <PageHeader
        titulo="Estoque"
        descricao="Gerenciamento de estoque e inventário."
        acoes={
          <>
            <SePermitido permissao="compras-estoque.estoque.criar">
              <Button
                type="button"
                className="bg-emerald-600 text-white hover:bg-emerald-700"
                onClick={() => setModal('entrada')}
              >
                <CircleArrowUpIcon aria-hidden />
                Entrada
              </Button>
              <Button type="button" variant="destructive" onClick={() => setModal('saida')}>
                <CircleArrowDownIcon aria-hidden />
                Saída
              </Button>
            </SePermitido>
            <SePermitido permissao="compras-estoque.estoque.editar">
              <Button type="button" variant="outline" onClick={() => setAba('ajustes')}>
                <RefreshCwIcon aria-hidden />
                Ajuste
              </Button>
            </SePermitido>
          </>
        }
      />

      <CardsResumo />

      <Tabs value={aba} onValueChange={(valor) => setAba(valor as Aba)}>
        <TabsList>
          <TabsTrigger value="posicao">Posição</TabsTrigger>
          <TabsTrigger value="movimentacoes">Movimentações</TabsTrigger>
          <SePermitido permissao="compras-estoque.estoque.editar">
            <TabsTrigger value="ajustes">Ajustes</TabsTrigger>
          </SePermitido>
          <TabsTrigger value="alertas">Alertas</TabsTrigger>
          <TabsTrigger value="sugestao">Sugestão</TabsTrigger>
        </TabsList>

        <TabsContent value="posicao">
          <DataGrid
            url={URL_POSICAO}
            schema={posicaoEstoquePageSchema}
            querySchema={listPosicaoQuerySchema}
            colunas={COLUNAS_POSICAO}
            busca="Buscar produto..."
            status={STATUS_POSICAO}
            filtros={filtroCategoria}
            mensagemVazio="Nenhum produto encontrado."
            tamanhosPagina={[20, 50, 100]}
          />
        </TabsContent>

        <TabsContent value="movimentacoes">
          <DataGrid
            url={URL_MOVIMENTACOES}
            schema={movimentacaoEstoquePageSchema}
            querySchema={listMovimentacoesQuerySchema}
            colunas={COLUNAS_MOVIMENTACOES}
            busca="Buscar produto por nome ou SKU..."
            status={TIPOS}
            filtros={PERIODO}
            mensagemVazio="Nenhuma movimentação encontrada."
            tamanhosPagina={[20, 50, 100]}
          />
        </TabsContent>

        <TabsContent value="ajustes">
          <AbaAjustes />
        </TabsContent>

        <TabsContent value="alertas">
          <AbaAlertas />
        </TabsContent>

        <TabsContent value="sugestao">
          <AbaSugestao filtros={filtroCategoria} />
        </TabsContent>
      </Tabs>

      {modal === 'entrada' && <ModalEntrada onFechar={() => setModal(null)} />}
      {modal === 'saida' && <ModalSaida onFechar={() => setModal(null)} />}
    </div>
  );
}

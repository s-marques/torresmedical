import {
  exportSugestaoQuerySchema,
  listSugestaoQuerySchema,
  PRIORIDADES_SUGESTAO,
  ROTULO_PRIORIDADE_SUGESTAO,
  sugestaoCompraPageSchema,
  type SugestaoCompra,
} from '@torres/shared';
import { ShoppingCartIcon } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { DataGrid } from '@/components/shared/data-grid/DataGrid';
import type {
  ExportacaoGrid,
  FiltroGrid,
  FiltroStatus,
  SelecaoGrid,
} from '@/components/shared/data-grid/tipos';
import { Button } from '@/components/ui/button';
import { usePermissao } from '@/lib/auth/use-sessao';
import { ModalPedido } from '../pedidos-compra/ModalPedido';
import { COLUNAS_SUGESTAO } from './colunas';
import { agruparPorFornecedor, type PedidoSugerido } from './gerar-pedidos';
import { URL_SUGESTAO } from './use-estoque';

const PRIORIDADES: FiltroStatus = {
  parametro: 'prioridade',
  opcoes: PRIORIDADES_SUGESTAO.map((valor) => ({
    valor,
    rotulo: ROTULO_PRIORIDADE_SUGESTAO[valor],
  })),
};

const EXPORTACAO_SUGESTAO: ExportacaoGrid = {
  permissao: 'compras-estoque.estoque.exportar',
  nomeArquivo: 'sugestao-compra',
  schema: exportSugestaoQuerySchema,
};

/**
 * Aba Sugestão do Estoque. Com a permissão de criar pedidos, cada linha tem um checkbox e o
 * botão "Gerar pedido" abre o modal "Novo Pedido de Compra" já preenchido, um por fornecedor
 * (issue #203). A seleção vale entre páginas e filtros.
 */
export function AbaSugestao({ filtros }: Readonly<{ filtros: readonly FiltroGrid[] }>) {
  const { t } = useTranslation();
  const podeGerar = usePermissao('compras-estoque.pedidos-transito.criar');
  const [escolhidas, setEscolhidas] = useState<ReadonlyMap<string, SugestaoCompra>>(new Map());
  const [fila, setFila] = useState<{ pedidos: PedidoSugerido[]; indice: number } | null>(null);

  const selecao = useMemo<SelecaoGrid<SugestaoCompra> | undefined>(
    () =>
      podeGerar
        ? {
            selecionados: new Set(escolhidas.keys()),
            onAlternar: (linhas, marcado) =>
              setEscolhidas((atual) => {
                const novo = new Map(atual);
                for (const linha of linhas) {
                  if (marcado) novo.set(linha.id, linha);
                  else novo.delete(linha.id);
                }
                return novo;
              }),
            rotulo: (linha) => t('sugestaoPedido.selecionar', { nome: linha.nome }),
          }
        : undefined,
    [podeGerar, escolhidas, t],
  );

  function gerar() {
    const { pedidos, semFornecedor } = agruparPorFornecedor([...escolhidas.values()]);
    if (pedidos.length === 0) {
      toast.warning(t('sugestaoPedido.nenhumFornecedor'));
      return;
    }
    if (semFornecedor.length > 0) {
      toast.warning(t('sugestaoPedido.semFornecedor', { count: semFornecedor.length }));
    }
    setFila({ pedidos, indice: 0 });
  }

  /** Pedido criado: os produtos dele saem da seleção e o modal passa para o próximo fornecedor. */
  function aoSalvar() {
    if (!fila) return;
    const criado = fila.pedidos[fila.indice];
    setEscolhidas((atual) => {
      const novo = new Map(atual);
      for (const id of criado?.produtoIds ?? []) novo.delete(id);
      return novo;
    });
    const proximo = fila.indice + 1;
    setFila(proximo < fila.pedidos.length ? { ...fila, indice: proximo } : null);
  }

  const atual = fila?.pedidos[fila.indice];

  return (
    <div className="grid gap-4">
      {podeGerar && (
        <div className="flex flex-wrap items-center justify-end gap-2">
          {escolhidas.size > 0 && (
            <>
              <span className="text-sm text-muted-foreground" aria-live="polite">
                {t('sugestaoPedido.selecionados', { count: escolhidas.size })}
              </span>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setEscolhidas(new Map())}
              >
                {t('sugestaoPedido.limpar')}
              </Button>
            </>
          )}
          <Button type="button" disabled={escolhidas.size === 0} onClick={gerar}>
            <ShoppingCartIcon aria-hidden />
            {t('sugestaoPedido.gerar')}
          </Button>
        </div>
      )}

      <DataGrid
        url={URL_SUGESTAO}
        schema={sugestaoCompraPageSchema}
        querySchema={listSugestaoQuerySchema}
        colunas={COLUNAS_SUGESTAO}
        busca="Buscar produto..."
        status={PRIORIDADES}
        filtros={filtros}
        exportacao={EXPORTACAO_SUGESTAO}
        selecao={selecao}
        mensagemVazio="Nenhum produto para sugerir."
        tamanhosPagina={[20, 50, 100]}
      />

      {fila && atual && (
        <ModalPedido
          key={atual.fornecedorId}
          valoresIniciais={atual.valoresIniciais}
          descricao={t('sugestaoPedido.progresso', {
            atual: fila.indice + 1,
            total: fila.pedidos.length,
          })}
          onFechar={() => setFila(null)}
          onSalvo={aoSalvar}
        />
      )}
    </div>
  );
}

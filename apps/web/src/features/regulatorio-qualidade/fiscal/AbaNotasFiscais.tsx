import {
  exportNotasFiscaisQuerySchema,
  listNotasFiscaisQuerySchema,
  NOTA_FISCAL_STATUS,
  NOTA_FISCAL_TIPOS,
  notaFiscalPageSchema,
  type NotaFiscal,
} from '@torres/shared';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { DataGrid } from '@/components/shared/data-grid/DataGrid';
import type { ColunaGrid, ExportacaoGrid, FiltroGrid } from '@/components/shared/data-grid/tipos';
import { formatarData } from '@/lib/formatar';
import { formatarMoeda } from '@/lib/forms/mascaras';
import { URL_NOTAS_FISCAIS } from './use-fiscal';

const EXPORTACAO: ExportacaoGrid = {
  permissao: 'regulatorio-qualidade.fiscal.exportar',
  nomeArquivo: 'notas-fiscais',
  url: `${URL_NOTAS_FISCAIS}/export`,
  schema: exportNotasFiscaisQuerySchema,
};

/**
 * Aba "Notas Fiscais" (docs/inventario/telas/regulatorio-qualidade-fiscal.md): grid com chips de
 * tipo (NFSe, NFe, NFCe) e de status (Autorizada, Pendente, Cancelada), busca, colunas e exportação.
 */
export function AbaNotasFiscais() {
  const { t } = useTranslation();

  const colunas = useMemo<ColunaGrid<NotaFiscal>[]>(() => {
    const titulo = (chave: string) => t(`fiscal.colunas.${chave}`);
    return [
      {
        id: 'tipo',
        titulo: titulo('tipo'),
        ordenavel: true,
        exportavel: true,
        celula: (n) => t(`fiscal.tipos.${n.tipo}`),
      },
      { id: 'numero', titulo: titulo('numero'), ordenavel: true, exportavel: true },
      { id: 'serie', titulo: titulo('serie'), ordenavel: true, exportavel: true },
      {
        id: 'clienteNome',
        titulo: titulo('cliente'),
        ordenavel: true,
        exportavel: true,
        tituloCartao: true,
      },
      {
        id: 'valorTotal',
        titulo: titulo('valor'),
        ordenavel: true,
        exportavel: true,
        celula: (n) => formatarMoeda(n.valorTotal),
      },
      {
        id: 'status',
        titulo: titulo('status'),
        ordenavel: true,
        exportavel: true,
        celula: (n) => t(`fiscal.status.${n.status}`),
      },
      {
        id: 'dataEmissao',
        titulo: titulo('dataEmissao'),
        ordenavel: true,
        exportavel: true,
        celula: (n) => formatarData(n.dataEmissao) || '-',
      },
    ];
  }, [t]);

  const filtros = useMemo<FiltroGrid[]>(
    () => [
      {
        tipo: 'chips',
        parametro: 'tipo',
        rotulo: t('fiscal.filtroTipo'),
        rotuloTodos: t('fiscal.todas'),
        opcoes: NOTA_FISCAL_TIPOS.map((valor) => ({ valor, rotulo: t(`fiscal.tipos.${valor}`) })),
      },
      {
        tipo: 'chips',
        parametro: 'status',
        rotulo: t('grid.filtrarStatus'),
        rotuloTodos: t('fiscal.todas'),
        opcoes: NOTA_FISCAL_STATUS.map((valor) => ({
          valor,
          rotulo: t(`fiscal.status.${valor}`),
        })),
      },
    ],
    [t],
  );

  return (
    <DataGrid
      url={URL_NOTAS_FISCAIS}
      schema={notaFiscalPageSchema}
      querySchema={listNotasFiscaisQuerySchema}
      colunas={colunas}
      busca={t('fiscal.buscar')}
      filtros={filtros}
      exportacao={EXPORTACAO}
      mensagemVazio={t('fiscal.vazio')}
    />
  );
}

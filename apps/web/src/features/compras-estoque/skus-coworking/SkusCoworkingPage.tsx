import {
  exportSkusCoworkingQuerySchema,
  listSkusCoworkingQuerySchema,
  SKU_CATEGORIAS,
  skuCoworkingPageSchema,
  type SkuCoworking,
} from '@torres/shared';
import { CoinsIcon, PencilIcon, PlusIcon, Trash2Icon } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ConfirmDialog } from '@/components/shared/ConfirmDialog';
import { DataGrid } from '@/components/shared/data-grid/DataGrid';
import type {
  AcaoLinha,
  ColunaGrid,
  ExportacaoGrid,
  FiltroGrid,
  FiltroStatus,
} from '@/components/shared/data-grid/tipos';
import { PageHeader } from '@/components/shared/PageHeader';
import { SePermitido } from '@/components/shared/SePermitido';
import { StatusAtivo } from '@/components/shared/StatusBadge';
import { Button } from '@/components/ui/button';
import { formatarMoeda } from '@/lib/forms/mascaras';
import { ModalPrecosSku } from './ModalPrecosSku';
import { ModalSku } from './ModalSku';
import { URL_SKUS, useExcluirSku } from './use-skus';

const EXPORTACAO: ExportacaoGrid = {
  permissao: 'compras-estoque.skus-coworking.exportar',
  nomeArquivo: 'catalogo-coworking',
  schema: exportSkusCoworkingQuerySchema,
};

/**
 * Catálogo do Coworking (`/skus-coworking`, issue #169): os SKUs que o Torres vende (locação
 * mensal, por período, por hora, mídia indoor, eventos), com unidade e preço com vigência.
 */
export default function SkusCoworkingPage() {
  const { t } = useTranslation();
  const [criando, setCriando] = useState(false);
  const [editando, setEditando] = useState<SkuCoworking | null>(null);
  const [precos, setPrecos] = useState<SkuCoworking | null>(null);
  const [excluindo, setExcluindo] = useState<SkuCoworking | null>(null);
  const excluir = useExcluirSku();

  const colunas = useMemo<ColunaGrid<SkuCoworking>[]>(
    () => [
      {
        id: 'codigo',
        titulo: t('skus.colunas.codigo'),
        ordenavel: true,
        exportavel: true,
        ocultavel: false,
        tituloCartao: true,
        celula: (s) => <span className="font-mono text-xs">{s.codigo}</span>,
      },
      {
        id: 'nome',
        titulo: t('skus.colunas.nome'),
        ordenavel: true,
        exportavel: true,
        ocultavel: false,
      },
      {
        id: 'categoria',
        titulo: t('skus.colunas.categoria'),
        ordenavel: true,
        exportavel: true,
        celula: (s) => t(`skus.categorias.${s.categoria}`),
      },
      {
        id: 'unidade',
        titulo: t('skus.colunas.unidade'),
        ordenavel: true,
        exportavel: true,
        celula: (s) => t(`skus.unidades.${s.unidade}`),
      },
      {
        id: 'precoVigente',
        titulo: t('skus.colunas.precoVigente'),
        exportavel: true,
        celula: (s) => (s.precoVigente === null ? '-' : formatarMoeda(s.precoVigente)),
      },
      {
        id: 'ativo',
        titulo: t('skus.colunas.status'),
        ordenavel: true,
        exportavel: true,
        celula: (s) => <StatusAtivo ativo={s.ativo} />,
      },
    ],
    [t],
  );

  const status = useMemo<FiltroStatus>(
    () => ({
      opcoes: [
        { valor: 'ativo', rotulo: t('comum.ativo') },
        { valor: 'inativo', rotulo: t('comum.inativo') },
      ],
    }),
    [t],
  );

  const filtros = useMemo<readonly FiltroGrid[]>(
    () => [
      {
        tipo: 'select',
        parametro: 'categoria',
        rotulo: t('skus.filtros.categoria'),
        rotuloTodos: t('skus.filtros.todasCategorias'),
        opcoes: SKU_CATEGORIAS.map((valor) => ({ valor, rotulo: t(`skus.categorias.${valor}`) })),
      },
    ],
    [t],
  );

  const acoes = (sku: SkuCoworking): AcaoLinha[] => [
    {
      rotulo: t('skus.acoes.precos'),
      icone: CoinsIcon,
      permissao: 'compras-estoque.skus-coworking.ver',
      onSelect: () => setPrecos(sku),
    },
    {
      rotulo: t('skus.acoes.editar'),
      icone: PencilIcon,
      permissao: 'compras-estoque.skus-coworking.editar',
      onSelect: () => setEditando(sku),
    },
    {
      rotulo: t('skus.acoes.excluir'),
      icone: Trash2Icon,
      destrutiva: true,
      permissao: 'compras-estoque.skus-coworking.excluir',
      onSelect: () => setExcluindo(sku),
    },
  ];

  return (
    <div className="grid gap-6">
      <PageHeader
        titulo={t('skus.titulo')}
        descricao={t('skus.descricao')}
        acoes={
          <SePermitido permissao="compras-estoque.skus-coworking.criar">
            <Button type="button" onClick={() => setCriando(true)}>
              <PlusIcon aria-hidden />
              {t('skus.novo')}
            </Button>
          </SePermitido>
        }
      />
      <DataGrid
        url={URL_SKUS}
        schema={skuCoworkingPageSchema}
        querySchema={listSkusCoworkingQuerySchema}
        colunas={colunas}
        busca={t('skus.buscar')}
        status={status}
        filtros={filtros}
        exportacao={EXPORTACAO}
        acoes={acoes}
        mensagemVazio={t('skus.vazio')}
      />
      {criando && <ModalSku onFechar={() => setCriando(false)} />}
      {editando && <ModalSku sku={editando} onFechar={() => setEditando(null)} />}
      {precos && <ModalPrecosSku sku={precos} onFechar={() => setPrecos(null)} />}
      <ConfirmDialog
        aberto={excluindo !== null}
        onAbertoChange={(aberto) => aberto || setExcluindo(null)}
        titulo={t('skus.excluir.titulo')}
        descricao={t('skus.excluir.descricao', { codigo: excluindo?.codigo ?? '' })}
        rotuloConfirmar={t('skus.acoes.excluir')}
        onConfirmar={() => (excluindo ? excluir.mutateAsync(excluindo.id) : undefined)}
      />
    </div>
  );
}

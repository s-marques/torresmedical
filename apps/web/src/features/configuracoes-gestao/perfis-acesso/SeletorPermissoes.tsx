import { MENU, PERMISSOES_EXTRAS } from '@torres/shared';
import { ChevronRightIcon } from 'lucide-react';
import { useId, useState } from 'react';
import { useController, useFormContext } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Checkbox } from '@/components/ui/checkbox';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';
import {
  ACOES_DA_PAGINA,
  alternarAcao,
  alternarVer,
  contarPaginas,
  definirNivel,
  permissaoDaAcao,
  TODAS_AS_PAGINAS,
} from './permissoes-perfil';

/** Chave de tradução (`perfisAcesso.extras.<chave>`) de cada permissão especial. */
const CHAVE_EXTRA: Readonly<Record<(typeof PERMISSOES_EXTRAS)[number], string>> = {
  'gestao-profissionais.profissionais-documentos.validar': 'validarDocumento',
  'consultorio-assistencial.prontuarios-acessos.ver': 'verAcessosProntuario',
  'consultorio-assistencial.prontuarios.assinar': 'assinarProntuario',
  'configuracoes-gestao.dados-pessoais.exportar': 'exportarDadosPessoais',
  'consultorio-assistencial.modelos-prontuario.gerir': 'gerirModelosProntuario',
  'configuracoes-gestao.backups.ver': 'verBackups',
  'configuracoes-gestao.backups.executar': 'executarBackups',
  'configuracoes-gestao.exportacao-lote.ver': 'verExportacaoLote',
  'configuracoes-gestao.exportacao-lote.executar': 'executarExportacaoLote',
  'financeiro.contas-pagar.aprovar': 'aprovarContaPagar',
  'configuracoes-gestao.integracoes-whatsapp.gerir': 'gerirIntegracoesWhatsapp',
};

export interface SeletorPermissoesProps {
  name?: string;
  className?: string;
}

/**
 * Campo "Permissões" dos modais Novo/Editar Perfil (issue #370): uma árvore com os módulos do
 * menu e, em cada página, "Ver" (libera a página) e as ações Criar, Editar, Excluir e Exportar.
 * As permissões especiais (assinar prontuário, aprovar conta etc.) ficam numa seção à parte.
 */
export function SeletorPermissoes({
  name = 'permissoes',
  className,
}: Readonly<SeletorPermissoesProps>) {
  const { t } = useTranslation();
  const { control } = useFormContext();
  const { field, fieldState } = useController({ name, control });
  const selecionadas: string[] = field.value ?? [];
  const id = useId();
  const erro = fieldState.error?.message;
  const [abertos, setAbertos] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(
      MENU.map((modulo) => [
        modulo.id,
        modulo.telas.some((tela) => selecionadas.some((p) => p.startsWith(`${tela.id}.`))),
      ]),
    ),
  );
  const marcada = (permissao: string) => selecionadas.includes(permissao);

  function alternarExtra(permissao: string, marcado: boolean) {
    field.onChange(
      marcado
        ? [...new Set([...selecionadas, permissao])]
        : selecionadas.filter((p) => p !== permissao),
    );
  }

  return (
    <div className={cn('grid content-start gap-2', className)}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex gap-1">
          <Label id={`${id}-rotulo`}>{t('perfisAcesso.permissoes.titulo')}</Label>
          <span aria-hidden className="text-sm leading-none text-destructive">
            *
          </span>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            className="text-sm font-medium text-primary hover:underline"
            onClick={() => field.onChange(definirNivel(selecionadas, TODAS_AS_PAGINAS, 'ver'))}
          >
            {t('perfisAcesso.permissoes.selecionarTodas')}
          </button>
          <button
            type="button"
            className="text-sm font-medium text-muted-foreground hover:underline"
            onClick={() => field.onChange([])}
          >
            {t('perfisAcesso.permissoes.limpar')}
          </button>
        </div>
      </div>
      <p className="text-sm text-muted-foreground">
        <span>
          {t('perfisAcesso.permissoes.paginasSelecionadas', { n: contarPaginas(selecionadas) })}
        </span>
        {' · '}
        <span>{t('perfisAcesso.permissoes.total', { n: selecionadas.length })}</span>
      </p>
      <p className="text-xs text-muted-foreground">{t('perfisAcesso.permissoes.ajuda')}</p>
      <div
        role="group"
        aria-labelledby={`${id}-rotulo`}
        aria-invalid={Boolean(erro)}
        className="grid gap-1 rounded-md border p-2"
      >
        {MENU.map((modulo) => {
          const telaIds = modulo.telas.map((tela) => tela.id);
          const marcadas = telaIds.filter((telaId) => marcada(`${telaId}.ver`)).length;
          const estado =
            marcadas === 0 ? false : marcadas === telaIds.length ? true : 'indeterminate';

          return (
            <Collapsible
              key={modulo.id}
              open={abertos[modulo.id] ?? false}
              onOpenChange={(aberto) => setAbertos((atual) => ({ ...atual, [modulo.id]: aberto }))}
            >
              <div className="flex flex-wrap items-center gap-2 py-1.5">
                <CollapsibleTrigger asChild>
                  <button
                    type="button"
                    aria-label={`${abertos[modulo.id] ? 'Recolher' : 'Expandir'} ${modulo.nome}`}
                    className="text-muted-foreground"
                  >
                    <ChevronRightIcon
                      aria-hidden
                      className={cn(
                        'size-4 transition-transform',
                        abertos[modulo.id] && 'rotate-90',
                      )}
                    />
                  </button>
                </CollapsibleTrigger>
                <Checkbox
                  checked={estado}
                  aria-label={modulo.nome}
                  onCheckedChange={(marcado) =>
                    field.onChange(
                      definirNivel(selecionadas, telaIds, marcado === true ? 'ver' : 'nenhum'),
                    )
                  }
                />
                <span className="flex-1 text-sm font-medium">{modulo.nome}</span>
                <button
                  type="button"
                  aria-label={t('perfisAcesso.permissoes.moduloSomenteVer', {
                    modulo: modulo.nome,
                  })}
                  className="text-xs font-medium text-primary hover:underline"
                  onClick={() => field.onChange(definirNivel(selecionadas, telaIds, 'ver'))}
                >
                  {t('perfisAcesso.permissoes.somenteVer')}
                </button>
                <button
                  type="button"
                  aria-label={t('perfisAcesso.permissoes.moduloAcessoTotal', {
                    modulo: modulo.nome,
                  })}
                  className="text-xs font-medium text-primary hover:underline"
                  onClick={() => field.onChange(definirNivel(selecionadas, telaIds, 'tudo'))}
                >
                  {t('perfisAcesso.permissoes.acessoTotal')}
                </button>
                <span className="text-xs text-muted-foreground">
                  {marcadas}/{telaIds.length}
                </span>
              </div>
              <CollapsibleContent className="grid gap-1 py-1 pl-9">
                {modulo.telas.map((tela) => (
                  <div
                    key={tela.id}
                    className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-dashed py-1 last:border-b-0"
                  >
                    <label className="flex min-w-48 flex-1 items-center gap-2 text-sm">
                      <Checkbox
                        checked={marcada(`${tela.id}.ver`)}
                        onCheckedChange={(marcado) =>
                          field.onChange(alternarVer(selecionadas, tela.id, marcado === true))
                        }
                      />
                      {tela.nome}
                    </label>
                    {ACOES_DA_PAGINA.map((acao) => (
                      <label
                        key={acao}
                        className="text-muted-foreground flex items-center gap-1.5 text-xs"
                      >
                        <Checkbox
                          checked={marcada(permissaoDaAcao(tela.id, acao))}
                          aria-label={t('perfisAcesso.permissoes.acaoDaPagina', {
                            acao: t(`perfisAcesso.permissoes.acoes.${acao}`),
                            pagina: tela.nome,
                          })}
                          onCheckedChange={(marcado) =>
                            field.onChange(
                              alternarAcao(selecionadas, tela.id, acao, marcado === true),
                            )
                          }
                        />
                        {t(`perfisAcesso.permissoes.acoes.${acao}`)}
                      </label>
                    ))}
                  </div>
                ))}
              </CollapsibleContent>
            </Collapsible>
          );
        })}
      </div>

      <div className="grid gap-1 rounded-md border p-2">
        <p className="text-sm font-medium">{t('perfisAcesso.permissoes.especiais')}</p>
        <p className="text-xs text-muted-foreground">
          {t('perfisAcesso.permissoes.especiaisAjuda')}
        </p>
        {PERMISSOES_EXTRAS.map((permissao) => {
          const chave = CHAVE_EXTRA[permissao];
          return (
            <label key={permissao} className="flex items-start gap-2 py-1 text-sm">
              <Checkbox
                className="mt-0.5"
                checked={marcada(permissao)}
                onCheckedChange={(marcado) => alternarExtra(permissao, marcado === true)}
              />
              <span className="grid">
                <span>{t(`perfisAcesso.extras.${chave}.nome`)}</span>
                <span className="text-xs text-muted-foreground">
                  {t(`perfisAcesso.extras.${chave}.descricao`)}
                </span>
              </span>
            </label>
          );
        })}
      </div>
      {erro && (
        <p id={`${id}-erro`} className="text-sm text-destructive">
          {erro}
        </p>
      )}
    </div>
  );
}

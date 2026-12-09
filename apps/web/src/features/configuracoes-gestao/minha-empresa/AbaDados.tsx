import {
  chaveFusoHorario,
  empresaInputSchema,
  FUSO_HORARIO_PADRAO,
  FUSOS_HORARIOS,
  UNIDADE_UFS,
  type Empresa,
  type EmpresaInput,
} from '@torres/shared';
import { Building2Icon } from 'lucide-react';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { FileUpload } from '@/components/shared/FileUpload';
import { FormField } from '@/components/shared/form/FormField';
import { FormLayout } from '@/components/shared/form/FormLayout';
import { useFormulario } from '@/components/shared/form/use-formulario';
import {
  useAtualizarEmpresa,
  useBuscarCep,
  useDefinirLogoEmpresa,
  useLinkArquivo,
} from './use-minha-empresa';

/** Fuso salvo na empresa; valor fora da lista aceita cai no padrão (o select precisa de uma opção). */
function fusoDaEmpresa(fuso: string): EmpresaInput['fusoHorario'] {
  return (FUSOS_HORARIOS as readonly string[]).includes(fuso)
    ? (fuso as EmpresaInput['fusoHorario'])
    : FUSO_HORARIO_PADRAO;
}

function valoresIniciais(empresa: Empresa): EmpresaInput {
  return {
    nome: empresa.nome,
    documento: empresa.documento,
    email: empresa.email ?? '',
    telefone: empresa.telefone ?? '',
    razaoSocial: empresa.razaoSocial ?? '',
    nomeFantasia: empresa.nomeFantasia ?? '',
    inscricaoEstadual: empresa.inscricaoEstadual ?? '',
    inscricaoMunicipal: empresa.inscricaoMunicipal ?? '',
    responsavelNome: empresa.responsavelNome ?? '',
    responsavelCpf: empresa.responsavelCpf ?? '',
    responsavelTelefone: empresa.responsavelTelefone ?? '',
    cep: empresa.cep ?? '',
    logradouro: empresa.logradouro ?? '',
    numero: empresa.numero ?? '',
    complemento: empresa.complemento ?? '',
    bairro: empresa.bairro ?? '',
    cidade: empresa.cidade ?? '',
    uf: empresa.uf ?? '',
    site: empresa.site ?? '',
    observacoes: empresa.observacoes ?? '',
    fusoHorario: fusoDaEmpresa(empresa.fusoHorario),
  };
}

export interface AbaDadosProps {
  empresa: Empresa;
}

/** Aba "Dados": cadastro da empresa e logo. Só o botão "Salvar Alterações" grava os campos. */
export function AbaDados({ empresa }: Readonly<AbaDadosProps>) {
  const { t } = useTranslation();
  const atualizar = useAtualizarEmpresa();
  const definirLogo = useDefinirLogoEmpresa();
  const buscarCep = useBuscarCep();
  const link = useLinkArquivo(empresa.logoArquivoId);
  const form = useFormulario(empresaInputSchema, { defaultValues: valoresIniciais(empresa) });
  const opcoesUf = useMemo(
    () => [
      { valor: '', rotulo: t('comum.selecione') },
      ...UNIDADE_UFS.map((uf) => ({ valor: uf, rotulo: uf })),
    ],
    [t],
  );

  const opcoesFuso = useMemo(
    () =>
      FUSOS_HORARIOS.map((fuso) => ({
        valor: fuso,
        rotulo: t(`minhaEmpresa.dados.fusos.${chaveFusoHorario(fuso)}`),
      })),
    [t],
  );

  /** Preenche só o que o CEP trouxe; os campos continuam editáveis. */
  async function preencherPeloCep() {
    const digitos = String(form.getValues('cep') ?? '').replaceAll(/[^0-9]/g, '');
    if (digitos.length !== 8) {
      await form.trigger('cep');
      return;
    }
    const endereco = await buscarCep.mutateAsync(digitos).catch(() => null);
    if (!endereco) return;
    const campos = ['logradouro', 'bairro', 'cidade', 'uf'] as const;
    for (const campo of campos) {
      const valor = endereco[campo];
      if (valor) form.setValue(campo, valor, { shouldDirty: true, shouldValidate: true });
    }
  }

  return (
    <div className="grid gap-6 rounded-lg border p-6">
      <div>
        <h2 className="flex items-center gap-2 text-lg font-semibold">
          <Building2Icon aria-hidden className="size-5" />
          {t('minhaEmpresa.dados.titulo')}
        </h2>
        <p className="text-sm text-muted-foreground">{t('minhaEmpresa.dados.descricao')}</p>
      </div>
      <FormLayout
        form={form}
        colunas={2}
        rotuloEnviar={t('minhaEmpresa.dados.salvar')}
        onSubmit={(valores) => atualizar.mutateAsync(valores)}
      >
        <FormField name="nome" label={t('minhaEmpresa.dados.nome')} obrigatorio />
        <FormField
          name="documento"
          label={t('minhaEmpresa.dados.documento')}
          tipo="cpf-cnpj"
          obrigatorio
        />
        <FormField name="razaoSocial" label={t('minhaEmpresa.dados.razaoSocial')} />
        <FormField name="nomeFantasia" label={t('minhaEmpresa.dados.nomeFantasia')} />
        <FormField name="inscricaoEstadual" label={t('minhaEmpresa.dados.inscricaoEstadual')} />
        <FormField name="inscricaoMunicipal" label={t('minhaEmpresa.dados.inscricaoMunicipal')} />
        <FormField name="email" label={t('minhaEmpresa.dados.email')} tipo="email" />
        <FormField name="telefone" label={t('minhaEmpresa.dados.telefone')} tipo="telefone" />
        <FormField name="site" label={t('minhaEmpresa.dados.site')} />

        <h3 className="text-base font-semibold sm:col-span-2">
          {t('minhaEmpresa.dados.secaoResponsavel')}
        </h3>
        <FormField
          name="responsavelNome"
          label={t('minhaEmpresa.dados.responsavelNome')}
          className="sm:col-span-2"
        />
        <FormField
          name="responsavelCpf"
          label={t('minhaEmpresa.dados.responsavelCpf')}
          tipo="cpf"
        />
        <FormField
          name="responsavelTelefone"
          label={t('minhaEmpresa.dados.responsavelTelefone')}
          tipo="telefone"
        />

        <h3 className="text-base font-semibold sm:col-span-2">
          {t('minhaEmpresa.dados.secaoEndereco')}
        </h3>
        <div className="flex items-end gap-2 sm:col-span-2">
          <FormField name="cep" label={t('minhaEmpresa.dados.cep')} tipo="cep" className="flex-1" />
          <Button
            type="button"
            variant="outline"
            disabled={buscarCep.isPending}
            onClick={() => void preencherPeloCep()}
          >
            {buscarCep.isPending
              ? t('minhaEmpresa.dados.buscandoCep')
              : t('minhaEmpresa.dados.buscarCep')}
          </Button>
        </div>
        <FormField name="logradouro" label={t('minhaEmpresa.dados.logradouro')} />
        <FormField name="numero" label={t('minhaEmpresa.dados.numero')} />
        <FormField name="complemento" label={t('minhaEmpresa.dados.complemento')} />
        <FormField name="bairro" label={t('minhaEmpresa.dados.bairro')} />
        <FormField name="cidade" label={t('minhaEmpresa.dados.cidade')} />
        <FormField name="uf" label={t('minhaEmpresa.dados.uf')} tipo="select" opcoes={opcoesUf} />
        <FormField
          name="fusoHorario"
          label={t('minhaEmpresa.dados.fusoHorario')}
          tipo="select"
          opcoes={opcoesFuso}
          descricao={t('minhaEmpresa.dados.fusoHorarioDica')}
        />
        <FormField
          name="observacoes"
          label={t('minhaEmpresa.dados.observacoes')}
          tipo="textarea"
          className="sm:col-span-2"
        />
        <div className="grid gap-2 sm:col-span-2">
          <span className="text-sm font-medium">{t('minhaEmpresa.dados.logo')}</span>
          <div className="flex items-center gap-4">
            {link.data && (
              <img
                src={link.data.url}
                alt={t('minhaEmpresa.dados.logoAlt')}
                className="size-16 rounded-md border object-contain"
              />
            )}
            <div className="max-w-sm flex-1">
              <FileUpload
                uso="logo-empresa"
                label={t('minhaEmpresa.dados.trocarLogo')}
                disabled={definirLogo.isPending}
                onUploaded={(arquivo) => definirLogo.mutate(arquivo.id)}
              />
            </div>
          </div>
        </div>
      </FormLayout>
    </div>
  );
}

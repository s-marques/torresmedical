import { useState } from 'react';
import { toast } from 'sonner';
import { useArquivoProtegido } from '@/hooks/use-arquivo-protegido';
import { baixarArquivo } from '@/lib/api/download';
import {
  lerContatoWhatsapp,
  lerLocalizacaoWhatsapp,
  MENSAGEM_WHATSAPP_ROTULO_TIPO,
  MENSAGEM_WHATSAPP_TIPOS_COM_MIDIA,
  type MensagemWhatsapp,
  type MensagemWhatsappAutor,
  type MensagemWhatsappStatus,
  type MensagemWhatsappTipo,
} from '@torres/shared';
import {
  BanIcon,
  CheckCheckIcon,
  CheckIcon,
  ClockIcon,
  ContactIcon,
  FileTextIcon,
  ImageIcon,
  ListIcon,
  MapPinIcon,
  MicIcon,
  MousePointerClickIcon,
  SmileIcon,
  UserIcon,
  VideoIcon,
  XIcon,
  type LucideIcon,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { formatarDuracao, horaDaMensagem, legendaDoAutor } from './formatar';
import { useMidiaDaMensagem } from './use-whatsapp';

const ESTILO_BALAO: Readonly<Record<MensagemWhatsappAutor, string>> = {
  CLIENTE: 'bg-muted',
  ATENDENTE: 'border-emerald-200 bg-emerald-50 dark:border-emerald-800 dark:bg-emerald-950',
  ASSISTENTE_VIRTUAL: 'border-blue-200 bg-blue-50 dark:border-blue-800 dark:bg-blue-950',
  CELULAR: 'border-orange-200 bg-orange-50 dark:border-orange-800 dark:bg-orange-950',
  CAMPANHA: 'border-violet-200 bg-violet-50 dark:border-violet-800 dark:bg-violet-950',
  SISTEMA: 'bg-muted',
};

const ESTILO_LEGENDA: Readonly<Record<MensagemWhatsappAutor, string>> = {
  CLIENTE: 'text-muted-foreground',
  ATENDENTE: 'text-emerald-700 dark:text-emerald-300',
  ASSISTENTE_VIRTUAL: 'text-blue-700 dark:text-blue-300',
  CELULAR: 'text-orange-700 dark:text-orange-300',
  CAMPANHA: 'text-violet-700 dark:text-violet-300',
  SISTEMA: 'text-muted-foreground',
};

type TipoDeMidia = (typeof MENSAGEM_WHATSAPP_TIPOS_COM_MIDIA)[number];

const ICONE_TIPO: Readonly<Record<TipoDeMidia, LucideIcon>> = {
  AUDIO: MicIcon,
  IMAGEM: ImageIcon,
  DOCUMENTO: FileTextIcon,
  VIDEO: VideoIcon,
  FIGURINHA: SmileIcon,
};

const ICONE_INTERATIVO: Readonly<Partial<Record<MensagemWhatsappTipo, LucideIcon>>> = {
  INTERATIVA: ListIcon,
  RESPOSTA_BOTAO: MousePointerClickIcon,
  RESPOSTA_LISTA: ListIcon,
};

function ehMidia(tipo: MensagemWhatsappTipo): tipo is TipoDeMidia {
  return (MENSAGEM_WHATSAPP_TIPOS_COM_MIDIA as readonly string[]).includes(tipo);
}

const ROTULO_STATUS: Readonly<Record<MensagemWhatsappStatus, string>> = {
  PENDENTE: 'Pendente',
  ENVIADA: 'Enviada',
  ENTREGUE: 'Entregue',
  LIDA: 'Lida',
  FALHA: 'Não enviada',
};

/** ✓ enviada, ✓✓ entregue, ✓✓ azul lida, relógio pendente e "Não enviada" em vermelho. */
function MarcaStatus({ status }: Readonly<{ status: MensagemWhatsappStatus }>) {
  if (status === 'FALHA') {
    return (
      <span className="flex items-center gap-0.5 text-destructive">
        <XIcon aria-hidden className="size-3" />
        {ROTULO_STATUS.FALHA}
      </span>
    );
  }
  const Icone = {
    PENDENTE: ClockIcon,
    ENVIADA: CheckIcon,
    ENTREGUE: CheckCheckIcon,
    LIDA: CheckCheckIcon,
  }[status];
  return (
    <span
      role="img"
      aria-label={ROTULO_STATUS[status]}
      className={cn(status === 'LIDA' && 'text-blue-500')}
    >
      <Icone aria-hidden className="size-3.5" />
    </span>
  );
}

function Etiqueta({
  icone: Icone,
  children,
}: Readonly<{ icone: LucideIcon; children: ReactNode }>) {
  return (
    <p className="flex items-center gap-2 rounded-md bg-background/60 px-3 py-2 text-sm">
      <Icone aria-hidden className="size-4 shrink-0" />
      <span>{children}</span>
    </p>
  );
}

/** Mídia do balão: abre o arquivo quando ele existe; sem arquivo, avisa o motivo. */
function MidiaDaMensagem({
  mensagem,
  tipo,
  conversaId,
}: Readonly<{ mensagem: MensagemWhatsapp; tipo: TipoDeMidia; conversaId: string }>) {
  const { midia, midiaIndisponivel, duracaoSegundos } = mensagem;
  const link = useMidiaDaMensagem(conversaId, mensagem.id, midia !== null);
  const Icone = ICONE_TIPO[tipo];
  const rotulo = MENSAGEM_WHATSAPP_ROTULO_TIPO[tipo];
  const imagem = tipo === 'IMAGEM' || tipo === 'FIGURINHA';
  const player = tipo === 'AUDIO' || tipo === 'VIDEO';
  // Arquivo grande só é baixado quando a pessoa pede.
  const [pedido, setPedido] = useState(false);
  const arquivo = useArquivoProtegido(
    imagem || (player && pedido) ? (link.data?.url ?? null) : null,
  );

  if (midia === null) {
    return (
      <Etiqueta icone={Icone}>
        {rotulo}
        {duracaoSegundos !== null && ` · ${formatarDuracao(duracaoSegundos)}`}
        <span className="ml-2 text-xs text-muted-foreground">
          {midiaIndisponivel ? 'Mídia indisponível' : 'Disponível com a integração'}
        </span>
      </Etiqueta>
    );
  }
  if (link.isError || arquivo.isError) {
    return (
      <Etiqueta icone={Icone}>
        {rotulo}
        <span className="ml-2 text-xs text-muted-foreground">Mídia indisponível</span>
      </Etiqueta>
    );
  }
  const carregando = (
    <Etiqueta icone={Icone}>
      <span role="status">Carregando {rotulo.toLowerCase()}…</span>
    </Etiqueta>
  );
  if (!link.data) return carregando;
  const botao = 'flex items-center gap-2 rounded-md bg-background/60 px-3 py-2 text-sm underline';
  if (!imagem && !player) {
    const { url: caminho } = link.data;
    return (
      <button
        type="button"
        onClick={() =>
          baixarArquivo(caminho, undefined, midia.nome).catch(() =>
            toast.error('Não foi possível baixar o arquivo.'),
          )
        }
        className={botao}
      >
        <Icone aria-hidden className="size-4 shrink-0" />
        {midia.nome}
      </button>
    );
  }
  if (player && !pedido) {
    return (
      <button type="button" onClick={() => setPedido(true)} className={botao}>
        <Icone aria-hidden className="size-4 shrink-0" />
        Carregar {rotulo.toLowerCase()}
      </button>
    );
  }
  if (!arquivo.data) return carregando;
  const { url } = arquivo.data;
  if (imagem) {
    return (
      <a href={url} target="_blank" rel="noreferrer" aria-label={`Abrir ${rotulo.toLowerCase()}`}>
        <img
          src={url}
          alt={rotulo}
          loading="lazy"
          className={cn('rounded-md', tipo === 'FIGURINHA' ? 'size-28' : 'max-h-72 max-w-full')}
        />
      </a>
    );
  }
  if (tipo === 'AUDIO') {
    return <audio controls preload="none" src={url} aria-label={rotulo} className="max-w-full" />;
  }
  return (
    <video
      controls
      preload="none"
      src={url}
      aria-label={rotulo}
      className="max-h-72 max-w-full rounded-md"
    />
  );
}

function Localizacao({ conteudo }: Readonly<{ conteudo: string }>) {
  const local = lerLocalizacaoWhatsapp(conteudo);
  if (!local)
    return <Etiqueta icone={MapPinIcon}>{MENSAGEM_WHATSAPP_ROTULO_TIPO.LOCALIZACAO}</Etiqueta>;
  return (
    <a
      href={`https://www.google.com/maps?q=${local.lat},${local.lng}`}
      target="_blank"
      rel="noreferrer"
      className="flex items-center gap-2 rounded-md bg-background/60 px-3 py-2 text-sm underline"
    >
      <MapPinIcon aria-hidden className="size-4 shrink-0" />
      Ver localização no mapa
    </a>
  );
}

function CartaoContato({ conteudo }: Readonly<{ conteudo: string }>) {
  const { nome, telefone } = lerContatoWhatsapp(conteudo);
  return (
    <div className="flex items-center gap-2 rounded-md bg-background/60 px-3 py-2 text-sm">
      <ContactIcon aria-hidden className="size-4 shrink-0" />
      <div>
        <p className="font-medium">{nome}</p>
        {telefone && <p className="text-xs text-muted-foreground">{telefone}</p>}
      </div>
    </div>
  );
}

/** Conteúdo do balão conforme o tipo; o texto (ou legenda) vem logo abaixo, quando houver. */
function CorpoDaMensagem({
  mensagem,
  conversaId,
}: Readonly<{ mensagem: MensagemWhatsapp; conversaId: string }>) {
  const { tipo, conteudo } = mensagem;
  if (ehMidia(tipo)) {
    return <MidiaDaMensagem mensagem={mensagem} tipo={tipo} conversaId={conversaId} />;
  }
  if (tipo === 'LOCALIZACAO') return <Localizacao conteudo={conteudo} />;
  if (tipo === 'CONTATO') return <CartaoContato conteudo={conteudo} />;
  if (tipo === 'REACAO') {
    // O legado guarda "[Mensagem nao disponivel]" quando a reação não foi capturada.
    const emoji = conteudo.startsWith('[') ? '' : conteudo;
    return (
      <Etiqueta icone={SmileIcon}>
        {`${MENSAGEM_WHATSAPP_ROTULO_TIPO.REACAO} ${emoji}`.trim()}
      </Etiqueta>
    );
  }
  const IconeInterativo = ICONE_INTERATIVO[tipo];
  if (IconeInterativo) {
    return <Etiqueta icone={IconeInterativo}>{MENSAGEM_WHATSAPP_ROTULO_TIPO[tipo]}</Etiqueta>;
  }
  return null;
}

/** Tipos cujo `conteudo` já foi mostrado por inteiro no corpo e não repete como texto. */
const TIPOS_SEM_TEXTO: readonly MensagemWhatsappTipo[] = [
  'LOCALIZACAO',
  'CONTATO',
  'REACAO',
  'REVOGADA',
];

/**
 * Balão da conversa: cliente à esquerda (cinza); atendente (verde), assistente virtual (azul)
 * e celular da clínica (laranja) à direita, com a legenda de quem enviou e o status de entrega.
 */
export function MensagemBalao({
  mensagem,
  conversaId,
}: Readonly<{ mensagem: MensagemWhatsapp; conversaId: string }>) {
  const { autor, autorNome, citacao, status, tipo, conteudo } = mensagem;
  if (autor === 'SISTEMA') {
    return (
      <p
        role="note"
        className="mx-auto max-w-[80%] rounded-full bg-muted px-3 py-1 text-center text-xs text-muted-foreground"
      >
        {conteudo}
      </p>
    );
  }
  const recebida = autor === 'CLIENTE';
  const apagada = mensagem.apagadaEm !== null || tipo === 'REVOGADA';
  return (
    <article
      aria-label={`Mensagem de ${legendaDoAutor(autor, autorNome)}`}
      className={cn('flex flex-col gap-0.5', recebida ? 'items-start' : 'items-end')}
    >
      {!recebida && (
        <span className={cn('flex items-center gap-1 text-[11px]', ESTILO_LEGENDA[autor])}>
          {autor === 'ATENDENTE' && <UserIcon aria-hidden className="size-3" />}
          {legendaDoAutor(autor, autorNome)}
        </span>
      )}
      <div
        className={cn(
          'grid max-w-[80%] gap-2 rounded-2xl border border-transparent px-4 py-2 text-sm',
          ESTILO_BALAO[autor],
        )}
      >
        {citacao && (
          <blockquote className="rounded-md border-l-4 border-blue-400 bg-background/60 px-3 py-1.5 text-xs">
            <p className="font-medium text-blue-600 dark:text-blue-400">
              {legendaDoAutor(citacao.autor, citacao.autorNome)}
            </p>
            <p className="text-muted-foreground">
              {citacao.conteudo || MENSAGEM_WHATSAPP_ROTULO_TIPO[citacao.tipo]}
            </p>
          </blockquote>
        )}
        {apagada ? (
          <p className="flex items-center gap-2 text-muted-foreground italic">
            <BanIcon aria-hidden className="size-4 shrink-0" />
            Mensagem apagada
          </p>
        ) : (
          <>
            {tipo !== 'TEXTO' && <CorpoDaMensagem mensagem={mensagem} conversaId={conversaId} />}
            {conteudo && !TIPOS_SEM_TEXTO.includes(tipo) && (
              <p className="whitespace-pre-wrap">{conteudo}</p>
            )}
          </>
        )}
      </div>
      <span className="flex items-center gap-1 text-[11px] text-muted-foreground">
        {mensagem.editadaEm && !apagada && <span>editada</span>}
        <time dateTime={mensagem.enviadaEm}>{horaDaMensagem(new Date(mensagem.enviadaEm))}</time>
        {!recebida && <MarcaStatus status={status} />}
      </span>
    </article>
  );
}

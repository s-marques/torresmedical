# De-para do WhatsApp do legado

Issue #293. Mapa que a migração (#178) usa para carregar as 1.641 conversas (`conversas`) e as 62.859
mensagens (`mensagens`) do legado. A carga em si é da #178; aqui ficam as decisões e o modelo que a
recebe. Contagens conferidas no backup restaurado (`torres_legado`), só leitura.

Decisões confirmadas pelo dev em 01/12/2026 (resposta "faça o recomendado" ao plano da #293):
mídia por `arquivoId` + `midiaIndisponivel`; `canalId` continua obrigatório (canal "Legado"); migrar todo
o histórico; autor `SISTEMA`; sem status `RECEBIDA`; histórico de edições completo.

## Conversa (`conversas` → `ConversaWhatsapp` / `ContatoWhatsapp`)

| Legado | Novo | Observação |
|---|---|---|
| `canal_id` (nulo nas 1.641) | `canalId` | Canal "Legado" criado pela carga (sem número real), enquanto a #173 não define os canais. `canalId` segue obrigatório. |
| `telefone_cliente` | `ContatoWhatsapp.telefone` | `normalizarTelefoneWhatsapp` (1.633 têm 11 dígitos sem DDI → ganham `55`). Um contato por número: os 1.371 números distintos geram 1.371 contatos e 226 deles ficam com mais de uma conversa. |
| `nome_cliente` | `ContatoWhatsapp.nome` | 1.584 preenchidos. |
| `cliente_id` | `ContatoWhatsapp.pacienteId` | Via de-para de pacientes (`migracao_legado_ids`). |
| `foto_url` | `ContatoWhatsapp.fotoUrl` | 561. |
| `atendente_id` | `atendenteId` | Via de-para de usuários. |
| `transferido_de` / `transferido_em` | `transferidaDeId` / `transferidaEm` | 37. Guarda só a última transferência (o histórico completo está nas mensagens `SISTEMA`). |
| `observacao_bot` | `observacaoBot` | 53. |
| `status` | `status` | `finalizada` (928) → `FINALIZADA`; `em_atendimento` (525) → `EM_ATENDIMENTO`; `aguardando` (188) → `AGUARDANDO`. Nenhuma conversa do legado está em `BOT`. |
| `ultimo_mensagem_em` | `ultimaMensagemEm` | Fuso: `converterTimestampLegado`. |
| `created_at` / `updated_at` | `createdAt` / `updatedAt` | idem. |
| `prioridade`, `setor`, `fase`, `protocolo`, `tags`, `dados_contexto`, `is_group` | — | Vazios ou constantes em todas as linhas (`prioridade`=normal, `is_group`=false): descartados. |
| `escalacao_pendente` (1 true), `escalacao_count`, `celular_assumiu_em`, `foto_verificada_em` | — | Sem equivalente: descartados (não pedidos pelo card). |
| `conversa_tags.usuario_id` (140) | `ConversaTag.aplicadaPorId` | Via de-para de usuários. |

## Mensagem (`mensagens` → `MensagemWhatsapp`)

### Remetente → direção e autor

| `remetente` | Linhas | `direcao` | `autor` | `autorUsuarioId` |
|---|---|---|---|---|
| `cliente` | 30.225 | `RECEBIDA` | `CLIENTE` | — |
| `celular` | 22.694 | `ENVIADA` | `CELULAR` | — |
| `atendente` | 5.402 | `ENVIADA` | `ATENDENTE` | `remetente_id` via de-para de usuários (64 sem `remetente_id` ficam sem autor) |
| `bot` | 4.495 | `ENVIADA` | `ASSISTENTE_VIRTUAL` | — |
| `sistema` | 43 | `ENVIADA` | `SISTEMA` | — (aviso "[SISTEMA] Chat transferido para X por Y", mostrado como nota centralizada) |

### Tipo

| `tipo` | Linhas | Novo | Observação |
|---|---|---|---|
| `text` | 43.816 | `TEXTO` | 101 delas têm `media_url` e o texto "[Mensagem nao disponivel]": ver "Placeholders" abaixo. |
| `texto` | 5.210 | `TEXTO` | Mesmo tipo de `text` (só aparece com remetente `atendente`). |
| `audio` | 5.957 | `AUDIO` | |
| `image` | 2.625 | `IMAGEM` | |
| `document` | 1.032 | `DOCUMENTO` | 2 sem `media_url` → `midiaIndisponivel`. |
| `video` | 839 | `VIDEO` | |
| `sticker` | 281 | `FIGURINHA` | |
| `interactive` | 1.449 | `INTERATIVA` | Menus do assistente virtual (63 com status `failed`). |
| `button_reply` | 892 | `RESPOSTA_BOTAO` | |
| `list_reply` | 15 | `RESPOSTA_LISTA` | |
| `contact` | 449 | `CONTATO` | `conteudo` = "📇 Contato: nome\n📱 número" (lido por `lerContatoWhatsapp`). |
| `location` | 244 | `LOCALIZACAO` | `conteudo` = `lat:<n>,lng:<n>` (lido por `lerLocalizacaoWhatsapp`). |
| `revogacao` | 9 | `REVOGADA` | Sem conteúdo; o balão mostra "Mensagem apagada". |
| `reaction` | 3 | `REACAO` | Conteúdo "[Mensagem nao disponivel]" e sem alvo identificado; o balão mostra só "Reação". |
| `media` | 38 | ver "Placeholders" | |

**Placeholders** (`media` 38, `text` com `media_url` 101, `reaction` 3): o legado guardou
"[Mensagem nao disponivel]" e uma chave de mídia sem extensão, então não dá para saber se era imagem,
áudio ou documento. Proposta para a #178: `media` e `text` → `TEXTO` com `midiaIndisponivel = true` e o
texto original; `reaction` → `REACAO`. A confirmar com o dev ao escrever a carga.

### Status

| `status` | Linhas | Novo | Observação |
|---|---|---|---|
| `sent` | 2.556 | `ENVIADA` | |
| `delivered` | 9.320 | `ENTREGUE` | |
| `read` | 18.244 | `LIDA` | |
| `failed` | 114 | `FALHA` | |
| `received` + `cliente` | 29.048 | `ENTREGUE` | Mensagem recebida pelo sistema (mesmo valor que o seed usa para recebidas). Não há status `RECEBIDA`. |
| `received` + `celular`/`bot`/`atendente` | 3.577 | `ENVIADA` | No legado `received` não indica direção: são mensagens enviadas sem confirmação de entrega. |

### Demais campos

| Legado | Novo | Observação |
|---|---|---|
| `conteudo` | `conteudo` | Nulo → `''`. |
| `media_url` | `arquivoId` | `r2:`/`r2://…` (10.679) e https do R2 (18). O arquivo precisa estar no storage (uso `whatsapp-midia`, privado, via `ArquivosService.salvarGerado`); sem o arquivo, `arquivoId` fica nulo e `midiaIndisponivel = true`. O backup só tem o banco: sem o bucket do fornecedor, todas as mídias ficam indisponíveis. |
| `media_mime`, `media_filename` | `Arquivo.contentType`, `Arquivo.nomeOriginal` | Vazios no legado; a carga deduz pelo arquivo. |
| `whatsapp_id` | `idExterno` | 57.894, com 348 repetidos (341 entre conversas do mesmo número): índice não único. |
| `reply_to_id` | `respondeAId` | 362, nenhuma órfã. Via de-para de mensagens (carregar na ordem do `id`). |
| `metadata.apagada` / `conteudo_original` / `deleted_at` | `apagadaEm` / `conteudoOriginal` | 91 apagadas. `apagadaEm` = `metadata.deleted_at` (ou `created_at` se faltar); `conteudo` continua "[Mensagem apagada]". |
| `metadata.edits` / `edicao_de` / `editada` | `edicoes` / `editadaEm` | `edicoes` = `[{ texto, editadaEm }]` (histórico completo), `editadaEm` = última edição. |
| `remetente_id` | `autorUsuarioId` | Só para `atendente`. |
| `created_at` | `enviadaEm` e `createdAt` | `converterTimestampLegado`. |

## O que o sistema novo mostra

- Mídia com arquivo: imagem, figurinha, áudio e vídeo abrem no balão; documento vira link. O link é
  temporário e sai de `GET /api/comercial-atendimento/conversas-whatsapp/:id/mensagens/:mensagemId/midia`,
  que confere o acesso ao canal da conversa (o uso `whatsapp-midia` é privado: `/api/arquivos/:id`
  recusa).
- Mídia sem arquivo: "Mídia indisponível".
- Citação (`respondeA`): mostra o texto, ou o tipo da mensagem quando não há texto (ex.: "Imagem").
- Editada: marca "editada" no horário. Apagada ou revogada: "Mensagem apagada"; o texto original não é
  exibido (fica em `conteudoOriginal`).
- Painel direito: resumo do assistente (`observacaoBot`), última transferência e, ao passar o mouse na
  tag, quem a aplicou.

## Tradução (i18n)

Os textos novos do painel WhatsApp seguem em português, como o resto da tela. A tela inteira é
traduzida na issue #209.

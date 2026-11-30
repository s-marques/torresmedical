# Como testar o WhatsApp multinúmero (PoC da #173)

Guia para rodar a prova de conceito quando os dados do provedor estiverem disponíveis. Ela fecha o
segundo critério de aceite da #173: **receber e enviar mensagem por 2 números** (um da clínica e um
de profissional), com **validação de cada número**.

- Decisão e levantamento: [`whatsapp-multinumero.md`](whatsapp-multinumero.md).
- Script: [`apps/api/scripts/poc-whatsapp-multinumero/`](../../apps/api/scripts/poc-whatsapp-multinumero/).
  Ele não faz parte da API, não grava no banco e não precisa do sistema no ar.

O teste pode ser feito com um provedor só (o escolhido na decisão) ou com os dois, um número em cada.

## 1. O que providenciar antes

### Cloud API (Meta)

| Item | Onde conseguir |
|---|---|
| Conta no Meta Business (portfólio), de preferência verificada | business.facebook.com |
| App do tipo "Business" com o produto WhatsApp | developers.facebook.com → Meus apps |
| **ID do número** (`phone_number_id`) de cada número | App → WhatsApp → API Setup |
| **Token de acesso**: o temporário (24h) serve para o teste; para repetir depois, um token de usuário do sistema | App → WhatsApp → API Setup, ou Configurações do negócio → Usuários do sistema |
| **Segredo do app** (assina o webhook) | App → Configurações → Básico |
| Um **token de verificação**, texto qualquer que você inventa | Você define; vai na config e no painel |

O painel oferece um **número de teste gratuito** que só manda mensagem para até 5 destinatários
cadastrados. Ele serve como "número da clínica" sem usar o número real. O segundo número precisa ser
registrado no portfólio, e isso exige confirmação por SMS ou ligação.

### DinastiAPI

| Item | Onde conseguir |
|---|---|
| Licença ou acesso contratado | Provedor (dinastiapi.com) |
| **URL da instância** e **token** de cada número (uma instância por número) | Painel do DinastiAPI (Manager) |
| O **`spec.yml`** da API, para conferir a rota de envio e o formato do webhook | Pedir ao provedor |
| Celular de cada número para **parear por QR Code** (ou código) | Dono do número |

### Para os dois

- **2 números de teste**: um para a clínica e um para o profissional. **Nunca** use número de paciente.
- **Um celular seu** para mandar e receber as mensagens do teste.
- **Uma URL HTTPS pública** que chegue à porta do script (padrão `7600`, livre no servidor em
  29/11/2026). Pode ser um túnel (`cloudflared`, `ngrok`) ou um proxy reverso no servidor. A Cloud API
  não aceita webhook sem HTTPS.

## 2. Preparar

O host do servidor não tem `node`/`pnpm`. Rode dentro de um container do dev com o repositório
montado: o `torresmedical-api-1` (monta `torresmedical-dev`) ou um worktree com container próprio.
Pode pedir ao Claude para montar esse ambiente.

```bash
cd apps/api
cp scripts/poc-whatsapp-multinumero/config.example.json scripts/poc-whatsapp-multinumero/config.local.json
```

Preencha o `config.local.json`. Ele e o arquivo de evidências ficam **fora do git** (`*.local.*`):

| Campo | O que é |
|---|---|
| `porta` | Porta do receptor de webhook (padrão `7600`) |
| `appSecret`, `verifyToken` | Só Cloud API: segredo do app e o token de verificação que você inventou |
| `graphVersion` | Só Cloud API: versão da Graph API (padrão `v23.0`) |
| `numeros[].rotulo` | Nome curto do número (`clinica`, `profissional`); aparece nas evidências |
| `numeros[].tipo` | `clinica` ou `profissional` |
| `numeros[].provedor` | `cloud-api` ou `dinastiapi` |
| `phoneNumberId`, `accessToken` | Só Cloud API |
| `baseUrl`, `token` | Só DinastiAPI |
| `enviarPath` | Só DinastiAPI, opcional: rota de envio, se for diferente de `/chat/send/text` |

## 3. Testar

Os comandos rodam a partir de `apps/api`. Cada linha de resultado também vai para
`scripts/poc-whatsapp-multinumero/evidencias.local.jsonl`.

### 3.1 Validar cada número

```bash
pnpm exec tsx scripts/poc-whatsapp-multinumero/poc.ts status
```

| Provedor | Resultado esperado em cada número |
|---|---|
| Cloud API | `http` 200, `statusNumero` conectado, `qualidade` não baixa e `nomeAprovado` aprovado. Com o nome pendente, o envio pode ser bloqueado |
| DinastiAPI | `http` 200; os `campos` mostram o estado da sessão (conectada depois do pareamento) |

### 3.2 Receber

```bash
pnpm exec tsx scripts/poc-whatsapp-multinumero/poc.ts listen
```

1. Deixe rodando e aponte o webhook para a URL pública:
   - **Cloud API:** no painel do app, em WhatsApp → Configuração, use `https://<url-publica>/cloud-api` e
     o mesmo `verifyToken`. Assine o campo **`messages`**. O painel só salva se o script responder ao
     handshake.
   - **DinastiAPI:** no webhook de **cada** instância, use `https://<url-publica>/dinastiapi/<rotulo>`.
     O rótulo na URL é o que identifica qual número recebeu.
2. Do seu celular, mande uma mensagem para **cada** número.
3. **Esperado:** uma linha por mensagem, com o `rotulo` do número que recebeu. Na Cloud API,
   `assinatura: true`. Um `rotulo: "DESCONHECIDO"` quer dizer que o `phoneNumberId` da config não bate
   com o do painel.

### 3.3 Enviar

```bash
pnpm exec tsx scripts/poc-whatsapp-multinumero/poc.ts send clinica 5565999990000 "Teste PoC #173"
pnpm exec tsx scripts/poc-whatsapp-multinumero/poc.ts send profissional 5565999990000 "Teste PoC #173"
```

- O destino é o seu celular, só dígitos e com DDI.
- **Cloud API:** texto livre só vale até 24h depois da sua última mensagem para aquele número. Faça o
  3.2 antes, ou o envio será recusado. Fora dessa janela, só com template aprovado.
- **Esperado:** `http` 200 e a mensagem chegando no celular **pelo número certo**: confira o remetente.

## 4. Registrar o resultado no card #173

Cole no card o conteúdo de `evidencias.local.jsonl`. Ele guarda só rótulo, tipo de evento e telefone
mascarado, sem texto de mensagem nem token. Depois preencha:

- [ ] Número da clínica: validado, recebeu e enviou.
- [ ] Número do profissional: validado, recebeu e enviou.
- [ ] As mensagens recebidas foram atribuídas ao rótulo correto.
- [ ] Cloud API: a assinatura do webhook veio `true`.
- [ ] Observações: tempo de aprovação ou pareamento, bloqueios, erros e custo mostrado no painel.
- [ ] Número pessoal do profissional: ele continuou usando o WhatsApp no celular depois de registrado?

Com isso, o Claude atualiza o documento de decisão, troca a PR para `Closes #173` e move o card para
"Em revisão".

## 5. Problemas comuns

| Sintoma | Causa provável |
|---|---|
| O painel da Meta não salva o webhook | URL sem HTTPS, script parado ou `verifyToken` diferente |
| `assinatura: false` | `appSecret` errado na config |
| `rotulo: "DESCONHECIDO"` | `phoneNumberId` da config diferente do número que recebeu |
| Envio na Cloud API recusado (janela/template) | Mais de 24h sem mensagem do destinatário: mande uma antes |
| Envio na DinastiAPI com 404 ou 400 | Rota ou corpo diferentes do suposto: ajuste `enviarPath` pelo `spec.yml` |
| `status` da DinastiAPI com 401 | Token da instância errado ou instância não pareada |

## 6. Depois do teste

- Apague o `config.local.json`, que tem os tokens, e o `evidencias.local.jsonl` depois de colar no card.
- Revogue o token de acesso e desfaça o túnel ou o proxy, se foram criados só para o teste.
- Desconecte as instâncias ou números de teste que não forem continuar em uso.
